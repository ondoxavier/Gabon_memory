/** Client HTTP vers l’API FastAPI Moov Assist (séparée du frontend Next.js). */

import { createActorToken, type TokenRole } from "./session";

const DEFAULT_LOCAL = "http://127.0.0.1:8020";
/** Fallback teste / preview tant que les env Vercel ne sont pas configurées. */
export const DEFAULT_DEPLOYED_API = "https://api-production-c0fd.up.railway.app";

export function moovApiBase(): string {
  const fromEnv = (process.env.MOOV_API_URL || "").trim();
  if (fromEnv) return fromEnv.replace(/\/$/, "");
  if (process.env.NODE_ENV === "production") return DEFAULT_DEPLOYED_API;
  return DEFAULT_LOCAL;
}

/** En-têtes service BFF → FastAPI (clé optionnelle tant que ASSISTANT_API_KEY n’est pas posée). */
export function serviceHeaders(extra: Record<string, string> = {}): HeadersInit {
  const headers: Record<string, string> = { ...extra };
  const key = (process.env.ASSISTANT_API_KEY || "").trim();
  if (key) headers["X-Assistant-Api-Key"] = key;
  return headers;
}

/** Acteur d'un tour, toujours tiré de la session côté serveur, jamais du navigateur. */
export type MoovActor = { id: string; role: TokenRole; phone: string };

/**
 * En-têtes d'un appel au nom d'un utilisateur (contrat C2) : la clé de service
 * prouve que l'appel vient du BFF, le jeton d'acteur de 2 minutes dit pour qui
 * et avec quel rôle. FastAPI ignore tout identifiant transmis dans le corps.
 */
export async function actorHeaders(actor: MoovActor, extra: Record<string, string> = {}): Promise<HeadersInit> {
  return serviceHeaders({ ...extra, Authorization: `Bearer ${await createActorToken(actor)}` });
}

export type MoovChatCard = {
  type?: string;
  id?: string;
  title?: string;
  text?: string;
  meta?: string;
  price?: string;
  color?: string;
};

export type MoovSource = {
  title?: string;
  source_type?: string;
  source_url?: string;
  score?: number;
  layer?: string;
  intent?: string;
  category?: string;
};

export type MoovChatResult = {
  message: string;
  spoken?: string;
  conversationId: string;
  language?: string;
  detectedLanguage?: string;
  sources?: MoovSource[];
  engine?: string;
  approved?: boolean;
  steps?: string[];
  providers_used?: string[];
  audio_base64?: string;
  audio_mime?: string;
  tts_engine?: string;
  persona?: { id: string; name: string; language: string; label: string; avatar: string } | null;
  transcript?: string;
  stt_engine?: string;
  quickReplies?: string[];
  cards?: MoovChatCard[];
  escalate?: boolean;
  escalateReason?: string;
  escalateAuto?: boolean;
  mock?: boolean;
  pendingAction?: MoovPendingAction | null;
};

export type MoovPendingAction = {
  type: "transfer" | "cash_out" | "airtime" | "bill";
  amount: number;
  currency?: string;
  label: string;
  ussdMenu?: string;
  recipient?: string;
  recipientName?: string;
  agencyId?: string;
  agencyName?: string;
  provider?: string;
  reference?: string;
  product?: string;
};

export async function moovApiChat(
  input: {
    message: string;
    conversationId?: string;
    language?: string;
    includeAudio?: boolean;
    /** Solde connu du socle : l'API ne connaît pas les comptes de production (réponses enregistrées à variable). */
    balance?: number;
  },
  actor: MoovActor,
): Promise<MoovChatResult> {
  const res = await fetch(`${moovApiBase()}/api/chat`, {
    method: "POST",
    headers: await actorHeaders(actor, { "Content-Type": "application/json" }),
    // `userId` reprend l'acteur de la session pour les versions de l'API qui le lisent
    // encore dans le corps ; il ne vient jamais du navigateur.
    body: JSON.stringify({ ...input, userId: actor.id }),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || data.error || `API Moov indisponible (${res.status})`);
  }
  return data as MoovChatResult;
}

