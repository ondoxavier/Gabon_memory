import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { serviceKeyValid, serviceUser } from "../../../lib/server/auth";
import { createTicket } from "../../../lib/server/ticketing";
import { requireSession } from "../../../lib/server/rbac";
import { errorResponse, parseBody } from "../../../lib/server/route";
import { TICKET_CATEGORIES } from "../../../lib/schemas/support";
import { customerId } from "../../../lib/schemas/common";
import { FACILITATOR_NEXT_STEP } from "../../../lib/escalate-copy";
import { sandboxAccountSeed } from "../../../lib/sandbox-dataset";

/** Même borne que le formulaire Assistance (`createTicketSchema.summary`). */
const SUMMARY_MAX = 160;
const DESCRIPTION_MAX = 4000;

/**
 * Titre court du dossier et contexte complet : le résumé reçu (souvent la
 * transcription récente) ne sert de titre que s'il tient en 160 caractères ;
 * sinon il est coupé au dernier mot entier et son texte complet rejoint la
 * description, sous le motif.
 */
function splitEscalation(reason: string, summary?: string): { summary?: string; description: string } {
  const text = (summary ?? "").trim();
  if (!text) return { description: reason };
  if (text.length <= SUMMARY_MAX) return { summary: text, description: reason };
  const cut = text.slice(0, SUMMARY_MAX - 1);
  const space = cut.lastIndexOf(" ");
  const title = `${(space > 80 ? cut.slice(0, space) : cut).trimEnd()}…`;
  return { summary: title, description: `${reason}\n\nContexte : ${text}`.slice(0, DESCRIPTION_MAX) };
}

const escalateSchema = z.object({
  conversationId: z.string().trim().max(120).optional(),
  reason: z.string().trim().min(3, "Motif d’escalade manquant.").max(2000),
  summary: z.string().trim().max(1200).optional(),
  // Une catégorie inconnue (par exemple « telephony » envoyée par l'agent vocal)
  // ne doit pas faire perdre la demande : elle est classée en « autre ».
  category: z
    .string()
    .trim()
    .optional()
    .transform((value) => ((TICKET_CATEGORIES as readonly string[]).includes(value ?? "") ? (value as (typeof TICKET_CATEGORIES)[number]) : undefined)),
  customerId,
});

/**
 * L'escalade depuis l'assistant crée une réclamation dans le même référentiel
 * que l'écran Assistance : le client doit retrouver son ticket quel que soit
 * le canal par lequel il l'a ouvert. L'appel vient soit du navigateur (session
 * obligatoire, le client désigné est toujours celui de la session), soit du
 * service assistant FastAPI porteur de la clé de service, qui désigne le
 * client explicitement.
 */
export async function POST(request: NextRequest) {
  try {
    const input = await parseBody(request, escalateSchema);
    let phone: string;
    if (request.headers.get("x-service-key")) {
      if (!serviceKeyValid(request) || !input.customerId) {
        return NextResponse.json({ error: "Clé de service invalide ou client non désigné." }, { status: 401 });
      }
      // L'agent vocal désigne le client par son numéro ; l'assistant peut aussi passer son identifiant.
      const target = sandboxAccountSeed(input.customerId)?.phone ?? input.customerId;
      phone = (await serviceUser(request, target)).phone;
    } else {
      const user = await requireSession(request);
      if (user.role === "AGENT" || user.role === "ADMIN") {
        return NextResponse.json(
          { error: "La demande de conseiller est réservée aux clients. Depuis l’espace conseiller, traitez directement les dossiers de la file." },
          { status: 403 },
        );
      }
      phone = user.phone;
    }
    const { summary, description } = splitEscalation(input.reason, input.summary);
    const ticket = await createTicket({
      customerId: phone,
      category: input.category ?? "autre",
      description,
      summary,
      conversationId: input.conversationId,
      channel: "assistant",
    });
    return NextResponse.json(
      { ...ticket, nextStep: FACILITATOR_NEXT_STEP },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
