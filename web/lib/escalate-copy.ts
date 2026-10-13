/** Messages d’Ayem quand elle ouvre un dossier : facilitatrice, pas un chatbot. */

export type EscalateTicketPayload = {
  id?: string;
  reference?: string;
  nextStep?: string;
};

export function ticketReference(data: EscalateTicketPayload): string {
  const candidates = [data.reference, data.id];
  for (const value of candidates) {
    if (typeof value === "string" && /^MV-\d{4}-\d+/i.test(value.trim())) {
      return value.trim().toUpperCase();
    }
  }
  const fallback = (data.reference || data.id || "").trim();
  return fallback;
}

/**
 * Référence transmise au Live dans le message typé `handoff_opened` (contrat C6).
 * Même motif strict que la validation côté API : 40 caractères au plus, lettres
 * capitales, chiffres et tirets. Toute autre valeur n'est pas envoyée : l'API
 * compose elle-même la consigne, le navigateur ne lui passe aucun texte libre.
 */
export function handoffReference(raw: string | null | undefined): string | null {
  const ref = (raw || "").trim().toUpperCase();
  return /^[A-Z0-9-]{1,40}$/.test(ref) ? ref : null;
}

export function facilitatorTicketMessage(reference: string, language: "fr" | "en" = "fr"): string {
  const ref = reference || "en cours d’attribution";
  if (language === "en") {
    return `I’ve got this. Case ${ref} is open: a Moov Money advisor will call you back. You can track it here.`;
  }
  return (
    `C’est noté, je m’en occupe. Dossier ${ref} ouvert : un conseiller Moov Money vous recontacte. ` +
    `Vous pouvez suivre le statut ici.`
  );
}

/**
 * Confirmation lue à voix haute après l'ouverture d'un dossier. La référence
 * n'y est pas épelée (une suite de lettres et de chiffres lue par une voix est
 * inintelligible) : elle reste écrite dans la bulle et dans Assistance.
 */
export function spokenTicketConfirmation(): string {
  return "C’est noté, je m’en occupe. Votre dossier est ouvert : un conseiller Moov Money va vous recontacter.";
}

/**
 * Confirmation lue après une opération validée. Jamais de code PIN, ni lu ni
 * demandé ; la référence reste écrite.
 */
export function spokenOperationConfirmation(label: string, amountText: string): string {
  const what = label.trim().replace(/[.\s]+$/, "");
  return `C’est fait. ${what ? `${what}, ` : ""}${amountText}, opération confirmée. Il s’agit d’une simulation.`;
}

export const FACILITATOR_NEXT_STEP =
  "Un conseiller Moov Money vous recontacte. Suivez le dossier dans Assistance.";
