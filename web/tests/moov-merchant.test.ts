import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assertMerchantSuccess,
  buildAirtimeRequest,
  buildCashInRequest,
  buildGetBalanceRequest,
  buildGetMobileStatusRequest,
  buildMerchantToken,
  buildPushTransactionRequest,
  buildPushWithPendingRequest,
  buildTransactionStatusRequest,
  buildTransferFloozRequest,
  describeMoovStatus,
  isBusinessRefusal,
  MOOV_MERCHANT_DEFAULT_ENCRYPTION_KEY,
  MOOV_MERCHANT_PRODUCTION_URL,
  MOOV_MERCHANT_SANDBOX_URL,
  MoovMerchantClient,
  MoovMerchantConfigError,
  MoovMerchantError,
  MoovMerchantResponse,
  MoovMerchantStatusError,
  moovStatusLabel,
  moovStatusLongDescription,
  parseSoapFault,
  parseSoapPayload,
  resolveMerchantConfig,
  toMsisdn,
} from "../lib/server/moov-merchant";

/* Fixtures reprises des tests du SDK PHP de référence. */
function envelope(body: string) {
  return `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${body}</soap:Body></soap:Envelope>`;
}

const FIXTURES = {
  push: envelope(`<ns2:Push xmlns:ns2="http://api.merchant.tlc.com/"><result><description>description</description><referenceid>12345678</referenceid><status>111</status><transid>tag</transid></result></ns2:Push>`),
  pushPendingSuccess: envelope(`<ns2:PushWithPendingResponse xmlns:ns2="http://api.merchant.tlc.com/"><result><description>description</description><referenceid>12345678</referenceid><status>0</status><transid>tag</transid></result></ns2:PushWithPendingResponse>`),
  pushPending: envelope(`<ns2:PushWithPendingResponse xmlns:ns2="http://api.merchant.tlc.com/"><result><description>pending</description><status>100</status></result></ns2:PushWithPendingResponse>`),
  status: envelope(`<ns2:getTransactionStatusResponse xmlns:ns2="http://api.merchant.tlc.com/"><response><description>SUCCESS</description><referenceid>12345678</referenceid><status>0</status></response></ns2:getTransactionStatusResponse>`),
  balance: envelope(`<ns2:getBalanceResponse xmlns:ns2="http://api.merchant.tlc.com/"><return><balance>382222</balance><message>message</message><status>0</status></return></ns2:getBalanceResponse>`),
  transfer: envelope(`<ns2:transferFloozResponse xmlns:ns2="http://api.merchant.tlc.com/"><return><transactionid>1234567890</transactionid><status>0</status><message>message</message><referenceid>920190616000000</referenceid><senderkeycost/><senderbonus/><senderbalancebefore>16819</senderbalancebefore><senderbalanceafter>16809</senderbalanceafter></return></ns2:transferFloozResponse>`),
  mobile: envelope(`<ns2:getMobileAccountStatusResponse xmlns:ns2="http://api.merchant.tlc.com/"><return><accounttype>MCOM</accounttype><allowedtransfer>0</allowedtransfer><city>COTONOU</city><dateofbirth>1987-11-01 00:00:00.0</dateofbirth><firstname>REUGIE</firstname><lastname>ARIZALA</lastname><message>SUCCESS</message><msisdn>22994512412</msisdn><region>ATLANTIQUE</region><secondname></secondname><status>0</status><street>ST JEAN I (MINFFONGOU)</street><subscriberstatus>ACTIVE</subscriberstatus></return></ns2:getMobileAccountStatusResponse>`),
  cashIn: envelope(`<ns2:cashintransResponse xmlns:ns2="http://api.merchant.tlc.com/"><return><message>Vous avez envoye 500F.</message><referenceid>1000000000000</referenceid><status>0</status><transid>020190628000017</transid></return></ns2:cashintransResponse>`),
  airtime: envelope(`<ns2:airtimetransResponse xmlns:ns2="http://api.merchant.tlc.com/"><return><message>Vous avez recharge 200.00 FCFA.</message><referenceid>120000000</referenceid><status>0</status><transid>020190628000024</transid></return></ns2:airtimetransResponse>`),
  fault: envelope(`<soap:Fault><faultcode>soap:Server</faultcode><faultstring>For input string</faultstring><detail><ns1:Exception xmlns:ns1="http://api.merchant.tlc.com/"/></detail></soap:Fault>`),
  emptyFault: envelope(`<soap:Fault></soap:Fault>`),
  emptyReturn: envelope(`<ns2:PushWithPendingResponse xmlns:ns2="http://api.merchant.tlc.com/"><return></return></ns2:PushWithPendingResponse>`),
  html: `<html><head><title>Error</title></head><body>HTTP method POST is not supported by this URL</body></html>`,
};

