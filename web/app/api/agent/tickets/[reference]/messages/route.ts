import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { addAgentMessage } from "../../../../../../lib/server/ticketing";
import { requireRole } from "../../../../../../lib/server/rbac";
import { errorResponse, parseBody } from "../../../../../../lib/server/route";

const messageSchema = z.object({
  body: z.string().trim().min(2, "Le message est vide.").max(2000, "Le message dépasse 2 000 caractères."),
  visibility: z.enum(["PUBLIC", "INTERNAL"], { message: "Choisissez une réponse au client ou une note interne." }),
});

/**
 * Réponse publique au client (notifié) ou note interne (réservée aux
 * conseillers et administrateurs). Rien n'est envoyé sans action explicite du
 * conseiller : un brouillon proposé par l'assistante transite par ce même
 * formulaire, après relecture.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ reference: string }> }) {
  try {
    const actor = await requireRole(request, ["AGENT", "ADMIN"]);
    const { reference } = await params;
    const input = await parseBody(request, messageSchema);
    return NextResponse.json(
      await addAgentMessage(reference, { id: actor.id, role: actor.role, displayName: actor.displayName }, input.body, input.visibility),
      { status: 201 },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
