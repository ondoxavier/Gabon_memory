import type { Prisma, TicketPriority as DbTicketPriority, TicketStatus } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { apiFetch } from "./http";
import { db, hasDatabase } from "./db";
import { audit, type AuditActor } from "./audit";
import { notify } from "./notifications";
import { liveEndpoint, liveHeaders, requireMode } from "./providers";
import { DomainError } from "./route";
import { SANDBOX_DATASET, sandboxAccountSeed, type SandboxAccountSeed, type SandboxTicket } from "../sandbox-dataset";
import type { UserRole } from "../provisional-users";

const DOMAIN = "ticketing" as const;
const DEFAULT_TEAM = "Service client Moov Money";
/**
 * Délai de première réponse affiché au client à l'ouverture d'un dossier (voir
 * `createTicket`) et sur l'écran Assistance : l'échéance du dossier reprend
 * exactement cet engagement.
 */
import { FIRST_RESPONSE_HOURS } from "./ticket-policy";

export type TicketPriority = "LOW" | "NORMAL" | "HIGH" | "URGENT";
export type MessageVisibility = "PUBLIC" | "INTERNAL";
export const TICKET_PRIORITIES: readonly TicketPriority[] = ["LOW", "NORMAL", "HIGH", "URGENT"];
const PRIORITY_RANK: Record<TicketPriority, number> = { URGENT: 0, HIGH: 1, NORMAL: 2, LOW: 3 };

export const TICKET_PRIORITY_LABELS: Record<TicketPriority, string> = {
  LOW: "Basse",
  NORMAL: "Normale",
  HIGH: "Haute",
  URGENT: "Urgente",
};

export type TicketInput = { customerId: string; category: string; description: string; conversationId?: string; summary?: string; channel?: string };

/** Auteur d'une action de back-office : identité et rôle relus côté serveur. */
export type TicketActor = { id: string; role: UserRole; displayName: string };

export type TicketEventView = { status: string; note: string | null; author: string; createdAt: string };

export type TicketMessageView = {
  id: string;
  body: string;
  visibility: MessageVisibility;
  authorRole: UserRole;
  authorName: string;
  /** Vrai quand le message vient de la personne qui consulte (client ou conseiller). */
  mine?: boolean;
  createdAt: string;
};

export type TicketView = {
  id: string;
  reference: string;
  category: string;
  description: string;
  summary: string | null;
  status: string;
  priority: TicketPriority;
  dueAt: string | null;
  channel: string;
  assignedTeam: string;
  /** Conseiller en charge : visible des conseillers et administrateurs seulement. */
  assignedTo: { id: string; name: string } | null;
  conversationId: string | null;
  createdAt: string;
  updatedAt: string;
  events: TicketEventView[];
  messages: TicketMessageView[];
  simulated: boolean;
};

export const TICKET_STATUS_LABELS: Record<string, string> = {
  OPEN: "Ouverte",
  IN_PROGRESS: "En cours de traitement",
  WAITING_CUSTOMER: "En attente de votre réponse",
  RESOLVED: "Résolue",
  CLOSED: "Clôturée",
};

const ACTIVE_STATUSES = ["OPEN", "IN_PROGRESS", "WAITING_CUSTOMER"] as const;

function reference() {
  return `MV-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 89999)}`;
}

/**
 * Priorité de départ, à valider par l'exploitation : un accès bloqué au
 * portefeuille (PIN) ou de l'argent en transit (transfert) passe devant le
 * reste de la file. Le conseiller peut ensuite traiter dans l'ordre affiché.
 */
export function defaultPriority(category: string): TicketPriority {
  return category === "pin" || category === "transfert" ? "HIGH" : "NORMAL";
}

// ——— État interne commun (base ou mémoire) ———

type TicketState = {
  id: string;
  reference: string;
  category: string;
  description: string;
  summary: string | null;
  status: TicketStatus;
  priority: TicketPriority;
  dueAt: Date | null;
  channel: string;
  assignedTeam: string;
  assignedTo: { id: string; name: string } | null;
  conversationId: string | null;
  externalId: string | null;
  customer: { id: string; phone: string; displayName: string };
  createdAt: Date;
  updatedAt: Date;
  events: { status: TicketStatus; note: string | null; author: string; createdAt: Date }[];
  messages: { id: string; body: string; visibility: MessageVisibility; authorRole: UserRole; authorName: string; authorId: string | null; createdAt: Date }[];
};

