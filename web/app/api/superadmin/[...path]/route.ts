import { NextRequest, NextResponse } from "next/server";
import { moovApiBase, serviceHeaders } from "../../../../lib/server/moov-api";
import { errorResponse } from "../../../../lib/server/route";
import { createSuperAdminToken } from "../../../../lib/server/session";
import { requireSuperAdmin } from "../../../../lib/server/super-admin";

/**
 * Relais vers l'API d'administration FastAPI (`/api/admin/*`). Seuls les chemins
 * et méthodes listés passent ; le jeton transmis à l'API ne vit que 5 minutes.
 */
const ALLOWED: Record<string, string[]> = {
  overview: ["GET"],
  providers: ["GET"],
  "providers/probe": ["POST"],
  settings: ["PUT"],
  "cooldowns/clear": ["POST"],
};

async function relay(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  try {
    const user = await requireSuperAdmin(request);
    const path = (await context.params).path.join("/");
    if (!ALLOWED[path]?.includes(request.method)) {
      return NextResponse.json({ error: "Opération inconnue." }, { status: 404 });
    }
    const token = await createSuperAdminToken(user.id, "5m");
    const query = request.nextUrl.searchParams.toString();
    const body = request.method === "GET" ? undefined : await request.text();
    const res = await fetch(`${moovApiBase()}/api/admin/${path}${query ? `?${query}` : ""}`, {
      method: request.method,
      headers: serviceHeaders({ Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) }),
      body,
      cache: "no-store",
      // L'inventaire interroge neuf fournisseurs ; une sonde peut attendre 15 s.
      signal: AbortSignal.timeout(45_000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return NextResponse.json({ error: data.detail || data.error || `API ${res.status}` }, { status: res.status });
    }
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      return NextResponse.json({ error: "L’API n’a pas répondu à temps." }, { status: 504 });
    }
    if (error instanceof TypeError) {
      return NextResponse.json({ error: "API Moov Assist injoignable." }, { status: 502 });
    }
    return errorResponse(error);
  }
}

export const GET = relay;
export const POST = relay;
export const PUT = relay;
