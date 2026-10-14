import { NextRequest, NextResponse } from "next/server";
import { claimTicket } from "../../../../../../lib/server/ticketing";
import { requireRole } from "../../../../../../lib/server/rbac";
import { errorResponse } from "../../../../../../lib/server/route";

/**
 * Prise en charge d'un dossier. Un administrateur peut réattribuer un dossier
 * déjà pris (`force: true`) ; un conseiller ne peut pas prendre celui d'un autre.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ reference: string }> }) {
  try {
    const actor = await requireRole(request, ["AGENT", "ADMIN"]);
    const { reference } = await params;
    const body = await request.json().catch(() => ({}));
    return NextResponse.json(await claimTicket(reference, { id: actor.id, role: actor.role, displayName: actor.displayName }, body?.force === true));
  } catch (error) {
    return errorResponse(error);
  }
}