const TICKET_INCLUDE = {
  events: { orderBy: { createdAt: "asc" } },
  messages: { orderBy: { createdAt: "asc" } },
  assignedTo: { select: { id: true, displayName: true, phone: true } },
  user: { select: { id: true, phone: true, displayName: true } },
} as const satisfies Prisma.TicketInclude;

type TicketRecord = Prisma.TicketGetPayload<{ include: typeof TICKET_INCLUDE }>;

function fromRecord(ticket: TicketRecord): TicketState {
  return {
    id: ticket.id,
    reference: ticket.reference,
    category: ticket.category,
    description: ticket.description,
    summary: ticket.summary,
    status: ticket.status,
    priority: ticket.priority,
    dueAt: ticket.dueAt,
    channel: ticket.channel,
    assignedTeam: ticket.assignedTeam,
    assignedTo: ticket.assignedTo
      ? { id: ticket.assignedTo.id, name: ticket.assignedTo.displayName || sandboxAccountSeed(ticket.assignedTo.phone)?.displayName || "Conseiller" }
      : null,
    conversationId: ticket.conversationId,
    externalId: ticket.externalId,
    customer: {
      id: ticket.user.id,
      phone: ticket.user.phone,
      displayName: ticket.user.displayName || sandboxAccountSeed(ticket.user.phone)?.displayName || "Client Moov Money",
    },
    createdAt: ticket.createdAt,
    updatedAt: ticket.updatedAt,
    events: ticket.events.map((event) => ({ status: event.status, note: event.note, author: event.author, createdAt: event.createdAt })),
    messages: ticket.messages.map((message) => ({
      id: message.id,
      body: message.body,
      visibility: message.visibility,
      authorRole: message.authorRole,
      authorName: message.authorName,
      authorId: message.authorId,
      createdAt: message.createdAt,
    })),
  };
}

function simulated() {
  return requireMode(DOMAIN) === "sandbox";
}

/** Vue complète, réservée aux conseillers et administrateurs (notes internes comprises). */
function staffView(state: TicketState, viewerId?: string): TicketView {
  return {
    id: state.id,
    reference: state.reference,
    category: state.category,
    description: state.description,
    summary: state.summary,
    status: state.status,
    priority: state.priority,
    dueAt: state.dueAt?.toISOString() ?? null,
    channel: state.channel,
    assignedTeam: state.assignedTeam,
    assignedTo: state.assignedTo,
    conversationId: state.conversationId,
    createdAt: state.createdAt.toISOString(),
    updatedAt: state.updatedAt.toISOString(),
    events: state.events.map((event) => ({ status: event.status, note: event.note, author: event.author, createdAt: event.createdAt.toISOString() })),
    messages: state.messages.map((message) => ({
      id: message.id,
      body: message.body,
      visibility: message.visibility,
      authorRole: message.authorRole,
      authorName: message.authorName,
      mine: Boolean(viewerId && message.authorId === viewerId),
      createdAt: message.createdAt.toISOString(),
    })),
    simulated: simulated(),
  };
}

const NON_STAFF_AUTHORS = new Set(["client", "assistant", "system"]);
const CUSTOMER_FACING_AUTHORS = new Set([...NON_STAFF_AUTHORS, DEFAULT_TEAM]);

/**
 * Vue client : jamais de note interne, jamais le nom d'un conseiller. Les
 * réponses de l'équipe sont signées « Service client Moov Money », ce qui suffit
 * au client et limite la diffusion de l'identité du personnel.
 */
function customerView(state: TicketState): TicketView {
  const view = staffView(state, state.customer.id);
  return {
    ...view,
    assignedTo: null,
    events: view.events.map((event) => ({ ...event, author: CUSTOMER_FACING_AUTHORS.has(event.author) ? event.author : DEFAULT_TEAM })),
    messages: view.messages
      .filter((message) => message.visibility === "PUBLIC")
      .map((message) => (message.authorRole === "CUSTOMER" ? message : { ...message, authorName: DEFAULT_TEAM })),
  };
}

