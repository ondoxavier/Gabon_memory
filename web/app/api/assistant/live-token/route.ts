import { NextRequest, NextResponse } from "next/server";
import { getBalance } from "../../../../lib/server/moov-money";
import { requireSession } from "../../../../lib/server/rbac";
import { DomainError } from "../../../../lib/server/route";
import { createLiveToken } from "../../../../lib/server/session";

/**
 * Jeton Live neuf (5 min), demandé juste avant chaque démarrage du Live.
 * Il porte l'acteur (identifiant, rôle, numéro) et, pour un portefeuille client,
 * le solde du socle : FastAPI les lit dans le jeton signé et ignore ce que le
 * navigateur annonce dans le message `start` (contrat C3).
 */
export async function GET(request: NextRequest) {
  try {
    const user = await requireSession(request);
    const balance = user.role === "AGENT" ? undefined : await knownBalance(user.id);
    return NextResponse.json(
      { live_token: await createLiveToken(user.id, { role: user.role, phone: user.phone, balance }), userId: user.id },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const status = error instanceof DomainError ? error.status : 500;
    return NextResponse.json({ error: status === 401 ? "Authentification requise" : "Jeton Live indisponible" }, { status });
  }
}

async function knownBalance(userId: string): Promise<number | undefined> {
  try {
    const bal = await getBalance(userId);
    return typeof bal.available === "number" ? bal.available : undefined;
  } catch {
    return undefined;
  }
}
