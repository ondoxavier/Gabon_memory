import { z } from "zod";

/** Numéro gabonais à 8 chiffres, avec ou sans préfixe international. */
export const gabonPhone = z
  .string()
  .trim()
  .min(8, "Numéro de téléphone incomplet.")
  .transform((value) => {
    let digits = value.replace(/\D/g, "");
    if (digits.startsWith("241") && digits.length >= 11) digits = digits.slice(3);
    if (digits.length === 8 && "1234567".includes(digits[0])) digits = `0${digits}`;
    return digits;
  })
  .refine((digits) => /^0[1-7]\d{6,7}$/.test(digits), "Numéro gabonais invalide (format attendu : 06 12 34 56).");

/** Montant en francs CFA : entier positif, plafonné pour éviter les saisies accidentelles. */
export const xafAmount = z.coerce
  .number()
  .int("Le montant doit être un nombre entier de francs CFA.")
  .positive("Le montant doit être supérieur à zéro.")
  .max(5_000_000, "Le montant dépasse le plafond autorisé (5 000 000 FCFA).");

export const idempotencyKey = z.string().trim().min(8, "Clé d’idempotence invalide.").max(128);

export const confirmationToken = z.string().trim().min(1).optional();

export const customerId = z.string().trim().min(1).optional();

export type ValidationFailure = { field: string; message: string };

export function formatIssues(error: z.ZodError): ValidationFailure[] {
  return error.issues.map((issue) => ({ field: issue.path.join(".") || "_", message: issue.message }));
}
