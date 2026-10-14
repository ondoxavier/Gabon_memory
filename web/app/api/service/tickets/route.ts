import { NextRequest, NextResponse } from "next/server";
import { db, hasDatabase } from "../../../../lib/server/db";
import { serviceKeyValid } from "../../../../lib/server/auth";
import { serviceTicketSummaries } from "../../../../lib/server/ticketing";
import { errorResponse } from "../../../../lib/server/route";
import { sandboxAccountSeed } from "../../../../lib/sandbox-dataset";
import { normalizeGabonPhone } from "../../../../lib/provisional-users";

/** Numéro du client désigné par son identifiant (ou directement par son numéro). */
async function customerPhone(customerId: string): Promise<string | undefined> {
  const seed = sandboxAccountSeed(customerId);
  if (seed) return seed.phone;
  if (hasDatabase()) {
    const user = await db().user.findUnique({ where: { id: customerId }, select: { phone: true } });
    if (user) return user.phone;
  }
  const phone = normalizeGabonPhone(customerId);
  return /^0[1-7]\d{6,7}$/.test(phone) ? phone : undefined;
}

/**
 * Lecture des dossiers d'un client par l'assistant FastAPI (contrat C5), avec
 * la même clé de service que `POST /api/escalate`. Aucune note interne n'en
 * sort : seulement le statut et la dernière réponse publique de l'équipe.
 */
export async function GET(request: NextRequest) {
  try {
    if (!serviceKeyValid(request)) return NextResponse.json({ error: "Clé de service invalide." }, { status: 401 });
    const customerId = (request.nextUrl.searchParams.get("customerId") || "").trim();
    if (!customerId || customerId.length > 120) return NextResponse.json({ error: "Client non désigné." }, { status: 400 });
    const phone = await customerPhone(customerId);
    if (!phone) return NextResponse.json({ tickets: [] }, { headers: { "Cache-Control": "no-store" } });
    return NextResponse.json({ tickets: await serviceTicketSummaries({ phone }) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
