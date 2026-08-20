"""STT Whisper (Groq/OpenAI) + TTS Gemini — clés lues depuis le .env."""

from __future__ import annotations

import base64
import logging
import os
import re
import wave
from io import BytesIO

import httpx

from app.deps import httpx_client_kwargs

logger = logging.getLogger(__name__)


def _env(name: str, default: str = "") -> str:
    return (os.getenv(name) or default).strip()


def _digit_words(digit: str, *, language: str) -> str:
    fr = {
        "0": "zéro",
        "1": "un",
        "2": "deux",
        "3": "trois",
        "4": "quatre",
        "5": "cinq",
        "6": "six",
        "7": "sept",
        "8": "huit",
        "9": "neuf",
    }
    en = {
        "0": "zero",
        "1": "one",
        "2": "two",
        "3": "three",
        "4": "four",
        "5": "five",
        "6": "six",
        "7": "seven",
        "8": "eight",
        "9": "nine",
    }
    table = en if language == "en" else fr
    return table.get(digit, digit)


def _spell_ussd(code: str, *, language: str) -> str:
    """*555# → « étoile cinq cinq cinq dièse » (lisible à voix haute)."""
    parts: list[str] = []
    for ch in code:
        if ch == "*":
            parts.append("star" if language == "en" else "étoile")
        elif ch == "#":
            parts.append("hash" if language == "en" else "dièse")
        elif ch.isdigit():
            parts.append(_digit_words(ch, language=language))
        elif ch == "+":
            parts.append("plus")
    return " ".join(parts)


def for_tts(text: str, language: str = "fr") -> str:
    """Réécrit le texte pour une diction TTS claire (marque, USSD, Ayem).

    Le message affiché reste inchangé ; seul le flux audio reçoit cette forme.
    """
    raw = (text or "").strip()
    if not raw:
        return raw
    lang = "en" if language == "en" else "fr"
    out = raw

    # Codes USSD avant le reste (éviter de casser les chiffres isolés).
    out = re.sub(
        r"\*\d[\d*]*#",
        lambda m: _spell_ussd(m.group(0), language=lang),
        out,
    )
    # Numéro service 222 (mot entier).
    out = re.sub(
        r"(?<!\d)222(?!\d)",
        "two two two" if lang == "en" else "deux deux deux",
        out,
    )

    if lang == "en":
        # Domaines / e-mails d’abord (avant le remplacement Moov → Move).
        replacements = (
            (r"contact@moov-africa\.ga", "contact at move-africa dot G A"),
            (r"moov-africa\.ga", "move-africa dot G A"),
            (r"moovafrica\.ga", "move africa dot G A"),
            (r"\bAyem\b", "Eye-em"),
            (r"\bMoov Money\b", "Move Money"),
            (r"\bMoov Assist\b", "Move Assist"),
            (r"\bMoov Africa\b", "Move Africa"),
            (r"\bMoov\b", "Move"),
            (r"\bGabon Telecom\b", "Gabon Telecom"),
            (r"\bFCFA\b|\bXAF\b", "CFA francs"),
            (r"\bFTTH\b", "fiber F T T H"),
            (r"\b4G\+?", "four G"),
            (r"\bSMS\b", "S M S"),
            (r"\bPIN\b", "PIN"),
            (r"\bPUK\b", "P U K"),
            (r"\bUSSD\b", "U S S D"),
            (r"\+\s*241\s*", "plus two four one "),
        )
    else:
        # FR : Ayem ≈ « A-yème » ; Moov ≈ « Mouve » (marque orale Gabon).
        replacements = (
            (r"contact@moov-africa\.ga", "contact arobase mouve-africa point G A"),
            (r"moov-africa\.ga", "mouve-africa point G A"),
            (r"moovafrica\.ga", "mouve africa point G A"),
            (r"\bAyem\b", "A-yème"),
            (r"\bMoov Money\b", "Mouve Money"),
            (r"\bMoov Assist\b", "Mouve Assist"),
            (r"\bMoov Africa\b", "Mouve Africa"),
            (r"\bMoov\b", "Mouve"),
            (r"\bGabon Telecom\b", "Gabon Télécom"),
            (r"\bFCFA\b|\bXAF\b", "francs C F A"),
            (r"\bFTTH\b", "fibre F T T H"),
            (r"\b4G\+?", "quatre G"),
            (r"\bSMS\b", "S M S"),
            (r"\bPIN\b", "code pin"),
            (r"\bPUK\b", "P U K"),
            (r"\bUSSD\b", "U S S D"),
            (r"\+\s*241\s*", "plus deux quatre un "),
            (r"\bHeures Liberté\b", "Heures Liberté"),
        )

    for pattern, repl in replacements:
        out = re.sub(pattern, repl, out, flags=re.IGNORECASE)

    out = re.sub(r"\s{2,}", " ", out).strip()
    return out


