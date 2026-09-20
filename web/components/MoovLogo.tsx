import Image from "next/image";

type Props = {
  /** Hauteur visuelle du logo (largeur auto). */
  height?: number;
  /** Variante du logo officiel Moov Money (moovmoney.ga). */
  variant?: "money";
  /** Fond clair pour lisibilité sur thème sombre. */
  plate?: boolean;
  className?: string;
  priority?: boolean;
};

const ASSETS = {
  money: { src: "/brand/moov_money_logo.png", alt: "Moov Money", ratio: 306 / 276 },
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
