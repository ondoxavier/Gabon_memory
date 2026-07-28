/**
 * Assemble les fragments Gemini Live (input/outputTranscription).
 * Les deltas portent souvent un espace initial (" mais") ; certains omettent
 * l’espace entre mots. Gère aussi les mises à jour cumulatives.
 */
export function appendLiveTranscript(prev: string, chunk: string): string {
  if (!chunk || !chunk.trim()) return prev;

  if (prev && (chunk.startsWith(prev) || chunk.startsWith(prev.trimEnd()))) {
    return chunk;
  }
  if (prev.endsWith(chunk)) return prev;

  if (!prev) return chunk.replace(/^\s+/, "");

  // Gemini envoie souvent le séparateur en tête du fragment.
  if (/^\s/.test(chunk)) return prev + chunk;

  const prevApostrophe = /['’]$/.test(prev);
  const prevWord = /[A-Za-zÀ-ÿ0-9]$/.test(prev);
  const nextWord = /^[A-Za-zÀ-ÿ0-9]/.test(chunk);
  if (prevWord && nextWord && !prevApostrophe) {
    return `${prev} ${chunk}`;
  }
  return prev + chunk;
}