// ——— Registre en mémoire (mode démonstration sans base) ———

/**
 * Sans base de données, les dossiers vivent dans une projection en mémoire du
 * jeu de démonstration, comme le portefeuille simulé : création, prise en
 * charge, échanges et changements de statut restent cohérents le temps du
 * processus, ce qui rend l'espace conseiller démontrable sur un poste nu.
 */
const memoryTickets = new Map<string, TicketState>();
let memorySeeded = false;

function hoursAgo(hours: number) {
  return new Date(Date.now() - hours * 3600 * 1000);
}

function fromSeed(account: SandboxAccountSeed, ticket: SandboxTicket): TicketState {
  const createdAt = hoursAgo(ticket.ageHours);
  const lastEventAge = ticket.events.reduce((min, event) => Math.min(min, event.ageHours), ticket.ageHours);
  return {
    id: ticket.reference,
    reference: ticket.reference,
    category: ticket.category,
    description: ticket.description,
    summary: ticket.summary ?? null,
    status: ticket.status as TicketStatus,
    priority: defaultPriority(ticket.category),
    dueAt: new Date(createdAt.getTime() + FIRST_RESPONSE_HOURS * 3600 * 1000),
    channel: ticket.channel,
    assignedTeam: DEFAULT_TEAM,
    assignedTo: null,
    conversationId: null,
    externalId: null,
    customer: { id: account.id, phone: account.phone, displayName: account.displayName },
    createdAt,
    updatedAt: hoursAgo(lastEventAge),
    events: ticket.events.map((event) => ({ status: event.status as TicketStatus, note: event.note, author: event.author, createdAt: hoursAgo(event.ageHours) })),
    messages: [],
  };
}

function memoryStore(): Map<string, TicketState> {
  if (!memorySeeded) {
    memorySeeded = true;
    for (const account of SANDBOX_DATASET.accounts) {
      for (const ticket of account.tickets) memoryTickets.set(ticket.reference, fromSeed(account, ticket));
    }
  }
  return memoryTickets;
}

/** Réservé aux tests : repart du jeu de démonstration. */
export function resetMemoryTickets() {
  memoryTickets.clear();
  memorySeeded = false;
}

function memoryFind(ticketId: string): TicketState | undefined {
  const store = memoryStore();
  return store.get(ticketId) ?? [...store.values()].find((ticket) => ticket.id === ticketId);
}

function customerIdentity(phoneOrId: string) {
  const seed = sandboxAccountSeed(phoneOrId);
  return seed
    ? { id: seed.id, phone: seed.phone, displayName: seed.displayName }
    : { id: phoneOrId, phone: phoneOrId, displayName: "Client Moov Money" };
}

// ——— Lecture et écriture unifiées ———

async function loadState(ticketId: string): Promise<TicketState | undefined> {
  if (!hasDatabase()) return memoryFind(ticketId);
  const record = await db().ticket.findFirst({ where: { OR: [{ id: ticketId }, { reference: ticketId }] }, include: TICKET_INCLUDE });
  return record ? fromRecord(record) : undefined;
}

async function requireState(ticketId: string): Promise<TicketState> {
  const state = await loadState(ticketId);
  if (!state) throw new DomainError("Dossier introuvable.", 404);
  return state;
}

