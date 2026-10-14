import { timingSafeEqual } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { DomainError } from "./route";
import { requireSession } from "./rbac";
import { createSuperAdminToken, superAdminCookie, verifySuperAdminToken } from "./session";

/** Code confidentiel de l'espace super administrateur, lu uniquement côté serveur. */
export function superAdminCode(): string {
  return (process.env.SUPER_ADMIN_CODE || "").trim();
}

export function superAdminCodeMatches(candidate: unknown): boolean {
  const expected = superAdminCode();
  if (!expected) return false;
  const actual = Buffer.from(String(candidate ?? "").trim());
  const target = Buffer.from(expected);
  return actual.length === target.length && timingSafeEqual(actual, target);
}

/** Pose le jeton super administrateur sur la réponse de connexion. */
export async function grantSuperAdmin(response: NextResponse, userId: string) {
  response.cookies.set(superAdminCookie.name, await createSuperAdminToken(userId), superAdminCookie.options);
}

export function revokeSuperAdmin(response: NextResponse) {
  response.cookies.set(superAdminCookie.name, "", { ...superAdminCookie.options, maxAge: 0, expires: new Date(0) });
}

/** Vrai si la requête porte un accès super administrateur valide pour l'utilisateur connecté. */
export async function isSuperAdmin(request: NextRequest, userId: string): Promise<boolean> {
  const token = request.cookies.get(superAdminCookie.name)?.value;
  if (!token) return false;
  try {
    return (await verifySuperAdminToken(token)) === userId;
  } catch {
    return false;
  }
}

/**
 * Super administrateur = rôle ADMIN relu côté serveur ET jeton dédié obtenu
 * avec le code confidentiel. Le code seul ne suffit jamais : un compte client
 * qui le connaîtrait reste refusé.
 */
export async function requireSuperAdmin(request: NextRequest) {
  const user = await requireSession(request);
  if (user.role !== "ADMIN" || !(await isSuperAdmin(request, user.id))) {
    throw new DomainError("Accès réservé au super administrateur.", 403);
  }
  return user;
}
