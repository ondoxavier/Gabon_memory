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

/** Les trois visages de la scène, dans un ordre fixe : Ayem, puis les personnages. */
export const STAGE_IDS = ["ayem", "obiang", "moussavou"] as const;
export type StageId = (typeof STAGE_IDS)[number];
export type StageSlot = "active" | "left" | "right";

/** Personnage d'un visage de la scène ; null pour Ayem. */
export function stagePersona(id: StageId): Persona | null {
  return id === "ayem" ? null : KNOWN[id];
}

/**
 * Place de chaque visage : celui qui parle au centre, les deux autres en retrait
 * derrière lui, à gauche puis à droite dans l'ordre fixe. L'ordre fixe évite que
 * le visage resté inactif change de côté : seul l'échange entre l'ancien et le
 * nouveau visage bouge à l'écran.
 */
export function stageSlots(active?: Persona | null): Record<StageId, StageSlot> {
  const activeId: StageId = active && (STAGE_IDS as readonly string[]).includes(active.id) ? (active.id as StageId) : "ayem";
  const idle = STAGE_IDS.filter((id) => id !== activeId);
  return { [activeId]: "active", [idle[0]]: "left", [idle[1]]: "right" } as Record<StageId, StageSlot>;
}
