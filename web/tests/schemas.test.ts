import { describe, expect, it } from "vitest";
import { gabonPhone, xafAmount } from "../lib/schemas/common";
import { billSchema, transferSchema } from "../lib/schemas/payments";
import { createTicketSchema } from "../lib/schemas/support";
import { kycActionLabel, submitKycSchema } from "../lib/schemas/identity";
import { updateProfileSchema } from "../lib/schemas/account";

describe("validation des entrées de domaine", () => {
  it("normalise les numéros gabonais quel que soit le format saisi", () => {
    expect(gabonPhone.parse("06 12 34 56")).toBe("06123456");
    expect(gabonPhone.parse("+241 06123456")).toBe("06123456");
    expect(gabonPhone.parse("24106123456")).toBe("06123456");
  });

  it("rejette un numéro hors plan de numérotation", () => {
    expect(() => gabonPhone.parse("09123456")).toThrow();
  });

  it("refuse les montants nuls, négatifs ou hors plafond", () => {
    expect(xafAmount.parse("5000")).toBe(5000);
    expect(() => xafAmount.parse(0)).toThrow();
    expect(() => xafAmount.parse(-1000)).toThrow();
    expect(() => xafAmount.parse(6_000_000)).toThrow();
  });

  it("exige une clé d’idempotence sur un transfert", () => {
    expect(() => transferSchema.parse({ recipient: "06123456", amount: 1000 })).toThrow();
    const parsed = transferSchema.parse({ recipient: "06 12 34 56", amount: "1000", idempotencyKey: "a".repeat(16) });
    expect(parsed).toMatchObject({ recipient: "06123456", amount: 1000 });
  });

  it("n’accepte qu’un facturier référencé", () => {
    expect(() => billSchema.parse({ provider: "Inconnu", reference: "44108827", amount: 5000, idempotencyKey: "a".repeat(16) })).toThrow();
    expect(billSchema.parse({ provider: "SEEG", reference: "44108827", amount: 5000, idempotencyKey: "a".repeat(16) }).provider).toBe("SEEG");
  });

  it("impose une description exploitable pour une réclamation", () => {
    expect(() => createTicketSchema.parse({ category: "pin", description: "bloqué" })).toThrow();
    expect(createTicketSchema.parse({ category: "pin", description: "Mon code PIN est verrouillé depuis hier soir." }).category).toBe("pin");
  });

  it("exige l’empreinte OCR avant de soumettre un dossier d’identité", () => {
    const base = { documentType: "CNI", identityFileName: "cni.jpg", addressFileName: "facture.pdf" };
    expect(() => submitKycSchema.parse(base)).toThrow();
    expect(submitKycSchema.parse({ ...base, sha256: "abc123" }).documentType).toBe("CNI");
  });

  it("propose toujours une action KYC visible, quel que soit le statut du dossier", () => {
    expect(kycActionLabel("APPROVED")).toBe("Mettre à jour mon document d’identité");
    expect(kycActionLabel("REJECTED")).toBe("Déposer un nouveau dossier");
    expect(kycActionLabel("ACTION_REQUIRED")).toBe("Déposer un nouveau dossier");
    expect(kycActionLabel("PENDING_REVIEW")).toBe("Ajouter / Vérifier un document");
    expect(kycActionLabel("OCR_COMPLETE")).toBe("Ajouter / Vérifier un document");
    expect(kycActionLabel("DRAFT")).toBe("Ajouter / Vérifier un document");
  });

  it("autorise le français, l’anglais et le fang", () => {
    expect(updateProfileSchema.parse({ locale: "fang" })).toMatchObject({ locale: "fang" });
    expect(updateProfileSchema.parse({ locale: "en", preferredChannel: "text" })).toMatchObject({ locale: "en", preferredChannel: "text" });
  });
});
