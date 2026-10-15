import { IntegrationError } from "./http";
import { db, hasDatabase } from "./db";
import { audit } from "./audit";
import { notify } from "./notifications";
import { recordOperationOnOpenTickets } from "./ticketing";
import { isSimulated, requireMode } from "./providers";
import { DomainError } from "./route";
import { applyMovement, listMovements, readWallet, sandboxReference, SandboxAccountError, type Movement } from "./sandbox/ledger";
import { isAgencyMatricule, sandboxAccountSeed, sandboxAgency } from "../sandbox-dataset";
import { assertMerchantSuccess, MOOV_MERCHANT_SERVICE, moovMerchantClient, toMsisdn, type MoovMerchantResponse } from "./moov-merchant";

/**
 * Domaine Moov Money : une seule surface pour les écrans et l'assistant, deux
 * implémentations derrière.
 *
 * - `sandbox` : portefeuille simulé persistant (`sandbox/ledger`).
 * - `live` : API marchand Moov Money (contrat SOAP porté depuis le SDK PHP de
 *   référence, `moov-merchant/`). L'API marchand ne connaît que des opérations
 *   entre le compte marchand et un abonné ; une opération « client » se
 *   compose donc de deux temps : un push USSD qui débite le client (il saisit
 *   son PIN sur son téléphone, jamais dans l'application) puis la remise au
 *   bénéficiaire (transfert Flooz ou crédit téléphonique) depuis le compte
 *   marchand. Le retrait en agence n'existe pas dans ce contrat.
 */

export type TransactionRequest = { recipient: string; recipientName?: string; amount: number; idempotencyKey: string; channel: "chat" | "app"; confirmationToken: string };
export type BillRequest = { provider: string; reference: string; amount: number; confirmationToken: string; idempotencyKey: string };
export type AirtimeRequest = { recipient: string; recipientName?: string; amount: number; product?: "airtime" | "pass-data"; confirmationToken: string; idempotencyKey: string };
export type CashOutRequest = { agencyId: string; agencyName?: string; amount: number; confirmationToken: string; idempotencyKey: string };
export type CashInRequest = { amount: number; idempotencyKey: string; remarks?: string };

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

export type ReceiptStatus = "completed" | "processing" | "failed";

export type Receipt = {
  id: string;
  reference: string;
  status: ReceiptStatus | string;
  amount: number;
  currency: string;
  recipient?: string | null;
  provider?: string | null;
  createdAt: string;
  simulated: boolean;
  /** Message ou libellé renvoyé par l'opérateur (mode live). */
  operatorMessage?: string | null;
};

export type TransactionStatus = {
  reference: string;
  status: ReceiptStatus;
  /** Code de statut opérateur (mode live). */
  code: number | null;
  description: string | null;
  simulated: boolean;
};

export type SubscriberStatus = {
  phone: string;
  msisdn: string | null;
  displayName: string | null;
  firstName: string | null;
  lastName: string | null;
  accountType: string | null;
  subscriberStatus: string | null;
  city: string | null;
  region: string | null;
  allowedTransfer: number | null;
  simulated: boolean;
};

const DOMAIN = "money" as const;
const CURRENCY = "XAF";

function formatXaf(amount: number) {
  return `${Math.round(amount).toLocaleString("fr-FR").replace(/ | /g, " ")} FCFA`;
}

function msisdnOf(phone: string) {
  return toMsisdn(phone, moovMerchantClient().config.msisdnPrefix);
}

function receiptStatus(response: MoovMerchantResponse): ReceiptStatus {
  return response.isPending ? "processing" : "completed";
}

function requireConfirmation(input: { confirmationToken: string }) {
  if (!input.confirmationToken) throw new Error("Une confirmation forte est obligatoire.");
}

/* ------------------------------------------------------------------ */
/* Lecture                                                             */
/* ------------------------------------------------------------------ */

