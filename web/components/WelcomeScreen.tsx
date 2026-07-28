"use client";

import Link from "next/link";
import {
  ArrowRight,
  Building2,
  Headphones,
  Shield,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import InstallPrompt from "./InstallPrompt";
import MoovLogo from "./MoovLogo";

const KPIS: { value: string; label: string; accent?: boolean }[] = [
  { value: "1,2 s", label: "Réponse moyenne", accent: true },
  { value: "12/12", label: "Services connectés" },
  { value: "99,98 %", label: "Disponibilité" },
  { value: "24/7", label: "Assistance active" },
];

const STEPS = [
  {
    n: "01",
    title: "Parlez",
    desc: "Posez votre question naturellement.",
  },
  {
    n: "02",
    title: "Comprenez",
    desc: "Une réponse claire, vérifiée et contextualisée.",
  },
  {
    n: "03",
    title: "Agissez",
    desc: "Paiement, identité ou assistance sans rupture.",
  },
  {
    n: "04",
    title: "Suivez",
    desc: "Chaque action reste visible et traçable.",
  },
] as const;

/** Écran de présentation — landing Moov Assist / Moov Pulse. */
export default function WelcomeScreen() {
  return (
    <div className="lp">
      <div className="lp-bg" aria-hidden>
        <svg className="lp-waves" viewBox="0 0 1440 900" preserveAspectRatio="none">
          <path
            d="M-40 180C180 40 360 320 560 220C760 120 920 40 1120 160C1280 250 1400 120 1520 80"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.2"
          />
          <path
            d="M-40 420C200 520 380 280 580 360C780 440 960 560 1160 420C1320 320 1420 480 1520 520"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.2"
          />
          <path
            d="M-40 680C160 600 340 760 540 700C740 640 900 560 1100 640C1280 700 1400 620 1520 660"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
          />
        </svg>
      </div>

      <header className="lp-nav">
        <Link href="/" className="lp-nav-brand" aria-label="Moov Africa">
          <MoovLogo height={40} priority />
        </Link>
        <div className="lp-nav-meta">
          <span className="lp-live">
            <i aria-hidden />
            Écosystème en direct
          </span>
          <span className="lp-nav-count">10 services connectés</span>
          <Link className="lp-nav-login" href="/auth?mode=login">
            Se connecter
            <ArrowRight size={16} aria-hidden />
          </Link>
        </div>
      </header>

      <main>
        <section className="lp-hero">
          <div className="lp-hero-copy">
            <span className="lp-badge">
              <Sparkles size={14} aria-hidden />
              Mode démonstration sécurisé
            </span>
            <p className="lp-overline">Gabon Telecom présente</p>
            <h1 className="lp-title">
              <span>Tout Moov.</span>
              <span className="lp-title-accent">En un battement.</span>
            </h1>
            <p className="lp-lead">
              Votre voix devient une action. Envoyez, vérifiez, comprenez et
              résolvez — avec une intelligence conçue pour le Gabon.
            </p>
            <div className="lp-actions">
              <Link className="lp-btn-primary" href="/auth?mode=login">
                Entrer dans Moov Assist
                <ArrowRight size={18} aria-hidden />
              </Link>
              <Link className="lp-btn-secondary" href="/auth?mode=register">
                Créer mon espace
              </Link>
            </div>
            <ul className="lp-trust">
              <li>
                <Shield size={16} aria-hidden />
                Données protégées
              </li>
              <li>
                <Building2 size={16} aria-hidden />
                Stabilité locale
              </li>
              <li>
                <Headphones size={16} aria-hidden />
                Assistance 24/7
              </li>
            </ul>
          </div>

          <div className="lp-orbit" aria-hidden>
            <div className="lp-orbit-ring lp-orbit-ring-a" />
            <div className="lp-orbit-ring lp-orbit-ring-b" />
            <div className="lp-orbit-ring lp-orbit-ring-c" />
            <div className="lp-orb" />
            <div className="lp-float lp-float-a">
              <span className="lp-float-ico lp-float-ico-blue" />
              <span>
                <strong>75 000 FCFA</strong>
                Transfert reçu
              </span>
            </div>
            <div className="lp-float lp-float-b">
              <ShieldCheck size={18} className="lp-float-shield" />
              <span>
                <strong>Compte protégé</strong>
              </span>
            </div>
            <span className="lp-orbit-label lp-orbit-label-a">My Pulse</span>
            <span className="lp-orbit-label lp-orbit-label-b">Assist</span>
          </div>
        </section>

        <section className="lp-pulse" aria-labelledby="lp-pulse-heading">
          <div className="lp-kpis">
            {KPIS.map((kpi) => (
              <div key={kpi.label} className="lp-kpi">
                <strong className={kpi.accent ? "accent" : undefined}>{kpi.value}</strong>
                <span>{kpi.label}</span>
              </div>
            ))}
          </div>

          <div className="lp-experience">
            <div className="lp-experience-copy">
              <p className="lp-section-label">Une expérience continue</p>
              <h2 id="lp-pulse-heading">De votre intention à la solution.</h2>
              <p>
                Plus de menus complexes. Moov Pulse relie chaque service dans un
                seul parcours fluide.
              </p>
            </div>
            <div className="lp-steps">
              {STEPS.map((step) => (
                <article key={step.n} className="lp-step">
                  <span className="lp-step-n">{step.n}</span>
                  <h3>{step.title}</h3>
                  <p>{step.desc}</p>
                  <i className="lp-step-deco" aria-hidden />
                </article>
              ))}
            </div>
          </div>

          <div className="lp-banner">
            <div className="lp-banner-brand">
              <span className="lp-banner-eyebrow">Prêt à vous écouter</span>
              <div className="lp-banner-mark">
                <i aria-hidden />
                Moov Pulse
              </div>
            </div>
            <p className="lp-banner-copy">
              Le futur des services Moov commence par votre voix.
            </p>
            <Link className="lp-banner-cta" href="/auth?mode=login">
              Démarrer
              <ArrowRight size={18} aria-hidden />
            </Link>
          </div>
        </section>

        <footer className="lp-footer">
          <InstallPrompt />
          <p className="lp-demo">
            Démo POC : <code>06123456</code> · <code>06123457</code> ·{" "}
            <code>06123458</code> — OTP <code>123456</code>
          </p>
          <p className="assist-cdc">POC Kimba Connect · CDC-MM-BOT-2026-03</p>
        </footer>
      </main>
    </div>
  );
}
