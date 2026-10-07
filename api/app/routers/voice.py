"""Voix : Live bidirectionnel, transcription, synthèse et tour complet."""

from __future__ import annotations

import asyncio
import base64
import logging
import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, WebSocket
from pydantic import BaseModel

from app import audio_faq
from app.assistant import compose_chat
from app.deps import guard_ai, want_audio
from app.language import tts_language
from app.live_ws import live_voice_session
from app.security import max_audio_bytes
from app.voice import _guess_mime, maybe_tts_b64, synthesize_speech, transcribe_audio

logger = logging.getLogger(__name__)

router = APIRouter(tags=["voice"])

MAX_TTS_CHARS = 900


def _voice_lang(raw: str) -> str:
    """Indice de langue envoyé par le client. « auto » (ou rien) = français avec
    détection automatique du fang / yipunu dans ce qui est dit."""
    lang = (raw or "fr").strip().lower()
    if lang in {"en", "fang"}:
        return lang
    return "fr"


def _looks_vernacular(transcript: str) -> bool:
    """Le transcript a l'air d'une langue natale, même sans indice du client.

    Trois signaux, du plus sûr au plus large : une fiche du corpus de
    démonstration reconnue phonétiquement ; le détecteur lexical, dont les
    marqueurs couvrent les formes attestées des deux corpus ; une majorité de
    mots qui ne ressemblent ni au français ni à l'anglais, avec une attaque
    bantu. La recherche phonétique du lot 1 n'entre pas ici : ses preuves sont
    souvent des emprunts français (« solde », « retrait ») qui ne distinguent rien. Le dernier rattrape les transcriptions Whisper qui écrivent le fang
    « à la française » sans qu'aucun marqueur du dictionnaire n'y survive.
    """
    from app import fang_demo
    from app.language import VERNACULAR_LANGS, explain_language

    if not transcript.strip():
        return False
    if fang_demo.match_entry(transcript) is not None:
        return True
    profile = explain_language(transcript)
    if profile.get("verdict") in VERNACULAR_LANGS:
        return True
    return bool(
        float(profile.get("foreign_ratio") or 0) >= 0.5 and int(profile.get("bantu") or 0) >= 1
    )


class TtsIn(BaseModel):
    text: str
    language: str = "fr"


async def _read_audio(file: UploadFile) -> bytes:
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Audio vide")
    if len(raw) > max_audio_bytes():
        raise HTTPException(status_code=413, detail="Audio trop volumineux")
    return raw


async def _transcribe(raw: bytes, filename: str, language: str) -> tuple[str, str]:
    try:
        return await asyncio.to_thread(transcribe_audio, raw, filename, language)
    except ValueError as exc:
        raise HTTPException(status_code=413, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"STT indisponible: {exc}") from exc


@router.websocket("/ws/live")
async def ws_live(websocket: WebSocket, language: str = "fr"):
    """Conversation audio bidirectionnelle (Gemini Live)."""
    await live_voice_session(websocket, language=language)


@router.post("/api/stt")
async def stt(
    file: UploadFile = File(...),
    language: str = Form("fr"),
    _auth=Depends(guard_ai),
):
    raw = await _read_audio(file)
    transcript, engine = await _transcribe(raw, file.filename or "audio.webm", _voice_lang(language))
    return {"transcript": transcript, "engine": engine, "language": language}


@router.post("/api/tts")
async def tts(body: TtsIn, _auth=Depends(guard_ai)):
    text = (body.text or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="Texte vide")
    lang = tts_language(_voice_lang(body.language))
    clipped = text[:MAX_TTS_CHARS]
    if lang == "fang":
        audio = await asyncio.to_thread(lambda: maybe_tts_b64(clipped, "fang"))
        if audio.get("audio_base64"):
            return {**audio, "language": lang}
    try:
        wav, mime, engine = await asyncio.to_thread(synthesize_speech, clipped, lang)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"TTS indisponible: {exc}") from exc
    return {
        "audio_base64": base64.b64encode(wav).decode("ascii"),
        "audio_mime": mime,
        "tts_engine": engine,
        "language": lang,
    }


