import { apiFetch } from "./http";
import { db, hasDatabase } from "./db";
import { audit } from "./audit";
import { notify } from "./notifications";
import { isSimulated, liveEndpoint, liveHeaders, requireMode } from "./providers";
import { applyMovement, listMovements, readWallet, sandboxReference, SandboxAccountError, type Movement } from "./sandbox/ledger";
import { isAgencyMatricule, sandboxAgency } from "../sandbox-dataset";

export type TransactionRequest = { recipient: string; amount: number; idempotencyKey: string; channel: "chat" | "app"; confirmationToken: string };
export type BillRequest = { provider: string; reference: string; amount: number; confirmationToken: string; idempotencyKey: string };
export type AirtimeRequest = { recipient: string; amount: number; confirmationToken: string; idempotencyKey: string };
export type CashOutRequest = { agencyId: string; agencyName?: string; amount: number; confirmationToken: string; idempotencyKey: string };

export type Balance = {
  available: number;
  currency: string;
  updatedAt: string;
  pinStatus: string;
  simStatus: string;
  segment: string;
  simulated: boolean;
};

export type MovementList = { items: Movement[]; simulated: boolean };

export type Receipt = {
  id: string;
  reference: string;
  status: string;
  amount: number;
  currency: string;
  recipient?: string | null;
  provider?: string | null;
  createdAt: string;
  simulated: boolean;
};

const DOMAIN = "money" as const;

function formatXaf(amount: number) {
  return `${Math.round(amount).toLocaleString("fr-FR").replace(/\u202f|\u00a0/g, " ")} FCFA`;
}

export async function getBalance(customerId: string): Promise<Balance> {
  const mode = requireMode(DOMAIN);
  if (mode === "live") {
    const remote = await apiFetch<Omit<Balance, "simulated">>("Moov Money", liveEndpoint(DOMAIN, `/v1/customers/${encodeURIComponent(customerId)}/balance`), { headers: liveHeaders(DOMAIN) });
    return { ...remote, simulated: false };
  }
  const wallet = await readWallet(customerId);
  return {
    available: wallet.balance,
    currency: wallet.currency,
    updatedAt: wallet.updatedAt,
    pinStatus: wallet.pinStatus,
    simStatus: wallet.simStatus,
    segment: wallet.segment,
    simulated: true,
  };
}

export async function getTransactions(customerId: string, limit = 20): Promise<MovementList> {
  const mode = requireMode(DOMAIN);
  if (mode === "live") {
    const remote = await apiFetch<{ items: Movement[] }>("Moov Money", liveEndpoint(DOMAIN, `/v1/customers/${encodeURIComponent(customerId)}/transactions`), { headers: liveHeaders(DOMAIN) });
    return { items: remote.items ?? [], simulated: false };
  }
  return { items: await listMovements(customerId, limit), simulated: true };
}

async function persistLiveMovement(
  customerId: string,
  result: { id: string; status: string },
  input: { type: "TRANSFER" | "AIRTIME" | "BILL_PAYMENT" | "WITHDRAWAL"; amount: number; recipient?: string; provider?: string; idempotencyKey: string; label: string },
) {
  if (!hasDatabase()) return;
  const user = await db().user.upsert({ where: { phone: customerId }, update: {}, create: { phone: customerId } });
  const status = result.status === "completed" ? "COMPLETED" : "PROCESSING";
  const transaction = await db().transaction.upsert({
    where: { idempotencyKey: input.idempotencyKey },
    update: { externalId: result.id, status },
    create: {
      reference: result.id,
      externalId: result.id,
      type: input.type,
      direction: "DEBIT",
      status,
      amount: input.amount,
      label: input.label,
      recipient: input.recipient,
      provider: input.provider,
      idempotencyKey: input.idempotencyKey,
      userId: user.id,
    },
  });
  await audit(`transaction.${input.type.toLowerCase()}`, "transaction", result.status, {
    userId: user.id,
    resourceId: transaction.id,
    metadata: { reference: result.id, amount: input.amount, recipient: input.recipient, provider: input.provider },
  });
}

async function announce(customerId: string, movement: Movement, title: string) {
  await audit(`transaction.${movement.type.toLowerCase()}`, "transaction", movement.status, {
    resourceId: movement.id,
    metadata: { reference: movement.reference, amount: movement.amount, recipient: movement.recipient, provider: movement.provider },
  });
  await notify(customerId, {
    type: "transaction",
    title,
    body: `${formatXaf(movement.amount)} · référence ${movement.reference}.`,
    link: "/payments",
    severity: "success",
  });
}

function receipt(movement: Movement): Receipt {
  return {
    id: movement.id,
    reference: movement.reference,
    status: movement.status.toLowerCase(),
    amount: movement.amount,
    currency: movement.currency,
    recipient: movement.recipient,
    provider: movement.provider,
    createdAt: movement.createdAt,
    simulated: true,
  };
}

