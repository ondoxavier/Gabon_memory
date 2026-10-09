import { describe, expect, it } from "vitest";
import { noticeDuration, toUserNotice } from "../lib/user-notice";

describe("messages affichés au client", () => {
  it("masque les détails techniques", () => {
    for (const raw of [
      "WebSocket Live erreur — API sur :8020 ?",
      "API FastAPI Moov Assist indisponible. Lancez : cd api && uvicorn app.main:app --port 8020",
      "GEMINI_API_KEY manquant",
      "Connexion Live interrompue (code 1006)",
      "Micro inaccessible — bascule navigateur STT.",
      "TypeError: Failed to fetch",
    ]) {
      const shown = toUserNotice(raw);
      expect(shown).not.toMatch(/8020|FastAPI|uvicorn|GEMINI|code 1006|STT|TypeError|fetch/i);
      expect(shown.length).toBeGreaterThan(10);
    }
  });

  it("laisse passer un message déjà clair", () => {
    expect(toUserNotice("Conversation restaurée.")).toBe("Conversation restaurée.");
    expect(toUserNotice("Votre réclamation RC-12 est maintenant résolue.")).toBe("Votre réclamation RC-12 est maintenant résolue.");
  });

  it("laisse le temps de lire", () => {
    expect(noticeDuration("Ok")).toBe(5_000);
    expect(noticeDuration("x".repeat(100))).toBe(7_800);
    expect(noticeDuration("x".repeat(500))).toBe(10_000);
  });
});
