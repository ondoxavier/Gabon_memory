import { NextRequest, NextResponse } from "next/server";
import { getBalance } from "../../../lib/server/moov-money";
import { IntegrationError } from "../../../lib/server/http";
import { clientKey, rateLimit } from "../../../lib/server/rate-limit";
import { browserReply, moovApiVoiceTurn } from "../../../lib/server/moov-api";
import { requireSession } from "../../../lib/server/rbac";
import { DomainError } from "../../../lib/server/route";

/**
 * Tour vocal (Whisper, ReAct, synthèse ou fichier enregistré). Même règle que
 * le tour texte : session obligatoire, acteur signé vers FastAPI, et réponse
 * filtrée avant de repartir vers le navigateur.
 */
export async function POST(request: NextRequest) {
  try {
    const limit = rateLimit(`voice:${clientKey(request)}`, 20, 60_000);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: "Trop de requêtes vocales. Réessayez dans un instant." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfter) } },
      );
    }

    const actor = await requireSession(request);
    const incoming = await request.formData();
    const file = incoming.get("file");
    if (!(file instanceof Blob) || file.size === 0) {
      return NextResponse.json({ error: "Audio manquant" }, { status: 400 });
    }
    if (file.size > 12 * 1024 * 1024) {
      return NextResponse.json({ error: "L’audio dépasse 12 Mo" }, { status: 413 });
    }

    const form = new FormData();
    form.append("file", file, (file as File).name || "audio.webm");
    form.append("language", String(incoming.get("language") || "fr"));
    if (incoming.get("conversationId")) {
      form.append("conversationId", String(incoming.get("conversationId")));
    }
    form.append("includeAudio", String(incoming.get("includeAudio") ?? "true"));
    // Solde du socle : l'API ne connaît pas les comptes de production, et la réponse
    // enregistrée sur le solde a besoin du montant à prononcer.
    if (actor.role !== "AGENT") {
      try {
        const bal = await getBalance(actor.id);
        if (typeof bal.available === "number") form.append("balance", String(bal.available));
      } catch {
        /* sans solde, l'API répond en synthèse */
      }
    }

    const result = await moovApiVoiceTurn(form, { id: actor.id, role: actor.role, phone: actor.phone });
    return NextResponse.json(browserReply(result, { withTranscript: true }), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof DomainError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const status = error instanceof IntegrationError ? error.status : 502;
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Le service vocal est momentanément indisponible. Réessayez dans un instant.",
      },
      { status },
    );
  }
}
