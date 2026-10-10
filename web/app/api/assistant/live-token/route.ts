import { NextRequest, NextResponse } from "next/server";
import { authenticatedUser, authenticationStatus } from "../../../../lib/server/auth";
import { createLiveToken } from "../../../../lib/server/session";

/**
 * Jeton Live neuf (5 min), demandé juste avant chaque démarrage du Live.
 * Avant : un seul jeton, pris à l'ouverture de la page, refusé au-delà de 5 min
 * (« Jeton Live invalide ou expiré »), ou absent si la session avait expiré
 * (« Authentification requise pour /ws/live »).
 */
export async function GET(request: NextRequest) {
  try {
    const user = await authenticatedUser(request);
    return NextResponse.json(
      { live_token: await createLiveToken(user.id), userId: user.id },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return NextResponse.json({ error: "Authentification requise" }, { status: authenticationStatus(error) });
  }
}
