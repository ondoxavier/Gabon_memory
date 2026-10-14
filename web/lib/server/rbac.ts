import type { NextRequest } from "next/server";
import { sessionUser, type AuthenticatedUser } from "./auth";
import { DomainError } from "./route";
import { USER_ROLES, isUserRole, type UserRole } from "../provisional-users";
import { sandboxAccountSeed } from "../sandbox-dataset";

export type Role = UserRole;
export { USER_ROLES as ROLES, isUserRole as isRole };

/** Acteur authentifié, avec son rôle relu côté serveur. */
export type Actor = AuthenticatedUser & { displayName: string };

export const ROLE_LABELS: Record<Role, string> = {
  CUSTOMER: "Client",
  AGENT: "Conseiller",
  ADMIN: "Administrateur",
};

function withDisplayName(user: AuthenticatedUser): Actor {
  const seed = sandboxAccountSeed(user.id) ?? sandboxAccountSeed(user.phone);
  return { ...user, displayName: user.displayName || seed?.displayName || "Utilisateur Moov" };
}

/**
 * Session obligatoire, sans repli de développement : toute route qui agit au
 * nom de quelqu'un (assistant, dossiers, administration) passe par ici.
 */
export async function requireSession(request: NextRequest): Promise<Actor> {
  const user = await sessionUser(request);
  if (!user) throw new DomainError("Connectez-vous pour continuer : votre session est absente ou a expiré.", 401);
  return withDisplayName(user);
}

/**
 * Garde de rôle de référence pour les routes d'API. Le rôle est relu en base
 * (ou dans le jeu de démonstration) à chaque appel ; les gardes de page
 * (`proxy.ts`, navigation) ne sont qu'un confort d'affichage.
 */
export async function requireRole(request: NextRequest, roles: readonly Role[]): Promise<Actor> {
  const actor = await requireSession(request);
  if (!roles.includes(actor.role)) {
    throw new DomainError(
      roles.includes("AGENT") ? "Espace réservé aux conseillers et aux administrateurs." : "Espace réservé aux administrateurs.",
      403,
    );
  }
  return actor;
}

/**
 * Numéro partiellement masqué pour les fiches conseiller : assez pour
 * reconnaître un client au téléphone, pas assez pour l'exploiter hors dossier.
 */
export function maskPhone(phone: string): string {
  const digits = (phone || "").replace(/\D/g, "");
  if (digits.length < 4) return "•• •• •• ••";
  return `${digits.slice(0, 2)} •• •• ${digits.slice(-2)}`;
}
