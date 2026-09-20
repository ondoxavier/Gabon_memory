/**
 * Configuration du client API marchand Moov Money (contrat SOAP « UssdPush »).
 *
 * Port du SDK PHP communautaire `v1p3r75/moov-money-api-php-sdk` : mêmes
 * options (identifiants, URL, clé de chiffrement, délai, environnement).
 * Les URL par défaut documentées par le SDK sont celles de Moov Bénin ; pour
 * Moov Gabon, l'URL est fournie par Moov Money SA et doit être posée dans
 * `MOOV_MONEY_API_URL`. Sans URL explicite, le mode live reste fermé.
 */

export const MOOV_MERCHANT_SANDBOX_URL = "https://testapimarchand2.moov-africa.bj:2010/com.tlc.merchant.api/UssdPush?wsdl";
export const MOOV_MERCHANT_PRODUCTION_URL = "https://apimarchand.moov-africa.bj/com.tlc.merchant.api/UssdPush?wsdl";

/** Clé AES fournie par Moov dans le SDK de référence ; à ne remplacer que sur consigne de Moov. */
export const MOOV_MERCHANT_DEFAULT_ENCRYPTION_KEY = "tlc12345tlc12345tlc12345tlc12345";

export const MOOV_MERCHANT_DEFAULT_TIMEOUT_SECONDS = 60;

/** Indicatif préfixé aux numéros locaux pour former le MSISDN (jeu de données : +24106…). */
export const MOOV_MERCHANT_DEFAULT_MSISDN_PREFIX = "241";

export type MoovMerchantEnvironment = "sandbox" | "production";

export type MoovMerchantConfig = {
  username: string;
  password: string;
  baseUrl: string;
  encryptionKey: string;
  timeoutMs: number;
  environment: MoovMerchantEnvironment;
  msisdnPrefix: string;
};

export class MoovMerchantConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MoovMerchantConfigError";
  }
}

export const MOOV_MERCHANT_ENV = {
  username: "MOOV_MONEY_USERNAME",
  password: "MOOV_MONEY_PASSWORD",
  baseUrl: "MOOV_MONEY_API_URL",
  encryptionKey: "MOOV_MONEY_ENCRYPTION_KEY",
  timeoutSeconds: "MOOV_MONEY_TIMEOUT_SECONDS",
  environment: "MOOV_MONEY_ENV",
  msisdnPrefix: "MOOV_MONEY_MSISDN_PREFIX",
} as const;

function read(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const value = env[name];
  return value && value.trim() ? value.trim() : undefined;
}

function defaultUrl(environment: MoovMerchantEnvironment) {
  return environment === "production" ? MOOV_MERCHANT_PRODUCTION_URL : MOOV_MERCHANT_SANDBOX_URL;
}

/**
 * Construit la configuration à partir des variables d'environnement, avec
 * surcharges explicites (tests, scripts). Valide ce que le SDK valide :
 * identifiants et URL présents, clé AES de 16, 24 ou 32 octets.
 */
export function resolveMerchantConfig(overrides: Partial<MoovMerchantConfig> = {}, env: NodeJS.ProcessEnv = process.env): MoovMerchantConfig {
  const rawEnvironment = (overrides.environment ?? read(env, MOOV_MERCHANT_ENV.environment) ?? "sandbox").toLowerCase();
  const environment: MoovMerchantEnvironment = rawEnvironment === "production" || rawEnvironment === "prod" ? "production" : "sandbox";

  const timeoutSeconds = Number(read(env, MOOV_MERCHANT_ENV.timeoutSeconds) ?? MOOV_MERCHANT_DEFAULT_TIMEOUT_SECONDS);
  const config: MoovMerchantConfig = {
    username: overrides.username ?? read(env, MOOV_MERCHANT_ENV.username) ?? "",
    password: overrides.password ?? read(env, MOOV_MERCHANT_ENV.password) ?? "",
    baseUrl: overrides.baseUrl ?? read(env, MOOV_MERCHANT_ENV.baseUrl) ?? defaultUrl(environment),
    encryptionKey: overrides.encryptionKey ?? read(env, MOOV_MERCHANT_ENV.encryptionKey) ?? MOOV_MERCHANT_DEFAULT_ENCRYPTION_KEY,
    timeoutMs: overrides.timeoutMs ?? Math.round((Number.isFinite(timeoutSeconds) && timeoutSeconds > 0 ? timeoutSeconds : MOOV_MERCHANT_DEFAULT_TIMEOUT_SECONDS) * 1000),
    environment,
    msisdnPrefix: overrides.msisdnPrefix ?? read(env, MOOV_MERCHANT_ENV.msisdnPrefix) ?? MOOV_MERCHANT_DEFAULT_MSISDN_PREFIX,
  };

  assertMerchantConfig(config);
  return config;
}

export function assertMerchantConfig(config: MoovMerchantConfig) {
  if (!config.username || !config.password || !config.baseUrl) {
    throw new MoovMerchantConfigError(
      `Configuration Moov Money incomplète : ${MOOV_MERCHANT_ENV.username}, ${MOOV_MERCHANT_ENV.password} et ${MOOV_MERCHANT_ENV.baseUrl} sont requis.`,
    );
  }
  const keyLength = Buffer.byteLength(config.encryptionKey, "utf8");
  if (![16, 24, 32].includes(keyLength)) {
    throw new MoovMerchantConfigError("La clé de chiffrement Moov Money doit compter 16, 24 ou 32 octets (128, 192 ou 256 bits).");
  }
  if (!/^https?:\/\//i.test(config.baseUrl)) {
    throw new MoovMerchantConfigError(`URL Moov Money invalide : ${config.baseUrl}`);
  }
}

/**
 * Forme le MSISDN attendu par l'API marchand à partir d'un numéro local ou
 * international. Suit la convention du jeu de données (« +24106123456 »).
 */
export function toMsisdn(phone: string, prefix: string = MOOV_MERCHANT_DEFAULT_MSISDN_PREFIX): string {
  const digits = (phone || "").replace(/\D/g, "");
  if (!digits) return "";
  if (prefix && digits.startsWith(prefix) && digits.length > prefix.length + 6) return digits;
  return `${prefix}${digits}`;
}
