// Copie de web/lib/speech-repair.ts : garder les deux fichiers identiques (vérifié par mobile/tests/voice-rules.test.ts).
/** Recolle les syllabes cassées par Gemini Live (« cré er » → « créer »). */

const PHRASES: Array<[RegExp, string]> = [
  [/(?<!\w)[àa]\s+rien\s+ne\s+r[ée]unit\b/gi, "ça n'aboutit à rien"],
  [/(?<!\w)ça\s+rien\s+ne\s+r[ée]unit\b/gi, "ça n'aboutit à rien"],
];

const NGRAMS = new Map<string, string>([
  ["cre|er", "créer"],
  ["tic|ket", "ticket"],
  ["pro|bleme", "problème"],
  ["bi|en", "bien"],
  ["att|ra|sser", "adresser"],
  ["a|dres|ser", "adresser"],
  ["ad|res|ser", "adresser"],
]);

const LEXICON = new Set(
  [
    "adresser",
    "adresse",
    "agent",
    "aide",
    "appel",
    "assistance",
    "attente",
    "aboutit",
    "bien",
    "conseiller",
    "contacter",
    "creer",
    "créer",
    "dossier",
    "envoyer",
    "escalade",
    "facture",
    "forfait",
    "humain",
    "incident",
    "internet",
    "ouvrir",
    "parler",
    "plainte",
    "probleme",
    "problème",
    "reclamation",
    "réclamation",
    "reseau",
    "réseau",
    "solde",
    "suivre",
    "ticket",
    "transmettre",
    "create",
    "problem",
    "please",
    "help",
    "balance",
    "advisor",
  ].map(fold),
);

export function fold(token: string): string {
  return (token || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
}

export function isKnownWord(word: string): boolean {
  return LEXICON.has(fold(word));
}

function lastWord(text: string): string {
  const match = text.match(/[A-Za-zÀ-ÿ0-9’']+$/);
  return match?.[0] || "";
}

function firstWord(text: string): string {
  const match = text.match(/^[A-Za-zÀ-ÿ0-9’']+/);
  return match?.[0] || "";
}

export function shouldGlueWords(prev: string, chunk: string): boolean {
  const left = lastWord(prev);
  const right = firstWord(chunk);
  if (!left || !right) return false;
  if (isKnownWord(left + right)) return true;
  return NGRAMS.has(`${fold(left)}|${fold(right)}`);
}

const WORD = /^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ’']*$/;

function tryMerge(words: string[]): { text: string; span: number } | null {
  for (let span = Math.min(4, words.length); span >= 2; span -= 1) {
    const chunk = words.slice(0, span);
    if (chunk.some((piece) => piece.length > 8)) continue;
    const key = chunk.map((piece) => fold(piece)).join("|");
    if (NGRAMS.has(key)) return { text: NGRAMS.get(key)!, span };
    const glued = chunk.join("");
    if (isKnownWord(glued) && chunk.every((piece) => piece.length <= 6)) {
      return { text: glued, span };
    }
  }
  return null;
}

export function repairSpokenText(text: string): string {
  const source = (text || "").trim();
  if (!source) return "";
  const parts = source.match(/[A-Za-zÀ-ÿ0-9’']+|[^\sA-Za-zÀ-ÿ0-9]+|\s+/g) || [];
  const out: string[] = [];
  let index = 0;
  while (index < parts.length) {
    const token = parts[index]!;
    if (/^\s+$/.test(token) || !WORD.test(token)) {
      out.push(token);
      index += 1;
      continue;
    }
    const words = [token];
    let cursor = index + 1;
    while (cursor < parts.length && words.length < 4) {
      const piece = parts[cursor]!;
      if (/^\s+$/.test(piece)) {
        cursor += 1;
        continue;
      }
      if (WORD.test(piece) && piece.length <= 8) {
        words.push(piece);
        cursor += 1;
        continue;
      }
      break;
    }
    const merged = tryMerge(words);
    if (!merged) {
      out.push(token);
      index += 1;
      continue;
    }
    out.push(merged.text);
    let seen = 0;
    index += 1;
    while (seen < merged.span - 1 && index < parts.length) {
      if (WORD.test(parts[index]!)) seen += 1;
      index += 1;
    }
  }
  let result = out.join("");
  result = result.replace(/\s{2,}/g, " ").replace(/\s+([?.!,;:…])/g, "$1").replace(/([?.!])(\S)/g, "$1 $2");
  for (const [pattern, replacement] of PHRASES) {
    result = result.replace(pattern, replacement);
  }
  return result.trim();
}

export function looksLikeHandoff(text: string): boolean {
  const t = repairSpokenText(text);
  if (/\b(statut|suivi|où en est|ou en est)\b/i.test(t) && /\b(ticket|réclamation|reclamation|plainte)\b/i.test(t)) {
    return false;
  }
  const asksTicket = /\b(créer|creer|ouvrir)\b/i.test(t) && /\b(ticket|réclamation|reclamation|dossier)\b/i.test(t);
  const asksProblem = /\b(adresser|transmettre)\b/i.test(t) && /\b(problème|probleme|plainte|réclamation|reclamation)\b/i.test(t);
  const asksAgent =
    /\b(parler à un agent|conseiller humain|conseiller|opérateur|operateur)\b/i.test(t) &&
    !/\b(retrait|retirer|matricule)\b/i.test(t);
  return asksTicket || asksProblem || asksAgent;
}

export function looksLikeCapabilityRefusal(text: string): boolean {
  return /je ne peux pas|en tant qu.assistante virtuelle|ne peux pas créer|contactez directement le service/i.test(
    text || "",
  );
}
