import { describe, expect, it } from "vitest";
import { LIVE_AUTH_ERROR, fetchLiveToken } from "../lib/live-token";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

describe("jeton Live demandé juste avant chaque Live", () => {
  it("rend un jeton neuf", async () => {
    const calls: string[] = [];
    const res = await fetchLiveToken(async (url) => (calls.push(url), json(200, { live_token: "t1", userId: "u" })));
    expect(res).toEqual({ token: "t1", userId: "u" });
    expect(calls).toEqual(["/api/assistant/live-token"]);
  });

  it("renouvelle la session expirée puis redemande le jeton", async () => {
    const calls: string[] = [];
    let first = true;
    const res = await fetchLiveToken(async (url) => {
      calls.push(url);
      if (url === "/api/auth/refresh") return json(200, { expiresIn: 900 });
      if (first) { first = false; return json(401, { error: "Authentification requise" }); }
      return json(200, { live_token: "t2" });
    });
    expect(res.token).toBe("t2");
    expect(calls).toEqual(["/api/assistant/live-token", "/api/auth/refresh", "/api/assistant/live-token"]);
  });

  it("signale une session à reconnecter quand le renouvellement échoue", async () => {
    const res = await fetchLiveToken(async (url) => (url === "/api/auth/refresh" ? json(401, {}) : json(401, {})));
    expect(res).toEqual({ token: "", reason: "session" });
  });

  it("reconnaît les refus d'accès du Live", () => {
    for (const msg of ["Jeton Live expiré", "Jeton Live non reconnu (signature)", "Jeton Live invalide ou expiré", "Authentification requise pour /ws/live"]) {
      expect(LIVE_AUTH_ERROR.test(msg)).toBe(true);
    }
    expect(LIVE_AUTH_ERROR.test("Gemini Live indisponible")).toBe(false);
  });
});
