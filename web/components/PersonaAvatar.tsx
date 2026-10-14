import AhyemeAvatar from "./AhyemeAvatar";
import type { Persona } from "../lib/personas";

type Props = {
  persona?: Persona | null;
  size?: number;
  className?: string;
  priority?: boolean;
  /** Anneau dégradé autour du portrait (barre d'en-tête, hero). */
  ring?: boolean;
};

/**
 * Visage qui porte la réponse : le personnage de la langue natale quand l'API
 * en annonce un (OBIANG, MOUSSAVOU, IGONDJO), Ayem sinon. Les portraits des personnages
 * sont servis depuis /avatars/ ; comme pour Ayem, le rendu 160 px suffit aux
 * petites tailles.
 */
export default function PersonaAvatar({ persona, size = 32, className = "", priority = false, ring = false }: Props) {
  if (!persona) return <AhyemeAvatar size={size} className={className} priority={priority} ring={ring} />;
  return (
    <span
      className={`ahyeme-avatar persona-avatar persona-avatar--${persona.id} ${ring ? "ahyeme-avatar--ring" : ""} ${className}`
        .replace(/\s+/g, " ")
        .trim()}
      style={{ width: size, height: size }}
      title={`${persona.name}, ${persona.label}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={size <= 80 ? persona.avatarSmall : persona.avatar} alt={`${persona.name}, personnage ${persona.label} d’Ayem`} width={size} height={size} />
    </span>
  );
}
