import { NextRequest, NextResponse } from "next/server";
import { agentQueue, type AgentQueueScope } from "../../../../lib/server/ticketing";
import { requireRole } from "../../../../lib/server/rbac";
import { errorResponse } from "../../../../lib/server/route";

const SCOPES: readonly AgentQueueScope[] = ["default", "mine", "unassigned", "all"];

/** File des dossiers escaladés : non attribués et attribués à l'acteur, par priorité puis ancienneté. */
export async function GET(request: NextRequest) {
  try {
    const actor = await requireRole(request, ["AGENT", "ADMIN"]);
    const requested = request.nextUrl.searchParams.get("scope") as AgentQueueScope | null;
    const scope = requested && SCOPES.includes(requested) ? requested : "default";
    return NextResponse.json(
      { items: await agentQueue({ id: actor.id, role: actor.role, displayName: actor.displayName }, scope), scope },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
