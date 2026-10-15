import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { decodeJwt, jwtVerify } from "jose";
import { POST as chat } from "../app/api/chat/route";
import { POST as voice } from "../app/api/voice/route";
import { GET as conversations } from "../app/api/conversations/route";
import { POST as escalate } from "../app/api/escalate/route";
import { POST as knowledgeSync } from "../app/api/knowledge/sync/route";
import { GET as adminMetrics } from "../app/api/admin/metrics/route";
import { GET as adminUsers, PATCH as patchAdminUsers } from "../app/api/admin/users/route";
import { GET as agentQueue } from "../app/api/agent/queue/route";
import { GET as liveToken } from "../app/api/assistant/live-token/route";
import { GET as me } from "../app/api/auth/me/route";
import { POST as otp } from "../app/api/auth/otp/route";
import {
  createLiveToken,
  createSessionToken,
  createSuperAdminToken,
  sessionCookie,
  superAdminCookie,
  verifySessionToken,
} from "../lib/server/session";
import { requireSuperAdmin } from "../lib/server/super-admin";
import { resetDemoRoles } from "../lib/server/auth";
import { browserReply, publicTtsEngine, type MoovChatResult } from "../lib/server/moov-api";
import { DEMO_OTP } from "../lib/provisional-users";

const SECRET = "test-secret-that-is-longer-than-thirty-two-characters";
const CUSTOMER = { id: "user-jean-direl", phone: "06123456" };
const ADMIN = { id: "user-christian-beyeme", phone: "06123457" };
const AGENT = { id: "user-conseiller-demo", phone: "06123459" };

let ip = 100;

