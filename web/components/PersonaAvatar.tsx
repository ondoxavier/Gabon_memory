import AhyemeAvatar from "./AhyemeAvatar";
import type { Persona } from "../lib/personas";

type Props = {
  persona?: Persona | null;
  size?: number;
  className?: string;
  priority?: boolean;
};

/**
 * Visage qui porte la réponse : le personnage de la langue natale quand l'API
 * en annonce un (OBIANG, MOUSSAVOU), Ayem sinon. Les avatars des personnages
 * sont des SVG légers servis depuis /avatars/, sans chargement différé.
 */
export default function PersonaAvatar({ persona, size = 32, className = "", priority = false }: Props) {
  if (!persona) return <AhyemeAvatar size={size} className={className} priority={priority} />;
  return (
    <span
      className={`ahyeme-avatar persona-avatar persona-avatar--${persona.id} ${className}`.trim()}
      style={{ width: size, height: size }}
      title={`${persona.name}, ${persona.label}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={persona.avatar} alt={`${persona.name}, personnage ${persona.label} d’Ayem`} width={size} height={size} />
    </span>
  );
}
