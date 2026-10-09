import PersonaAvatar from "./PersonaAvatar";
import { STAGE_IDS, stagePersona, stageSlots, type Persona } from "../lib/personas";

/**
 * Les trois visages de l'assistante (Ayem, OBIANG, MOUSSAVOU) toujours montés,
 * pour que chaque changement soit une transition et non un remplacement d'image.
 *
 * - `PersonaFaces` vit dans l'orbe : le visage actif apparaît en fondu, les deux
 *   autres s'effacent légèrement agrandis et flous.
 * - `PersonaPeers` vit derrière l'orbe : les deux visages inactifs se tiennent en
 *   retrait de part et d'autre ; celui qui prend la parole glisse vers le centre
 *   et disparaît derrière l'orbe, l'ancien en ressort pour prendre sa place.
 */
export function PersonaFaces({ active, size }: { active?: Persona | null; size: number }) {
  const slots = stageSlots(active);
  return (
    <span className="persona-faces" aria-hidden>
      {STAGE_IDS.map((id) => (
        <PersonaAvatar
          key={id}
          persona={stagePersona(id)}
          size={size}
          priority
          className={`assist-orb-face persona-face ${slots[id] === "active" ? "is-active" : ""}`}
        />
      ))}
    </span>
  );
}

export function PersonaPeers({ active }: { active?: Persona | null }) {
  const slots = stageSlots(active);
  return (
    <span className="persona-peers" aria-hidden>
      {STAGE_IDS.map((id) => (
        <PersonaAvatar
          key={id}
          persona={stagePersona(id)}
          size={80}
          className={`persona-peer persona-peer--${slots[id]}`}
        />
      ))}
    </span>
  );
}
