import { AudioRecorder } from "react-native-audio-api";

/**
 * Micro partagé. L'application et la fenêtre Ayem (ouverte par la tuile, le widget,
 * un raccourci ou l'appui long) tournent dans le même moteur JavaScript : un seul
 * usage du micro à la fois, le dernier arrivé coupe le précédent.
 */

let recorder: AudioRecorder | null = null;
let owner: { id: string; revoke: () => void } | null = null;

/** Une seule instance de l'enregistreur pour toute l'application (recommandation de la bibliothèque). */
export function sharedRecorder(): AudioRecorder {
  if (!recorder) recorder = new AudioRecorder();
  return recorder;
}

/** Arrête l'enregistreur s'il tourne, sans le détruire. */
export async function stopRecorder() {
  const rec = recorder;
  if (!rec) return;
  rec.clearOnAudioReady();
  if (rec.isRecording() || rec.isPaused()) await rec.stop().catch(() => undefined);
}

export function claimMic(id: string, revoke: () => void) {
  const previous = owner;
  owner = { id, revoke };
  if (previous && previous.id !== id) previous.revoke();
}

export function releaseMic(id: string) {
  if (owner?.id === id) owner = null;
}
