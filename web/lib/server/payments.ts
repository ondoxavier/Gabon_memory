import type { NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { authenticatedUser, type AuthenticatedUser } from "./auth";
import { db, hasDatabase } from "./db";
import { createConfirmationToken, verifyConfirmationToken } from "./session";
import { DomainError } from "./route";
import { modeFor } from "./providers";
import { DEMO_OTP, DEMO_PIN, normalizeOtp } from "../provisional-users";

export type OperationContext =
  | { type: "transfer"; amount: number; recipient: string }
  | { type: "airtime"; amount: number; recipient: string }
  | { type: "bill"; amount: number; provider: string; reference: string }
  | { type: "cash_out"; amount: number; agencyId: string };

export function contextLabel(context: OperationContext) {
  if (context.type === "transfer") return `Transfert de ${context.amount} FCFA vers ${context.recipient}`;
  if (context.type === "airtime") return `Recharge de ${context.amount} FCFA pour ${context.recipient}`;
  if (context.type === "cash_out") return `Retrait de ${context.amount} FCFA (${context.agencyId})`;
  return `Facture ${context.provider} de ${context.amount} FCFA (${context.reference})`;
}

function contextMatches(claim: Record<string, unknown> | undefined, context: OperationContext) {
  if (!claim) return true;
  if (claim.type !== context.type) return false;
  if (Number(claim.amount) !== context.amount) return false;
  if (context.type === "bill") return claim.provider === context.provider && claim.reference === context.reference;
  if (context.type === "cash_out") return claim.agencyId === context.agencyId;
  return claim.recipient === context.recipient;
}

export async function hasEnrolledPasskey(userId: string) {
  if (!hasDatabase()) return false;
  const count = await db().webAuthnCredential.count({ where: { userId, revokedAt: null } });
  return count > 0;
}

/**
 * Une opération de paiement n'est acceptée qu'accompagnée d'un jeton de
 * confirmation lié à l'opération exacte. Le jeton provient de WebAuthn, ou du
 * second facteur de démonstration quand aucune passkey n'est enrôlée.
 */
export async function requireConfirmedCustomer(
  request: NextRequest,
  context: OperationContext,
  confirmationToken: string | undefined,
  fallbackCustomerId?: string,
): Promise<{ user: AuthenticatedUser; confirmationToken: string }> {
  const user = await authenticatedUser(request, fallbackCustomerId);

  if (!confirmationToken) {
    throw new DomainError("Confirmation forte requise pour valider cette opération.", 401);
  }

  const confirmation = await verifyConfirmationToken(confirmationToken).catch(() => {
    throw new DomainError("Confirmation forte invalide ou expirée.", 401);
  });

  if (confirmation.userId !== user.id) {
    throw new DomainError("La confirmation ne correspond pas à la session en cours.", 401);
  }
  if (!contextMatches(confirmation.context, context)) {
    throw new DomainError("L’opération ne correspond pas à la confirmation validée.", 400);
  }

  return { user, confirmationToken };
}

/**
 * Second facteur du mode démonstration : réservé aux comptes sans passkey.
 * Le code n’est jamais affiché dans l’UI.
 */
export async function issueDemoConfirmation(user: AuthenticatedUser, context: OperationContext, code: string) {
  if (modeFor("money") !== "sandbox") {
    throw new DomainError("La confirmation par code n’est disponible qu’en mode démonstration.", 403);
  }
  if (await hasEnrolledPasskey(user.id)) {
    throw new DomainError("Une passkey est enrôlée sur ce compte : utilisez la confirmation biométrique.", 409);
  }
  if (normalizeOtp(code) !== DEMO_OTP) {
    throw new DomainError("Code de confirmation incorrect.", 401);
  }
  return createConfirmationToken(user.id, { ...context, method: "demo-otp" });
}

/**
 * PIN USSD simulé (4 chiffres). Jamais loggé. Distinct de l’OTP de connexion.
 */
export async function issueDemoPinConfirmation(user: AuthenticatedUser, context: OperationContext, pin: string) {
  if (modeFor("money") !== "sandbox") {
    throw new DomainError("La confirmation par PIN n’est disponible qu’en mode démonstration.", 403);
  }
  const expected = DEMO_PIN;
  const actual = normalizeOtp(pin);
  const left = Buffer.from(actual);
  const right = Buffer.from(expected);
  if (!expected || expected.length !== 4 || left.length !== right.length || !timingSafeEqual(left, right)) {
    throw new DomainError("Code PIN incorrect.", 401);
  }
  return createConfirmationToken(user.id, { ...context, method: "ussd-pin" });
}
