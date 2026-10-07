/**
 * Personnages d'Ayem par langue natale, tels que l'API les annonce dans `persona`.
 * OBIANG parle fang, MOUSSAVOU parle yipunu. Ayem reste l'assistante ; le
 * personnage prête son visage et sa voix le temps d'une réponse dans sa langue.
 */
export type Persona = {
  id: string;
  name: string;
  language: string;
  label: string;
  avatar: string;
};

const KNOWN: Record<string, Persona> = {
  obiang: { id: "obiang", name: "OBIANG", language: "fang", label: "fang", avatar: "/avatars/obiang.svg" },
  moussavou: { id: "moussavou", name: "MOUSSAVOU", language: "punu", label: "yipunu", avatar: "/avatars/moussavou.svg" },
};

/** Normalise ce que l'API renvoie ; un objet inconnu ou incomplet est ignoré. */
export function asPersona(raw: unknown): Persona | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const id = typeof row.id === "string" ? row.id.toLowerCase() : "";
  const known = KNOWN[id];
  if (!known) return null;
  return {
    ...known,
    name: typeof row.name === "string" && row.name ? row.name : known.name,
    avatar: typeof row.avatar === "string" && row.avatar.startsWith("/") ? row.avatar : known.avatar,
  };
}

/** Personnage attendu pour une langue détectée (fang → OBIANG, punu → MOUSSAVOU). */
export function personaForLanguage(language?: string): Persona | null {
  const lang = (language || "").toLowerCase();
  return Object.values(KNOWN).find((p) => p.language === lang) || null;
}

/** Texte du badge sous l'orbe : « OBIANG parle fang ». */
export function personaBadge(p: Persona): string {
  return `${p.name} parle ${p.label}`;
}
