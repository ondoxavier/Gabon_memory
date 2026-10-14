/**
 * Ouverture des écrans produit.
 *
 * - `live`    : branché sur des données réelles de bout en bout.
 * - `sandbox` : socle complet, accessible, avec badge « Mode démonstration »
 *               tant que les API Moov Gabon ne sont pas branchées.
 * - `coming_soon` : hors périmètre du socle, conserve `ComingSoonBarrier`.
 */
export type ScreenAccess = "live" | "sandbox" | "coming_soon";

export const SCREEN_ACCESS: Record<string, ScreenAccess> = {
  auth: "live",
  assistant: "live",
  dashboard: "live",
  payments: "sandbox",
  support: "sandbox",
  kyc: "sandbox",
  security: "sandbox",
  // Backend réel (événements de domaine), déverrouillé pour le parcours de démo finale.
  notifications: "sandbox",
  // Backend réel (lib/server/crm.ts : personnalisation + souscription persistée),
  // barrière « bientôt » levée lors de la recette UX (fix/recette-ux-errors).
  offers: "sandbox",
  profile: "sandbox",
  admin: "sandbox",
  // File des dossiers escaladés : base Postgres si présente, sinon registre en mémoire.
  conseiller: "sandbox",
  // Réglages réels de l'API (quotas, modèles, mode vocal) : accès par code confidentiel.
  superadmin: "live",
};

export type ScreenRole = "CUSTOMER" | "AGENT" | "ADMIN";

/**
 * Écrans réservés à certains rôles. Ce tableau sert à la navigation et aux
 * redirections de page ; les routes d'API appliquent leur propre garde
 * (`requireRole`), qui reste la seule référence de sécurité.
 */
export const SCREEN_ROLES: Record<string, readonly ScreenRole[]> = {
  conseiller: ["AGENT", "ADMIN"],
  admin: ["ADMIN"],
  superadmin: ["ADMIN"],
};

export function screenAllowed(screen: string, role: ScreenRole | undefined): boolean {
  const roles = SCREEN_ROLES[screen];
  if (!roles) return true;
  return Boolean(role && roles.includes(role));
}

/** Écran d'arrivée après connexion, propre à chaque espace. */
export function homeScreenFor(role: ScreenRole | undefined): string {
  return role === "AGENT" ? "conseiller" : "assistant";
}

export function screenAccess(screen: string): ScreenAccess {
  return SCREEN_ACCESS[screen] ?? "coming_soon";
}

export function isScreenOpen(screen: string) {
  return screenAccess(screen) !== "coming_soon";
}
