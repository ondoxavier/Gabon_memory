import { NextRequest, NextResponse } from "next/server";
import { getBalance } from "../../../lib/server/moov-money";
import { IntegrationError } from "../../../lib/server/http";
import { clientKey, rateLimit } from "../../../lib/server/rate-limit";
import { requireSession } from "../../../lib/server/rbac";
import { DomainError } from "../../../lib/server/route";
import { browserReply, moovApiChat } from "../../../lib/server/moov-api";

/**
 * Tour texte de l'assistant. La session est obligatoire : l'acteur (identifiant,
 * rôle, numéro) vient de la session et part vers FastAPI dans un jeton signé ;
 * aucun identifiant fourni par le navigateur n'est transmis.
 */
export async function POST(request: NextRequest) {
  try {
    const limit = rateLimit(`chat:${clientKey(request)}`, 30, 60_000);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: "Trop de messages. Réessayez dans un instant." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfter) } },
      );
    }
    const actor = await requireSession(request);
    const body = await request.json().catch(() => ({}));
    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (!message || message.length > 4000) {
      return NextResponse.json({ error: "Message invalide" }, { status: 400 });
    }

    const result = await moovApiChat(
      {
        message,
        conversationId: typeof body.conversationId === "string" ? body.conversationId : undefined,
        language: typeof body.language === "string" && body.language ? body.language : "auto",
        includeAudio: body.includeAudio !== false,
        // Solde du propre portefeuille de l'acteur. Un conseiller qui demande un
        // brouillon de réponse n'a pas à exposer le sien au modèle ; le compte
        // administrateur de démonstration reste aussi un portefeuille client.
        balance: actor.role === "AGENT" ? undefined : await knownBalance(actor.id),
      },
      { id: actor.id, role: actor.role, phone: actor.phone },
    );

    return NextResponse.json(browserReply(result), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof DomainError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const status = error instanceof IntegrationError ? error.status : 502;
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "L’assistant est momentanément indisponible. Réessayez dans un instant.",
        requestId: error instanceof IntegrationError ? error.requestId : undefined,
      },
      { status },
    );
  }
}

/** Solde du socle, transmis à l'API pour les réponses enregistrées à variable ; absent = pas de montant prononcé. */
async function knownBalance(userId?: string): Promise<number | undefined> {
  if (!userId) return undefined;
  try {
    const bal = await getBalance(userId);
    return typeof bal.available === "number" ? bal.available : undefined;
  } catch {
    return undefined;
  }
}
