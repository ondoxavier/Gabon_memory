import { NextRequest, NextResponse } from "next/server";
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { clientKey, rateLimit } from "../../../../lib/server/rate-limit";
import { db, hasDatabase } from "../../../../lib/server/db";
import { sendOtp } from "../../../../lib/server/sms";
import { provisionalRole } from "../../../../lib/server/auth";
import { audit } from "../../../../lib/server/audit";
import { createRefreshToken, createSessionToken, refreshCookie, sessionCookie, type TokenRole } from "../../../../lib/server/session";
import {
  DEMO_OTP,
  demoAccessPassword,
  lookupProvisional,
  normalizeGabonPhone,
  normalizeOtp,
  passwordMatches,
} from "../../../../lib/provisional-users";
import { grantSuperAdmin, superAdminCode, superAdminCodeMatches } from "../../../../lib/server/super-admin";

function hash(code: string) {
  const secret = process.env.OTP_SECRET || process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("OTP_SECRET ou SESSION_SECRET doit être défini avec au moins 32 caractères.");
  }
  return createHmac("sha256", secret).update(code).digest("hex");
}

function demoAuthAllowed() {
  return process.env.NODE_ENV !== "production" || process.env.ALLOW_DEMO_AUTH === "true";
}

/** Accès POC : mot de passe d’accès obligatoire dès qu’il est configuré. */
function requireAccessPassword(body: { password?: unknown }): NextResponse | null {
  if (!demoAccessPassword()) {
    if (process.env.NODE_ENV === "production") {
      return NextResponse.json({ error: "Accès non configuré." }, { status: 503 });
    }
    // En local sans DEMO_ACCESS_PASSWORD, on laisse passer pour ne pas bloquer le dev.
    return null;
  }
  if (!passwordMatches(body.password)) {
    return NextResponse.json({ error: "Mot de passe d’accès incorrect." }, { status: 401 });
  }
  return null;
}

/**
 * Code confidentiel super administrateur, facultatif : vérifié dès l'envoi du
 * code de vérification pour signaler une erreur de saisie avant l'OTP.
 */
function checkSuperAdminCode(body: { adminCode?: unknown }): NextResponse | null {
  if (!String(body.adminCode ?? "").trim()) return null;
  if (!superAdminCode()) {
    return NextResponse.json({ error: "Accès super administrateur non configuré." }, { status: 503 });
  }
  if (!superAdminCodeMatches(body.adminCode)) {
    return NextResponse.json({ error: "Code super administrateur incorrect." }, { status: 401 });
  }
  return null;
}

/**
 * Le code super administrateur n'ouvre rien à un compte qui n'a pas le rôle
 * ADMIN : il complète le rôle, il ne le remplace pas.
 */
function superAdminRoleGate(requested: boolean, role: TokenRole): NextResponse | null {
  if (!requested || role === "ADMIN") return null;
  return NextResponse.json(
    { error: "L’accès super administrateur est réservé aux comptes administrateurs. Laissez le code vide pour une connexion ordinaire." },
    { status: 403 },
  );
}

/**
 * Passkey proposée à l'étape suivante seulement si elle peut servir : une
 * passkey déjà enregistrée pour ce numéro (connexion), ou la possibilité d'en
 * créer une (création de compte, qui demande la base des identifiants).
 */
async function passkeyState(userId: string | undefined) {
  if (!hasDatabase() || !userId) return { passkeyRegistered: false, passkeyEnrollment: false };
  const count = await db().webAuthnCredential.count({ where: { userId, revokedAt: null } }).catch(() => 0);
  return { passkeyRegistered: count > 0, passkeyEnrollment: true };
}

/** Identifiant en base d'un compte de démonstration (les passkeys y sont rattachées par numéro). */
async function databaseUserId(phone: string): Promise<string | undefined> {
  if (!hasDatabase()) return undefined;
  const user = await db().user.findUnique({ where: { phone }, select: { id: true } }).catch(() => null);
  return user?.id;
}

async function provisionalSession(userId: string, role: TokenRole, request: NextRequest, extra: Record<string, unknown>) {
  const accessToken = await createSessionToken(userId, role);
  const mobile = request.headers.get("x-client-type") === "mobile";
  const response = NextResponse.json({
    verified: true,
    provisional: true,
    expiresIn: 900,
    ...extra,
    ...(mobile ? { accessToken } : {}),
  });
  response.cookies.set(sessionCookie.name, accessToken, sessionCookie.options);
  return response;
}

const OTP_WINDOW_MS = 10 * 60_000;

/**
 * Plafonds anti-abus, sur 10 minutes : 20 requêtes par adresse IP, puis 5 envois
 * et 5 vérifications par numéro, comptés à part. Une connexion consomme un envoi
 * et une vérification : l'ancien plafond unique (5 par IP) bloquait dès la
 * deuxième connexion, alors que l'essai de codes en série reste limité à 5.
 */
