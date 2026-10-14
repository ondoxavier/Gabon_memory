import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  FANG_ADVISOR_QUESTION,
  FANG_CHIP_PROMPTS,
  FR_CHIPS,
  PRESENTATION_PROMPTS,
  TILES,
  chipsFor,
  nativeLangAttr,
  nextQuickReplies,
  tilesFor,
} from "../lib/assist-tiles";

// Le dépôt est un monorepo : la CI web extrait tout le dépôt, l'API est à côté.
const API = join(__dirname, "..", "..", "api");

type Lot1Item = { faq_id: string; question_natif_ref?: string; wav_relpath?: string };
type DemoItem = { faq_id?: string; question_fang?: string };

const lot1: Lot1Item[] = JSON.parse(
  readFileSync(join(API, "data", "cabine", "lot1", "fang", "reponses.json"), "utf-8"),
).items;
const demo: DemoItem[] = JSON.parse(readFileSync(join(API, "knowledge", "test_fang.json"), "utf-8"));

/** Prise de la fiche de démonstration, cherchée comme `fang_demo.recorded_wav` (voix de lecture puis cabine). */
function demoWav(faqId: string): boolean {
  const audioId = `fq_fang_${faqId.split("-").pop()}_a.wav`;
  for (const root of [join(API, "data", "ayem_voix"), join(API, "data", "cabine", "wav")]) {
    if (!existsSync(root)) continue;
    for (const speaker of readdirSync(root, { withFileTypes: true })) {
      if (speaker.isDirectory() && existsSync(join(root, speaker.name, audioId))) return true;
    }
  }
  return false;
}

/** Question native exacte d'une fiche qui a son fichier dans l'image de l'API. */
function servedNativeQuestions(): Map<string, string> {
  const served = new Map<string, string>();
  for (const item of lot1) {
    const q = (item.question_natif_ref || "").trim();
    if (q && item.wav_relpath && existsSync(join(API, "data", "cabine", item.wav_relpath))) served.set(q, `lot1:${item.faq_id}`);
  }
  for (const item of demo) {
    const q = (item.question_fang || "").trim();
    if (q && item.faq_id && demoWav(item.faq_id)) served.set(q, `demo:${item.faq_id}`);
  }
  return served;
}

describe("tuiles : questions natives exactes du corpus, avec fichier", () => {
  const served = servedNativeQuestions();

  it("chaque tuile fang recopie mot pour mot une question native qui sert un fichier d'OBIANG", () => {
    for (const tile of TILES) {
      expect(served.get(tile.questionFang), `${tile.id} : « ${tile.questionFang} » absent du corpus servi`).toBe(
        `${tile.source.corpus}:${tile.source.faqId}`,
      );
    }
  });

  it("la demande de conseiller en fang est celle du corpus de démonstration (prise fq_fang_037_a)", () => {
    expect(served.get(FANG_ADVISOR_QUESTION)).toBe("demo:FQ-037");
  });

  it("chaque puce fang sert un fichier : question native exacte, ou « Mbolo » (présentation d'OBIANG)", () => {
    for (const prompt of FANG_CHIP_PROMPTS) {
      if (prompt === "Mbolo") continue;
      expect(served.has(prompt), `« ${prompt} »`).toBe(true);
    }
    expect(existsSync(join(API, "data", "ayem_voix", "speaker_a", "obiang_presentation.wav"))).toBe(true);
    expect(existsSync(join(API, "data", "ayem_voix", "speaker_a", "moussavou_presentation.wav"))).toBe(true);
    expect(existsSync(join(API, "data", "ayem_voix", "speaker_a", "igondjo_presentation.wav"))).toBe(true);
  });

  it("les anciennes puces qui ne servaient pas de fichier ont disparu", () => {
    for (const old of ["Ma nsua solde", "Ma nsua Moov Money *555#", "Ma nsua agent"]) {
      expect(FANG_CHIP_PROMPTS).not.toContain(old);
      expect(TILES.map((t) => t.questionFang)).not.toContain(old);
    }
  });

  it("la présentation enregistrée se demande par une salutation validée", () => {
    expect(PRESENTATION_PROMPTS).toEqual({
      fang: "Mbolo Obiang",
      punu: "Marambura Moussavou",
      myene: "Mbolwani Igondjo",
    });
  });

  it("la salutation d'IGONDJO est la question de sa fiche myènè, recopiée à l'identique", () => {
    const fiche = JSON.parse(readFileSync(join(API, "knowledge", "test_myene.json"), "utf-8"))[0];
    expect(fiche.audio_id).toBe("igondjo_presentation");
    expect(fiche.question_fang).toBe(PRESENTATION_PROMPTS.myene);
  });
});

