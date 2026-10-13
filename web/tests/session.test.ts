import { beforeEach, describe, expect, it } from "vitest";
import { createConfirmationToken, createSessionToken, verifyConfirmationToken, verifySessionToken } from "../lib/server/session";

describe("session tokens", () => {
  beforeEach(() => { process.env.SESSION_SECRET = "test-secret-that-is-longer-than-thirty-two-characters"; });

  it("signs and verifies a customer session", async () => {
    const token = await createSessionToken("customer-123");
    await expect(verifySessionToken(token)).resolves.toBe("customer-123");
  });

  it("refuse comme session tout jeton d'une autre portée (Live, super administrateur, acteur)", async () => {
    const { createActorToken, createLiveToken, createSuperAdminToken } = await import("../lib/server/session");
    for (const token of [
      await createLiveToken("customer-123", { role: "CUSTOMER", phone: "06123456" }),
      await createSuperAdminToken("customer-123"),
      await createActorToken({ id: "customer-123", role: "CUSTOMER", phone: "06123456" }),
    ]) {
      await expect(verifySessionToken(token)).rejects.toThrow();
    }
  });

  it("binds a strong confirmation to the exact transaction context", async () => {
    const context = { type: "transfer", recipient: "06123456", amount: 2500 };
    const token = await createConfirmationToken("customer-123", context);
    await expect(verifyConfirmationToken(token)).resolves.toEqual({ userId: "customer-123", context });
  });

  it("refuses to verify the same confirmation token twice (replay)", async () => {
    const context = { type: "transfer", recipient: "06123456", amount: 2500 };
    const token = await createConfirmationToken("customer-123", context);
    await expect(verifyConfirmationToken(token)).resolves.toEqual({ userId: "customer-123", context });
    await expect(verifyConfirmationToken(token)).rejects.toThrow(/déjà été utilisée/);
  });
});
