"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Headphones, KeyRound, Languages, Volume2 } from "lucide-react";
import MoovLogo from "./MoovLogo";
import PersonaAvatar from "./PersonaAvatar";
import InstallPrompt from "./InstallPrompt";
import { personaForLanguage } from "../lib/personas";
import { speakFrenchAsAyem } from "../lib/browser-voice";

/** Présentation d'accueil enregistrée avec la voix conçue d'Ayem (règle voix 4). */
const WELCOME_AUDIO = "/voice/ayem-bienvenue.mp3";

/** Même texte, lu par la voix féminine française du navigateur si le fichier ne peut être joué. */
const WELCOME_SPOKEN =
  "Bonjour, je suis Ayem, l’assistante virtuelle de Moov Money. Touchez « Entrer » pour commencer. " +
  "Vous pourrez me parler en français. OBIANG vous répond en fang, MOUSSAVOU en yipunu, et IGONDJO en myènè.";

/** Les quatre visages, autour de l'orbe : qui parle, dans quelle langue. */
const FACES = [
  { key: "ayem", persona: null, name: "Ayem", lang: "Français", spot: "pulse-chip-ahyeme" },
  { key: "obiang", persona: personaForLanguage("fang"), name: "OBIANG", lang: "Fang", spot: "pulse-chip-wallet" },
  { key: "moussavou", persona: personaForLanguage("punu"), name: "MOUSSAVOU", lang: "Yipunu", spot: "pulse-chip-safe" },
  { key: "igondjo", persona: personaForLanguage("myene"), name: "IGONDJO", lang: "Myènè", spot: "pulse-chip-igondjo" },
] as const;

/** Accueil Moov Money : une promesse, deux portes d'entrée, la voix d'Ayem, les quatre visages. */
export default function WelcomeScreen() {
  const [listening, setListening] = useState(false);
  const [voiceMissing, setVoiceMissing] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => () => audioRef.current?.pause(), []);

  const stop = () => {
    audioRef.current?.pause();
    window.speechSynthesis?.cancel();
    setListening(false);
  };

  const fallback = async () => {
    const ok = await speakFrenchAsAyem(WELCOME_SPOKEN, {
      onStart: () => setListening(true),
      onEnd: () => setListening(false),
    });
    if (!ok) setListening(false);
    setVoiceMissing(!ok);
  };

  const listen = () => {
    if (listening) return stop();
    // La vraie voix d'Ayem (fichier enregistré) ; la voix du navigateur n'est qu'un repli.
    const audio = audioRef.current ?? new Audio(WELCOME_AUDIO);
    audioRef.current = audio;
    audio.currentTime = 0;
    audio.onended = () => setListening(false);
    audio.onerror = () => void fallback();
    setListening(true);
    void audio.play().catch(() => void fallback());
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
          <p className="pulse-eyebrow">Moov Money présente Ayem</p>
          <h1 className="pulse-title">
            <span>Tout Moov.</span>
            <span className="pulse-title-accent">En un battement.</span>
          </h1>
          <p className="pulse-lead">
            Parlez à <b>Ayem</b> de votre compte <b>Moov Money</b> : solde, envois, retraits et factures,
            à la voix ou par écrit.
          </p>
          <div className="pulse-actions">
            <Link className="pulse-btn-primary" href="/auth?mode=login">
              Entrer dans Moov Assist <ArrowRight size={18} />
            </Link>
            <Link className="pulse-btn-secondary" href="/auth?mode=register">
              Créer mon espace
            </Link>
          </div>
          <button type="button" className="pulse-listen" onClick={listen} aria-pressed={listening}>
            <Volume2 size={20} aria-hidden />
            {listening ? "Arrêter la lecture" : "Écouter Ayem"}
          </button>
          {voiceMissing && (
            <p className="pulse-listen-note" role="status">
              La lecture à voix haute n’est pas disponible sur cet appareil.
            </p>
          )}
          <ul className="pulse-trust">
            <li>
              <KeyRound size={15} aria-hidden /> Code PIN jamais demandé, confirmation par *555#
            </li>
            <li>
              <Languages size={15} aria-hidden /> Français, fang, yipunu et myènè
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
          {FACES.map((face) => (
            <div key={face.key} className={`pulse-chip ${face.spot}`}>
              <PersonaAvatar persona={face.persona} size={38} ring />
              <div>
                <strong>{face.name}</strong>
                <small>{face.lang}</small>
              </div>
            </div>
          ))}
        </div>
      </section>

      <footer className="pulse-foot">
        <InstallPrompt compact />
      </footer>
    </div>
  );
}
