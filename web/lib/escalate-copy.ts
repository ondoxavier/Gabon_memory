/** Messages d’Ayem quand elle ouvre un dossier — facilitatrice, pas un chatbot. */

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

export function facilitatorTicketMessage(reference: string, language: "fr" | "en" = "fr"): string {
  const ref = reference || "en cours d’attribution";
  if (language === "en") {
    return `I’ve got this. Case ${ref} is open — a Moov Africa advisor will call you back. You can track it here.`;
  }
  return (
    `C’est noté, je m’en occupe. Dossier ${ref} ouvert : un conseiller Moov Africa vous recontacte. ` +
    `Vous pouvez suivre le statut ici.`
  );
}

export const FACILITATOR_NEXT_STEP =
  "Un conseiller Moov Africa vous recontacte. Suivez le dossier dans Assistance.";
