import type { Prisma, TransactionDirection, TransactionType } from "@prisma/client";
import { db, hasDatabase } from "../db";
import { SANDBOX_CURRENCY, hoursAgo, sandboxAccountSeed, type SandboxAccountSeed } from "../../sandbox-dataset";

/**
 * Portefeuille du mode démonstration. Adossé à Postgres quand `DATABASE_URL`
 * est présente, sinon à une projection en mémoire du jeu de données pour que
 * la démo reste utilisable sur un poste sans base.
 */
export type Wallet = {
  balance: number;
  currency: string;
  pinStatus: string;
  pinAttemptsLeft: number;
  simStatus: string;
  pukLocked: boolean;
  segment: string;
  avgMonthlySpend: number;
  txPerWeek: number;
  updatedAt: string;
};

export type Movement = {
  id: string;
  reference: string;
  idempotencyKey: string;
  type: TransactionType;
  direction: TransactionDirection;
  status: string;
  amount: number;
  currency: string;
  label: string;
  category: string | null;
  recipient: string | null;
  provider: string | null;
  createdAt: string;
};

export type MovementInput = {
  type: TransactionType;
  direction: TransactionDirection;
  amount: number;
  label: string;
  category?: string;
  recipient?: string;
  provider?: string;
  idempotencyKey: string;
  reference: string;
};

export class SandboxAccountError extends Error {}

type MemoryAccount = { wallet: Wallet; movements: Movement[] };

const memory = new Map<string, MemoryAccount>();

function walletFromSeed(seed: SandboxAccountSeed): Wallet {
  return {
    balance: seed.wallet.balance,
    currency: SANDBOX_CURRENCY,
    pinStatus: seed.wallet.pinStatus,
    pinAttemptsLeft: seed.wallet.pinAttemptsLeft,
    simStatus: seed.wallet.simStatus,
    pukLocked: seed.wallet.pukLocked,
    segment: seed.wallet.segment,
    avgMonthlySpend: seed.wallet.avgMonthlySpend,
    txPerWeek: seed.wallet.txPerWeek,
    updatedAt: new Date().toISOString(),
  };
}

function requireSeed(customerId: string): SandboxAccountSeed {
  const seed = sandboxAccountSeed(customerId);
  if (!seed) throw new SandboxAccountError(`Aucun compte de démonstration pour ${customerId}.`);
  return seed;
}

function memoryAccount(customerId: string): MemoryAccount {
  const seed = requireSeed(customerId);
  const existing = memory.get(seed.phone);
  if (existing) return existing;
  const account: MemoryAccount = {
    wallet: walletFromSeed(seed),
    movements: seed.transactions.map((tx, index) => ({
      id: `seed-${index}`,
      reference: tx.reference,
      idempotencyKey: `seed:${tx.reference}`,
      type: tx.type as TransactionType,
      direction: tx.direction as TransactionDirection,
      status: "COMPLETED",
      amount: tx.amount,
      currency: SANDBOX_CURRENCY,
      label: tx.label,
      category: tx.category,
      recipient: tx.recipient ?? null,
      provider: tx.provider ?? null,
      createdAt: hoursAgo(tx.ageHours).toISOString(),
    })),
  };
  memory.set(seed.phone, account);
  return account;
}

/** Crée à la demande l'utilisateur et son portefeuille simulé à partir du jeu de données. */
export async function ensureSandboxUser(customerId: string): Promise<string> {
  const seed = sandboxAccountSeed(customerId);
  const phone = seed?.phone ?? customerId;
  const user = await db().user.upsert({
    where: { phone },
    update: {},
    create: {
      phone,
      displayName: seed?.displayName,
      locale: seed?.locale ?? "fr",
      role: seed?.role ?? "CUSTOMER",
      preferredChannel: seed?.preferredChannel ?? "voice",
    },
    select: { id: true },
  });

  if (seed) {
    const wallet = walletFromSeed(seed);
    await db().sandboxAccount.upsert({
      where: { userId: user.id },
      update: {},
      create: {
        userId: user.id,
        balance: wallet.balance,
        currency: wallet.currency,
        pinStatus: wallet.pinStatus,
        pinAttemptsLeft: wallet.pinAttemptsLeft,
        simStatus: wallet.simStatus,
        pukLocked: wallet.pukLocked,
        segment: wallet.segment,
        avgMonthlySpend: wallet.avgMonthlySpend,
        txPerWeek: wallet.txPerWeek,
      },
    });
    await backfillMovements(user.id, seed);
  }
  return user.id;
}

async function backfillMovements(userId: string, seed: SandboxAccountSeed) {
  const count = await db().transaction.count({ where: { userId } });
  if (count > 0) return;
  await db().transaction.createMany({
    data: seed.transactions.map((tx) => ({
      reference: tx.reference,
      idempotencyKey: `seed:${tx.reference}`,
      type: tx.type as TransactionType,
      direction: tx.direction as TransactionDirection,
      status: "COMPLETED" as const,
      amount: tx.amount,
      currency: SANDBOX_CURRENCY,
      label: tx.label,
      category: tx.category,
      recipient: tx.recipient ?? null,
      provider: tx.provider ?? null,
      createdAt: hoursAgo(tx.ageHours),
      userId,
    })),
    skipDuplicates: true,
  });
}

