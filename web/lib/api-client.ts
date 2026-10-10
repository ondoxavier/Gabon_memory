export type ApiIssue = { field: string; message: string };

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; error: string; issues?: ApiIssue[]; retryable: boolean; retryAfterMs?: number };

/** Statuts pour lesquels relancer la même requête a une chance raisonnable d'aboutir. */
const RETRYABLE_STATUSES = new Set([408, 429, 502, 503, 504]);

/** Parse l'en-tête Retry-After (secondes ou date HTTP) en millisecondes. */
function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined;
}

/**
 * Enveloppe unique des appels aux route handlers : le résultat est une union
 * discriminée pour que chaque écran traite explicitement le cas d'échec plutôt
 * que de retomber silencieusement sur des données factices. `timeoutMs` borne
 * la requête (comme `apiFetch` côté serveur) pour qu'une opération réseau
 * bloquée se résolve en erreur « réessayable » plutôt qu'en attente infinie.
 */
export async function apiRequest<T>(path: string, init: RequestInit = {}, timeoutMs = 15_000): Promise<ApiResult<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(path, {
      credentials: "include",
      cache: "no-store",
      ...init,
      signal: controller.signal,
      headers: {
        ...(init.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
        ...init.headers,
      },
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error: payload?.error || "Le service est momentanément indisponible.",
        issues: payload?.issues,
        retryable: RETRYABLE_STATUSES.has(response.status),
        retryAfterMs: parseRetryAfter(response.headers.get("retry-after")),
      };
    }
    return { ok: true, data: payload as T };
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "AbortError";
    return {
      ok: false,
      status: timedOut ? 504 : 0,
      error: timedOut ? "Le service met trop de temps à répondre." : "Connexion impossible. Vérifiez votre réseau.",
      retryable: true,
    };
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  get: <T>(path: string) => apiRequest<T>(path),
  post: <T>(path: string, body?: unknown, headers?: HeadersInit) =>
    apiRequest<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body), headers }),
  put: <T>(path: string, body?: unknown) =>
    apiRequest<T>(path, { method: "PUT", body: body === undefined ? undefined : JSON.stringify(body) }),
  patch: <T>(path: string, body?: unknown) =>
    apiRequest<T>(path, { method: "PATCH", body: body === undefined ? undefined : JSON.stringify(body) }),
  del: <T>(path: string, body?: unknown) =>
    apiRequest<T>(path, { method: "DELETE", body: body === undefined ? undefined : JSON.stringify(body) }),
  upload: <T>(path: string, form: FormData) => apiRequest<T>(path, { method: "POST", body: form }),
};

export function issueFor(result: ApiResult<unknown>, field: string) {
  if (result.ok) return undefined;
  return result.issues?.find((issue) => issue.field === field)?.message;
}

export function formatXaf(amount: number) {
  return `${Math.round(amount).toLocaleString("fr-FR")} FCFA`;
}

export function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  return new Date(value).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" });
}

export function formatRelative(value: string | null | undefined) {
  if (!value) return "—";
  const diff = Date.now() - new Date(value).getTime();
  const hours = Math.round(diff / 3_600_000);
  if (hours < 1) return "À l’instant";
  if (hours < 24) return `Il y a ${hours} h`;
  const days = Math.round(hours / 24);
  if (days < 7) return `Il y a ${days} j`;
  return new Date(value).toLocaleDateString("fr-FR", { dateStyle: "medium" });
}

export function newIdempotencyKey() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `key-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
