"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Headphones,
  Shield,
  Smartphone,
  Wallet,
  Wifi,
} from "lucide-react";
import AhyemeAvatar from "./AhyemeAvatar";

type Step = { n: string; title: string; text: string };

type Slide = {
  n: string;
  kicker: string;
  title: string;
  accent?: string;
  lead?: string;
  body?: string;
  quote?: string;
  pills?: string[];
  steps?: Step[];
  metrics?: { value: string; label: string }[];
  cta?: boolean;
  cover?: boolean;
  image: { src: string; alt: string; caption: string };
};

const SLIDES: Slide[] = [
  {
    n: "01",
    kicker: "Kimba Connect 2026",
    title: "L’histoire d’Obone",
    accent: "IA utile. Action réelle. Impact local.",
    lead:
      "De Bitam à Cocotier, une bachelière rallie Libreville. Ayem, l’assistante de Moov Assist, transforme une galère en parcours de service.",
    pills: ["Besoin", "Réponse", "Confiance"],
    cover: true,
    image: {
      src: "/brand/story/obone-cover.webp",
      alt: "Obone, jeune bachelière de Bitam, prête à partir pour Libreville",
      caption: "Obone · Bitam",
    },
  },
  {
    n: "02",
    kicker: "02 · Le départ",
    title: "Bitam. Le bac en poche, Libreville devant elle.",
    body:
      "Obone quitte Bitam pour passer des concours et finaliser son dossier auprès des services des bourses et stages. Ses parents cultivateurs ne peuvent l’accompagner : ils l’aident à embarquer. Chimène, sa grande cousine de Zolendé, doit la récupérer à l’agence de Bessieux.",
    pills: ["Bitam", "Concours", "Bourses"],
    image: {
      src: "/brand/story/obone-bitam.webp",
      alt: "Obone embrasse ses parents cultivateurs avant de monter dans le bus pour Libreville",
      caption: "Bitam · Woleu-Ntem",
    },
  },
  {
    n: "03",
    kicker: "03 · L’attente",
    title: "Trois heures de retard. Bessieux est vide.",
    body:
      "Crevaison. Le bus arrive à l’agence avec trois heures de retard. Chimène, impatiente, est déjà partie. Obone prévient ses parents. Il lui reste à rallier Cocotier seule — en taxi sécurisé.",
    quote:
      "Sans connexion, pas de taxi sûr. La data devient la condition de sa sécurité.",
    image: {
      src: "/brand/story/obone-bessieux.webp",
      alt: "Obone seule à l’agence de Bessieux, tard dans la nuit, téléphone à la main",
      caption: "Agence Bessieux · Libreville",
    },
  },
  {
    n: "04",
    kicker: "04 · Le blocage",
    title: "Sans data, pas de taxi. Pas de taxi, pas de Cocotier.",
    body:
      "Commander un taxi sécurisé depuis son Android exige une connexion. Mamadou, l’épicier du quartier — encore appelé « le Malien » — ne peut pas l’aider. Le besoin n’est pas une intelligence artificielle. C’est un forfait, tout de suite.",
    pills: ["Android", "Taxi sécurisé", "Data"],
    image: {
      src: "/brand/story/obone-quartier.webp",
      alt: "Obone dans une épicerie de quartier, sans data, face à un commerçant qui ne peut pas l’aider",
      caption: "Quartier · en attente de data",
    },
  },
  {
    n: "05",
    kicker: "05 · Ayem",
    title: "Une voix. Un forfait. Un chemin.",
    body:
      "Ayem, l’assistante de la plateforme Moov Assist, guide Obone : achat du forfait internet adapté, puis course en taxi sécurisé. Elle rejoint sa famille. Elle se déplace. L’opérateur Moov Africa Gabon Telecom devient le fil de la soirée.",
    pills: ["Forfait data", "Voix", "Moov Assist"],
    image: {
      src: "/brand/story/obone-ayem.webp",
      alt: "Obone soulagée, guidée par Ayem sur son téléphone Android",
      caption: "Ayem · Moov Assist",
    },
  },
  {
    n: "06",
    kicker: "06 · Agir",
    title: "Se mouvoir, joindre les siens, transférer l’argent.",
    body:
      "Ayem assiste Obone sur plusieurs actions de l’opérateur : le forfait pour se déplacer en ville, appeler sa famille, et les transactions financières menées avec ses parents.",
    steps: [
      { n: "01", title: "Data", text: "Forfait adapté, acheté depuis le téléphone." },
      { n: "02", title: "Taxi", text: "Course sécurisée jusqu’à Cocotier." },
      { n: "03", title: "Moov Money", text: "Transactions encadrées avec ses parents." },
    ],
    image: {
      src: "/brand/story/obone-taxi.webp",
      alt: "Obone monte dans un taxi sécurisé vers le quartier Cocotier à Libreville",
      caption: "Cocotier · taxi sécurisé",
    },
  },
  {
    n: "07",
    kicker: "07 · Confiance",
    title: "Quand Ayem ne peut pas, un conseiller prend la main.",
    body:
      "Une relation de confiance s’établit. Dès qu’Ayem n’est pas en mesure de la prendre en charge, elle passe intelligemment la main à un conseiller humain, dès sa prise de poste. Aucune escalade n’est dissimulée.",
    quote:
      "L’IA assiste. Les contrôles décident. Un humain reste accessible à tout instant.",
    image: {
      src: "/brand/story/obone-confiance.webp",
      alt: "Ayem transmet le dossier d’Obone à un conseiller humain du service client Moov",
      caption: "Escalade humaine",
    },
  },
  {
    n: "08",
    kicker: "08 · L’impact",
    title: "Obone est ravie. Le service est diligent. L’IT ne gaspille rien.",
    body:
      "La plus-value est nette : une cliente rassurée, un service commercial qui agit vite, une solution IT efficace sans gaspiller de ressources. L’impact est direct sur les chiffres de l’entreprise.",
    metrics: [
      { value: "Cliente", label: "Obone ravie" },
      { value: "Commercial", label: "Service diligent" },
      { value: "IT", label: "Efficace, sobre" },
      { value: "Entreprise", label: "Impact sur les chiffres" },
    ],
    cta: true,
    image: {
      src: "/brand/story/obone-impact.webp",
      alt: "Obone marche en confiance à l’aube à Libreville, téléphone en main",
      caption: "Impact local",
    },
  },
];

