import Image from "next/image";

type Props = {
  /** Hauteur visuelle du logo (largeur auto). */
  height?: number;
  /** Variante : losange Moov Money (défaut, logo officiel moovmoney.ga) ou wordmark Moov Africa. */
  variant?: "money" | "moov";
  /** Fond clair pour lisibilité sur thème sombre. */
  plate?: boolean;
  className?: string;
  priority?: boolean;
};

const ASSETS = {
  money: { src: "/brand/moov_money_logo.png", alt: "Moov Money", ratio: 306 / 276 },
  moov: { src: "/brand/moov_africa_logo.png", alt: "Moov Africa", ratio: 1 },
} as const;

/** Logo officiel Moov Money (source : moovmoney.ga). */
export default function MoovLogo({
  height = 40,
  variant = "money",
  plate = false,
  className = "",
  priority = false,
}: Props) {
  const asset = ASSETS[variant];
  const width = Math.round(height * asset.ratio);

  const img = (
    <Image
      src={asset.src}
      alt={asset.alt}
      width={width}
      height={height}
      priority={priority}
      className={`moov-logo-img ${className}`.trim()}
      style={{ width, height, objectFit: "contain" }}
    />
  );

  if (plate) {
    return <span className="moov-logo-plate">{img}</span>;
  }
  return img;
}
