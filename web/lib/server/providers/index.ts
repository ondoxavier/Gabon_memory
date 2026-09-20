import { bearerHeaders } from "../http";

/**
 * Chaque domaine métier est écrit une seule fois contre un contrat, avec deux
 * implémentations derrière : `sandbox` (simulation persistante) et `live`
 * (API Moov Gabon). La bascule se fait par variable d'environnement, sans
 * toucher au code appelant.
 */
export type ProviderMode = "live" | "sandbox" | "disabled";

export type Domain = "money" | "crm" | "ticketing" | "kyc" | "sms" | "notifications";

export const DOMAINS: Domain[] = ["money", "crm", "ticketing", "kyc", "sms", "notifications"];

const LABELS: Record<Domain, string> = {
  money: "Moov Money",
  crm: "CRM",
  ticketing: "Ticketing",
  kyc: "Vérification d’identité",
  sms: "SMS",
  notifications: "Notifications",
};

/**
 * `url` est toujours requise pour ouvrir le mode live ; `required` liste les
 * autres variables indispensables ; `key` alimente l'en-tête Bearer des API
 * REST. Moov Money parle SOAP avec un couple identifiant / mot de passe
 * (voir `moov-merchant/`), sans clé Bearer.
 */
const CREDENTIALS: Record<Domain, { url: string; key?: string; required: string[] }> = {
  money: { url: "MOOV_MONEY_API_URL", required: ["MOOV_MONEY_USERNAME", "MOOV_MONEY_PASSWORD"] },
  crm: { url: "CRM_API_URL", key: "CRM_API_KEY", required: [] },
  ticketing: { url: "TICKETING_API_URL", key: "TICKETING_API_KEY", required: [] },
  kyc: { url: "KYC_API_URL", key: "KYC_API_KEY", required: [] },
  sms: { url: "SMS_API_URL", key: "SMS_API_KEY", required: [] },
  notifications: { url: "NOTIFICATIONS_API_URL", key: "NOTIFICATIONS_API_KEY", required: [] },
};

/** Variables à fournir pour qu'un domaine passe en live (documentation, santé). */
export function liveVariables(domain: Domain): string[] {
  const { url, required } = CREDENTIALS[domain];
  return [url, ...required];
}

const OVERRIDES: Record<Domain, string> = {
  money: "MOOV_MONEY_PROVIDER",
  crm: "MOOV_CRM_PROVIDER",
  ticketing: "MOOV_TICKETING_PROVIDER",
  kyc: "MOOV_KYC_PROVIDER",
  sms: "MOOV_SMS_PROVIDER",
  notifications: "MOOV_NOTIFICATIONS_PROVIDER",
};

export class ProviderUnavailableError extends Error {
  constructor(public domain: Domain) {
    super(`${LABELS[domain]} n’est pas configuré et le mode démonstration est désactivé.`);
    this.name = "ProviderUnavailableError";
  }
}

function truthy(value: string | undefined) {
  return ["1", "true", "yes", "on"].includes((value || "").trim().toLowerCase());
}

function env(name: string) {
  const value = process.env[name];
  return value && value.trim() ? value.trim() : undefined;
}

/**
 * Le mode démonstration est implicite hors production, mais doit être activé
 * explicitement sur un déploiement pour éviter qu'une configuration incomplète
 * ne se traduise silencieusement par des données simulées.
 */
export function sandboxEnabled(): boolean {
  const raw = process.env.MOOV_SANDBOX;
  if (raw === undefined || raw.trim() === "") return process.env.NODE_ENV !== "production";
  return truthy(raw);
}

export function hasLiveCredentials(domain: Domain): boolean {
  return liveVariables(domain).every((name) => Boolean(env(name)));
}

export function modeFor(domain: Domain): ProviderMode {
  const override = env(OVERRIDES[domain])?.toLowerCase();
  if (override === "disabled" || override === "sandbox") return override;
  if (override === "live") return hasLiveCredentials(domain) ? "live" : "disabled";
  if (hasLiveCredentials(domain)) return "live";
  return sandboxEnabled() ? "sandbox" : "disabled";
}

export function requireMode(domain: Domain): Exclude<ProviderMode, "disabled"> {
  const mode = modeFor(domain);
  if (mode === "disabled") throw new ProviderUnavailableError(domain);
  return mode;
}

export function isSimulated(domain: Domain): boolean {
  return modeFor(domain) === "sandbox";
}

export function liveEndpoint(domain: Domain, path: string): string {
  const base = (env(CREDENTIALS[domain].url) || "").replace(/\/+$/, "");
  return `${base}${path}`;
}

export function liveHeaders(domain: Domain): Record<string, string> {
  const key = CREDENTIALS[domain].key;
  return bearerHeaders(key ? env(key) : undefined);
}

export function providerSummary(): Record<Domain, ProviderMode> {
  return Object.fromEntries(DOMAINS.map((domain) => [domain, modeFor(domain)])) as Record<Domain, ProviderMode>;
}

export function providerLabel(domain: Domain): string {
  return LABELS[domain];
}