function otpLimit(request: NextRequest, phone: string, verifying: boolean): NextResponse | null {
  const checks = [
    rateLimit(`otp:ip:${clientKey(request)}`, 20, OTP_WINDOW_MS),
    rateLimit(`otp:${verifying ? "verify" : "send"}:${phone || "?"}`, 5, OTP_WINDOW_MS),
  ];
  const blocked = checks.find((check) => !check.allowed);
  if (!blocked) return null;
  const minutes = Math.max(1, Math.ceil((blocked.retryAfter ?? 600) / 60));
  return NextResponse.json(
    { error: `Trop de tentatives de connexion. Réessayez dans ${minutes} minute${minutes > 1 ? "s" : ""}.` },
    { status: 429, headers: { "Retry-After": String(blocked.retryAfter) } },
  );
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const phone = normalizeGabonPhone(String(body.phone || ""));
  const limited = otpLimit(request, phone, Boolean(body.code));
  if (limited) return limited;
  const provisional = lookupProvisional(phone);

  const passwordGate = requireAccessPassword(body);
  if (passwordGate) return passwordGate;
  const adminGate = checkSuperAdminCode(body);
  if (adminGate) return adminGate;
  const superAdmin = Boolean(String(body.adminCode ?? "").trim());
  if (superAdmin && provisional) {
    const roleGate = superAdminRoleGate(true, await provisionalRole(provisional.id, provisional.phone));
    if (roleGate) return roleGate;
  }

  if (provisional && !demoAuthAllowed()) {
    return NextResponse.json({ error: "Les comptes de démonstration sont désactivés." }, { status: 403 });
  }

  if (!/^0[1-7]\d{6,7}$/.test(phone)) {
    return NextResponse.json({ error: "Numéro gabonais invalide" }, { status: 400 });
  }

  // ——— Vérification code ———
  if (body.code) {
    const code = normalizeOtp(body.code);
    if (provisional) {
      if (code !== DEMO_OTP) {
        return NextResponse.json({ error: "Code invalide.", verified: false }, { status: 400 });
      }
      const role = await provisionalRole(provisional.id, provisional.phone);
      const roleGate = superAdminRoleGate(superAdmin, role);
      if (roleGate) return roleGate;
      const response = await provisionalSession(provisional.id, role, request, {
        user: { ...provisional, role },
        role,
        superAdmin,
        hint: `Connecté en tant que ${provisional.displayName}`,
        ...(await passkeyState(await databaseUserId(phone))),
      });
      if (superAdmin) await grantSuperAdmin(response, provisional.id);
      await audit("auth.login", "session", "success", { actor: { id: provisional.id, role }, metadata: { superAdmin } });
      return response;
    }

    if (!hasDatabase()) {
      if (process.env.NODE_ENV === "production") {
        return NextResponse.json({ error: "Service d’authentification non configuré" }, { status: 503 });
      }
      return NextResponse.json({ verified: false, error: "Numéro non autorisé sur ce POC." }, { status: 403 });
    }

    const challenge = await db().otpChallenge.findFirst({
      where: { phone, verifiedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
    });
    if (!challenge || challenge.attempts >= 5) {
      return NextResponse.json({ error: "Code expiré ou trop de tentatives" }, { status: 400 });
    }
    const actual = Buffer.from(hash(code));
    const expected = Buffer.from(challenge.codeHash);
    const verified = actual.length === expected.length && timingSafeEqual(actual, expected);
    await db().otpChallenge.update({
      where: { id: challenge.id },
      data: verified ? { verifiedAt: new Date() } : { attempts: { increment: 1 } },
    });
    if (!verified) return NextResponse.json({ verified: false }, { status: 400 });
    const user = await db().user.upsert({ where: { phone }, update: {}, create: { phone } });
    const roleGate = superAdminRoleGate(superAdmin, user.role);
    if (roleGate) return roleGate;
    const accessToken = await createSessionToken(user.id, user.role);
    const refreshToken = await createRefreshToken(user.id);
    const mobile = request.headers.get("x-client-type") === "mobile";
    const response = NextResponse.json({
      verified: true,
      superAdmin,
      role: user.role,
      expiresIn: 900,
      ...(await passkeyState(user.id)),
      ...(mobile ? { accessToken, refreshToken } : {}),
    });
    response.cookies.set(sessionCookie.name, accessToken, sessionCookie.options);
    response.cookies.set(refreshCookie.name, refreshToken, refreshCookie.options);
    if (superAdmin) await grantSuperAdmin(response, user.id);
    await audit("auth.login", "session", "success", { actor: { id: user.id, role: user.role }, metadata: { superAdmin } });
    return response;
  }

  // ——— Envoi OTP ———
  if (!provisional && !hasDatabase()) {
    return NextResponse.json({ error: "Numéro non autorisé sur ce POC." }, { status: 403 });
  }

  const code = provisional || process.env.NODE_ENV !== "production" ? DEMO_OTP : String(randomInt(100000, 1000000));
  if (process.env.NODE_ENV === "production" && !hasDatabase() && !provisional) {
    return NextResponse.json({ error: "Service d’authentification non configuré" }, { status: 503 });
  }

  let challengeId = crypto.randomUUID();
  if (hasDatabase() && !provisional) {
    const challenge = await db().otpChallenge.create({
      data: { phone, codeHash: hash(code), expiresAt: new Date(Date.now() + 5 * 60_000) },
    });
    challengeId = challenge.id;
  }

  const delivery = provisional ? { mock: true } : await sendOtp(phone, code);

  // Aucun hint contenant l’OTP : le code n’est jamais communiqué par l’application.
  return NextResponse.json(
    {
      challengeId,
      expiresIn: 300,
      mock: "mock" in delivery ? delivery.mock : true,
      ...(provisional ? { provisional: true, userPreview: provisional.displayName } : {}),
    },
    { status: 201 },
  );
}