export async function getBalance(customerId: string): Promise<Balance> {
  const mode = requireMode(DOMAIN);
  if (mode === "live") {
    const client = moovMerchantClient();
    const msisdn = msisdnOf(customerId);
    const [balance, mobile] = await Promise.all([
      client.getBalance(msisdn).then((response) => assertMerchantSuccess(response)),
      client.getMobileStatus(msisdn).catch(() => null),
    ]);
    const kyc = mobile && mobile.isSuccess ? mobile.mobileStatus() : null;
    return {
      available: balance.balance(),
      currency: CURRENCY,
      updatedAt: new Date().toISOString(),
      // L'API marchand n'expose pas l'état du code PIN.
      pinStatus: "unknown",
      simStatus: kyc?.subscriberStatus ? kyc.subscriberStatus.toLowerCase() : "unknown",
      segment: kyc?.accountType ?? "unknown",
      simulated: false,
    };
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

/**
 * L'API marchand ne fournit pas d'historique : en live, l'historique est celui
 * des opérations passées par ce socle (table `Transaction`), complété par les
 * webhooks de statut.
 */
async function listLiveMovements(customerId: string, limit: number): Promise<Movement[]> {
  if (!hasDatabase()) return [];
  const user = await db().user.findUnique({ where: { phone: customerId }, select: { id: true } });
  if (!user) return [];
  const rows = await db().transaction.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: limit });
  return rows.map((row) => ({
    id: row.id,
    reference: row.reference,
    idempotencyKey: row.idempotencyKey,
    type: row.type,
    direction: row.direction,
    status: row.status,
    amount: Number(row.amount),
    currency: row.currency,
    label: row.label ?? row.recipient ?? row.provider ?? row.reference,
    category: row.category,
    recipient: row.recipient,
    provider: row.provider,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function getTransactions(customerId: string, limit = 20): Promise<MovementList> {
  const mode = requireMode(DOMAIN);
  if (mode === "live") return { items: await listLiveMovements(customerId, limit), simulated: false };
  return { items: await listMovements(customerId, limit), simulated: true };
}

export async function getTransactionStatus(customerId: string, reference: string): Promise<TransactionStatus> {
  const mode = requireMode(DOMAIN);
  if (mode === "live") {
    const response = await moovMerchantClient().getTransactionStatus(reference);
    if (response.statusCode === 94) throw new DomainError("Transaction introuvable chez l’opérateur.", 404);
    const status: ReceiptStatus = response.isSuccess ? "completed" : response.isPending ? "processing" : "failed";
    return {
      reference: response.referenceId ?? reference,
      status,
      code: response.statusCode,
      description: response.description ?? response.label,
      simulated: false,
    };
  }
  const movements = await listMovements(customerId, 200);
  const movement = movements.find((item) => item.reference === reference || item.id === reference);
  if (!movement) throw new DomainError("Transaction introuvable.", 404);
  const lowered = movement.status.toLowerCase();
  const status: ReceiptStatus = lowered === "completed" ? "completed" : lowered === "failed" || lowered === "cancelled" ? "failed" : "processing";
  return { reference: movement.reference, status, code: null, description: movement.label, simulated: true };
}

/** Statut du compte mobile et informations KYC (opération `getMobileAccountStatus`). */
export async function getSubscriberStatus(customerId: string): Promise<SubscriberStatus> {
  const mode = requireMode(DOMAIN);
  if (mode === "live") {
    const response = assertMerchantSuccess(await moovMerchantClient().getMobileStatus(msisdnOf(customerId)));
    const kyc = response.mobileStatus();
    const displayName = [kyc.firstName, kyc.secondName, kyc.lastName].filter((part) => part && part.trim()).join(" ") || null;
    return {
      phone: customerId,
      msisdn: kyc.msisdn,
      displayName,
      firstName: kyc.firstName,
      lastName: kyc.lastName,
      accountType: kyc.accountType,
      subscriberStatus: kyc.subscriberStatus,
      city: kyc.city,
      region: kyc.region,
      allowedTransfer: kyc.allowedTransfer,
      simulated: false,
    };
  }
  const seed = sandboxAccountSeed(customerId);
  const wallet = await readWallet(customerId);
  const [firstName, ...rest] = (seed?.displayName ?? "").split(" ");
  return {
    phone: seed?.phone ?? customerId,
    msisdn: seed?.phoneE164?.replace(/\D/g, "") ?? null,
    displayName: seed?.displayName ?? null,
    firstName: firstName || null,
    lastName: rest.join(" ") || null,
    accountType: wallet.segment,
    subscriberStatus: wallet.simStatus.toUpperCase(),
    city: null,
    region: null,
    allowedTransfer: null,
    simulated: true,
  };
}

/* ------------------------------------------------------------------ */
/* Persistance et notifications                                        */
/* ------------------------------------------------------------------ */

type LiveMovementInput = {
  type: "TRANSFER" | "AIRTIME" | "BILL_PAYMENT" | "WITHDRAWAL" | "DEPOSIT";
  direction?: "DEBIT" | "CREDIT";
  amount: number;
  recipient?: string;
  provider?: string;
  idempotencyKey: string;
  label: string;
};

const PRISMA_STATUS: Record<ReceiptStatus, "COMPLETED" | "PROCESSING" | "FAILED"> = {
  completed: "COMPLETED",
  processing: "PROCESSING",
  failed: "FAILED",
};

async function persistLiveMovement(customerId: string, result: { id: string; status: ReceiptStatus }, input: LiveMovementInput) {
  if (!hasDatabase()) return;
  const user = await db().user.upsert({ where: { phone: customerId }, update: {}, create: { phone: customerId } });
  const status = PRISMA_STATUS[result.status];
  const transaction = await db().transaction.upsert({
    where: { idempotencyKey: input.idempotencyKey },
    update: { externalId: result.id, status },
    create: {
      reference: result.id,
      externalId: result.id,
      type: input.type,
      direction: input.direction ?? "DEBIT",
      status,
      amount: input.amount,
      currency: CURRENCY,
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
  // Visible côté conseiller : l'opération rejoint l'historique des dossiers ouverts du client.
  await recordOperationOnOpenTickets(
    customerId,
    `Opération confirmée : ${movement.label} · ${formatXaf(movement.amount)} · réf. ${movement.reference}`,
  ).catch(() => 0);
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

function liveReceipt(reference: string, status: ReceiptStatus, amount: number, extra: Partial<Receipt> = {}): Receipt {
  return {
    id: reference,
    reference,
    status,
    amount,
    currency: CURRENCY,
    createdAt: new Date().toISOString(),
    simulated: false,
    ...extra,
  };
}

/* ------------------------------------------------------------------ */
/* Mode live : briques marchandes                                      */
/* ------------------------------------------------------------------ */

/**
 * Débite le client par push USSD : Moov affiche la demande sur son téléphone
 * et il la valide avec son PIN. Retourne la réponse (succès ou attente).
 */
async function collectFromCustomer(customerId: string, amount: number, message: string, data1: string, data2: string) {
  const response = await moovMerchantClient().pushTransaction({
    msisdn: msisdnOf(customerId),
    amount,
    message: message.slice(0, 140),
    data1: data1.slice(0, 64),
    data2: data2.slice(0, 64),
  });
  return assertMerchantSuccess(response, { allowPending: true });
}

function referenceOf(response: MoovMerchantResponse, fallback: string) {
  return response.referenceId || response.transactionData || fallback;
}

/**
 * Opération client en deux temps : débit du client, puis remise au bénéficiaire
 * depuis le compte marchand. Un débit resté en attente est enregistré tel quel
 * (la remise attend la confirmation) ; une remise refusée après débit confirmé
 * est enregistrée en échec et signalée pour rapprochement.
 */
async function debitThenDeliver(
  customerId: string,
  input: { amount: number; idempotencyKey: string },
  movement: LiveMovementInput,
  message: string,
  deliver: (debitReference: string) => Promise<MoovMerchantResponse>,
): Promise<Receipt> {
  const debit = await collectFromCustomer(customerId, input.amount, message, input.idempotencyKey, movement.recipient ?? movement.provider ?? "");
  const debitReference = referenceOf(debit, input.idempotencyKey);

  if (debit.isPending) {
    await persistLiveMovement(customerId, { id: debitReference, status: "processing" }, movement);
    return liveReceipt(debitReference, "processing", input.amount, { recipient: movement.recipient, provider: movement.provider, operatorMessage: debit.label });
  }

  let delivery: MoovMerchantResponse;
  try {
    delivery = assertMerchantSuccess(await deliver(debitReference), { allowPending: true });
  } catch (error) {
    await persistLiveMovement(customerId, { id: debitReference, status: "failed" }, movement);
    await audit("transaction.reconciliation_required", "transaction", "failed", {
      metadata: { customerId, debitReference, idempotencyKey: input.idempotencyKey, amount: input.amount, reason: error instanceof Error ? error.message : String(error) },
    });
    const reason = error instanceof Error ? error.message : "remise refusée";
    throw new IntegrationError(
      MOOV_MERCHANT_SERVICE,
      502,
      `Débit confirmé (référence ${debitReference}) mais remise au bénéficiaire refusée : ${reason}. Un rapprochement est requis.`,
    );
  }

  const reference = delivery.transferFlooz().transactionId || referenceOf(delivery, debitReference);
  const status = receiptStatus(delivery);
  await persistLiveMovement(customerId, { id: reference, status }, movement);
  await notify(customerId, {
    type: "transaction",
    title: status === "completed" ? movement.label : `${movement.label} (en cours)`,
    body: `${formatXaf(input.amount)} · référence ${reference}.`,
    link: "/payments",
    severity: status === "completed" ? "success" : "info",
  });
  return liveReceipt(reference, status, input.amount, { recipient: movement.recipient, provider: movement.provider, operatorMessage: delivery.message ?? delivery.label });
}

/* ------------------------------------------------------------------ */
/* Mutations                                                           */
/* ------------------------------------------------------------------ */

/** Nom du bénéficiaire dans le répertoire de démonstration du client (« Maman »), sinon le numéro. */
function recipientLabel(customerId: string, recipient: string, given?: string): string {
  const row = sandboxAccountSeed(customerId)?.beneficiaries?.find((b) => b.phone === recipient);
  return row?.displayName || given || recipient;
}

export async function initiateTransfer(customerId: string, input: TransactionRequest): Promise<Receipt> {
  const mode = requireMode(DOMAIN);
  requireConfirmation(input);
  const label = `Transfert vers ${recipientLabel(customerId, input.recipient, input.recipientName)}`;

  if (mode === "live") {
    return debitThenDeliver(
      customerId,
      input,
      { type: "TRANSFER", amount: input.amount, recipient: input.recipient, idempotencyKey: input.idempotencyKey, label },
      `Moov Assist : ${label}`,
      (debitReference) =>
        moovMerchantClient().transferFlooz({
          destination: msisdnOf(input.recipient),
          amount: input.amount,
          referenceId: input.idempotencyKey,
          data: `push:${debitReference};channel:${input.channel}`,
        }),
    );
  }

  const movement = await applyMovement(customerId, {
    type: "TRANSFER",
    direction: "DEBIT",
    amount: input.amount,
    label,
    category: "envoi",
    recipient: input.recipient,
    idempotencyKey: input.idempotencyKey,
    reference: sandboxReference("MOOV"),
  });
  await announce(customerId, movement, "Transfert envoyé");
  // Destinataire titulaire d'un compte de démonstration : il est crédité du même montant
  // (clé d'idempotence dérivée : une relance ne crédite jamais deux fois).
  const beneficiary = sandboxAccountSeed(input.recipient);
  if (beneficiary && beneficiary.phone !== customerId) {
    const sender = sandboxAccountSeed(customerId)?.displayName || customerId;
    try {
      const credit = await applyMovement(beneficiary.phone, {
        type: "TRANSFER",
        direction: "CREDIT",
        amount: input.amount,
        label: `Reçu de ${sender}`,
        category: "reception",
        recipient: customerId,
        idempotencyKey: `${input.idempotencyKey}:credit`,
        // Référence unique en base : celle de l'envoi, suffixée « R » (réception).
        reference: `${movement.reference}-R`,
      });
      await announce(beneficiary.phone, credit, `Fonds reçus de ${sender}`);
    } catch {
      // Le débit du client reste valable ; le crédit du destinataire sera rejoué à la relance.
    }
  }
  return receipt(movement);
}

/**
 * Règlement d'une facture : le marchand encaisse le client par push USSD
 * (`externaldata1` = facturier, `externaldata2` = référence de facture). Le
 * reversement au facturier relève du back-office marchand, hors API.
 */
export async function payBill(customerId: string, input: BillRequest): Promise<Receipt> {
  const mode = requireMode(DOMAIN);
  requireConfirmation(input);
  const label = `Facture ${input.provider}`;

  if (mode === "live") {
    const response = await collectFromCustomer(customerId, input.amount, `Moov Assist : ${label} ${input.reference}`, input.provider, input.reference);
    const reference = referenceOf(response, input.idempotencyKey);
    const status = receiptStatus(response);
    await persistLiveMovement(customerId, { id: reference, status }, { type: "BILL_PAYMENT", amount: input.amount, provider: input.provider, idempotencyKey: input.idempotencyKey, label });
    return liveReceipt(reference, status, input.amount, { provider: input.provider, operatorMessage: response.description ?? response.label });
  }

  const movement = await applyMovement(customerId, {
    type: "BILL_PAYMENT",
    direction: "DEBIT",
    amount: input.amount,
    label,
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
  requireConfirmation(input);
  const who = recipientLabel(customerId, input.recipient, input.recipientName);
  const label = input.product === "pass-data" ? `Forfait data ${who}` : `Recharge ${who}`;

  if (mode === "live") {
    return debitThenDeliver(
      customerId,
      input,
      { type: "AIRTIME", amount: input.amount, recipient: input.recipient, idempotencyKey: input.idempotencyKey, label },
      `Moov Assist : ${label}`,
      (debitReference) =>
        moovMerchantClient().airTime({
          destination: msisdnOf(input.recipient),
          amount: input.amount,
          referenceId: input.idempotencyKey,
          remarks: `push:${debitReference}`,
        }),
    );
  }

  const movement = await applyMovement(customerId, {
    type: "AIRTIME",
    direction: "DEBIT",
    amount: input.amount,
    label,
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
  requireConfirmation(input);
  const agency = sandboxAgency(input.agencyId);
  const matricule = (agency?.matricule || input.agencyId || "").trim().toUpperCase();
  if (!isAgencyMatricule(matricule)) {
    throw new SandboxAccountError("Matricule d’agence invalide (ex. M001, MXXXA).");
  }
  const label = agency ? `Retrait ${agency.name} (${matricule})` : `Retrait agent ${matricule}`;

  if (mode === "live") {
    throw new IntegrationError(
      MOOV_MERCHANT_SERVICE,
      501,
      "Le retrait en agence n’est pas couvert par l’API marchand Moov Money : il se fait auprès de l’agent avec *555# ou l’application Moov Money.",
    );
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

/**
 * Dépôt (cash-in) du compte marchand vers le client : remboursement, geste
 * commercial, crédit d'un ticket résolu. Opération `cashintrans` en live.
 */
export async function creditCustomer(customerId: string, input: CashInRequest): Promise<Receipt> {
  const mode = requireMode(DOMAIN);
  const label = input.remarks?.trim() || "Dépôt Moov Money";

  if (mode === "live") {
    const response = assertMerchantSuccess(
      await moovMerchantClient().cashIn({ destination: msisdnOf(customerId), amount: input.amount, referenceId: input.idempotencyKey, remarks: label.slice(0, 64) }),
      { allowPending: true },
    );
    const reference = referenceOf(response, input.idempotencyKey);
    const status = receiptStatus(response);
    await persistLiveMovement(customerId, { id: reference, status }, { type: "DEPOSIT", direction: "CREDIT", amount: input.amount, idempotencyKey: input.idempotencyKey, label });
    return liveReceipt(reference, status, input.amount, { operatorMessage: response.message ?? response.label });
  }

  const movement = await applyMovement(customerId, {
    type: "DEPOSIT",
    direction: "CREDIT",
    amount: input.amount,
    label,
    category: "depot",
    idempotencyKey: input.idempotencyKey,
    reference: sandboxReference("DEP"),
  });
  await announce(customerId, movement, "Dépôt reçu");
  return receipt(movement);
}

export function moneyIsSimulated() {
  return isSimulated(DOMAIN);
}