export async function createTicket(input: TicketInput): Promise<TicketView> {
  const mode = requireMode(DOMAIN);
  const ref = reference();
  const priority = defaultPriority(input.category);
  const now = new Date();
  const dueAt = new Date(now.getTime() + FIRST_RESPONSE_HOURS * 3600 * 1000);
  const author = input.channel === "assistant" ? "assistant" : "client";

  const external = mode === "live"
    ? await apiFetch<{ id?: string; status?: string }>("Ticketing", liveEndpoint(DOMAIN, "/tickets"), {
        method: "POST",
        headers: liveHeaders(DOMAIN),
        body: JSON.stringify(input),
      })
    : undefined;

  let state: TicketState;
  if (!hasDatabase()) {
    state = {
      id: ref,
      reference: ref,
      category: input.category,
      description: input.description,
      summary: input.summary ?? null,
      status: "OPEN",
      priority,
      dueAt,
      channel: input.channel ?? "app",
      assignedTeam: DEFAULT_TEAM,
      assignedTo: null,
      conversationId: input.conversationId ?? null,
      externalId: external?.id ?? null,
      customer: customerIdentity(input.customerId),
      createdAt: now,
      updatedAt: now,
      events: [{ status: "OPEN", note: "Réclamation enregistrée.", author, createdAt: now }],
      messages: [],
    };
    memoryStore().set(ref, state);
    await audit("ticket.create", "ticket", "success", { userId: state.customer.id, resourceId: ref, metadata: { reference: ref, category: input.category, channel: state.channel } });
  } else {
    const user = await db().user.upsert({ where: { phone: input.customerId }, update: {}, create: { phone: input.customerId } });
    const ticket = await db().ticket.create({
      data: {
        reference: ref,
        category: input.category,
        description: input.description,
        summary: input.summary,
        channel: input.channel ?? "app",
        conversationId: input.conversationId,
        externalId: external?.id,
        priority: priority as DbTicketPriority,
        dueAt,
        userId: user.id,
        events: { create: [{ status: "OPEN", note: "Réclamation enregistrée.", author }] },
      },
      include: TICKET_INCLUDE,
    });
    state = fromRecord(ticket);
    await audit("ticket.create", "ticket", "success", { userId: user.id, resourceId: ticket.id, metadata: { reference: ref, category: input.category, channel: state.channel } });
  }

  await notify(state.customer.phone, {
    type: "ticket",
    title: `Réclamation ${ref} enregistrée`,
    body: input.summary || `Le service client Moov Money vous répondra sous ${FIRST_RESPONSE_HOURS} heures.`,
    link: "/support",
    severity: "info",
  });

  return customerView(state);
}

export async function listTickets(customerId: string): Promise<TicketView[]> {
  requireMode(DOMAIN);
  if (!hasDatabase()) {
    const customer = customerIdentity(customerId);
    return [...memoryStore().values()]
      .filter((ticket) => ticket.customer.phone === customer.phone)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map(customerView);
  }
  const user = await db().user.findUnique({ where: { phone: customerId }, select: { id: true } });
  if (!user) return [];
  const tickets = await db().ticket.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, include: TICKET_INCLUDE });
  return tickets.map((ticket) => customerView(fromRecord(ticket)));
}

/** Dossier vu par son client : la propriété est vérifiée par le numéro de la session. */
export async function getTicket(ticketId: string, customerId?: string): Promise<TicketView> {
  const mode = requireMode(DOMAIN);

  if (customerId) {
    const state = await loadState(ticketId);
    if (state && state.customer.phone === customerIdentity(customerId).phone) {
      if (hasDatabase() && mode === "live" && state.externalId) {
        const remote = await apiFetch<{ status?: string }>("Ticketing", liveEndpoint(DOMAIN, `/tickets/${encodeURIComponent(state.externalId)}`), { headers: liveHeaders(DOMAIN) });
        return { ...customerView(state), simulated: false, status: remote.status?.toUpperCase() ?? state.status };
      }
      return customerView(state);
    }
    // Jamais de lecture distante sans preuve de propriété : un client ne consulte que ses dossiers.
    throw new DomainError("Réclamation introuvable pour ce compte.", 404);
  }
  if (mode === "live") {
    return apiFetch<TicketView>("Ticketing", liveEndpoint(DOMAIN, `/tickets/${encodeURIComponent(ticketId)}`), { headers: liveHeaders(DOMAIN) });
  }
  throw new DomainError("Réclamation introuvable pour ce compte.", 404);
}

const MESSAGE_MAX = 2000;

