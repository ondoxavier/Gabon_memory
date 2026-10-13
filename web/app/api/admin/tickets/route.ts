import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "../../../../lib/server/admin";
import { updateTicketStatus } from "../../../../lib/server/ticketing";
import { errorResponse, parseBody } from "../../../../lib/server/route";
import { updateTicketSchema } from "../../../../lib/schemas/support";

export async function PATCH(request: NextRequest) {
  try {
    const actor = await requireAdmin(request);
    const input = await parseBody(request, updateTicketSchema);
    return NextResponse.json(
      await updateTicketStatus(input.ticketId, input.status, input.note, { id: actor.id, role: actor.role, displayName: actor.displayName }),
    );
  } catch (error) {
    return errorResponse(error);
  }
}
