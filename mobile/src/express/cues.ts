/**
 * Signaux et phrases enregistrées de la fenêtre Ayem (`assets/express`, produits par
 * `scripts/build_express_clips.py`). Ce sont des fichiers : l'application ne fait
 * jamais de synthèse locale (règles voix 1 à 4).
 */

import { AudioContext, type AudioBuffer, type AudioBufferSourceNode } from "react-native-audio-api";
import type { Cue } from "./flow";
import { SOURCES } from "./sources";

let ctx: AudioContext | null = null;
const buffers = new Map<Cue, AudioBuffer>();
let current: AudioBufferSourceNode | null = null;
/** Fin du son en cours, appelée aussi quand on l'interrompt (la bibliothèque ne le garantit pas). */
let settle: (() => void) | null = null;
let generation = 0;

function context(): AudioContext {
  if (!ctx) ctx = new AudioContext();
  return ctx;
}

async function load(cue: Cue): Promise<AudioBuffer | null> {
  const cached = buffers.get(cue);
  if (cached) return cached;
  const source = SOURCES[cue];
  if (source === undefined) return null;
  try {
    const buffer = await context().decodeAudioData(source);
    buffers.set(cue, buffer);
    return buffer;
  } catch {
    return null;
  }
}

/** Décodage à l'ouverture de la fenêtre : le premier signal part sans attente. */
export function preloadCues(names: Cue[] = ["debut", "fin", "ecoute", "verification"]) {
  for (const name of names) void load(name);
}

/** Durée d'un signal ou d'une phrase (0 s'il n'est pas encore chargé). */
export function cueSeconds(cue: Cue): number {
  return buffers.get(cue)?.duration ?? 0;
}

export function stopCues() {
  generation += 1;
  const node = current;
  const done = settle;
  current = null;
  settle = null;
  try {
    node?.stop();
  } catch {
    /* déjà terminé */
  }
  done?.();
}

/** Joue les signaux à la suite ; se résout à la fin, ou dès qu'un autre son les interrompt. */
export async function playCues(names: Cue[]): Promise<void> {
  if (!names.length) return;
  stopCues();
  const mine = generation;
  for (const name of names) {
    const buffer = await load(name);
    if (mine !== generation) return;
    if (!buffer) continue;
    const audio = context();
    if (audio.state === "suspended") await audio.resume();
    await new Promise<void>((resolve) => {
      const source = audio.createBufferSource();
      source.buffer = buffer;
      source.connect(audio.destination);
      const finish = () => {
        if (current === source) current = null;
        if (settle === finish) settle = null;
        resolve();
      };
      source.onEnded = finish;
      current = source;
      settle = finish;
      source.start();
    });
    if (mine !== generation) return;
  }
}
