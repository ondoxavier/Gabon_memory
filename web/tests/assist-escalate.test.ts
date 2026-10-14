import { describe, expect, it } from "vitest";
import {
  DEFAULT_ESCALATE_MOTIVE,
  ESCALATE_REASON_MAX,
  ESCALATE_SUMMARY_MAX,
  buildEscalateBody,
} from "../lib/assist-escalate";

describe("escalade depuis l'assistant : motif court, contexte détaillé", () => {
  it("met le motif seul dans summary et le contexte dans reason", () => {
    const body = buildEscalateBody({
      motive: "Transfert bloqué",
      lastMessage: "Mon transfert de 5000 n'est pas arrivé",
      recent: [
        { speaker: "Client", text: "Bonjour" },
        { speaker: "Ayem", text: "Bonjour, que puis-je faire pour vous ?" },
      ],
      conversationId: "conv-1",
    });
    expect(body.summary).toBe("Transfert bloqué");
    expect(body.reason.startsWith("Transfert bloqué")).toBe(true);
    expect(body.reason).toContain("Dernier message : Mon transfert de 5000 n'est pas arrivé");
    expect(body.reason).toContain("Ayem : Bonjour, que puis-je faire pour vous ?");
    expect(body.conversationId).toBe("conv-1");
  });

  it("borne summary à 160 caractères et reason au plafond de la route", () => {
    const body = buildEscalateBody({
      motive: "a".repeat(400),
      recent: Array.from({ length: 30 }, () => ({ speaker: "Client", text: "x".repeat(500) })),
      lastMessage: "y".repeat(900),
    });
    expect(body.summary.length).toBeLessThanOrEqual(ESCALATE_SUMMARY_MAX);
    expect(body.reason.length).toBeLessThanOrEqual(ESCALATE_REASON_MAX);
  });

  it("a toujours un motif lisible et omet une conversation inconnue", () => {
    const body = buildEscalateBody({ motive: "   " });
    expect(body.summary).toBe(DEFAULT_ESCALATE_MOTIVE);
    expect(body.reason.length).toBeGreaterThanOrEqual(3);
    expect("conversationId" in body).toBe(false);
  });

  it("le texte ne contient aucun tiret cadratin", () => {
    const body = buildEscalateBody({ motive: "Motif", lastMessage: "Texte", recent: [{ speaker: "Client", text: "Texte" }] });
    expect(body.reason).not.toContain("—");
  });
});
