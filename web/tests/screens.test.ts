import { describe, expect, it } from "vitest";
import { isScreenOpen, screenAccess } from "../lib/screens";

/**
 * Régression recette UX — « Offres masquées par le ComingSoonBarrier ».
 * Le backend (lib/server/crm.ts) est réel : personnalisation par segment /
 * PIN verrouillé / PUK, et souscription persistée. La barrière « bientôt »
 * n'a donc plus lieu d'être sur cet écran.
 */
describe("accès à l'écran Offres", () => {
  it("n'est plus derrière le ComingSoonBarrier", () => {
    expect(screenAccess("offers")).not.toBe("coming_soon");
    expect(screenAccess("offers")).toBe("sandbox");
    expect(isScreenOpen("offers")).toBe(true);
  });

  it("garde les autres écrans héros MVP ouverts (non-régression)", () => {
    for (const screen of ["dashboard", "assistant", "payments", "support", "kyc", "security", "notifications", "profile", "admin"]) {
      expect(isScreenOpen(screen)).toBe(true);
    }
  });
});
