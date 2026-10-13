import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";
import { SCREEN_ROLES, homeScreenFor, screenAllowed, type ScreenRole } from "./lib/screens";

/**
 * Garde optimiste des pages réservées (espace conseiller, administration,
 * super administrateur). Elle lit le rôle porté par le jeton de session pour
 * éviter d'afficher un écran inutilisable ; elle ne protège aucune donnée :
 * chaque route d'API relit le rôle côté serveur (`requireRole`), qui reste la
 * référence. Sans cookie ou sans rôle dans le jeton, la page s'affiche et
 * l'application décide (connexion, accès refusé).
 */
const SESSION_COOKIE = "moov_session";

function isRole(value: unknown): value is ScreenRole {
  return value === "CUSTOMER" || value === "AGENT" || value === "ADMIN";
}

async function sessionRole(token: string): Promise<ScreenRole | undefined> {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) return undefined;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), { issuer: "moov-assist", audience: "moov-money" });
    if (payload.scope !== "customer") return undefined;
    return isRole(payload.role) ? payload.role : undefined;
  } catch {
    return undefined;
  }
}

export async function proxy(request: NextRequest) {
  const screen = request.nextUrl.pathname.replace(/^\/+/, "").split("/")[0];
  if (!SCREEN_ROLES[screen]) return NextResponse.next();
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return NextResponse.next();
  const role = await sessionRole(token);
  if (!role || screenAllowed(screen, role)) return NextResponse.next();
  return NextResponse.redirect(new URL(`/${homeScreenFor(role)}`, request.url));
}

export const config = {
  matcher: ["/admin", "/conseiller", "/superadmin"],
};