async function appendMessage(
  state: TicketState,
  message: { body: string; visibility: MessageVisibility; authorRole: UserRole; authorName: string; authorId: string },
  nextStatus?: TicketStatus,
  event?: { note: string; author: string },
): Promise<TicketState> {
  const body = message.body.trim().slice(0, MESSAGE_MAX);
  if (!hasDatabase()) {
    const now = new Date();
    state.messages.push({ id: randomUUID(), ...message, body, createdAt: now });
    if (nextStatus && nextStatus !== state.status) {
      state.status = nextStatus;
      if (event) state.events.push({ status: nextStatus, note: event.note, author: event.author, createdAt: now });
    }
    state.updatedAt = now;
    return state;
  }
  const knownAuthor = await db().user.findUnique({ where: { id: message.authorId }, select: { id: true } });
  const changeStatus = Boolean(nextStatus && nextStatus !== state.status);
  const record = await db().ticket.update({
    where: { id: state.id },
    data: {
      messages: { create: [{ body, visibility: message.visibility, authorRole: message.authorRole, authorName: message.authorName, authorId: knownAuthor?.id }] },
      ...(changeStatus && nextStatus
        ? { status: nextStatus, ...(event ? { events: { create: [{ status: nextStatus, note: event.note, author: event.author }] } } : {}) }
        : {}),
    },
    include: TICKET_INCLUDE,
  });
  return fromRecord(record);
}

/**
 * Réponse du client sur son propre dossier. Un dossier en attente de sa
 * réponse repasse en traitement pour revenir dans la file du conseiller.
 */
export async function addCustomerMessage(ticketId: string, customer: { id: string; phone: string; displayName?: string }, body: string): Promise<TicketView> {
  requireMode(DOMAIN);
  const state = await loadState(ticketId);
  if (!state || state.customer.phone !== customer.phone) throw new DomainError("Réclamation introuvable pour ce compte.", 404);
  if (state.status === "CLOSED") throw new DomainError("Cette réclamation est clôturée : ouvrez une nouvelle demande si besoin.", 409);
  const next = await appendMessage(
    state,
    { body, visibility: "PUBLIC", authorRole: "CUSTOMER", authorName: customer.displayName || state.customer.displayName, authorId: customer.id },
    state.status === "WAITING_CUSTOMER" || state.status === "RESOLVED" ? "IN_PROGRESS" : undefined,
    { note: "Réponse du client reçue.", author: "client" },
  );
  await audit("ticket.message", "ticket", "success", {
    actor: { id: customer.id, role: "CUSTOMER" },
    resourceId: next.id,
    metadata: { reference: next.reference, visibility: "PUBLIC" },
  });
  return customerView(next);
}

function auditActor(actor: TicketActor): AuditActor {
  return { id: actor.id, role: actor.role };
}

export async function updateTicketStatus(ticketId: string, status: TicketStatus, note: string, actor: TicketActor): Promise<TicketView> {
  requireMode(DOMAIN);
  const state = await ensureAgentCanWrite(await requireState(ticketId), actor);
  let next: TicketState;
  if (!hasDatabase()) {
    const now = new Date();
    state.status = status;
    state.events.push({ status, note, author: actor.displayName, createdAt: now });
    state.updatedAt = now;
    next = state;
  } else {
    const record = await db().ticket.update({
      where: { id: state.id },
      data: { status, events: { create: [{ status, note, author: actor.displayName }] } },
      include: TICKET_INCLUDE,
    });
    next = fromRecord(record);
  }
  await audit("ticket.status", "ticket", status.toLowerCase(), { actor: auditActor(actor), resourceId: next.id, metadata: { reference: next.reference } });
  await notify(next.customer.phone, {
    type: "ticket",
    title: `Réclamation ${next.reference} : ${TICKET_STATUS_LABELS[status] ?? status}`,
    body: note,
    link: "/support",
    severity: status === "RESOLVED" ? "success" : "info",
  });
  return staffView(next, actor.id);
}

// ——— Espace conseiller ———

export type AgentQueueScope = "default" | "mine" | "unassigned" | "all";

export type AgentQueueItem = {
  reference: string;
  category: string;
  summary: string | null;
  status: string;
  priority: TicketPriority;
  channel: string;
  customer: string;
  assignedTo: { id: string; name: string } | null;
  mine: boolean;
  createdAt: string;
  updatedAt: string;
  dueAt: string | null;
  overdue: boolean;
  ageHours: number;
};

