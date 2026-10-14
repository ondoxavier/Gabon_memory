/**
 * Engagements de service des réclamations, sans dépendance serveur : le module
 * est partagé entre le socle (`ticketing.ts`, échéance des dossiers) et
 * l'écran Assistance, qui affiche exactement le même délai au client.
 */

/** Délai de première réponse annoncé au client et échéance de chaque dossier. */
export const FIRST_RESPONSE_HOURS = 24;
