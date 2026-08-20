import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticatedUser, serviceUser } from "../../../lib/server/auth";
import { createTicket } from "../../../lib/server/ticketing";
import { errorResponse, parseBody } from "../../../lib/server/route";
import { TICKET_CATEGORIES } from "../../../lib/schemas/support";
import { customerId } from "../../../lib/schemas/common";
import { FACILITATOR_NEXT_STEP } from "../../../lib/escalate-copy";

const escalateSchema = z.object({
  conversationId: z.string().trim().max(120).optional(),
  reason: z.string().trim().min(3, "Motif d’escalade manquant.").max(2000),
  summary: z.string().trim().max(1200).optional(),
  category: z.enum(TICKET_CATEGORIES).optional(),
  customerId,
});

/**
 * L'escalade depuis l'assistant crée une réclamation dans le même référentiel
 * que l'écran Assistance : le client doit retrouver son ticket quel que soit
 * le canal par lequel il l'a ouvert. L'appel vient soit du navigateur, soit du
 * service assistant FastAPI porteur de la clé de service.
 */
export async function POST(request: NextRequest) {
  try {
    const input = await parseBody(request, escalateSchema);
    const user = request.headers.get("x-service-key") && input.customerId
      ? await serviceUser(request, input.customerId)
      : await authenticatedUser(request, input.customerId);
    const ticket = await createTicket({
      customerId: user.phone,
      category: input.category ?? "autre",
      description: input.reason,
      summary: input.summary,
      conversationId: input.conversationId,
      channel: "assistant",
    });
    return NextResponse.json(
      { ...ticket, nextStep: FACILITATOR_NEXT_STEP },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
