import { chromium } from "playwright";

const BASE = "http://127.0.0.1:3000";
const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 2,
});
const page = await context.newPage();
page.on("console", (m) => console.log("console:", m.type(), m.text().slice(0, 200)));

await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
const login = await page.evaluate(async () => {
  const res = await fetch("/api/auth/otp", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ phone: "06123457", code: "123456" }),
  });
  return { status: res.status, body: (await res.text()).slice(0, 200) };
});
console.log("login:", login);
console.log("cookies:", (await context.cookies()).map((c) => `${c.name} secure=${c.secure} sameSite=${c.sameSite}`));

await page.goto(`${BASE}/assistant`, { waitUntil: "networkidle" });
await page.waitForTimeout(3000);
console.log("url:", page.url());
console.log("footer présent:", await page.locator(".mobile-footer").count());
console.log("shell présent:", await page.locator(".app-shell").count());
console.log("texte:", (await page.locator("body").innerText()).slice(0, 300).replace(/\n/g, " | "));
await page.screenshot({ path: "/tmp/moov-shots/debug.png" });
await browser.close();
