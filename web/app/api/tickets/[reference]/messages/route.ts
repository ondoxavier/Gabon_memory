import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { addCustomerMessage } from "../../../../../lib/server/ticketing";
import { requireSession } from "../../../../../lib/server/rbac";
import { errorResponse, parseBody } from "../../../../../lib/server/route";
import { clientKey, rateLimit } from "../../../../../lib/server/rate-limit";

const messageSchema = z.object({
  body: z.string().trim().min(2, "Écrivez votre réponse.").max(2000, "Votre réponse dépasse 2 000 caractères."),
});

/**
 * Réponse du client sur sa propre réclamation : la propriété est vérifiée par
 * le numéro de la session, jamais par un identifiant envoyé par le navigateur.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ reference: string }> }) {
  try {
    const limit = rateLimit(`ticket-message:${clientKey(request)}`, 20, 60_000);
    if (!limit.allowed) {
      return NextResponse.json({ error: "Trop de messages. Réessayez dans un instant." }, { status: 429, headers: { "Retry-After": String(limit.retryAfter) } });
    }
    const { reference } = await params;
    const user = await requireSession(request);
    const input = await parseBody(request, messageSchema);
    return NextResponse.json(await addCustomerMessage(reference, user, input.body), { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
