import { z } from "zod";
import { customerId } from "./common";

export const LOCALES = ["fr", "en", "fang"] as const;
export const CHANNELS = ["voice", "text"] as const;

export const LOCALE_LABELS: Record<(typeof LOCALES)[number], string> = {
  fr: "Français",
  en: "English",
  fang: "Fang",
};

export const CHANNEL_LABELS: Record<(typeof CHANNELS)[number], string> = {
  voice: "Vocal par défaut",
  text: "Texte par défaut",
};

export const updateProfileSchema = z.object({
  displayName: z.string().trim().min(2, "Le nom doit contenir au moins 2 caractères.").max(80).optional(),
  locale: z.enum(LOCALES).optional(),
  preferredChannel: z.enum(CHANNELS).optional(),
  customerId,
});

export const subscribeOfferSchema = z.object({
  offerId: z.string().trim().min(1, "Offre inconnue."),
  customerId,
});

export const revokeDeviceSchema = z.object({
  credentialId: z.string().trim().min(1),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type SubscribeOfferInput = z.infer<typeof subscribeOfferSchema>;
