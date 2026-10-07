import { describe, expect, it } from "vitest";
import { GABON_LOCAL_PHONE, normalizeGabonPhone } from "../lib/provisional-users";

/**
 * Régression recette UX — « Passkey bloqué par numéro invalide ».
 * Les deux routes /api/webauthn/{register,authenticate}/options utilisaient une
 * regex dupliquée et non normalisée (`/^0[1-7]\d{7}$/`, sans passage par
 * normalizeGabonPhone), ce qui rejetait des numéros gabonais réels acceptés
 * partout ailleurs (ex. 06123456). Ce test verrouille le prédicat désormais
 * partagé (normalizeGabonPhone + GABON_LOCAL_PHONE) utilisé identiquement
 * dans les deux routes.
 */
describe("validation du numéro gabonais pour l'inscription/authentification WebAuthn", () => {
  it("accepte +241XXXXXXXX, 241XXXXXXXX et 0XXXXXXXX pour le même numéro", () => {
    const variants = ["+241 06123456", "24106123456", "06123456"];
    const canonical = variants.map((raw) => normalizeGabonPhone(raw));
    canonical.forEach((phone) => expect(GABON_LOCAL_PHONE.test(phone)).toBe(true));
    expect(new Set(canonical).size).toBe(1);
    expect(canonical[0]).toBe("06123456");
  });

  it("accepte un numéro local saisi sans le 0 initial (format XXXXXXXX)", () => {
    const phone = normalizeGabonPhone("61234567");
    expect(GABON_LOCAL_PHONE.test(phone)).toBe(true);
    expect(phone).toBe("061234567");
  });

  it("rejette un numéro hors plan de numérotation gabonais", () => {
    expect(GABON_LOCAL_PHONE.test(normalizeGabonPhone("09123456"))).toBe(false);
  });

  it("rejette un numéro trop court ou non numérique", () => {
    expect(GABON_LOCAL_PHONE.test(normalizeGabonPhone("0612"))).toBe(false);
    expect(GABON_LOCAL_PHONE.test(normalizeGabonPhone("abcdefg"))).toBe(false);
  });
});
