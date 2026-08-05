"""Détection de langue Moov Assist / Ahyème (POC).

FR = principal · EN = intermédiaire · Fang / Punu / Bakota / Myènè = base (stubs CDC).
"""

from __future__ import annotations

import re
from typing import Literal

Lang = Literal["fr", "en", "fang", "punu", "bakota", "myene"]

SUPPORTED_LANGS: set[str] = {"fr", "en", "fang", "punu", "bakota", "myene"}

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
    "omyene",
    "ogowe",
    "owendo",
    "nkomi",
)
_PUNU_HINTS = (
    "punu",
    "yipunu",
    "ipunu",
    "bapunu",
)
_BAKOTA_HINTS = (
    "bakota",
    "ikota",
    "kota",
)
_EN_HINTS = re.compile(
    r"\b(hello|hi|please|thanks|thank you|how much|balance|offer|plan|help|what|where|when|why|my|the|is|are|can|could)\b",
    re.I,
)
_FR_HINTS = re.compile(
    r"\b(bonjour|salut|merci|combien|solde|forfait|aide|comment|pourquoi|est[- ]ce|je|vous|mon|ma|mes|le|la|les)\b",
    re.I,
)


_SOON = "Fang, Punu, Bakota & Myènè arrivent bientôt (CDC Kimba Connect)."

VERNACULAR_REPLY = {
    "fang": (
        "Mbolo ! Je suis Ahyème, votre assistant gabonais Moov Africa. "
        f"Je comprends un peu le Fang — {_SOON} "
        "Pour l’instant, continuez en français ou en anglais s’il vous plaît."
    ),
    "punu": (
        "Mbolo ! Je suis Ahyème, votre assistant gabonais Moov Africa. "
        f"Je comprends un peu le Yipunu — {_SOON} "
        "Pour l’instant, continuez en français ou en anglais s’il vous plaît."
    ),
    "bakota": (
        "Mbolo ! Je suis Ahyème, votre assistant gabonais Moov Africa. "
        f"Je comprends un peu l’Ikota — {_SOON} "
        "Pour l’instant, continuez en français ou en anglais s’il vous plaît."
    ),
    "myene": (
        "Mbolo ! Je suis Ahyème, votre assistant gabonais Moov Africa. "
        f"Je comprends un peu le Myènè (Mpongwè) — {_SOON} "
        "Pour l’instant, poursuivez en français ou en anglais."
    ),
}


def detect_language(text: str, preferred: str | None = None) -> Lang:
    raw = (text or "").strip()
    low = raw.lower()
    if not raw:
        pref = (preferred or "fr").lower()
        return pref if pref in SUPPORTED_LANGS else "fr"  # type: ignore[return-value]

    vern_hits = {
        "fang": sum(1 for h in _FANG_HINTS if h in low),
        "punu": sum(1 for h in _PUNU_HINTS if h in low),
        "bakota": sum(1 for h in _BAKOTA_HINTS if h in low),
        "myene": sum(1 for h in _MYENE_HINTS if h in low),
    }
    best_lang, best_hits = max(vern_hits.items(), key=lambda kv: kv[1])
    if best_hits >= 1:
        return best_lang  # type: ignore[return-value]

    en = len(_EN_HINTS.findall(raw))
    fr = len(_FR_HINTS.findall(raw))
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


def vernacular_stub(lang: Lang) -> str | None:
    if lang in VERNACULAR_REPLY:
        return VERNACULAR_REPLY[lang]
    return None
