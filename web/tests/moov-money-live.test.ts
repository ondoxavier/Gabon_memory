import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cashOut,
  creditCustomer,
  getBalance,
  getSubscriberStatus,
  getTransactionStatus,
  getTransactions,
  initiateTransfer,
  payBill,
  purchaseAirtime,
} from "../lib/server/moov-money";
import { runDiagnostic } from "../lib/server/diagnostics";
import { resetMoovMerchantClient } from "../lib/server/moov-merchant";
import { modeFor } from "../lib/server/providers";

const CUSTOMER = "06123458";
const RECIPIENT = "06555112";

const KEYS = ["DATABASE_URL", "MOOV_SANDBOX", "MOOV_MONEY_PROVIDER", "MOOV_MONEY_API_URL", "MOOV_MONEY_USERNAME", "MOOV_MONEY_PASSWORD", "MOOV_MONEY_ENV"];
let snapshot: Record<string, string | undefined>;

function envelope(body: string) {
  return `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${body}</soap:Body></soap:Envelope>`;
}

function ret(operation: string, fields: Record<string, string>) {
  const inner = Object.entries(fields).map(([k, v]) => `<${k}>${v}</${k}>`).join("");
  return envelope(`<ns2:${operation}Response xmlns:ns2="http://api.merchant.tlc.com/"><return>${inner}</return></ns2:${operation}Response>`);
}

const RESPONSES = {
  balance: ret("getBalance", { balance: "382222", message: "message", status: "0" }),
  mobile: ret("getMobileAccountStatus", { accounttype: "MCOM", allowedtransfer: "0", city: "LIBREVILLE", firstname: "JEAN", lastname: "DIREL", message: "SUCCESS", msisdn: "24106123458", region: "ESTUAIRE", secondname: "", status: "0", street: "", subscriberstatus: "ACTIVE" }),
  pushOk: ret("Push", { description: "SUCCESS", referenceid: "PUSH-1", status: "0", transid: "T-1" }),
  pushPending: ret("Push", { description: "pending", status: "100" }),
  transferOk: ret("transferFlooz", { transactionid: "FLZ-9", status: "0", message: "message", referenceid: "920190616000000", senderbalancebefore: "16819", senderbalanceafter: "16809" }),
  transferRefused: ret("transferFlooz", { status: "8", message: "insufficient" }),
  airtimeOk: ret("airtimetrans", { message: "Vous avez recharge 2000.00 FCFA.", referenceid: "AIR-7", status: "0", transid: "T-7" }),
  cashInOk: ret("cashintrans", { message: "Vous avez envoye 500F.", referenceid: "DEP-3", status: "0", transid: "T-3" }),
  statusOk: ret("getTransactionStatus", { description: "SUCCESS", referenceid: "PUSH-1", status: "0" }),
  statusPending: ret("getTransactionStatus", { description: "pending", referenceid: "PUSH-2", status: "100" }),
  statusMissing: ret("getTransactionStatus", { description: "NOT FOUND", status: "94" }),
};

type Handlers = Partial<Record<"Push" | "PushWithPending" | "getTransactionStatus" | "transferFlooz" | "getBalance" | "getMobileAccountStatus" | "cashintrans" | "airtimetrans", string | string[]>>;

/** Faux serveur SOAP : route chaque requête d'après l'opération contenue dans le corps. */
function stubOperator(handlers: Handlers) {
  const calls: Array<{ operation: string; body: string }> = [];
  const impl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const body = String(init?.body ?? "");
    const operation = (Object.keys(handlers) as Array<keyof Handlers>).find((name) => body.includes(`<api:${name}>`));
    if (!operation) return new Response(envelope(`<soap:Fault><faultcode>soap:Server</faultcode><faultstring>unexpected ${body.slice(0, 40)}</faultstring></soap:Fault>`), { status: 500 });
    calls.push({ operation, body });
    const value = handlers[operation];
    const payload = Array.isArray(value) ? (value.length > 1 ? value.shift() : value[0]) : value;
    return new Response(payload, { status: 200, headers: { "Content-Type": "text/xml" } });
  });
  vi.stubGlobal("fetch", impl);
  return { calls, impl };
}

