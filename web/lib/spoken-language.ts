/**
 * Indice de langue envoyé avec la prise vocale suivante (mode tour).
 *
 * Ce n'est qu'une amorce pour la transcription : la langue de réponse reste
 * décidée par l'API (`api/app/language_rules.py`, source unique). Un indice
 * « fr » ne fait jamais taire OBIANG, et un indice « fang » ne fait jamais
 * parler Ayem en fang.
 *
 * L'indice ne doit pas être collant : il ne passe au fang que lorsque la
 * réponse est réellement portée par OBIANG (au yipunu si c'est MOUSSAVOU, au
 * myènè si c'est IGONDJO), et
 * revient au français dès qu'Ayem répond. Sans cela, un seul tour en fang
 * orientait toutes les transcriptions suivantes vers le fang.
 */
export type SpokenHint = "fr" | "en" | "fang" | "punu" | "myene";

export function nextSpokenHint(reply: { personaId?: string | null; detectedLanguage?: string | null }): SpokenHint {
  const persona = (reply.personaId || "").toLowerCase();
  if (persona === "obiang") return "fang";
  if (persona === "moussavou") return "punu";
  if (persona === "igondjo") return "myene";
  // Ayem répond : français, ou anglais si l'API a reconnu de l'anglais.
  return (reply.detectedLanguage || "").toLowerCase() === "en" ? "en" : "fr";
}
