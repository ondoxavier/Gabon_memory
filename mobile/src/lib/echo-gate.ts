/**
 * Filtre d'écho du Live, repris du client web : pendant qu'Ayem parle, le micro
 * reste quasi muet sauf vraie interruption ; juste après, un court silence évite
 * de renvoyer la traîne du haut-parleur. Hors lecture, tout part : Gemini Live
 * fait la détection de parole côté serveur.
 *
 * Sur téléphone, le haut-parleur est collé au micro : le seuil d'interruption
 * part plus haut que sur le web (0,22) et reste à ajuster sur appareil.
 */

export const BARGE_IN_MIN_PEAK = 0.3;
export const POST_PLAYBACK_MUTE_MS = 280;

export class EchoGate {
  /** Plancher de bruit estimé hors lecture (jamais appris depuis l'écho). */
  private noiseFloor = 0.01;
  private muteUntil = 0;
  private readonly minPeak: number;

  constructor(minPeak = BARGE_IN_MIN_PEAK) {
    this.minPeak = minPeak;
  }

  reset() {
    this.noiseFloor = 0.01;
    this.muteUntil = 0;
  }

  /** Fin de lecture : courte coupure du micro, plancher ramené bas. */
  playbackEnded(now: number) {
    this.muteUntil = now + POST_PLAYBACK_MUTE_MS;
    this.noiseFloor = Math.min(this.noiseFloor, 0.02);
  }

  threshold() {
    return Math.max(this.minPeak, this.noiseFloor * 4);
  }

  /** Vrai si la trame micro doit partir vers l'API. */
  admit(peak: number, playing: boolean, now: number): boolean {
    if (playing) {
      if (peak < 0.04) this.noiseFloor = this.noiseFloor * 0.9 + peak * 0.1;
      return peak >= this.threshold();
    }
    if (now < this.muteUntil) return false;
    this.noiseFloor = this.noiseFloor * 0.95 + Math.min(peak, 0.05) * 0.05;
    return true;
  }
}
