import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { resolveRole, setDemoRole } from "./auth";
import { audit, memoryAuditJournal } from "./audit";
import { db, hasDatabase } from "./db";
import { DomainError } from "./route";
import { providerSummary, sandboxEnabled } from "./providers";
import { maskPhone, requireRole, type Actor, type Role } from "./rbac";
import { memoryActiveTickets } from "./ticketing";
import { memoryPendingKyc } from "./kyc";
import { SANDBOX_DATASET } from "../sandbox-dataset";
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

export type AdminQueueTicket = { id: string; reference: string; category: string; status: string; customer: string; updatedAt: string; priority?: string; assignedTo?: string | null };
export type AdminQueueKyc = { id: string; reference: string; documentType: string; confidence: number | null; customer: string; createdAt: string };
/** Entrée du journal : l'acteur est désigné par son rôle et son nom affiché, sans numéro. */
export type AdminAuditEntry = { id: string; action: string; resource: string; outcome: string; createdAt: string; hash: string; actor: string | null };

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

/** Acteur machine (supervision, scripts de déploiement) porteur de la clé d'administration. */
const MACHINE_ACTOR: Actor = { id: "service", phone: "service", role: "ADMIN", displayName: "Service d’administration" };

/**
 * L'administration est réservée au rôle ADMIN, relu côté serveur à chaque
 * appel. La clé d'administration reste acceptée pour les appels machine.
 */
export async function requireAdmin(request: NextRequest): Promise<Actor> {
  if (machineAuthorized(request)) return MACHINE_ACTOR;
  return requireRole(request, ["ADMIN"]);
}

const ROLE_SHORT: Record<string, string> = { CUSTOMER: "client", AGENT: "conseiller", ADMIN: "administrateur" };

function actorLabel(actorId: string | undefined | null, actorRole: string | undefined | null, names: Map<string, string>): string | null {
  if (!actorId) return null;
  const name = names.get(actorId) ?? (actorId === "service" ? MACHINE_ACTOR.displayName : null);
  const role = actorRole ? ROLE_SHORT[actorRole] ?? actorRole.toLowerCase() : null;
  return [name, role ? `(${role})` : null].filter(Boolean).join(" ") || null;
}

const DEMO_NAMES = new Map(SANDBOX_DATASET.accounts.map((account) => [account.id, account.displayName]));

function seededOverview(): AdminOverview {
  const tickets = memoryActiveTickets();
  const kyc = memoryPendingKyc();

  return {
    metrics: {
      users: SANDBOX_DATASET.accounts.length,
      transactions: SANDBOX_DATASET.accounts.reduce((sum, account) => sum + account.transactions.length, 0),
      openTickets: tickets.length,
      kycPending: kyc.length,
      volume30d: SANDBOX_DATASET.accounts.reduce(
        (sum, account) => sum + account.transactions.filter((tx) => tx.direction === "DEBIT").reduce((total, tx) => total + tx.amount, 0),
        0,
      ),
      generatedAt: new Date().toISOString(),
    },
    tickets,
    kyc,
    audit: memoryAuditJournal(25).map((event) => ({
      id: event.id,
      action: event.action,
      resource: event.resource,
      outcome: event.outcome,
      createdAt: event.createdAt,
      hash: event.hash.slice(0, 12),
      actor: actorLabel(event.actorId ?? event.userId, event.actorRole, DEMO_NAMES),
    })),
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
      include: { user: { select: { displayName: true, phone: true } }, assignedTo: { select: { displayName: true } } },
    }),
    db().kycApplication.findMany({
      where: { status: "PENDING_REVIEW" },
      orderBy: { createdAt: "asc" },
      take: 20,
      include: { user: { select: { displayName: true, phone: true } } },
    }),
    db().auditEvent.findMany({ orderBy: { createdAt: "desc" }, take: 25, include: { user: { select: { displayName: true } } } }),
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
      customer: ticket.user.displayName || maskPhone(ticket.user.phone),
      updatedAt: ticket.updatedAt.toISOString(),
      priority: ticket.priority,
      assignedTo: ticket.assignedTo?.displayName ?? null,
    })),
    kyc: kycRows.map((application) => ({
      id: application.id,
      reference: application.reference,
      documentType: application.documentType,
      confidence: application.confidence,
      customer: application.user.displayName || maskPhone(application.user.phone),
      createdAt: application.createdAt.toISOString(),
    })),
    audit: auditRows.map((event) => {
      const meta = (event.metadata ?? {}) as { actorId?: string; actorRole?: string };
      const names = new Map(DEMO_NAMES);
      if (event.userId && event.user?.displayName) names.set(event.userId, event.user.displayName);
      return {
        id: event.id,
        action: event.action,
        resource: event.resource,
        outcome: event.outcome,
        createdAt: event.createdAt.toISOString(),
        hash: event.hash.slice(0, 12),
        actor: actorLabel(meta.actorId ?? event.userId, meta.actorRole, names),
      };
    }),
    providers: providerSummary(),
    sandbox: sandboxEnabled(),
    persisted: true,
  };
}

