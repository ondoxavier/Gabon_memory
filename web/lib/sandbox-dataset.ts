import dataset from "../data/sandbox/accounts.json";

/**
 * Jeu de données du mode démonstration. Le fichier JSON est synchronisé depuis
 * `data/sandbox/accounts.json` à la racine du dépôt (voir
 * `scripts/sync_sandbox_data.sh`) parce que `web/` et `api/` sont déployés
 * depuis des sous-dossiers distincts.
 */
export type SandboxWallet = {
  balance: number;
  pinStatus: string;
  pinAttemptsLeft: number;
  simStatus: string;
  pukLocked: boolean;
  segment: string;
  avgMonthlySpend: number;
  txPerWeek: number;
};

export type SandboxTransaction = {
  reference: string;
  label: string;
  amount: number;
  direction: "DEBIT" | "CREDIT";
  type: "TRANSFER" | "AIRTIME" | "BILL_PAYMENT" | "MERCHANT_PAYMENT" | "DEPOSIT" | "WITHDRAWAL";
  category: string;
  ageHours: number;
  recipient?: string;
  provider?: string;
  meterRef?: string;
};

export type SandboxMeter = {
  provider: string;
  label: string;
  reference: string;
};

export type SandboxNotification = {
  type: string;
  title: string;
  body: string;
  link?: string;
  severity: string;
  read: boolean;
  ageHours: number;
};

export type SandboxTicketEvent = { status: string; note: string; author: string; ageHours: number };

export type SandboxTicket = {
  reference: string;
  category: string;
  description: string;
  summary?: string;
  status: string;
  channel: string;
  ageHours: number;
  events: SandboxTicketEvent[];
};

export type SandboxKyc = {
  reference: string;
  documentType: string;
  status: string;
  confidence: number;
  ageHours: number;
  events: { status: string; note: string; ageHours: number }[];
} | null;

export type SandboxBeneficiary = {
  alias: string;
  displayName: string;
  phone: string;
};

export type SandboxAgency = {
  id: string;
  name: string;
  city: string;
  matricule?: string;
  aliases: string[];
};

export type SandboxAccountSeed = {
  id: string;
  displayName: string;
  phone: string;
  phoneE164: string;
  initials: string;
  locale: string;
  role: "CUSTOMER" | "AGENT" | "ADMIN";
  preferredChannel: string;
  beneficiaries?: SandboxBeneficiary[];
  meters?: SandboxMeter[];
  wallet: SandboxWallet;
  transactions: SandboxTransaction[];
  notifications: SandboxNotification[];
  tickets: SandboxTicket[];
  kyc: SandboxKyc;
};

export type SandboxOffer = {
  id: string;
  title: string;
  description: string;
  price: string;
  priceAmount: number | null;
  color: string;
  category: string;
  segments: string[];
  condition?: string;
};

export type SandboxDataset = {
  version: number;
  currency: string;
  demoOtp: string;
  demoPin?: string;
  agencies?: SandboxAgency[];
  accounts: SandboxAccountSeed[];
  offerCatalog: SandboxOffer[];
};

export const SANDBOX_DATASET = dataset as unknown as SandboxDataset;

export const SANDBOX_CURRENCY = SANDBOX_DATASET.currency;

export function sandboxAccountSeed(phoneOrId: string): SandboxAccountSeed | undefined {
  const needle = (phoneOrId || "").trim();
  if (!needle) return undefined;
  return SANDBOX_DATASET.accounts.find(
    (account) => account.id === needle || account.phone === needle || account.phoneE164 === needle,
  );
}

export function sandboxOffer(offerId: string): SandboxOffer | undefined {
  return SANDBOX_DATASET.offerCatalog.find((offer) => offer.id === offerId);
}

export function sandboxAgencies(): SandboxAgency[] {
  return SANDBOX_DATASET.agencies ?? [];
}

export function isAgencyMatricule(value: string): boolean {
  return /^M[A-Z0-9]{2,6}$/i.test((value || "").trim());
}

export function sandboxAgency(idOrAlias: string): SandboxAgency | undefined {
  const needle = (idOrAlias || "").trim().toLowerCase();
  if (!needle) return undefined;
  return sandboxAgencies().find(
    (agency) =>
      agency.id.toLowerCase() === needle ||
      (agency.matricule || "").toLowerCase() === needle ||
      agency.name.toLowerCase().includes(needle) ||
      agency.aliases.some((alias) => alias.toLowerCase() === needle),
  );
}

export function demoPin(): string {
  return (process.env.DEMO_PIN?.replace(/\D/g, "") || SANDBOX_DATASET.demoPin || "").replace(/\D/g, "");
}

/** Les dates du jeu de données sont relatives pour que la démo reste crédible dans le temps. */
export function hoursAgo(hours: number): Date {
  return new Date(Date.now() - hours * 3600 * 1000);
}
