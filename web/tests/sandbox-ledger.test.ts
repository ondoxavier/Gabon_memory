import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { SANDBOX_DATASET, sandboxAccountSeed } from "../lib/sandbox-dataset";
import { applyMovement, listMovements, readWallet, SandboxAccountError, sandboxReference } from "../lib/server/sandbox/ledger";

const CUSTOMER = "06123456";

beforeEach(() => {
  delete process.env.DATABASE_URL;
});

describe("jeu de données du mode démonstration", () => {
  it("expose quatre comptes cohérents avec les identifiants documentés", () => {
    expect(SANDBOX_DATASET.accounts.map((account) => account.phone)).toEqual(["06123456", "06123457", "06123458", "06123459"]);
    expect(SANDBOX_DATASET.demoOtp).toBe("241897653");
  });

  it("répartit les rôles : deux clients, un administrateur, une conseillère de démonstration", () => {
    const roles = Object.fromEntries(SANDBOX_DATASET.accounts.map((account) => [account.id, account.role]));
    expect(roles).toEqual({
      "user-jean-direl": "CUSTOMER",
      "user-christian-beyeme": "ADMIN",
      "user-xavier-ondo": "CUSTOMER",
      "user-conseiller-demo": "AGENT",
    });
    expect(sandboxAccountSeed("06123459")?.displayName).toBe("Conseillère Moov Money (démo)");
  });

  it("retrouve un compte par identifiant, numéro local ou format international", () => {
    expect(sandboxAccountSeed("user-jean-direl")?.phone).toBe("06123456");
    expect(sandboxAccountSeed("+24106123457")?.displayName).toBe("Christian BEYEME");
    expect(sandboxAccountSeed("07999999")).toBeUndefined();
  });

  it("reste synchronisé avec la source unique à la racine du dépôt", () => {
    // web/ et api/ sont déployés depuis leur propre sous-dossier et embarquent
    // donc une copie. Une divergence ferait annoncer à l'assistant un solde
    // différent de celui affiché à l'écran.
    const root = resolve(__dirname, "../../data/sandbox/accounts.json");
    if (!existsSync(root)) return;
    const copies = ["../data/sandbox/accounts.json", "../../api/data/sandbox/accounts.json"];
    const source = readFileSync(root, "utf-8");
    copies
      .map((path) => resolve(__dirname, path))
      .filter(existsSync)
      .forEach((path) => expect(readFileSync(path, "utf-8"), `${path} n’est pas synchronisé`).toBe(source));
  });

  it("réserve l’accès administration à un compte porteur du rôle", () => {
    const admins = SANDBOX_DATASET.accounts.filter((account) => account.role === "ADMIN");
    expect(admins).toHaveLength(1);
    expect(admins[0].phone).toBe("06123457");
  });
});

describe("registre du portefeuille simulé", () => {
  it("débite réellement le solde et enregistre le mouvement", async () => {
    const before = await readWallet(CUSTOMER);
    const movement = await applyMovement(CUSTOMER, {
      type: "TRANSFER",
      direction: "DEBIT",
      amount: 10_000,
      label: "Transfert vers 06555112",
      idempotencyKey: sandboxReference("TEST"),
      reference: sandboxReference("MOOV"),
    });
    const after = await readWallet(CUSTOMER);

    expect(after.balance).toBe(before.balance - 10_000);
    expect((await listMovements(CUSTOMER, 1))[0].reference).toBe(movement.reference);
  });

  it("crédite le solde pour un mouvement entrant", async () => {
    const before = await readWallet(CUSTOMER);
    await applyMovement(CUSTOMER, {
      type: "DEPOSIT",
      direction: "CREDIT",
      amount: 25_000,
      label: "Dépôt agent",
      idempotencyKey: sandboxReference("TEST"),
      reference: sandboxReference("DEP"),
    });
    expect((await readWallet(CUSTOMER)).balance).toBe(before.balance + 25_000);
  });

  it("refuse un débit supérieur au solde disponible", async () => {
    const wallet = await readWallet(CUSTOMER);
    await expect(
      applyMovement(CUSTOMER, {
        type: "TRANSFER",
        direction: "DEBIT",
        amount: wallet.balance + 1,
        label: "Transfert impossible",
        idempotencyKey: sandboxReference("TEST"),
        reference: sandboxReference("MOOV"),
      }),
    ).rejects.toBeInstanceOf(SandboxAccountError);
  });

  it("rejette une opération sur un compte inconnu", async () => {
    await expect(readWallet("07000000")).rejects.toBeInstanceOf(SandboxAccountError);
  });
});