def _pcm_to_wav(pcm: bytes, sample_rate: int = 24000, channels: int = 1) -> bytes:
    buf = BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(channels)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm)
    return buf.getvalue()


def max_audio_bytes() -> int:
    try:
        return max(64_000, int(_env("MAX_AUDIO_BYTES", str(3 * 1024 * 1024)) or "3145728"))
    except ValueError:
        return 3 * 1024 * 1024


def assert_audio_size(audio_bytes: bytes) -> None:
    limit = max_audio_bytes()
    if len(audio_bytes) > limit:
        raise ValueError(f"Audio trop volumineux (max {limit} octets)")


def _guess_mime(filename: str) -> str:
    name = (filename or "audio.webm").lower()
    if name.endswith(".wav"):
        return "audio/wav"
    if name.endswith(".mp3"):
        return "audio/mpeg"
    if name.endswith(".ogg") or name.endswith(".opus"):
        return "audio/ogg"
    if name.endswith(".m4a") or name.endswith(".mp4"):
        return "audio/mp4"
    return "audio/webm"


def transcribe_audio(
    audio_bytes: bytes,
    filename: str = "audio.webm",
    language: str = "fr",
) -> tuple[str, str]:
    """Whisper large-v3-turbo via Groq (ou OpenAI en secours)."""
    assert_audio_size(audio_bytes)
    lang = "en" if language == "en" else "fr"
    groq_key = _env("GROQ_API_KEY")
    openai_key = _env("OPENAI_API_KEY")
    model = _env("GROQ_STT_MODEL", "whisper-large-v3-turbo")
    fname = filename or "audio.webm"
    mime = _guess_mime(fname)

    if groq_key:
        url = "https://api.groq.com/openai/v1/audio/transcriptions"
        key = groq_key
        engine = "groq_whisper"
    elif openai_key:
        url = "https://api.openai.com/v1/audio/transcriptions"
        key = openai_key
        model = _env("OPENAI_STT_MODEL", "whisper-1")
        engine = "openai_whisper"
    else:
        raise RuntimeError("GROQ_API_KEY ou OPENAI_API_KEY requis pour le STT")

    # Amorce lexicale : aide Whisper à restituer les mots Moov et les
    # salutations gabonaises (sinon « mbolo » ressort en « M. Bolo »).
    prompt = (
        "Moov Africa, Gabon Telecom, Moov Money, Ayem, forfait, Heures Liberté, FCFA, Libreville, "
        "mbolo, akiba, ma yem, nge, yipunu, ikota, myènè, mpongwè."
        if lang != "en"
        else "Moov Africa, Gabon Telecom, Moov Money, Ayem, FCFA, Libreville, mbolo, akiba."
    )
    timeout = float(_env("STT_TIMEOUT_SECONDS", "20") or "20")
    with httpx.Client(**httpx_client_kwargs(timeout=timeout)) as client:
        res = client.post(
            url,
            headers={"Authorization": f"Bearer {key}"},
            files={"file": (fname, audio_bytes, mime)},
            data={
                "model": model,
                "language": lang,
                "response_format": "json",
                "temperature": "0",
                "prompt": prompt,
            },
        )
        res.raise_for_status()
        text = (res.json().get("text") or "").strip()
    return text, engine


def elevenlabs_configured() -> bool:
    return bool(_env("ELEVENLABS_API_KEY") and _env("ELEVENLABS_VOICE_ID"))


def elevenlabs_voice_settings() -> dict:
    """Réglages voix UNIQUES (turn + live).

    Compromis assumé : une stabilité proche de 1 supprime la variation de
    timbre mais rend la diction plate et robotique. Le va-et-vient de voix
    venait en réalité du repli sur la voix Gemini, corrigé côté Live. On peut
    donc revenir dans la plage naturelle (stabilité ~0,5) et rendre un peu de
    style, ce qui donne du souffle et de l'intonation humaine.
    """

    def _f(name: str, default: str) -> float:
        try:
            return float(_env(name, default) or default)
        except ValueError:
            return float(default)

    return {
        "stability": _f("ELEVENLABS_STABILITY", "0.5"),
        "similarity_boost": _f("ELEVENLABS_SIMILARITY", "0.85"),
        "style": _f("ELEVENLABS_STYLE", "0.22"),
        "use_speaker_boost": True,
    }


def elevenlabs_model() -> str:
    """Modèle de synthèse (turn + live).

    « turbo_v2_5 » plutôt que « flash_v2_5 » : ~200 ms de latence en plus par
    phrase, mais une intonation nettement plus humaine. Le regroupement des
    phrases côté Live absorbe ce surcoût.
    """
    return (_env("ELEVENLABS_MODEL", "eleven_turbo_v2_5") or "eleven_turbo_v2_5").strip()


