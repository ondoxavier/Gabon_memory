/** Comptes provisoires Gabon — POC Moov Assist */

import { SANDBOX_DATASET } from "./sandbox-dataset";

export type ProvisionalUser = {
  id: string;
  displayName: string;
  phone: string;
  phoneE164: string;
  locale: string;
  initials: string;
};

/**
 * Dérivés du jeu de données de démonstration : un numéro accepté à la connexion
 * est exactement un numéro disposant d'un portefeuille simulé.
 */
export const PROVISIONAL_USERS: Record<string, ProvisionalUser> = Object.fromEntries(
  SANDBOX_DATASET.accounts.map((account) => [
    account.phone,
    {
      id: account.id,
      displayName: account.displayName,
      phone: account.phone,
      phoneE164: account.phoneE164,
      locale: account.locale,
      initials: account.initials,
    },
  ]),
);

export const DEMO_OTP = SANDBOX_DATASET.demoOtp;

export function normalizeGabonPhone(raw: string): string {
  let digits = (raw || "").replace(/\D/g, "");
  if (digits.startsWith("241") && digits.length >= 11) digits = digits.slice(3);
  if (digits.length === 8 && "1234567".includes(digits[0])) digits = `0${digits}`;
  return digits;
}

export function lookupProvisional(phone: string): ProvisionalUser | undefined {
  return PROVISIONAL_USERS[normalizeGabonPhone(phone)];
}
