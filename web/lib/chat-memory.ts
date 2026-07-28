/** Persistance locale — historique conversations + feedback (POC). */

export type StoredMsg = {
  id: string;
  role: "user" | "assistant";
  text: string;
  mode?: "live" | "voice" | "text";
  feedback?: "up" | "down" | null;
};

export type StoredConversation = {
  id: string;
  title: string;
  updatedAt: string;
  messages: StoredMsg[];
};

const HISTORY_KEY = "moov-assist-conversations-v1";
const FEEDBACK_KEY = "moov-assist-feedback-v1";
const MAX_CONVERSATIONS = 30;

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function loadConversations(): StoredConversation[] {
  if (typeof window === "undefined") return [];
  const list = safeParse<StoredConversation[]>(localStorage.getItem(HISTORY_KEY), []);
  return Array.isArray(list)
    ? list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    : [];
}

export function saveConversations(list: StoredConversation[]) {
  if (typeof window === "undefined") return;
  localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, MAX_CONVERSATIONS)));
}

export function upsertConversation(entry: StoredConversation) {
  const list = loadConversations().filter((c) => c.id !== entry.id);
  list.unshift(entry);
  saveConversations(list);
}

export function deleteConversation(id: string) {
  saveConversations(loadConversations().filter((c) => c.id !== id));
}

export function titleFromMessages(messages: { role: string; text: string }[]): string {
  const firstUser = messages.find((m) => m.role === "user" && m.text.trim());
  const t = (firstUser?.text || "Nouvelle conversation").trim().replace(/\s+/g, " ");
  return t.length > 48 ? `${t.slice(0, 45)}…` : t;
}

export function newMessageId(): string {
  return `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function newConversationId(): string {
  return `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

type FeedbackMap = Record<string, "up" | "down">;

export function loadFeedbackMap(): FeedbackMap {
  if (typeof window === "undefined") return {};
  return safeParse<FeedbackMap>(localStorage.getItem(FEEDBACK_KEY), {});
}

export function setMessageFeedback(messageId: string, value: "up" | "down") {
  if (typeof window === "undefined") return;
  const map = loadFeedbackMap();
  map[messageId] = value;
  localStorage.setItem(FEEDBACK_KEY, JSON.stringify(map));
}
