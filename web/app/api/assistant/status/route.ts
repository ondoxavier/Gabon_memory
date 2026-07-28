import { NextRequest, NextResponse } from "next/server";
import { moovApiBase } from "../../../../lib/server/moov-api";
import { authenticatedUser, authenticationStatus } from "../../../../lib/server/auth";
import { createLiveToken } from "../../../../lib/server/session";

/** Santé FastAPI + URL WebSocket Live pour le client navigateur. */
export async function GET(request: NextRequest) {
  let liveToken = "";
  try {
    const user = await authenticatedUser(request);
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
    const res = await fetch(`${base}/api/health`, {
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      return NextResponse.json(
        {
          online: false,
          voice_mode: "turn",
          ws_url: `${wsOrigin}/ws/live`,
          error: data.detail || data.error || `HTTP ${res.status}`,
        },
        { status: 502 },
      );
    }
    const liveReady =
      data.voice_mode === "live" &&
      data.live_provider_ready !== false &&
      data.live_session_secret_ready !== false;
    return NextResponse.json({
      online: true,
      voice_mode: liveReady ? "live" : "turn",
      live_ws: data.live_ws || "/ws/live",
      api_url: base,
      ws_url: `${wsOrigin}/ws/live`,
      live_model: data.live_model,
      live_ready: liveReady,
      llm_providers: data.llm_providers,
      service: data.service,
      live_token: liveToken,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "API indisponible";
    return NextResponse.json(
      {
        online: false,
        voice_mode: "turn",
        ws_url: `${wsOrigin}/ws/live`,
        error: message,
      },
      { status: 502 },
    );
  }
}
