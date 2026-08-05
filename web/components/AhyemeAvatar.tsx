"use client";

import { useId } from "react";

type Props = {
  size?: number;
  className?: string;
};

/**
 * Avatar Ahyème — la parole qui aide.
 * Identité gabonaise suggérée (soleil équatorial, forêt, océan) en dégradé fondu,
 * sans bandes de drapeau. Onde vocale au centre = la parole.
 */
export default function AhyemeAvatar({ size = 32, className = "" }: Props) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const bg = `ahyeme-bg-${uid}`;
  const ring = `ahyeme-ring-${uid}`;
  const sheen = `ahyeme-sheen-${uid}`;

  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={className}
      role="img"
      aria-label="Ahyème — assistant IA gabonais"
    >
      <defs>
        <radialGradient id={bg} cx="30%" cy="22%" r="95%">
          <stop offset="0%" stopColor="#ffb85c" />
          <stop offset="26%" stopColor="#f59f3b" />
          <stop offset="58%" stopColor="#0fa06b" />
          <stop offset="100%" stopColor="#2c5fa8" />
        </radialGradient>
        <linearGradient id={ring} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffcf7d" />
          <stop offset="50%" stopColor="#2fbb85" />
          <stop offset="100%" stopColor="#4c86d8" />
        </linearGradient>
        <linearGradient id={sheen} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" stopOpacity=".55" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>

      <circle cx="32" cy="32" r="29" fill={`url(#${bg})`} />
      <circle cx="32" cy="32" r="30.4" fill="none" stroke={`url(#${ring})`} strokeWidth="1.6" opacity=".65" />
      <ellipse cx="26" cy="18" rx="16" ry="9" fill={`url(#${sheen})`} />

      {/* Onde de parole */}
      <g fill="#fff">
        <rect x="17.4" y="27.5" width="4.4" height="9" rx="2.2" opacity=".85" />
        <rect x="24.3" y="22.5" width="4.4" height="19" rx="2.2" opacity=".95" />
        <rect x="31.2" y="17.5" width="4.4" height="29" rx="2.2" />
        <rect x="38.1" y="22.5" width="4.4" height="19" rx="2.2" opacity=".95" />
        <rect x="45" y="27.5" width="4.4" height="9" rx="2.2" opacity=".85" />
      </g>
    </svg>
  );
}