const CONFIG = { username: "username", password: "password", baseUrl: "http://localhost:8080" };

function fetchReturning(...responses: Array<{ status?: number; body: string }>) {
  const calls: Array<{ url: string; body: string; headers: Record<string, string> }> = [];
  const impl = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, body: String(init.body), headers: init.headers as Record<string, string> });
    const next = responses.shift() ?? { status: 500, body: "" };
    return new Response(next.body, { status: next.status ?? 200, headers: { "Content-Type": "text/xml" } });
  });
  return { impl, calls };
}

describe("jeton d'authentification", () => {
  it("reproduit le jeton attendu par le SDK de référence", () => {
    expect(buildMerchantToken("username", "password", MOOV_MERCHANT_DEFAULT_ENCRYPTION_KEY)).toBe("hnTyz1stTsRO8PxwCssFHwwUakVCzRFeJ4Ms/F9cem0=");
  });

  it("refuse une clé dont la longueur n'est pas 128, 192 ou 256 bits", () => {
    expect(() => buildMerchantToken("username", "password", "encryption_key")).toThrow(MoovMerchantConfigError);
  });
});

describe("configuration", () => {
  const KEYS = ["MOOV_MONEY_USERNAME", "MOOV_MONEY_PASSWORD", "MOOV_MONEY_API_URL", "MOOV_MONEY_ENV", "MOOV_MONEY_TIMEOUT_SECONDS", "MOOV_MONEY_ENCRYPTION_KEY", "MOOV_MONEY_MSISDN_PREFIX"];
  let snapshot: Record<string, string | undefined>;
  beforeEach(() => {
    snapshot = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
    KEYS.forEach((key) => delete process.env[key]);
  });
  afterEach(() => {
    KEYS.forEach((key) => {
      if (snapshot[key] === undefined) delete process.env[key];
      else process.env[key] = snapshot[key];
    });
  });

  it("exige identifiants et URL", () => {
    expect(() => resolveMerchantConfig()).toThrow(MoovMerchantConfigError);
    process.env.MOOV_MONEY_USERNAME = "u";
    process.env.MOOV_MONEY_PASSWORD = "p";
    const config = resolveMerchantConfig();
    expect(config.baseUrl).toBe(MOOV_MERCHANT_SANDBOX_URL);
    expect(config.environment).toBe("sandbox");
    expect(config.timeoutMs).toBe(60_000);
  });

  it("bascule l'URL par défaut en production et respecte une URL explicite", () => {
    process.env.MOOV_MONEY_USERNAME = "u";
    process.env.MOOV_MONEY_PASSWORD = "p";
    process.env.MOOV_MONEY_ENV = "production";
    expect(resolveMerchantConfig().baseUrl).toBe(MOOV_MERCHANT_PRODUCTION_URL);
    process.env.MOOV_MONEY_API_URL = "https://api.moov.example/UssdPush?wsdl";
    process.env.MOOV_MONEY_TIMEOUT_SECONDS = "12";
    const config = resolveMerchantConfig();
    expect(config.baseUrl).toBe("https://api.moov.example/UssdPush?wsdl");
    expect(config.timeoutMs).toBe(12_000);
  });

  it("forme le MSISDN selon la convention du jeu de données", () => {
    expect(toMsisdn("06 12 34 56")).toBe("24106123456");
    expect(toMsisdn("+241 06 12 34 56")).toBe("24106123456");
    expect(toMsisdn("24106123456")).toBe("24106123456");
    expect(toMsisdn("")).toBe("");
  });
});

