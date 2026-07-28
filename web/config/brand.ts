export const brand = {
  company: "Gabon Telecom",
  product: "Moov Assist",
  tagline: "L’assistance claire, disponible quand vous en avez besoin.",
  description:
    "Moov Assist accompagne les clients Gabon Telecom pour les forfaits, Moov Money et l’assistance client.",
  palette: {
    brand: { blue: "#0966D8", blueDeep: "#003D98", orange: "#FF6500", orangeHot: "#FF8A00" },
    surface: { ivory: "#FFFAF1", canvas: "#F8F9FC", panel: "#FFFFFF", dark: "#03142F" },
    signal: { positive: "#00A86B", information: "#00B9D8", warning: "#FF8A00", danger: "#E93C3C" },
    chart: ["#0966D8", "#FF6500", "#00A86B", "#00B9D8", "#6C63FF"],
  },
  motion: {
    fast: 180,
    standard: 320,
    reveal: 620,
    easing: [0.22, 1, 0.36, 1],
  },
  logo: "/brand/moov_africa_logo.png",
  favicon: "/icons/icon.svg",
  contact: {
    support: "222",
    website: "https://www.moov-africa.ga",
  },
  questions: [
    "Quels forfaits internet sont disponibles ?",
    "Comment utiliser Moov Money ?",
    "Comment contacter l’assistance ?",
  ],
  seo: {
    title: "Moov Pulse — Gabon Telecom",
    description:
      "Tout Moov en un battement : voix, Moov Money, identité et assistance réunis dans une expérience conçue pour le Gabon.",
  },
} as const;

export type BrandConfig = typeof brand;
