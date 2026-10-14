import { describe, expect, it } from "vitest";
import { firstName, frenchHello, greeting } from "../lib/assist-greeting";

describe("salutation de l'espace assistant", () => {
  it("dit bonjour le jour et bonsoir le soir", () => {
    expect(frenchHello(9)).toBe("Bonjour");
    expect(frenchHello(17)).toBe("Bonjour");
    expect(frenchHello(18)).toBe("Bonsoir");
    expect(frenchHello(2)).toBe("Bonsoir");
  });

  it("garde le prénom, en casse adoucie", () => {
    expect(firstName("Christian BEYEME")).toBe("Christian");
    expect(firstName("JEAN Direl")).toBe("Jean");
    expect(firstName("")).toBe("");
  });

  it("salue dans la langue choisie avec une formule validée", () => {
    expect(greeting("fang", 10, "Jean Direl")).toMatchObject({ native: "Mbolo", title: "Bonjour, Jean" });
    expect(greeting("punu", 20, "Jean Direl").native).toBe("Marambura");
    expect(greeting("myene", 20, null)).toMatchObject({ native: "Mbolwani", title: "Bonsoir" });
    expect(greeting("fr", 10, "Jean").native).toBe("");
  });

  it("aucun tiret cadratin", () => {
    const g = greeting("fang", 10, "Jean");
    expect(`${g.native} ${g.title} ${g.subtitle}`).not.toMatch(/—/);
  });
});
