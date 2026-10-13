import { NextRequest, NextResponse } from "next/server";
import { getBalance } from "../../../../lib/server/moov-money";
import { moovApiBase } from "../../../../lib/server/moov-api";
import { requireSession } from "../../../../lib/server/rbac";
import { DomainError } from "../../../../lib/server/route";
import { createLiveToken } from "../../../../lib/server/session";

/** Santé FastAPI + URL WebSocket Live pour le client navigateur. */
export async function GET(request: NextRequest) {
  let liveToken = "";
  let userId = "";
  let balance: number | undefined;
  try {
    const user = await requireSession(request);
    userId = user.id;
    // Le solde voyage dans le jeton signé (contrat C3) ; l'API ignore celui du navigateur.
    balance = user.role === "AGENT" ? undefined : await knownBalance(user.id);
    liveToken = await createLiveToken(user.id, { role: user.role, phone: user.phone, balance });
  } catch (error) {
    return NextResponse.json(
      { online: false, error: "Authentification requise" },
      { status: error instanceof DomainError ? error.status : 500 },
    );
  }
  const base = moovApiBase();
  const wsOrigin = base.replace(/^http/, "ws");
  try {
    const res = await fetch(`${base}/api/health`, { cache: "no-store" });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      return NextResponse.json(
        {
          online: false,
          voice_mode: "live",
          ws_url: `${wsOrigin}/ws/live`,
          error: data.detail || data.error || `HTTP ${res.status}`,
        },
        { status: 502 },
      );
    }
    return NextResponse.json({
      online: true,
      // Live par défaut ; turn seulement si l’API l’impose explicitement.
      voice_mode: data.voice_mode === "turn" ? "turn" : "live",
      live_ws: data.live_ws || "/ws/live",
      api_url: base,
      ws_url: `${wsOrigin}/ws/live`,
      // Ni modèle ni fournisseurs : ces informations restent côté serveur (contrat C4).
      live_token: liveToken,
      userId,
      // Solde du socle, aussi présent dans le jeton Live signé qui fait foi côté API.
      balance,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "API indisponible";
    return NextResponse.json(
      {
        online: false,
        voice_mode: "live",
        ws_url: `${wsOrigin}/ws/live`,
        error: message,
      },
      { status: 502 },
    );
  }
}

async function knownBalance(userId?: string | null): Promise<number | undefined> {
  if (!userId) return undefined;
  try {
    const bal = await getBalance(userId);
    return typeof bal.available === "number" ? bal.available : undefined;
  } catch {
    return undefined;
  }
}