describe("construction des requêtes SOAP", () => {
  it("Push et PushWithPending portent les sept champs dans l'ordre du SDK", () => {
    const push = buildPushTransactionRequest({ token: "token", msisdn: "97889900", amount: 2000, message: "message" });
    expect(push).toContain('xmlns:api="http://api.merchant.tlc.com/"');
    expect(push).toContain("<api:Push><token>token</token><msisdn>97889900</msisdn><message>message</message><amount>2000</amount><externaldata1></externaldata1><externaldata2></externaldata2><fee>0</fee></api:Push>");
    const pending = buildPushWithPendingRequest({ token: "token", msisdn: "97889900", amount: 2000, message: "message", data1: "Order_1234", fee: 50 });
    expect(pending).toContain("<api:PushWithPending>");
    expect(pending).toContain("<externaldata1>Order_1234</externaldata1>");
    expect(pending).toContain("<fee>50</fee>");
  });

  it("échappe les valeurs pour ne jamais casser l'enveloppe", () => {
    const body = buildPushTransactionRequest({ token: "t", msisdn: "1", amount: 1, message: `Facture <SEEG> & "Cie"` });
    expect(body).toContain("<message>Facture &lt;SEEG&gt; &amp; &quot;Cie&quot;</message>");
  });

  it("construit statut, solde et KYC avec le bloc <request>", () => {
    expect(buildTransactionStatusRequest("token", "reference")).toContain("<api:getTransactionStatus><token>token</token><request><transid>reference</transid></request></api:getTransactionStatus>");
    expect(buildGetBalanceRequest("token", "64006433")).toContain("<api:getBalance><token>token</token><request><msisdn>64006433</msisdn></request></api:getBalance>");
    expect(buildGetMobileStatusRequest("token", "64006433")).toContain("<api:getMobileAccountStatus><token>token</token><request><msisdn>64006433</msisdn></request></api:getMobileAccountStatus>");
  });

  it("construit transferFlooz avec le portefeuille 0 par défaut", () => {
    expect(buildTransferFloozRequest({ token: "token", destination: "64006433", amount: 2000, referenceId: "reference" })).toContain(
      "<api:transferFlooz><token>token</token><request><destination>64006433</destination><amount>2000</amount><referenceid>reference</referenceid><walletid>0</walletid><extendeddata></extendeddata></request></api:transferFlooz>",
    );
  });

  it("construit cash-in et airtime avec montant, destination, référence et remarques", () => {
    const expected = "<token>token</token><request><amount>2000</amount><destination>64006433</destination><referenceid>reference</referenceid><remarks>data</remarks></request>";
    expect(buildCashInRequest({ token: "token", destination: "64006433", amount: 2000, referenceId: "reference", remarks: "data" })).toContain(`<api:cashintrans>${expected}</api:cashintrans>`);
    expect(buildAirtimeRequest({ token: "token", destination: "64006433", amount: 2000, referenceId: "reference", remarks: "data" })).toContain(`<api:airtimetrans>${expected}</api:airtimetrans>`);
  });
});

describe("lecture des réponses SOAP", () => {
  it("lit le bloc de retour quel que soit son nom (result, response, return)", () => {
    const push = parseSoapPayload(FIXTURES.push);
    expect(push.operation).toBe("Push");
    expect(push.data).toEqual({ description: "description", referenceid: "12345678", status: "111", transid: "tag" });
    expect(parseSoapPayload(FIXTURES.status).data.referenceid).toBe("12345678");
    expect(parseSoapPayload(FIXTURES.balance).data.balance).toBe("382222");
  });

  it("rend un dictionnaire vide pour un retour vide et des chaînes vides pour les balises auto-fermantes", () => {
    expect(parseSoapPayload(FIXTURES.emptyReturn).data).toEqual({});
    const transfer = parseSoapPayload(FIXTURES.transfer).data;
    expect(transfer.senderkeycost).toBe("");
    expect(transfer.senderbalanceafter).toBe("16809");
  });

  it("lit une faute SOAP et retombe sur des valeurs par défaut hors SOAP", () => {
    expect(parseSoapFault(FIXTURES.fault)).toEqual({ code: "soap:Server", message: "For input string" });
    expect(parseSoapFault(FIXTURES.emptyFault).code).toBe("Error");
    expect(parseSoapFault(FIXTURES.html).code).toBe("Error");
    expect(() => parseSoapPayload(FIXTURES.fault)).toThrow(/soap:Server/);
    expect(() => parseSoapPayload(FIXTURES.html)).toThrow();
  });

  it("expose les accesseurs de MoovMoneyApiResponse", () => {
    const pending = new MoovMerchantResponse("PushWithPendingResponse", parseSoapPayload(FIXTURES.pushPending).data);
    expect(pending.statusCode).toBe(100);
    expect(pending.isPending).toBe(true);
    expect(pending.isSuccess).toBe(false);
    expect(pending.referenceId).toBeNull();
    expect(pending.transactionData).toBeNull();
    expect(pending.longDescription).toBe("In pending state");
    expect(pending.label).toMatch(/attente/i);
  });
});

