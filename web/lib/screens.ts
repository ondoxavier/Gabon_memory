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
  // Réglages réels de l'API (quotas, modèles, mode vocal) : accès par code confidentiel.
  superadmin: "live",
};

export function screenAccess(screen: string): ScreenAccess {
  return SCREEN_ACCESS[screen] ?? "coming_soon";
}

export function isScreenOpen(screen: string) {
  return screenAccess(screen) !== "coming_soon";
}
