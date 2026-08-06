import type { TicketStatus } from "@prisma/client";
import { apiFetch } from "./http";
import { db, hasDatabase } from "./db";
import { audit } from "./audit";
import { notify } from "./notifications";
import { liveEndpoint, liveHeaders, requireMode } from "./providers";
import { sandboxAccountSeed } from "../sandbox-dataset";

const DOMAIN = "ticketing" as const;
const DEFAULT_TEAM = "Service client Moov Money";

export type TicketInput = { customerId: string; category: string; description: string; conversationId?: string; summary?: string; channel?: string };

export type TicketEventView = { status: string; note: string | null; author: string; createdAt: string };

export type TicketView = {
  id: string;
  reference: string;
  category: string;
  description: string;
  summary: string | null;
  status: string;
  channel: string;
  assignedTeam: string;
  createdAt: string;
  updatedAt: string;
  events: TicketEventView[];
  simulated: boolean;
};

export const TICKET_STATUS_LABELS: Record<string, string> = {
  OPEN: "Ouverte",
  IN_PROGRESS: "En cours de traitement",
  WAITING_CUSTOMER: "En attente de votre réponse",
  RESOLVED: "Résolue",
  CLOSED: "Clôturée",
};

function reference() {
  return `MV-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 89999)}`;
}

/**
 * Repli sans base : la réclamation est retournée telle qu'elle a été créée pour
 * que le parcours reste démontrable, mais elle n'est pas conservée.
 */
function ephemeralTicket(input: TicketInput, ref: string): TicketView {
  const now = new Date().toISOString();
  return {
    id: ref,
    reference: ref,
    category: input.category,
    description: input.description,
    summary: input.summary ?? null,
    status: "OPEN",
    channel: input.channel ?? "app",
    assignedTeam: DEFAULT_TEAM,
    createdAt: now,
    updatedAt: now,
    events: [{ status: "OPEN", note: "Réclamation enregistrée.", author: "system", createdAt: now }],
    simulated: true,
  };
}

export async function createTicket(input: TicketInput): Promise<TicketView> {
  const mode = requireMode(DOMAIN);
  const ref = reference();

  const external = mode === "live"
    ? await apiFetch<{ id?: string; status?: string }>("Ticketing", liveEndpoint(DOMAIN, "/tickets"), {
        method: "POST",
        headers: liveHeaders(DOMAIN),
        body: JSON.stringify(input),
      })
    : undefined;

  if (!hasDatabase()) return { ...ephemeralTicket(input, ref), simulated: mode === "sandbox" };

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
      userId: user.id,
      events: { create: [{ status: "OPEN", note: "Réclamation enregistrée.", author: input.channel === "assistant" ? "assistant" : "client" }] },
    },
    include: { events: { orderBy: { createdAt: "asc" } } },
  });

  await audit("ticket.create", "ticket", "success", { userId: user.id, resourceId: ticket.id, metadata: { reference: ref, category: input.category } });
  await notify(input.customerId, {
    type: "ticket",
    title: `Réclamation ${ref} enregistrée`,
    body: input.summary || "Le service client Moov Money vous répondra sous 24 heures.",
    link: "/support",
    severity: "info",
  });

  return toView(ticket, mode === "sandbox");
}

type TicketRecord = {
  id: string;
  reference: string;
  category: string;
  description: string;
  summary: string | null;
  status: TicketStatus;
  channel: string;
  assignedTeam: string;
  createdAt: Date;
  updatedAt: Date;
  events: { status: TicketStatus; note: string | null; author: string; createdAt: Date }[];
};

function toView(ticket: TicketRecord, simulated: boolean): TicketView {
  return {
    id: ticket.id,
    reference: ticket.reference,
    category: ticket.category,
    description: ticket.description,
    summary: ticket.summary,
    status: ticket.status,
    channel: ticket.channel,
    assignedTeam: ticket.assignedTeam,
    createdAt: ticket.createdAt.toISOString(),
    updatedAt: ticket.updatedAt.toISOString(),
    events: ticket.events.map((event) => ({
      status: event.status,
      note: event.note,
      author: event.author,
      createdAt: event.createdAt.toISOString(),
    })),
    simulated,
  };
}

