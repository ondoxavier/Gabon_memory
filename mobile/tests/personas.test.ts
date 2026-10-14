import { test } from "node:test";
import assert from "node:assert/strict";
import { AYEM, STAGE, asPersona, resolvePersona } from "../src/lib/personas.ts";

test("OBIANG parle fang, MOUSSAVOU yipunu, IGONDJO myènè", () => {
  assert.equal(resolvePersona(null, "fang").name, "OBIANG");
  assert.equal(resolvePersona(null, "punu").name, "MOUSSAVOU");
  assert.equal(resolvePersona(null, "myene").name, "IGONDJO");
});

test("Ayem répond dès que la langue n'est pas natale", () => {
  assert.equal(resolvePersona(null, "fr"), AYEM);
  assert.equal(resolvePersona(null, undefined), AYEM);
  assert.equal(resolvePersona({ id: "inconnu" }, "fr"), AYEM);
});

test("le personnage annoncé par l'API prime sur la langue détectée", () => {
  assert.equal(resolvePersona({ id: "MOUSSAVOU" }, "fang").id, "moussavou");
  assert.equal(asPersona({ id: "obiang", name: "OBIANG" })?.language, "fang");
});

test("la scène montre les quatre visages, Ayem en premier", () => {
  assert.deepEqual(
    STAGE.map((p) => p.id),
    ["ayem", "obiang", "moussavou", "igondjo"],
  );
});