def _elevenlabs_seed() -> int | None:
    """Graine fixe par défaut : deux réponses identiques sonnent identiques."""
    raw = _env("ELEVENLABS_SEED", "20260805")
    if not raw:
        return None
    try:
        return int(raw)
    except ValueError:
        return None


def synthesize_elevenlabs(text: str, language: str = "fr") -> tuple[bytes, str, str]:
    """TTS voix clonée ElevenLabs. Retourne (mp3_bytes, mime, engine)."""
    key = _env("ELEVENLABS_API_KEY")
    voice_id = _env("ELEVENLABS_VOICE_ID")
    if not key or not voice_id:
        raise RuntimeError("ELEVENLABS_API_KEY/ELEVENLABS_VOICE_ID manquant pour le TTS")

    model = elevenlabs_model()
    lang = "en" if language == "en" else "fr"
    spoken = for_tts(text, lang)
    url = f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}"
    timeout = float(_env("STT_TIMEOUT_SECONDS", "20") or "20")
    body: dict = {
        "text": spoken,
        "model_id": model,
        "language_code": lang,
        "voice_settings": elevenlabs_voice_settings(),
    }
    seed = _elevenlabs_seed()
    if seed is not None:
        body["seed"] = seed

    last_exc: Exception | None = None
    for attempt in range(2):
        try:
            with httpx.Client(**httpx_client_kwargs(timeout=timeout)) as client:
                res = client.post(
                    url,
                    params={"output_format": "mp3_44100_128"},
                    headers={"xi-api-key": key, "Accept": "audio/mpeg"},
                    json=body,
                )
                res.raise_for_status()
                mp3 = res.content
            if not mp3:
                raise RuntimeError("ElevenLabs TTS: réponse audio vide")
            return mp3, "audio/mpeg", "elevenlabs_tts"
        except Exception as exc:  # noqa: BLE001
            last_exc = exc
            if attempt == 0:
                logger.warning("ElevenLabs TTS tentative 1 échouée, retry: %s", exc)
    raise RuntimeError(f"ElevenLabs TTS indisponible: {last_exc}")


def synthesize_speech(text: str, language: str = "fr") -> tuple[bytes, str, str]:
    """TTS natif Gemini (audio génératif). Retourne (wav_bytes, mime, engine)."""
    key = _env("GEMINI_API_KEY")
    if not key:
        raise RuntimeError("GEMINI_API_KEY manquant pour le TTS")

    model = _env("GEMINI_TTS_MODEL", "gemini-2.5-flash-preview-tts")
    # Voix femme : Aoede (FR / fang lu en FR) · Kore (EN, diction claire).
    voice = (
        _env("GEMINI_TTS_VOICE_EN", "Kore")
        if language == "en"
        else _env("GEMINI_TTS_VOICE_FR", "Aoede")
    )
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{model}:generateContent"
    )
    spoken = for_tts(text, language)
    prompt = (
        "Lis à voix haute en français, diction claire, ton professionnel et chaleureux. "
        "Respecte exactement les syllabes déjà orthographiées pour l’oral "
        "(A-yème, Mouve, étoile… dièse). Ne reformule pas.\n"
        f"{spoken}"
        if language != "en"
        else (
            "Read aloud in clear natural English, warm professional tone, steady pace. "
            "Respect the respellings already in the text (Eye-em, Move, star… hash). "
            "Do not rephrase.\n"
            f"{spoken}"
        )
    )
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {
                "voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}},
            },
        },
    }
    with httpx.Client(**httpx_client_kwargs(timeout=25.0)) as client:
        res = client.post(url, params={"key": key}, json=payload)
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

    rate = 24000
    if "rate=" in mime:
        try:
            rate = int(mime.split("rate=")[-1].split(";")[0])
        except ValueError:
            rate = 24000
    return _pcm_to_wav(raw, sample_rate=rate), "audio/wav", "gemini_native_tts"


def maybe_tts_b64(text: str, language: str, *, enabled: bool = True) -> dict:
    if not enabled or not text.strip():
        return {"audio_base64": "", "audio_mime": "", "tts_engine": "none"}

    if elevenlabs_configured():
        try:
            audio, mime, engine = synthesize_elevenlabs(text, language)
            return {
                "audio_base64": base64.b64encode(audio).decode("ascii"),
                "audio_mime": mime,
                "tts_engine": engine,
            }
        except Exception as exc:  # noqa: BLE001
            logger.warning("ElevenLabs TTS indisponible, repli Gemini: %s", exc)

    try:
        wav, mime, engine = synthesize_speech(text, language)
        return {
            "audio_base64": base64.b64encode(wav).decode("ascii"),
            "audio_mime": mime,
            "tts_engine": engine,
        }
    except Exception as exc:  # noqa: BLE001
        logger.warning("TTS indisponible: %s", exc)
        return {"audio_base64": "", "audio_mime": "", "tts_engine": "client_tts_fallback"}