function seedTickets(customerId: string, simulated: boolean): TicketView[] {
  const seed = sandboxAccountSeed(customerId);
  if (!seed) return [];
  return seed.tickets.map((ticket) => {
    const createdAt = new Date(Date.now() - ticket.ageHours * 3600 * 1000);
    return {
      id: ticket.reference,
      reference: ticket.reference,
      category: ticket.category,
      description: ticket.description,
      summary: ticket.summary ?? null,
      status: ticket.status,
      channel: ticket.channel,
      assignedTeam: DEFAULT_TEAM,
      createdAt: createdAt.toISOString(),
      updatedAt: createdAt.toISOString(),
      events: ticket.events.map((event) => ({
        status: event.status,
        note: event.note,
        author: event.author,
        createdAt: new Date(Date.now() - event.ageHours * 3600 * 1000).toISOString(),
      })),
      simulated,
    };
  });
}

export async function listTickets(customerId: string): Promise<TicketView[]> {
  const mode = requireMode(DOMAIN);
  if (!hasDatabase()) return seedTickets(customerId, mode === "sandbox");
  const user = await db().user.findUnique({ where: { phone: customerId }, select: { id: true } });
  if (!user) return [];
  const tickets = await db().ticket.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    include: { events: { orderBy: { createdAt: "asc" } } },
  });
  return tickets.map((ticket) => toView(ticket, mode === "sandbox"));
}

export async function getTicket(ticketId: string, customerId?: string): Promise<TicketView> {
  const mode = requireMode(DOMAIN);

  if (hasDatabase() && customerId) {
    const ticket = await db().ticket.findFirst({
      where: { OR: [{ id: ticketId }, { reference: ticketId }], user: { phone: customerId } },
      include: { events: { orderBy: { createdAt: "asc" } } },
    });
    if (!ticket) throw new Error("Réclamation introuvable pour ce compte.");
    if (mode === "live" && ticket.externalId) {
      const remote = await apiFetch<{ status?: string }>("Ticketing", liveEndpoint(DOMAIN, `/tickets/${encodeURIComponent(ticket.externalId)}`), { headers: liveHeaders(DOMAIN) });
      return { ...toView(ticket, false), status: remote.status?.toUpperCase() ?? ticket.status };
    }
    return toView(ticket, mode === "sandbox");
  }

  if (customerId) {
    const seeded = seedTickets(customerId, mode === "sandbox").find((ticket) => ticket.reference === ticketId || ticket.id === ticketId);
    if (seeded) return seeded;
  }
  if (mode === "live") {
    return apiFetch<TicketView>("Ticketing", liveEndpoint(DOMAIN, `/tickets/${encodeURIComponent(ticketId)}`), { headers: liveHeaders(DOMAIN) });
  }
  throw new Error("Réclamation introuvable pour ce compte.");
}

export async function updateTicketStatus(ticketId: string, status: TicketStatus, note: string, author = "Service client Moov Money") {
  requireMode(DOMAIN);
  if (!hasDatabase()) throw new Error("La mise à jour d’une réclamation nécessite une base de données.");
  const ticket = await db().ticket.update({
    where: { id: ticketId },
    data: { status, events: { create: [{ status, note, author }] } },
    include: { user: { select: { phone: true } }, events: { orderBy: { createdAt: "asc" } } },
  });
  await audit("ticket.status", "ticket", status.toLowerCase(), { resourceId: ticket.id, metadata: { reference: ticket.reference, note } });
  await notify(ticket.user.phone, {
    type: "ticket",
    title: `Réclamation ${ticket.reference} — ${TICKET_STATUS_LABELS[status] ?? status}`,
    body: note,
    link: "/support",
    severity: status === "RESOLVED" ? "success" : "info",
  });
  return toView(ticket, false);
}
