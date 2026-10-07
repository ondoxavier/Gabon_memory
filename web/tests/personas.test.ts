import { describe, expect, it } from "vitest";
import { asPersona, personaBadge, personaForLanguage } from "../lib/personas";

describe("personnages par langue natale", () => {
  it("reconnaît OBIANG et MOUSSAVOU tels que l'API les annonce", () => {
    expect(asPersona({ id: "obiang", name: "OBIANG", language: "fang", label: "fang", avatar: "/avatars/obiang.svg" })).toMatchObject({
      id: "obiang",
      language: "fang",
      avatar: "/avatars/obiang.svg",
    });
    expect(asPersona({ id: "MOUSSAVOU" })?.label).toBe("yipunu");
  });

  it("ignore un personnage inconnu ou un avatar externe", () => {
    expect(asPersona({ id: "inconnu" })).toBeNull();
    expect(asPersona(null)).toBeNull();
    expect(asPersona({ id: "obiang", avatar: "https://ailleurs.example/x.svg" })?.avatar).toBe("/avatars/obiang.svg");
  });

  it("associe la langue détectée à son personnage", () => {
    expect(personaForLanguage("fang")?.name).toBe("OBIANG");
    expect(personaForLanguage("punu")?.name).toBe("MOUSSAVOU");
    expect(personaForLanguage("fr")).toBeNull();
  });

  it("écrit le badge affiché sous l'orbe", () => {
    expect(personaBadge(personaForLanguage("fang")!)).toBe("OBIANG parle fang");
  });
});
