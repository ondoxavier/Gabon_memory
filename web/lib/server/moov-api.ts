/** Client HTTP vers l’API FastAPI Moov Assist (séparée du frontend Next.js). */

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

export async function moovApiChat(input: {
  message: string;
  conversationId?: string;
  language?: string;
  userId?: string;
  includeAudio?: boolean;
  /** Solde connu du socle : l'API ne connaît pas les comptes de production (réponses enregistrées à variable). */
  balance?: number;
}): Promise<MoovChatResult> {
  const res = await fetch(`${moovApiBase()}/api/chat`, {
    method: "POST",
    headers: serviceHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(input),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || data.error || `API Moov indisponible (${res.status})`);
  }
  return data as MoovChatResult;
}

export async function moovApiConversations(userId?: string) {
  const q = userId ? `?userId=${encodeURIComponent(userId)}` : "";
  const res = await fetch(`${moovApiBase()}/api/conversations${q}`, {
    cache: "no-store",
    headers: serviceHeaders(),
  });
  const data = await res.json().catch(() => ({ items: [] }));
  if (!res.ok) throw new Error(data.detail || "Historique indisponible");
  return data as { items: { id: string; title: string; updatedAt: number; preview: string; messageCount: number }[] };
}

export async function moovApiConversation(id: string) {
  const res = await fetch(`${moovApiBase()}/api/conversations/${encodeURIComponent(id)}`, {
    cache: "no-store",
    headers: serviceHeaders(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || "Conversation introuvable");
  return data as { id: string; messages: { role: string; text: string; ts: number }[] };
}

export async function moovApiEscalate(input: {
  conversationId?: string;
  userId?: string;
  reason?: string;
  summary?: string;
}) {
  const res = await fetch(`${moovApiBase()}/api/escalate`, {
    method: "POST",
    headers: serviceHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(input),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || "Escalade impossible");
  return data as { id: string; reference?: string; status: string; nextStep?: string; mock?: boolean };
}

export async function moovApiVoiceTurn(form: FormData): Promise<MoovChatResult> {
  const res = await fetch(`${moovApiBase()}/api/voice/turn`, {
    method: "POST",
    headers: serviceHeaders(),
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
