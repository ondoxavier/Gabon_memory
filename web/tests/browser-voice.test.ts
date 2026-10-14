import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { AYEM_FALLBACK_CLIPS, browserMaySpeak, pickAyemVoice } from "../lib/browser-voice";

const v = (name: string, lang = "fr-FR") => ({ name, lang });

describe("repli vocal du navigateur : Ayem a une voix de femme", () => {
  it("choisit une voix française féminine, jamais Thomas", () => {
    expect(pickAyemVoice([v("Thomas"), v("Amélie", "fr-CA"), v("Samantha", "en-US")])?.voice.name).toBe("Amélie");
    expect(pickAyemVoice([v("Microsoft Henri Online (Natural) - French"), v("Microsoft Denise Online (Natural) - French")])?.voice.name).toContain("Denise");
    expect(pickAyemVoice([v("Google français")])?.voice.name).toBe("Google français");
  });

  it("préfère une voix féminine d'Afrique francophone", () => {
    expect(pickAyemVoice([v("Amélie", "fr-FR"), v("Marie", "fr-CM")])?.voice.lang).toBe("fr-CM");
  });

  it("refuse une voix française au genre inconnu, même seule disponible", () => {
    expect(pickAyemVoice([v("fr-fr-x-frc-local")])).toBeNull();
    expect(pickAyemVoice([v("Microsoft Online (Natural) - French"), v("fr-CA-language")])).toBeNull();
    // Une voix féminine connue est retenue même si une voix inconnue la précède.
    expect(pickAyemVoice([v("fr-fr-x-frc-local"), v("Audrey")])).toMatchObject({ voice: { name: "Audrey" }, pitch: 1 });
  });

  it("se tait s'il n'y a que des hommes", () => {
    expect(pickAyemVoice([v("Thomas"), v("Daniel", "fr-CA"), v("Eddy (French (France))")])).toBeNull();
    expect(pickAyemVoice([v("Samantha", "en-US")])).toBeNull();
  });

  it("ne lit jamais une réponse fang, yipunu ou myènè avec une voix française", () => {
    expect(browserMaySpeak("fr", false)).toBe(true);
    expect(browserMaySpeak("en", false)).toBe(true);
    expect(browserMaySpeak("fang", false)).toBe(false);
    expect(browserMaySpeak("punu", false)).toBe(false);
    expect(browserMaySpeak("myene", false)).toBe(false);
    expect(browserMaySpeak("fr", true)).toBe(false);
  });
});

describe("jamais de réponse muette", () => {
  it("les phrases enregistrées d'Ayem existent dans public/", () => {
    for (const url of Object.values(AYEM_FALLBACK_CLIPS)) {
      expect(existsSync(join(__dirname, "..", "public", url))).toBe(true);
    }
  });
});
