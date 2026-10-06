import { z } from "zod";
import { customerId } from "./common";

export const DOCUMENT_TYPES = ["CNI", "PASSEPORT", "CARTE_SEJOUR"] as const;

export const DOCUMENT_TYPE_LABELS: Record<(typeof DOCUMENT_TYPES)[number], string> = {
  CNI: "Carte nationale d’identité",
  PASSEPORT: "Passeport",
  CARTE_SEJOUR: "Carte de séjour",
};

export const submitKycSchema = z.object({
  documentType: z.enum(DOCUMENT_TYPES, { message: "Type de document non pris en charge." }),
  identityFileName: z.string().trim().min(1, "Pièce d’identité manquante."),
  identityMimeType: z.string().trim().optional(),
  identityUploadId: z.string().trim().optional(),
  addressFileName: z.string().trim().min(1, "Justificatif de domicile manquant."),
  addressMimeType: z.string().trim().optional(),
  addressUploadId: z.string().trim().optional(),
  addressSha256: z.string().trim().optional(),
  sha256: z.string().trim().min(1, "Analyse OCR de la pièce d’identité requise."),
  ocrText: z.string().optional(),
  confidence: z.coerce.number().min(0).max(1).optional(),
  extractedData: z.record(z.string(), z.unknown()).optional(),
  customerId,
});

export const KYC_REVIEW_STATUSES = ["APPROVED", "REJECTED", "ACTION_REQUIRED"] as const;

export const reviewKycSchema = z.object({
  applicationId: z.string().trim().min(1),
  status: z.enum(KYC_REVIEW_STATUSES),
  note: z.string().trim().min(3, "Motivez la décision.").max(1000),
});

export type SubmitKycInput = z.infer<typeof submitKycSchema>;
export type ReviewKycInput = z.infer<typeof reviewKycSchema>;

/**
 * Libellé du bouton d'action KYC, visible quel que soit le statut du dossier
 * (régression recette : le dépôt d'un nouveau document était auparavant
 * masqué en dehors de REJECTED/ACTION_REQUIRED, rendant le KYC introuvable
 * une fois un dossier déjà APPROVED).
 */
export function kycActionLabel(status: string): string {
  if (status === "REJECTED" || status === "ACTION_REQUIRED") return "Déposer un nouveau dossier";
  if (status === "APPROVED") return "Mettre à jour mon document d’identité";
  return "Ajouter / Vérifier un document";
}
