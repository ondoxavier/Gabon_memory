import * as SecureStore from "expo-secure-store";
import { WEB_URL } from "./config";

/**
 * Appels aux routes `/api/*` du web, avec le jeton de session en en-tête
 * `Authorization` (lu par `web/lib/server/auth.ts` avant le cookie). L'en-tête
 * `x-client-type: mobile` fait renvoyer les jetons dans le corps de la réponse
 * à la connexion et au renouvellement.
 */

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; error: string; retryable: boolean };

const ACCESS_KEY = "moov_access_token";
const REFRESH_KEY = "moov_refresh_token";
const RETRYABLE_STATUSES = new Set([408, 429, 502, 503, 504]);

let accessToken: string | null = null;
let refreshToken: string | null = null;
let onSessionLost: (() => void) | null = null;

export async function loadTokens(): Promise<boolean> {
  try {
    accessToken = await SecureStore.getItemAsync(ACCESS_KEY);
    refreshToken = await SecureStore.getItemAsync(REFRESH_KEY);
  } catch {
    accessToken = null;
    refreshToken = null;
  }
  return Boolean(accessToken);
}

export async function saveTokens(access: string, refresh?: string | null) {
  accessToken = access;
  await SecureStore.setItemAsync(ACCESS_KEY, access);
  if (refresh) {
    refreshToken = refresh;
    await SecureStore.setItemAsync(REFRESH_KEY, refresh);
  }
}

export async function clearTokens() {
  accessToken = null;
  refreshToken = null;
  await Promise.all([SecureStore.deleteItemAsync(ACCESS_KEY), SecureStore.deleteItemAsync(REFRESH_KEY)]).catch(() => undefined);
}

export function currentRefreshToken() {
  return refreshToken;
}

/** Appelé quand la session est refusée et ne peut être renouvelée. */
export function setSessionLostHandler(handler: (() => void) | null) {
  onSessionLost = handler;
}

async function rawRequest(path: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(`${WEB_URL}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "x-client-type": "mobile",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...(init.headers as Record<string, string> | undefined),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function tryRefresh(): Promise<boolean> {
  if (!refreshToken) return false;
  try {
    const res = await rawRequest("/api/auth/refresh", { method: "POST", body: JSON.stringify({ refreshToken }) }, 15_000);
    if (!res.ok) return false;
    const data = (await res.json()) as { accessToken?: string; refreshToken?: string };
    if (!data.accessToken) return false;
    await saveTokens(data.accessToken, data.refreshToken);
    return true;
  } catch {
    return false;
  }
}

export async function apiRequest<T>(path: string, init: RequestInit = {}, timeoutMs = 20_000): Promise<ApiResult<T>> {
  try {
    let response = await rawRequest(path, init, timeoutMs);
    if (response.status === 401 && accessToken && (await tryRefresh())) {
      response = await rawRequest(path, init, timeoutMs);
    }
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) {
      if (response.status === 401 && accessToken) onSessionLost?.();
      return {
        ok: false,
        status: response.status,
        error: payload?.error || "Le service est momentanément indisponible.",
        retryable: RETRYABLE_STATUSES.has(response.status),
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
  }
}

export const api = {
  get: <T>(path: string) => apiRequest<T>(path),
  post: <T>(path: string, body?: unknown, timeoutMs?: number) =>
    apiRequest<T>(path, { method: "POST", body: body === undefined ? "{}" : JSON.stringify(body) }, timeoutMs),
  patch: <T>(path: string, body?: unknown) =>
    apiRequest<T>(path, { method: "PATCH", body: body === undefined ? "{}" : JSON.stringify(body) }),
};
