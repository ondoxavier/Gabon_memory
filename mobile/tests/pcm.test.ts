import { test } from "node:test";
import assert from "node:assert/strict";
import { floatToPcm16Base64, pcm16Base64ToFloat, peakLevel, rateFromMime, resampleLinear } from "../src/lib/pcm.ts";

test("PCM 16 bits : aller-retour base64 fidèle à un pas de quantification près", () => {
  const input = new Float32Array([0, 0.5, -0.5, 0.999, -1, 0.25]);
  const back = pcm16Base64ToFloat(floatToPcm16Base64(input));
  assert.equal(back.length, input.length);
  input.forEach((v, i) => assert.ok(Math.abs(back[i]! - v) < 1 / 16384, `échantillon ${i}`));
});

test("PCM 16 bits : petit-boutiste, comme l'attend l'API", () => {
  const bytes = Buffer.from(floatToPcm16Base64(new Float32Array([1])), "base64");
  assert.deepEqual([...bytes], [0xff, 0x7f]);
});

test("rééchantillonnage 48 kHz → 16 kHz : un tiers des échantillons", () => {
  const out = resampleLinear(new Float32Array(4800).fill(0.2), 48000, 16000);
  assert.equal(out.length, 1600);
  assert.ok(Math.abs(out[800]! - 0.2) < 1e-6);
});

test("rééchantillonnage : débit identique renvoyé tel quel", () => {
  const input = new Float32Array([0.1, 0.2]);
  assert.equal(resampleLinear(input, 16000, 16000), input);
});

test("niveau crête borné à 1", () => {
  assert.equal(peakLevel(new Float32Array([0.1, -0.7, 0.3])), Math.fround(0.7));
  assert.equal(peakLevel(new Float32Array([2])), 1);
});

test("débit de lecture lu dans le type MIME", () => {
  assert.equal(rateFromMime("audio/pcm;rate=24000"), 24000);
  assert.equal(rateFromMime("audio/pcm;rate=16000"), 16000);
  assert.equal(rateFromMime("audio/pcm"), 24000);
  assert.equal(rateFromMime(undefined), 24000);
});
