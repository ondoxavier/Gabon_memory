/**
 * Corps envoyé à /api/escalate depuis la scène de l'assistant.
 *
 * L'espace conseiller affiche `summary` dans la liste des dossiers : il reste
 * court et lisible (le motif seul). Le contexte détaillé (dernier message,
 * échanges récents) va dans `reason`, enregistré comme description du dossier.
 */

/** Motif lisible dans la liste de l'espace conseiller. */
export const ESCALATE_SUMMARY_MAX = 160;
/** Plafond du motif détaillé accepté par /api/escalate. */
export const ESCALATE_REASON_MAX = 2000;

export const DEFAULT_ESCALATE_MOTIVE = "Le client demande à parler à un conseiller.";

export type EscalateLine = { speaker: string; text: string };

export type EscalateBody = {
  conversationId?: string;
  reason: string;
  summary: string;
};

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

export function buildEscalateBody(input: {
  motive?: string;
  lastMessage?: string;
  recent?: readonly EscalateLine[];
  conversationId?: string;
}): EscalateBody {
  const motive = oneLine(input.motive || "") || DEFAULT_ESCALATE_MOTIVE;
  const summary =
    motive.length > ESCALATE_SUMMARY_MAX ? `${motive.slice(0, ESCALATE_SUMMARY_MAX - 1).trimEnd()}…` : motive;
  const transcript = (input.recent || [])
    .slice(-8)
    .map((line) => `${line.speaker} : ${oneLine(line.text).slice(0, 200)}`)
    .join("\n");
  const last = oneLine(input.lastMessage || "");
  const reason = [motive, last ? `Dernier message : ${last.slice(0, 400)}` : "", transcript ? `Échanges récents :\n${transcript}` : ""]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, ESCALATE_REASON_MAX);
  return { ...(input.conversationId ? { conversationId: input.conversationId } : {}), reason, summary };
}
