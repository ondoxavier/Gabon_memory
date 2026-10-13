import { SignJWT, jwtVerify } from "jose";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { db, hasDatabase } from "./db";

const encoder = new TextEncoder();
function secret() {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32) throw new Error("SESSION_SECRET doit contenir au moins 32 caractères.");
  return encoder.encode(value);
}

/** Portée des jetons de session navigateur (valeur historique conservée pour ne déconnecter personne). */
export const SESSION_SCOPE = "customer";
/** Portée du jeton d'acteur par tour, vérifié par FastAPI (contrat C2). */
export const ACTOR_SCOPE = "assistant:turn";
/** Portée du jeton Live, vérifié par FastAPI sur `/ws/live` (contrat C3). */
export const LIVE_SCOPE = "assistant:live";

export type TokenRole = "CUSTOMER" | "AGENT" | "ADMIN";

function tokenRole(value: unknown): TokenRole | undefined {
  return value === "CUSTOMER" || value === "AGENT" || value === "ADMIN" ? value : undefined;
}

/**
 * Jeton de session. Le rôle y figure pour les redirections optimistes des pages
 * (`proxy.ts`) ; les routes d'API relisent toujours le rôle côté serveur, si
 * bien qu'un rôle retiré par un administrateur prend effet sans attendre
 * l'expiration du jeton.
 */
export async function createSessionToken(userId: string, role?: TokenRole) {
  return new SignJWT({ sub: userId, scope: SESSION_SCOPE, ...(role ? { role } : {}) })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("24h")
    .setIssuer("moov-assist")
    .setAudience("moov-money")
    .sign(secret());
}

/**
 * Jeton Live (5 min) : l'API prend l'acteur (sub, rôle, téléphone) dans ces
 * claims et ignore ce que le navigateur envoie dans le message `start`. Le
 * solde, facultatif, est posé ici côté serveur pour la même raison.
 */
export async function createLiveToken(userId: string, claims: { role?: TokenRole; phone?: string; balance?: number } = {}) {
  return new SignJWT({
    sub: userId,
    scope: LIVE_SCOPE,
    ...(claims.role ? { role: claims.role } : {}),
    ...(claims.phone ? { phone: claims.phone } : {}),
    ...(typeof claims.balance === "number" && Number.isFinite(claims.balance) ? { balance: claims.balance } : {}),
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("5m")
    .setIssuer("moov-assist")
    .setAudience("moov-money")
    .sign(secret());
}

/**
 * Jeton d'acteur par tour (contrat C2) : le BFF le crée pour chaque appel à
 * FastAPI afin que l'API sache qui parle et avec quel rôle, sans jamais se fier
 * à un identifiant fourni par le navigateur. Durée volontairement courte.
 */
export async function createActorToken(actor: { id: string; role: TokenRole; phone: string }) {
  return new SignJWT({ sub: actor.id, role: actor.role, phone: actor.phone, scope: ACTOR_SCOPE })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("2m")
    .setIssuer("moov-assist")
    .setAudience("moov-money")
    .sign(secret());
}

/**
 * Vérifie un jeton de session et renvoie ses claims. Les autres jetons signés
 * avec le même secret (Live, super administrateur, acteur) partagent émetteur
 * et audience : sans contrôle de portée, un jeton Live de 5 minutes ou un jeton
 * super administrateur vaudrait session complète.
 */
export async function verifySessionClaims(token: string): Promise<{ sub: string; role?: TokenRole }> {
  const result = await jwtVerify(token, secret(), { issuer: "moov-assist", audience: "moov-money" });
  if (result.payload.scope !== SESSION_SCOPE || !result.payload.sub) throw new Error("Jeton de session invalide.");
  return { sub: result.payload.sub, role: tokenRole(result.payload.role) };
}

export async function verifySessionToken(token: string) {
  return (await verifySessionClaims(token)).sub;
}

function hashRefreshToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function createRefreshToken(userId: string) {
  const token = randomBytes(48).toString("base64url");
  await db().refreshToken.create({ data: { userId, tokenHash: hashRefreshToken(token), expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60_000) } });
  return token;
}

export async function rotateRefreshToken(token: string) {
  const record = await db().refreshToken.findUnique({ where: { tokenHash: hashRefreshToken(token) }, include: { user: { select: { role: true } } } });
  if (!record || record.revokedAt || record.expiresAt <= new Date()) throw new Error("Jeton de renouvellement invalide ou expiré.");
  await db().refreshToken.update({ where: { id: record.id }, data: { revokedAt: new Date(), lastUsedAt: new Date() } });
  // Le rôle est relu en base à chaque renouvellement : un changement de rôle se propage au jeton suivant.
  return {
    userId: record.userId,
    refreshToken: await createRefreshToken(record.userId),
    accessToken: await createSessionToken(record.userId, record.user.role),
  };
}

export async function revokeRefreshToken(token: string) {
  return db().refreshToken.updateMany({ where: { tokenHash: hashRefreshToken(token), revokedAt: null }, data: { revokedAt: new Date() } });
}

export async function createConfirmationToken(userId: string, context: Record<string, unknown>) {
  return new SignJWT({ sub: userId, scope: "transaction:confirm", context })
    .setProtectedHeader({ alg: "HS256" })
    .setJti(randomUUID())
    .setIssuedAt()
    .setExpirationTime("2m")
    .setIssuer("moov-assist")
    .setAudience("moov-money-transaction")
    .sign(secret());
}

// Jeton déjà consommés en l'absence de base (mode démonstration) : la TTL du
// jeton étant de 2 minutes, une carte mémoire par processus suffit à couvrir
// la fenêtre de rejeu sans dépendre d'une base de données.
const consumedConfirmationJtis = new Map<string, number>();

function pruneConsumedConfirmationJtis() {
  const now = Date.now();
  for (const [jti, expiresAt] of consumedConfirmationJtis) {
    if (expiresAt <= now) consumedConfirmationJtis.delete(jti);
  }
}

function isUniqueConstraintViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";
}

