import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "../../../../lib/server/admin";
import { audit } from "../../../../lib/server/audit";
import { moovApiBase, serviceHeaders } from "../../../../lib/server/moov-api";
import { errorResponse } from "../../../../lib/server/route";

/**
 * Déclenche l'indexation du corpus de connaissances via FastAPI. Réservé aux
 * administrateurs : une synchronisation coûte des appels sortants et modifie
 * ce que l'assistante répond à tous les clients.
 */
export async function POST(request: NextRequest) {
  let actor;
  try {
    actor = await requireAdmin(request);
  } catch (error) {
    return errorResponse(error);
  }
  try {
    const res = await fetch(`${moovApiBase()}/api/knowledge/sync`, {
      method: "POST",
      headers: serviceHeaders({ "Content-Type": "application/json" }),
      cache: "no-store",
    });
    const data = await res.json().catch(() => ({}));
    await audit("knowledge.sync", "knowledge", res.ok ? "success" : "failure", { actor: { id: actor.id, role: actor.role } });
    if (!res.ok) {
      return NextResponse.json(
        { error: data.detail || data.error || "La synchronisation du corpus a échoué." },
        { status: res.status },
      );
    }
    return NextResponse.json(data);
  } catch {
    await audit("knowledge.sync", "knowledge", "failure", { actor: { id: actor.id, role: actor.role } }).catch(() => undefined);
    return NextResponse.json({ error: "Le service de l’assistante est momentanément injoignable." }, { status: 502 });
  }
}