function queueItem(state: TicketState, actor: TicketActor): AgentQueueItem {
  const now = Date.now();
  return {
    reference: state.reference,
    category: state.category,
    summary: state.summary,
    status: state.status,
    priority: state.priority,
    channel: state.channel,
    // Prénom et nom seulement : le numéro n'apparaît que masqué, dans la fiche du dossier.
    customer: state.customer.displayName,
    assignedTo: state.assignedTo,
    mine: state.assignedTo?.id === actor.id,
    createdAt: state.createdAt.toISOString(),
    updatedAt: state.updatedAt.toISOString(),
    dueAt: state.dueAt?.toISOString() ?? null,
    overdue: Boolean(state.dueAt && state.dueAt.getTime() < now && state.status === "OPEN"),
    ageHours: Math.max(0, Math.round((now - state.createdAt.getTime()) / 3600_000)),
  };
}

/**
 * File des dossiers actifs, triée par priorité puis ancienneté. Par défaut :
 * les dossiers non attribués et ceux de l'acteur ; un administrateur peut
 * demander toute la file.
 */
export async function agentQueue(actor: TicketActor, scope: AgentQueueScope = "default"): Promise<AgentQueueItem[]> {
  requireMode(DOMAIN);
  let states: TicketState[];
  if (!hasDatabase()) {
    states = [...memoryStore().values()].filter((ticket) => (ACTIVE_STATUSES as readonly string[]).includes(ticket.status));
  } else {
    const records = await db().ticket.findMany({
      where: { status: { in: [...ACTIVE_STATUSES] } },
      orderBy: { createdAt: "asc" },
      take: 200,
      include: TICKET_INCLUDE,
    });
    states = records.map(fromRecord);
  }
  const effective = scope === "all" && actor.role !== "ADMIN" ? "default" : scope;
  const visible = states.filter((ticket) => {
    if (effective === "all") return true;
    if (effective === "mine") return ticket.assignedTo?.id === actor.id;
    if (effective === "unassigned") return !ticket.assignedTo;
    return !ticket.assignedTo || ticket.assignedTo.id === actor.id;
  });
  return visible
    .sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.createdAt.getTime() - b.createdAt.getTime())
    .map((ticket) => queueItem(ticket, actor));
}

export type CustomerCard = {
  displayName: string;
  phoneMasked: string;
  kycStatus: string | null;
  ticketCount: number;
  openTicketCount: number;
};

/** Dossier complet pour un conseiller : la consultation est journalisée avec l'acteur. */
export async function agentTicket(ticketId: string, actor: TicketActor): Promise<{ ticket: TicketView; state: { customerPhone: string; customerId: string } }> {
  requireMode(DOMAIN);
  const state = await requireState(ticketId);
  assertAgentCanRead(state, actor);
  await audit("ticket.view", "ticket", "success", { actor: auditActor(actor), resourceId: state.id, metadata: { reference: state.reference } });
  return { ticket: staffView(state, actor.id), state: { customerPhone: state.customer.phone, customerId: state.customer.id } };
}

/** Nombre de dossiers du client, pour la fiche minimisée du conseiller. */
/**
 * Opération Moov Money confirmée par le client : elle s'inscrit dans l'historique de ses
 * dossiers ouverts (décision de Christian du 14 oct. 2026), pour que le conseiller qui
 * les traite la voie. Le statut ne change pas et aucun dossier n'est créé.
 */
export async function recordOperationOnOpenTickets(customerPhone: string, note: string): Promise<number> {
  const author = "Moov Assist";
  if (!hasDatabase()) {
    const now = new Date();
    const open = [...memoryStore().values()].filter(
      (ticket) => ticket.customer.phone === customerPhone && (ACTIVE_STATUSES as readonly string[]).includes(ticket.status),
    );
    for (const ticket of open) {
      ticket.events.push({ status: ticket.status, note, author, createdAt: now });
      ticket.updatedAt = now;
    }
    return open.length;
  }
  const user = await db().user.findUnique({ where: { phone: customerPhone }, select: { id: true } });
  if (!user) return 0;
  const open = await db().ticket.findMany({
    where: { userId: user.id, status: { in: [...ACTIVE_STATUSES] } },
    select: { id: true, status: true },
  });
  await Promise.all(
    open.map((ticket) =>
      db().ticket.update({ where: { id: ticket.id }, data: { events: { create: [{ status: ticket.status, note, author }] } } }),
    ),
  );
  return open.length;
}

