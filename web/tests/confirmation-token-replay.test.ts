import { beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { createConfirmationToken } from "../lib/server/session";
import { requireConfirmedCustomer, type OperationContext } from "../lib/server/payments";

const CUSTOMER = "06123458";

beforeEach(() => {
  delete process.env.DATABASE_URL;
  process.env.SESSION_SECRET = "test-secret-that-is-longer-than-thirty-two-characters";
});

function request() {
  return new NextRequest("http://localhost/api/moov-money/transactions", { method: "POST" });
}

describe("rejeu du confirmationToken (P0-5)", () => {
  it("refuse un même jeton présenté une seconde fois, même avec une nouvelle clé d'idempotence", async () => {
    const context: OperationContext = { type: "transfer", amount: 5_000, recipient: "06555112" };
    const token = await createConfirmationToken(CUSTOMER, context);

    const first = await requireConfirmedCustomer(request(), context, token, CUSTOMER);
    expect(first.user.phone).toBe(CUSTOMER);

    // Le client fournit une nouvelle clé d'idempotence pour l'opération, mais
    // réutilise le même jeton de confirmation : doit être rejeté.
    await expect(requireConfirmedCustomer(request(), context, token, CUSTOMER)).rejects.toThrow();
  });
});
