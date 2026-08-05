import Image from "next/image";

type Props = {
  size?: number;
  className?: string;
  priority?: boolean;
  /** Anneau dégradé autour du portrait (hero, orbe). */
  ring?: boolean;
};

/**
 * Avatar Ahyème — conseillère gabonaise (portrait illustré).
 * `sm` sert aux petites tailles pour éviter de charger le rendu 512 px.
 */
export default function AhyemeAvatar({
  size = 32,
  className = "",
  priority = false,
  ring = false,
}: Props) {
  const src = size <= 80 ? "/brand/ahyeme-avatar-sm.png" : "/brand/ahyeme-avatar.png";
  return (
    <span
      className={`ahyeme-avatar ${ring ? "ahyeme-avatar--ring" : ""} ${className}`.trim()}
      style={{ width: size, height: size }}
    >
      <Image
        src={src}
        alt="Ahyème, conseillère Moov Africa"
        width={size}
        height={size}
        priority={priority}
        sizes={`${size}px`}
      />
    </span>
  );
}