@router.post("/api/voice/turn")
async def voice_turn(
    file: UploadFile = File(...),
    language: str = Form("fr"),
    conversationId: str | None = Form(None),
    includeAudio: bool = Form(True),
    userId: str | None = Form(None),
    _auth=Depends(guard_ai),
):
    """Tour vocal : Whisper → LangGraph (contrôle) → TTS Gemini."""
    raw = await _read_audio(file)
    lang = _voice_lang(language)
    cid = conversationId or uuid.uuid4().hex

    # Fang : le modèle audio choisit directement la FAQ (speech-to-speech), la réponse
    # validée est rejouée (texte natif + WAV cabine). Sans choix confiant : transcription.
    if lang == "fang" and audio_faq.enabled():
        try:
            choice = await asyncio.to_thread(
                audio_faq.choose_faq, raw, _guess_mime(file.filename or "audio.webm"), lang
            )
        except Exception as exc:  # noqa: BLE001
            choice = None
            logger.warning("Choix direct de FAQ indisponible, repli transcription: %s", exc)
        if choice and choice.confident:
            utterance = audio_faq.question_for(choice.faq_id, lang)
            result = await asyncio.to_thread(
                compose_chat,
                utterance,
                conversation_id=cid,
                user_id=userId,
                language_hint="fang",
                include_audio=includeAudio,
            )
            payload = result.model_dump()
            payload["transcript"] = choice.heard or utterance
            payload["stt_engine"] = choice.engine
            payload["steps"] = [
                f"audio_faq:{choice.faq_id}({choice.confidence:.2f})",
                *(payload.get("steps") or []),
            ]
            return payload

    transcript, stt_engine = await _transcribe(raw, file.filename or "audio.webm", lang)

    # Langue automatique : le client n'a rien annoncé (ou « fr »), mais ce qui est
    # dit ressemble à une langue natale. On redonne alors sa chance au choix
    # direct de FAQ par le modèle audio, bien plus sûr qu'un transcript Whisper
    # du fang écrit à la française.
    if lang == "fr" and transcript and audio_faq.enabled() and _looks_vernacular(transcript):
        try:
            choice = await asyncio.to_thread(
                audio_faq.choose_faq, raw, _guess_mime(file.filename or "audio.webm"), "fang"
            )
        except Exception as exc:  # noqa: BLE001
            choice = None
            logger.warning("Choix direct de FAQ (auto) indisponible: %s", exc)
        if choice and choice.confident:
            utterance = audio_faq.question_for(choice.faq_id, "fang")
            result = await asyncio.to_thread(
                compose_chat,
                utterance,
                conversation_id=cid,
                user_id=userId,
                language_hint="fang",
                include_audio=includeAudio,
            )
            payload = result.model_dump()
            payload["transcript"] = choice.heard or transcript
            payload["stt_engine"] = f"{stt_engine}+{choice.engine}"
            payload["steps"] = [
                "stt",
                f"audio_faq_auto:{choice.faq_id}({choice.confidence:.2f})",
                *(payload.get("steps") or []),
            ]
            return payload

    if not transcript:
        empty = (
            "I didn't catch that. Please speak a bit closer, or type your question."
            if lang == "en"
            else "Je n'ai pas bien saisi. Parlez un peu plus près, ou tapez votre question."
        )
        tts_lang = tts_language(lang)
        audio = await asyncio.to_thread(
            lambda: maybe_tts_b64(empty, tts_lang, enabled=want_audio(includeAudio))
        )
        return {
            "conversationId": cid,
            "language": lang,
            "transcript": "",
            "message": empty,
            "spoken": empty,
            "engine": "empty_transcript",
            "stt_engine": stt_engine,
            "sources": [],
            "approved": True,
            "steps": ["stt"],
            "providers_used": [],
            **audio,
        }

    # FR : auto-détecte fang / yipunu dans le transcript. Fang forcé : NLU canned.
    if lang == "en":
        hint = "en"
    elif lang == "fang":
        hint = "fang"
    else:
        hint = "auto"
    result = await asyncio.to_thread(
        compose_chat,
        transcript,
        conversation_id=cid,
        user_id=userId,
        language_hint=hint,
        include_audio=includeAudio,
    )
    payload = result.model_dump()
    payload["transcript"] = transcript
    payload["stt_engine"] = stt_engine
    payload["steps"] = ["stt", *(payload.get("steps") or [])]
    return payload
