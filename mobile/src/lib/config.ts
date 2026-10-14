/**
 * Adresses du service. Le web porte la session et les routes `/api/*` (même
 * serveur que le site) ; l'API FastAPI porte le Live (`/ws/live`). L'application
 * ne contient aucun secret : elle s'authentifie comme le site, par mot de passe
 * d'accès et code de vérification, puis porte un jeton de session.
 *
 * Surcharge à la construction : EXPO_PUBLIC_WEB_URL, EXPO_PUBLIC_API_URL.
 */

const DEFAULT_WEB_URL = "https://moov-ass-ai.vercel.app";
const DEFAULT_API_URL = "https://api-production-c0fd.up.railway.app";

export function usableOrigin(value: string | undefined, fallback: string): string {
  const trimmed = (value || "").trim();
  return (/^https?:\/\//.test(trimmed) ? trimmed : fallback).replace(/\/+$/, "");
}

export const WEB_URL = usableOrigin(process.env.EXPO_PUBLIC_WEB_URL, DEFAULT_WEB_URL);
export const API_URL = usableOrigin(process.env.EXPO_PUBLIC_API_URL, DEFAULT_API_URL);

/** `https://…` → `wss://…/ws/live?language=…&access_token=…` */
export function liveSocketUrl(apiUrl: string, language: string, accessToken: string): string {
  const params = `language=${encodeURIComponent(language)}&access_token=${encodeURIComponent(accessToken)}`;
  return `${apiUrl.replace(/^http/, "ws")}/ws/live?${params}`;
}
