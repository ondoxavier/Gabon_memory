/**
 * Conversions PCM du Live, reprises de `web/lib/live-voice.ts` : le micro part
 * en PCM 16 bits mono à 16 kHz, l'audio d'Ayem revient en PCM 16 bits (24 kHz
 * par défaut, débit précisé dans le type MIME).
 */

export const MIC_RATE = 16000;
export const DEFAULT_PLAYBACK_RATE = 24000;

/** Rééchantillonnage linéaire (meilleure intelligibilité qu'une décimation naïve). */
export function resampleLinear(input: Float32Array, inputRate: number, outputRate = MIC_RATE): Float32Array {
  if (inputRate === outputRate || !input.length) return input;
  const ratio = inputRate / outputRate;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const src = i * ratio;
    const i0 = Math.floor(src);
    const i1 = Math.min(i0 + 1, input.length - 1);
    const frac = src - i0;
    out[i] = (input[i0] ?? 0) * (1 - frac) + (input[i1] ?? 0) * frac;
  }
  return out;
}

export function peakLevel(samples: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]!);
    if (a > peak) peak = a;
  }
  return Math.min(1, peak);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x2000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)));
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function floatToPcm16Base64(input: Float32Array): string {
  const view = new DataView(new ArrayBuffer(input.length * 2));
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]!));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return bytesToBase64(new Uint8Array(view.buffer));
}

/** PCM 16 bits petit-boutiste en base64 → échantillons flottants dans [-1, 1]. */
export function pcm16Base64ToFloat(b64: string): Float32Array<ArrayBuffer> {
  const bytes = base64ToBytes(b64);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Float32Array(Math.floor(bytes.byteLength / 2));
  for (let i = 0; i < out.length; i++) out[i] = view.getInt16(i * 2, true) / 32768;
  return out;
}

/** Débit annoncé par le serveur (`audio/pcm;rate=24000`), sinon la valeur par défaut. */
export function rateFromMime(mime: unknown, fallback = DEFAULT_PLAYBACK_RATE): number {
  const m = /rate=(\d+)/.exec(typeof mime === "string" ? mime : "");
  return (m && Number(m[1])) || fallback;
}
