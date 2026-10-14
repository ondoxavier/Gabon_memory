import type { DisplayLanguage } from "./assist-tiles";

/**
 * Salutation d'accueil de l'espace assistant : à la gabonaise, dans la langue
 * d'affichage choisie, puis la formule française du moment et le prénom.
 *
 * Les salutations natives viennent toutes des corpus validés (déclencheurs des
 * présentations d'OBIANG, MOUSSAVOU et IGONDJO) : aucune n'est inventée.
 */
const NATIVE_HELLO: Partial<Record<DisplayLanguage, string>> = {
  fang: "Mbolo",
  punu: "Marambura",
  myene: "Mbolwani",
};

/** « Bonjour » de 5 h à 18 h, « Bonsoir » ensuite. */
export function frenchHello(hour: number): string {
  return hour >= 5 && hour < 18 ? "Bonjour" : "Bonsoir";
}

/** Prénom lisible : premier mot du nom affiché, casse adoucie (« Christian BEYEME » → « Christian »). */
export function firstName(displayName?: string | null): string {
  const first = (displayName || "").trim().split(/\s+/)[0] || "";
  if (!first || first.length < 2) return "";
  return first[0].toUpperCase() + first.slice(1).toLowerCase();
}

export function greeting(display: DisplayLanguage, hour: number, displayName?: string | null) {
  const name = firstName(displayName);
  const hello = frenchHello(hour);
  return {
    /** Salutation native, en tête (vide en français). */
    native: NATIVE_HELLO[display] || "",
    /** « Bonsoir, Jean » ou « Bonsoir » sans prénom connu. */
    title: name ? `${hello}, ${name}` : hello,
    /** Sous-titre : ce que l'on peut faire ici, en une phrase. */
    subtitle: "Touchez un visage pour choisir votre langue, puis posez votre question.",
  };
}
