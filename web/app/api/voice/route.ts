import { NextRequest, NextResponse } from "next/server";
import { getBalance } from "../../../lib/server/moov-money";
import { IntegrationError } from "../../../lib/server/http";
import { clientKey, rateLimit } from "../../../lib/server/rate-limit";
import { moovApiVoiceTurn } from "../../../lib/server/moov-api";
import { authenticatedUser, authenticationStatus } from "../../../lib/server/auth";

export async function POST(request: NextRequest) {
  try {
    const limit = rateLimit(`voice:${clientKey(request)}`, 20, 60_000);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: "Trop de requêtes vocales. Réessayez dans un instant." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfter) } },
      );
    }

    const incoming = await request.formData();
    const user = await authenticatedUser(request);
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
    form.append("userId", user.id);
    form.append("includeAudio", String(incoming.get("includeAudio") ?? "true"));
    // Solde du socle : l'API ne connaît pas les comptes de production, et la réponse
    // enregistrée sur le solde a besoin du montant à prononcer.
    try {
      const bal = await getBalance(user.id);
      if (typeof bal.available === "number") form.append("balance", String(bal.available));
    } catch {
      /* sans solde, l'API répond en synthèse */
    }

    const result = await moovApiVoiceTurn(form);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const status =
      error instanceof IntegrationError
        ? error.status
        : authenticationStatus(error) === 401
          ? 401
          : 502;
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "API voice Moov Assist indisponible. Lancez ./scripts/run_api.sh",
      },
      { status },
    );
  }
}
