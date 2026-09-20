import { createCipheriv } from "node:crypto";
import { MoovMerchantConfigError } from "./config";

const IV_LENGTH = 16;

/**
 * Jeton d'authentification de l'API marchand : « 0:<username>:<password> »
 * chiffré en AES-256-CBC avec un vecteur d'initialisation nul, encodé en base64.
 * Identique au SDK PHP (openssl_encrypt AES-256-CBC, OPENSSL_RAW_DATA, IV nul) ;
 * une clé de 16 ou 24 octets est complétée par des octets nuls comme le fait
 * OpenSSL côté PHP.
 */
export function buildMerchantToken(username: string, password: string, encryptionKey: string): string {
  const rawKey = Buffer.from(encryptionKey, "utf8");
  if (![16, 24, 32].includes(rawKey.length)) {
    throw new MoovMerchantConfigError("La clé de chiffrement Moov Money doit compter 16, 24 ou 32 octets (128, 192 ou 256 bits).");
  }
  const key = rawKey.length === 32 ? rawKey : Buffer.concat([rawKey, Buffer.alloc(32 - rawKey.length, 0)]);
  const iv = Buffer.alloc(IV_LENGTH, 0);
  const cipher = createCipheriv("aes-256-cbc", key, iv);
  const plaintext = `0:${username}:${password}`;
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return encrypted.toString("base64");
}