export async function customerTicketCounts(customerPhone: string): Promise<{ total: number; open: number }> {
  if (!hasDatabase()) {
    const tickets = [...memoryStore().values()].filter((ticket) => ticket.customer.phone === customerPhone);
    return { total: tickets.length, open: tickets.filter((ticket) => (ACTIVE_STATUSES as readonly string[]).includes(ticket.status)).length };
  }
  const user = await db().user.findUnique({ where: { phone: customerPhone }, select: { id: true } });
  if (!user) return { total: 0, open: 0 };
  const [total, open] = await Promise.all([
    db().ticket.count({ where: { userId: user.id } }),
    db().ticket.count({ where: { userId: user.id, status: { in: [...ACTIVE_STATUSES] } } }),
  ]);
  return { total, open };
}

/**
 * Prise en charge d'un dossier. Un dossier déjà attribué à un autre conseiller
 * n'est réattribué que par un administrateur, explicitement.
 */
export async function claimTicket(ticketId: string, actor: TicketActor, force = false): Promise<TicketView> {
  requireMode(DOMAIN);
  const state = await requireState(ticketId);
  if (state.status === "CLOSED" || state.status === "RESOLVED") throw new DomainError("Ce dossier est déjà traité.", 409);
  if (state.assignedTo && state.assignedTo.id !== actor.id && !(force && actor.role === "ADMIN")) {
    throw new DomainError(`Ce dossier est déjà pris en charge par ${state.assignedTo.name}.`, 409);
  }
  const previous = state.assignedTo?.id ?? null;
  const next = await applyClaim(state, actor);
  await audit("ticket.claim", "ticket", "success", {
    actor: auditActor(actor),
    resourceId: next.id,
    metadata: { reference: next.reference, reassigned: Boolean(previous && previous !== actor.id) },
  });
  return staffView(next, actor.id);
}

/** Attribution effective du dossier à l'acteur (le dossier ouvert passe en traitement). */
async function applyClaim(state: TicketState, actor: TicketActor): Promise<TicketState> {
  const nextStatus: TicketStatus = state.status === "OPEN" ? "IN_PROGRESS" : state.status;
  let next: TicketState;
  if (!hasDatabase()) {
    const now = new Date();
    state.assignedTo = { id: actor.id, name: actor.displayName };
    if (nextStatus !== state.status) {
      state.status = nextStatus;
      state.events.push({ status: nextStatus, note: "Prise en charge par un conseiller.", author: actor.displayName, createdAt: now });
    }
    state.updatedAt = now;
    next = state;
  } else {
    const known = await db().user.findUnique({ where: { id: actor.id }, select: { id: true } });
    if (!known) throw new DomainError("Compte conseiller absent de la base : prise en charge impossible.", 409);
    const record = await db().ticket.update({
      where: { id: state.id },
      data: {
        assignedToId: actor.id,
        ...(nextStatus !== state.status
          ? { status: nextStatus, events: { create: [{ status: nextStatus, note: "Prise en charge par un conseiller.", author: actor.displayName }] } }
          : {}),
      },
      include: TICKET_INCLUDE,
    });
    next = fromRecord(record);
  }
  return next;
}

/**
 * Lecture d'un dossier par un conseiller : permise sur un dossier non attribué
 * ou attribué à lui ; refusée sur le dossier d'un autre. L'administrateur lit tout.
 */
function assertAgentCanRead(state: TicketState, actor: TicketActor) {
  if (actor.role === "ADMIN") return;
  if (state.assignedTo && state.assignedTo.id !== actor.id) {
    throw new DomainError(`Ce dossier est pris en charge par ${state.assignedTo.name} : il ne vous est pas accessible.`, 403);
  }
}

/**
 * Écriture (réponse, note interne, statut) : un conseiller n'agit que sur un
 * dossier qui lui est attribué. Un dossier non attribué lui est attribué
 * automatiquement à sa première action, et cette prise en charge est
 * journalisée. L'administrateur garde tous les droits, sans réattribution.
 */
