import { NextRequest, NextResponse } from "next/server";
import { createTicket, listTickets } from "../../../lib/server/ticketing";
import { authenticatedUser } from "../../../lib/server/auth";
import { errorResponse, parseBody, requestedCustomerId } from "../../../lib/server/route";
import { createTicketSchema } from "../../../lib/schemas/support";

export async function GET(request: NextRequest) {
  try {
    const user = await authenticatedUser(request, requestedCustomerId(request));
    return NextResponse.json({ items: await listTickets(user.phone) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const input = await parseBody(request, createTicketSchema);
    const user = await authenticatedUser(request, input.customerId);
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
