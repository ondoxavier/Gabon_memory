"""Détection de langue Ahyème (POC).

FR = principal · EN = intermédiaire · Fang / Punu / Bakota / Myènè = reconnaissance
de la langue + salutation native, puis réponse en français.

« Ahyème » vient du fang : connaître, savoir.
"""

from __future__ import annotations

import re
from typing import Literal

Lang = Literal["fr", "en", "fang", "punu", "bakota", "myene"]

SUPPORTED_LANGS: set[str] = {"fr", "en", "fang", "punu", "bakota", "myene"}

VERNACULAR_LANGS: set[str] = {"fang", "punu", "bakota", "myene"}

LANGUAGE_LABEL = {
    "fang": "fang",
    "punu": "yipunu (punu)",
    "bakota": "ikota (bakota)",
    "myene": "myènè (mpongwè)",
    "fr": "français",
    "en": "anglais",
}

# Marqueurs pondérés : 3 = très discriminant, 1 = fréquent mais partagé.
# Word boundaries obligatoires pour éviter les faux positifs français
# (« bia » dans « biais », « tan » dans « tant »…).
_MARKERS: dict[str, dict[int, tuple[str, ...]]] = {
    "fang": {
        3: (
            "fang", "ekang", "mbolo", "mbolani", "mbolo we", "mbol",
            "akiba", "akyba", "abora", "mbamba kiri", "mbembe kiri",
            "mbembe ngoge", "nnem", "nlem", "ayem", "wa yem", "me yem",
            "ma yen", "me ne", "nzame", "eyong", "nkukuma", "minkukuma",
            "kobo", "nlang", "esisim", "mininga", "mongo", "moan",
        ),
        1: ("bia", "mina", "nye", "nge", "ndo", "aya", "fam", "zam", "mot"),
    },
    "punu": {
        3: (
            "punu", "yipunu", "ipunu", "bapunu", "mughulu", "dibanda",
            "muyombi", "malembe", "nzambi", "mabundu", "dikaka", "murundu",
            "tsi punu", "ilambu", "bwiti",
        ),
        1: ("mwana", "tata", "mama wami", "dibotu"),
    },
    "bakota": {
        3: (
            "bakota", "ikota", "kota", "mekota", "bwete", "ngoyi",
            "mokuku", "makaya", "ndzobi",
        ),
        1: ("mwan", "ndzo"),
    },
    "myene": {
        3: (
            "myene", "myènè", "mpongwe", "mpongwè", "omyene", "galwa",
            "nkomi", "enenga", "orungu", "awandji", "azango", "ayo",
            "mbolo ayo", "ogowe", "ogooue", "inongo", "rendama",
        ),
        1: ("owendo", "nkomo", "ntchengue"),
    },
}

_MARKER_RE: dict[str, dict[int, re.Pattern[str]]] = {
    lang: {
        weight: re.compile(
            r"(?<!\w)(" + "|".join(re.escape(w) for w in words) + r")(?!\w)",
            re.I,
        )
        for weight, words in weights.items()
    }
    for lang, weights in _MARKERS.items()
}

_EN_HINTS = re.compile(
    r"\b(hello|hi|please|thanks|thank you|how much|balance|offer|plan|help|what|where|when|why|my|the|is|are|can|could)\b",
    re.I,
)
_FR_HINTS = re.compile(
    r"\b(bonjour|salut|merci|combien|solde|forfait|aide|comment|pourquoi|est[- ]ce|je|vous|mon|ma|mes|le|la|les)\b",
    re.I,
)

# Message réduit à une salutation → on répond juste par une salutation.
_GREETING_ONLY = re.compile(
    r"^\W*(mbolo\w*|mbol|akiba|ayo|mbote|salut|bonjour|hello|hi)"
    r"([\s,!.\-]+(we|wa|ayo|bonjour|à tous|a tous))?\W*$",
    re.I,
)

_SOON = (
    "Le fang, le yipunu, l’ikota et le myènè seront pleinement pris en charge "
    "dans les prochaines versions (CDC Kimba Connect)."
)

# Salutations natives — registre courtois, puis service en français.
VERNACULAR_GREETING = {
    "fang": "Mbolo ! Je reconnais le fang.",
    "punu": "Mbolo ! Je reconnais le yipunu.",
    "bakota": "Mbolo ! Je reconnais l’ikota.",
    "myene": "Mbolo ! Je reconnais le myènè.",
}

VERNACULAR_REPLY = {
    lang: (
        f"{greeting} Je suis Ahyème, l’assistante virtuelle de Gabon Telecom — Moov Africa. "
        f"Je vous réponds en français pour rester précise. {_SOON} "
        "Comment puis-je vous aider ?"
    )
    for lang, greeting in VERNACULAR_GREETING.items()
}


def _vernacular_scores(text: str) -> dict[str, int]:
    scores: dict[str, int] = {}
    for lang, weights in _MARKER_RE.items():
        total = 0
        for weight, pattern in weights.items():
            total += weight * len(pattern.findall(text))
        scores[lang] = total
    return scores


def detect_language(text: str, preferred: str | None = None) -> Lang:
    raw = (text or "").strip()
    if not raw:
        pref = (preferred or "fr").lower()
        return pref if pref in SUPPORTED_LANGS else "fr"  # type: ignore[return-value]

    fr = len(_FR_HINTS.findall(raw))
    en = len(_EN_HINTS.findall(raw))

    scores = _vernacular_scores(raw)
    best_lang, best = max(scores.items(), key=lambda kv: kv[1])
    # Un marqueur fort suffit ; sinon il faut dominer les indices FR/EN.
    if best >= 3 or (best >= 1 and best > fr and best > en):
        return best_lang  # type: ignore[return-value]

    if en > fr and en >= 2:
        return "en"
    if fr >= 1:
        return "fr"
    if en >= 1:
        return "en"

    pref = (preferred or "fr").lower()
    if pref in SUPPORTED_LANGS:
        return pref  # type: ignore[return-value]
    return "fr"


def coerce_llm_language(lang: Lang) -> str:
    """Langues vernaculaires → réponses FR guidées ; agent LLM FR/EN uniquement."""
    if lang == "en":
        return "en"
    return "fr"


def is_greeting_only(text: str) -> bool:
    return bool(_GREETING_ONLY.match((text or "").strip()))


def vernacular_greeting(lang: str) -> str:
    """Salutation native courte à placer devant une réponse en français."""
    return VERNACULAR_GREETING.get(lang, "")


def vernacular_stub(lang: Lang) -> str | None:
    """Réponse complète quand le client se contente de saluer dans sa langue."""
    if lang in VERNACULAR_REPLY:
        return VERNACULAR_REPLY[lang]
    return None
