/**
 * Tuiles pictogrammes de l'affichage simple et puces de suggestion.
 *
 * Règle voix 1 (AGENTS.md) : une tuile touchée en affichage fang doit faire
 * répondre OBIANG avec un FICHIER audio. Elle envoie donc la question native
 * EXACTE d'une fiche du corpus, celle que `api/tests/test_voice_rules.py`
 * vérifie à chaque push (texte, tour vocal et Live) :
 *
 * - lot 1 (`api/data/cabine/lot1/fang/reponses.json`) : `question_natif_ref`
 *   des fiches dont le WAV est présent sous `api/data/cabine/wav/` ;
 * - corpus de démonstration (`api/knowledge/test_fang.json`) : `question_fang`
 *   des fiches dont la prise vit sous `api/data/ayem_voix/`.
 *
 * Aucune phrase native n'est rédigée ici : toutes sont recopiées du corpus, et
 * `tests/assist-tiles.test.ts` échoue si l'une d'elles s'en écarte. Les deux
 * corpus fang ne sont jamais réconciliés : chaque tuile garde le texte de SA
 * fiche, dans SON corpus.
 *
 * En yipunu et en myènè, seules les présentations de MOUSSAVOU et d'IGONDJO sont
 * enregistrées : les tuiles envoient la question française et c'est Ayem qui
 * répond, en français.
 */

/** Langue d'affichage choisie en touchant un visage. Préférence, jamais langue de réponse. */
export type DisplayLanguage = "fr" | "fang" | "punu" | "myene";

export type TileIcon =
  | "wallet"
  | "send"
  | "cash-out"
  | "deposit"
  | "bill"
  | "pin"
  | "phone-lost"
  | "fraud"
  | "failed";

export type TileSource = {
  corpus: "lot1" | "demo";
  /** Identifiant de fiche, tel qu'il figure dans le corpus. */
  faqId: string;
};

export type AssistTile = {
  id: string;
  icon: TileIcon;
  /** Libellé affiché, en français (aucun libellé court validé n'existe en fang). */
  label: string;
  /** Question envoyée hors affichage fang. */
  questionFr: string;
  /** Question native exacte du corpus, envoyée en affichage fang. */
  questionFang: string;
  source: TileSource;
  /** La réponse d'OBIANG est une prise humaine ; sinon un fichier préparé (synthèse figée). */
  humanTake: boolean;
};

export const TILES: readonly AssistTile[] = [
  {
    id: "solde",
    icon: "wallet",
    label: "Mon solde",
    questionFr: "Quel est mon solde Moov Money ?",
    questionFang: "Ye wa yem e solde wom? E solde Moov Money me bele a ne tant yè?",
    source: { corpus: "lot1", faqId: "FQ-036" },
    humanTake: true,
  },
  {
    id: "envoyer",
    icon: "send",
    label: "Envoyer de l’argent",
    questionFr: "Comment envoyer de l’argent au Gabon ?",
    questionFang: "Ba lôme mwaan, e Gabon yè? Bah lôme mwann yè, e Gabon?",
    source: { corpus: "lot1", faqId: "FQ-004" },
    humanTake: true,
  },
  {
    id: "retrait",
    icon: "cash-out",
    label: "Frais de retrait",
    questionFr: "Combien coûte un retrait ?",
    questionFang: "Ma yaan ne tant yè, ne me gnon mwann?",
    source: { corpus: "lot1", faqId: "FQ-008" },
    humanTake: true,
  },
  {
    id: "depot",
    icon: "deposit",
    label: "Dépôt d’argent",
    questionFr: "Le dépôt d’argent est-il payant ?",
    questionFang: "Ye Dépôt, a-ne, à zeuzeux?Ye ba yann Dépôt?",
    source: { corpus: "lot1", faqId: "FQ-007" },
    // Fiche dont le fichier est une synthèse préparée (voix clonée provisoire), pas une prise de cabine.
    humanTake: false,
  },
  {
    id: "facture",
    icon: "bill",
    label: "Payer une facture",
    questionFr: "Comment payer une facture avec Moov Money ?",
    questionFang: "Ye me ne yaan SEEG, ya Moov Money? Ba yaan SEEG yè, ya Moov Money?",
    source: { corpus: "lot1", faqId: "FQ-013" },
    humanTake: true,
  },
  {
    id: "pin",
    icon: "pin",
    label: "Code PIN bloqué",
    questionFr: "Mon code PIN est bloqué ou je l’ai oublié, que faire ?",
    questionFang: "é code PIN wouom ane nferane, Ma yièn a bô ya?",
    source: { corpus: "demo", faqId: "FQ-041" },
    humanTake: true,
  },
  {
    id: "telephone",
    icon: "phone-lost",
    label: "Téléphone perdu",
    questionFr: "J’ai perdu mon téléphone ou ma carte SIM, comment protéger mon compte ?",
    questionFang: "Me dzimeya téléphone wom ngue ki SIM card wom, ma yièn a bô ya ne me cala é compte wom?",
    source: { corpus: "demo", faqId: "FQ-043" },
    humanTake: true,
  },
  {
    id: "fraude",
    icon: "fraud",
    label: "Opération inconnue",
    questionFr: "Je vois une transaction que je ne reconnais pas, je crains une fraude.",
    questionFang: "Me ndaga ayéne é transaction ma yeme ki",
    source: { corpus: "demo", faqId: "FQ-042" },
    humanTake: true,
  },
  {
    id: "echec",
    icon: "failed",
    label: "Transfert échoué",
    questionFr: "Mon transfert ou mon retrait a échoué, que se passe-t-il ?",
    questionFang: "é tranfère wom ngue ki retrait wom a dzi ki alote, ma yièn a bô ya?",
    source: { corpus: "demo", faqId: "FQ-044" },
    humanTake: true,
  },
];

