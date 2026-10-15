/**
 * Opérations Moov Money, sans dépendance native (testées hors appareil).
 * Mêmes contrats que le web : `web/lib/schemas/payments.ts` pour les corps,
 * `moneyContext` de `web/components/AssistantStage.tsx` pour la confirmation.
 */

export type Operation =
  | { type: "transfer" | "airtime"; amount: number; recipient: string; recipientName?: string; product?: "airtime" | "pass-data" }
  | { type: "bill"; amount: number; provider: string; reference: string }
  | { type: "cash_out"; amount: number; agencyId: string; agencyName?: string };

export const BILL_PROVIDERS = ["SEEG", "Canal+", "Startimes", "Gabon Telecom", "Trésor Public"] as const;

export const OPERATION_LABELS: Record<Operation["type"], string> = {
  transfer: "Envoi d’argent",
  airtime: "Crédit de communication",
  bill: "Paiement de facture",
  cash_out: "Retrait",
};

/** Numéro local à huit chiffres, comme le normalise le web (`gabonPhone`). */
export function normalizePhone(raw: string): string {
  let digits = (raw || "").replace(/\D/g, "");
  if (digits.startsWith("241") && digits.length > 9) digits = digits.slice(3);
  if (digits.length === 8 && /^[1-7]/.test(digits)) digits = `0${digits}`;
  return digits;
}

export function isGabonPhone(raw: string): boolean {
  return /^0[1-7]\d{6,7}$/.test(normalizePhone(raw));
}

/** Montant entier en FCFA, entre 1 et 5 000 000 (`xafAmount`). */
export function parseAmount(raw: string): number | null {
  const n = Number(String(raw || "").replace(/[\s .]/g, "").replace(",", "."));
  return Number.isInteger(n) && n > 0 && n <= 5_000_000 ? n : null;
}

/** Opération proposée par Ayem (`pendingAction`) ; null si elle n'est pas exécutable. */
export function operationFromPending(raw: unknown): (Operation & { label: string }) | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const amount = Number(row.amount);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const text = (key: string) => (typeof row[key] === "string" ? (row[key] as string) : "");
  const label = text("label") || "Opération Moov Money";
  switch (row.type) {
    case "transfer":
    case "airtime":
      return {
        type: row.type,
        amount,
        recipient: normalizePhone(text("recipient")),
        recipientName: text("recipientName") || undefined,
        product: text("product") === "pass-data" ? "pass-data" : undefined,
        label,
      };
    case "bill":
      return { type: "bill", amount, provider: text("provider") || "SEEG", reference: text("reference") || `DEMO-${amount}`, label };
    case "cash_out":
      return { type: "cash_out", amount, agencyId: text("agencyId"), agencyName: text("agencyName") || undefined, label };
    default:
      return null;
  }
}

/** Contexte signé dans le jeton de confirmation : il doit correspondre exactement à l'opération. */
export function confirmationContext(op: Operation): Record<string, unknown> {
  switch (op.type) {
    case "bill":
      return { type: "bill", amount: op.amount, provider: op.provider, reference: op.reference };
    case "cash_out":
      return { type: "cash_out", amount: op.amount, agencyId: op.agencyId };
    default:
      return { type: op.type, amount: op.amount, recipient: op.recipient };
  }
}

/** Route et corps de l'opération, une fois le jeton de confirmation obtenu. */
export function operationRequest(op: Operation, confirmationToken: string, idempotencyKey: string): { path: string; body: Record<string, unknown> } {
  const common = { amount: op.amount, confirmationToken, idempotencyKey };
  switch (op.type) {
    case "transfer":
      return {
        path: "/api/moov-money/transactions",
        body: { ...common, recipient: op.recipient, ...(op.recipientName ? { recipientName: op.recipientName.slice(0, 60) } : {}), channel: "app" },
      };
    case "airtime":
      return {
        path: "/api/moov-money/airtime",
        body: {
          ...common,
          recipient: op.recipient,
          ...(op.recipientName ? { recipientName: op.recipientName.slice(0, 60) } : {}),
          ...(op.product === "pass-data" ? { product: "pass-data" } : {}),
        },
      };
    case "bill":
      return { path: "/api/moov-money/bills", body: { ...common, provider: op.provider, reference: op.reference } };
    case "cash_out":
      return { path: "/api/moov-money/cash-out", body: { ...common, agencyId: op.agencyId, agencyName: op.agencyName } };
  }
}

/** Clé d'idempotence (8 à 128 caractères), stable pour une même opération et ses relances. */
export function newIdempotencyKey(): string {
  return `app-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Récapitulatif court affiché avant la confirmation. */
export function recap(op: Operation): { label: string; value: string }[] {
  switch (op.type) {
    case "bill":
      return [
        { label: "Facturier", value: op.provider },
        { label: "Référence", value: op.reference },
      ];
    case "cash_out":
      // Code marchand (M0001) : « Marchand : M0001 » ; agence nommée : « Agence : Bessieux ».
      return /^M\d/i.test(op.agencyId)
        ? [{ label: "Marchand", value: op.agencyId.toUpperCase() }]
        : [{ label: "Agence", value: op.agencyName || op.agencyId }];
    default:
      return [{ label: op.type === "airtime" ? "Numéro" : "Bénéficiaire", value: op.recipientName ? `${op.recipientName} · ${op.recipient}` : op.recipient }];
  }
}