describe("codes de statut", () => {
  it("connaît les codes documentés et signale les inconnus", () => {
    expect(moovStatusLongDescription(0)).toBe("Transaction Completed");
    expect(moovStatusLongDescription("100")).toBe("In pending state");
    expect(moovStatusLongDescription(12345)).toBe("");
    expect(describeMoovStatus(555)?.label).toMatch(/inscrit/);
    expect(moovStatusLabel(8)).toMatch(/insuffisant/i);
    expect(moovStatusLabel(4242)).toMatch(/inconnu/);
  });

  it("distingue refus métier et panne opérateur", () => {
    expect(isBusinessRefusal(8)).toBe(true);
    expect(isBusinessRefusal(0)).toBe(false);
    expect(isBusinessRefusal(100)).toBe(false);
    expect(isBusinessRefusal(99)).toBe(false);
    expect(isBusinessRefusal(98)).toBe(false);
  });
});

describe("client API marchand", () => {
  it("envoie une transaction push puis remonte une faute serveur en erreur", async () => {
    const { impl, calls } = fetchReturning({ body: FIXTURES.push }, { status: 400, body: FIXTURES.fault });
    const client = new MoovMerchantClient(CONFIG, impl);

    const response = await client.pushTransaction({ msisdn: "90457142", amount: 2000, message: "message" });
    expect(response.statusCode).toBe(111);
    expect(response.description).toBe("description");
    expect(response.referenceId).toBe("12345678");
    expect(response.transactionData).toBe("tag");
    expect(calls[0].url).toBe("http://localhost:8080");
    expect(calls[0].headers["Content-Type"]).toContain("application/soap+xml");
    expect(calls[0].body).toContain("<token>hnTyz1stTsRO8PxwCssFHwwUakVCzRFeJ4Ms/F9cem0=</token>");

    await expect(client.pushTransaction({ msisdn: "90457142", amount: 2000, message: "message" })).rejects.toMatchObject({
      name: "MoovMerchantError",
      status: 400,
      message: '[soap:Server] : For input string',
    });
  });

  it("gère le push en attente : succès puis état 100 sans référence", async () => {
    const { impl } = fetchReturning({ body: FIXTURES.pushPendingSuccess }, { body: FIXTURES.pushPending });
    const client = new MoovMerchantClient(CONFIG, impl);
    const ok = await client.pushWithPendingTransaction({ msisdn: "90457142", amount: 2000, message: "message" });
    expect(ok.isSuccess).toBe(true);
    expect(ok.referenceId).toBe("12345678");
    const pending = await client.pushWithPendingTransaction({ msisdn: "90457142", amount: 2000, message: "message" });
    expect(pending.isPending).toBe(true);
    expect(pending.description).toBe("pending");
    expect(pending.longDescription).toBe("In pending state");
  });

  it("vérifie le statut d'une transaction", async () => {
    const { impl, calls } = fetchReturning({ body: FIXTURES.status });
    const response = await new MoovMerchantClient(CONFIG, impl).getTransactionStatus("12345678");
    expect(response.isSuccess).toBe(true);
    expect(response.description).toBe("SUCCESS");
    expect(calls[0].body).toContain("<transid>12345678</transid>");
  });

  it("lit le solde d'un abonné", async () => {
    const { impl } = fetchReturning({ body: FIXTURES.balance });
    const response = await new MoovMerchantClient(CONFIG, impl).getBalance("98239988");
    expect(response.message).toBe("message");
    expect(response.balance()).toBe(382222);
  });

  it("effectue un transfert Flooz et expose ses champs", async () => {
    const { impl } = fetchReturning({ body: FIXTURES.transfer });
    const response = await new MoovMerchantClient(CONFIG, impl).transferFlooz({ destination: "98239988", amount: 1200, referenceId: "reference" });
    expect(response.isSuccess).toBe(true);
    expect(response.transferFlooz()).toEqual({ transactionId: "1234567890", senderKeyCost: 0, senderBonus: 0, senderBalanceBefore: 16819, senderBalanceAfter: 16809 });
  });

  it("récupère le statut mobile et les informations KYC", async () => {
    const { impl } = fetchReturning({ body: FIXTURES.mobile });
    const response = await new MoovMerchantClient(CONFIG, impl).getMobileStatus("98239988");
    expect(response.message).toBe("SUCCESS");
    expect(response.mobileStatus()).toEqual({
      accountType: "MCOM",
      allowedTransfer: 0,
      city: "COTONOU",
      dateOfBirth: "1987-11-01 00:00:00.0",
      firstName: "REUGIE",
      lastName: "ARIZALA",
      secondName: "",
      msisdn: "22994512412",
      region: "ATLANTIQUE",
      street: "ST JEAN I (MINFFONGOU)",
      subscriberStatus: "ACTIVE",
    });
  });

  it("effectue un cash-in et un rechargement airtime", async () => {
    const { impl } = fetchReturning({ body: FIXTURES.cashIn }, { body: FIXTURES.airtime });
    const client = new MoovMerchantClient(CONFIG, impl);
    const cashIn = await client.cashIn({ destination: "98239988", amount: 2000, referenceId: "10000000", remarks: "other" });
    expect(cashIn.message).toBe("Vous avez envoye 500F.");
    expect(cashIn.referenceId).toBe("1000000000000");
    expect(cashIn.transactionData).toBe("020190628000017");
    const airtime = await client.airTime({ destination: "98239988", amount: 200, referenceId: "10000000", remarks: "other" });
    expect(airtime.message).toBe("Vous avez recharge 200.00 FCFA.");
    expect(airtime.referenceId).toBe("120000000");
    expect(airtime.transactionData).toBe("020190628000024");
  });

  it("refuse un montant non entier ou nul avant tout appel réseau", async () => {
    const { impl } = fetchReturning();
    const client = new MoovMerchantClient(CONFIG, impl);
    await expect(client.cashIn({ destination: "1", amount: 0, referenceId: "r" })).rejects.toBeInstanceOf(MoovMerchantConfigError);
    await expect(client.airTime({ destination: "1", amount: 12.5, referenceId: "r" })).rejects.toBeInstanceOf(MoovMerchantConfigError);
    expect(impl).not.toHaveBeenCalled();
  });

  it("transforme une réponse HTML ou une coupure réseau en erreur d'intégration", async () => {
    const { impl } = fetchReturning({ status: 200, body: FIXTURES.html });
    await expect(new MoovMerchantClient(CONFIG, impl).getBalance("1")).rejects.toBeInstanceOf(MoovMerchantError);
    const failing = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(new MoovMerchantClient(CONFIG, failing).getBalance("1")).rejects.toMatchObject({ status: 502 });
  });

  it("assertMerchantSuccess distingue succès, attente et refus", () => {
    const ok = new MoovMerchantResponse("x", { status: "0" });
    const pending = new MoovMerchantResponse("x", { status: "100" });
    const refused = new MoovMerchantResponse("x", { status: "8" });
    const broken = new MoovMerchantResponse("x", { status: "99" });
    expect(assertMerchantSuccess(ok)).toBe(ok);
    expect(() => assertMerchantSuccess(pending)).toThrow(MoovMerchantStatusError);
    expect(assertMerchantSuccess(pending, { allowPending: true })).toBe(pending);
    try {
      assertMerchantSuccess(refused);
    } catch (error) {
      expect(error).toBeInstanceOf(MoovMerchantStatusError);
      expect((error as MoovMerchantStatusError).status).toBe(422);
      expect((error as MoovMerchantStatusError).code).toBe(8);
    }
    expect(() => assertMerchantSuccess(broken)).toThrow(expect.objectContaining({ status: 502 }));
  });
});
