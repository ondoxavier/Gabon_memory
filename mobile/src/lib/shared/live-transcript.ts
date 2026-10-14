// Copie de web/lib/live-transcript.ts : garder les deux fichiers identiques (vérifié par mobile/tests/voice-rules.test.ts).
/**
 * Assemble les fragments Gemini Live (input/outputTranscription).
 * Les deltas portent souvent un espace initial (" mais") ; certains omettent
 * l’espace entre mots. Gère aussi les mises à jour cumulatives.
 */
import { repairSpokenText, shouldGlueWords } from "./speech-repair";

export function appendLiveTranscript(prev: string, chunk: string): string {
  if (!chunk || !chunk.trim()) return prev;

  if (prev && (chunk.startsWith(prev) || chunk.startsWith(prev.trimEnd()))) {
    return repairSpokenText(chunk);
  }
  if (prev.endsWith(chunk)) return prev;

  if (!prev) return repairSpokenText(chunk.replace(/^\s+/, ""));

  // Gemini envoie souvent le séparateur en tête du fragment.
  if (/^\s/.test(chunk)) return repairSpokenText(prev + chunk);

  const prevApostrophe = /['’]$/.test(prev);
  const prevWord = /[A-Za-zÀ-ÿ0-9]$/.test(prev);
  const nextWord = /^[A-Za-zÀ-ÿ0-9]/.test(chunk);
  if (prevWord && nextWord && !prevApostrophe) {
    const glued = shouldGlueWords(prev, chunk) ? prev + chunk : `${prev} ${chunk}`;
    return repairSpokenText(glued);
  }
  return repairSpokenText(prev + chunk);
}
