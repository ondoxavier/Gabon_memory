/**
 * Nature du son renvoyé par l'API, telle que le navigateur la reçoit.
 *
 * Contrat C4 : le BFF ne transmet plus le nom du moteur ; `tts_engine` vaut
 * « recorded » (fichier enregistré), « synthesis » (tout le reste) ou une
 * chaîne vide sans audio. Les noms bruts restent reconnus, pour un BFF pas
 * encore à jour : prises de cabine (`*-cabine-wav`), lot 1 (`fang-recorded`,
 * avec ou sans valeur recollée), fichiers fang préparés (`fang-synth`).
 *
 * Information de diagnostic uniquement : un son, enregistré ou non, est
 * toujours joué ; ce drapeau ne décide d'aucun repli.
 */
export function isRecordedAudio(ttsEngine?: string | null): boolean {
  const engine = (ttsEngine || "").trim().toLowerCase();
  if (!engine || engine === "synthesis") return false;
  if (engine === "recorded") return true;
  return /cabine-wav|-recorded|fang-synth/.test(engine);
}
