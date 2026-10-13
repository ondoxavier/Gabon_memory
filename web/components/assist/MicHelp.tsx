"use client";

import { Headphones, Lock, Mic, MicOff, RefreshCw, X } from "lucide-react";
import type { MicProblem } from "../../lib/mic-permission";

type Props = {
  problem: MicProblem;
  advisorBusy?: boolean;
  onRetry: () => void;
  /** Absent pour un conseiller ou un administrateur : pas de mise en relation proposée. */
  onAdvisor?: () => void;
  onClose: () => void;
};

const INTRO: Record<MicProblem, string> = {
  denied: "Le micro est bloqué pour ce site. Voici comment le réautoriser.",
  missing: "Aucun micro n’est reconnu sur cet appareil.",
  busy: "Le micro est déjà utilisé par une autre application.",
  unavailable: "Le micro ne peut pas être utilisé ici.",
};

/**
 * Aide illustrée quand le micro est refusé ou absent. Elle remplace la boucle
 * « touchez pour autoriser » : les tuiles et le texte fonctionnent sans micro,
 * et le conseiller reste à un toucher.
 */
export default function MicHelp({ problem, advisorBusy = false, onRetry, onAdvisor, onClose }: Props) {
  return (
    <section className="assist-mic-help" aria-labelledby="assist-mic-help-title">
      <header className="assist-mic-help-head">
        <span className="assist-mic-help-icon" aria-hidden>
          <MicOff size={28} />
        </span>
        <h2 id="assist-mic-help-title">{INTRO[problem]}</h2>
        <button type="button" className="assist-mic-help-close" onClick={onClose} aria-label="Fermer l’aide sur le micro">
          <X size={20} aria-hidden />
        </button>
      </header>

      {problem === "denied" ? (
        <ol className="assist-mic-steps">
          <li>
            <span className="assist-mic-step-icon" aria-hidden>
              <Lock size={26} />
            </span>
            <span>Touchez le cadenas, à gauche de l’adresse du site.</span>
          </li>
          <li>
            <span className="assist-mic-step-icon" aria-hidden>
              <Mic size={26} />
            </span>
            <span>Choisissez « Micro », puis « Autoriser ».</span>
          </li>
          <li>
            <span className="assist-mic-step-icon" aria-hidden>
              <RefreshCw size={26} />
            </span>
            <span>Revenez ici et touchez « Réessayer ».</span>
          </li>
        </ol>
      ) : (
        <p className="assist-mic-help-text">
          {problem === "busy"
            ? "Fermez l’application qui utilise le micro, puis touchez « Réessayer »."
            : problem === "missing"
              ? "Branchez des écouteurs avec micro, ou utilisez votre téléphone, puis touchez « Réessayer »."
              : "Vous pouvez toucher une image ou écrire votre question."}
        </p>
      )}
      {problem === "denied" && (
        <p className="assist-mic-help-text">
          Application installée sur l’écran d’accueil : autorisez le micro dans les réglages du téléphone.
        </p>
      )}
      <p className="assist-mic-help-text">En attendant, touchez une image ou écrivez votre question.</p>

      <div className="assist-mic-help-actions">
        <button type="button" className="assist-mic-retry" onClick={onRetry}>
          <RefreshCw size={20} aria-hidden /> Réessayer
        </button>
        {onAdvisor && (
          <button type="button" className="assist-advisor assist-advisor--inline" onClick={onAdvisor} disabled={advisorBusy}>
            <Headphones size={20} aria-hidden /> Parler à un conseiller
          </button>
        )}
      </div>
    </section>
  );
}