async function consumeConfirmationJti(jti: string, userId: string, exp: number | undefined) {
  const expiresAt = new Date((exp ?? Math.floor(Date.now() / 1000) + 120) * 1000);

  if (hasDatabase()) {
    try {
      await db().consumedConfirmationToken.create({ data: { jti, userId, expiresAt } });
    } catch (error) {
      if (isUniqueConstraintViolation(error)) {
        throw new Error("Cette confirmation a déjà été utilisée.");
      }
      throw error;
    }
    return;
  }

  pruneConsumedConfirmationJtis();
  if (consumedConfirmationJtis.has(jti)) {
    throw new Error("Cette confirmation a déjà été utilisée.");
  }
  consumedConfirmationJtis.set(jti, expiresAt.getTime());
}

export async function verifyConfirmationToken(token: string) {
  const result = await jwtVerify(token, secret(), { issuer: "moov-assist", audience: "moov-money-transaction" });
  if (result.payload.scope !== "transaction:confirm" || !result.payload.sub) throw new Error("Confirmation forte invalide.");
  if (!result.payload.jti) throw new Error("Confirmation forte invalide.");
  await consumeConfirmationJti(result.payload.jti, result.payload.sub, result.payload.exp);
  return { userId: result.payload.sub, context: result.payload.context as Record<string, unknown> | undefined };
}

export const sessionCookie = { name: "moov_session", options: { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", maxAge: 86400 } };
export const refreshCookie = { name: "moov_refresh", options: { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict" as const, path: "/api/auth", maxAge: 30 * 24 * 60 * 60 } };

/**
 * Accès super administrateur : jeton distinct de la session client, posé après
 * saisie du code confidentiel (`SUPER_ADMIN_CODE`) à la connexion. Il est lié à
 * l'utilisateur connecté et expire au bout de 8 heures.
 */
export async function createSuperAdminToken(userId: string, ttl: string = "8h") {
  return new SignJWT({ sub: userId, scope: "superadmin" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(ttl)
    .setIssuer("moov-assist")
    .setAudience("moov-money")
    .sign(secret());
}

export async function verifySuperAdminToken(token: string) {
  const result = await jwtVerify(token, secret(), { issuer: "moov-assist", audience: "moov-money" });
  if (result.payload.scope !== "superadmin" || !result.payload.sub) throw new Error("Accès super administrateur invalide.");
  return result.payload.sub;
}

export const superAdminCookie = {
  name: "moov_superadmin",
  options: { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict" as const, path: "/", maxAge: 8 * 3600 },
};