describe("choix des tuiles selon la langue d'affichage", () => {
  it("en fang, chaque tuile envoie la question native, prises humaines d'abord", () => {
    const tiles = tilesFor("fang");
    expect(tiles).toHaveLength(TILES.length);
    for (const tile of tiles) {
      expect(tile.promptLang).toBe("fan");
      expect(TILES.find((t) => t.id === tile.id)?.questionFang).toBe(tile.prompt);
    }
    // La fiche dont le fichier est une synthèse préparée passe en dernier.
    expect(tiles[tiles.length - 1].id).toBe("depot");
  });

  it("en français, chaque tuile envoie la question française, dans l'ordre d'usage", () => {
    const tiles = tilesFor("fr");
    expect(tiles.map((t) => t.id)).toEqual(TILES.map((t) => t.id));
    for (const tile of tiles) {
      expect(tile.promptLang).toBeUndefined();
      expect(tile.prompt).toBe(TILES.find((t) => t.id === tile.id)?.questionFr);
    }
  });

  it("en yipunu, les tuiles envoient la question française : Ayem répond en attendant les prises", () => {
    expect(tilesFor("punu")).toEqual(tilesFor("fr"));
  });

  it("en myènè aussi : seule la présentation d'IGONDJO est enregistrée", () => {
    expect(tilesFor("myene")).toEqual(tilesFor("fr"));
  });

  it("libellés courts et pictogramme pour chaque tuile", () => {
    for (const tile of TILES) {
      expect(tile.label.length).toBeLessThanOrEqual(22);
      expect(tile.icon).toBeTruthy();
    }
  });
});

describe("puces de suggestion", () => {
  it("une réponse d'OBIANG garde les puces fang, même si une intention française est détectée", () => {
    expect(
      nextQuickReplies({ personaId: "obiang", contextual: ["Voir mon historique", "Faire un transfert"], backend: ["Solde"] }),
    ).toEqual([...FANG_CHIP_PROMPTS]);
  });

  it("une réponse d'Ayem suit l'intention détectée, puis l'API, sinon rien", () => {
    expect(nextQuickReplies({ personaId: null, contextual: ["Vérifier les frais"], backend: ["X"] })).toEqual(["Vérifier les frais"]);
    expect(nextQuickReplies({ personaId: null, contextual: [], backend: ["X"] })).toEqual(["X"]);
    expect(nextQuickReplies({ personaId: "moussavou", contextual: [], backend: [] })).toEqual([]);
  });

  it("au départ, la langue d'affichage ordonne les puces", () => {
    const fang = chipsFor({ hasMessages: false, display: "fang", quickReplies: [] });
    expect(fang[0]).toEqual({ label: "Mbolo", prompt: "Mbolo", lang: "fan" });
    const fr = chipsFor({ hasMessages: false, display: "fr", quickReplies: [] });
    expect(fr[0].prompt).toBe(FR_CHIPS[0]);
    expect(fr[0].lang).toBeUndefined();
  });

  it("les puces fang retenues après une réponse portent l'attribut de langue", () => {
    const chips = chipsFor({ hasMessages: true, display: "fr", quickReplies: [...FANG_CHIP_PROMPTS] });
    expect(chips.every((c) => c.lang === "fan")).toBe(true);
    const fr = chipsFor({ hasMessages: true, display: "fang", quickReplies: ["Vérifier les frais"] });
    expect(fr).toEqual([{ label: "Vérifier les frais", prompt: "Vérifier les frais" }]);
  });

  it("attribut lang des bulles natives", () => {
    expect(nativeLangAttr("fang")).toBe("fan");
    expect(nativeLangAttr("punu")).toBe("puu");
    expect(nativeLangAttr("myene")).toBe("mye");
    expect(nativeLangAttr("fr")).toBeUndefined();
    expect(nativeLangAttr(null)).toBeUndefined();
  });
});
