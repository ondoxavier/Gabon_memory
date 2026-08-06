import { apiFetch } from "./http";
import { db, hasDatabase } from "./db";
import { audit } from "./audit";
import { notify } from "./notifications";
import { liveEndpoint, liveHeaders, requireMode } from "./providers";
import { SANDBOX_DATASET, sandboxAccountSeed, type SandboxOffer } from "../sandbox-dataset";
import { readWallet } from "./sandbox/ledger";

const DOMAIN = "crm" as const;

export type Offer = {
  id: string;
  title: string;
  description: string;
  price: string;
  priceAmount: number | null;
  color: string;
  category: string;
  subscribed: boolean;
  recommended: boolean;
};

export type CustomerProfile = {
  id: string;
  displayName?: string;
  segment: string;
  preferredLanguage: string;
  marketingConsent: boolean;
  simulated: boolean;
};

export type OfferList = { items: Offer[]; segment: string; simulated: boolean };

export async function getCustomerProfile(customerId: string): Promise<CustomerProfile> {
  const mode = requireMode(DOMAIN);
  if (mode === "live") {
    const remote = await apiFetch<Omit<CustomerProfile, "simulated">>("CRM", liveEndpoint(DOMAIN, `/customers/${encodeURIComponent(customerId)}`), { headers: liveHeaders(DOMAIN) });
    return { ...remote, simulated: false };
  }
  const seed = sandboxAccountSeed(customerId);
  return {
    id: customerId,
    displayName: seed?.displayName,
    segment: seed?.wallet.segment ?? "standard",
    preferredLanguage: seed?.locale ?? "fr",
    marketingConsent: false,
    simulated: true,
  };
}

async function catalogue(): Promise<SandboxOffer[]> {
  if (!hasDatabase()) return SANDBOX_DATASET.offerCatalog;
  const rows = await db().offerCatalog.findMany({ where: { active: true }, orderBy: { createdAt: "asc" } });
  if (rows.length === 0) return SANDBOX_DATASET.offerCatalog;
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    description: row.description,
    price: row.price,
    priceAmount: row.priceAmount === null ? null : Number(row.priceAmount),
    color: row.color,
    category: row.category,
    segments: row.segments,
    condition: SANDBOX_DATASET.offerCatalog.find((offer) => offer.id === row.id)?.condition,
  }));
}

/**
 * Une offre est proposée si elle cible le segment du client, ou si elle répond
 * à une situation de compte (PIN verrouillé, SIM en attente de PUK) — ces
 * offres d'assistance passent alors en tête de liste.
 */
function selectOffers(offers: SandboxOffer[], context: { segment: string; pinLocked: boolean; pukLocked: boolean }) {
  const matches = offers.filter((offer) => {
    if (offer.condition === "pinLocked") return context.pinLocked;
    if (offer.condition === "pukLocked") return context.pukLocked;
    return offer.segments.length === 0 || offer.segments.includes(context.segment);
  });
  return matches.sort((a, b) => Number(Boolean(b.condition)) - Number(Boolean(a.condition)));
}

export async function getPersonalizedOffers(customerId: string): Promise<OfferList> {
  const mode = requireMode(DOMAIN);
  if (mode === "live") {
    const remote = await apiFetch<Omit<OfferList, "simulated">>("CRM", liveEndpoint(DOMAIN, `/customers/${encodeURIComponent(customerId)}/offers`), { headers: liveHeaders(DOMAIN) });
    return { ...remote, simulated: false };
  }

  const wallet = await readWallet(customerId).catch(() => null);
  const context = {
    segment: wallet?.segment ?? sandboxAccountSeed(customerId)?.wallet.segment ?? "standard",
    pinLocked: wallet?.pinStatus === "locked",
    pukLocked: Boolean(wallet?.pukLocked),
  };

  const subscribed = new Set<string>();
  if (hasDatabase()) {
    const user = await db().user.findUnique({ where: { phone: customerId }, select: { id: true } });
    if (user) {
      const rows = await db().offerSubscription.findMany({ where: { userId: user.id, status: "active" }, select: { offerId: true } });
      rows.forEach((row) => subscribed.add(row.offerId));
    }
  }

  const items: Offer[] = selectOffers(await catalogue(), context).map((offer) => ({
    id: offer.id,
    title: offer.title,
    description: offer.description,
    price: offer.price,
    priceAmount: offer.priceAmount,
    color: offer.color,
    category: offer.category,
    subscribed: subscribed.has(offer.id),
    recommended: Boolean(offer.condition),
  }));

  return { items, segment: context.segment, simulated: true };
}

export async function subscribeToOffer(customerId: string, offerId: string) {
  const mode = requireMode(DOMAIN);
  const offer = (await catalogue()).find((entry) => entry.id === offerId);
  if (!offer) throw new Error("Cette offre n’est plus disponible.");

  if (mode === "live") {
    return apiFetch("CRM", liveEndpoint(DOMAIN, `/customers/${encodeURIComponent(customerId)}/subscriptions`), {
      method: "POST",
      headers: liveHeaders(DOMAIN),
      body: JSON.stringify({ offerId }),
    });
  }

  if (hasDatabase()) {
    const user = await db().user.findUnique({ where: { phone: customerId }, select: { id: true } });
    if (user) {
      await db().offerSubscription.create({ data: { offerId, userId: user.id } });
      await audit("offer.subscribe", "offer", "success", { userId: user.id, resourceId: offerId, metadata: { title: offer.title } });
    }
  }

  await notify(customerId, {
    type: "offer",
    title: `Offre activée : ${offer.title}`,
    body: offer.priceAmount ? `${offer.price} · ${offer.description}` : offer.description,
    link: "/offers",
    severity: "success",
  });

  return { offerId, status: "active", activatedAt: new Date().toISOString(), simulated: true };
}
