/**
 * Fin de parole automatique en mode tour.
 *
 * Une personne âgée ou peu à l'aise avec l'écran ne pense pas à toucher
 * « Envoyer » : l'enregistrement s'arrête seul après environ 1,8 s de silence
 * mesuré, une fois qu'une vraie parole a été entendue. Le bouton « Envoyer »
 * reste affiché en secours.
 *
 * Logique pure, sans Web Audio : elle reçoit un niveau (0 à 1) et l'heure, et
 * répond où en est la prise. Le plancher de bruit est appris sur les trames
 * calmes, pour qu'une pièce bruyante ne passe pas pour de la parole continue.
 */

export type EndOfSpeechState = "waiting" | "speaking" | "pause" | "end" | "no-speech";

export type EndOfSpeechOptions = {
  /** Silence après la parole qui clôt la prise. */
  silenceMs?: number;
  /** Parole cumulée minimale pour considérer que la personne a vraiment parlé (évite un toussotement). */
  minSpeechMs?: number;
  /** Sans aucune parole pendant ce délai, la prise est abandonnée. */
  noSpeechMs?: number;
  /** Durée maximale d'une prise, garde-fou. */
  maxMs?: number;
  /** Seuil absolu minimal de parole. */
  minThreshold?: number;
  /** La parole doit dépasser le plancher de bruit de ce facteur. */
  floorRatio?: number;
  /** Début de prise consacré à mesurer le bruit ambiant (la parole n'y est pas comptée). */
  calibrationMs?: number;
  /** Plancher maximal : quelqu'un qui parle dès le départ ne doit pas rendre le seuil inatteignable. */
  maxFloor?: number;
};

export const END_OF_SPEECH_DEFAULTS: Required<EndOfSpeechOptions> = {
  silenceMs: 1800,
  minSpeechMs: 300,
  noSpeechMs: 8000,
  maxMs: 45_000,
  minThreshold: 0.02,
  floorRatio: 3,
  calibrationMs: 250,
  maxFloor: 0.1,
};

export class EndOfSpeechDetector {
  private readonly opts: Required<EndOfSpeechOptions>;
  private startedAt: number | null = null;
  private lastAt: number | null = null;
  private lastVoiceAt: number | null = null;
  private speechMs = 0;
  private floor = 0.01;
  private calibration: number[] = [];
  private done: EndOfSpeechState | null = null;

  constructor(options: EndOfSpeechOptions = {}) {
    this.opts = { ...END_OF_SPEECH_DEFAULTS, ...options };
  }

  /** Seuil de parole courant (plancher appris × facteur, jamais sous le seuil absolu). */
  get threshold(): number {
    return Math.max(this.opts.minThreshold, this.floor * this.opts.floorRatio);
  }

  /** Une parole suffisante a-t-elle été entendue ? */
  get heardSpeech(): boolean {
    return this.speechMs >= this.opts.minSpeechMs;
  }

  push(level: number, now: number): EndOfSpeechState {
    if (this.done) return this.done;
    const value = Number.isFinite(level) ? Math.max(0, Math.min(1, level)) : 0;
    if (this.startedAt === null) this.startedAt = now;
    const dt = this.lastAt === null ? 0 : Math.max(0, now - this.lastAt);
    this.lastAt = now;

    if (now - this.startedAt < this.opts.calibrationMs) {
      // Mesure du bruit ambiant : une pièce bruyante ne doit pas passer pour une parole continue.
      this.calibration.push(value);
      const mean = this.calibration.reduce((a, b) => a + b, 0) / this.calibration.length;
      this.floor = Math.min(this.opts.maxFloor, Math.max(0.005, mean));
      return "waiting";
    }

    if (value >= this.threshold) {
      this.speechMs += dt;
      this.lastVoiceAt = now;
    } else {
      // Apprendre le bruit ambiant seulement hors parole.
      this.floor = this.floor * 0.95 + value * 0.05;
    }

    const elapsed = now - this.startedAt;
    if (elapsed >= this.opts.maxMs) return (this.done = this.heardSpeech ? "end" : "no-speech");
    if (!this.heardSpeech) {
      if (elapsed >= this.opts.noSpeechMs) return (this.done = "no-speech");
      return this.lastVoiceAt === null ? "waiting" : "speaking";
    }
    const quietFor = now - (this.lastVoiceAt ?? now);
    if (quietFor >= this.opts.silenceMs) return (this.done = "end");
    return quietFor > 0 ? "pause" : "speaking";
  }
}

/** Niveau RMS d'une trame temporelle (valeurs -1 à 1), ramené vers 0 à 1. */
export function rmsLevel(samples: ArrayLike<number>): number {
  if (!samples.length) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i] ?? 0;
    sum += s * s;
  }
  // Une voix normale au micro donne un RMS de 0,02 à 0,2 : le niveau est dilaté pour l'affichage.
  return Math.min(1, Math.sqrt(sum / samples.length) * 4);
}
