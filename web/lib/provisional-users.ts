/** Comptes provisoires Gabon — POC Moov Assist */

import { timingSafeEqual } from "node:crypto";
import { SANDBOX_DATASET } from "./sandbox-dataset";

/** Rôles applicatifs, alignés sur l'énumération Prisma `UserRole`. */
export type UserRole = "CUSTOMER" | "AGENT" | "ADMIN";

export const USER_ROLES: readonly UserRole[] = ["CUSTOMER", "AGENT", "ADMIN"];

export function isUserRole(value: unknown): value is UserRole {
  return typeof value === "string" && (USER_ROLES as readonly string[]).includes(value);
}

export type ProvisionalUser = {
  id: string;
  displayName: string;
  phone: string;
  phoneE164: string;
  locale: string;
  initials: string;
  /**
   * Rôle de départ du compte de démonstration. Il peut être modifié par un
   * administrateur : le rôle effectif se lit toujours côté serveur
   * (`resolveRole`), jamais dans ce champ seul.
   */
  role: UserRole;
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
      role: isUserRole(account.role) ? account.role : "CUSTOMER",
    },
  ]),
);

/** OTP de démonstration (jamais renvoyé ni affiché par l’API / l’UI). */
export const DEMO_OTP = (process.env.DEMO_OTP?.replace(/\D/g, "") || SANDBOX_DATASET.demoOtp).replace(/\D/g, "");

/** PIN Moov Money démo 4 chiffres (jamais renvoyé ni affiché par l’API / l’UI). */
export const DEMO_PIN = (process.env.DEMO_PIN?.replace(/\D/g, "") || SANDBOX_DATASET.demoPin || "").replace(/\D/g, "");

/** Normalise un OTP saisi (« 241 897 653 » → « 241897653 »). */
export function normalizeOtp(raw: string): string {
  return String(raw || "").replace(/\D/g, "");
}

/** Seule forme locale valide (ex. 06123456) : toute autre variante doit passer par `normalizeGabonPhone`. */
export const GABON_LOCAL_PHONE = /^0[1-7]\d{6,7}$/;

export function normalizeGabonPhone(raw: string): string {
  let digits = (raw || "").replace(/\D/g, "");
  if (digits.startsWith("241") && digits.length >= 11) digits = digits.slice(3);
  if (digits.length === 8 && "1234567".includes(digits[0])) digits = `0${digits}`;
  return digits;
}

export function isValidGabonPhone(raw: string): boolean {
  return GABON_LOCAL_PHONE.test(normalizeGabonPhone(raw));
}

export function lookupProvisional(phone: string): ProvisionalUser | undefined {
  return PROVISIONAL_USERS[normalizeGabonPhone(phone)];
}

/**
 * Mot de passe d’accès au POC — lu uniquement côté serveur via
 * `DEMO_ACCESS_PASSWORD`. Absent = accès démo refusé (pas de valeur par défaut
 * dans le bundle).
 */
export function demoAccessPassword(): string {
  return (process.env.DEMO_ACCESS_PASSWORD || "").trim();
}

/** Comparaison à temps constant pour le mot de passe d’accès. */
export function passwordMatches(candidate: unknown): boolean {
  const expected = demoAccessPassword();
  if (!expected) return false;
  const actual = Buffer.from(String(candidate ?? ""));
  const target = Buffer.from(expected);
  if (actual.length !== target.length) return false;
  return timingSafeEqual(actual, target);
}
