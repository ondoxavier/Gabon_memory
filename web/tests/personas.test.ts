import { describe, expect, it } from "vitest";
import { asPersona, personaForLanguage, personaName, resolvePersona, stageSlots, stageQueue } from "../lib/personas";

describe("personnages par langue natale", () => {
  it("reconnaît OBIANG et MOUSSAVOU tels que l'API les annonce", () => {
    expect(asPersona({ id: "obiang", name: "OBIANG", language: "fang", label: "fang", avatar: "/avatars/obiang.png" })).toMatchObject({
      id: "obiang",
      language: "fang",
      avatar: "/avatars/obiang.png",
      avatarSmall: "/avatars/obiang-sm.png",
    });
    expect(asPersona({ id: "MOUSSAVOU" })?.label).toBe("yipunu");
    expect(asPersona({ id: "igondjo" })).toMatchObject({
      name: "IGONDJO",
      language: "myene",
      label: "myènè",
      avatar: "/avatars/igondjo.png",
      avatarSmall: "/avatars/igondjo-sm.png",
    });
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
    expect(personaForLanguage("myene")?.name).toBe("IGONDJO");
    expect(personaForLanguage("fr")).toBeNull();
  });

  it("suit la langue détectée quand l'API n'annonce pas de personnage, et revient à Ayem", () => {
    expect(resolvePersona(null, "fang")?.name).toBe("OBIANG");
    expect(resolvePersona(undefined, "punu")?.name).toBe("MOUSSAVOU");
    expect(resolvePersona({ id: "moussavou" }, "fang")?.name).toBe("MOUSSAVOU");
    expect(resolvePersona(null, "myene")?.name).toBe("IGONDJO");
    expect(resolvePersona(null, "fr")).toBeNull();
    expect(resolvePersona(null, undefined)).toBeNull();
  });

  it("nomme l'assistante par son personnage, Ayem sinon", () => {
    expect(personaName(personaForLanguage("fang"))).toBe("OBIANG");
    expect(personaName(null)).toBe("Ayem");
    expect(personaName(undefined)).toBe("Ayem");
  });

  it("place celui qui parle au centre et les trois autres en retrait, sans déplacer ceux qui se taisent", () => {
    expect(stageSlots(null)).toEqual({ ayem: "active", obiang: "left", moussavou: "right", igondjo: "back" });
    expect(stageSlots(personaForLanguage("fang"))).toEqual({ obiang: "active", ayem: "left", moussavou: "right", igondjo: "back" });
    expect(stageSlots(personaForLanguage("punu"))).toEqual({ moussavou: "active", obiang: "left", ayem: "right", igondjo: "back" });
    expect(stageSlots(personaForLanguage("myene"))).toEqual({ igondjo: "active", obiang: "left", moussavou: "right", ayem: "back" });
  });

  it("donne une place distincte à chacun des quatre visages", () => {
    for (const active of [null, personaForLanguage("fang"), personaForLanguage("punu"), personaForLanguage("myene")]) {
      const places = Object.values(stageSlots(active));
      expect(new Set(places).size).toBe(4);
      expect(places.filter((p) => p === "active")).toHaveLength(1);
    }
  });

  it("range les visages en attente dans l'ordre fixe, sans celui qui parle", () => {
    expect(stageQueue(null)).toEqual(["obiang", "moussavou", "igondjo"]);
    expect(stageQueue(personaForLanguage("fang"))).toEqual(["ayem", "moussavou", "igondjo"]);
    expect(stageQueue(personaForLanguage("myene"))).toEqual(["ayem", "obiang", "moussavou"]);
  });
});

