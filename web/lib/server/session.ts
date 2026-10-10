import { SignJWT, jwtVerify } from "jose";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { db, hasDatabase } from "./db";

const encoder = new TextEncoder();
function secret() {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32) throw new Error("SESSION_SECRET doit contenir au moins 32 caractères.");
  return encoder.encode(value);
}

export async function createSessionToken(userId: string) {
  return new SignJWT({ sub: userId, scope: "customer" }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("24h").setIssuer("moov-assist").setAudience("moov-money").sign(secret());
}

export async function createLiveToken(userId: string) {
  return new SignJWT({ sub: userId, scope: "assistant:live" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("5m")
    .setIssuer("moov-assist")
    .setAudience("moov-money")
    .sign(secret());
}

export async function verifySessionToken(token: string) {
  const result = await jwtVerify(token, secret(), { issuer: "moov-assist", audience: "moov-money" });
  return result.payload.sub;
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
  const record = await db().refreshToken.findUnique({ where: { tokenHash: hashRefreshToken(token) } });
  if (!record || record.revokedAt || record.expiresAt <= new Date()) throw new Error("Jeton de renouvellement invalide ou expiré.");
  await db().refreshToken.update({ where: { id: record.id }, data: { revokedAt: new Date(), lastUsedAt: new Date() } });
  return { userId: record.userId, refreshToken: await createRefreshToken(record.userId), accessToken: await createSessionToken(record.userId) };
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
