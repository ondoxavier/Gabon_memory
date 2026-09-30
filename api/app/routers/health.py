"""Santé du service et capacités exposées au frontend."""

from __future__ import annotations

import os

from fastapi import APIRouter

from app import socle
from app.fang_demo import cabine_status
from app.language import SUPPORTED_LANGS, fang_stt_configured, fang_tts_configured
from app.live_ws import live_use_elevenlabs, resolve_voice_mode
from app.llm_router import available_providers
from app.security import max_audio_bytes
from app.voice import elevenlabs_configured, elevenlabs_model

router = APIRouter(tags=["health"])


@router.get("/health")
@router.get("/api/health")
def health():
    from app.users import PROVISIONAL_USERS

    return {
        "status": "ok",
        "service": "moov-assist-api",
        "stack": "fastapi+langgraph",
        "voice_default": True,
        "voice_mode": resolve_voice_mode(),
        "live_ws": "/ws/live",
        "stt_model": os.getenv("GROQ_STT_MODEL", "whisper-large-v3-turbo"),
        "fang_stt": fang_stt_configured(),
        "fang_stt_model": (os.getenv("FANG_STT_MODEL") or "").strip(),
        "fang_tts": fang_tts_configured(),
        # Prises de cabine réellement trouvées : 0 = Ayem répondra en synthèse.
        "cabine": cabine_status(),
        "tts_model": os.getenv("GEMINI_TTS_MODEL", "gemini-2.5-flash-preview-tts"),
        "tts_voice": "elevenlabs-cloned" if elevenlabs_configured() else "gemini-native",
        # Exposé pour diagnostiquer une voix « plate » : flash = rapide mais peu
        # expressif, turbo/multilingual = intonation plus humaine.
        "tts_cloned_model": elevenlabs_model() if elevenlabs_configured() else "",
        "languages": sorted(SUPPORTED_LANGS),
        "live_model": os.getenv(
            "GEMINI_LIVE_MODEL",
            "gemini-2.5-flash-native-audio-preview-12-2025",
        ),
        # Voix effectivement entendue en Live : native Gemini par défaut.
        "live_voice": "elevenlabs-cloned" if live_use_elevenlabs() else "gemini-native",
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
