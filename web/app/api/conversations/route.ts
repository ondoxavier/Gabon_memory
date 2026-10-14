import { NextRequest, NextResponse } from "next/server";
import { ConversationAccessError, moovApiConversation, moovApiConversations } from "../../../lib/server/moov-api";
import { requireSession } from "../../../lib/server/rbac";
import { DomainError } from "../../../lib/server/route";

/**
 * Historique des conversations de l'utilisateur connecté. La lecture d'une
 * conversation par identifiant passe par le jeton d'acteur : FastAPI ne la rend
 * qu'à son propriétaire, ou à un conseiller ou administrateur (contrat C7).
 */
export async function GET(request: NextRequest) {
  try {
    const actor = await requireSession(request);
    const identity = { id: actor.id, role: actor.role, phone: actor.phone };
    const id = request.nextUrl.searchParams.get("id");
    if (id) {
      if (id.length > 120) return NextResponse.json({ error: "Identifiant de conversation invalide." }, { status: 400 });
      const data = await moovApiConversation(id, identity);
      return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
    }
    const data = await moovApiConversations(identity);
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof DomainError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof ConversationAccessError && (error.status === 403 || error.status === 404)) {
      return NextResponse.json({ error: "Conversation introuvable pour ce compte." }, { status: 404 });
    }
    return NextResponse.json({ error: "Historique momentanément indisponible." }, { status: 502 });
  }
}