beforeEach(() => {
  delete process.env.DATABASE_URL;
  delete process.env.DEMO_ACCESS_PASSWORD;
  delete process.env.ADMIN_API_KEY;
  process.env.SESSION_SECRET = SECRET;
  process.env.SUPER_ADMIN_CODE = "CODE-TEST-42";
  resetDemoRoles();
  ip += 1;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function request(url: string, init: { method?: string; body?: unknown; cookies?: Record<string, string>; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { "x-forwarded-for": `10.1.0.${ip}`, ...(init.headers ?? {}) };
  if (init.cookies) headers.cookie = Object.entries(init.cookies).map(([k, v]) => `${k}=${v}`).join("; ");
  if (init.body !== undefined) headers["content-type"] = "application/json";
  return new NextRequest(`http://localhost${url}`, {
    method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
}

async function sessionOf(user: { id: string }, role?: "CUSTOMER" | "AGENT" | "ADMIN") {
  return { [sessionCookie.name]: await createSessionToken(user.id, role) };
}

/** Faux FastAPI : enregistre chaque appel et répond avec la charge fournie. */
function fakeApi(payload: Partial<MoovChatResult> | ((url: string) => unknown) = {}) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchMock = vi.fn(async (url: string | URL, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    const body = typeof payload === "function" ? payload(String(url)) : { message: "Bonjour", conversationId: "c-1", ...payload };
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

describe("session obligatoire pour l'assistante", () => {
  it("refuse /api/chat sans session et n'utilise jamais le userId du navigateur", async () => {
    const calls = fakeApi();
    const res = await chat(request("/api/chat", { body: { message: "Quel est mon solde ?", userId: CUSTOMER.id } }));
    expect(res.status).toBe(401);
    expect((await res.json()).error).toMatch(/Connectez-vous/);
    expect(calls).toHaveLength(0);
  });

  it("refuse le tour vocal, l'historique et l'escalade sans session", async () => {
    const calls = fakeApi();
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array([1, 2, 3])], { type: "audio/webm" }), "audio.webm");
    const voiceRes = await voice(new NextRequest("http://localhost/api/voice", { method: "POST", body: form, headers: { "x-forwarded-for": `10.1.0.${ip}` } }));
    expect(voiceRes.status).toBe(401);
    expect((await conversations(request("/api/conversations?id=c-1"))).status).toBe(401);
    expect((await escalate(request("/api/escalate", { body: { reason: "Demande conseiller", customerId: CUSTOMER.phone } }))).status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it("transmet l'acteur de la session dans un jeton signé, pas celui du corps", async () => {
    const calls = fakeApi();
    const res = await chat(request("/api/chat", { body: { message: "Bonjour", userId: "user-xavier-ondo" }, cookies: await sessionOf(CUSTOMER) }));
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    const headers = calls[0].init.headers as Record<string, string>;
    const token = headers.Authorization.replace(/^Bearer /, "");
    const { payload } = await jwtVerify(token, new TextEncoder().encode(SECRET), { issuer: "moov-assist", audience: "moov-money" });
    expect(payload).toMatchObject({ sub: CUSTOMER.id, role: "CUSTOMER", phone: CUSTOMER.phone, scope: "assistant:turn" });
    expect(Number(payload.exp) - Number(payload.iat)).toBe(120);
    expect(JSON.parse(String(calls[0].init.body)).userId).toBe(CUSTOMER.id);
  });

  it("accepte le tour vocal en JSON (application native) et le transmet comme un fichier", async () => {
    const calls = fakeApi({ transcript: "Quel est mon solde ?" });
    const wav = Buffer.from("RIFF0000WAVEfmt ").toString("base64");
    const res = await voice(
      request("/api/voice", {
        body: { audio_base64: wav, audio_mime: "audio/wav", language: "fr", includeAudio: true },
        cookies: await sessionOf(CUSTOMER),
      }),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).transcript).toBe("Quel est mon solde ?");
    const sent = calls[0].init.body as FormData;
    const file = sent.get("file") as File;
    expect(file.type).toBe("audio/wav");
    expect(file.name).toBe("audio.wav");
    expect(Buffer.from(await file.arrayBuffer()).toString()).toBe("RIFF0000WAVEfmt ");
    expect(sent.get("userId")).toBe(CUSTOMER.id);
  });

  it("refuse un tour vocal JSON sans audio", async () => {
    const calls = fakeApi();
    const res = await voice(request("/api/voice", { body: { language: "fr" }, cookies: await sessionOf(CUSTOMER) }));
    expect(res.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("porte le rôle AGENT dans le jeton d'acteur d'un conseiller, sans solde", async () => {
    const calls = fakeApi();
    const res = await chat(request("/api/chat", { body: { message: "Brouillon de réponse", includeAudio: false }, cookies: await sessionOf(AGENT) }));
    expect(res.status).toBe(200);
    const headers = calls[0].init.headers as Record<string, string>;
    expect(decodeJwt(headers.Authorization.replace(/^Bearer /, ""))).toMatchObject({ sub: AGENT.id, role: "AGENT" });
    expect(JSON.parse(String(calls[0].init.body)).balance).toBeUndefined();
  });
});

describe("portée des jetons", () => {
  it("refuse un jeton Live ou super administrateur présenté comme session", async () => {
    const live = await createLiveToken(CUSTOMER.id, { role: "CUSTOMER", phone: CUSTOMER.phone });
    const superadmin = await createSuperAdminToken(ADMIN.id);
    await expect(verifySessionToken(live)).rejects.toThrow();
    await expect(verifySessionToken(superadmin)).rejects.toThrow();
    const calls = fakeApi();
    for (const token of [live, superadmin]) {
      expect((await chat(request("/api/chat", { body: { message: "Bonjour" }, cookies: { [sessionCookie.name]: token } }))).status).toBe(401);
      expect((await chat(request("/api/chat", { body: { message: "Bonjour" }, headers: { authorization: `Bearer ${token}` } }))).status).toBe(401);
      expect((await me(request("/api/auth/me", { cookies: { [sessionCookie.name]: token } }))).status).toBe(401);
    }
    expect(calls).toHaveLength(0);
  });

  it("met le rôle et le numéro dans le jeton Live (contrat C3)", async () => {
    const res = await liveToken(request("/api/assistant/live-token", { cookies: await sessionOf(CUSTOMER) }));
    expect(res.status).toBe(200);
    const claims = decodeJwt((await res.json()).live_token);
    expect(claims).toMatchObject({ sub: CUSTOMER.id, scope: "assistant:live", role: "CUSTOMER", phone: CUSTOMER.phone });
    expect(typeof claims.balance).toBe("number");
  });

  it("relit le rôle côté serveur plutôt que celui écrit dans le jeton", async () => {
    // Jeton forgé avec le bon secret mais un rôle usurpé : le rôle effectif reste CUSTOMER.
    const res = await me(request("/api/auth/me", { cookies: await sessionOf(CUSTOMER, "ADMIN") }));
    expect((await res.json()).role).toBe("CUSTOMER");
    expect((await adminMetrics(request("/api/admin/metrics", { cookies: await sessionOf(CUSTOMER, "ADMIN") }))).status).toBe(403);
  });
});

describe("contrôle d'accès par rôle", () => {
  it("refuse l'espace conseiller et l'administration à un client", async () => {
    const cookies = await sessionOf(CUSTOMER);
    expect((await agentQueue(request("/api/agent/queue", { cookies }))).status).toBe(403);
    expect((await adminMetrics(request("/api/admin/metrics", { cookies }))).status).toBe(403);
    expect((await adminUsers(request("/api/admin/users", { cookies }))).status).toBe(403);
    expect((await knowledgeSync(request("/api/knowledge/sync", { body: {}, cookies }))).status).toBe(403);
  });

  it("ouvre l'espace conseiller à un conseiller et lui refuse l'administration", async () => {
    const cookies = await sessionOf(AGENT);
    const queue = await agentQueue(request("/api/agent/queue", { cookies }));
    expect(queue.status).toBe(200);
    expect(Array.isArray((await queue.json()).items)).toBe(true);
    expect((await adminMetrics(request("/api/admin/metrics", { cookies }))).status).toBe(403);
    expect((await knowledgeSync(request("/api/knowledge/sync", { body: {}, cookies }))).status).toBe(403);
  });

  it("ouvre les deux espaces à un administrateur", async () => {
    const cookies = await sessionOf(ADMIN);
    expect((await agentQueue(request("/api/agent/queue", { cookies }))).status).toBe(200);
    expect((await adminMetrics(request("/api/admin/metrics", { cookies }))).status).toBe(200);
  });

  it("refuse toute route réservée sans session", async () => {
    expect((await agentQueue(request("/api/agent/queue"))).status).toBe(401);
    expect((await adminMetrics(request("/api/admin/metrics"))).status).toBe(401);
    expect((await knowledgeSync(request("/api/knowledge/sync", { body: {} }))).status).toBe(401);
  });
});

describe("gestion des rôles", () => {
  it("interdit à un administrateur de retirer son propre rôle", async () => {
    const res = await patchAdminUsers(request("/api/admin/users", { method: "PATCH", body: { userId: ADMIN.id, role: "AGENT" }, cookies: await sessionOf(ADMIN) }));
    expect(res.status).toBe(409);
  });

  it("applique immédiatement un changement de rôle aux gardes d'API", async () => {
    const adminCookies = await sessionOf(ADMIN);
    const customerCookies = await sessionOf(CUSTOMER);
    expect((await agentQueue(request("/api/agent/queue", { cookies: customerCookies }))).status).toBe(403);
    const res = await patchAdminUsers(request("/api/admin/users", { method: "PATCH", body: { userId: CUSTOMER.id, role: "AGENT" }, cookies: adminCookies }));
    expect(res.status).toBe(200);
    expect((await res.json()).role).toBe("AGENT");
    expect((await agentQueue(request("/api/agent/queue", { cookies: customerCookies }))).status).toBe(200);
    const listing = await (await adminUsers(request("/api/admin/users", { cookies: adminCookies }))).json();
    expect(listing.items.find((user: { id: string }) => user.id === CUSTOMER.id)).toMatchObject({ role: "AGENT", phoneMasked: "06 •• •• 56" });
  });
});

describe("super administrateur", () => {
  it("refuse le code super administrateur à un compte client", async () => {
    const send = await otp(request("/api/auth/otp", { body: { phone: CUSTOMER.phone, adminCode: "CODE-TEST-42" } }));
    expect(send.status).toBe(403);
    const verify = await otp(request("/api/auth/otp", { body: { phone: CUSTOMER.phone, adminCode: "CODE-TEST-42", code: DEMO_OTP } }));
    expect(verify.status).toBe(403);
    expect(verify.headers.getSetCookie().some((cookie) => cookie.startsWith(`${superAdminCookie.name}=`))).toBe(false);
  });

  it("refuse un jeton super administrateur porté par un client", async () => {
    const cookies = { ...(await sessionOf(CUSTOMER)), [superAdminCookie.name]: await createSuperAdminToken(CUSTOMER.id) };
    await expect(requireSuperAdmin(request("/api/superadmin/overview", { cookies }))).rejects.toMatchObject({ status: 403 });
    expect((await (await me(request("/api/auth/me", { cookies }))).json()).superAdmin).toBe(false);
  });

  it("accorde l'accès à l'administrateur qui saisit le code", async () => {
    const res = await otp(request("/api/auth/otp", { body: { phone: ADMIN.phone, adminCode: "CODE-TEST-42", code: DEMO_OTP } }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ verified: true, superAdmin: true, role: "ADMIN", passkeyRegistered: false });
    expect(JSON.stringify(body)).not.toContain(DEMO_OTP);
  });
});

describe("réponse filtrée vers le navigateur (contrat C4)", () => {
  it("retire moteurs, étapes et fournisseurs, et neutralise le moteur de voix", async () => {
    fakeApi({
      engine: "langgraph-react",
      steps: ["route", "answer"],
      providers_used: ["fournisseur-a"],
      stt_engine: "stt-x",
      tts_engine: "fang-recorded+valeur",
      audio_base64: "UklGRg==",
      approved: true,
    });
    const res = await chat(request("/api/chat", { body: { message: "Bonjour" }, cookies: await sessionOf(CUSTOMER) }));
    const body = await res.json();
    for (const field of ["engine", "steps", "providers_used", "stt_engine", "approved"]) expect(body).not.toHaveProperty(field);
    expect(body.tts_engine).toBe("recorded");
    expect(body.message).toBe("Bonjour");
  });

  it("classe les moteurs en fichier enregistré, synthèse ou absence d'audio", () => {
    expect(publicTtsEngine("cabine-wav", true)).toBe("recorded");
    expect(publicTtsEngine("ayem-canned", true)).toBe("recorded");
    expect(publicTtsEngine("fang-recorded", true)).toBe("recorded");
    expect(publicTtsEngine("fang-synth", true)).toBe("synthesis");
    expect(publicTtsEngine("voix-x", true)).toBe("synthesis");
    expect(publicTtsEngine("cabine-wav", false)).toBe("");
    const reply = browserReply({ message: "m", conversationId: "c", transcript: "t", stt_engine: "s" }, { withTranscript: true });
    expect(reply.transcript).toBe("t");
    expect(reply).not.toHaveProperty("stt_engine");
  });
});
