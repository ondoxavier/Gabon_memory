/**
 * Personnages d'Ayem par langue natale, tels que l'API les annonce dans `persona`.
 * OBIANG parle fang, MOUSSAVOU parle yipunu, IGONDJO parle myènè. Ayem reste l'assistante ; le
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
  igondjo: {
    id: "igondjo", name: "IGONDJO", language: "myene", label: "myènè",
    avatar: "/avatars/igondjo.png", avatarSmall: "/avatars/igondjo-sm.png",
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

/** Personnage attendu pour une langue détectée (fang → OBIANG, punu → MOUSSAVOU, myene → IGONDJO). */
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

/** Les quatre visages de la scène, dans un ordre fixe : Ayem, puis les personnages. */
export const STAGE_IDS = ["ayem", "obiang", "moussavou", "igondjo"] as const;
export type StageId = (typeof STAGE_IDS)[number];
/** Centre (celui qui parle), puis trois places en retrait : gauche, droite, et une troisième, discrète, derrière l'orbe. */
export type StageSlot = "active" | "left" | "right" | "back";

/** Place de chaque personnage quand Ayem parle ; Ayem prend la place libérée par celui qui parle. */
const HOME_SLOT: Record<Exclude<StageId, "ayem">, Exclude<StageSlot, "active">> = {
  obiang: "left",
  moussavou: "right",
  igondjo: "back",
};

/** Personnage d'un visage de la scène ; null pour Ayem. */
export function stagePersona(id: StageId): Persona | null {
  return id === "ayem" ? null : KNOWN[id];
}

/**
 * Place de chaque visage : celui qui parle au centre, les trois autres en retrait
 * derrière lui. Chaque personnage a une place fixe (OBIANG à gauche, MOUSSAVOU à
 * droite, IGONDJO derrière l'orbe) ; quand l'un d'eux parle, Ayem prend sa place.
 * Les visages restés inactifs ne bougent donc jamais : seul l'échange entre Ayem
 * et le personnage qui prend la parole se voit à l'écran.
 */
export function stageSlots(active?: Persona | null): Record<StageId, StageSlot> {
  const activeId: StageId = active && (STAGE_IDS as readonly string[]).includes(active.id) ? (active.id as StageId) : "ayem";
  const slots = { ayem: "active", ...HOME_SLOT } as Record<StageId, StageSlot>;
  if (activeId !== "ayem") {
    slots.ayem = HOME_SLOT[activeId];
    slots[activeId] = "active";
  }
  return slots;
}

/**
 * File des visages en attente, dans l'ordre fixe de la scène, sans celui qui parle.
 * La scène les range en petits satellites le long du bord de l'orbe : la place
 * d'un visage ne dépend que de son rang, si bien qu'un changement de voix fait
 * glisser chacun d'un cran au lieu de tout redistribuer.
 */
export function stageQueue(active?: Persona | null): StageId[] {
  const activeId = active && (STAGE_IDS as readonly string[]).includes(active.id) ? active.id : "ayem";
  return STAGE_IDS.filter((id) => id !== activeId);
}