beforeEach(() => {
  snapshot = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
  KEYS.forEach((key) => delete process.env[key]);
  process.env.MOOV_MONEY_API_URL = "https://api.moov.example/UssdPush?wsdl";
  process.env.MOOV_MONEY_USERNAME = "marchand";
  process.env.MOOV_MONEY_PASSWORD = "secret";
  resetMoovMerchantClient();
});

afterEach(() => {
  vi.unstubAllGlobals();
  KEYS.forEach((key) => {
    if (snapshot[key] === undefined) delete process.env[key];
    else process.env[key] = snapshot[key];
  });
  resetMoovMerchantClient();
});

describe("Moov Money en mode live (API marchand)", () => {
  it("passe en live dès que l’URL et les identifiants marchands sont posés", () => {
    expect(modeFor("money")).toBe("live");
  });

  it("lit le solde et le statut d’abonné chez l’opérateur", async () => {
    const { calls } = stubOperator({ getBalance: RESPONSES.balance, getMobileAccountStatus: RESPONSES.mobile });
    const balance = await getBalance(CUSTOMER);
    expect(balance).toMatchObject({ available: 382222, currency: "XAF", simulated: false, simStatus: "active", segment: "MCOM", pinStatus: "unknown" });
    expect(calls.map((c) => c.operation).sort()).toEqual(["getBalance", "getMobileAccountStatus"]);
    expect(calls[0].body).toContain("<msisdn>24106123458</msisdn>");
  });

  it("ne fabrique pas d’historique : sans base, la liste live est vide", async () => {
    stubOperator({});
    expect(await getTransactions(CUSTOMER)).toEqual({ items: [], simulated: false });
  });

  it("transfère en deux temps : push USSD vers le client puis transfert Flooz vers le bénéficiaire", async () => {
    const { calls } = stubOperator({ Push: RESPONSES.pushOk, transferFlooz: RESPONSES.transferOk });
    const receipt = await initiateTransfer(CUSTOMER, { recipient: RECIPIENT, amount: 5_000, idempotencyKey: "idem-transfer-0001", channel: "app", confirmationToken: "confirmed" });

    expect(calls.map((c) => c.operation)).toEqual(["Push", "transferFlooz"]);
    expect(calls[0].body).toContain("<msisdn>24106123458</msisdn>");
    expect(calls[0].body).toContain("<amount>5000</amount>");
    expect(calls[0].body).toContain("<externaldata1>idem-transfer-0001</externaldata1>");
    expect(calls[1].body).toContain("<destination>24106555112</destination>");
    expect(calls[1].body).toContain("<referenceid>idem-transfer-0001</referenceid>");
    expect(calls[1].body).toContain("push:PUSH-1");
    expect(receipt).toMatchObject({ status: "completed", reference: "FLZ-9", amount: 5_000, recipient: RECIPIENT, simulated: false });
  });

  it("laisse un push en attente sans remettre les fonds", async () => {
    const { calls } = stubOperator({ Push: RESPONSES.pushPending, transferFlooz: RESPONSES.transferOk });
    const receipt = await initiateTransfer(CUSTOMER, { recipient: RECIPIENT, amount: 5_000, idempotencyKey: "idem-transfer-0002", channel: "chat", confirmationToken: "confirmed" });
    expect(calls.map((c) => c.operation)).toEqual(["Push"]);
    expect(receipt.status).toBe("processing");
    expect(receipt.reference).toBe("idem-transfer-0002");
    expect(receipt.operatorMessage).toMatch(/attente/i);
  });

  it("signale un rapprochement quand la remise échoue après un débit confirmé", async () => {
    stubOperator({ Push: RESPONSES.pushOk, transferFlooz: RESPONSES.transferRefused });
    await expect(
      initiateTransfer(CUSTOMER, { recipient: RECIPIENT, amount: 5_000, idempotencyKey: "idem-transfer-0003", channel: "app", confirmationToken: "confirmed" }),
    ).rejects.toThrow(/PUSH-1[\s\S]*rapprochement/);
  });

  it("encaisse une facture par un seul push portant facturier et référence", async () => {
    const { calls } = stubOperator({ Push: RESPONSES.pushOk });
    const receipt = await payBill(CUSTOMER, { provider: "SEEG", reference: "SEEG-9912", amount: 15_000, confirmationToken: "confirmed", idempotencyKey: "idem-bill-0001" });
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toContain("<externaldata1>SEEG</externaldata1>");
    expect(calls[0].body).toContain("<externaldata2>SEEG-9912</externaldata2>");
    expect(receipt).toMatchObject({ status: "completed", reference: "PUSH-1", provider: "SEEG", simulated: false });
  });

  it("recharge du crédit après le débit du client", async () => {
    const { calls } = stubOperator({ Push: RESPONSES.pushOk, airtimetrans: RESPONSES.airtimeOk });
    const receipt = await purchaseAirtime(CUSTOMER, { recipient: RECIPIENT, amount: 2_000, confirmationToken: "confirmed", idempotencyKey: "idem-air-0001" });
    expect(calls.map((c) => c.operation)).toEqual(["Push", "airtimetrans"]);
    expect(calls[1].body).toContain("<destination>24106555112</destination>");
    expect(receipt).toMatchObject({ status: "completed", reference: "AIR-7", operatorMessage: "Vous avez recharge 2000.00 FCFA." });
  });

  it("refuse le retrait en agence, absent du contrat marchand", async () => {
    stubOperator({});
    await expect(
      cashOut(CUSTOMER, { agencyId: "M001", amount: 20_000, confirmationToken: "confirmed", idempotencyKey: "idem-cash-0001" }),
    ).rejects.toMatchObject({ status: 501 });
  });

  it("crédite un client par cash-in depuis le compte marchand", async () => {
    const { calls } = stubOperator({ cashintrans: RESPONSES.cashInOk });
    const receipt = await creditCustomer(CUSTOMER, { amount: 500, idempotencyKey: "idem-dep-0001", remarks: "Geste commercial" });
    expect(calls[0].body).toContain("<destination>24106123458</destination>");
    expect(calls[0].body).toContain("<remarks>Geste commercial</remarks>");
    expect(receipt).toMatchObject({ status: "completed", reference: "DEP-3", amount: 500, simulated: false });
  });

  it("interroge le statut d’une transaction et traduit l’absence en 404", async () => {
    stubOperator({ getTransactionStatus: [RESPONSES.statusOk, RESPONSES.statusPending, RESPONSES.statusMissing] });
    expect(await getTransactionStatus(CUSTOMER, "PUSH-1")).toMatchObject({ reference: "PUSH-1", status: "completed", code: 0, simulated: false });
    expect(await getTransactionStatus(CUSTOMER, "PUSH-2")).toMatchObject({ status: "processing", code: 100 });
    await expect(getTransactionStatus(CUSTOMER, "PUSH-3")).rejects.toMatchObject({ status: 404 });
  });

  it("restitue les informations KYC de l’abonné", async () => {
    stubOperator({ getMobileAccountStatus: RESPONSES.mobile });
    expect(await getSubscriberStatus(CUSTOMER)).toMatchObject({
      phone: CUSTOMER,
      msisdn: "24106123458",
      displayName: "JEAN DIREL",
      accountType: "MCOM",
      subscriberStatus: "ACTIVE",
      city: "LIBREVILLE",
      simulated: false,
    });
  });

  it("diagnostique avec l’opérateur sans inventer l’état du PIN", async () => {
    stubOperator({ getMobileAccountStatus: RESPONSES.mobile, getBalance: RESPONSES.balance, getTransactionStatus: RESPONSES.statusPending });
    const pin = await runDiagnostic(CUSTOMER, "PIN_LOCKED");
    expect(pin.simulated).toBe(false);
    expect(pin.requiresAgent).toBe(true);
    expect(pin.checks.find((c) => c.label.includes("PIN"))?.status).toBe("unavailable");
    const sim = await runDiagnostic(CUSTOMER, "SIM_ISSUE");
    expect(sim.status).toBe("healthy");
    const pending = await runDiagnostic(CUSTOMER, "TRANSFER_PENDING", "PUSH-2");
    expect(pending.status).toBe("monitoring");
    const balance = await runDiagnostic(CUSTOMER, "BALANCE_MISMATCH");
    expect(balance.recommendation).toContain("382 222 FCFA");
  });
});

