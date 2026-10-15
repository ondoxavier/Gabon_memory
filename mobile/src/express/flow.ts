/**
 * Parcours de la fenêtre Ayem, sans dépendance native (testé hors appareil).
 *
 * Ayem s'ouvre par-dessus l'écran en cours (tuile des réglages rapides, widget,
 * raccourci de l'icône, appui long du téléphone, mot d'éveil). Chaque étape a son
 * libellé, son signal sonore et sa phrase d'Ayem enregistrée (jamais de synthèse
 * locale : règles voix 1 à 4), jusqu'à la confirmation par le code *555#.
 */

export type Step =
  | "starting"
  | "signedOut"
  | "idle"
  | "listening"
  | "understanding"
  | "answering"
  | "unlocking"
  | "pin"
  | "processing"
  | "done"
  | "failed"
  | "cancelled";

/** Ce qui a ouvert la fenêtre. */
export type Trigger = "tile" | "widget" | "shortcut" | "assist" | "keyguard" | "wakeword" | "app" | "unknown";

/** Raccourci choisi (appui long sur l'icône, ou bouton du widget). */
export type LaunchIntent = "talk" | "send" | "withdraw" | "balance";

export type Launch = { trigger: Trigger; intent: LaunchIntent };

const TRIGGERS: readonly Trigger[] = ["tile", "widget", "shortcut", "assist", "keyguard", "wakeword", "app"];
const INTENTS: readonly LaunchIntent[] = ["talk", "send", "withdraw", "balance"];

/**
 * Lancement transmis par Android. L'activité est ouverte à d'autres applications
 * (le système l'appelle pour l'appui long) : seules des valeurs connues passent,
 * jamais de texte libre qui déclencherait une demande à la place de la personne.
 */
export function parseLaunch(raw: unknown): Launch {
  const row = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const trigger = TRIGGERS.find((t) => t === row.trigger) ?? "unknown";
  const intent = INTENTS.find((i) => i === row.intent) ?? "talk";
  return { trigger, intent };
}

/** Exemple affiché pendant l'écoute, selon le raccourci. */
export function hintFor(intent: LaunchIntent): string {
  switch (intent) {
    case "send":
      return "Par exemple : « Envoie 5 000 francs à Maman »";
    case "withdraw":
      return "Par exemple : « Retrait de 10 000 francs chez le marchand M0001 »";
    case "balance":
      return "";
    default:
      return "Une question, un envoi, un retrait…";
  }
}

/** Le raccourci « Mon solde » pose la question directement, sans écoute. */
export const BALANCE_PROMPT = "Quel est mon solde ?";

/** Ligne d'état sous le visage d'Ayem. */
export function statusLabel(step: Step): string {
  switch (step) {
    case "starting":
      return "Un instant…";
    case "signedOut":
      return "Connexion nécessaire";
    case "listening":
      return "Je vous écoute";
    case "understanding":
      return "Je vérifie…";
    case "answering":
      return "Je vous réponds";
    case "unlocking":
      return "Déverrouillez pour confirmer";
    case "pin":
      return "Code *555#";
    case "processing":
      return "Opération en cours…";
    case "done":
      return "Opération confirmée";
    case "failed":
      return "Opération non aboutie";
    case "cancelled":
      return "Annulé";
    default:
      return "Touchez le micro pour parler";
  }
}

/** Étapes d'une opération, affichées en frise pendant le parcours. */
export const OPERATION_STEPS = [
  { key: "listening", label: "Écoute" },
  { key: "understanding", label: "Vérification" },
  { key: "pin", label: "Confirmation" },
  { key: "done", label: "Terminé" },
] as const;

/** Position dans la frise ; -1 hors opération (question simple, attente). */
export function progressIndex(step: Step, withOperation: boolean): number {
  switch (step) {
    case "listening":
      return 0;
    case "understanding":
      return 1;
    case "answering":
      // Réponse d'Ayem sur une opération (écran verrouillé) : on reste à la vérification.
      return withOperation ? 1 : -1;
    case "unlocking":
    case "pin":
    case "processing":
    case "failed":
      return withOperation ? 2 : -1;
    case "done":
      return withOperation ? 3 : -1;
    default:
      return -1;
  }
}

/** Signaux (courts sons) et phrases enregistrées d'Ayem. */
export type Earcon = "debut" | "fin" | "succes" | "erreur";
export type VoiceClip =
  | "ecoute"
  | "verification"
  | "deverrouiller"
  | "code"
  | "confirme"
  | "retrait"
  | "annule"
  | "repeter"
  | "echec"
  | "connexion"
  | "reseau";
export type Cue = Earcon | VoiceClip;

/** Textes des phrases enregistrées : source unique du script de génération et des tests. */
export const VOICE_CLIPS: Record<VoiceClip, string> = {
  ecoute: "Je vous écoute.",
  verification: "Un instant, je vérifie.",
  deverrouiller: "Déverrouillez votre téléphone pour confirmer.",
  code: "Saisissez votre code secret Moov Money.",
  confirme: "C'est fait. Votre opération est confirmée.",
  retrait: "Présentez la référence au marchand.",
  annule: "D'accord, j'annule.",
  repeter: "Je n'ai pas bien entendu. Pouvez-vous répéter ?",
  echec: "Désolée, l'opération n'a pas abouti.",
  connexion: "Connectez-vous d'abord dans l'application Moov Assist.",
  reseau: "Je n'arrive pas à joindre le service. Réessayez dans un instant.",
};

export type CueContext = {
  /** Première écoute de la fenêtre : Ayem dit qu'elle écoute ; ensuite, le signal suffit. */
  firstListen?: boolean;
  /** Type d'opération en cours (le retrait ajoute la consigne pour le marchand). */
  operation?: "transfer" | "airtime" | "bill" | "cash_out";
  /** Le téléphone vient d'être déverrouillé : Ayem rappelle le code. */
  afterUnlock?: boolean;
};

/** Ce qu'on entend en entrant dans une étape (les réponses d'Ayem ont leur propre audio). */
export function cuesFor(step: Step, ctx: CueContext = {}): Cue[] {
  switch (step) {
    case "listening":
      return ctx.firstListen ? ["debut", "ecoute"] : ["debut"];
    case "understanding":
      return ["fin"];
    case "unlocking":
      return ["deverrouiller"];
    case "pin":
      return ctx.afterUnlock ? ["code"] : [];
    case "done":
      return ctx.operation === "cash_out" ? ["succes", "confirme", "retrait"] : ["succes", "confirme"];
    case "failed":
      return ["erreur", "echec"];
    case "cancelled":
      return ["annule"];
    case "signedOut":
      return ["connexion"];
    default:
      return [];
  }
}

/** Délai avant « Un instant, je vérifie » : une réponse rapide n'en a pas besoin. */
export const PATIENCE_MS = 900;

/** Fermeture automatique, une fois l'échange terminé et sans nouvelle action. */
export function autoCloseMs(step: Step): number | null {
  switch (step) {
    case "done":
      return 9000;
    case "cancelled":
      return 1600;
    case "idle":
      return 15000;
    default:
      return null;
  }
}

/**
 * Réponse courte à « ai-je assez… ? » (« Oui, votre solde le permet. »), gardée au-dessus
 * du pavé *555# ; le reste de la réponse redit le récapitulatif affiché.
 */
export function leadAnswer(reply: string): string {
  const first = /^\s*((?:Oui|Non)\b[^.!?]*[.!?])/.exec(reply || "");
  return first ? first[1]!.trim() : "";
}
