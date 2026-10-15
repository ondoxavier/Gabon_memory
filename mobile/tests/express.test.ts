import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Endpointer } from "../src/express/endpointer.ts";
import {
  OPERATION_STEPS,
  VOICE_CLIPS,
  autoCloseMs,
  cuesFor,
  hintFor,
  leadAnswer,
  parseLaunch,
  progressIndex,
  statusLabel,
  type Step,
} from "../src/express/flow.ts";
import { encodeWavPcm16, rmsLevel } from "../src/lib/pcm.ts";

const feed = (e: Endpointer, levels: number[], echo = false) => levels.map((l) => e.push(l, echo));

test("fin de parole : la phrase se clôt après 900 ms de silence", () => {
  const e = new Endpointer();
  const calm = feed(e, [0.004, 0.005, 0.004]);
  assert.deepEqual(calm, ["none", "none", "none"]);
  assert.deepEqual(feed(e, [0.08, 0.09]), ["none", "speechStart"]);
  assert.ok(e.hasSpeech);
  const tail = feed(e, [0.1, 0.004, 0.004, 0.004, 0.004, 0.004, 0.004, 0.004, 0.004, 0.004]);
  assert.equal(tail.at(-1), "end");
  assert.equal(tail.filter((x) => x === "end").length, 1);
});

test("fin de parole : un bruit bref ne compte pas comme parole", () => {
  const e = new Endpointer();
  assert.deepEqual(feed(e, [0.005, 0.2, 0.005, 0.005]), ["none", "none", "none", "none"]);
  assert.equal(e.hasSpeech, false);
});

test("fin de parole : personne ne parle, abandon au bout de 7 s", () => {
  const e = new Endpointer();
  const events = feed(e, Array(70).fill(0.003));
  assert.equal(events.at(-1), "noSpeech");
  assert.equal(e.push(0.5), "none", "plus rien après la fin");
});

test("fin de parole : l'écho d'Ayem relève le seuil et n'apprend pas le bruit", () => {
  const e = new Endpointer();
  feed(e, [0.005, 0.005]);
  // Phrase d'accueil d'Ayem captée faiblement par le micro malgré l'annulation d'écho.
  assert.deepEqual(feed(e, [0.02, 0.02, 0.02], true), ["none", "none", "none"]);
  assert.ok(e.threshold() < 0.02, "le plancher n'a pas appris l'écho");
  assert.deepEqual(feed(e, [0.06, 0.06]), ["none", "speechStart"]);
});

test("fin de parole : phrase coupée à 12 s au plus", () => {
  const e = new Endpointer();
  const events = feed(e, Array(130).fill(0.2));
  assert.equal(events.filter((x) => x === "end").length, 1);
  assert.equal(events.indexOf("end"), 119);
});

test("WAV PCM 16 bits mono : en-tête exact et données petit-boutistes", () => {
  const wav = encodeWavPcm16(new Float32Array([0, 1, -1]), 16000);
  const text = (a: number, b: number) => String.fromCharCode(...wav.subarray(a, b));
  const view = new DataView(wav.buffer);
  assert.equal(wav.length, 44 + 6);
  assert.equal(text(0, 4), "RIFF");
  assert.equal(text(8, 12), "WAVE");
  assert.equal(view.getUint32(4, true), 36 + 6);
  assert.equal(view.getUint16(20, true), 1, "PCM");
  assert.equal(view.getUint16(22, true), 1, "mono");
  assert.equal(view.getUint32(24, true), 16000);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(view.getInt16(46, true), 32767);
  assert.equal(view.getInt16(48, true), -32768);
});

test("niveau efficace", () => {
  assert.equal(rmsLevel(new Float32Array([])), 0);
  assert.ok(Math.abs(rmsLevel(new Float32Array([0.5, -0.5])) - 0.5) < 1e-6);
});

test("lancement : seules des valeurs connues passent, jamais de texte libre", () => {
  assert.deepEqual(parseLaunch({ trigger: "tile", intent: "send" }), { trigger: "tile", intent: "send" });
  assert.deepEqual(parseLaunch({ trigger: "x", intent: "Envoie 500000 au 06…" }), { trigger: "unknown", intent: "talk" });
  assert.deepEqual(parseLaunch(null), { trigger: "unknown", intent: "talk" });
  assert.match(hintFor("withdraw"), /M0001/);
  assert.equal(hintFor("balance"), "");
});

