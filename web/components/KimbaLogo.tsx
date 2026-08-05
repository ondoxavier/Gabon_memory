"use client";

import { useId } from "react";

type Props = {
  size?: number;
  className?: string;
};

/**
 * Logo Kimba — bulle IA gabonaise (drapeau vert / jaune / bleu + étincelle Moov).
 * SVG inline : aucun asset binaire, s'adapte au thème.
 */
export default function KimbaLogo({ size = 32, className = "" }: Props) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const green = `kimba-green-${uid}`;
  const yellow = `kimba-yellow-${uid}`;
  const blue = `kimba-blue-${uid}`;
  const clip = `kimba-clip-${uid}`;

  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={className}
      role="img"
      aria-label="Kimba — assistant IA gabonais"
    >
      <defs>
        <linearGradient id={green} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#00b26e" />
          <stop offset="100%" stopColor="#009e60" />
        </linearGradient>
        <linearGradient id={yellow} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffdf46" />
          <stop offset="100%" stopColor="#fcd116" />
        </linearGradient>
        <linearGradient id={blue} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#4c86d8" />
          <stop offset="100%" stopColor="#3a75c4" />
        </linearGradient>
        <clipPath id={clip}>
          {/* Bulle organique (assistant) avec petite pointe de dialogue */}
          <path d="M32 3C18 3 5 13 5 29c0 12 8 21 18 25l-2 8 11-6c17 1 27-11 27-27C59 13 46 3 32 3Z" />
        </clipPath>
      </defs>

      <g clipPath={`url(#${clip})`}>
        {/* Bandes du drapeau gabonais, légèrement ondulées */}
        <path d="M0 0h64v24C46 30 18 18 0 24V0Z" fill={`url(#${green})`} />
        <path d="M0 24c18-6 46 6 64 0v18C46 48 18 36 0 42V24Z" fill={`url(#${yellow})`} />
        <path d="M0 42c18-6 46 6 64 0v22H0V42Z" fill={`url(#${blue})`} />
      </g>

      {/* Étincelle Moov (orange) — cœur IA */}
      <path
        d="M32 18l3.2 8.8L44 30l-8.8 3.2L32 42l-3.2-8.8L20 30l8.8-3.2L32 18Z"
        fill="#fff"
        stroke="#ff6a00"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}
