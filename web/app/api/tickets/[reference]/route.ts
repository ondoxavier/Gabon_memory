import { NextRequest, NextResponse } from "next/server";
import { getTicket } from "../../../../lib/server/ticketing";
import { requireSession } from "../../../../lib/server/rbac";
import { errorResponse } from "../../../../lib/server/route";

/** Détail d'une réclamation, limité aux dossiers du client connecté. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ reference: string }> }) {
  try {
    const { reference } = await params;
    const user = await requireSession(request);
    return NextResponse.json(await getTicket(reference, user.phone), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
