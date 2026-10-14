/**
 * Personnages d'Ayem par langue natale, tels que l'API les annonce dans `persona`
 * (même table que `web/lib/personas.ts`). OBIANG parle fang, MOUSSAVOU yipunu,
 * IGONDJO myènè ; Ayem reste l'assistante et parle français.
 */

export type PersonaId = "ayem" | "obiang" | "moussavou" | "igondjo";

export type Persona = {
  id: PersonaId;
  name: string;
  /** Code langue annoncé par l'API (`fang`, `punu`, `myene`, `fr`). */
  language: string;
  /** Libellé affiché. */
  label: string;
  /**
   * Salutation qui déclenche la présentation enregistrée du personnage
   * (`PRESENTATION_PROMPTS` de `web/lib/assist-tiles.ts`).
   */
  greeting?: string;
};

export const AYEM: Persona = { id: "ayem", name: "Ayem", language: "fr", label: "français" };

const NATIVE: Record<Exclude<PersonaId, "ayem">, Persona> = {
  obiang: { id: "obiang", name: "OBIANG", language: "fang", label: "fang", greeting: "Mbolo Obiang" },
  moussavou: { id: "moussavou", name: "MOUSSAVOU", language: "punu", label: "yipunu", greeting: "Marambura Moussavou" },
  igondjo: { id: "igondjo", name: "IGONDJO", language: "myene", label: "myènè", greeting: "Mbolwani Igondjo" },
};

export const STAGE: Persona[] = [AYEM, NATIVE.obiang, NATIVE.moussavou, NATIVE.igondjo];

/** Objet `persona` de l'API → personnage connu ; un objet inconnu ou incomplet est ignoré. */
export function asPersona(raw: unknown): Persona | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const id = typeof row.id === "string" ? row.id.toLowerCase() : "";
  const known = NATIVE[id as keyof typeof NATIVE];
  if (!known) return null;
  return { ...known, name: typeof row.name === "string" && row.name ? row.name : known.name };
}

export function personaForLanguage(language?: string): Persona | null {
  const lang = (language || "").toLowerCase();
  return Object.values(NATIVE).find((p) => p.language === lang) || null;
}

/**
 * Personnage qui porte la réponse : celui que l'API annonce, sinon celui de la
 * langue détectée, sinon Ayem.
 */
export function resolvePersona(raw: unknown, language?: string): Persona {
  return asPersona(raw) || personaForLanguage(language) || AYEM;
}
