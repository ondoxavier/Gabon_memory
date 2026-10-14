import { api, type ApiResult } from "./api";
import { confirmationContext, operationRequest, type Operation } from "./operations";

export type Receipt = {
  reference: string;
  status: string;
  amount: number;
  recipient?: string | null;
  provider?: string | null;
  createdAt: string;
  simulated?: boolean;
};

/**
 * Confirmation par le code *555# puis exécution, comme le pavé USSD du web
 * (`confirmUssd`). Le jeton de confirmation est à usage unique : chaque essai
 * en redemande un, avec la même clé d'idempotence (jamais de double débit).
 */
export async function executeWithPin(op: Operation, pin: string, idempotencyKey: string): Promise<ApiResult<Receipt>> {
  const confirmation = await api.post<{ confirmationToken: string }>("/api/payments/confirmation", {
    operation: confirmationContext(op),
    pin,
  });
  if (!confirmation.ok) return confirmation;
  const { path, body } = operationRequest(op, confirmation.data.confirmationToken, idempotencyKey);
  return api.post<Receipt>(path, body, 30_000);
}
