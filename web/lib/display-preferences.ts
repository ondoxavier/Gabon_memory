/**
 * Préférences d'affichage de la scène de l'assistante, propres à l'appareil.
 *
 * - Langue d'affichage (« Ma langue ») : elle ordonne les tuiles, les puces et
 *   les consignes. Elle ne décide JAMAIS de la langue de réponse : c'est l'API
 *   (`api/app/language_rules.py`) qui tranche à chaque tour, d'après ce que la
 *   personne a réellement dit ou écrit.
 * - Affichage simple ou complet : simple par défaut pour un client, complet et
 *   non modifiable pour un conseiller ou un administrateur.
 *
 * Stockage local seulement, et toujours sous try/catch : en navigation privée,
 * avec des données de site bloquées ou pendant une capture, l'accès lève une
 * exception ou renvoie vide ; la scène doit alors fonctionner avec les défauts.
 */
import type { DisplayLanguage } from "./assist-tiles";

export type Role = "CUSTOMER" | "AGENT" | "ADMIN";
export type ViewMode = "simple" | "full";

export const DISPLAY_LANGUAGE_KEY = "moov-assist-langue";
export const VIEW_MODE_KEY = "moov-assist-affichage";

type ReadStore = Pick<Storage, "getItem">;
type WriteStore = Pick<Storage, "setItem">;

/** Stockage local du navigateur, ou null s'il est inaccessible. */
export function browserStorage(): Storage | null {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

function read(key: string, store: ReadStore | null): string | null {
  if (!store) return null;
  try {
    return store.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string, store: WriteStore | null): void {
  if (!store) return;
  try {
    store.setItem(key, value);
  } catch {
    /* préférence non mémorisée : la scène garde le choix pour la session en cours */
  }
}

const LANGS: readonly DisplayLanguage[] = ["fr", "fang", "punu"];

/** Langue d'affichage mémorisée, ou null au premier usage (l'écran « Ma langue » s'ouvre alors). */
export function readDisplayLanguage(store: ReadStore | null = browserStorage()): DisplayLanguage | null {
  const value = read(DISPLAY_LANGUAGE_KEY, store);
  return value && (LANGS as readonly string[]).includes(value) ? (value as DisplayLanguage) : null;
}

export function writeDisplayLanguage(lang: DisplayLanguage, store: WriteStore | null = browserStorage()): void {
  write(DISPLAY_LANGUAGE_KEY, lang, store);
}

/** Rôle reçu de l'application ; une valeur absente ou inconnue vaut client (le cas le plus protecteur). */
export function normalizeRole(role?: string | null): Role {
  return role === "AGENT" || role === "ADMIN" ? role : "CUSTOMER";
}

/** Le conseiller et l'administrateur ont besoin de tout l'outillage : affichage complet imposé. */
export function roleAllowsSimple(role?: string | null): boolean {
  return normalizeRole(role) === "CUSTOMER";
}

/** Affichage à utiliser : choix mémorisé du client, simple par défaut ; complet pour les autres rôles. */
export function readViewMode(role?: string | null, store: ReadStore | null = browserStorage()): ViewMode {
  if (!roleAllowsSimple(role)) return "full";
  return read(VIEW_MODE_KEY, store) === "full" ? "full" : "simple";
}

export function writeViewMode(mode: ViewMode, store: WriteStore | null = browserStorage()): void {
  write(VIEW_MODE_KEY, mode, store);
}

/** Repère affiché quand la scène sert un conseiller ou un administrateur. */
export function roleBadge(role?: string | null): string | null {
  const r = normalizeRole(role);
  if (r === "AGENT") return "Mode conseiller";
  if (r === "ADMIN") return "Mode administrateur";
  return null;
}

/** L'écran « Ma langue » s'ouvre tout seul au premier usage d'un client seulement. */
export function shouldAskDisplayLanguage(role: string | null | undefined, stored: DisplayLanguage | null): boolean {
  return roleAllowsSimple(role) && stored === null;
}