test("parcours : chaque étape a un libellé, la frise suit l'opération", () => {
  const steps: Step[] = ["starting", "signedOut", "idle", "listening", "understanding", "answering", "unlocking", "pin", "processing", "done", "failed", "cancelled"];
  for (const s of steps) assert.ok(statusLabel(s).length > 0, s);
  assert.equal(OPERATION_STEPS.length, 4);
  assert.equal(progressIndex("listening", false), 0);
  assert.equal(progressIndex("understanding", true), 1);
  assert.equal(progressIndex("pin", true), 2);
  assert.equal(progressIndex("done", true), 3);
  assert.equal(progressIndex("answering", false), -1);
  assert.equal(progressIndex("answering", true), 1);
  assert.equal(progressIndex("done", false), -1);
});

test("parcours : un son et une phrase d'Ayem aux étapes clés", () => {
  assert.deepEqual(cuesFor("listening", { firstListen: true }), ["debut", "ecoute"]);
  assert.deepEqual(cuesFor("listening"), ["debut"]);
  assert.deepEqual(cuesFor("unlocking"), ["deverrouiller"]);
  assert.deepEqual(cuesFor("pin"), [], "après une proposition, Ayem vient de demander la confirmation");
  assert.deepEqual(cuesFor("pin", { afterUnlock: true }), ["code"]);
  assert.deepEqual(cuesFor("done", { operation: "cash_out" }), ["succes", "confirme", "retrait"]);
  assert.deepEqual(cuesFor("failed"), ["erreur", "echec"]);
  assert.equal(autoCloseMs("listening"), null);
  assert.ok((autoCloseMs("done") ?? 0) > 5000);
});

test("phrases d'Ayem : fichiers enregistrés, identiques dans l'application et sur le web", () => {
  const manifest = new URL("../assets/express/clips.json", import.meta.url);
  assert.ok(existsSync(manifest), "lancer scripts/build_express_clips.py");
  const recorded = (JSON.parse(readFileSync(manifest, "utf8")) as { clips: Record<string, string> }).clips;
  const index = readFileSync(new URL("../src/express/sources.ts", import.meta.url), "utf8");
  // Étapes sans lesquelles le parcours d'une opération serait muet.
  const essential = ["ecoute", "verification", "deverrouiller", "code", "confirme", "annule"];
  for (const [name, text] of Object.entries(VOICE_CLIPS)) {
    const file = new URL(`../assets/express/${name}.wav`, import.meta.url);
    if (!existsSync(file)) {
      assert.ok(!essential.includes(name), `phrase essentielle absente : ${name}`);
      assert.ok(!index.includes(`${name}:`), `${name} indexée sans fichier`);
      continue;
    }
    assert.equal(recorded[name], text, `phrase ${name} à réenregistrer`);
    assert.ok(index.includes(`${name}: require("../../assets/express/${name}.wav")`), `${name} absente de sources.ts`);
    const mobile = readFileSync(file);
    const web = readFileSync(new URL(`../../web/public/audio/express/${name}.wav`, import.meta.url));
    assert.ok(mobile.equals(web), `${name} : copies différentes`);
    assert.equal(String.fromCharCode(...mobile.subarray(0, 4)), "RIFF", name);
    assert.equal(new DataView(mobile.buffer, mobile.byteOffset).getUint16(22, true), 1, `${name} mono`);
  }
  for (const name of ["debut", "fin", "succes", "erreur"]) {
    assert.ok(index.includes(`${name}: require`), name);
  }
});

test("réponse courte au-dessus du pavé : le oui ou le non seulement", () => {
  assert.equal(leadAnswer("Oui, votre solde le permet. Je peux simuler : Transfert vers Maman — 20 000 FCFA."), "Oui, votre solde le permet.");
  assert.equal(leadAnswer("Non. Solde insuffisant (1 248 500 FCFA) pour un envoi de 2 000 000 FCFA."), "Non.");
  assert.equal(leadAnswer("Je peux simuler : Retrait M0001 — 15 000 FCFA."), "");
});
