/**
 * Ayem au plus près de l'icône (PWA) : raccourcis du manifeste et partage vers
 * Moov Assist. Le navigateur ne laisse pas une page écouter en arrière-plan ni
 * s'afficher par-dessus une autre application ; la PWA s'ouvre donc directement
 * sur Ayem, à l'écoute ou avec la demande préparée.
 *
 * Partage : le service worker reçoit le contenu partagé (texte, lien, fiche de
 * contact) et le garde dans le cache du navigateur, jamais dans l'adresse : rien
 * ne part vers le serveur avant que la personne ne l'envoie à Ayem.
 */

export type AyemLaunch = "ecoute" | "envoyer" | "retrait" | "solde" | "partage";

const LAUNCHES: readonly AyemLaunch[] = ["ecoute", "envoyer", "retrait", "solde", "partage"];

/** Paramètre `?ayem=` des raccourcis de l'icône ; toute autre valeur est ignorée. */
export function readAyemLaunch(search: string): AyemLaunch | null {
  const value = new URLSearchParams(search || "").get("ayem");
  return LAUNCHES.find((l) => l === value) ?? null;
}

/** Exemple montré pendant l'écoute, selon le raccourci. */
export const AYEM_LAUNCH_HINTS: Record<"ecoute" | "envoyer" | "retrait", string> = {
  ecoute: "Une question, un envoi, un retrait…",
  envoyer: "Par exemple : « Envoie 5 000 francs à Maman »",
  retrait: "Par exemple : « Retrait de 10 000 francs chez le marchand M0001 »",
};

/** Le raccourci « Mon solde » pose la question directement. */
export const BALANCE_PROMPT = "Quel est mon solde ?";

export const SHARE_CACHE = "ayem-partage";
export const SHARE_KEY = "/__ayem_partage";

export type SharedPayload = { title?: string; text?: string; url?: string; vcard?: string };

/** Numéro gabonais local (8 ou 9 chiffres), comme `gabonPhone` ; null sinon. */
export function gabonDigits(raw: string): string | null {
  let digits = (raw || "").replace(/\D/g, "");
  if (digits.startsWith("241") && digits.length > 9) digits = digits.slice(3);
  if (digits.length === 8 && /^[1-7]/.test(digits)) digits = `0${digits}`;
  return /^0[1-7]\d{6,7}$/.test(digits) ? digits : null;
}

/** Fiche de contact partagée (vCard) : le nom et le premier numéro gabonais, rien d'autre. */
export function parseVCard(vcard: string): { name: string; phone: string } | null {
  const lines = (vcard || "").replace(/\r\n[ \t]/g, "").split(/\r?\n/);
  let name = "";
  let phone: string | null = null;
  for (const line of lines) {
    const [key, ...rest] = line.split(":");
    const value = rest.join(":").trim();
    const field = (key || "").split(";")[0]!.toUpperCase();
    if (field === "FN" && !name) name = value.replace(/\\,/g, ",").slice(0, 60);
    if (field === "TEL" && !phone) phone = gabonDigits(value.replace(/^tel:/i, ""));
  }
  return phone ? { name, phone } : null;
}

/**
 * Demande préparée pour Ayem à partir d'un partage : un contact ou un numéro devient
 * un envoi à compléter, un code marchand un retrait, le reste reste tel quel.
 */
export function sharedPrompt(shared: SharedPayload): string {
  const contact = shared.vcard ? parseVCard(shared.vcard) : null;
  if (contact) return `Envoie au ${contact.phone}${contact.name ? ` (${contact.name})` : ""} `;
  const text = [shared.title, shared.text, shared.url].filter(Boolean).join(" ").replace(/\s+/g, " ").trim().slice(0, 200);
  if (!text) return "";
  const merchant = /\bM\s?(\d{3,5})\b/i.exec(text);
  if (merchant) return `Retrait chez le marchand M${merchant[1]} de `;
  const phoneMatch = /(?:\+?241[\s.-]*)?0?[1-7](?:[\s.-]*\d){6,7}/.exec(text);
  const phone = phoneMatch ? gabonDigits(phoneMatch[0]) : null;
  if (phone) return `Envoie au ${phone} `;
  return text;
}

/** Contenu partagé laissé par le service worker ; lu une seule fois, puis effacé. */
export async function takeSharedPayload(): Promise<SharedPayload | null> {
  if (typeof caches === "undefined") return null;
  try {
    const cache = await caches.open(SHARE_CACHE);
    const response = await cache.match(SHARE_KEY);
    if (!response) return null;
    await cache.delete(SHARE_KEY);
    return (await response.json()) as SharedPayload;
  } catch {
    return null;
  }
}

/**
 * Le navigateur laisse-t-il jouer le son sans geste ? (PWA installée, ou site déjà
 * utilisé). Sinon, l'écoute attend un toucher : sans lui, le micro du Live resterait muet.
 */
export async function audioStartsWithoutTap(): Promise<boolean> {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return false;
    const ctx = new Ctx();
    const running = ctx.state === "running";
    await ctx.close().catch(() => undefined);
    if (!running) return false;
    const permissions = navigator.permissions as Permissions | undefined;
    const mic = await permissions?.query({ name: "microphone" as PermissionName }).catch(() => null);
    return mic?.state === "granted";
  } catch {
    return false;
  }
}
