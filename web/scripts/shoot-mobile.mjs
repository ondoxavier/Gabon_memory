#!/usr/bin/env node
/**
 * Capture les écrans du socle à des largeurs mobiles réelles et signale les
 * débordements horizontaux, afin de vérifier la responsivité autrement qu'à
 * l'œil sur une seule capture.
 *
 *   node scripts/shoot-mobile.mjs [baseUrl] [outDir]
 */
import { mkdir } from "node:fs/promises";
import { chromium, devices } from "playwright";

const BASE = process.argv[2] || "http://127.0.0.1:3000";
const OUT = process.argv[3] || "/tmp/moov-shots";

const VIEWPORTS = [
  { name: "360x780", width: 360, height: 780 },
  { name: "390x844", width: 390, height: 844 },
  { name: "430x932", width: 430, height: 932 },
];

const SCREENS = [
  "assistant",
  "dashboard",
  "payments",
  "support",
  "kyc",
  "security",
  "notifications",
  "offers",
  "profile",
  "admin",
];

/**
 * La connexion se fait depuis la page, pas depuis le contexte de requêtes :
 * le cookie de session est `Secure` en production, et seul le navigateur
 * traite `127.0.0.1` comme une origine de confiance qui l'accepte en clair.
 * On se pose sur /auth, page publique, pour qu'aucune redirection n'annule
 * la requête en vol.
 */
async function login(page) {
  await page.goto(`${BASE}/auth`, { waitUntil: "domcontentloaded" });
  const session = await page.evaluate(async () => {
    await fetch("/api/auth/otp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phone: "06123457", code: "123456" }),
    });
    return (await fetch("/api/auth/me", { cache: "no-store" })).json();
  });
  if (!session.authenticated) throw new Error("session non établie");
}

/** Un écran sain ne scrolle jamais horizontalement. */
async function overflow(page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const guilty = [...document.querySelectorAll("body *")]
      .filter((el) => el.getBoundingClientRect().right > doc.clientWidth + 1)
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].join(".")}`);
    return { scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth, guilty };
  });
}

/**
 * La barre de navigation est en `position:fixed` : en bas de page, le dernier
 * élément doit rester au-dessus d'elle, sinon il est définitivement masqué.
 */
async function bottomClearance(page) {
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(400);
  return page.evaluate(() => {
    const nav = document.querySelector(".mobile-footer");
    const content = document.querySelector(".content");
    if (!nav || !content) return null;
    // `checkVisibility` écarte notamment les réponses de FAQ repliées dans un
    // `<details>`, qui conservent une boîte mais ne sont pas affichées.
    const visible = [...content.querySelectorAll("*")].filter(
      (el) => el.getBoundingClientRect().height > 8 && el.checkVisibility(),
    );
    if (visible.length === 0) return null;
    const last = visible.reduce((a, b) =>
      b.getBoundingClientRect().bottom > a.getBoundingClientRect().bottom ? b : a,
    );
    return Math.round(nav.getBoundingClientRect().top - last.getBoundingClientRect().bottom);
  });
}

const browser = await chromium.launch();
await mkdir(OUT, { recursive: true });
let problems = 0;

// Une seule authentification pour toute la campagne : l'envoi d'OTP est
// limité à cinq tentatives par dizaine de minutes, et se reconnecter à
// chaque largeur d'écran suffisait à déclencher le blocage.
const authContext = await browser.newContext();
await login(await authContext.newPage());
const storageState = await authContext.storageState();
await authContext.close();

for (const viewport of VIEWPORTS) {
  const context = await browser.newContext({
    ...devices["iPhone 13"],
    viewport: { width: viewport.width, height: viewport.height },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
    storageState,
  });
  const page = await context.newPage();

  for (const screen of SCREENS) {
    await page.goto(`${BASE}/${screen}`, { waitUntil: "networkidle" });
    // Le shell n'apparaît qu'une fois la session résolue : sans cette attente
    // on ne photographie que l'écran de chargement.
    await page.waitForSelector(".mobile-footer", { timeout: 30_000 }).catch(() => undefined);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${OUT}/${viewport.name}-${screen}.png` });
    const result = await overflow(page);
    if (result.scrollWidth > result.clientWidth + 1) {
      problems += 1;
      console.log(
        `DÉBORDEMENT ${viewport.name} ${screen}: ${result.scrollWidth}px > ${result.clientWidth}px — ${result.guilty.join(", ")}`,
      );
    }
    if (screen !== "assistant") {
      const clearance = await bottomClearance(page);
      if (clearance !== null && clearance < 0) {
        problems += 1;
        console.log(`MASQUÉ PAR LA NAV ${viewport.name} ${screen}: ${-clearance}px sous la barre`);
      }
    }
  }
  await context.close();
}

await browser.close();
console.log(problems === 0 ? "Aucun débordement horizontal." : `${problems} écran(s) en débordement.`);
