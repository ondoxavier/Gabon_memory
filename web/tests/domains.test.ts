import { beforeEach, describe, expect, it, vi } from "vitest";
import { getPersonalizedOffers, subscribeToOffer } from "../lib/server/crm";
import { getKycApplication } from "../lib/server/kyc";
import { listNotifications, unreadCount } from "../lib/server/notifications";
import { securityOverview } from "../lib/server/security";
import { getTicket, listTickets } from "../lib/server/ticketing";
import { runDiagnostic } from "../lib/server/diagnostics";
import { financialInsights } from "../lib/server/insights";

const PREMIUM = "06123456";
// Le jeu de démonstration n'a plus de PIN verrouillé (compte de Christian ouvert aux
// opérations le 14 oct. 2026) : le verrouillage est simulé ici pour ce numéro.
const PIN_LOCKED = "06123457";
const { lockedPins } = vi.hoisted(() => ({ lockedPins: new Set<string>(["06123457"]) }));
vi.mock("../lib/server/sandbox/ledger", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/server/sandbox/ledger")>();
  return {
    ...actual,
    readWallet: async (customerId: string) => {
      const wallet = await actual.readWallet(customerId);
      return lockedPins.has(customerId) ? { ...wallet, pinStatus: "locked" } : wallet;
    },
  };
});
const PUK_LOCKED = "06123458";

function customer(phone: string, role: "CUSTOMER" | "ADMIN" = "CUSTOMER") {
  return { id: `user-${phone}`, phone, displayName: "Compte de test", locale: "fr", role };
}

beforeEach(() => {
  delete process.env.DATABASE_URL;
  process.env.MOOV_SANDBOX = "1";
});

describe("offres personnalisées", () => {
  it("propose les offres du segment du client", async () => {
    const offers = await getPersonalizedOffers(PREMIUM);
    expect(offers.segment).toBe("premium");
    const ids = offers.items.map((offer) => offer.id);
    expect(ids).toContain("mm-cashback");
    expect(ids).not.toContain("hl-1h");
  });

  it("remonte l’offre d’assistance en tête quand le code PIN est verrouillé", async () => {
    const offers = await getPersonalizedOffers(PIN_LOCKED);
    expect(offers.items[0]).toMatchObject({ id: "unlock-assist", recommended: true });
  });

  it("propose l’assistance SIM quand un code PUK est requis", async () => {
    const offers = await getPersonalizedOffers(PUK_LOCKED);
    expect(offers.items[0].id).toBe("sim-help");
    expect(offers.items.map((offer) => offer.id)).not.toContain("unlock-assist");
  });

  it("refuse la souscription à une offre inexistante", async () => {
    await expect(subscribeToOffer(PREMIUM, "offre-fantome")).rejects.toThrow();
  });

  it("notifie le client après une souscription", async () => {
    const before = await unreadCount(PREMIUM, PREMIUM);
    await subscribeToOffer(PREMIUM, "data-3go");
    const feed = await listNotifications(PREMIUM, PREMIUM);
    expect(feed[0]).toMatchObject({ type: "offer", severity: "success" });
    expect(await unreadCount(PREMIUM, PREMIUM)).toBe(before + 1);
  });
});

describe("réclamations", () => {
  it("retourne les réclamations du compte, avec leur timeline", async () => {
    const tickets = await listTickets(PREMIUM);
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toMatchObject({ reference: "MV-2026-10482", status: "IN_PROGRESS", simulated: true });
    expect(tickets[0].events.length).toBeGreaterThan(1);
  });

  it("retrouve une réclamation par sa référence", async () => {
    const ticket = await getTicket("MV-2026-10517", PIN_LOCKED);
    expect(ticket.category).toBe("pin");
  });

  it("ne laisse pas un compte consulter la réclamation d’un autre", async () => {
    await expect(getTicket("MV-2026-10482", PIN_LOCKED)).rejects.toThrow();
  });
});

describe("score de sécurité", () => {
  it("récompense une identité vérifiée et un compte sain", async () => {
    const overview = await securityOverview(customer(PREMIUM));
    expect(overview.score).toBe(75);
    expect(overview.factors.find((factor) => factor.id === "kyc")?.satisfied).toBe(true);
    expect(overview.factors.find((factor) => factor.id === "passkey")?.action).toBe("enroll-passkey");
  });

  it("pénalise un code PIN verrouillé et un dossier non validé", async () => {
    const overview = await securityOverview(customer(PIN_LOCKED));
    expect(overview.score).toBe(45);
    expect(overview.factors.find((factor) => factor.id === "pin")).toMatchObject({ satisfied: false, action: "open-support" });
  });

  it("signale une SIM demandant un code PUK", async () => {
    const overview = await securityOverview(customer(PUK_LOCKED));
    expect(overview.factors.find((factor) => factor.id === "sim")).toMatchObject({ satisfied: false, action: "open-support" });
  });
});

describe("identité", () => {
  it("expose le dossier KYC validé du compte", async () => {
    const application = await getKycApplication(PREMIUM);
    expect(application).toMatchObject({ status: "APPROVED", documentType: "CNI" });
  });

  it("retourne un dossier vide pour un compte sans démarche engagée", async () => {
    expect(await getKycApplication(PUK_LOCKED)).toBeNull();
  });
});

describe("diagnostics", () => {
  it("détecte un code PIN verrouillé et oriente vers un conseiller", async () => {
    const result = await runDiagnostic(PIN_LOCKED, "PIN_LOCKED");
    expect(result).toMatchObject({ status: "action_required", requiresAgent: true });
  });

  it("ne déclare pas un code PIN bloqué sur un compte sain", async () => {
    const result = await runDiagnostic(PREMIUM, "PIN_LOCKED");
    expect(result).toMatchObject({ status: "healthy", requiresAgent: false });
  });

  it("reconnaît une SIM demandant un code PUK", async () => {
    const result = await runDiagnostic(PUK_LOCKED, "SIM_ISSUE");
    expect(result).toMatchObject({ status: "action_required", requiresAgent: true });
  });
});

describe("analyse financière", () => {
  it("ne compte que les débits des trente derniers jours", async () => {
    const insights = await financialInsights(PREMIUM, PREMIUM);
    // 40 000 + 28 500 + 15 000 + 5 000 + 12 800 : le salaire et les crédits sont exclus.
    expect(insights.monthlySpend).toBe(101_300);
    expect(insights.categories.map((category) => category.type).sort()).toEqual(["AIRTIME", "BILL_PAYMENT", "MERCHANT_PAYMENT", "WITHDRAWAL"]);
  });

  it("retourne une analyse neutre pour un compte inconnu", async () => {
    const insights = await financialInsights("07000000", "07000000");
    expect(insights).toMatchObject({ monthlySpend: 0, score: 75 });
  });
});
