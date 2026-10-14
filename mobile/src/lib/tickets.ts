/** Demandes au service client : libellés identiques au web (`web/lib/schemas/support.ts`, `web/lib/server/ticketing.ts`). */

export const TICKET_CATEGORIES = ["transfert", "pin", "sim", "facture", "compte", "autre"] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

export const TICKET_CATEGORY_LABELS: Record<TicketCategory, string> = {
  transfert: "Transfert ou paiement",
  pin: "Code PIN",
  sim: "SIM et code PUK",
  facture: "Facture",
  compte: "Compte Moov Money",
  autre: "Autre demande",
};

export const TICKET_STATUS_LABELS: Record<string, string> = {
  OPEN: "Ouverte",
  IN_PROGRESS: "En cours de traitement",
  WAITING_CUSTOMER: "En attente de votre réponse",
  RESOLVED: "Résolue",
  CLOSED: "Clôturée",
};

export type TicketMessage = { id: string; body: string; authorName: string; mine: boolean; createdAt: string };

export type Ticket = {
  id: string;
  reference: string;
  category: string;
  description: string;
  summary: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
  messages: TicketMessage[];
};

export function ticketTitle(t: Pick<Ticket, "summary" | "category">): string {
  return t.summary || TICKET_CATEGORY_LABELS[t.category as TicketCategory] || "Demande";
}
