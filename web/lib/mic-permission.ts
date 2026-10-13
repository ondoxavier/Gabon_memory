/**
 * Micro refusé ou absent : reconnaître la cause pour sortir de la boucle.
 *
 * Avant, un refus du micro renvoyait « Touchez la bulle pour autoriser le
 * micro » ; le toucher échouait aussitôt (le refus est mémorisé par le
 * navigateur), et ainsi de suite. Nous distinguons désormais les causes pour
 * basculer vers ce qui marche sans micro (tuiles, texte, conseiller) et
 * afficher l'aide adaptée.
 */

export type MicProblem = "denied" | "missing" | "busy" | "unavailable";

const DENIED = new Set(["NotAllowedError", "PermissionDeniedError", "SecurityError"]);
const MISSING = new Set(["NotFoundError", "DevicesNotFoundError", "OverconstrainedError"]);
const BUSY = new Set(["NotReadableError", "TrackStartError", "AbortError"]);

/** Cause d'un échec d'accès au micro, ou null si l'erreur ne concerne pas le micro. */
export function micProblem(error: unknown): MicProblem | null {
  const name =
    error && typeof error === "object" && "name" in error && typeof (error as { name: unknown }).name === "string"
      ? (error as { name: string }).name
      : "";
  if (DENIED.has(name)) return "denied";
  if (MISSING.has(name)) return "missing";
  if (BUSY.has(name)) return "busy";
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  if (/not[- ]?allowed|permission|denied/i.test(message)) return "denied";
  if (/requested device not found|no (audio|microphone)|aucun micro/i.test(message)) return "missing";
  if (/mediadevices|getusermedia is not|getUserMedia.*undefined/i.test(message)) return "unavailable";
  return null;
}

/** Erreurs de la dictée du navigateur (`SpeechRecognition.onerror`) qui signifient un micro refusé. */
export function recognitionMicProblem(code?: string | null): MicProblem | null {
  if (code === "not-allowed" || code === "service-not-allowed") return "denied";
  if (code === "audio-capture") return "missing";
  return null;
}

/** Le navigateur expose-t-il l'accès au micro (contexte sécurisé, API présente) ? */
export function micApiAvailable(): boolean {
  return typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
}
