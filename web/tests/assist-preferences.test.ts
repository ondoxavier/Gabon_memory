import { describe, expect, it } from "vitest";
import {
  DISPLAY_LANGUAGE_KEY,
  VIEW_MODE_KEY,
  normalizeRole,
  readDisplayLanguage,
  readViewMode,
  roleAllowsSimple,
  roleBadge,
  shouldAskDisplayLanguage,
  writeDisplayLanguage,
  writeViewMode,
} from "../lib/display-preferences";
import { nextSpokenHint } from "../lib/spoken-language";
import { isRecordedAudio } from "../lib/recorded-audio";

function memoryStore(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    data,
  };
}

const throwing = {
  getItem: () => {
    throw new Error("stockage bloqué");
  },
  setItem: () => {
    throw new Error("stockage bloqué");
  },
};

describe("préférence « Ma langue »", () => {
  it("absente au premier usage, puis relue telle quelle", () => {
    const store = memoryStore();
    expect(readDisplayLanguage(store)).toBeNull();
    writeDisplayLanguage("fang", store);
    expect(store.data.get(DISPLAY_LANGUAGE_KEY)).toBe("fang");
    expect(readDisplayLanguage(store)).toBe("fang");
  });

  it("une valeur inconnue est ignorée, un stockage bloqué ne casse rien", () => {
    expect(readDisplayLanguage(memoryStore({ [DISPLAY_LANGUAGE_KEY]: "klingon" }))).toBeNull();
    expect(readDisplayLanguage(throwing)).toBeNull();
    expect(() => writeDisplayLanguage("punu", throwing)).not.toThrow();
    expect(readDisplayLanguage(null)).toBeNull();
  });

  it("l'écran s'ouvre seul au premier usage d'un client seulement", () => {
    expect(shouldAskDisplayLanguage("CUSTOMER", null)).toBe(true);
    expect(shouldAskDisplayLanguage(undefined, null)).toBe(true);
    expect(shouldAskDisplayLanguage("CUSTOMER", "fr")).toBe(false);
    expect(shouldAskDisplayLanguage("AGENT", null)).toBe(false);
    expect(shouldAskDisplayLanguage("ADMIN", null)).toBe(false);
  });
});

describe("affichage simple ou complet selon le rôle", () => {
  it("simple par défaut pour un client, mémorisé ensuite", () => {
    const store = memoryStore();
    expect(readViewMode("CUSTOMER", store)).toBe("simple");
    writeViewMode("full", store);
    expect(store.data.get(VIEW_MODE_KEY)).toBe("full");
    expect(readViewMode("CUSTOMER", store)).toBe("full");
    expect(readViewMode("CUSTOMER", throwing)).toBe("simple");
  });

  it("complet imposé au conseiller et à l'administrateur, avec leur repère", () => {
    const store = memoryStore({ [VIEW_MODE_KEY]: "simple" });
    expect(readViewMode("AGENT", store)).toBe("full");
    expect(readViewMode("ADMIN", store)).toBe("full");
    expect(roleAllowsSimple("AGENT")).toBe(false);
    expect(roleBadge("AGENT")).toBe("Mode conseiller");
    expect(roleBadge("ADMIN")).toBe("Mode administrateur");
    expect(roleBadge("CUSTOMER")).toBeNull();
  });

  it("un rôle absent ou inconnu vaut client", () => {
    expect(normalizeRole(undefined)).toBe("CUSTOMER");
    expect(normalizeRole("SUPERUSER")).toBe("CUSTOMER");
    expect(normalizeRole("ADMIN")).toBe("ADMIN");
  });
});

describe("indice de langue de la prise suivante : jamais collant", () => {
  it("fang seulement quand OBIANG a répondu, yipunu quand c'est MOUSSAVOU", () => {
    expect(nextSpokenHint({ personaId: "obiang", detectedLanguage: "fang" })).toBe("fang");
    expect(nextSpokenHint({ personaId: "OBIANG" })).toBe("fang");
    expect(nextSpokenHint({ personaId: "moussavou", detectedLanguage: "punu" })).toBe("punu");
  });

  it("retour au français dès qu'Ayem répond, même si la détection disait fang", () => {
    expect(nextSpokenHint({ personaId: null, detectedLanguage: "fang" })).toBe("fr");
    expect(nextSpokenHint({ personaId: null, detectedLanguage: "fr" })).toBe("fr");
    expect(nextSpokenHint({})).toBe("fr");
  });

  it("l'anglais reconnu par l'API reste en anglais", () => {
    expect(nextSpokenHint({ personaId: null, detectedLanguage: "en" })).toBe("en");
  });

  it("une suite de tours ne reste pas bloquée sur le fang", () => {
    const replies = [
      { personaId: "obiang", detectedLanguage: "fang" },
      { personaId: null, detectedLanguage: "fr" },
    ];
    expect(replies.map(nextSpokenHint)).toEqual(["fang", "fr"]);
  });
});

describe("son enregistré ou synthèse (contrat C4)", () => {
  it("reconnaît la valeur neutre du BFF", () => {
    expect(isRecordedAudio("recorded")).toBe(true);
    expect(isRecordedAudio("RECORDED")).toBe(true);
    expect(isRecordedAudio("synthesis")).toBe(false);
    expect(isRecordedAudio("")).toBe(false);
    expect(isRecordedAudio(undefined)).toBe(false);
  });

  it("reconnaît encore les noms bruts de moteur d'un BFF pas à jour", () => {
    expect(isRecordedAudio("fang-cabine-wav")).toBe(true);
    expect(isRecordedAudio("punu-cabine-wav")).toBe(true);
    expect(isRecordedAudio("fang-recorded+valeur")).toBe(true);
    expect(isRecordedAudio("fang-synth")).toBe(true);
    expect(isRecordedAudio("gemini_custom_voice")).toBe(false);
  });
});
