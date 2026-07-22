"""Détection et labels de langues (FR par défaut, EN, stubs Fang / Myene)."""

from __future__ import annotations

import re

SUPPORTED = {
    "fr": {"name": "Français", "status": "ready", "tts_locale": "fr-FR"},
    "en": {"name": "English", "status": "ready", "tts_locale": "en-US"},
    "fan": {"name": "Fang", "status": "coming_soon", "tts_locale": "fr-FR"},
    "mye": {"name": "Myene", "status": "coming_soon", "tts_locale": "fr-FR"},
}

_EN_HINTS = re.compile(
    r"\b(hello|hi|how|what|where|when|why|please|thanks|help|offer|package|"
    r"balance|call|customer|service|agency|data|internet)\b",
    re.I,
)
_FR_HINTS = re.compile(
    r"\b(bonjour|salut|comment|quoi|où|quand|pourquoi|merci|aide|forfait|"
    r"solde|appel|service|client|agence|données|internet|recharge)\b",
    re.I,
)


def detect_language(text: str, preferred: str | None = None) -> str:
    if preferred and preferred in SUPPORTED and SUPPORTED[preferred]["status"] == "ready":
        return preferred
    if preferred in {"fan", "mye"}:
        # Vernaculaires : bientôt — fallback FR pour le POC
        return "fr"

    sample = (text or "").strip()
    if not sample:
        return preferred if preferred in SUPPORTED else "fr"

    en_score = len(_EN_HINTS.findall(sample))
    fr_score = len(_FR_HINTS.findall(sample))
    if en_score > fr_score:
        return "en"
    return "fr"


def language_catalog() -> list[dict]:
    return [
        {"code": code, **meta}
        for code, meta in SUPPORTED.items()
    ]
