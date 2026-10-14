import { test } from "node:test";
import assert from "node:assert/strict";
import {
  confirmationContext,
  isGabonPhone,
  newIdempotencyKey,
  normalizePhone,
  operationFromPending,
  operationRequest,
  parseAmount,
} from "../src/lib/operations.ts";

test("numéros gabonais normalisés comme le web (indicatif 241 retiré, zéro ajouté)", () => {
  assert.equal(normalizePhone("+241 06 12 34 56"), "06123456");
  assert.equal(normalizePhone("6123456"), "6123456");
  assert.equal(normalizePhone("66123456"), "066123456");
  assert.ok(isGabonPhone("06 12 34 56"));
  assert.ok(!isGabonPhone("0812"));
});

test("montant : entier, positif, au plus 5 000 000 FCFA", () => {
  assert.equal(parseAmount("25 000"), 25000);
  assert.equal(parseAmount("0"), null);
  assert.equal(parseAmount("12,5"), null);
  assert.equal(parseAmount("6000000"), null);
});

test("le contexte de confirmation reprend exactement l'opération (sinon refus du serveur)", () => {
  assert.deepEqual(confirmationContext({ type: "transfer", amount: 5000, recipient: "06123457" }), {
    type: "transfer",
    amount: 5000,
    recipient: "06123457",
  });
  assert.deepEqual(confirmationContext({ type: "bill", amount: 15000, provider: "Canal+", reference: "ABC123" }), {
    type: "bill",
    amount: 15000,
    provider: "Canal+",
    reference: "ABC123",
  });
});

test("chaque opération part vers sa route, avec jeton et clé d'idempotence", () => {
  const transfer = operationRequest({ type: "transfer", amount: 5000, recipient: "06123457" }, "jeton", "cle-12345678");
  assert.equal(transfer.path, "/api/moov-money/transactions");
  assert.deepEqual(transfer.body, { amount: 5000, confirmationToken: "jeton", idempotencyKey: "cle-12345678", recipient: "06123457", channel: "app" });
  assert.equal(operationRequest({ type: "airtime", amount: 1000, recipient: "06123457" }, "j", "k").path, "/api/moov-money/airtime");
  assert.equal(operationRequest({ type: "bill", amount: 1000, provider: "SEEG", reference: "REF1" }, "j", "k").path, "/api/moov-money/bills");
  assert.equal(operationRequest({ type: "cash_out", amount: 1000, agencyId: "M001" }, "j", "k").path, "/api/moov-money/cash-out");
});

test("proposition d'Ayem : même lecture que le pavé *555# du web", () => {
  const bill = operationFromPending({ type: "bill", amount: 12000, label: "Facture SEEG" });
  assert.deepEqual(bill, { type: "bill", amount: 12000, provider: "SEEG", reference: "DEMO-12000", label: "Facture SEEG" });
  const transfer = operationFromPending({ type: "transfer", amount: "3000", recipient: "+241 06123457", recipientName: "Papa" });
  assert.equal(transfer?.type, "transfer");
  assert.equal(transfer && "recipient" in transfer ? transfer.recipient : "", "06123457");
  assert.equal(operationFromPending({ kind: "escalate" }), null);
  assert.equal(operationFromPending({ type: "transfer", amount: 0 }), null);
});

test("clé d'idempotence acceptée par le serveur (8 à 128 caractères)", () => {
  const key = newIdempotencyKey();
  assert.ok(key.length >= 8 && key.length <= 128);
  assert.notEqual(key, newIdempotencyKey());
});
