import { beforeEach, describe, expect, it } from "vitest";
import { getBalance, getTransactions, initiateTransfer, payBill, purchaseAirtime, cashOut } from "../lib/server/moov-money";
import { listNotifications } from "../lib/server/notifications";
import { SandboxAccountError } from "../lib/server/sandbox/ledger";

const CUSTOMER = "06123458";

function key(suffix: string) {
  return `test-${suffix}-${Math.random().toString(36).slice(2, 10)}`;
}

beforeEach(() => {
  delete process.env.DATABASE_URL;
  process.env.MOOV_SANDBOX = "1";
  delete process.env.MOOV_MONEY_API_URL;
});

describe("paiements en mode démonstration", () => {
  it("annonce clairement que le mouvement est simulé", async () => {
    const balance = await getBalance(CUSTOMER);
    expect(balance).toMatchObject({ currency: "XAF", simulated: true });
  });

  it("débite le solde et fait apparaître le transfert dans l’historique", async () => {
    const before = await getBalance(CUSTOMER);
    const receipt = await initiateTransfer(CUSTOMER, {
      recipient: "06555112",
      amount: 5_000,
      idempotencyKey: key("transfer"),
      channel: "app",
      confirmationToken: "confirmed",
    });

    expect(receipt).toMatchObject({ status: "completed", amount: 5_000, recipient: "06555112", simulated: true });
    expect((await getBalance(CUSTOMER)).available).toBe(before.available - 5_000);
    expect((await getTransactions(CUSTOMER)).items[0].reference).toBe(receipt.reference);
  });

  it("ne débite qu’une fois lorsqu’une opération est rejouée avec la même clé", async () => {
    const idempotencyKey = key("replay");
    const before = await getBalance(CUSTOMER);
    const first = await purchaseAirtime(CUSTOMER, { recipient: CUSTOMER, amount: 2_000, confirmationToken: "confirmed", idempotencyKey });
    const replay = await purchaseAirtime(CUSTOMER, { recipient: CUSTOMER, amount: 2_000, confirmationToken: "confirmed", idempotencyKey });

    expect(replay.reference).toBe(first.reference);
    expect((await getBalance(CUSTOMER)).available).toBe(before.available - 2_000);
  });

  it("exige une confirmation forte avant tout mouvement", async () => {
    await expect(
      initiateTransfer(CUSTOMER, { recipient: "06555112", amount: 1_000, idempotencyKey: key("nc"), channel: "app", confirmationToken: "" }),
    ).rejects.toThrow(/confirmation forte/i);
  });

  it("refuse un paiement supérieur au solde disponible", async () => {
    const balance = await getBalance(CUSTOMER);
    await expect(
      payBill(CUSTOMER, { provider: "SEEG", reference: "SEEG-9912", amount: balance.available + 1, confirmationToken: "confirmed", idempotencyKey: key("bill") }),
    ).rejects.toBeInstanceOf(SandboxAccountError);
  });

  it("simule un retrait en agence agréée", async () => {
    const before = await getBalance(CUSTOMER);
    const receipt = await cashOut(CUSTOMER, {
      agencyId: "agence-bessieux",
      amount: 2_000,
      confirmationToken: "confirmed",
      idempotencyKey: key("cash"),
    });
    expect(receipt).toMatchObject({ status: "completed", amount: 2_000, simulated: true });
    expect((await getBalance(CUSTOMER)).available).toBe(before.available - 2_000);
  });

    it("simule un retrait vers un nouveau matricule d’agent", async () => {
      const before = await getBalance(CUSTOMER);
      const receipt = await cashOut(CUSTOMER, {
        agencyId: "M009",
        amount: 1_000,
        confirmationToken: "confirmed",
        idempotencyKey: key("cash-m009"),
      });
      expect(receipt).toMatchObject({ status: "completed", amount: 1_000, simulated: true });
      expect((await getBalance(CUSTOMER)).available).toBe(before.available - 1_000);
    });

    it("refuse un retrait vers une agence inconnue", async () => {
    await expect(
      cashOut(CUSTOMER, { agencyId: "agence-inconnue", amount: 1_000, confirmationToken: "confirmed", idempotencyKey: key("badag") }),
    ).rejects.toBeInstanceOf(SandboxAccountError);
  });

  it("notifie le client du règlement de sa facture", async () => {
    await payBill(CUSTOMER, { provider: "SEEG", reference: "SEEG-4410", amount: 1_500, confirmationToken: "confirmed", idempotencyKey: key("seeg") });
    const feed = await listNotifications(CUSTOMER, CUSTOMER);
    expect(feed[0]).toMatchObject({ type: "transaction", title: "Facture SEEG réglée", severity: "success" });
  });
});
