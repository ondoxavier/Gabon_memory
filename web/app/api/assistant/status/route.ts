import { NextRequest, NextResponse } from "next/server";
import { getBalance } from "../../../../lib/server/moov-money";
import { moovApiBase } from "../../../../lib/server/moov-api";
import { authenticatedUser, authenticationStatus } from "../../../../lib/server/auth";
import { createLiveToken } from "../../../../lib/server/session";

/** Santé FastAPI + URL WebSocket Live pour le client navigateur. */
export async function GET(request: NextRequest) {
  let liveToken = "";
  let userId = "";
  try {
    const user = await authenticatedUser(request);
    userId = user.id;
    liveToken = await createLiveToken(user.id);
  } catch (error) {
    return NextResponse.json(
      { online: false, error: "Authentification requise" },
      { status: authenticationStatus(error) },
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
      live_model: data.live_model,
      llm_providers: data.llm_providers,
      service: data.service,
      live_token: liveToken,
      userId,
      // Solde du socle : transmis au Live pour les réponses enregistrées à variable.
      balance: await knownBalance(userId),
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
