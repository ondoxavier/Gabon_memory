import { z } from "zod";
import { confirmationToken, customerId, gabonPhone, idempotencyKey, xafAmount } from "./common";

export const transferSchema = z.object({
  recipient: gabonPhone,
  amount: xafAmount,
  /** Nom du bénéficiaire choisi dans les contacts du téléphone (libellé seulement). */
  recipientName: z.string().trim().min(1).max(60).regex(/^[^<>{}]+$/).optional(),
  note: z.string().trim().max(140).optional(),
  idempotencyKey,
  confirmationToken,
  customerId,
  channel: z.enum(["chat", "app"]).optional(),
});

export const airtimeSchema = z.object({
  recipient: gabonPhone,
  amount: xafAmount,
  /** Nom du bénéficiaire choisi dans les contacts du téléphone (libellé seulement). */
  recipientName: z.string().trim().min(1).max(60).regex(/^[^<>{}]+$/).optional(),
  /** Recharge de crédit (défaut) ou forfait data, pour le libellé de l'opération. */
  product: z.enum(["airtime", "pass-data"]).optional(),
  idempotencyKey,
  confirmationToken,
  customerId,
});

export const BILL_PROVIDERS = ["SEEG", "Canal+", "Startimes", "Gabon Telecom", "Trésor Public"] as const;

export const billSchema = z.object({
  provider: z.enum(BILL_PROVIDERS, { message: "Facturier non pris en charge." }),
  reference: z.string().trim().min(4, "Référence de facture trop courte.").max(40),
  amount: xafAmount,
  idempotencyKey,
  confirmationToken,
  customerId,
});

export const cashOutSchema = z.object({
  agencyId: z.string().trim().min(3).max(64),
  agencyName: z.string().trim().min(3).max(80).optional(),
  amount: xafAmount,
  idempotencyKey,
  confirmationToken,
  customerId,
});

export type TransferInput = z.infer<typeof transferSchema>;
export type AirtimeInput = z.infer<typeof airtimeSchema>;
export type BillInput = z.infer<typeof billSchema>;
export type CashOutInput = z.infer<typeof cashOutSchema>;
