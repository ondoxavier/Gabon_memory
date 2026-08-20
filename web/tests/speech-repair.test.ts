import { describe, expect, it } from "vitest";
import { appendLiveTranscript } from "../lib/live-transcript";
import { looksLikeHandoff, repairSpokenText } from "../lib/speech-repair";
import { facilitatorTicketMessage, ticketReference } from "../lib/escalate-copy";

describe("dictée Live", () => {
  it("recolle les syllabes au lieu d’insérer des espaces", () => {
    let text = "";
    for (const chunk of ["peux-tu ", "cré", "er", " un ", "tic", "ket", " ou ", "bi", "en", " att", " ra", " sser", " mon ", "pro", "blème"]) {
      text = appendLiveTranscript(text, chunk);
    }
    expect(text).toContain("créer");
    expect(text).toContain("ticket");
    expect(text).toContain("bien");
    expect(text).toContain("adresser");
    expect(text).not.toMatch(/cré er/);
    expect(text).not.toMatch(/tic ket/);
  });

  it("répare une phrase déjà espacée et la formule « à rien ne réunit »", () => {
    const out = repairSpokenText(
      "peux-tu cré er un tic ket ou bi en att ra sser mon pro blème ? à rien ne réunit.",
    );
    expect(out).toContain("créer un ticket");
    expect(out).toContain("bien adresser");
    expect(out).toMatch(/n['’]aboutit à rien/);
    expect(looksLikeHandoff(out)).toBe(true);
    expect(repairSpokenText("Ma koumou Pass Data *555*4#")).toBe("Ma koumou Pass Data *555*4#");
  });
});

describe("accusé de dossier", () => {
  it("affiche la référence MV, jamais l’id Prisma", () => {
    expect(
      ticketReference({ id: "cmt13lphb000004l7ucx0gphz", reference: "MV-2026-18841" }),
    ).toBe("MV-2026-18841");
    expect(facilitatorTicketMessage("MV-2026-18841")).toContain("MV-2026-18841");
    expect(facilitatorTicketMessage("MV-2026-18841")).not.toMatch(/composez le 222/i);
  });
});
