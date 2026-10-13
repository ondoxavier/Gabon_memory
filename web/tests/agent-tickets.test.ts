import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET as agentQueue } from "../app/api/agent/queue/route";
import { GET as agentTicket, PATCH as patchAgentTicket } from "../app/api/agent/tickets/[reference]/route";
import { POST as claim } from "../app/api/agent/tickets/[reference]/claim/route";
import { POST as agentMessage } from "../app/api/agent/tickets/[reference]/messages/route";
import { GET as customerTicket } from "../app/api/tickets/[reference]/route";
import { GET as customerTickets, POST as createCustomerTicket } from "../app/api/tickets/route";
import { POST as customerMessage } from "../app/api/tickets/[reference]/messages/route";
import { GET as serviceTickets } from "../app/api/service/tickets/route";
import { GET as adminMetrics } from "../app/api/admin/metrics/route";
import { POST as escalate } from "../app/api/escalate/route";
import { createSessionToken, sessionCookie } from "../lib/server/session";
import { resetMemoryTickets } from "../lib/server/ticketing";
import { resetDemoRoles, setDemoRole } from "../lib/server/auth";

const CUSTOMER = { id: "user-jean-direl", phone: "06123456" };
const OTHER_CUSTOMER = { id: "user-xavier-ondo", phone: "06123458" };
const ADMIN = { id: "user-christian-beyeme", phone: "06123457" };
const AGENT = { id: "user-conseiller-demo", phone: "06123459" };
const SEEDED = "MV-2026-10482"; // dossier de démonstration de Jean Direl

let ip = 200;