async function ensureAgentCanWrite(state: TicketState, actor: TicketActor): Promise<TicketState> {
  if (actor.role === "ADMIN") return state;
  assertAgentCanRead(state, actor);
  if (state.assignedTo) return state;
  const next = await applyClaim(state, actor);
  await audit("ticket.claim", "ticket", "success", {
    actor: auditActor(actor),
    resourceId: next.id,
    metadata: { reference: next.reference, reassigned: false, automatic: true },
  });
  return next;
}

/**
 * Message d'un conseiller : réponse publique (le client est notifié) ou note
 * interne (jamais visible du client). Le contenu n'entre pas dans le journal.
 */
export async function addAgentMessage(ticketId: string, actor: TicketActor, body: string, visibility: MessageVisibility): Promise<TicketView> {
  requireMode(DOMAIN);
  const loaded = await requireState(ticketId);
  if (loaded.status === "CLOSED") throw new DomainError("Ce dossier est clôturé.", 409);
  const state = await ensureAgentCanWrite(loaded, actor);
  const next = await appendMessage(state, { body, visibility, authorRole: actor.role, authorName: actor.displayName, authorId: actor.id });
  await audit("ticket.message", "ticket", "success", {
    actor: auditActor(actor),
    resourceId: next.id,
    metadata: { reference: next.reference, visibility },
  });
  if (visibility === "PUBLIC") {
    await notify(next.customer.phone, {
      type: "ticket",
      title: `Réponse du service client sur ${next.reference}`,
      body: "Un conseiller a répondu à votre réclamation. Ouvrez-la pour lire sa réponse.",
      link: "/support",
      severity: "info",
    });
  }
  return staffView(next, actor.id);
}

// ——— Lecture de service (contrat C5) ———

export type ServiceTicketSummary = {
  reference: string;
  status: string;
  statusLabel: string;
  category: string;
  updatedAt: string;
  lastAgentReply: { text: string; at: string } | null;
};

function lastAgentReply(state: TicketState): { text: string; at: string } | null {
  // Seuls les messages publics de l'équipe : une note interne ne sort jamais vers l'assistant.
  const message = [...state.messages].reverse().find((entry) => entry.visibility === "PUBLIC" && entry.authorRole !== "CUSTOMER");
  if (message) return { text: message.body, at: message.createdAt.toISOString() };
  // À défaut, la dernière note d'étape écrite par l'équipe (déjà visible du client sur son suivi).
  const event = [...state.events].reverse().find((entry) => Boolean(entry.note) && !NON_STAFF_AUTHORS.has(entry.author));
  return event?.note ? { text: event.note, at: event.createdAt.toISOString() } : null;
}

/**
 * Dossiers d'un client pour l'assistant FastAPI (`GET /api/service/tickets`) :
 * statut, libellé client et dernière réponse publique de l'équipe.
 */
export async function serviceTicketSummaries(customer: { phone: string }): Promise<ServiceTicketSummary[]> {
  requireMode(DOMAIN);
  let states: TicketState[];
  if (!hasDatabase()) {
    states = [...memoryStore().values()].filter((ticket) => ticket.customer.phone === customer.phone);
  } else {
    const user = await db().user.findUnique({ where: { phone: customer.phone }, select: { id: true } });
    states = user
      ? (await db().ticket.findMany({ where: { userId: user.id }, orderBy: { updatedAt: "desc" }, take: 20, include: TICKET_INCLUDE })).map(fromRecord)
      : [];
  }
  return states
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
    .map((state) => ({
      reference: state.reference,
      status: state.status,
      statusLabel: TICKET_STATUS_LABELS[state.status] ?? state.status,
      category: state.category,
      updatedAt: state.updatedAt.toISOString(),
      lastAgentReply: lastAgentReply(state),
    }));
}

/** Dossiers actifs du registre en mémoire, pour le tableau de bord sans base. */
export function memoryActiveTickets() {
  return [...memoryStore().values()]
    .filter((ticket) => (ACTIVE_STATUSES as readonly string[]).includes(ticket.status))
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
    .map((ticket) => ({
      id: ticket.id,
      reference: ticket.reference,
      category: ticket.category,
      status: ticket.status,
      customer: ticket.customer.displayName,
      updatedAt: ticket.updatedAt.toISOString(),
      priority: ticket.priority,
      assignedTo: ticket.assignedTo?.name ?? null,
    }));
}
