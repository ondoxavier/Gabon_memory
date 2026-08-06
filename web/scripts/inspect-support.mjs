import { chromium } from "playwright";

const BASE = "http://127.0.0.1:3010";
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const page = await ctx.newPage();

await page.goto(`${BASE}/auth`, { waitUntil: "domcontentloaded" });
await page.evaluate(async () => {
  await fetch("/api/auth/otp", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ phone: "06123457", code: "123456" }),
  });
});
await page.goto(`${BASE}/support`, { waitUntil: "networkidle" });
await page.waitForSelector(".mobile-footer");
await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
await page.waitForTimeout(500);

console.log(
  await page.evaluate(() => {
    const nav = document.querySelector(".mobile-footer").getBoundingClientRect();
    const content = document.querySelector(".content");
    return [...content.querySelectorAll("*")]
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ el, r }) => r.height > 8 && r.bottom > nav.top && el.checkVisibility())
      .slice(-6)
      .map(({ el, r }) => ({
        tag: `${el.tagName.toLowerCase()}.${[...el.classList].join(".")}`,
        text: (el.textContent || "").trim().slice(0, 40),
        bottom: Math.round(r.bottom),
        navTop: Math.round(nav.top),
        position: getComputedStyle(el).position,
      }));
  }),
);
console.log(
  await page.evaluate(() => {
    const doc = document.documentElement;
    const content = document.querySelector(".content");
    return {
      paddingBottom: getComputedStyle(content).paddingBottom,
      scrollY: Math.round(window.scrollY),
      maxScroll: Math.round(doc.scrollHeight - window.innerHeight),
      scrollBehavior: getComputedStyle(doc).scrollBehavior,
      contentBottom: Math.round(content.getBoundingClientRect().bottom),
      bodyOverflow: getComputedStyle(document.body).overflow,
    };
  }),
);
await browser.close();
