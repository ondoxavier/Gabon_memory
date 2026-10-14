/**
 * Écoute d'une phrase pour la fenêtre Ayem : micro en PCM 16 kHz, fin de parole
 * détectée sur le téléphone (`Endpointer`), puis un fichier WAV pour le tour vocal.
 * Rien n'est enregistré ni envoyé si personne ne parle.
 */

import { AudioManager } from "react-native-audio-api";
import { claimMic, releaseMic, sharedRecorder, stopRecorder } from "../lib/mic";
import { MIC_RATE, bytesToBase64, encodeWavPcm16, resampleLinear, rmsLevel } from "../lib/pcm";
import { Endpointer } from "./endpointer";

export type CaptureResult =
  | { status: "speech"; wavBase64: string; seconds: number }
  | { status: "noSpeech" }
  | { status: "cancelled" }
  | { status: "error"; message: string };

export type CaptureHandlers = {
  onLevel?: (level: number) => void;
  onSpeechStart?: () => void;
  /** Vrai tant qu'Ayem parle (signal, phrase d'accueil) : le seuil de parole est relevé. */
  echo?: () => boolean;
  /** Audio déjà entendu (fin de phrase après « Ok Ayem »), traité avant le micro. */
  preroll?: Float32Array | null;
};

/** Trames gardées avant le début détecté de la parole (la première syllabe). */
const PRE_ROLL_FRAMES = 4;
const FRAME = MIC_RATE / 10;

export class PhraseCapture {
  private finish: ((result: CaptureResult) => void) | null = null;
  private flush: (() => void) | null = null;

  /** Interrompt l'écoute en cours (fermeture de la fenêtre, micro repris par l'application). */
  cancel() {
    this.finish?.({ status: "cancelled" });
  }

  /** « J'ai fini » : la phrase part tout de suite, sans attendre le silence. */
  finishNow() {
    this.flush?.();
  }

  async listen(handlers: CaptureHandlers = {}): Promise<CaptureResult> {
    this.cancel();
    const permission = await AudioManager.checkRecordingPermissions();
    if (permission !== "Granted") {
      const asked = await AudioManager.requestRecordingPermissions();
      if (asked !== "Granted") return { status: "error", message: "Autorisez le micro pour parler à Ayem." };
    }
    await stopRecorder();
    await AudioManager.setAudioSessionActivity(true).catch(() => undefined);

    const endpointer = new Endpointer();
    const frames: Float32Array[] = [];
    let preRoll: Float32Array[] = [];

    return new Promise<CaptureResult>((resolve) => {
      let done = false;
      const rec = sharedRecorder();
      const end = (result: CaptureResult) => {
        if (done) return;
        done = true;
        this.finish = null;
        this.flush = null;
        releaseMic("express");
        void stopRecorder();
        resolve(result);
      };
      const endWithSpeech = () => {
        const total = frames.reduce((n, f) => n + f.length, 0);
        const samples = new Float32Array(total);
        let offset = 0;
        for (const f of frames) {
          samples.set(f, offset);
          offset += f.length;
        }
        end({ status: "speech", wavBase64: bytesToBase64(encodeWavPcm16(samples, MIC_RATE)), seconds: total / MIC_RATE });
      };
      this.finish = end;
      this.flush = () => (endpointer.hasSpeech ? endWithSpeech() : end({ status: "noSpeech" }));
      claimMic("express", () => end({ status: "cancelled" }));

      const process = (pcm: Float32Array) => {
        if (done) return;
        const level = rmsLevel(pcm);
        handlers.onLevel?.(level);
        const event = endpointer.push(level, handlers.echo?.() ?? false);
        if (endpointer.hasSpeech) {
          frames.push(Float32Array.from(pcm));
        } else {
          preRoll = [...preRoll, Float32Array.from(pcm)].slice(-PRE_ROLL_FRAMES);
        }
        if (event === "speechStart") {
          frames.unshift(...preRoll);
          preRoll = [];
          handlers.onSpeechStart?.();
        } else if (event === "noSpeech") {
          end({ status: "noSpeech" });
        } else if (event === "end") {
          endWithSpeech();
        }
      };

      // Fin de phrase entendue par le mot d'éveil : mêmes trames de 100 ms que le micro.
      const preroll = handlers.preroll;
      if (preroll?.length) {
        for (let i = 0; i + 1 <= preroll.length && !done; i += FRAME) process(preroll.subarray(i, Math.min(preroll.length, i + FRAME)));
      }

      rec.clearOnAudioReady();
      rec.onAudioReady({ sampleRate: MIC_RATE, bufferLength: MIC_RATE / 10, channelCount: 1 }, ({ buffer }) => {
        if (done) return;
        process(resampleLinear(buffer.getChannelData(0), buffer.sampleRate, MIC_RATE));
      });
      void rec.start().then((started) => {
        if (started.status === "error") end({ status: "error", message: "Le micro n’a pas pu démarrer. Réessayez." });
      });
    });
  }
}
