import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { authenticatedUser } from "./auth";
import { db, hasDatabase } from "./db";
import { DomainError } from "./route";
import { providerSummary, sandboxEnabled } from "./providers";
import { sandboxAccountSeed, SANDBOX_DATASET } from "../sandbox-dataset";
import { moovApiBase, serviceHeaders } from "./moov-api";

async function fetchAssistantPocMetrics(): Promise<{
  turns: number;
  escalateRate: number;
  sourcedRate: number;
  topEngines: { engine: string; count: number }[];
} | null> {
  try {
    const res = await fetch(`${moovApiBase()}/api/metrics/poc`, {
      headers: serviceHeaders(),
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      turns?: number;
      escalateRate?: number;
      sourcedRate?: number;
      topEngines?: { engine: string; count: number }[];
    };
    return {
      turns: Number(data.turns || 0),
      escalateRate: Number(data.escalateRate || 0),
      sourcedRate: Number(data.sourcedRate || 0),
      topEngines: Array.isArray(data.topEngines) ? data.topEngines : [],
    };
  } catch {
    return null;
  }
}

export type AdminMetrics = {
  users: number;
  transactions: number;
  openTickets: number;
  kycPending: number;
  volume30d: number;
  generatedAt: string;
  /** KPI assistant POC (FastAPI) — optionnels si API hors ligne. */
  assistantTurns?: number;
  escalateRate?: number;
  sourcedRate?: number;
  topEngines?: { engine: string; count: number }[];
};

export type AdminQueueTicket = { id: string; reference: string; category: string; status: string; customer: string; updatedAt: string };
export type AdminQueueKyc = { id: string; reference: string; documentType: string; confidence: number | null; customer: string; createdAt: string };
export type AdminAuditEntry = { id: string; action: string; resource: string; outcome: string; createdAt: string; hash: string };

export type AdminOverview = {
  metrics: AdminMetrics;
  tickets: AdminQueueTicket[];
  kyc: AdminQueueKyc[];
  audit: AdminAuditEntry[];
  providers: ReturnType<typeof providerSummary>;
  sandbox: boolean;
  persisted: boolean;
};

function machineAuthorized(request: NextRequest) {
  const expected = process.env.ADMIN_API_KEY;
  const supplied = request.headers.get("x-admin-api-key");
  if (!expected || !supplied) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * L'administration est réservée au rôle ADMIN. La clé de service reste
 * acceptée pour les appels machine (supervision, scripts de déploiement).
 */
export async function requireAdmin(request: NextRequest) {
  if (machineAuthorized(request)) return { id: "service", phone: "service", role: "ADMIN" as const };

  const user = await authenticatedUser(request).catch(() => {
    throw new DomainError("Authentification requise.", 401);
  });

  if (hasDatabase()) {
    const record = await db().user.findUnique({ where: { id: user.id }, select: { role: true } });
    if (record?.role !== "ADMIN") throw new DomainError("Accès réservé aux administrateurs.", 403);
    return { ...user, role: "ADMIN" as const };
  }

  const seed = sandboxAccountSeed(user.phone);
  if (seed?.role !== "ADMIN") throw new DomainError("Accès réservé aux administrateurs.", 403);
  return { ...user, role: "ADMIN" as const };
}

function seededOverview(): AdminOverview {
  const tickets = SANDBOX_DATASET.accounts.flatMap((account) =>
    account.tickets.map((ticket) => ({
      id: ticket.reference,
      reference: ticket.reference,
      category: ticket.category,
      status: ticket.status,
      customer: account.displayName,
      updatedAt: new Date(Date.now() - ticket.ageHours * 3600 * 1000).toISOString(),
    })),
  );
  const kyc = SANDBOX_DATASET.accounts
    .filter((account) => account.kyc?.status === "PENDING_REVIEW")
    .map((account) => ({
      id: account.kyc!.reference,
      reference: account.kyc!.reference,
      documentType: account.kyc!.documentType,
      confidence: account.kyc!.confidence,
      customer: account.displayName,
      createdAt: new Date(Date.now() - account.kyc!.ageHours * 3600 * 1000).toISOString(),
    }));

  return {
    metrics: {
      users: SANDBOX_DATASET.accounts.length,
      transactions: SANDBOX_DATASET.accounts.reduce((sum, account) => sum + account.transactions.length, 0),
      openTickets: tickets.filter((ticket) => ticket.status !== "RESOLVED" && ticket.status !== "CLOSED").length,
      kycPending: kyc.length,
      volume30d: SANDBOX_DATASET.accounts.reduce(
        (sum, account) => sum + account.transactions.filter((tx) => tx.direction === "DEBIT").reduce((total, tx) => total + tx.amount, 0),
        0,
      ),
      generatedAt: new Date().toISOString(),
    },
    tickets,
    kyc,
    audit: [],
    providers: providerSummary(),
    sandbox: sandboxEnabled(),
    persisted: false,
  };
}

export async function adminOverview(): Promise<AdminOverview> {
  const assistant = await fetchAssistantPocMetrics();
  const base = !hasDatabase() ? seededOverview() : await adminOverviewFromDb();
  if (assistant) {
    base.metrics = {
      ...base.metrics,
      assistantTurns: assistant.turns,
      escalateRate: assistant.escalateRate,
      sourcedRate: assistant.sourcedRate,
      topEngines: assistant.topEngines,
    };
  }
  return base;
}

async function adminOverviewFromDb(): Promise<AdminOverview> {
  const since = new Date();
  since.setDate(since.getDate() - 30);

  const [users, transactions, openTickets, kycPending, volume, ticketRows, kycRows, auditRows] = await Promise.all([
    db().user.count(),
    db().transaction.count(),
    db().ticket.count({ where: { status: { in: ["OPEN", "IN_PROGRESS", "WAITING_CUSTOMER"] } } }),
    db().kycApplication.count({ where: { status: "PENDING_REVIEW" } }),
    db().transaction.aggregate({ _sum: { amount: true }, where: { direction: "DEBIT", createdAt: { gte: since } } }),
    db().ticket.findMany({
      where: { status: { in: ["OPEN", "IN_PROGRESS", "WAITING_CUSTOMER"] } },
      orderBy: { updatedAt: "desc" },
      take: 20,
      include: { user: { select: { displayName: true, phone: true } } },
    }),
    db().kycApplication.findMany({
      where: { status: "PENDING_REVIEW" },
      orderBy: { createdAt: "asc" },
      take: 20,
      include: { user: { select: { displayName: true, phone: true } } },
    }),
    db().auditEvent.findMany({ orderBy: { createdAt: "desc" }, take: 25 }),
  ]);

  return {
    metrics: {
      users,
      transactions,
      openTickets,
      kycPending,
      volume30d: Number(volume._sum.amount || 0),
      generatedAt: new Date().toISOString(),
    },
    tickets: ticketRows.map((ticket) => ({
      id: ticket.id,
      reference: ticket.reference,
      category: ticket.category,
      status: ticket.status,
      customer: ticket.user.displayName || ticket.user.phone,
      updatedAt: ticket.updatedAt.toISOString(),
    })),
    kyc: kycRows.map((application) => ({
      id: application.id,
      reference: application.reference,
      documentType: application.documentType,
      confidence: application.confidence,
      customer: application.user.displayName || application.user.phone,
      createdAt: application.createdAt.toISOString(),
    })),
    audit: auditRows.map((event) => ({
      id: event.id,
      action: event.action,
      resource: event.resource,
      outcome: event.outcome,
      createdAt: event.createdAt.toISOString(),
      hash: event.hash.slice(0, 12),
    })),
    providers: providerSummary(),
    sandbox: sandboxEnabled(),
    persisted: true,
  };
}
