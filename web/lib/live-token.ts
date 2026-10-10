/**
 * Jeton du Live, côté navigateur : toujours neuf au démarrage, session renouvelée
 * si elle a expiré (cookie de 24 h ; la route /api/auth/refresh n'était jamais appelée).
 */

export type LiveTokenResult = {
  token: string;
  userId?: string;
  /** « session » : il faut se reconnecter ; « unavailable » : service momentanément indisponible. */
  reason?: "session" | "unavailable";
};

/** Messages de l'API qui signalent un refus d'accès au Live (jeton absent, expiré, non reconnu…). */
export const LIVE_AUTH_ERROR = /jeton live|authentification requise/i;

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export async function fetchLiveToken(fetchImpl: FetchLike = (i, init) => fetch(i, init)): Promise<LiveTokenResult> {
  const get = () => fetchImpl("/api/assistant/live-token", { cache: "no-store", credentials: "include" });
  try {
    let res = await get();
    if (res.status === 401) {
      const refreshed = await fetchImpl("/api/auth/refresh", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (!refreshed.ok) return { token: "", reason: "session" };
      res = await get();
      if (res.status === 401) return { token: "", reason: "session" };
    }
    if (!res.ok) return { token: "", reason: "unavailable" };
    const data = (await res.json()) as { live_token?: string; userId?: string };
    return data.live_token ? { token: data.live_token, userId: data.userId } : { token: "", reason: "unavailable" };
  } catch {
    return { token: "", reason: "unavailable" };
  }
}
