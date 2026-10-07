"""Modèles Gemini de secours quand le quota journalier d'un modèle est épuisé.

Le quota gratuit est compté **par modèle et par jour** (`GenerateRequestsPerDay
PerProjectPerModel-FreeTier`). Quand un modèle est à sec, réessayer dans la
minute ne sert à rien : on passe au modèle suivant de la liste. Les listes se
règlent par variable (`GEMINI_STT_MODELS`, `GEMINI_AUDIO_FAQ_MODELS`, virgules) ;
à défaut, le modèle configuré puis `gemini-2.5-flash-lite`, vérifié disponible
et suffisant pour le choix direct de FAQ.
"""

from __future__ import annotations

import os

FALLBACK_MODELS: tuple[str, ...] = ("gemini-2.5-flash-lite",)


def candidate_models(single_var: str, list_var: str, default: str) -> list[str]:
    """Modèles à essayer dans l'ordre, sans doublon : liste explicite, sinon configuré + secours."""
    explicit = [m.strip() for m in (os.getenv(list_var) or "").split(",") if m.strip()]
    first = (os.getenv(single_var) or "").strip() or default
    ordered = explicit or [first, *FALLBACK_MODELS]
    seen: list[str] = []
    for m in ordered:
        if m and m not in seen:
            seen.append(m)
    return seen


def is_daily_quota(error_json: dict | None) -> bool:
    """Vrai si l'erreur 429 porte sur un quota journalier (inutile de réessayer tout de suite)."""
    err = (error_json or {}).get("error") or {}
    for detail in err.get("details") or []:
        for violation in detail.get("violations") or []:
            if "PerDay" in str(violation.get("quotaId") or ""):
                return True
    return False


def should_switch_model(status: int, error_json: dict | None) -> bool:
    """404 (modèle retiré) ou 429 journalier : passer au modèle suivant."""
    return status == 404 or (status == 429 and is_daily_quota(error_json))
