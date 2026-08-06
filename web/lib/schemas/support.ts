import { z } from "zod";
import { customerId } from "./common";

export const TICKET_CATEGORIES = ["transfert", "pin", "sim", "facture", "compte", "autre"] as const;

export const TICKET_CATEGORY_LABELS: Record<(typeof TICKET_CATEGORIES)[number], string> = {
  transfert: "Transfert ou paiement",
  pin: "Code PIN",
  sim: "SIM et code PUK",
  facture: "Facture",
  compte: "Compte Moov Money",
  autre: "Autre demande",
};

export const createTicketSchema = z.object({
  category: z.enum(TICKET_CATEGORIES, { message: "Choisissez une catégorie." }),
  description: z.string().trim().min(15, "Décrivez le problème en 15 caractères minimum.").max(2000),
  summary: z.string().trim().max(160).optional(),
  conversationId: z.string().trim().max(120).optional(),
  channel: z.enum(["app", "assistant", "agent"]).optional(),
  customerId,
});

export const DIAGNOSTIC_KINDS = ["PIN_LOCKED", "SIM_ISSUE", "TRANSFER_PENDING", "BALANCE_MISMATCH"] as const;

export const diagnosticSchema = z.object({
  kind: z.enum(DIAGNOSTIC_KINDS, { message: "Diagnostic inconnu." }),
  reference: z.string().trim().max(60).optional(),
  customerId,
});

export const TICKET_STATUSES = ["OPEN", "IN_PROGRESS", "WAITING_CUSTOMER", "RESOLVED", "CLOSED"] as const;

export const updateTicketSchema = z.object({
  ticketId: z.string().trim().min(1),
  status: z.enum(TICKET_STATUSES),
  note: z.string().trim().min(3, "Ajoutez une note expliquant la mise à jour.").max(1000),
});

export type CreateTicketInput = z.infer<typeof createTicketSchema>;
export type DiagnosticInput = z.infer<typeof diagnosticSchema>;
export type UpdateTicketInput = z.infer<typeof updateTicketSchema>;
