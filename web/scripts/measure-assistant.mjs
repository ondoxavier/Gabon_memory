import { chromium } from "playwright";

const BASE = process.argv[2] || "http://127.0.0.1:3010";
const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 2,
});
const page = await context.newPage();

await page.goto(`${BASE}/auth`, { waitUntil: "domcontentloaded" });
await page.evaluate(async () => {
  await fetch("/api/auth/otp", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ phone: "06123457", code: "123456" }),
  });
});
await page.goto(`${BASE}/assistant`, { waitUntil: "networkidle" });
await page.waitForSelector(".mobile-footer", { timeout: 30_000 });
await page.waitForTimeout(1500);

const boxes = await page.evaluate(() => {
  const selectors = [
    ".content.assist-focus",
    ".assist-stage",
    ".assist-hero",
    ".assist-orb-wrap",
    ".assist-orb",
    ".assist-orb-halo",
    ".assist-orb-ring",
    ".assist-status",
    ".assist-toolbar",
    ".assist-mode-switch",
    ".assist-tool-btn",
    ".assist-chat",
    ".assist-dock",
    ".suggestions",
    ".mobile-footer",
  ];
  return selectors.map((selector) => {
    const el = document.querySelector(selector);
    if (!el) return { selector, absent: true };
    const r = el.getBoundingClientRect();
    return {
      selector,
      top: Math.round(r.top),
      bottom: Math.round(r.bottom),
      left: Math.round(r.left),
      right: Math.round(r.right),
      w: Math.round(r.width),
      h: Math.round(r.height),
    };
  });
});

const viewport = await page.evaluate(() => {
  const root = document.documentElement;
  const orb = document.querySelector(".assist-orb");
  const ring = document.querySelector(".assist-orb-ring");
  const ringRadius = ring ? parseFloat(getComputedStyle(ring).width) / 2 : 0;
  const wrap = document.querySelector(".assist-orb-wrap")?.getBoundingClientRect();
  return {
    w: root.clientWidth,
    h: root.clientHeight,
    navInline: root.style.getPropertyValue("--assist-nav-h"),
    navComputed: getComputedStyle(root).getPropertyValue("--assist-nav-h"),
    stageClass: document.querySelector(".assist-stage")?.className,
    // Le rect d'un élément en rotation est sa boîte englobante, pas le cercle
    // peint : on recalcule le sommet visible du halo pour savoir s'il est rogné.
    ringVisibleTop: wrap ? Math.round(wrap.top + wrap.height / 2 - ringRadius) : null,
    orbVisibleTop: orb ? Math.round(orb.getBoundingClientRect().top) : null,
  };
});

console.log("viewport", viewport);
for (const b of boxes) {
  if (b.absent) {
    console.log(`${b.selector.padEnd(24)} ABSENT`);
    continue;
  }
  const flags = [];
  if (b.top < 0) flags.push(`DÉBORDE EN HAUT de ${-b.top}px`);
  if (b.bottom > viewport.h) flags.push(`DÉBORDE EN BAS de ${b.bottom - viewport.h}px`);
  if (b.left < 0) flags.push(`DÉBORDE À GAUCHE de ${-b.left}px`);
  if (b.right > viewport.w) flags.push(`DÉBORDE À DROITE de ${b.right - viewport.w}px`);
  console.log(
    `${b.selector.padEnd(24)} top=${String(b.top).padStart(4)} bottom=${String(b.bottom).padStart(4)} ` +
      `x=[${b.left},${b.right}] ${b.w}x${b.h} ${flags.join(" ")}`,
  );
}
await browser.close();
