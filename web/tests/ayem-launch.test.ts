import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AYEM_LAUNCH_HINTS, parseVCard, readAyemLaunch, sharedPrompt } from "../lib/ayem-launch";

describe("Ayem depuis l'icône (PWA)", () => {
  it("lit seulement les raccourcis connus", () => {
    expect(readAyemLaunch("?ayem=ecoute")).toBe("ecoute");
    expect(readAyemLaunch("?source=pwa&ayem=solde")).toBe("solde");
    expect(readAyemLaunch("?ayem=Envoie%20500000")).toBeNull();
    expect(readAyemLaunch("")).toBeNull();
    expect(AYEM_LAUNCH_HINTS.retrait).toMatch(/M0001/);
  });

  it("déclare les raccourcis et la cible de partage dans le manifeste", () => {
    const manifest = JSON.parse(readFileSync(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"));
    const urls = manifest.shortcuts.map((s: { url: string }) => s.url);
    expect(urls).toEqual(["/assistant?ayem=ecoute", "/assistant?ayem=envoyer", "/assistant?ayem=retrait", "/assistant?ayem=solde"]);
    for (const url of urls) expect(readAyemLaunch(new URL(url, "https://x").search)).not.toBeNull();
    expect(manifest.share_target).toMatchObject({ action: "/partage-ayem", method: "POST", enctype: "multipart/form-data" });
    const sw = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
    expect(sw).toContain('target.pathname === "/partage-ayem"');
    expect(sw).toContain('"/assistant?ayem=partage"');
  });
});

describe("partage vers Ayem", () => {
  it("garde d'une fiche de contact le nom et le premier numéro gabonais", () => {
    const vcard = "BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Maman Obone\r\nEMAIL:maman@example.org\r\nTEL;TYPE=CELL:+241 06 55 51 13\r\nTEL:+33 6 12 34 56 78\r\nEND:VCARD\r\n";
    expect(parseVCard(vcard)).toEqual({ name: "Maman Obone", phone: "06555113" });
    expect(sharedPrompt({ vcard })).toBe("Envoie au 06555113 (Maman Obone) ");
    expect(parseVCard("BEGIN:VCARD\nFN:Paul\nTEL:+33 6 12 34 56 78\nEND:VCARD")).toBeNull();
  });

  it("prépare un envoi pour un numéro, un retrait pour un code marchand", () => {
    expect(sharedPrompt({ text: "Mon numéro : 06 22 33 44" })).toBe("Envoie au 06223344 ");
    expect(sharedPrompt({ text: "Retrait possible chez le marchand M0001, boutique du carrefour" })).toBe("Retrait chez le marchand M0001 de ");
    expect(sharedPrompt({ title: "Quel est le plafond ?", text: "" })).toBe("Quel est le plafond ?");
    expect(sharedPrompt({})).toBe("");
  });
});
