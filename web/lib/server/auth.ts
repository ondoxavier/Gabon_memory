import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { db, hasDatabase } from "./db";
import { sessionCookie, verifySessionClaims } from "./session";
import { PROVISIONAL_USERS, isUserRole, type UserRole } from "../provisional-users";
import { sandboxAccountSeed } from "../sandbox-dataset";

export class AuthenticationError extends Error {}

export type AuthenticatedUser = { id: string; phone: string; role: UserRole; displayName?: string };

/**
 * Rôles modifiés par un administrateur en l'absence de base de données. Même
 * logique que le portefeuille simulé (`sandbox/ledger.ts`) : une projection en
 * mémoire, propre au processus, pour que la démonstration reste complète sur un
 * poste sans Postgres. Avec `DATABASE_URL`, la base fait foi.
 */
const demoRoleOverrides = new Map<string, UserRole>();

export function setDemoRole(userId: string, role: UserRole) {
  demoRoleOverrides.set(userId, role);
}

/** Réservé aux tests : rétablit les rôles du jeu de démonstration. */
export function resetDemoRoles() {
  demoRoleOverrides.clear();
}

/**
 * Rôle effectif, relu côté serveur à chaque requête : la base quand elle
 * existe, sinon le jeu de démonstration corrigé des changements faits par un
 * administrateur. Le rôle porté par un jeton n'est jamais une preuve.
 */
export async function resolveRole(userId: string, phone?: string): Promise<UserRole> {
  if (hasDatabase()) {
    const record =
      (await db().user.findUnique({ where: { id: userId }, select: { role: true } })) ??
      (phone ? await db().user.findUnique({ where: { phone }, select: { role: true } }) : null);
    if (record) return record.role;
  }
  const override = demoRoleOverrides.get(userId);
  if (override) return override;
  const seed = sandboxAccountSeed(userId) ?? (phone ? sandboxAccountSeed(phone) : undefined);
  return seed && isUserRole(seed.role) ? seed.role : "CUSTOMER";
}

/**
 * Rôles AGENT et ADMIN des comptes provisoires de démonstration. Ces comptes
 * se connectent avec le mot de passe d'accès partagé et le code de
 * vérification du jeu de données : en production, ce secret partagé ne suffit
 * pas à ouvrir un espace conseiller ou administrateur, sauf autorisation
 * explicite par `DEMO_PRIVILEGED_ROLES=1`. Hors production, rien ne change.
 */
export function demoPrivilegedRolesAllowed(): boolean {
  if (process.env.NODE_ENV !== "production") return true;
  const flag = (process.env.DEMO_PRIVILEGED_ROLES || "").trim().toLowerCase();
  return flag === "1" || flag === "true";
}

/** Rôle effectif d'un compte provisoire : ramené à CUSTOMER quand les rôles privilégiés ne sont pas autorisés. */
export async function provisionalRole(userId: string, phone?: string): Promise<UserRole> {
  const role = await resolveRole(userId, phone);
  return role === "CUSTOMER" || demoPrivilegedRolesAllowed() ? role : "CUSTOMER";
}

function bearerOrCookie(request: NextRequest) {
  const authorization = request.headers.get("authorization");
  const bearer = authorization?.startsWith("Bearer ") ? authorization.slice(7).trim() : undefined;
  return bearer || request.cookies.get(sessionCookie.name)?.value;
}

/**
 * Utilisateur de la session. Seul un jeton de portée « session » est accepté
 * (voir `verifySessionClaims`) ; le rôle renvoyé est relu côté serveur.
 */
export async function sessionUser(request: NextRequest): Promise<AuthenticatedUser | undefined> {
  const token = bearerOrCookie(request);
  if (!token) return undefined;
  let userId: string;
  try {
    userId = (await verifySessionClaims(token)).sub;
  } catch {
    // Un cookie expiré, mal formé ou d'une autre portée vaut absence de session.
    return undefined;
  }
  const provisional = Object.values(PROVISIONAL_USERS).find((u) => u.id === userId);
  if (provisional) {
    return {
      id: provisional.id,
      phone: provisional.phone,
      displayName: provisional.displayName,
      role: await provisionalRole(provisional.id, provisional.phone),
    };
  }
  if (hasDatabase()) {
    const user = await db().user.findUnique({ where: { id: userId }, select: { id: true, phone: true, role: true, displayName: true } });
    if (user) return { id: user.id, phone: user.phone, role: user.role, displayName: user.displayName ?? undefined };
  }
  return undefined;
}

export async function authenticatedUser(request: NextRequest, developmentPhone?: string): Promise<AuthenticatedUser> {
  const user = await sessionUser(request);
  if (user) return user;

  // Repli de développement historique (écrans du socle appelés sans session) :
  // il ne donne jamais qu'un rôle client, quel que soit le numéro désigné.
  if (process.env.NODE_ENV !== "production" && developmentPhone) {
    const phone = developmentPhone.replace(/\s/g, "");
    if (hasDatabase()) {
      const record = await db().user.upsert({ where: { phone }, update: {}, create: { phone }, select: { id: true, phone: true } });
      return { ...record, role: "CUSTOMER" };
    }
    return { id: phone, phone, role: "CUSTOMER" };
  }
  throw new AuthenticationError("Session expirée ou absente.");
}

/** Clé partagée des appels de service (FastAPI vers le socle), comparée à temps constant. */
export function serviceKeyValid(request: NextRequest): boolean {
  const expected = (process.env.SERVICE_API_KEY || "").trim();
  const provided = (request.headers.get("x-service-key") || "").trim();
  if (!expected || !provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Authentifie un appel de service à service — aujourd'hui l'assistant FastAPI
 * qui escalade une conversation. La clé partagée remplace la session
 * utilisateur, mais le compte visé doit être désigné explicitement : aucun
 * service ne peut agir sans savoir pour qui. Le rôle est toujours celui d'un
 * client : la clé de service n'ouvre aucun espace conseiller ni administrateur.
 */
export async function serviceUser(request: NextRequest, phone: string): Promise<AuthenticatedUser> {
  if (!serviceKeyValid(request)) throw new AuthenticationError("Clé de service invalide.");

  const normalized = phone.replace(/\s/g, "");
  const provisional = Object.values(PROVISIONAL_USERS).find((user) => user.phone === normalized);
  if (hasDatabase()) {
    const record = await db().user.upsert({
      where: { phone: normalized },
      update: {},
      create: { phone: normalized, displayName: provisional?.displayName, locale: provisional?.locale ?? "fr" },
      select: { id: true, phone: true },
    });
    return { ...record, role: "CUSTOMER" };
  }
  return { id: provisional?.id ?? normalized, phone: normalized, role: "CUSTOMER" };
}

export function authenticationStatus(error: unknown) {
  return error instanceof AuthenticationError ? 401 : 500;
}
