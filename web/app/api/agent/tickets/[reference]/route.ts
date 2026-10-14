import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { agentTicket, customerTicketCounts, updateTicketStatus } from "../../../../../lib/server/ticketing";
import { kycStatusFor } from "../../../../../lib/server/kyc";
import { audit } from "../../../../../lib/server/audit";
import { ConversationAccessError, moovApiConversation } from "../../../../../lib/server/moov-api";
import { maskPhone, requireRole } from "../../../../../lib/server/rbac";
import { errorResponse, parseBody } from "../../../../../lib/server/route";
import { TICKET_STATUSES } from "../../../../../lib/schemas/support";
import { sandboxAccountSeed } from "../../../../../lib/sandbox-dataset";

type Params = { params: Promise<{ reference: string }> };

const CONVERSATION_LIMIT = 40;

/**
 * Conversation liée relue via FastAPI avec le jeton d'acteur du conseiller
 * (contrat C7 : l'API la rend aux rôles AGENT et ADMIN et journalise la
 * lecture). Un échec n'empêche pas de traiter le dossier.
 */
async function linkedConversation(conversationId: string | null, actor: { id: string; role: "CUSTOMER" | "AGENT" | "ADMIN"; phone: string }) {
  if (!conversationId) return { available: false, reason: "Aucune conversation n’est liée à ce dossier." };
  try {
    const data = await moovApiConversation(conversationId, actor, 4000);
    const messages = (data.messages || []).slice(-CONVERSATION_LIMIT).map((message) => ({
      role: message.role === "user" ? "client" : "assistante",
      text: String(message.text || "").slice(0, 1200),
      at: message.ts ? new Date(message.ts * (message.ts < 1e12 ? 1000 : 1)).toISOString() : null,
    }));
    return { available: true, messages };
  } catch (error) {
    const reason =
      error instanceof ConversationAccessError && (error.status === 403 || error.status === 404)
        ? "La conversation n’est plus disponible ou son accès est refusé."
        : "Le service de l’assistante ne répond pas : réessayez dans un instant.";
    return { available: false, reason };
  }
}

/**
 * Fiche du dossier pour un conseiller : dossier complet, fiche client
 * minimisée (nom, numéro masqué, statut d'identité, nombre de dossiers ;
 * jamais de PIN ni de solde) et conversation liée. Chaque consultation est
 * journalisée avec l'acteur.
 */
export async function GET(request: NextRequest, { params }: Params) {
  try {
    const actor = await requireRole(request, ["AGENT", "ADMIN"]);
    const { reference } = await params;
    const { ticket, state } = await agentTicket(reference, { id: actor.id, role: actor.role, displayName: actor.displayName });
    const [counts, kycStatus, conversation] = await Promise.all([
      customerTicketCounts(state.customerPhone),
      kycStatusFor(state.customerPhone),
      linkedConversation(ticket.conversationId, { id: actor.id, role: actor.role, phone: actor.phone }),
    ]);
    await audit("customer.view", "user", "success", {
      actor: { id: actor.id, role: actor.role },
      resourceId: state.customerId,
      metadata: { reference: ticket.reference, conversationRead: conversation.available },
    });
    const seed = sandboxAccountSeed(state.customerPhone);
    return NextResponse.json(
      {
        ticket,
        customer: {
          displayName: seed?.displayName ?? "Client Moov Money",
          phoneMasked: maskPhone(state.customerPhone),
          kycStatus,
          ticketCount: counts.total,
          openTicketCount: counts.open,
        },
        conversation,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

const statusSchema = z.object({
  status: z.enum(TICKET_STATUSES),
  note: z.string().trim().min(3, "Ajoutez une note expliquant la mise à jour.").max(1000),
});

/** Changement de statut par un conseiller ou un administrateur, journalisé avec l'acteur. */
export async function PATCH(request: NextRequest, { params }: Params) {
  try {
    const actor = await requireRole(request, ["AGENT", "ADMIN"]);
    const { reference } = await params;
    const input = await parseBody(request, statusSchema);
    return NextResponse.json(await updateTicketStatus(reference, input.status, input.note, { id: actor.id, role: actor.role, displayName: actor.displayName }));
  } catch (error) {
    return errorResponse(error);
  }
}
