"""Santé du service et capacités exposées au frontend."""

from __future__ import annotations

import os

from app.live_ws import live_voice_name
from app.voice import ayem_prebuilt_voice

from typing import Annotated

from fastapi import APIRouter, Header, HTTPException, Request

from app import socle
from app import canned_audio, personas
from app.fang_demo import cabine_status
from app.language import SUPPORTED_LANGS, fang_stt_configured
from app.live_ws import resolve_voice_mode
from app.llm_router import available_providers
from app.security import max_audio_bytes

router = APIRouter(tags=["health"])


def _operations_caller(
    request: Request, x_assistant_api_key: str | None, authorization: str | None
) -> bool:
    """L'appel porte-t-il les droits d'exploitation (`require_operations`) ?

    Clé de service, jeton super administrateur ou rôle ADMIN. N'est appelé que si
    l'appel porte un en-tête d'authentification : la sonde de déploiement et le
    socle web lisent la réponse publique sans décompte de débit.
    """
    from app.deps import require_operations

    try:
        require_operations(request, x_assistant_api_key, authorization)
    except HTTPException:
        return False
    return True


@router.get("/health")
@router.get("/api/health")
def health(
    request: Request,
    x_assistant_api_key: Annotated[str | None, Header(alias="X-Assistant-Api-Key")] = None,
    authorization: Annotated[str | None, Header()] = None,
):
    """Santé du service.

    Publique : le strict nécessaire au frontend (mode voix, chemin du Live).
    Exploitation (clé de service, super administrateur, ADMIN) : le détail des
    capacités (modèles, fournisseurs, voix, prises de cabine, comptes provisoires),
    lu notamment par `scripts/check_voice_rules.py` avec la clé de service.
    Sans clé configurée (poste local, tests), l'appel non authentifié vaut appel de
    service, comme pour les autres routes.
    """
    public = {
        "status": "ok",
        "service": "moov-assist-api",
        "voice_mode": resolve_voice_mode(),
        "live_ws": "/ws/live",
    }
    from app.security import assistant_api_key, require_api_key_in_production

    if x_assistant_api_key or authorization:
        allowed = _operations_caller(request, x_assistant_api_key, authorization)
    else:
        allowed = not assistant_api_key() and not require_api_key_in_production()
    return {**public, **_details()} if allowed else public


def _details() -> dict:
    """Détail réservé à l'exploitation : aucune donnée de ce bloc n'est publique."""
    from app.users import PROVISIONAL_USERS

    return {
        "stack": "fastapi+langgraph",
        "voice_default": True,
        "stt_model": os.getenv("GROQ_STT_MODEL", "whisper-large-v3-turbo"),
        "fang_stt": fang_stt_configured(),
        "fang_stt_model": (os.getenv("FANG_STT_MODEL") or "").strip(),
        # Prises de cabine réellement trouvées : 0 = Ayem répondra en synthèse.
        "cabine": cabine_status(),
        # Lot 1 : réponses de cabine lisibles (data/cabine/lot1/fang/reponses.json + WAV présents).
        "lot1_recorded": len(canned_audio.index("fang")),
        # Personnages par langue natale et disponibilité de leur présentation.
        "personas": personas.status(),
        "tts_model": os.getenv("GEMINI_TTS_MODEL", "gemini-2.5-flash-preview-tts"),
        # Fournisseurs du Live dans l'ordre d'essai, ceux qui ont une clé (aucun secret exposé).
        "live_providers": _live_providers(),
        # Voix préconstruites retenues (toujours féminines) pour le tour et le Live.
        "voice_female": {
            "tour_fr": ayem_prebuilt_voice("fr"),
            "tour_en": ayem_prebuilt_voice("en"),
            "live_fr": live_voice_name("fr"),
            "live_en": live_voice_name("en"),
        },
        # Voix française d'Ayem, dans l'ordre d'essai (aucun identifiant exposé).
        "voice_fr": [
            name
            for name, on in (
                ("gemini_voix_concue", (os.getenv("GEMINI_TTS_VOICE_ID") or "").startswith("voice")),
                ("elevenlabs_clone", bool(os.getenv("ELEVENLABS_VOICE_ID") and os.getenv("ELEVENLABS_API_KEY"))),
                ("gemini_preconstruite_guidee", True),
                ("xai_ara", bool(os.getenv("XAI_GROK_API_MOOV") or os.getenv("XAI_API_KEY"))),
            )
            if on
        ],
        # Exposé pour diagnostiquer une voix « plate » : flash = rapide mais peu
        # expressif, turbo/multilingual = intonation plus humaine.
        "languages": sorted(SUPPORTED_LANGS),
        "live_model": os.getenv(
            "GEMINI_LIVE_MODEL",
            "gemini-2.5-flash-native-audio-preview-12-2025",
        ),
        # Voix effectivement entendue en Live : native Gemini par défaut.
        "llm_providers": available_providers(),
        "max_audio_bytes": max_audio_bytes(),
        "auth": {
            "api_key_required": bool(os.getenv("ASSISTANT_API_KEY")),
            "ws_api_key_required": (os.getenv("WS_REQUIRE_API_KEY") or "").lower()
            in {"1", "true", "yes"},
        },
        # L'escalade crée une réclamation dans le socle Next quand le pont est
        # configuré ; sinon elle reste un accusé local.
        "ticketing": "socle" if socle.configured() else "local",
        "provisional_users": [
            {"phone": u["phoneE164"], "name": u["displayName"]}
            for u in PROVISIONAL_USERS.values()
        ],
    }


@router.get("/")
def root():
    return {
        "service": "Moov Assist FastAPI",
        "docs": "/docs",
        "pipeline": "Live /ws/live · turn Whisper→LangGraph→TTS",
        "live_ws": "/ws/live",
        "note": "Frontend Next.js séparé (web/). FastAPI = API uniquement.",
    }


def _live_providers() -> list[str]:
    from app import live_realtime
    from app.gemini_models import gemini_configured

    out = []
    for name in live_realtime.fallback_order():
        if (name == "gemini" and gemini_configured()) or (name != "gemini" and live_realtime.provider(name)):
            out.append(name + (" (en pause)" if live_realtime.cooling(name) else ""))
    return out
