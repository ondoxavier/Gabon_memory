/**
 * Règles voix (AGENTS.md, 8 octobre 2026) côté application : la voix vient
 * toujours de l'API (fichiers OBIANG et MOUSSAVOU, voix féminine d'Ayem).
 * L'application n'embarque aucune synthèse vocale locale, donc aucune voix
 * masculine possible et aucune lecture en français d'une réponse fang ou yipunu.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const TTS_PACKAGES = ["expo-speech", "react-native-tts", "@react-native-voice/voice", "react-native-sound"];

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

test("aucune bibliothèque de synthèse vocale dans les dépendances", () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as Record<string, Record<string, string>>;
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  for (const name of TTS_PACKAGES) assert.equal(deps[name], undefined, `${name} interdit`);
});

test("aucun appel de synthèse locale dans le code de l'application", () => {
  for (const file of sources(join(ROOT, "src"))) {
    const code = readFileSync(file, "utf8");
    assert.doesNotMatch(code, /Speech\.speak|speechSynthesis|Tts\.speak/, file);
  }
});

test("assemblage des transcriptions identique au web", () => {
  for (const name of ["live-transcript.ts", "speech-repair.ts"]) {
    const web = readFileSync(join(ROOT, "..", "web", "lib", name), "utf8");
    const copy = readFileSync(join(ROOT, "src", "lib", "shared", name), "utf8");
    assert.equal(copy.slice(copy.indexOf("\n") + 1), web, `${name} diverge de web/lib/${name}`);
  }
});