export async function initiateTransfer(customerId: string, input: TransactionRequest): Promise<Receipt> {
  const mode = requireMode(DOMAIN);
  if (!input.confirmationToken) throw new Error("Une confirmation forte est obligatoire.");

  if (mode === "live") {
    const result = await apiFetch<{ id: string; status: string }>("Moov Money", liveEndpoint(DOMAIN, "/v1/transfers"), {
      method: "POST",
      headers: { ...liveHeaders(DOMAIN), "Idempotency-Key": input.idempotencyKey },
      body: JSON.stringify({ customerId, ...input }),
    });
    await persistLiveMovement(customerId, result, { type: "TRANSFER", amount: input.amount, recipient: input.recipient, idempotencyKey: input.idempotencyKey, label: `Transfert vers ${input.recipient}` });
    return { id: result.id, reference: result.id, status: result.status, amount: input.amount, currency: "XAF", recipient: input.recipient, createdAt: new Date().toISOString(), simulated: false };
  }

  const movement = await applyMovement(customerId, {
    type: "TRANSFER",
    direction: "DEBIT",
    amount: input.amount,
    label: `Transfert vers ${input.recipient}`,
    category: "envoi",
    recipient: input.recipient,
    idempotencyKey: input.idempotencyKey,
    reference: sandboxReference("MOOV"),
  });
  await announce(customerId, movement, "Transfert envoyé");
  return receipt(movement);
}

export async function payBill(customerId: string, input: BillRequest): Promise<Receipt> {
  const mode = requireMode(DOMAIN);
  if (!input.confirmationToken) throw new Error("Une confirmation forte est obligatoire.");

  if (mode === "live") {
    const result = await apiFetch<{ id: string; status: string }>("Moov Money", liveEndpoint(DOMAIN, "/v1/bills/payments"), {
      method: "POST",
      headers: { ...liveHeaders(DOMAIN), "Idempotency-Key": input.idempotencyKey },
      body: JSON.stringify({ customerId, ...input }),
    });
    await persistLiveMovement(customerId, result, { type: "BILL_PAYMENT", amount: input.amount, provider: input.provider, idempotencyKey: input.idempotencyKey, label: `Facture ${input.provider}` });
    return { id: result.id, reference: result.id, status: result.status, amount: input.amount, currency: "XAF", provider: input.provider, createdAt: new Date().toISOString(), simulated: false };
  }

  const movement = await applyMovement(customerId, {
    type: "BILL_PAYMENT",
    direction: "DEBIT",
    amount: input.amount,
    label: `Facture ${input.provider}`,
    category: "facture",
    provider: input.provider,
    idempotencyKey: input.idempotencyKey,
    reference: sandboxReference("BILL"),
  });
  await announce(customerId, movement, `Facture ${input.provider} réglée`);
  return receipt(movement);
}

export async function purchaseAirtime(customerId: string, input: AirtimeRequest): Promise<Receipt> {
  const mode = requireMode(DOMAIN);
  if (!input.confirmationToken) throw new Error("Une confirmation forte est obligatoire.");

  if (mode === "live") {
    const result = await apiFetch<{ id: string; status: string }>("Moov Money", liveEndpoint(DOMAIN, "/v1/airtime/purchases"), {
      method: "POST",
      headers: { ...liveHeaders(DOMAIN), "Idempotency-Key": input.idempotencyKey },
      body: JSON.stringify({ customerId, recipient: input.recipient, amount: input.amount }),
    });
    await persistLiveMovement(customerId, result, { type: "AIRTIME", amount: input.amount, recipient: input.recipient, idempotencyKey: input.idempotencyKey, label: `Recharge ${input.recipient}` });
    return { id: result.id, reference: result.id, status: result.status, amount: input.amount, currency: "XAF", recipient: input.recipient, createdAt: new Date().toISOString(), simulated: false };
  }

  const movement = await applyMovement(customerId, {
    type: "AIRTIME",
    direction: "DEBIT",
    amount: input.amount,
    label: `Recharge ${input.recipient}`,
    category: "airtime",
    recipient: input.recipient,
    idempotencyKey: input.idempotencyKey,
    reference: sandboxReference("AIR"),
  });
  await announce(customerId, movement, "Recharge effectuée");
  return receipt(movement);
}

export async function cashOut(customerId: string, input: CashOutRequest): Promise<Receipt> {
  const mode = requireMode(DOMAIN);
  if (!input.confirmationToken) throw new Error("Une confirmation forte est obligatoire.");
  const agency = sandboxAgency(input.agencyId);
  const matricule = (agency?.matricule || input.agencyId || "").trim().toUpperCase();
  if (!isAgencyMatricule(matricule)) {
    throw new SandboxAccountError("Matricule d’agence invalide (ex. M001, MXXXA).");
  }
  const label = agency ? `Retrait ${agency.name} (${matricule})` : `Retrait agent ${matricule}`;

  if (mode === "live") {
    const result = await apiFetch<{ id: string; status: string }>("Moov Money", liveEndpoint(DOMAIN, "/v1/withdrawals"), {
      method: "POST",
      headers: { ...liveHeaders(DOMAIN), "Idempotency-Key": input.idempotencyKey },
      body: JSON.stringify({ customerId, agencyId: agency?.id || matricule, amount: input.amount }),
    });
    await persistLiveMovement(customerId, result, {
      type: "WITHDRAWAL",
      amount: input.amount,
      provider: matricule,
      idempotencyKey: input.idempotencyKey,
      label,
    });
    return { id: result.id, reference: result.id, status: result.status, amount: input.amount, currency: "XAF", provider: agency?.name || matricule, createdAt: new Date().toISOString(), simulated: false };
  }

  const movement = await applyMovement(customerId, {
    type: "WITHDRAWAL",
    direction: "DEBIT",
    amount: input.amount,
    label,
    category: "retrait",
    provider: matricule,
    idempotencyKey: input.idempotencyKey,
    reference: sandboxReference("CASH"),
  });
  await announce(customerId, movement, "Retrait confirmé");
  return receipt(movement);
}

export function moneyIsSimulated() {
  return isSimulated(DOMAIN);
}
