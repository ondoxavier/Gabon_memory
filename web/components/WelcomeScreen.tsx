"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Headphones,
  KeyRound,
  Languages,
  Lock,
  Shield,
  Volume2,
  Wallet,
} from "lucide-react";
import MoovLogo from "./MoovLogo";
import AhyemeAvatar from "./AhyemeAvatar";
import InstallPrompt from "./InstallPrompt";
import { speakFrenchAsAyem } from "../lib/browser-voice";

const JOURNEY = [
  { n: "01", title: "Parlez", text: "Exprimez-vous librement." },
  { n: "02", title: "Comprenez", text: "Le système analyse et comprend." },
  { n: "03", title: "Agissez", text: "Réalisez vos opérations sans effort." },
  { n: "04", title: "Suivez", text: "Gardez un œil sur vos services." },
] as const;

/**
 * Repères du service, sans chiffre : l'ancienne bande affichait des indicateurs
 * (délai, disponibilité, nombre de services) qu'aucune mesure ne sourçait.
 * Chaque libellé ci-dessous décrit une fonction réellement en place.
 */
const FEATURES = [
  { title: "À la voix ou par écrit", text: "Parlez ou écrivez, comme vous préférez." },
  { title: "Quatre visages", text: "Ayem en français, OBIANG en fang, MOUSSAVOU en yipunu, IGONDJO en myènè." },
  { title: "Code PIN protégé", text: "Jamais demandé dans la conversation." },
  { title: "Conseiller sur demande", text: "Ayem ouvre un dossier, un conseiller vous recontacte." },
] as const;

/** Présentation parlée de l'accueil, lue par une voix féminine française (règle voix 4). */
const WELCOME_SPOKEN =
  "Bienvenue. Je suis Ayem, l’assistante virtuelle de Moov Money. " +
  "Touchez « Entrer dans Moov Assist » pour commencer. " +
  "Vous pourrez me parler en français ; OBIANG vous répond en fang, MOUSSAVOU vous accueille en yipunu et IGONDJO en myènè.";

