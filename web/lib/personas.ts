/**
 * Personnages d'Ayem par langue natale, tels que l'API les annonce dans `persona`.
 * OBIANG parle fang, MOUSSAVOU parle yipunu. Ayem reste l'assistante ; le
 * personnage prête son visage et sa voix le temps d'une réponse dans sa langue.
 * Portraits : `web/public/avatars/<id>.png` (512 px) et `<id>-sm.png` (160 px).
 */
export type Persona = {
  id: string;
  name: string;
  language: string;
  label: string;
  avatar: string;
  /** Rendu 160 px pour les petites tailles (bulles, badge, barre d'en-tête). */
  avatarSmall: string;
};

const KNOWN: Record<string, Persona> = {
  obiang: {
    id: "obiang", name: "OBIANG", language: "fang", label: "fang",
    avatar: "/avatars/obiang.png", avatarSmall: "/avatars/obiang-sm.png",
  },
  moussavou: {
    id: "moussavou", name: "MOUSSAVOU", language: "punu", label: "yipunu",
    avatar: "/avatars/moussavou.png", avatarSmall: "/avatars/moussavou-sm.png",
  },
};

/**
 * Normalise ce que l'API renvoie ; un objet inconnu ou incomplet est ignoré.
 * Les portraits sont ceux servis par le web (table ci-dessus) : le chemin que
 * l'API annonce n'est pas suivi, une API en retard ne doit pas casser l'image.
 */
export function asPersona(raw: unknown): Persona | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const id = typeof row.id === "string" ? row.id.toLowerCase() : "";
  const known = KNOWN[id];
  if (!known) return null;
  return {
    ...known,
    name: typeof row.name === "string" && row.name ? row.name : known.name,
  };
}

/** Personnage attendu pour une langue détectée (fang → OBIANG, punu → MOUSSAVOU). */
export function personaForLanguage(language?: string): Persona | null {
  const lang = (language || "").toLowerCase();
  return Object.values(KNOWN).find((p) => p.language === lang) || null;
}

/**
 * Personnage qui porte la réponse : celui que l'API annonce, sinon celui de la
 * langue détectée. Ainsi une réponse reconnue en fang affiche OBIANG même si le
 * champ `persona` manque, et Ayem revient dès que la langue n'est plus native.
 */
export function resolvePersona(raw: unknown, language?: string): Persona | null {
  return asPersona(raw) || personaForLanguage(language);
}

/** Nom affiché partout où l'interface nomme l'assistante : le personnage, ou Ayem. */
export function personaName(p?: Persona | null): string {
  return p?.name || "Ayem";
}

/** Texte du badge sous l'orbe : « OBIANG parle fang ». */
export function personaBadge(p: Persona): string {
  return `${p.name} parle ${p.label}`;
}
