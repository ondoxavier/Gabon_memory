import { NextRequest, NextResponse } from "next/server";
import { getTransactionStatus } from "../../../../../lib/server/moov-money";
import { authenticatedUser } from "../../../../../lib/server/auth";
import { errorResponse, requestedCustomerId } from "../../../../../lib/server/route";

/** Statut d'une opération par sa référence (opérateur en live, historique simulé sinon). */
export async function GET(request: NextRequest, context: { params: Promise<{ reference: string }> }) {
  try {
    const { reference } = await context.params;
    const trimmed = decodeURIComponent(reference || "").trim();
    if (!trimmed || trimmed.length > 128) return NextResponse.json({ error: "Référence de transaction invalide." }, { status: 400 });
    const user = await authenticatedUser(request, requestedCustomerId(request));
    return NextResponse.json(await getTransactionStatus(user.phone, trimmed));
  } catch (error) {
    return errorResponse(error);
  }
}
