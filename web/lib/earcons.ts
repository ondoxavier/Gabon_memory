/**
 * Retour sonore non verbal : trois sons brefs générés dans le navigateur
 * (Web Audio), sans aucun fichier, et une vibration courte quand l'appareil
 * le permet.
 *
 * Une personne qui ne lit pas l'écran doit savoir, sans regarder, que
 * l'assistante l'écoute, qu'elle a compris, ou que quelque chose n'a pas
 * marché. Les sons sont doux, courts (moins d'un tiers de seconde) et ne
 * contiennent aucune parole : ils ne contredisent jamais les règles voix.
 */

export type Earcon = "listen" | "understood" | "error";

export type Tone = { freq: number; start: number; duration: number };

/** Partition de chaque signal : montée pour l'écoute, accord clair pour « compris », descente grave pour l'erreur. */
export const EARCON_TONES: Record<Earcon, readonly Tone[]> = {
  listen: [
    { freq: 660, start: 0, duration: 0.09 },
    { freq: 880, start: 0.1, duration: 0.11 },
  ],
  understood: [
    { freq: 784, start: 0, duration: 0.08 },
    { freq: 1047, start: 0.09, duration: 0.14 },
  ],
  error: [
    { freq: 392, start: 0, duration: 0.12 },
    { freq: 262, start: 0.14, duration: 0.18 },
  ],
};

/** Motifs de vibration (millisecondes), distincts au toucher. */
export const EARCON_VIBRATIONS: Record<Earcon, readonly number[]> = {
  listen: [30],
  understood: [20, 50, 20],
  error: [90, 60, 90],
};

/** Durée totale d'un signal, pour ne pas démarrer l'enregistrement par-dessus. */
export function earconDurationMs(kind: Earcon): number {
  const tones = EARCON_TONES[kind];
  return Math.ceil(Math.max(...tones.map((t) => t.start + t.duration)) * 1000);
}

let ctx: AudioContext | null = null;

function audioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    if (!ctx || ctx.state === "closed") {
      const Ctor = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      ctx = new Ctor();
    }
    if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
    return ctx;
  } catch {
    return null;
  }
}

/**
 * À appeler dans un geste (toucher) : réveille le contexte audio, sans quoi
 * certains navigateurs mobiles gardent les sons suivants muets.
 */
export function unlockAudio(): void {
  const audio = audioContext();
  if (!audio) return;
  try {
    const buffer = audio.createBuffer(1, 1, 22050);
    const src = audio.createBufferSource();
    src.buffer = buffer;
    src.connect(audio.destination);
    src.start(0);
  } catch {
    /* sans contexte audio, les signaux restent silencieux : le texte et la vibration suffisent */
  }
}

/** Joue un signal et fait vibrer l'appareil si possible. Ne lève jamais d'exception. */
export function playEarcon(kind: Earcon): void {
  try {
    navigator.vibrate?.([...EARCON_VIBRATIONS[kind]]);
  } catch {
    /* vibration indisponible */
  }
  const audio = audioContext();
  if (!audio) return;
  try {
    const t0 = audio.currentTime + 0.01;
    for (const tone of EARCON_TONES[kind]) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = "sine";
      osc.frequency.value = tone.freq;
      // Enveloppe courte : pas de clic à l'attaque ni à l'extinction, volume discret.
      const start = t0 + tone.start;
      const end = start + tone.duration;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.12, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(start);
      osc.stop(end + 0.02);
    }
  } catch {
    /* signal sonore ignoré */
  }
}
