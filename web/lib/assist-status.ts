/**
 * Consignes de la scène, une phrase simple chacune.
 *
 * Elles sont lues par les lecteurs d'écran (région `aria-live`) et par des
 * personnes peu à l'aise avec l'écrit : pas de jargon (ni « Live », ni
 * « mode tour », ni pourcentage du micro), pas de troncature, toujours une
 * action possible. Le geste nommé est « toucher le visage », puisque l'orbe
 * montre le visage de l'assistante.
 */
import { personaName, type Persona } from "./personas";

export const STATUS = {
  idle: "Touchez le visage pour parler.",
  idleText: "Écrivez votre question ci-dessous.",
  connecting: "Un instant, je me prépare.",
  reconnecting: "Je me reconnecte, un instant.",
  listening: "Je vous écoute. Parlez quand vous voulez.",
  listeningTurn: "Je vous écoute. Une courte pause suffit pour envoyer.",
  hearing: "Je vous entends.",
  thinking: "Je cherche la réponse.",
  sent: "Message reçu, je cherche la réponse.",
  paused: "Conversation en pause. Touchez le visage pour reprendre.",
  interrupted: "La conversation s’est coupée. Touchez le visage pour reprendre.",
  audioStopped: "J’ai arrêté de parler. Touchez le visage pour reprendre.",
  notHeard: "Je n’ai rien entendu. Touchez le visage pour réessayer.",
  tooShort: "C’était trop court. Touchez le visage pour réessayer.",
  micDenied: "Le micro est bloqué. Touchez une image ou écrivez votre question.",
  micMissing: "Aucun micro trouvé. Touchez une image ou écrivez votre question.",
  micBusy: "Le micro est déjà utilisé. Touchez une image ou écrivez votre question.",
  sessionExpired: "Votre session a expiré. Reconnectez-vous pour continuer.",
  historyLoaded: "Conversation restaurée. Vous pouvez écrire la suite.",
  advisorOpening: "J’ouvre un dossier pour un conseiller.",
  advisorOpened: "Dossier ouvert. Un conseiller va vous recontacter.",
  operationDone: "Opération confirmée.",
} as const;

/** Statut pendant que l'assistante (ou son personnage) parle. */
export function speakingStatus(persona?: Persona | null): string {
  return `${personaName(persona)} vous répond. Touchez le visage pour l’interrompre.`;
}

/** Statut au repos, selon que la personne écrit ou parle. */
export function idleStatus(textMode: boolean): string {
  return textMode ? STATUS.idleText : STATUS.idle;
}

/** Statut adapté à la cause d'un problème de micro. */
export function micStatus(problem: "denied" | "missing" | "busy" | "unavailable"): string {
  if (problem === "missing" || problem === "unavailable") return STATUS.micMissing;
  if (problem === "busy") return STATUS.micBusy;
  return STATUS.micDenied;
}

/**
 * Premier message d'Ayem, ordonné selon la langue d'affichage : la langue
 * choisie vient en tête. Les consignes restent écrites en français (aucune
 * consigne native validée n'existe) ; en fang et en yipunu, ce sont les voix
 * enregistrées d'OBIANG et de MOUSSAVOU qui parlent.
 */
export function introText(display: "fr" | "fang" | "punu"): string {
  const pin = "Je ne vous demande jamais votre code PIN ici : la confirmation se fait par *555#.";
  if (display === "fang") {
    return (
      "OBIANG vous répond en fang : touchez une image ou parlez-lui en fang. " +
      "Je suis Ayem, l’assistante virtuelle Moov Money, et je vous réponds en français. " +
      pin
    );
  }
  if (display === "punu") {
    return (
      "MOUSSAVOU vous accueille en yipunu ; pour vos questions, je vous réponds en français. " +
      "Je suis Ayem, l’assistante virtuelle Moov Money. " +
      pin
    );
  }
  return (
    "Bonjour, je suis Ayem, l’assistante virtuelle Moov Money. " +
    "Je vous aide pour votre identité, votre solde, vos envois, vos retraits et vos factures, en démonstration. " +
    pin +
    " OBIANG prend le relais en fang et MOUSSAVOU vous accueille en yipunu."
  );
}
