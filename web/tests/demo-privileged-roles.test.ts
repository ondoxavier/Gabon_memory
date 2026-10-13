import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST as otp } from "../app/api/auth/otp/route";
import { GET as agentQueue } from "../app/api/agent/queue/route";
import { DEMO_OTP } from "../lib/provisional-users";
import { createSessionToken, sessionCookie } from "../lib/server/session";
import { resetDemoRoles } from "../lib/server/auth";

const ADMIN = { id: "user-christian-beyeme", phone: "06123457" };
const AGENT = { id: "user-conseiller-demo", phone: "06123459" };
const CUSTOMER = { id: "user-jean-direl", phone: "06123456" };
const PASSWORD = "mot-de-passe-de-demonstration";

let ip = 0;

beforeEach(() => {
  delete process.env.DATABASE_URL;
  process.env.SESSION_SECRET = "test-secret-that-is-longer-than-thirty-two-characters";
  resetDemoRoles();
  ip += 1;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function production(privileged?: string) {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("ALLOW_DEMO_AUTH", "true");
  vi.stubEnv("MOOV_SANDBOX", "1");
  vi.stubEnv("DEMO_ACCESS_PASSWORD", PASSWORD);
  vi.stubEnv("DEMO_PRIVILEGED_ROLES", privileged ?? "");
}

function login(phone: string, extra: Record<string, unknown> = {}) {
  return otp(
    new NextRequest("http://localhost/api/auth/otp", {
      method: "POST",
      body: JSON.stringify({ phone, password: PASSWORD, code: DEMO_OTP, ...extra }),
      headers: { "content-type": "application/json", "x-forwarded-for": `10.9.0.${ip}` },
    }),
  );
}

async function queueAs(user: { id: string }) {
  return agentQueue(
    new NextRequest("http://localhost/api/agent/queue", {
      headers: { cookie: `${sessionCookie.name}=${await createSessionToken(user.id)}`, "x-forwarded-for": `10.9.1.${ip}` },
    }),
  );
}

describe("rôles privilégiés des comptes de démonstration", () => {
  it("en production, le secret partagé ne donne que le rôle client", async () => {
    production();
    for (const account of [ADMIN, AGENT]) {
      const res = await login(account.phone);
      expect(res.status).toBe(200);
      expect((await res.json()).role).toBe("CUSTOMER");
      // Le rôle est relu à chaque requête : une session existante n'ouvre pas non plus l'espace conseiller.
      expect((await queueAs(account)).status).toBe(403);
    }
  });

  it("en production, refuse l'accès super administrateur à un compte ramené au rôle client", async () => {
    production();
    vi.stubEnv("SUPER_ADMIN_CODE", "CODE-TEST-42");
    expect((await login(ADMIN.phone, { adminCode: "CODE-TEST-42" })).status).toBe(403);
  });

  it("en production, DEMO_PRIVILEGED_ROLES=1 rétablit les rôles du jeu de démonstration", async () => {
    production("1");
    expect((await (await login(ADMIN.phone)).json()).role).toBe("ADMIN");
    expect((await (await login(AGENT.phone)).json()).role).toBe("AGENT");
    expect((await queueAs(AGENT)).status).toBe(200);
  });

  it("hors production, comportement inchangé", async () => {
    vi.stubEnv("DEMO_ACCESS_PASSWORD", PASSWORD);
    expect((await (await login(AGENT.phone)).json()).role).toBe("AGENT");
    expect((await (await login(CUSTOMER.phone)).json()).role).toBe("CUSTOMER");
    expect((await queueAs(AGENT)).status).toBe(200);
  });
});
