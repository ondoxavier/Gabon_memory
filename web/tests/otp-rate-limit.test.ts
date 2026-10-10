import { beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "../app/api/auth/otp/route";
import { DEMO_OTP } from "../lib/provisional-users";
import { SANDBOX_DATASET } from "../lib/sandbox-dataset";

const PHONE = SANDBOX_DATASET.accounts[0].phone;
let ip = 0;

beforeEach(() => {
  delete process.env.DATABASE_URL;
  delete process.env.DEMO_ACCESS_PASSWORD;
  process.env.SESSION_SECRET = "test-secret-that-is-longer-than-thirty-two-characters";
  ip += 1; // une adresse par test : les compteurs vivent en mémoire du module
});

function otp(body: Record<string, unknown>, phone = PHONE) {
  return POST(
    new NextRequest("http://localhost/api/auth/otp", {
      method: "POST",
      body: JSON.stringify({ phone, ...body }),
      headers: { "content-type": "application/json", "x-forwarded-for": `10.0.0.${ip}` },
    }),
  );
}

describe("plafond OTP", () => {
  it("laisse passer trois connexions complètes de suite", async () => {
    for (let i = 0; i < 3; i += 1) {
      expect((await otp({})).status).toBe(201);
      expect((await otp({ code: DEMO_OTP })).status).toBe(200);
    }
  });

  it("bloque la sixième vérification d'un même numéro et indique le délai", async () => {
    // Autre numéro : les compteurs par numéro ne sont pas remis à zéro entre deux tests.
    const other = SANDBOX_DATASET.accounts[1].phone;
    for (let i = 0; i < 5; i += 1) expect((await otp({ code: "000000000" }, other)).status).toBe(400);
    const blocked = await otp({ code: DEMO_OTP }, other);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Retry-After")).toBeTruthy();
    expect((await blocked.json()).error).toMatch(/Réessayez dans \d+ minutes?/);
  });
});