// ——— Utilisateurs et rôles ———

export type AdminUserEntry = {
  id: string;
  displayName: string;
  phoneMasked: string;
  role: Role;
  self: boolean;
  demo: boolean;
};

/**
 * Comptes et rôles. Le numéro est masqué : la gestion des rôles n'a pas besoin
 * du numéro complet, et l'écran peut être projeté en démonstration.
 */
export async function listUsers(actor: Actor): Promise<AdminUserEntry[]> {
  if (!hasDatabase()) {
    return Promise.all(
      SANDBOX_DATASET.accounts.map(async (account) => ({
        id: account.id,
        displayName: account.displayName,
        phoneMasked: maskPhone(account.phone),
        role: await resolveRole(account.id, account.phone),
        self: account.id === actor.id,
        demo: true,
      })),
    );
  }
  const users = await db().user.findMany({ orderBy: [{ role: "desc" }, { createdAt: "asc" }], take: 200, select: { id: true, displayName: true, phone: true, role: true } });
  const demoIds = new Set(SANDBOX_DATASET.accounts.map((account) => account.id));
  return users.map((user) => ({
    id: user.id,
    displayName: user.displayName || maskPhone(user.phone),
    phoneMasked: maskPhone(user.phone),
    role: user.role,
    self: user.id === actor.id,
    demo: demoIds.has(user.id),
  }));
}

/**
 * Changement de rôle, journalisé avec l'acteur et les rôles avant et après.
 * Un administrateur ne peut pas se retirer lui-même le rôle ADMIN : l'espace
 * resterait sans administrateur au premier faux pas.
 */
export async function changeUserRole(actor: Actor, userId: string, role: Role): Promise<AdminUserEntry> {
  if (userId === actor.id && role !== "ADMIN") {
    throw new DomainError("Vous ne pouvez pas retirer votre propre rôle d’administrateur.", 409);
  }
  if (!hasDatabase()) {
    const account = SANDBOX_DATASET.accounts.find((entry) => entry.id === userId);
    if (!account) throw new DomainError("Utilisateur introuvable.", 404);
    const previous = await resolveRole(account.id, account.phone);
    setDemoRole(account.id, role);
    await audit("user.role", "user", "success", { actor: { id: actor.id, role: actor.role }, resourceId: account.id, metadata: { from: previous, to: role } });
    return { id: account.id, displayName: account.displayName, phoneMasked: maskPhone(account.phone), role, self: account.id === actor.id, demo: true };
  }
  const current = await db().user.findUnique({ where: { id: userId }, select: { role: true } });
  if (!current) throw new DomainError("Utilisateur introuvable.", 404);
  const user = await db().user.update({ where: { id: userId }, data: { role }, select: { id: true, displayName: true, phone: true, role: true } });
  await audit("user.role", "user", "success", { actor: { id: actor.id, role: actor.role }, resourceId: user.id, metadata: { from: current.role, to: role } });
  return {
    id: user.id,
    displayName: user.displayName || maskPhone(user.phone),
    phoneMasked: maskPhone(user.phone),
    role: user.role,
    self: user.id === actor.id,
    demo: SANDBOX_DATASET.accounts.some((account) => account.id === user.id),
  };
}