/** Landing Moov Pulse : identité Moov Money (logo officiel moovmoney.ga). */
export default function WelcomeScreen() {
  const [listening, setListening] = useState(false);
  const [voiceMissing, setVoiceMissing] = useState(false);

  const listen = async () => {
    if (listening) {
      window.speechSynthesis?.cancel();
      setListening(false);
      return;
    }
    const ok = await speakFrenchAsAyem(WELCOME_SPOKEN, {
      onStart: () => setListening(true),
      onEnd: () => setListening(false),
    });
    setVoiceMissing(!ok);
  };

  return (
    <div className="pulse-page">
      <div className="pulse-bg" aria-hidden>
        <div className="pulse-bg-curve" />
      </div>

      <header className="pulse-nav">
        <MoovLogo height={44} priority />
        <div className="pulse-nav-right">
          <span className="pulse-live">
            <i aria-hidden />
            Service de démonstration
          </span>
          <Link className="pulse-nav-login" href="/auth?mode=login">
            Se connecter <ArrowRight size={16} />
          </Link>
        </div>
      </header>

      <section className="pulse-hero">
        <div className="pulse-hero-copy">
          <span className="pulse-badge">
            <Lock size={13} strokeWidth={2.4} />
            Mode démonstration sécurisé
          </span>
          <p className="pulse-eyebrow">Moov Money présente Ayem</p>
          <h1 className="pulse-title">
            <span>Tout Moov.</span>
            <span className="pulse-title-accent">En un battement.</span>
          </h1>
          <p className="pulse-lead">
            Avec <b>Ayem</b> (« connaître » en fang), gérez votre <b>identité</b> et votre
            portefeuille <b>Moov Money</b> : solde, envois et retraits en démonstration.
            Confirmation uniquement via <b>*555#</b>, jamais de PIN dans le chat.
          </p>
          <div className="pulse-actions">
            <Link className="pulse-btn-primary" href="/auth?mode=login">
              Entrer dans Moov Assist <ArrowRight size={18} />
            </Link>
            <Link className="pulse-btn-secondary" href="/auth?mode=register">
              Créer mon espace
            </Link>
          </div>
          <button type="button" className="pulse-listen" onClick={() => void listen()} aria-pressed={listening}>
            <Volume2 size={20} aria-hidden />
            {listening ? "Arrêter la lecture" : "Écouter la présentation"}
          </button>
          {voiceMissing && (
            <p className="pulse-listen-note" role="status">
              La lecture à voix haute n’est pas disponible sur cet appareil.
            </p>
          )}
          <ul className="pulse-trust">
            <li>
              <KeyRound size={15} aria-hidden /> Confirmation par *555#
            </li>
            <li>
              <Languages size={15} aria-hidden /> Accueil en français, fang, yipunu et myènè
            </li>
            <li>
              <Headphones size={15} aria-hidden /> Conseiller sur demande
            </li>
          </ul>
        </div>

        <div className="pulse-visual" aria-hidden>
          <div className="pulse-orbit pulse-orbit-a" />
          <div className="pulse-orbit pulse-orbit-b" />
          <div className="pulse-orbit pulse-orbit-c" />
          <div className="pulse-orb">
            <span>Ayem</span>
          </div>
          <div className="pulse-chip pulse-chip-ahyeme">
            <AhyemeAvatar size={38} ring priority />
            <div>
              <strong>Ayem</strong>
              <small>Assistante virtuelle · vocale</small>
            </div>
          </div>
          <div className="pulse-chip pulse-chip-wallet">
            <Wallet size={16} />
            <div>
              <strong>Solde Moov Money</strong>
              <small>Portefeuille démo</small>
            </div>
          </div>
          <div className="pulse-chip pulse-chip-safe">
            <Shield size={16} />
            <div>
              <strong>Compte protégé</strong>
              <small>Code PIN jamais demandé</small>
            </div>
          </div>
          <span className="pulse-tag pulse-tag-id">Identité</span>
          <span className="pulse-tag pulse-tag-pay">Paiements</span>
        </div>
      </section>

      <section className="pulse-stats pulse-features" aria-label="Ce que propose Ayem">
        {FEATURES.map((f) => (
          <div key={f.title} className="pulse-stat">
            <strong>{f.title}</strong>
            <span>{f.text}</span>
          </div>
        ))}
      </section>

      <section className="pulse-journey">
        <div className="pulse-journey-copy">
          <p className="pulse-journey-kicker">MVP Identité + Moov Money</p>
          <h2>De votre compte au portefeuille.</h2>
          <p>
            Ayem (Moov Assist) vous aide sur l’identité client et les données Moov Money :
            solde, historiques et opérations de démonstration. Un seul interlocuteur, à la
            voix ou par écrit.
          </p>
          <Link className="pulse-nav-login" href="/auth?mode=login">
            Accéder à mon espace <ArrowRight size={16} />
          </Link>
        </div>
        <div className="pulse-journey-grid">
          {JOURNEY.map((step) => (
            <article key={step.n} className="pulse-step">
              <span>{step.n}</span>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="pulse-cta-banner">
        <div className="pulse-cta-mark" aria-hidden />
        <div className="pulse-cta-text">
          <p>Prêt à vous lancer</p>
          <h2>Le futur de Moov Money commence par votre voix.</h2>
        </div>
        <Link className="pulse-cta-btn" href="/auth?mode=login">
          Démarrer <ArrowRight size={18} />
        </Link>
      </section>

      <footer className="pulse-foot">
        <InstallPrompt compact />
        <p className="assist-cdc">
          POC Kimba Connect · CDC-MM-BOT-2026-03 · MVP Identité + Moov Money
        </p>
      </footer>
    </div>
  );
}