/** Question native exacte du corpus de démonstration pour demander un conseiller (prise fq_fang_037_a). */
export const FANG_ADVISOR_QUESTION = "Macoumou a kobo ya conseillé";

/**
 * Salutations qui déclenchent la présentation ENREGISTRÉE d'un personnage
 * (`compose_chat` : salutation seule → fiche `*_presentation`). « Mbolo »,
 * « Marambura » et « Mbolwani » sont les formules validées de `api/app/language.py`.
 */
export const PRESENTATION_PROMPTS = {
  fang: "Mbolo Obiang",
  punu: "Marambura Moussavou",
  myene: "Mbolwani Igondjo",
} as const;

/** Code de langue BCP 47 d'un texte natif, pour l'attribut `lang` des bulles. */
export function nativeLangAttr(language?: string | null): "fan" | "puu" | "mye" | undefined {
  const lang = (language || "").toLowerCase();
  if (lang === "fang") return "fan";
  if (lang === "punu") return "puu";
  if (lang === "myene") return "mye";
  return undefined;
}

export type TileView = {
  id: string;
  icon: TileIcon;
  label: string;
  /** Texte réellement envoyé à l'assistante. */
  prompt: string;
  /** Langue du texte envoyé (pour la bulle de l'utilisateur). */
  promptLang?: "fan";
};

/**
 * Tuiles à afficher pour une langue d'affichage. En fang : question native
 * exacte, prises humaines d'abord (la fiche à fichier préparé passe en dernier).
 * En français, en yipunu et en myènè : question française, ordre d'usage.
 */
export function tilesFor(display: DisplayLanguage): TileView[] {
  if (display === "fang") {
    const ordered = [...TILES.filter((t) => t.humanTake), ...TILES.filter((t) => !t.humanTake)];
    return ordered.map((t) => ({ id: t.id, icon: t.icon, label: t.label, prompt: t.questionFang, promptLang: "fan" }));
  }
  return TILES.map((t) => ({ id: t.id, icon: t.icon, label: t.label, prompt: t.questionFr }));
}

export type Chip = { label: string; prompt: string; lang?: "fan" };

/** Puces françaises de départ (comportement historique conservé). */
export const FR_CHIPS: readonly string[] = [
  "Mon solde",
  "Envoyer de l’argent",
  "Retrait Moov Money",
  "Mes transactions",
  "Parler à un agent",
  "Statut de ma réclamation",
];

/**
 * Puces fang : uniquement des questions natives exactes qui servent un fichier
 * d'OBIANG. « Mbolo » sert sa présentation enregistrée.
 */
export const FANG_CHIP_PROMPTS: readonly string[] = [
  "Mbolo",
  TILES[0].questionFang,
  TILES[1].questionFang,
  TILES[2].questionFang,
  FANG_ADVISOR_QUESTION,
  TILES[5].questionFang,
];

const frChip = (text: string): Chip => ({ label: text, prompt: text });
const fangChip = (text: string): Chip => ({ label: text, prompt: text, lang: "fan" });

/**
 * Suggestions à retenir après une réponse. Quand OBIANG a répondu, les puces
 * fang gagnent : les suggestions contextuelles, déduites de mots français, ne
 * doivent plus les écraser. Sinon : intention détectée côté client, puis
 * suggestions de l'API, sinon rien (l'affichage retombe sur le jeu de départ).
 */
export function nextQuickReplies(opts: {
  personaId?: string | null;
  contextual: readonly string[];
  backend?: readonly string[] | null;
}): string[] {
  if ((opts.personaId || "").toLowerCase() === "obiang") return [...FANG_CHIP_PROMPTS];
  if (opts.contextual.length) return [...opts.contextual];
  if (opts.backend?.length) return [...opts.backend];
  return [];
}

/** Puces affichées sous la conversation. */
export function chipsFor(opts: {
  hasMessages: boolean;
  display: DisplayLanguage;
  quickReplies: readonly string[];
}): Chip[] {
  const fangSet = new Set(FANG_CHIP_PROMPTS);
  const toChip = (text: string) => (fangSet.has(text) ? fangChip(text) : frChip(text));
  if (opts.hasMessages && opts.quickReplies.length) return opts.quickReplies.map(toChip);
  if (opts.display === "fang") {
    return [...FANG_CHIP_PROMPTS.map(fangChip), ...FR_CHIPS.map(frChip)];
  }
  return [...FR_CHIPS.map(frChip), ...FANG_CHIP_PROMPTS.slice(0, 2).map(fangChip)];
}