describe("Moov Money en mode démonstration : nouveaux services", () => {
  beforeEach(() => {
    delete process.env.MOOV_MONEY_USERNAME;
    process.env.MOOV_SANDBOX = "1";
    resetMoovMerchantClient();
  });

  it("retrouve le statut d’un mouvement simulé par sa référence", async () => {
    const receipt = await creditCustomer(CUSTOMER, { amount: 1_000, idempotencyKey: `idem-dep-${Math.random().toString(36).slice(2, 10)}` });
    expect(receipt.simulated).toBe(true);
    expect(await getTransactionStatus(CUSTOMER, receipt.reference)).toMatchObject({ status: "completed", simulated: true });
    await expect(getTransactionStatus(CUSTOMER, "inconnue")).rejects.toMatchObject({ status: 404 });
  });

  it("crédite le destinataire titulaire d’un compte de démonstration, une seule fois", async () => {
    const JEAN = "06123456";
    const key = `idem-p2p-${Math.random().toString(36).slice(2, 10)}`;
    const before = (await getBalance(JEAN)).available;
    const receipt = await initiateTransfer(CUSTOMER, { recipient: JEAN, amount: 2_500, idempotencyKey: key, channel: "chat", confirmationToken: "jeton" });
    await initiateTransfer(CUSTOMER, { recipient: JEAN, amount: 2_500, idempotencyKey: key, channel: "chat", confirmationToken: "jeton" });
    expect((await getBalance(JEAN)).available).toBe(before + 2_500);
    const credit = (await getTransactions(JEAN)).items.find((m) => m.reference === `${receipt.reference}-R`);
    expect(credit).toMatchObject({ direction: "CREDIT", amount: 2_500, label: "Reçu de Xavier Ondo" });
  });

  it("inscrit l’opération confirmée dans les dossiers ouverts du client (vue conseiller)", async () => {
    const { getTicket } = await import("../lib/server/ticketing");
    const JEAN = "06123456";
    const receipt = await initiateTransfer(JEAN, { recipient: "06555113", amount: 1_500, idempotencyKey: `idem-dossier-${Math.random().toString(36).slice(2, 10)}`, channel: "chat", confirmationToken: "jeton" });
    const ticket = await getTicket("MV-2026-10482", JEAN);
    const note = ticket.events.at(-1)?.note ?? "";
    expect(note).toContain("Opération confirmée : Transfert vers Maman");
    expect(note).toContain(receipt.reference);
  });

  it("nomme le bénéficiaire du répertoire et le forfait data", async () => {
    const transfer = await initiateTransfer(CUSTOMER, { recipient: "06555113", amount: 1_000, idempotencyKey: `idem-maman-${Math.random().toString(36).slice(2, 10)}`, channel: "chat", confirmationToken: "jeton" });
    const data = await purchaseAirtime(CUSTOMER, { recipient: "06555114", amount: 2_000, product: "pass-data", idempotencyKey: `idem-data-${Math.random().toString(36).slice(2, 10)}`, confirmationToken: "jeton" });
    const items = (await getTransactions(CUSTOMER)).items;
    expect(items.find((m) => m.reference === transfer.reference)?.label).toBe("Transfert vers Maman");
    expect(items.find((m) => m.reference === data.reference)?.label).toBe("Forfait data Obone");
  });

  it("décrit l’abonné à partir du jeu de données", async () => {
    const subscriber = await getSubscriberStatus(CUSTOMER);
    expect(subscriber.simulated).toBe(true);
    expect(subscriber.msisdn).toBe("24106123458");
    expect(subscriber.subscriberStatus).toBeTruthy();
  });
});