export async function moovApiConversations(actor: MoovActor) {
  const res = await fetch(`${moovApiBase()}/api/conversations?userId=${encodeURIComponent(actor.id)}`, {
    cache: "no-store",
    headers: await actorHeaders(actor),
  });
  const data = await res.json().catch(() => ({ items: [] }));
  if (!res.ok) throw new Error(data.detail || "Historique indisponible");
  return data as { items: { id: string; title: string; updatedAt: number; preview: string; messageCount: number }[] };
}

/**
 * Conversation par identifiant. FastAPI ne la rend qu'à son propriétaire ou à
 * un conseiller ou administrateur (contrat C7) : le jeton d'acteur porte ce rôle.
 */
export async function moovApiConversation(id: string, actor: MoovActor, timeoutMs?: number) {
  const res = await fetch(`${moovApiBase()}/api/conversations/${encodeURIComponent(id)}`, {
    cache: "no-store",
    headers: await actorHeaders(actor),
    ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ConversationAccessError(res.status, data.detail || "Conversation introuvable");
  return data as { id: string; messages: { role: string; text: string; ts: number }[] };
}

export class ConversationAccessError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function moovApiEscalate(
  input: {
    conversationId?: string;
    reason?: string;
    summary?: string;
  },
  actor: MoovActor,
) {
  const res = await fetch(`${moovApiBase()}/api/escalate`, {
    method: "POST",
    headers: await actorHeaders(actor, { "Content-Type": "application/json" }),
    body: JSON.stringify({ ...input, userId: actor.id }),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || "Escalade impossible");
  return data as { id: string; reference?: string; status: string; nextStep?: string; mock?: boolean };
}

export async function moovApiVoiceTurn(form: FormData, actor: MoovActor): Promise<MoovChatResult> {
  form.set("userId", actor.id);
  const res = await fetch(`${moovApiBase()}/api/voice/turn`, {
    method: "POST",
    headers: await actorHeaders(actor),
    body: form,
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = typeof data.detail === "string" ? data.detail : data.error;
    throw new Error(detail || `API voice indisponible (${res.status})`);
  }
  return data as MoovChatResult;
}

/**
 * Moteur de voix présenté au navigateur (contrat C4) : « recorded » pour un
 * fichier enregistré (prise de cabine, corpus fang, réponse enregistrée),
 * « synthesis » pour tout le reste, chaîne vide sans audio. Le nom des moteurs
 * et des fournisseurs reste côté serveur.
 */
export function publicTtsEngine(engine: string | undefined, hasAudio: boolean): "recorded" | "synthesis" | "" {
  if (!hasAudio) return "";
  const value = (engine || "").toLowerCase();
  if (/cabine-wav|fang-recorded|-canned|recorded/.test(value)) return "recorded";
  return "synthesis";
}

/**
 * Réponse de l'assistant telle qu'elle peut sortir vers le navigateur : liste
 * blanche des champs utiles à l'écran. Les étapes internes, les fournisseurs
 * et les moteurs (providers_used, steps, engine, stt_engine) ne quittent pas
 * le serveur (contrat C4).
 */
export function browserReply(result: MoovChatResult, options: { withTranscript?: boolean } = {}) {
  const audio = result.audio_base64 || "";
  return {
    message: result.message,
    spoken: result.spoken || result.message,
    conversationId: result.conversationId,
    language: result.language,
    detectedLanguage: result.detectedLanguage,
    sources: result.sources,
    audio_base64: audio,
    audio_mime: result.audio_mime || "",
    tts_engine: publicTtsEngine(result.tts_engine, Boolean(audio)),
    quickReplies: result.quickReplies || [],
    cards: result.cards || [],
    escalate: Boolean(result.escalate),
    escalateReason: result.escalateReason || "",
    escalateAuto: Boolean(result.escalateAuto),
    pendingAction: result.pendingAction || null,
    mock: result.mock,
    // Personnage qui porte une réponse en langue natale (OBIANG, MOUSSAVOU, IGONDJO) : l'UI affiche son avatar.
    persona: result.persona || null,
    ...(options.withTranscript ? { transcript: result.transcript || "" } : {}),
  };
}
