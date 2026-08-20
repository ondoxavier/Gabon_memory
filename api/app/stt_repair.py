"""Répare la dictée Live : syllabes séparées (« cré er » → « créer »)."""

from __future__ import annotations

import re
import unicodedata

_PHRASES: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"(?i)(?<!\w)[àa]\s+rien\s+ne\s+r[ée]unit\b"), "ça n'aboutit à rien"),
    (re.compile(r"(?i)(?<!\w)ça\s+rien\s+ne\s+r[ée]unit\b"), "ça n'aboutit à rien"),
)

# Suites de fragments que le lexique deux-à-deux ne reconstitue pas.
_NGRAMS: dict[tuple[str, ...], str] = {
    ("cre", "er"): "créer",
    ("tic", "ket"): "ticket",
    ("pro", "bleme"): "problème",
    ("bi", "en"): "bien",
    ("att", "ra", "sser"): "adresser",
    ("a", "dres", "ser"): "adresser",
    ("ad", "res", "ser"): "adresser",
    ("tra", "cer"): "tracer",
    ("re", "cla", "ma", "tion"): "réclamation",
    ("re", "cla", "mation"): "réclamation",
    ("pro", "ble"): "problème",
}

_LEXICON = frozenset(
    {
        "adresser",
        "adresse",
        "agent",
        "aide",
        "appel",
        "assister",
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
        "retirer",
        "solde",
        "suivre",
        "ticket",
        "transmettre",
        "transfert",
        "create",
        "problem",
        "please",
        "ticket",
        "help",
        "balance",
        "advisor",
    }
)


def _fold(token: str) -> str:
    raw = unicodedata.normalize("NFD", (token or "").lower())
    return "".join(ch for ch in raw if unicodedata.category(ch) != "Mn")


_LEXICON_FOLD = frozenset(_fold(item) for item in _LEXICON)


def _known(word: str) -> bool:
    return _fold(word) in _LEXICON_FOLD


_WORD = re.compile(r"^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ’']*$")


def _try_merge(words: list[str]) -> tuple[str, int] | None:
    for span in range(min(4, len(words)), 1, -1):
        chunk = words[:span]
        if any(len(piece) > 8 for piece in chunk):
            continue
        key = tuple(_fold(piece) for piece in chunk)
        if key in _NGRAMS:
            return _NGRAMS[key], span
        glued = "".join(chunk)
        if _known(glued) and all(len(piece) <= 6 for piece in chunk):
            return glued, span
    return None


def repair_spoken_text(text: str) -> str:
    """Recolle les syllabes cassées par le STT Live, sans toucher aux USSD ni au fang."""
    source = (text or "").strip()
    if not source:
        return ""
    parts = re.findall(r"[A-Za-zÀ-ÿ0-9’']+|[^\sA-Za-zÀ-ÿ0-9]+|\s+", source)
    out: list[str] = []
    index = 0
    while index < len(parts):
        token = parts[index]
        if token.isspace() or not _WORD.match(token):
            out.append(token)
            index += 1
            continue
        words = [token]
        cursor = index + 1
        while cursor < len(parts) and len(words) < 4:
            piece = parts[cursor]
            if piece.isspace():
                cursor += 1
                continue
            if _WORD.match(piece) and len(piece) <= 8:
                words.append(piece)
                cursor += 1
                continue
            break
        merged = _try_merge(words)
        if not merged:
            out.append(token)
            index += 1
            continue
        replacement, span = merged
        out.append(replacement)
        seen = 0
        index += 1
        while seen < span - 1 and index < len(parts):
            if _WORD.match(parts[index]):
                seen += 1
            index += 1
    text = "".join(out)
    text = re.sub(r"\s{2,}", " ", text)
    text = re.sub(r"\s+([?.!,;:…])", r"\1", text)
    text = re.sub(r"([?.!])(\S)", r"\1 \2", text)
    for pattern, replacement in _PHRASES:
        text = pattern.sub(replacement, text)
    return text.strip()
