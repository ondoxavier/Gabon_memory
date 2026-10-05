/**
 * Suggestions de suivi contextuelles affichées sous les réponses de l'assistant.
 * Régression recette UX — « pas de suggestions contextuelles » : le backend
 * retombe souvent sur des tableaux fixes ; ces fonctions dérivent les puces de
 * suivi de l'intention réellement détectée dans le dernier échange, pour
 * qu'elles varient avec la conversation plutôt que d'être figées.
 */

export type SuggestionIntent = "balance" | "transfer" | "airtime" | "complaint" | "account";

const INTENT_KEYWORDS: [SuggestionIntent, string[]][] = [
  ["balance", ["solde", "combien j'ai", "combien il me reste", "balance du compte"]],
  ["transfer", ["transfert", "envoyer de l'argent", "envoi d'argent", "virement", "envoyer de l’argent"]],
  ["airtime", ["crédit", "recharge", "recharger", "acheter du crédit", "forfait"]],
  ["complaint", ["réclamation", "ticket", "plainte", "litige", "bloqué", "réclamer"]],
  ["account", ["identité", "kyc", "passkey", "sécuriser mon compte", "vérifier mon compte", "mot de passe"]],
];

const INTENT_SUGGESTIONS: Record<SuggestionIntent, [string, string]> = {
  balance: ["Voir mon historique", "Faire un transfert"],
  transfer: ["Vérifier les frais", "Consulter mes limites"],
  airtime: ["Acheter du crédit", "Voir mes dernières recharges"],
  complaint: ["Créer un ticket", "Suivre ma réclamation"],
  account: ["Vérifier mon identité", "Sécuriser mon compte"],
};

const DIACRITICS = /[̀-ͯ]/g;

/** Retire les accents pour une détection de mots-clés insensible aux diacritiques. */
function normalize(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(DIACRITICS, "");
}

/** Détecte l'intention en donnant priorité au message de l'utilisateur, puis à la réponse de l'assistant. */
export function detectSuggestionIntent(userText?: string, assistantText?: string): SuggestionIntent | null {
  for (const text of [userText, assistantText]) {
    const normalized = normalize(text || "");
    if (!normalized) continue;
    for (const [intent, keywords] of INTENT_KEYWORDS) {
      if (keywords.some((keyword) => normalized.includes(normalize(keyword)))) return intent;
    }
  }
  return null;
}

/** Retourne les 2 suggestions liées à l'intention détectée, ou un tableau vide si aucune intention reconnue. */
export function contextualSuggestions(userText?: string, assistantText?: string): string[] {
  const intent = detectSuggestionIntent(userText, assistantText);
  return intent ? [...INTENT_SUGGESTIONS[intent]] : [];
}
