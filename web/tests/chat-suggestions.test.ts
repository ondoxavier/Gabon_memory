import { describe, expect, it } from "vitest";
import { contextualSuggestions, detectSuggestionIntent } from "../lib/chat-suggestions";

/**
 * Régression recette UX — « pas de suggestions contextuelles ».
 * Les suggestions doivent varier avec l'intention détectée dans la conversation,
 * pas rester un tableau fixe indépendant du contexte.
 */
describe("contextualSuggestions", () => {
  it("propose historique/transfert après une question sur le solde", () => {
    expect(contextualSuggestions("Quel est mon solde ?", "")).toEqual(["Voir mon historique", "Faire un transfert"]);
  });

  it("propose frais/limites après une intention de transfert", () => {
    expect(contextualSuggestions("Je veux faire un transfert à mon frère", "")).toEqual(["Vérifier les frais", "Consulter mes limites"]);
  });

  it("propose crédit/recharges après une intention d'achat de crédit", () => {
    expect(contextualSuggestions("Comment acheter du crédit ?", "")).toEqual(["Acheter du crédit", "Voir mes dernières recharges"]);
  });

  it("propose ticket/réclamation après une intention de réclamation", () => {
    expect(contextualSuggestions("J'ai un problème, mon compte est bloqué", "")).toEqual(["Créer un ticket", "Suivre ma réclamation"]);
  });

  it("propose identité/sécurité après une intention liée au compte", () => {
    expect(contextualSuggestions("Je veux vérifier mon identité", "")).toEqual(["Vérifier mon identité", "Sécuriser mon compte"]);
  });

  it("retombe sur la réponse de l'assistant si le message utilisateur ne révèle aucune intention", () => {
    expect(contextualSuggestions("bonjour", "Votre solde est de 12 000 FCFA.")).toEqual(["Voir mon historique", "Faire un transfert"]);
  });

  it("ne détecte aucune intention et renvoie un tableau vide pour un échange neutre", () => {
    expect(detectSuggestionIntent("bonjour", "Comment puis-je vous aider ?")).toBeNull();
    expect(contextualSuggestions("bonjour", "Comment puis-je vous aider ?")).toEqual([]);
  });

  it("change réellement de suggestions d'un tour à l'autre de la même conversation", () => {
    const first = contextualSuggestions("Quel est mon solde ?", "");
    const second = contextualSuggestions("Je veux envoyer de l'argent", "");
    expect(first).not.toEqual(second);
  });

  it("est insensible aux accents et à la casse", () => {
    expect(detectSuggestionIntent("QUEL EST MON SOLDE")).toBe("balance");
    expect(detectSuggestionIntent("ma reclamation")).toBe("complaint");
  });
});
