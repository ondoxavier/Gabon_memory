import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

/** React / Next en développement ont besoin de `unsafe-eval` ; jamais utilisé en production. */
const scriptSrc = isDev
  ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
  : "script-src 'self' 'unsafe-inline'";

/**
 * `vercel pull` écrit le littéral `[SENSITIVE]` pour une variable marquée
 * sensible sur Vercel : sa valeur n'est lisible qu'au runtime. Une URL qui ne
 * ressemble pas à une URL est donc ignorée, sinon la CSP part en production
 * avec le placeholder et le navigateur bloque le WebSocket Live.
 */
const moovFromEnv = (process.env.NEXT_PUBLIC_MOOV_API_URL || "").trim();
const moovHttp = (
  /^https?:\/\//.test(moovFromEnv)
    ? moovFromEnv
    : "https://api-production-c0fd.up.railway.app"
).replace(/\/$/, "");
const moovWs = moovHttp.replace(/^http/, "ws");
const connectSrc = isDev
  ? "connect-src 'self' http://127.0.0.1:* http://localhost:* ws://127.0.0.1:* ws://localhost:*"
  : `connect-src 'self' ${moovHttp} ${moovWs}`;

const csp = [
  "default-src 'self'",
  connectSrc,
  "img-src 'self' data: blob:",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  scriptSrc,
  "worker-src 'self' blob:",
  "media-src 'self' blob: data:",
  "frame-ancestors 'self'",
].join("; ");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(self), notifications=(self), geolocation=()",
          },
          { key: "Content-Security-Policy", value: csp },
        ],
      },
      {
        // Un service worker mis en cache fige l'application sur une version
        // périmée : il doit être revalidé à chaque chargement.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        // Application Android construite par scripts/build_android_apk.sh.
        source: "/download/moov-assist.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="moov-assist.apk"' },
          { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
        ],
      },
      {
        source: "/download/moov-assist.json",
        headers: [{ key: "Cache-Control", value: "public, max-age=0, must-revalidate" }],
      },
      {
        source: "/manifest.webmanifest",
        headers: [
          { key: "Content-Type", value: "application/manifest+json; charset=utf-8" },
          { key: "Cache-Control", value: "public, max-age=3600" },
        ],
      },
    ];
  },
};

export default nextConfig;