export async function readWallet(customerId: string): Promise<Wallet> {
  // Copie défensive : l'appelant ne doit pas pouvoir modifier le portefeuille en place.
  if (!hasDatabase()) return { ...memoryAccount(customerId).wallet };
  const userId = await ensureSandboxUser(customerId);
  const account = await db().sandboxAccount.findUnique({ where: { userId } });
  if (!account) return walletFromSeed(requireSeed(customerId));
  return {
    balance: Number(account.balance),
    currency: account.currency,
    pinStatus: account.pinStatus,
    pinAttemptsLeft: account.pinAttemptsLeft,
    simStatus: account.simStatus,
    pukLocked: account.pukLocked,
    segment: account.segment,
    avgMonthlySpend: Number(account.avgMonthlySpend),
    txPerWeek: account.txPerWeek,
    updatedAt: account.updatedAt.toISOString(),
  };
}

export async function listMovements(customerId: string, limit = 20): Promise<Movement[]> {
  if (!hasDatabase()) return memoryAccount(customerId).movements.slice(0, limit);
  const userId = await ensureSandboxUser(customerId);
  const rows = await db().transaction.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: limit });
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

/**
 * Applique un mouvement au portefeuille simulé. Le débit et l'écriture de la
 * transaction sont faits dans la même transaction SQL pour qu'un solde ne
 * puisse jamais diverger de son historique.
 */
export async function applyMovement(customerId: string, input: MovementInput): Promise<Movement> {
  const signed = input.direction === "DEBIT" ? -input.amount : input.amount;

  if (!hasDatabase()) {
    const account = memoryAccount(customerId);
    const duplicate = account.movements.find((movement) => movement.idempotencyKey === input.idempotencyKey);
    if (duplicate) return duplicate;
    if (account.wallet.balance + signed < 0) throw new SandboxAccountError("Solde insuffisant.");
    account.wallet.balance += signed;
    account.wallet.updatedAt = new Date().toISOString();
    const movement: Movement = {
      id: input.idempotencyKey,
      reference: input.reference,
      idempotencyKey: input.idempotencyKey,
      type: input.type,
      direction: input.direction,
      status: "COMPLETED",
      amount: input.amount,
      currency: SANDBOX_CURRENCY,
      label: input.label,
      category: input.category ?? null,
      recipient: input.recipient ?? null,
      provider: input.provider ?? null,
      createdAt: new Date().toISOString(),
    };
    account.movements.unshift(movement);
    return movement;
  }

  const userId = await ensureSandboxUser(customerId);

  return db().$transaction(async (tx: Prisma.TransactionClient) => {
    const existing = await tx.transaction.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing) {
      return {
        id: existing.id,
        reference: existing.reference,
        idempotencyKey: existing.idempotencyKey,
        type: existing.type,
        direction: existing.direction,
        status: existing.status,
        amount: Number(existing.amount),
        currency: existing.currency,
        label: existing.label ?? input.label,
        category: existing.category,
        recipient: existing.recipient,
        provider: existing.provider,
        createdAt: existing.createdAt.toISOString(),
      } satisfies Movement;
    }

    const account = await tx.sandboxAccount.findUnique({ where: { userId } });
    if (!account) throw new SandboxAccountError("Portefeuille de démonstration introuvable.");
    const next = Number(account.balance) + signed;
    if (next < 0) throw new SandboxAccountError("Solde insuffisant pour cette opération.");
    await tx.sandboxAccount.update({ where: { userId }, data: { balance: next } });

    const created = await tx.transaction.create({
      data: {
        reference: input.reference,
        idempotencyKey: input.idempotencyKey,
        type: input.type,
        direction: input.direction,
        status: "COMPLETED",
        amount: input.amount,
        currency: account.currency,
        label: input.label,
        category: input.category ?? null,
        recipient: input.recipient ?? null,
        provider: input.provider ?? null,
        userId,
      },
    });

    return {
      id: created.id,
      reference: created.reference,
      idempotencyKey: created.idempotencyKey,
      type: created.type,
      direction: created.direction,
      status: created.status,
      amount: Number(created.amount),
      currency: created.currency,
      label: created.label ?? input.label,
      category: created.category,
      recipient: created.recipient,
      provider: created.provider,
      createdAt: created.createdAt.toISOString(),
    } satisfies Movement;
  });
}

export function sandboxReference(prefix: string): string {
  const random = Math.floor(Math.random() * 9000 + 1000);
  return `${prefix}-${Date.now().toString().slice(-8)}${random}`;
}

export { hoursAgo };
