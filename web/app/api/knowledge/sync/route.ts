import { NextRequest, NextResponse } from "next/server";
import { moovApiBase } from "../../../../lib/server/moov-api";

/** Déclenche l’indexation site Moov + réseaux via FastAPI. */
export async function POST(request: NextRequest) {
  const expected = process.env.ADMIN_API_KEY;
  const supplied = request.headers.get("x-admin-api-key");
  if (!expected || supplied !== expected) {
    return NextResponse.json({ error: "Accès administrateur refusé" }, { status: 401 });
  }
  try {
    const res = await fetch(`${moovApiBase()}/api/knowledge/sync`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(process.env.KNOWLEDGE_ADMIN_KEY
          ? { "X-Admin-Api-Key": process.env.KNOWLEDGE_ADMIN_KEY }
          : {}),
      },
      cache: "no-store",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return NextResponse.json(
        { error: data.detail || data.error || "Sync knowledge échouée" },
        { status: res.status },
      );
    }
    return NextResponse.json(data);
  } catch {
    return NextResponse.json(
      { error: "API Moov indisponible (MOOV_API_URL)." },
      { status: 502 },
    );
  }
}
