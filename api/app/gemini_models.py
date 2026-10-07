"""Modèles Gemini de secours quand le quota journalier d'un modèle est épuisé.

Le quota gratuit est compté **par modèle et par jour** (`GenerateRequestsPerDay
PerProjectPerModel-FreeTier`). Quand un modèle est à sec, réessayer dans la
minute ne sert à rien : on passe au modèle suivant de la liste. Les listes se
règlent par variable (`GEMINI_STT_MODELS`, `GEMINI_AUDIO_FAQ_MODELS`, virgules) ;
à défaut, le modèle configuré puis `gemini-2.5-flash-lite`, vérifié disponible
et suffisant pour le choix direct de FAQ.
"""

from __future__ import annotations

import logging
import os
import time
from collections.abc import Callable

import httpx

from app.deps import httpx_client_kwargs
from app.logsafe import safe

logger = logging.getLogger(__name__)

FALLBACK_MODELS: tuple[str, ...] = ("gemini-2.5-flash-lite",)
# Synthèse vocale : modèles de secours présents sur les deux projets (liste `models` du 7 oct. 2026).
FALLBACK_TTS_MODELS: tuple[str, ...] = ("gemini-2.5-flash-preview-tts", "gemini-3.8-flash-lite-tts")
_BASE = "https://generativelanguage.googleapis.com/v1beta"


def candidate_keys() -> list[str]:
    """Clés Gemini à essayer dans l'ordre : `GEMINI_API_KEY`, puis `GEMINI_API_KEY_MOOV`
    et toute autre `GEMINI_API_KEY_<NOM>`. Chaque projet Google a son propre quota
    journalier : quand une clé est à sec, la suivante prend le relais."""
    names = ["GEMINI_API_KEY", "GEMINI_API_KEY_MOOV"] + sorted(
        n for n in os.environ if n.startswith("GEMINI_API_KEY_") and n != "GEMINI_API_KEY_MOOV"
    )
    keys: list[str] = []
    for n in names:
        v = (os.getenv(n) or "").strip()
        if v and v not in keys:
            keys.append(v)
    return keys


def primary_key() -> str:
    keys = candidate_keys()
    return keys[0] if keys else ""


def gemini_configured() -> bool:
    return bool(candidate_keys())


def candidate_models(
    single_var: str, list_var: str, default: str, fallbacks: tuple[str, ...] = FALLBACK_MODELS
) -> list[str]:
    """Modèles à essayer dans l'ordre, sans doublon : liste explicite, sinon configuré + secours."""
    explicit = [m.strip() for m in (os.getenv(list_var) or "").split(",") if m.strip()]
    first = (os.getenv(single_var) or "").strip() or default
    ordered = explicit or [first, *fallbacks]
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


def post_generate(
    models: list[str],
    payload: dict | Callable[[str], dict],
    *,
    timeout: float,
    label: str,
    path: str = "models/{model}:generateContent",
) -> tuple[dict, str, str]:
    """Appel Gemini avec bascule : pour chaque modèle, chaque clé.

    - 429 journalier ou 404 (modèle inconnu de ce projet) : clé suivante, puis modèle suivant ;
    - 429 par minute ou 503 : nouvel essai après une pause, même clé ;
    - délai dépassé : modèle suivant ;
    - autre erreur HTTP : levée aussitôt, sans jamais citer l'URL (elle porte la clé).

    `payload` peut dépendre du modèle (API Interactions). Renvoie (réponse JSON, modèle, clé).
    """
    keys = candidate_keys()
    if not keys:
        raise RuntimeError(f"{label}: GEMINI_API_KEY manquant")
    last_error = "aucun modèle"
    for model in models:
        url = f"{_BASE}/{path.format(model=model)}"
        body_payload = payload(model) if callable(payload) else payload
        slow = False
        for key in keys:
            data: dict = {}
            for attempt, pause in enumerate((0.0, 2.0, 5.0), start=1):
                if pause:
                    time.sleep(pause)
                try:
                    with httpx.Client(**httpx_client_kwargs(timeout=timeout)) as client:
                        res = client.post(url, params={"key": key}, json=body_payload)
                except httpx.HTTPError as exc:
                    last_error = f"{model}: {type(exc).__name__}"
                    slow = True
                    break
                try:
                    body = res.json() if isinstance(res.json(), dict) else {}
                except Exception:  # noqa: BLE001
                    body = {}
                if should_switch_model(res.status_code, body):
                    last_error = f"{model}: HTTP {res.status_code} (quota journalier ou modèle inconnu pour cette clé)"
                    logger.info("%s: %s, clé suivante", label, last_error)
                    break
                if res.status_code == 503 and attempt >= 2:
                    # Modèle saturé (« high demand ») : c'est le modèle qui sature, pas la
                    # clé. Après un nouvel essai, on passe au modèle suivant.
                    last_error = f"{model}: HTTP 503 (modèle saturé)"
                    slow = True
                    break
                if res.status_code in (429, 503) and attempt < 3:
                    continue
                if res.status_code >= 400:
                    raise RuntimeError(f"{label} HTTP {res.status_code}: {safe(body.get('error', {}).get('message', ''))[:120]}")
                data = body
                break
            if data:
                return data, model, key
            if slow:
                break
    raise RuntimeError(f"{label} indisponible : {last_error}")