const LAST = SLIDES.length - 1;

type Props = { fontClass: string };

export default function OboneStorySlider({ fontClass }: Props) {
  const [index, setIndex] = useState(0);
  const touchX = useRef<number | null>(null);

  const go = useCallback((next: number) => {
    setIndex(((next % SLIDES.length) + SLIDES.length) % SLIDES.length);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight" || event.key === " ") {
        event.preventDefault();
        setIndex((current) => (current + 1) % SLIDES.length);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        setIndex((current) => (current - 1 + SLIDES.length) % SLIDES.length);
      } else if (event.key === "Home") {
        event.preventDefault();
        setIndex(0);
      } else if (event.key === "End") {
        event.preventDefault();
        setIndex(LAST);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const slide = SLIDES[index];
  const progress = ((index + 1) / SLIDES.length) * 100;

  return (
    <div className={`story-stage ${fontClass}`}>
      <section
        className="story-deck"
        aria-roledescription="carrousel"
        aria-label="Parcours d’Obone avec Ayem"
        onTouchStart={(event) => {
          touchX.current = event.changedTouches[0]?.clientX ?? null;
        }}
        onTouchEnd={(event) => {
          const start = touchX.current;
          const end = event.changedTouches[0]?.clientX;
          touchX.current = null;
          if (start == null || end == null) return;
          const delta = end - start;
          if (delta < -48) go(index + 1);
          if (delta > 48) go(index - 1);
        }}
      >
        <div className="story-progress" style={{ width: `${progress}%` }} />

        <header className="story-top">
          <div className="story-top-left">
            <Link className="story-home" href="/">
              <ArrowLeft size={14} /> <span>Accueil</span>
            </Link>
            <span className="story-badge">{slide.kicker}</span>
          </div>
          <span className="story-brand">
            B-The Agent <em>| Ogooué AI</em>
          </span>
        </header>

        <div className="story-viewport">
          {SLIDES.map((item, i) => (
            <article
              key={item.n}
              className={`story-slide${item.cover ? " is-cover" : ""}${i === index ? " is-active" : ""}`}
              aria-hidden={i !== index}
              inert={i !== index}
            >
              <div className="story-copy">
                <h1 className="story-title">
                  {item.cover ? (
                    <>
                      <span className="accent">Moov Assist</span>
                      <br />
                      {item.title}
                    </>
                  ) : (
                    item.title
                  )}
                </h1>
                {item.accent ? (
                  <p className="story-lead">
                    <span className="accent">{item.accent}</span>
                  </p>
                ) : null}
                {item.lead ? <p className="story-lead">{item.lead}</p> : null}
                {item.body ? <p className="story-body">{item.body}</p> : null}
                {item.pills ? (
                  <ul className="story-pills">
                    {item.pills.flatMap((pill, pillIndex) => {
                      const row = [
                        <li key={pill}>{pill}</li>,
                      ];
                      if (item.cover && pillIndex < item.pills!.length - 1) {
                        row.push(
                          <li key={`${pill}-sep`} className="chev" aria-hidden>
                            ›
                          </li>,
                        );
                      }
                      return row;
                    })}
                  </ul>
                ) : null}
                {item.quote ? (
                  <p className="story-quote">
                    <strong>La promesse. </strong>
                    {item.quote}
                  </p>
                ) : null}
                {item.steps ? (
                  <div className="story-steps">
                    {item.steps.map((step) => (
                      <div key={step.n} className="story-step">
                        <span>{step.n}</span>
                        <h3>{step.title}</h3>
                        <p>{step.text}</p>
                      </div>
                    ))}
                  </div>
                ) : null}
                {item.metrics ? (
                  <div className="story-metrics">
                    {item.metrics.map((metric) => (
                      <div key={metric.label} className="story-metric">
                        <strong>{metric.value}</strong>
                        <span>{metric.label}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
                {item.cta ? (
                  <Link className="story-cta" href="/assistant">
                    Parler à Ayem <ArrowRight size={16} />
                  </Link>
                ) : null}
                {item.cover ? (
                  <p className="story-consortium">
                    <b>B-The Agent SARL × Ogooué AI</b>
                    {" · "}Ancrage métier Mobile Money et e-banking · Conception et
                    industrialisation de systèmes d’IA · Libreville, Gabon
                  </p>
                ) : null}
              </div>

              <div className="story-visual" aria-hidden={i !== index}>
                {item.cover ? (
                  <div className="story-orbit">
                    <div className="story-orbit-ring wide" />
                    <div className="story-orbit-ring" />
                    <div className="story-orbit-ring mid" />
                    <span className="story-sat story-sat-a">
                      <Shield size={16} />
                    </span>
                    <span className="story-sat story-sat-b">
                      <Wifi size={16} />
                    </span>
                    <span className="story-sat story-sat-c">
                      <Wallet size={16} />
                    </span>
                    <span className="story-sat story-sat-d">
                      <Smartphone size={16} />
                    </span>
                    <div className="story-portrait">
                      <Image
                        src={item.image.src}
                        alt={i === index ? item.image.alt : ""}
                        fill
                        sizes="220px"
                        priority={i === 0}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="story-frame">
                    <Image
                      src={item.image.src}
                      alt={i === index ? item.image.alt : ""}
                      fill
                      sizes="(max-width: 959px) 100vw, 48vw"
                      priority={i <= 1}
                    />
                    <span className="story-caption">{item.image.caption}</span>
                    {item.n === "05" ? (
                      <div className="story-chip">
                        <AhyemeAvatar size={36} ring />
                        <div>
                          <strong>Ayem</strong>
                          <small>Assistante Moov Assist</small>
                        </div>
                      </div>
                    ) : null}
                    {item.n === "07" ? (
                      <div className="story-chip">
                        <Headphones size={16} />
                        <div>
                          <strong>Conseiller humain</strong>
                          <small>Escalade dès la prise de poste</small>
                        </div>
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>

        <nav className="story-nav" aria-label="Navigation du récit">
          <ol className="story-dots">
            {SLIDES.map((item, i) => (
              <li key={item.n}>
                <button
                  type="button"
                  className={i === index ? "is-on" : undefined}
                  aria-label={`Aller à la diapositive ${item.n}`}
                  aria-current={i === index ? "true" : undefined}
                  onClick={() => go(i)}
                />
              </li>
            ))}
          </ol>
          <button type="button" aria-label="Diapositive précédente" onClick={() => go(index - 1)}>
            <ChevronLeft size={18} />
          </button>
          <button type="button" aria-label="Diapositive suivante" onClick={() => go(index + 1)}>
            <ChevronRight size={18} />
          </button>
        </nav>

        <footer className="story-foot">
          <span>Pitch 5 minutes · Moov Money Gabon</span>
          <span>Confidentiel · 2026 · {slide.n}</span>
        </footer>
      </section>
    </div>
  );
}
