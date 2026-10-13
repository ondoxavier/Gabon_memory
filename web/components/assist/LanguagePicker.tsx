"use client";

import { ArrowRight, Check, Volume2, X } from "lucide-react";
import PersonaAvatar from "../PersonaAvatar";
import { stagePersona } from "../../lib/personas";
import type { DisplayLanguage } from "../../lib/assist-tiles";
import { useDialogFocus } from "./useDialogFocus";

type Choice = {
  lang: DisplayLanguage;
  name: string;
  language: string;
  /** Nom accessible du visage : reprend le nom et la langue écrits, et dit ce que fait le toucher. */
  label: string;
};

const CHOICES: readonly Choice[] = [
  { lang: "fr", name: "Ayem", language: "Français", label: "Écouter Ayem, en français" },
  { lang: "fang", name: "OBIANG", language: "Fang", label: "Écouter OBIANG, en fang" },
  { lang: "punu", name: "MOUSSAVOU", language: "Yipunu", label: "Écouter MOUSSAVOU, en yipunu" },
];

const PERSONA_OF: Record<DisplayLanguage, "ayem" | "obiang" | "moussavou"> = {
  fr: "ayem",
  fang: "obiang",
  punu: "moussavou",
};

type Props = {
  /** Langue d'affichage sélectionnée (null au premier usage). */
  selected: DisplayLanguage | null;
  /** Visage dont la présentation est en cours de lecture ou de chargement. */
  playing: DisplayLanguage | null;
  onPick: (lang: DisplayLanguage) => void;
  onClose: () => void;
};

/**
 * Écran « Ma langue » : trois grands visages. Le toucher débloque le son et
 * fait entendre la présentation du personnage : la prise enregistrée d'OBIANG
 * ou de MOUSSAVOU, l'accueil d'Ayem en français. Le choix ne règle que
 * l'affichage (ordre des images et des consignes) ; la langue de réponse reste
 * décidée à chaque tour d'après ce que la personne dit.
 */
export default function LanguagePicker({ selected, playing, onPick, onClose }: Props) {
  const dialogRef = useDialogFocus<HTMLDivElement>(true, onClose);
  const chosen = CHOICES.find((c) => c.lang === selected);

  return (
    <div className="assist-lang-overlay">
      <div
        ref={dialogRef}
        className="assist-lang-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="assist-lang-title"
        aria-describedby="assist-lang-help"
      >
        <button type="button" className="assist-lang-close" onClick={onClose} aria-label="Fermer l’écran Ma langue">
          <X size={22} aria-hidden />
        </button>
        <h2 id="assist-lang-title" className="assist-lang-title">
          Ma langue
        </h2>
        <p id="assist-lang-help" className="assist-lang-help">
          Touchez un visage pour l’écouter. Vous pourrez toujours parler dans la langue de votre choix.
        </p>
        <div className="assist-lang-faces" role="group" aria-label="Choisir la langue d’affichage">
          {CHOICES.map((choice) => {
            const isSelected = selected === choice.lang;
            const isPlaying = playing === choice.lang;
            return (
              <button
                key={choice.lang}
                type="button"
                className={`assist-lang-face${isSelected ? " is-selected" : ""}${isPlaying ? " is-playing" : ""}`}
                aria-pressed={isSelected}
                aria-label={choice.label}
                onClick={() => onPick(choice.lang)}
              >
                {/* Le portrait est décoratif ici : le nom et la langue écrits le nomment déjà. */}
                <span className="assist-lang-portrait" aria-hidden>
                  <PersonaAvatar persona={stagePersona(PERSONA_OF[choice.lang])} size={128} priority />
                  <span className="assist-lang-badge-icon" aria-hidden>
                    {isSelected ? <Check size={22} strokeWidth={3} /> : <Volume2 size={22} />}
                  </span>
                </span>
                <span className="assist-lang-text">
                  <span className="assist-lang-name">{choice.name}</span>
                  <span className="assist-lang-language">{choice.language}</span>
                </span>
              </button>
            );
          })}
        </div>
        <button type="button" className="assist-lang-continue" onClick={onClose}>
          {chosen ? `Continuer avec ${chosen.name}` : "Continuer en français"}
          <ArrowRight size={22} aria-hidden />
        </button>
      </div>
    </div>
  );
}
