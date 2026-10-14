/**
 * Lecture de l'audio joint aux réponses écrites (`audio_base64` de `/api/chat`) :
 * fichier OBIANG ou MOUSSAVOU, voix d'Ayem. L'application ne fait jamais de
 * synthèse locale : sans fichier audio, la réponse reste écrite (règles voix 1 à 4).
 */

import { AudioContext, type AudioBufferSourceNode } from "react-native-audio-api";
import { base64ToBytes } from "./pcm";

let ctx: AudioContext | null = null;
let current: AudioBufferSourceNode | null = null;

export function stopReplyAudio() {
  const node = current;
  current = null;
  try {
    node?.stop();
  } catch {
    /* déjà terminée */
  }
}

export async function playReplyAudio(base64: string, onEnd?: () => void): Promise<boolean> {
  stopReplyAudio();
  if (!base64) return false;
  try {
    if (!ctx) ctx = new AudioContext();
    if (ctx.state === "suspended") await ctx.resume();
    const buffer = await ctx.decodeAudioData(base64ToBytes(base64).buffer);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.onEnded = () => {
      if (current === source) current = null;
      onEnd?.();
    };
    current = source;
    source.start();
    return true;
  } catch {
    return false;
  }
}
