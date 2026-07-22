"""Pipeline vocal conversationnel : STT rapide → LLM rotatif → TTS natif Gemini."""

from __future__ import annotations

import base64
import logging
import wave
from io import BytesIO
from typing import Any

import requests
from django.conf import settings

from assistant.services.chat import build_system_prompt, chat_with_llm
from assistant.services.language import detect_language

logger = logging.getLogger(__name__)


def _pcm_to_wav(pcm: bytes, sample_rate: int = 24000, channels: int = 1) -> bytes:
    buf = BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(channels)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm)
    return buf.getvalue()


def transcribe_audio(audio_bytes: bytes, filename: str, language: str) -> tuple[str, str]:
    """STT via Groq Whisper (rapide). Retourne (transcript, engine)."""
    key = (settings.GROQ_API_KEY or "").strip()
    if not key:
        raise RuntimeError("GROQ_API_KEY manquant pour le STT serveur")

    lang = "en" if language == "en" else "fr"
    url = "https://api.groq.com/openai/v1/audio/transcriptions"
    files = {"file": (filename or "audio.webm", audio_bytes)}
    data = {
        "model": settings.GROQ_STT_MODEL,
        "language": lang,
        "response_format": "json",
        "temperature": "0",
    }
    res = requests.post(
        url,
        headers={"Authorization": f"Bearer {key}"},
        files=files,
        data=data,
        timeout=45,
    )
    res.raise_for_status()
    text = (res.json().get("text") or "").strip()
    return text, "groq_whisper"


def synthesize_speech(text: str, language: str) -> tuple[bytes, str, str]:
    """
    TTS natif Gemini (audio génératif, pas un moteur TTS basique).
    Retourne (wav_bytes, mime, engine).
    """
    key = (settings.GEMINI_API_KEY or "").strip()
    if not key:
        raise RuntimeError("GEMINI_API_KEY manquant pour le TTS natif")

    model = settings.GEMINI_TTS_MODEL
    voice = "Aoede" if language == "fr" else "Kore"
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{model}:generateContent"
    )
    prompt = (
        f"Prononce naturellement en français, ton professionnel et chaleureux :\n{text}"
        if language != "en"
        else f"Speak naturally in English, warm professional tone:\n{text}"
    )
    payload: dict[str, Any] = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {
                "voiceConfig": {
                    "prebuiltVoiceConfig": {"voiceName": voice},
                }
            },
        },
    }
    res = requests.post(
        url,
        params={"key": key},
        headers={"Content-Type": "application/json"},
        json=payload,
        timeout=60,
    )
    res.raise_for_status()
    data = res.json()
    parts = (
        ((data.get("candidates") or [{}])[0].get("content") or {}).get("parts") or []
    )
    inline = None
    for part in parts:
        if "inlineData" in part:
            inline = part["inlineData"]
            break
        if "inline_data" in part:
            inline = part["inline_data"]
            break
    if not inline:
        raise RuntimeError("Gemini TTS: pas d'audio dans la réponse")

    raw = base64.b64decode(inline.get("data") or "")
    mime = inline.get("mimeType") or inline.get("mime_type") or "audio/L16;rate=24000"
    if "wav" in mime or raw[:4] == b"RIFF":
        return raw, "audio/wav", "gemini_native_tts"

    # PCM 16-bit LE → WAV pour lecture Flutter
    rate = 24000
    if "rate=" in mime:
        try:
            rate = int(mime.split("rate=")[-1].split(";")[0])
        except ValueError:
            rate = 24000
    wav = _pcm_to_wav(raw, sample_rate=rate)
    return wav, "audio/wav", "gemini_native_tts"


def voice_turn(
    audio_bytes: bytes,
    *,
    filename: str = "audio.webm",
    session_id: str | None = None,
    language: str | None = None,
) -> dict:
    """Tour vocal complet : audio → transcript → réponse LLM → audio natif."""
    lang_hint = language or "fr"
    transcript, stt_engine = transcribe_audio(audio_bytes, filename, lang_hint)
    if not transcript:
        # Toujours une réponse parlée — évite « silence total » côté client.
        empty_reply = (
            "I didn't catch that. Please speak a bit closer, or tap Send after speaking."
            if lang_hint == "en"
            else "Je n'ai pas bien saisi. Parlez un peu plus près, ou touchez Envoyer après avoir parlé."
        )
        audio_b64 = ""
        audio_mime = ""
        tts_engine = "client_tts"
        try:
            wav, mime, tts_engine = synthesize_speech(empty_reply, lang_hint)
            audio_b64 = base64.b64encode(wav).decode("ascii")
            audio_mime = mime
        except Exception as exc:  # noqa: BLE001
            logger.warning("TTS empty_transcript indisponible: %s", exc)
            tts_engine = "client_tts_fallback"
        return {
            "session_id": session_id or "",
            "language": lang_hint,
            "transcript": "",
            "reply": empty_reply,
            "audio_base64": audio_b64,
            "audio_mime": audio_mime,
            "stt_engine": stt_engine,
            "tts_engine": tts_engine,
            "llm_provider": "",
            "error": "empty_transcript",
        }

    lang = detect_language(transcript, preferred=language)
    chat_result = chat_with_llm(
        transcript,
        session_id=session_id,
        language=lang,
        input_mode="voice",
    )

    audio_b64 = ""
    audio_mime = ""
    tts_engine = "client_tts"
    try:
        wav, mime, tts_engine = synthesize_speech(chat_result["reply"], lang)
        audio_b64 = base64.b64encode(wav).decode("ascii")
        audio_mime = mime
    except Exception as exc:  # noqa: BLE001
        logger.warning("TTS natif indisponible, fallback client: %s", exc)
        tts_engine = "client_tts_fallback"

    return {
        **chat_result,
        "transcript": transcript,
        "audio_base64": audio_b64,
        "audio_mime": audio_mime,
        "stt_engine": stt_engine,
        "tts_engine": tts_engine,
        "mode": "voice_turn",
    }


def live_system_instruction(language: str, knowledge_snippet: str = "") -> str:
    return build_system_prompt(language, knowledge_snippet)
