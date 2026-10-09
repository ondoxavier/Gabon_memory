import { describe, expect, it } from "vitest";
import { asPersona, personaForLanguage, personaName, resolvePersona, stageSlots } from "../lib/personas";

describe("personnages par langue natale", () => {
  it("reconnaît OBIANG et MOUSSAVOU tels que l'API les annonce", () => {
    expect(asPersona({ id: "obiang", name: "OBIANG", language: "fang", label: "fang", avatar: "/avatars/obiang.png" })).toMatchObject({
      id: "obiang",
      language: "fang",
      avatar: "/avatars/obiang.png",
      avatarSmall: "/avatars/obiang-sm.png",
    });
    expect(asPersona({ id: "MOUSSAVOU" })?.label).toBe("yipunu");
  });

  it("ignore un personnage inconnu et garde ses propres portraits", () => {
    expect(asPersona({ id: "inconnu" })).toBeNull();
    expect(asPersona(null)).toBeNull();
    expect(asPersona({ id: "obiang", avatar: "https://ailleurs.example/x.svg" })?.avatar).toBe("/avatars/obiang.png");
    expect(asPersona({ id: "obiang", avatar: "/avatars/obiang.svg" })?.avatar).toBe("/avatars/obiang.png");
  });

  it("associe la langue détectée à son personnage", () => {
    expect(personaForLanguage("fang")?.name).toBe("OBIANG");
    expect(personaForLanguage("punu")?.name).toBe("MOUSSAVOU");
    expect(personaForLanguage("fr")).toBeNull();
  });

  it("suit la langue détectée quand l'API n'annonce pas de personnage, et revient à Ayem", () => {
    expect(resolvePersona(null, "fang")?.name).toBe("OBIANG");
    expect(resolvePersona(undefined, "punu")?.name).toBe("MOUSSAVOU");
    expect(resolvePersona({ id: "moussavou" }, "fang")?.name).toBe("MOUSSAVOU");
    expect(resolvePersona(null, "fr")).toBeNull();
    expect(resolvePersona(null, undefined)).toBeNull();
  });

  it("nomme l'assistante par son personnage, Ayem sinon", () => {
    expect(personaName(personaForLanguage("fang"))).toBe("OBIANG");
    expect(personaName(null)).toBe("Ayem");
    expect(personaName(undefined)).toBe("Ayem");
  });

  it("place celui qui parle au centre et les deux autres en retrait, sans les faire changer de côté", () => {
    expect(stageSlots(null)).toEqual({ ayem: "active", obiang: "left", moussavou: "right" });
    expect(stageSlots(personaForLanguage("fang"))).toEqual({ obiang: "active", ayem: "left", moussavou: "right" });
    expect(stageSlots(personaForLanguage("punu"))).toEqual({ moussavou: "active", ayem: "left", obiang: "right" });
  });
});
