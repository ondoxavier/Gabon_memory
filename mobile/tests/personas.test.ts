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

test("visage touché : même salutation que le web (présentation enregistrée)", async () => {
  const { readFileSync } = await import("node:fs");
  const web = readFileSync(new URL("../../web/lib/assist-tiles.ts", import.meta.url), "utf8");
  for (const p of STAGE.filter((s) => s.greeting)) {
    assert.ok(web.includes(`"${p.greeting}"`), `${p.name} : « ${p.greeting} » absent de PRESENTATION_PROMPTS`);
  }
  assert.equal(STAGE.filter((s) => s.greeting).length, 3);
});
