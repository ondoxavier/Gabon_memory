import PersonaAvatar from "./PersonaAvatar";
import { STAGE_IDS, stagePersona, stageQueue, stageSlots, type Persona, type StageId } from "../lib/personas";

/**
 * Les quatre visages de l'assistante (Ayem, OBIANG, MOUSSAVOU, IGONDJO) restent
 * montés : chaque changement de voix est une transition, jamais un remplacement.
 *
 * - `PersonaFaces` vit dans l'orbe : le visage qui parle apparaît en fondu, les
 *   autres s'effacent, légèrement agrandis et flous.
 * - `PersonaPeers` pose les visages en attente en petits satellites sur le bord
 *   inférieur droit de l'orbe, discrets et toujours à la même place relative :
 *   celui qui prend la parole glisse vers le centre et s'y fond, l'ancien en
 *   ressort et reprend son rang. Toucher un satellite donne la parole à ce
 *   personnage : c'est la seule façon de choisir sa langue, sans écran à part.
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

export function PersonaPeers({
  active,
  onSelect,
}: {
  active?: Persona | null;
  /** Toucher un visage en attente : ce personnage prend aussitôt la parole. */
  onSelect?: (id: StageId) => void;
}) {
  const queue = stageQueue(active);
  return (
    <span className="persona-sats">
      {STAGE_IDS.map((id) => {
        const rank = queue.indexOf(id);
        const persona = stagePersona(id);
        const label = persona ? `Parler avec ${persona.name}, en ${persona.label}` : "Parler avec Ayem, en français";
        const waiting = rank >= 0;
        return (
          <button
            key={id}
            type="button"
            className={`persona-sat ${waiting ? `is-rank-${rank}` : "is-speaking"}`}
            onClick={onSelect ? () => onSelect(id) : undefined}
            tabIndex={waiting && onSelect ? 0 : -1}
            aria-hidden={!waiting || !onSelect}
            aria-label={label}
            title={persona ? persona.name : "Ayem"}
          >
            <PersonaAvatar persona={persona} size={64} />
          </button>
        );
      })}
    </span>
  );
}
