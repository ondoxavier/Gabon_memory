"""Détection de langue Moov Assist (POC).

FR = principal · EN = intermédiaire · Fang / Myene = base (stubs CDC).
"""

from __future__ import annotations

import re
from typing import Literal

Lang = Literal["fr", "en", "fang", "myene"]

_FANG_HINTS = (
    "mbolo",
    "akiba",
    "nzame",
    "bia",
    "y'owé",
    "yowe",
    "fang",
    "ma yen",
)
_MYENE_HINTS = (
    "mpongwe",
    "mpongwè",
    "myene",
    "myènè",
    "ogowe",
    "owendo",
    "nkomi",
)
_EN_HINTS = re.compile(
    r"\b(hello|hi|please|thanks|thank you|how much|balance|offer|plan|help|what|where|when|why|my|the|is|are|can|could)\b",
    re.I,
)
_FR_HINTS = re.compile(
    r"\b(bonjour|salut|merci|combien|solde|forfait|aide|comment|pourquoi|est[- ]ce|je|vous|mon|ma|mes|le|la|les)\b",
    re.I,
)


VERNACULAR_REPLY = {
    "fang": (
        "Mbolo ! Moov Assist va comprendre un peu le Fang. "
        "Pour l’instant, continuez en français ou en anglais — "
        "Fang & Myene bientôt (CDC Kimba Connect). "
        "Mbolo, continuez en français s’il vous plaît."
    ),
    "myene": (
        "Mbote ! Moov Assist comprend un peu le Myene (Mpongwè). "
        "Pour l’instant, poursuivez en français ou en anglais — "
        "Fang & Myene bientôt (CDC Kimba Connect)."
    ),
}


def detect_language(text: str, preferred: str | None = None) -> Lang:
    raw = (text or "").strip()
    low = raw.lower()
    if not raw:
        pref = (preferred or "fr").lower()
        return pref if pref in {"fr", "en", "fang", "myene"} else "fr"

    fang_hits = sum(1 for h in _FANG_HINTS if h in low)
    myene_hits = sum(1 for h in _MYENE_HINTS if h in low)
    if fang_hits >= 1 and fang_hits >= myene_hits:
        return "fang"
    if myene_hits >= 1:
        return "myene"

    en = len(_EN_HINTS.findall(raw))
    fr = len(_FR_HINTS.findall(raw))
    if en > fr and en >= 2:
        return "en"
    if fr >= 1:
        return "fr"
    if en >= 1:
        return "en"

    pref = (preferred or "fr").lower()
    if pref in {"fr", "en", "fang", "myene"}:
        return pref  # type: ignore[return-value]
    return "fr"


def coerce_llm_language(lang: Lang) -> str:
    """Fang/Myene → réponses FR guidées ; agent LLM FR/EN uniquement."""
    if lang == "en":
        return "en"
    return "fr"


def vernacular_stub(lang: Lang) -> str | None:
    if lang in VERNACULAR_REPLY:
        return VERNACULAR_REPLY[lang]
    return None
