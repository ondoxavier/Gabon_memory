import { MoovMerchantClient } from "./client";
import { MOOV_MERCHANT_ENV, resolveMerchantConfig, type MoovMerchantConfig } from "./config";

export * from "./config";
export * from "./token";
export * from "./soap";
export * from "./status";
export * from "./response";
export * from "./client";

let cached: { key: string; client: MoovMerchantClient } | undefined;

function cacheKey(config: MoovMerchantConfig) {
  return [config.baseUrl, config.username, config.encryptionKey, config.timeoutMs, config.msisdnPrefix].join("|");
}

/**
 * Client partagé construit depuis l'environnement ; reconstruit dès que la
 * configuration change (tests, rechargement des variables).
 */
export function moovMerchantClient(): MoovMerchantClient {
  const config = resolveMerchantConfig();
  const key = cacheKey(config);
  if (!cached || cached.key !== key) cached = { key, client: new MoovMerchantClient(config) };
  return cached.client;
}

export function resetMoovMerchantClient() {
  cached = undefined;
}

/** Variables attendues pour ouvrir le mode live Moov Money. */
export const MOOV_MERCHANT_LIVE_VARIABLES = [MOOV_MERCHANT_ENV.baseUrl, MOOV_MERCHANT_ENV.username, MOOV_MERCHANT_ENV.password] as const;