beforeEach(() => {
  delete process.env.DATABASE_URL;
  process.env.SESSION_SECRET = "test-secret-that-is-longer-than-thirty-two-characters";
  process.env.SERVICE_API_KEY = "service-key-for-tests";
  resetMemoryTickets();
  resetDemoRoles();
  ip += 1;
  // L'API de l'assistante n'est pas joignable dans les tests : la fiche doit rester utilisable.
  vi.stubGlobal("fetch", vi.fn(async () => {
    throw new TypeError("fetch failed");
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function cookiesOf(user: { id: string }) {
  return `${sessionCookie.name}=${await createSessionToken(user.id)}`;
}

async function call(
  handler: (request: NextRequest, context: { params: Promise<{ reference: string }> }) => Promise<Response>,
  url: string,
  options: { user?: { id: string }; method?: string; body?: unknown; reference?: string; headers?: Record<string, string> } = {},
) {
  const headers: Record<string, string> = { "x-forwarded-for": `10.2.0.${ip}`, ...(options.headers ?? {}) };
  if (options.user) headers.cookie = await cookiesOf(options.user);
  if (options.body !== undefined) headers["content-type"] = "application/json";
  const request = new NextRequest(`http://localhost${url}`, {
    method: options.method ?? (options.body !== undefined ? "POST" : "GET"),
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  return handler(request, { params: Promise.resolve({ reference: options.reference ?? "" }) });
}

describe("espace conseiller sans base de données", () => {
  it("liste la file par priorité puis ancienneté, avec un nom sans numéro", async () => {
    const res = await call(agentQueue, "/api/agent/queue", { user: AGENT });
    expect(res.status).toBe(200);
    const { items } = await res.json();
    expect(items.map((item: { reference: string }) => item.reference)).toEqual(["MV-2026-10482", "MV-2026-10517"]);
    expect(items[0]).toMatchObject({ priority: "HIGH", customer: "Jean Direl", assignedTo: null });
    expect(JSON.stringify(items)).not.toContain(CUSTOMER.phone);
  });

  it("prend en charge, répond, note en interne et montre au client seulement la réponse publique", async () => {
    const claimed = await call(claim, `/api/agent/tickets/${SEEDED}/claim`, { user: AGENT, body: {}, reference: SEEDED });
    expect(claimed.status).toBe(200);
    expect((await claimed.json()).assignedTo).toMatchObject({ id: AGENT.id });

    // Un autre conseiller (ici l'administrateur sans forcer) ne peut pas reprendre le dossier.
    expect((await call(claim, `/api/agent/tickets/${SEEDED}/claim`, { user: ADMIN, body: {}, reference: SEEDED })).status).toBe(409);

    expect((await call(agentMessage, "/", { user: AGENT, reference: SEEDED, body: { body: "Bonjour, le transfert est en cours de vérification.", visibility: "PUBLIC" } })).status).toBe(201);
    expect((await call(agentMessage, "/", { user: AGENT, reference: SEEDED, body: { body: "Relancer la plateforme demain matin.", visibility: "INTERNAL" } })).status).toBe(201);

    const seenByCustomer = await (await call(customerTicket, "/", { user: CUSTOMER, reference: SEEDED })).json();
    expect(seenByCustomer.messages).toHaveLength(1);
    expect(seenByCustomer.messages[0]).toMatchObject({ body: "Bonjour, le transfert est en cours de vérification.", authorName: "Service client Moov Money" });
    expect(seenByCustomer.assignedTo).toBeNull();
    expect(JSON.stringify(seenByCustomer)).not.toContain("Relancer la plateforme");
    expect(JSON.stringify(seenByCustomer)).not.toContain("Conseillère");

    const detail = await (await call(agentTicket, "/", { user: AGENT, reference: SEEDED })).json();
    expect(detail.ticket.messages).toHaveLength(2);
    expect(detail.customer).toMatchObject({ displayName: "Jean Direl", phoneMasked: "06 •• •• 56", kycStatus: "APPROVED", ticketCount: 1 });
    expect(JSON.stringify(detail.customer)).not.toMatch(/pin|balance|solde/i);
    expect(detail.conversation.available).toBe(false);
  });

  it("laisse le client répondre sur son dossier, jamais sur celui d'un autre", async () => {
    const reply = await call(customerMessage, "/", { user: CUSTOMER, reference: SEEDED, body: { body: "Merci, j’attends votre retour." } });
    expect(reply.status).toBe(201);
    expect((await reply.json()).messages.at(-1)).toMatchObject({ authorRole: "CUSTOMER", body: "Merci, j’attends votre retour." });
    expect((await call(customerMessage, "/", { user: OTHER_CUSTOMER, reference: SEEDED, body: { body: "Intrusion" } })).status).toBe(404);
    expect((await call(customerTicket, "/", { user: OTHER_CUSTOMER, reference: SEEDED })).status).toBe(404);
  });

  it("refuse les actions conseiller à un client", async () => {
    expect((await call(claim, "/", { user: CUSTOMER, body: {}, reference: SEEDED })).status).toBe(403);
    expect((await call(agentMessage, "/", { user: CUSTOMER, reference: SEEDED, body: { body: "test", visibility: "PUBLIC" } })).status).toBe(403);
    expect((await call(patchAgentTicket, "/", { user: CUSTOMER, method: "PATCH", reference: SEEDED, body: { status: "RESOLVED", note: "fini" } })).status).toBe(403);
    expect((await call(agentTicket, "/", { user: CUSTOMER, reference: SEEDED })).status).toBe(403);
  });

  it("change le statut avec l'acteur au journal et le client voit le suivi", async () => {
    const res = await call(patchAgentTicket, "/", { user: AGENT, method: "PATCH", reference: SEEDED, body: { status: "WAITING_CUSTOMER", note: "Merci de confirmer le numéro du bénéficiaire." } });
    expect(res.status).toBe(200);
    const list = await (await call(customerTickets, "/api/tickets", { user: CUSTOMER })).json();
    const ticket = list.items.find((item: { reference: string }) => item.reference === SEEDED);
    expect(ticket.status).toBe("WAITING_CUSTOMER");
    // Le nom du conseiller n'apparaît pas dans le suivi client.
    expect(ticket.events.at(-1)).toMatchObject({ author: "Service client Moov Money" });

    const overview = await (await call(adminMetrics, "/api/admin/metrics", { user: ADMIN })).json();
    const entry = overview.audit.find((event: { action: string }) => event.action === "ticket.status");
    expect(entry.actor).toBe("Conseillère Moov Money (démo) (conseiller)");
  });

  it("met dans la file un dossier ouvert par un client, sans session pour l'identifier côté navigateur", async () => {
    const created = await call(createCustomerTicket, "/api/tickets?customerId=06123458", {
      user: CUSTOMER,
      body: { category: "pin", description: "Mon code PIN est bloqué depuis ce matin.", customerId: OTHER_CUSTOMER.phone },
    });
    expect(created.status).toBe(201);
    const reference = (await created.json()).reference;
    const { items } = await (await call(agentQueue, "/api/agent/queue?scope=unassigned", { user: AGENT })).json();
    const queued = items.find((item: { reference: string }) => item.reference === reference);
    // Le dossier est rattaché au client de la session, jamais au customerId fourni par le navigateur.
    expect(queued).toMatchObject({ customer: "Jean Direl", priority: "HIGH" });
  });
});

describe("cloisonnement des dossiers entre conseillers", () => {
  // Un second conseiller : le client Xavier Ondo promu pour le test.
  const AGENT_B = OTHER_CUSTOMER;

  it("conseiller B sur le dossier de A : ni lecture, ni réponse, ni statut ; l'administrateur garde la main", async () => {
    setDemoRole(AGENT_B.id, "AGENT");
    expect((await call(claim, "/", { user: AGENT, body: {}, reference: SEEDED })).status).toBe(200);

    expect((await call(agentTicket, "/", { user: AGENT_B, reference: SEEDED })).status).toBe(403);
    expect((await call(agentMessage, "/", { user: AGENT_B, reference: SEEDED, body: { body: "Réponse non autorisée.", visibility: "PUBLIC" } })).status).toBe(403);
    expect((await call(agentMessage, "/", { user: AGENT_B, reference: SEEDED, body: { body: "Note non autorisée.", visibility: "INTERNAL" } })).status).toBe(403);
    expect((await call(patchAgentTicket, "/", { user: AGENT_B, method: "PATCH", reference: SEEDED, body: { status: "RESOLVED", note: "Clôture non autorisée." } })).status).toBe(403);

    const seenByA = await (await call(agentTicket, "/", { user: AGENT, reference: SEEDED })).json();
    expect(seenByA.ticket.messages).toHaveLength(0);
    expect(seenByA.ticket.status).toBe("IN_PROGRESS");

    // L'administrateur lit et agit sans réattribuer le dossier.
    expect((await call(agentTicket, "/", { user: ADMIN, reference: SEEDED })).status).toBe(200);
    expect((await call(agentMessage, "/", { user: ADMIN, reference: SEEDED, body: { body: "Note de supervision.", visibility: "INTERNAL" } })).status).toBe(201);
    const patched = await call(patchAgentTicket, "/", { user: ADMIN, method: "PATCH", reference: SEEDED, body: { status: "WAITING_CUSTOMER", note: "Merci de nous confirmer le montant." } });
    expect(patched.status).toBe(200);
    expect((await patched.json()).assignedTo).toMatchObject({ id: AGENT.id });
  });

  it("attribue un dossier non attribué au conseiller dès sa première réponse", async () => {
    setDemoRole(AGENT_B.id, "AGENT");
    const first = await call(agentMessage, "/", { user: AGENT_B, reference: SEEDED, body: { body: "Bonjour, nous examinons votre transfert.", visibility: "PUBLIC" } });
    expect(first.status).toBe(201);
    expect((await first.json()).assignedTo).toMatchObject({ id: AGENT_B.id });
    // Le dossier est désormais celui de B : A ne peut plus y écrire.
    expect((await call(agentMessage, "/", { user: AGENT, reference: SEEDED, body: { body: "Tentative de A.", visibility: "PUBLIC" } })).status).toBe(403);
    const { items } = await (await call(agentQueue, "/api/agent/queue", { user: AGENT })).json();
    expect(items.map((item: { reference: string }) => item.reference)).not.toContain(SEEDED);
  });
});

describe("escalade vers un conseiller", () => {
  it("garde un titre court et place la transcription dans la description", async () => {
    const transcript = `Client: mon transfert de 25 000 FCFA n’est pas arrivé ${"et je voudrais comprendre pourquoi ".repeat(12)}`.trim();
    const res = await call(escalate, "/api/escalate", { user: CUSTOMER, body: { reason: "Transfert non reçu", summary: transcript } });
    expect(res.status).toBe(201);
    const ticket = await res.json();
    expect(ticket.summary.length).toBeLessThanOrEqual(160);
    expect(ticket.summary.endsWith("…")).toBe(true);
    expect(ticket.description).toContain("Transfert non reçu");
    expect(ticket.description).toContain(transcript);
  });

  it("garde un résumé court tel quel", async () => {
    const res = await call(escalate, "/api/escalate", { user: CUSTOMER, body: { reason: "Code PIN bloqué", summary: "PIN bloqué après trois essais" } });
    const ticket = await res.json();
    expect(ticket).toMatchObject({ summary: "PIN bloqué après trois essais", description: "Code PIN bloqué" });
  });

  it("refuse l'escalade depuis un compte conseiller ou administrateur", async () => {
    for (const user of [AGENT, ADMIN]) {
      const res = await call(escalate, "/api/escalate", { user, body: { reason: "Demande conseiller" } });
      expect(res.status).toBe(403);
      expect((await res.json()).error).toMatch(/réservée aux clients/);
    }
  });
});

describe("lecture de service des dossiers (contrat C5)", () => {
  it("exige la clé de service", async () => {
    expect((await call(serviceTickets, `/api/service/tickets?customerId=${CUSTOMER.id}`)).status).toBe(401);
    expect((await call(serviceTickets, `/api/service/tickets?customerId=${CUSTOMER.id}`, { headers: { "x-service-key": "mauvaise-cle" } })).status).toBe(401);
  });

  it("rend statut, libellé et dernière réponse publique, jamais une note interne", async () => {
    await call(agentMessage, "/", { user: AGENT, reference: SEEDED, body: { body: "Votre transfert a été confirmé.", visibility: "PUBLIC" } });
    await call(agentMessage, "/", { user: AGENT, reference: SEEDED, body: { body: "Note interne confidentielle.", visibility: "INTERNAL" } });
    const res = await call(serviceTickets, `/api/service/tickets?customerId=${CUSTOMER.id}`, { headers: { "x-service-key": "service-key-for-tests" } });
    expect(res.status).toBe(200);
    const { tickets } = await res.json();
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toMatchObject({ reference: SEEDED, status: "IN_PROGRESS", statusLabel: "En cours de traitement", category: "transfert" });
    expect(tickets[0].lastAgentReply.text).toBe("Votre transfert a été confirmé.");
    expect(JSON.stringify(tickets)).not.toContain("confidentielle");
  });

  it("accepte aussi le numéro et ne rend rien pour un client inconnu", async () => {
    const byPhone = await (await call(serviceTickets, `/api/service/tickets?customerId=${CUSTOMER.phone}`, { headers: { "x-service-key": "service-key-for-tests" } })).json();
    expect(byPhone.tickets[0].lastAgentReply.text).toBe("Vérification du statut auprès de la plateforme de paiement en cours.");
    const unknown = await (await call(serviceTickets, "/api/service/tickets?customerId=inconnu", { headers: { "x-service-key": "service-key-for-tests" } })).json();
    expect(unknown.tickets).toEqual([]);
  });

  it("crée la réclamation d'une escalade de service même avec une catégorie inconnue", async () => {
    const res = await call(escalate, "/api/escalate", {
      headers: { "x-service-key": "service-key-for-tests" },
      body: { reason: "Demande conseiller au téléphone", customerId: OTHER_CUSTOMER.phone, category: "telephony" },
    });
    expect(res.status).toBe(201);
    expect((await res.json()).category).toBe("autre");
  });
});
