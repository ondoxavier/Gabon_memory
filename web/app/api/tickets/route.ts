import { NextRequest, NextResponse } from "next/server";
import { createTicket, listTickets } from "../../../lib/server/ticketing";
import { requireSession } from "../../../lib/server/rbac";
import { errorResponse, parseBody } from "../../../lib/server/route";
import { createTicketSchema } from "../../../lib/schemas/support";

/**
 * Réclamations du client connecté. Le client visé est toujours celui de la
 * session : un `customerId` envoyé par le navigateur est ignoré, puisque ces
 * dossiers contiennent désormais les réponses des conseillers.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await requireSession(request);
    return NextResponse.json({ items: await listTickets(user.phone) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireSession(request);
    const input = await parseBody(request, createTicketSchema);
    const ticket = await createTicket({
      customerId: user.phone,
      category: input.category,
      description: input.description,
      summary: input.summary,
      conversationId: input.conversationId,
      channel: input.channel,
    });
    return NextResponse.json(ticket, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
