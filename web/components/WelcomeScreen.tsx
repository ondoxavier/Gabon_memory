"use client";

import Link from "next/link";
import {
  ArrowRight,
  Headphones,
  Lock,
  Mic,
  Shield,
  Wallet,
} from "lucide-react";
import MoovLogo from "./MoovLogo";
import AhyemeAvatar from "./AhyemeAvatar";
import InstallPrompt from "./InstallPrompt";

const JOURNEY = [
  { n: "01", title: "Parlez", text: "Exprimez-vous librement." },
  { n: "02", title: "Comprenez", text: "Le système analyse et comprend." },
  { n: "03", title: "Agissez", text: "Réalisez vos opérations sans effort." },
  { n: "04", title: "Suivez", text: "Gardez un œil sur vos services." },
] as const;

const STATS = [
  { value: "1,2 s", label: "Réponse moyenne", accent: true },
  { value: "12/12", label: "Services connectés", accent: false },
  { value: "99,98 %", label: "Disponibilité", accent: false },
  { value: "24/7", label: "Assistance active", accent: false },
] as const;

/** Landing Moov Pulse — alignée maquettes Gabon Telecom / Moov Africa. */
export default function WelcomeScreen() {
  return (
    <div className="pulse-page">
      <div className="pulse-bg" aria-hidden>
        <div className="pulse-bg-curve" />
      </div>

      <header className="pulse-nav">
        <MoovLogo height={44} priority />
        <div className="pulse-nav-right">
          <span className="pulse-live">
            <i />
            Écosystème en direct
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
          <p className="pulse-eyebrow">Gabon Telecom présente Ayem</p>
          <h1 className="pulse-title">
            <span>Tout Moov.</span>
            <span className="pulse-title-accent">En un battement.</span>
          </h1>
          <p className="pulse-lead">
            Avec <b>Ayem</b> (« connaître » en fang), gérez votre <b>identité</b> et votre
            portefeuille <b>Moov Money</b> : solde, envois et retraits en démonstration —
            confirmation uniquement via <b>*555#</b>, jamais de PIN dans le chat.
          </p>
          <div className="pulse-actions">
            <Link className="pulse-btn-primary" href="/auth?mode=login">
              Entrer dans Moov Assist <ArrowRight size={18} />
            </Link>
            <Link className="pulse-btn-secondary" href="/auth?mode=register">
              Créer mon espace
            </Link>
          </div>
          <ul className="pulse-trust">
            <li>
              <Shield size={15} /> Données protégées
            </li>
            <li>
              <Mic size={15} /> Biométrie vocale
            </li>
            <li>
              <Headphones size={15} /> Assistance 24/7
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
              <small>Entièrement sécurisé</small>
            </div>
          </div>
          <span className="pulse-tag pulse-tag-id">Identité</span>
          <span className="pulse-tag pulse-tag-pay">Paiements</span>
        </div>
      </section>

      <section className="pulse-stats" aria-label="Indicateurs">
        {STATS.map((s) => (
          <div key={s.label} className="pulse-stat">
            <strong className={s.accent ? "accent" : undefined}>{s.value}</strong>
            <span>{s.label}</span>
          </div>
        ))}
      </section>

      <section className="pulse-journey">
        <div className="pulse-journey-copy">
          <p className="pulse-journey-kicker">MVP Identité + Moov Money</p>
          <h2>De votre compte au portefeuille.</h2>
          <p>
            Ayem (Moov Assist) vous aide sur l’identité client et les données Moov Money :
            solde, historiques et opérations sandbox — un seul interlocuteur, à la voix ou
            par écrit.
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
