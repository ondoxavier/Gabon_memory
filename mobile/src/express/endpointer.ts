/**
 * Fin de parole, sans dépendance native (testée hors appareil). La fenêtre Ayem
 * écoute une seule phrase, comme un assistant du téléphone : elle s'arrête après
 * un court silence qui suit la parole, ou abandonne si personne ne parle.
 *
 * Le seuil suit le bruit ambiant (moyenne des trames calmes) ; pendant qu'Ayem
 * parle (signal ou phrase d'accueil), il est relevé pour ignorer l'écho résiduel.
 */

export type EndpointEvent = "none" | "speechStart" | "end" | "noSpeech";

export type EndpointerOptions = {
  /** Durée d'une trame, en millisecondes (100 ms : trames du micro de l'application). */
  frameMs: number;
  /** Parole continue nécessaire pour considérer que la personne parle. */
  minSpeechMs: number;
  /** Silence après la parole qui clôt la phrase. */
  endSilenceMs: number;
  /** Abandon si personne n'a parlé dans ce délai. */
  noSpeechMs: number;
  /** Durée maximale d'une phrase. */
  maxMs: number;
  /** Seuil plancher (niveau efficace), pour une pièce très calme. */
  minThreshold: number;
};

export const DEFAULT_ENDPOINTER: EndpointerOptions = {
  frameMs: 100,
  minSpeechMs: 200,
  endSilenceMs: 900,
  noSpeechMs: 7000,
  maxMs: 12000,
  minThreshold: 0.012,
};

export class Endpointer {
  private readonly o: EndpointerOptions;
  private elapsed = 0;
  private floor = 0;
  private calmFrames = 0;
  private voicedMs = 0;
  private silentMs = 0;
  private speaking = false;
  private finished = false;

  constructor(options: Partial<EndpointerOptions> = {}) {
    this.o = { ...DEFAULT_ENDPOINTER, ...options };
  }

  get hasSpeech(): boolean {
    return this.speaking;
  }

  threshold(echo = false): number {
    return Math.max(this.o.minThreshold, this.floor * 2.5) * (echo ? 2 : 1);
  }

  /** Niveau efficace d'une trame ; `echo` : Ayem parle en même temps. */
  push(rms: number, echo = false): EndpointEvent {
    if (this.finished) return "none";
    this.elapsed += this.o.frameMs;
    const threshold = this.threshold(echo);

    if (!this.speaking) {
      if (rms > threshold) {
        this.voicedMs += this.o.frameMs;
        if (this.voicedMs >= this.o.minSpeechMs) {
          this.speaking = true;
          this.silentMs = 0;
          return "speechStart";
        }
      } else {
        this.voicedMs = 0;
        if (!echo) {
          this.floor = this.calmFrames ? this.floor * 0.8 + rms * 0.2 : rms;
          this.calmFrames += 1;
        }
      }
      if (this.elapsed >= this.o.noSpeechMs) return this.finish("noSpeech");
      return "none";
    }

    if (rms < threshold * 0.8) {
      this.silentMs += this.o.frameMs;
      if (this.silentMs >= this.o.endSilenceMs) return this.finish("end");
    } else {
      this.silentMs = 0;
    }
    if (this.elapsed >= this.o.maxMs) return this.finish("end");
    return "none";
  }

  private finish(event: EndpointEvent): EndpointEvent {
    this.finished = true;
    return event;
  }
}
