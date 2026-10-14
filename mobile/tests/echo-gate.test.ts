import { test } from "node:test";
import assert from "node:assert/strict";
import { BARGE_IN_MIN_PEAK, EchoGate, POST_PLAYBACK_MUTE_MS } from "../src/lib/echo-gate.ts";

test("hors lecture, toute trame part (détection de parole côté serveur)", () => {
  const gate = new EchoGate();
  assert.equal(gate.admit(0.01, false, 0), true);
  assert.equal(gate.admit(0.5, false, 10), true);
});

test("pendant la lecture, l'écho sous le seuil est filtré, une vraie voix passe", () => {
  const gate = new EchoGate();
  assert.equal(gate.admit(BARGE_IN_MIN_PEAK - 0.05, true, 0), false);
  assert.equal(gate.admit(BARGE_IN_MIN_PEAK + 0.05, true, 0), true);
});

test("juste après la lecture, la traîne du haut-parleur est coupée", () => {
  const gate = new EchoGate();
  gate.playbackEnded(1000);
  assert.equal(gate.admit(0.6, false, 1000 + POST_PLAYBACK_MUTE_MS - 1), false);
  assert.equal(gate.admit(0.6, false, 1000 + POST_PLAYBACK_MUTE_MS + 1), true);
});

test("le seuil ne descend jamais sous le plancher d'interruption", () => {
  const gate = new EchoGate();
  for (let i = 0; i < 200; i++) gate.admit(0, true, i);
  assert.equal(gate.threshold(), BARGE_IN_MIN_PEAK);
});
