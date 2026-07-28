"use client";

import Link from "next/link";
import { ArrowRight, Fingerprint, Headphones, ShieldCheck, WalletCards } from "lucide-react";
import { ReactLenis } from "lenis/react";
import { motion, useReducedMotion } from "motion/react";
import MoovLogo from "./MoovLogo";
import { DemoControl, JourneyTransition, LiveSignal, MetricTicker, PulseOrb } from "./PulsePrimitives";

export default function WelcomeScreen() {
  const reduced = useReducedMotion();
  return (
    <ReactLenis root options={{ duration: reduced ? 0 : 1.05, smoothWheel: !reduced }}>
      <div className="pulse-welcome">
        <div className="equator-grid" aria-hidden><i /><i /><i /><i /><i /></div>
        <header className="pulse-topbar">
          <Link href="/" aria-label="Accueil Moov Assist"><MoovLogo height={58} priority plate /></Link>
          <div className="pulse-top-actions"><LiveSignal /><Link href="/auth?mode=login">Se connecter <ArrowRight size={15} /></Link></div>
        </header>

        <main>
          <section className="pulse-hero">
            <motion.div className="pulse-hero-copy" initial={{ opacity: 0, x: -28 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: .7, ease: [0.22, 1, 0.36, 1] }}>
              <DemoControl />
              <p className="pulse-kicker">GABON TELECOM PRÉSENTE</p>
              <h1>Tout Moov.<br /><em>En un battement.</em></h1>
              <p className="pulse-lead">Votre voix devient une action. Envoyez, vérifiez, comprenez et résolvez — avec une intelligence conçue pour le Gabon.</p>
              <div className="pulse-actions">
                <Link className="pulse-primary" href="/auth?mode=login">Entrer dans Moov Assist <ArrowRight /></Link>
                <Link className="pulse-secondary" href="/auth?mode=register">Créer mon espace</Link>
              </div>
              <div className="pulse-proof"><span><ShieldCheck /> Données protégées</span><span><Fingerprint /> Biométrie locale</span><span><Headphones /> Assistance 24/7</span></div>
            </motion.div>
            <motion.div className="pulse-hero-visual" initial={{ opacity: 0, scale: .82 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: .9, delay: .12, ease: [0.22, 1, 0.36, 1] }}>
              <div className="orbit orbit-one"><span>Money</span></div>
              <div className="orbit orbit-two"><span>Identité</span></div>
              <PulseOrb state="speaking" level={.45} />
              <div className="floating-card float-money"><WalletCards /><span><b>75 000 FCFA</b><small>Transfert reçu</small></span></div>
              <div className="floating-card float-trust"><ShieldCheck /><span><b>Compte protégé</b><small>Score 92/100</small></span></div>
            </motion.div>
          </section>

          <section className="pulse-metrics" aria-label="Indicateurs de service">
            <MetricTicker value="1,2 s" label="Réponse moyenne" accent />
            <MetricTicker value="12/12" label="Services connectés" />
            <MetricTicker value="99,98 %" label="Disponibilité" />
            <MetricTicker value="24/7" label="Assistance active" />
          </section>

          <section className="pulse-journey">
            <div className="section-intro"><span>UNE EXPÉRIENCE CONTINUE</span><h2>De votre intention<br />à la solution.</h2><p>Plus de menus complexes. Moov Pulse relie chaque service dans un seul parcours fluide.</p></div>
            <div className="journey-grid">
              <JourneyTransition index="01" title="Parlez" text="Posez votre question naturellement." />
              <JourneyTransition index="02" title="Comprenez" text="Une réponse claire, vérifiée et contextualisée." />
              <JourneyTransition index="03" title="Agissez" text="Paiement, identité ou assistance sans rupture." />
              <JourneyTransition index="04" title="Suivez" text="Chaque action reste visible et traçable." />
            </div>
          </section>

          <section className="pulse-final">
            <PulseOrb state="listening" size="small" />
            <div><span>PRÊT À VOUS ÉCOUTER</span><h2>Le futur des services Moov<br />commence par votre voix.</h2></div>
            <Link className="pulse-primary" href="/auth?mode=login">Démarrer <ArrowRight /></Link>
          </section>
        </main>
      </div>
    </ReactLenis>
  );
}
