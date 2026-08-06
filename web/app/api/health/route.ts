import { NextResponse } from "next/server";
import { providerSummary } from "../../../lib/server/providers";
import { hasDatabase } from "../../../lib/server/db";

/**
 * Décrit l'état réel du socle : quel domaine parle aux API Moov, lequel est en
 * démonstration, lequel est fermé — c'est ce qui permet de vérifier une
 * bascule après déploiement sans ouvrir l'application.
 */
export function GET() {
  const providers = providerSummary();
  return NextResponse.json(
    {
      status: "ok",
      timestamp: new Date().toISOString(),
      database: hasDatabase(),
      providers,
      live: Object.entries(providers)
        .filter(([, mode]) => mode === "live")
        .map(([domain]) => domain),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
