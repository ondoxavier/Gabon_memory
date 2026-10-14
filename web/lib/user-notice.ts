/**
 * Messages affichés au client (notifications, bulles d'erreur). Les erreurs
 * techniques (clé, port, WebSocket, code HTTP, nom de moteur) restent dans la
 * console pour nos tests ; le client lit une phrase simple et utile.
 */

const SERVICE_DOWN = "Le service est momentanément indisponible. Merci de réessayer dans un instant.";
const VOICE_DOWN = "La conversation vocale est momentanément indisponible. Vous pouvez écrire votre question.";
const LIVE_CUT = "La conversation vocale s’est interrompue. Touchez le visage pour reprendre.";
const GENERIC = "Une erreur est survenue. Merci de réessayer.";

const RULES: Array<[RegExp, string]> = [
  [/session live termin|live interrompu|connexion live (interrompue|fermée)|retouchez la bulle|code \d{3,4}\b/i, LIVE_CUT],
  [/gemini|grok|openai|xai\b|api[_ -]?key|_KEY\b|quota|resource[_ ]exhausted|websockets? |socks|proxy|live error|live indisponible/i, VOICE_DOWN],
  [/fastapi|uvicorn|:\d{4}\b|localhost|127\.0\.0\.1|websocket|failed to fetch|networkerror|load failed|\b50[0-4]\b|service indisponible|api .*indisponible/i, SERVICE_DOWN],
  [/\bstt\b|whisper|speechrecognition|navigateur stt/i, "Micro indisponible. Vous pouvez écrire votre question."],
  [/notallowed|permission|micro/i, "Autorisez l’accès au micro pour parler à l’assistante."],
  [/trop de (messages|requêtes)|429/i, "Trop de demandes en peu de temps. Merci de réessayer dans un instant."],
  [/traceback|exception|typeerror|syntaxerror|undefined|null\b|json|\[object |https?:\/\//i, GENERIC],
];

/** Traduit un message brut en phrase pour le client ; un message déjà clair passe tel quel. */
export function toUserNotice(raw: unknown): string {
  const text = (typeof raw === "string" ? raw : raw instanceof Error ? raw.message : "").trim();
  if (!text) return GENERIC;
  for (const [pattern, friendly] of RULES) {
    if (pattern.test(text)) return friendly;
  }
  return text.length > 180 ? GENERIC : text;
}

/** Temps de lecture : environ 60 ms par caractère, entre 5 et 10 secondes. */
export function noticeDuration(text: string): number {
  return Math.min(10_000, Math.max(5_000, 1_800 + text.length * 60));
}
