"""STT Whisper (Groq/OpenAI) + TTS Gemini — clés lues depuis le .env."""

from __future__ import annotations

import base64
import logging
import os
import json
import re
import time
import wave
from io import BytesIO
from pathlib import Path

import httpx

from app import usage
from app.deps import httpx_client_kwargs
from app.gemini_models import FALLBACK_TTS_MODELS, candidate_keys, candidate_models, gemini_configured, post_generate
from app.logsafe import safe
from app.fang_demo import trigger_terms
from app.fang_pronunciation import spoken_form, stt_prompt as _lexicon_stt_prompt
from app.language import fang_stt_configured

logger = logging.getLogger(__name__)

# Amorce Whisper : salutations + lemmes linguiste (sans valeur PIN).
_STT_PROMPT_FR = (
    "Moov Africa, Gabon Telecom, Moov Money, Ayem, forfait, Heures Liberté, FCFA, Libreville, "
    "mbolo, akiba, ma yem, nge, yipunu, ikota, myènè, mpongwè."
)
_STT_PROMPT_EN = (
    "Moov Africa, Gabon Telecom, Moov Money, Ayem, FCFA, Libreville, mbolo, akiba."
)
# Amorce fang construite depuis le lexique Moov Money (marques, USSD, formes
# validées puis draft) ; repli statique si les lexiques sont absents.
_STT_PROMPT_FANG_FALLBACK = (
    "Moov Money, Moov Africa, Ayem, *555#, 222, FCFA, Libreville, "
    "Mbolo, Akiba, Ma yem, Ma kobo foulassi, Ma kùmù, kumu, lôme mwaan, yaan, "
    "ùaie, Otahkeille, Otah me keu, code PIN, Calarte, O-oué, O-ne louai, "
    "allouaie, a-gnon mwann, zeuzeux, abbouigne."
)
_STT_PROMPT_FANG = _lexicon_stt_prompt() or _STT_PROMPT_FANG_FALLBACK

# Longueur retenue pour une amorce : au-delà, les moteurs tronquent eux-mêmes,
# et c'est la queue — la moins utile — qui tombe.
_PROMPT_MAX = 600


def _with_triggers(prompt: str) -> str:
    """Annonce les noms propres des déclencheurs, en tête d'amorce.

    Un moteur n'écrit un nom correctement que s'il l'a vu passer : sans
    « Obiang », Whisper transcrit « O bien » et le personnage ne répond jamais
    à la voix. En tête parce que l'amorce fang frôle déjà sa limite : ce qui
    déborde est coupé, et un nom de déclencheur pèse plus qu'un lemme de queue.
    """
    bas = prompt.lower()
    manquants = [t for t in trigger_terms() if t.lower() not in bas]
    if not manquants:
        return prompt
    return (", ".join(manquants) + ", " + prompt)[:_PROMPT_MAX]


_STT_PROMPT_FR = _with_triggers(_STT_PROMPT_FR)
_STT_PROMPT_EN = _with_triggers(_STT_PROMPT_EN)
# L'amorce fang reste INTACTE. Y ajouter les déclencheurs l'a fait dépasser son
# plafond, et la queue tronquée a suffi à faire boucler Whisper : la question du
# plafond de compte se transcrivait « Mbolo, Akiba, Mbolo, Akiba… » au lieu de
# « Nso lani yè konte yue ». Cette amorce est calibrée sur le lexique et ne
# supporte pas qu'on la bouscule.
#
# Ce n'est pas une perte : le premier tour vocal part en français, le front ne
# connaissant pas encore la langue, et c'est donc l'amorce FR qui porte le
# déclencheur « Mbolo Obiang ».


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
    En fang, les marques / USSD / chiffres restent en français (keep_fr) ;
    le reste du texte n’est pas traduit.
    """
    raw = (text or "").strip()
    if not raw:
        return raw
    lang = "en" if language == "en" else "fr"
    out = raw
    if language == "fang":
        # Forme parlée : respellisation des formes fang validées (le texte affiché
        # garde la graphie du linguiste) ; marques et codes restent en français.
        out = spoken_form(out)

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
            (r"moovmoney\.ga", "move money dot G A"),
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
            (r"moovmoney\.ga", "mouve money point G A"),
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


def stt_request_config(language: str) -> dict[str, str | None]:
    """Paramètres Whisper : ne jamais forcer `language=fr` sur un tour fang."""
    groq_model = _env("GROQ_STT_MODEL", "whisper-large-v3-turbo")
    if language == "en":
        return {
            "model": groq_model,
            "prompt": _STT_PROMPT_EN,
            "whisper_language": "en",
            "url": None,
        }
    if language == "fang":
        model = _env("FANG_STT_MODEL") or groq_model
        return {
            "model": model,
            "prompt": _STT_PROMPT_FANG,
            "whisper_language": None,
            "url": _env("FANG_STT_URL") or None,
        }
    return {
        "model": groq_model,
        "prompt": _STT_PROMPT_FR,
        "whisper_language": "fr",
        "url": None,
    }


def _expected_questions_block() -> str:
    """Questions fang attendues (lot 1 et corpus de démonstration) : amorce du STT de repli."""
    forms: list[str] = []
    here = Path(__file__).resolve()
    for base in (here.parents[2], here.parents[1]):  # racine du dépôt, puis copie api/data (image)
        try:
            data = json.loads((base / "data" / "cabine" / "lot1" / "fang" / "reponses.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        for item in data.get("items") or []:
            q = str(item.get("question_natif_ref") or "").strip()
            if q:
                forms.append(q)
        break
    try:
        from app import fang_demo

        forms.extend(e.question for e in fang_demo.entries() if e.language == "fang")
    except Exception:  # noqa: BLE001
        pass
    if not forms:
        return ""
    return "Questions fréquentes attendues (l'audio en est souvent une variante) :\n- " + "\n- ".join(forms[:60]) + "\n"


def _transcribe_gemini(audio_bytes: bytes, mime: str, language: str, lexicon: str) -> tuple[str, str]:
    """Transcription Gemini (generateContent, audio en ligne). Moteur « gemini_stt ».

    Repli quand aucune clé Whisper (Groq / OpenAI) n'est posée : la clé Gemini
    sert déjà au choix direct de FAQ et à la synthèse, elle suffit donc à un
    poste de démonstration. Jamais l'URL (elle porte la clé) dans une erreur.
    """
    if language == "fang":
        instruction = (
            "Transcris fidèlement cet audio, tel qu'il est prononcé, sans traduire ni commenter. "
            "Langue : fang du Gabon, avec des mots français (marques, codes USSD, montants). "
            "Écris les mots fang en orthographe pratique à la française. "
            f"Vocabulaire attendu : {lexicon}\n"
            f"{_expected_questions_block()}"
            "Renvoie uniquement la transcription, sans horodatage."
        )
    elif language == "en":
        instruction = "Transcribe this audio verbatim in English. Return only the transcription."
    else:
        instruction = (
            "Transcris fidèlement cet audio, sans commentaire ni horodatage. Il est en français, ou en fang du Gabon "
            "(écris alors les mots fang en orthographe pratique à la française, sans traduire). "
            f"Vocabulaire attendu : {lexicon}\n"
            "N'écris que ce qui est réellement dit : aucune phrase ajoutée, aucune salutation absente de l'audio. "
            "Renvoie uniquement la transcription."
        )
    payload = {
        "contents": [{"parts": [
            {"text": instruction},
            {"inline_data": {"mime_type": mime, "data": base64.b64encode(audio_bytes).decode("ascii")}},
        ]}],
        "generationConfig": {"temperature": 0},
    }
    timeout = float(_env("STT_TIMEOUT_SECONDS", "20") or "20")
    data, _model, _key = post_generate(
        candidate_models("GEMINI_STT_MODEL", "GEMINI_STT_MODELS", "gemini-2.5-flash"),
        payload, timeout=max(timeout, 45.0), label="Gemini STT",
    )
    parts = (((data.get("candidates") or [{}])[0].get("content") or {}).get("parts") or [])
    text = " ".join(str(p.get("text") or "") for p in parts).strip()
    text = re.sub(r"\b\d{1,2}:\d{2}(?::\d{2})?\b", " ", text)  # horodatages que certains modèles ajoutent
    return re.sub(r"\s+", " ", text).strip().strip('"'), "gemini_stt"


def stt_engine_available() -> str:
    """Moteur de transcription que la configuration permet, ou « » si aucun."""
    if _env("FANG_STT_URL"):
        return "fang_stt"
    if _env("GROQ_API_KEY"):
        return "groq_whisper"
    if _env("OPENAI_API_KEY"):
        return "openai_whisper"
    if gemini_configured():
        return "gemini_stt"
    return ""


def transcribe_audio(
    audio_bytes: bytes,
    filename: str = "audio.webm",
    language: str = "fr",
) -> tuple[str, str]:
    """Transcription ; le trafic de test est servi depuis son cache de 24 h (`app.usage`)."""
    key = usage.cache_key("stt", audio_bytes, language)
    return usage.cached("stt", key, lambda: _transcribe_audio_uncached(audio_bytes, filename, language))


def _transcribe_audio_uncached(
    audio_bytes: bytes,
    filename: str = "audio.webm",
    language: str = "fr",
) -> tuple[str, str]:
    """Transcription en chaîne : checkpoint fang, Groq Whisper, OpenAI, puis Gemini.

    Chaque moteur en échec (quota par minute de Groq, crédit OpenAI épuisé, panne)
    passe la main au suivant : un seul fournisseur saturé ne rend plus Ayem muette.
    """
    assert_audio_size(audio_bytes)
    cfg = stt_request_config(language)
    groq_key = _env("GROQ_API_KEY")
    openai_key = _env("OPENAI_API_KEY")
    fang_key = _env("FANG_STT_API_KEY")
    fname = filename or "audio.webm"
    mime = _guess_mime(fname)
    model = cfg["model"] or "whisper-large-v3-turbo"

    candidates: list[tuple[str, str, str, str]] = []  # (url, clé, modèle, moteur)
    if cfg["url"]:
        key = fang_key or groq_key or openai_key
        if not key:
            raise RuntimeError("FANG_STT_URL exige FANG_STT_API_KEY, GROQ_API_KEY ou OPENAI_API_KEY")
        candidates.append((cfg["url"], key, model, "fang_stt"))
    if groq_key:
        candidates.append((
            "https://api.groq.com/openai/v1/audio/transcriptions", groq_key, model,
            "fang_whisper" if language == "fang" and fang_stt_configured() else "groq_whisper",
        ))
    if openai_key and not _voice_cooling("openai_stt"):
        openai_model = (
            _env("FANG_STT_MODEL") if language == "fang" and _env("FANG_STT_MODEL") else _env("OPENAI_STT_MODEL", "whisper-1")
        )
        candidates.append(("https://api.openai.com/v1/audio/transcriptions", openai_key, openai_model, "openai_whisper"))
    if not candidates and not gemini_configured():
        raise RuntimeError("GROQ_API_KEY, OPENAI_API_KEY ou GEMINI_API_KEY requis pour le STT")

    # Ordre réglable (`STT_PROVIDERS`, espace super administrateur) ; le modèle fang dédié reste en tête.
    order = stt_order()
    rank = {"fang_stt": -1, "groq_whisper": order.index("groq") if "groq" in order else None}
    rank["fang_whisper"] = rank["groq_whisper"]
    rank["openai_whisper"] = order.index("openai") if "openai" in order else None
    steps: list[tuple[int, tuple[str, str, str, str] | None]] = [
        (rank[c[3]], c) for c in candidates if rank.get(c[3]) is not None
    ]
    if gemini_configured() and "gemini" in order:
        steps.append((order.index("gemini"), None))
    steps.sort(key=lambda step: step[0])

    errors: list[str] = []
    for _rank, candidate in steps:
        if candidate is None:
            # Transcription par Gemini (audio en entrée), sans Whisper.
            started = time.monotonic()
            try:
                result = _transcribe_gemini(audio_bytes, mime, language, cfg["prompt"] or _STT_PROMPT_FR)
                usage.record("stt", "gemini_stt", seconds=time.monotonic() - started)
                return result
            except Exception as exc:  # noqa: BLE001
                usage.record("stt", "gemini_stt", ok=False, seconds=time.monotonic() - started)
                errors.append(f"gemini_stt: {safe(exc)[:120]}")
            continue
        url, key, used_model, engine = candidate
        started = time.monotonic()
        try:
            text = _whisper_request(url, key, used_model, audio_bytes, fname, mime, cfg)
            usage.record("stt", engine, seconds=time.monotonic() - started)
            return text, engine
        except (httpx.HTTPError, ValueError) as exc:
            usage.record("stt", engine, ok=False, seconds=time.monotonic() - started)
            errors.append(f"{engine}: {safe(exc)[:120]}")
            logger.warning("STT %s indisponible (%s), moteur suivant", engine, safe(exc)[:160])
            status = getattr(getattr(exc, "response", None), "status_code", 0)
            if engine == "openai_whisper" and status in (401, 402, 403, 429):
                _cool_voice("openai_stt", 600.0)  # crédit épuisé : inutile d'insister
    raise RuntimeError("STT indisponible : " + (" ; ".join(errors) or "aucun moteur retenu par STT_PROVIDERS"))


def stt_order() -> list[str]:
    """Moteurs de transcription dans l'ordre (`STT_PROVIDERS`, défaut groq,openai,gemini)."""
    raw = _env("STT_PROVIDERS", "groq,openai,gemini")
    order = [p.strip().lower() for p in raw.split(",") if p.strip() in {"groq", "openai", "gemini"}]
    return order or ["groq", "openai", "gemini"]


def _whisper_request(url: str, key: str, model: str, audio_bytes: bytes, fname: str, mime: str, cfg: dict) -> str:
    data: dict[str, str] = {
        "model": model or "whisper-large-v3-turbo",
        "response_format": "json",
        "temperature": "0",
        "prompt": cfg["prompt"] or _STT_PROMPT_FR,
    }
    if cfg["whisper_language"]:
        data["language"] = cfg["whisper_language"]
    timeout = float(_env("STT_TIMEOUT_SECONDS", "20") or "20")
    with httpx.Client(**httpx_client_kwargs(timeout=timeout)) as client:
        res = client.post(
            url,
            headers={"Authorization": f"Bearer {key}"},
            files={"file": (fname, audio_bytes, mime)},
            data=data,
        )
        res.raise_for_status()
        return (res.json().get("text") or "").strip()


# Voix française d'Ayem : une femme d'Afrique centrale, quel que soit le moteur
# (voix conçue Gemini « Ayem Gabon », clone ElevenLabs, voix préconstruite guidée).
AYEM_VOICE_FR_DEFAULT = (
    "voix de jeune femme gabonaise de Libreville, accent naturel du français "
    "d'Afrique centrale, intonation mélodique et chaleureuse, sans caricature"
)


# Voix préconstruites Gemini féminines (documentation Google, voix « prebuilt »).
# Règle voix : AYEM est toujours une voix de femme ; une variable qui désigne une
# voix masculine est ignorée.
FEMALE_PREBUILT_VOICES = frozenset({
    "Zephyr", "Kore", "Leda", "Aoede", "Callirrhoe", "Autonoe", "Despina", "Erinome",
    "Laomedeia", "Achernar", "Gacrux", "Pulcherrima", "Vindemiatrix", "Sulafat",
})


def female_voice(configured: str, default: str) -> str:
    """Voix préconstruite retenue : la voix configurée si elle est féminine, sinon `default`."""
    name = (configured or "").strip()
    if not name:
        return default
    if name in FEMALE_PREBUILT_VOICES:
        return name
    logger.warning("Voix « %s » refusée : Ayem a une voix féminine, « %s » à la place", name, default)
    return default


def ayem_prebuilt_voice(language: str) -> str:
    """Voix préconstruite d'Ayem pour la synthèse (mode tour)."""
    if language == "en":
        return female_voice(_env("GEMINI_TTS_VOICE_EN"), "Kore")
    return female_voice(_env("GEMINI_TTS_VOICE_FR"), "Aoede")


# Voix préconstruites Gemini masculines (documentation Google). Elles ne servent
# qu'aux valeurs recollées dans un enregistrement d'OBIANG, de MOUSSAVOU ou d'IGONDJO : un
# montant prononcé par une voix de femme au milieu de la prise d'un homme rompt
# le personnage. Jamais pour AYEM (règle voix 4).
MALE_PREBUILT_VOICES = frozenset({
    "Puck", "Charon", "Fenrir", "Orus", "Enceladus", "Iapetus", "Umbriel", "Algieba",
    "Algenib", "Rasalgethi", "Alnilam", "Schedar", "Achird", "Zubenelgenubi",
    "Sadachbia", "Sadaltager",
})
MALE_XAI_VOICES = frozenset({"Leo", "Rex"})

# Personnage → (variable de réglage, voix Gemini par défaut, variable xAI, profil lu
# par le modèle dans les notes de direction, jamais prononcé).
_PERSONA_VALUE_VOICES: dict[str, tuple[str, str, str, str]] = {
    "obiang": (
        "OBIANG_VALUE_VOICE", "Charon", "OBIANG_VALUE_XAI_VOICE",
        "OBIANG, Moov Money advisor, Gabonese man in his forties, warm low voice, "
        "calm and assured, natural Central African French accent",
    ),
    "moussavou": (
        "MOUSSAVOU_VALUE_VOICE", "Iapetus", "MOUSSAVOU_VALUE_XAI_VOICE",
        "MOUSSAVOU, Moov Money advisor, young Gabonese man, clear friendly voice, "
        "natural Central African French accent",
    ),
    "igondjo": (
        "IGONDJO_VALUE_VOICE", "Puck", "IGONDJO_VALUE_XAI_VOICE",
        "IGONDJO, Moov Money advisor, young Gabonese man, clear smiling voice, "
        "natural Central African French accent",
    ),
}


def persona_value_voice(persona_id: str) -> str:
    """Voix Gemini masculine du personnage ; une voix configurée non masculine est refusée."""
    env_name, default, _xai, _profile = _PERSONA_VALUE_VOICES[persona_id]
    name = _env(env_name).strip()
    if name and name not in MALE_PREBUILT_VOICES:
        logger.warning("Voix « %s » refusée pour %s : voix masculine attendue", name, persona_id)
        name = ""
    return name or default


def synthesize_persona_value(text: str, persona_id: str) -> tuple[bytes, str, str]:
    """Valeur prononcée par la voix d'un personnage, comptée ; trafic de test mis en cache 24 h."""
    def compute() -> tuple[bytes, str, str]:
        started = time.monotonic()
        try:
            wav, mime, engine = _synthesize_persona_value_uncached(text, persona_id)
        except Exception:
            usage.record("tts", f"valeur_{persona_id}", ok=False, seconds=time.monotonic() - started)
            raise
        usage.record("tts", engine, seconds=time.monotonic() - started)
        return wav, mime, engine

    return usage.cached("tts", usage.cache_key("tts-valeur", text, persona_id), compute)


def _synthesize_persona_value_uncached(text: str, persona_id: str) -> tuple[bytes, str, str]:
    """Prononce une valeur (montant en toutes lettres, en français) avec une voix
    d'homme proche du personnage qui porte l'enregistrement.

    Aucune bascule vers une voix féminine : si aucune voix masculine n'est
    disponible, l'appelant laisse un court silence et la valeur reste écrite.
    """
    if persona_id not in _PERSONA_VALUE_VOICES:
        raise ValueError(f"personnage sans voix de valeur : {persona_id}")
    _env_name, _default, xai_env, profile = _PERSONA_VALUE_VOICES[persona_id]
    spoken = for_tts(text, "fr")
    errors: list[str] = []
    if gemini_configured() and not _voice_cooling(f"value_{persona_id}"):
        prompt = (
            f"# AUDIO PROFILE: {profile}.\n"
            "## STYLE: French figures said in the middle of an ongoing sentence: same steady pace, "
            "no pause before or after, no final falling intonation. Do not add or rephrase anything.\n"
            "#### TRANSCRIPT\n"
            f"{spoken}"
        )
        model = _env("GEMINI_TTS_MODEL", "gemini-2.5-flash-preview-tts")
        models = candidate_models("GEMINI_TTS_MODEL", "GEMINI_TTS_MODELS", model, fallbacks=FALLBACK_TTS_MODELS)
        try:
            wav = _prebuilt_wav(prompt, persona_value_voice(persona_id), models)
            if _wav_seconds(wav) > _max_spoken_seconds(spoken):
                wav = _prebuilt_wav(spoken, persona_value_voice(persona_id), models)
            return wav, "audio/wav", "gemini_male_value"
        except Exception as exc:  # noqa: BLE001
            _cool_voice(f"value_{persona_id}", float(_env("TTS_VOICE_COOLDOWN_SECONDS", "300")))
            errors.append(f"Gemini : {safe(exc)[:100]}")
    from app.live_realtime import _xai_key

    key = _xai_key()
    if key and not _voice_cooling("xai_male"):
        voice = _env(xai_env, "Leo").strip()
        if voice not in MALE_XAI_VOICES:
            voice = "Leo"
        try:
            with httpx.Client(**httpx_client_kwargs(timeout=25.0)) as client:
                res = client.post(
                    "https://api.x.ai/v1/tts",
                    headers={"Authorization": f"Bearer {key}"},
                    json={
                        "text": spoken,
                        "voice_id": voice,
                        "language": "fr",
                        "output_format": {"codec": "wav", "sample_rate": 24000},
                    },
                )
            if res.status_code >= 400:
                raise RuntimeError(f"xAI TTS HTTP {res.status_code}")
            return _wav_from_stream(res.content), "audio/wav", "xai_male_value"
        except Exception as exc:  # noqa: BLE001
            _cool_voice("xai_male", float(_env("TTS_VOICE_COOLDOWN_SECONDS", "300")))
            errors.append(f"xAI : {safe(exc)[:100]}")
    raise RuntimeError("aucune voix masculine disponible" + (f" ({' ; '.join(errors)})" if errors else ""))


def ayem_voice_fr() -> str:
    """Description de la voix française d'Ayem (surchargée par `AYEM_VOICE_FR`)."""
    return _env("AYEM_VOICE_FR", AYEM_VOICE_FR_DEFAULT)


# Une voix en échec (quota du jour, facture impayée) est sautée un moment
# plutôt que de coûter une requête et une seconde à chaque tour.
_VOICE_COOLDOWN: dict[str, float] = {}


def _voice_cooling(name: str) -> bool:
    return _VOICE_COOLDOWN.get(name, 0.0) > time.monotonic()


def _cool_voice(name: str, seconds: float) -> None:
    _VOICE_COOLDOWN[name] = time.monotonic() + seconds


def gemini_speak_prompt(spoken: str, language: str) -> str:
    """Consigne Gemini TTS au format « notes de direction » : seul le bloc TRANSCRIPT est lu.

    Une consigne en prose placée devant le texte est prononcée à voix haute par la
    voix préconstruite (constaté le 8 octobre 2026, retranscription à l'appui).
    Jamais « lis en français » quand language=fang.
    """
    if language == "en":
        profile = "Ayem, Moov Money customer advisor, young woman."
        style = (
            "clear natural English, warm professional tone, steady pace. "
            "Respect the respellings already in the transcript (Eye-em, Move, star… hash). Do not rephrase."
        )
    elif language == "fang":
        profile = "Ayem, Moov Money customer advisor, speaking Fang (Gabon)."
        style = (
            "pronounce the transcript exactly as written, in Fang: do not translate it into French "
            "and do not rephrase it. Brands, USSD codes and figures stay in French. "
            "Respect the syllables already respelled (A-yème, Mouve, étoile… dièse)."
        )
    else:
        profile = f"Ayem, Moov Money customer advisor: {ayem_voice_fr()}."
        style = (
            "French, clear diction, warm and professional tone, steady pace. "
            "Respect exactly the syllables already respelled for speech (A-yème, Mouve, étoile… dièse). "
            "Do not rephrase."
        )
    return (
        f"# AUDIO PROFILE: {profile}\n"
        f"## STYLE: {style}\n"
        "#### TRANSCRIPT\n"
        f"{spoken}"
    )


def _custom_voice_style(language: str) -> str:
    if language == "en":
        return "warm professional customer-service tone, steady pace, clear diction"
    style = "ton professionnel et chaleureux de conseillère client, débit posé, diction claire"
    return f"{ayem_voice_fr()} ; {style}" if language == "fr" else style


def _synthesize_elevenlabs(spoken: str, voice_id: str) -> tuple[bytes, str, str]:
    """Clone ElevenLabs de la voix d'Ayem (jeune femme gabonaise), en PCM 24 kHz."""
    key = _env("ELEVENLABS_API_KEY")
    if not key:
        raise RuntimeError("ELEVENLABS_API_KEY manquant")
    with httpx.Client(**httpx_client_kwargs(timeout=20.0)) as client:
        res = client.post(
            f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}",
            params={"output_format": "pcm_24000"},
            headers={"xi-api-key": key},
            json={
                "text": spoken,
                "model_id": _env("ELEVENLABS_MODEL", "eleven_turbo_v2_5"),
                "language_code": "fr",
            },
        )
    if res.status_code >= 400:
        raise RuntimeError(f"ElevenLabs HTTP {res.status_code}")
    if not res.content:
        raise RuntimeError("ElevenLabs : pas d'audio dans la réponse")
    return _pcm_to_wav(res.content, sample_rate=24000), "audio/wav", "elevenlabs_voice"


def _wav_from_stream(raw: bytes) -> bytes:
    """WAV rendu en flux (taille de données inconnue dans l'en-tête) → WAV exact."""
    if raw[:4] != b"RIFF":
        raise ValueError("pas un WAV")
    rate = int.from_bytes(raw[24:28], "little") or 24000
    idx = raw.find(b"data", 12)
    if idx < 0:
        raise ValueError("WAV sans données")
    pcm = raw[idx + 8:]
    return _pcm_to_wav(pcm[: len(pcm) - (len(pcm) % 2)], sample_rate=rate)


def _synthesize_xai(spoken: str, language: str) -> tuple[bytes, str, str]:
    """Synthèse xAI (voix féminine Ara / Eve) : dernier maillon, indépendant des quotas
    Gemini, de la facture ElevenLabs et du crédit OpenAI."""
    from app.live_realtime import FEMALE_VOICES, _xai_key

    key = _xai_key()
    if not key:
        raise RuntimeError("clé xAI absente")
    voice = _env("XAI_TTS_VOICE", "Ara")
    if voice not in FEMALE_VOICES["xai"]:
        voice = "Ara"
    with httpx.Client(**httpx_client_kwargs(timeout=25.0)) as client:
        res = client.post(
            "https://api.x.ai/v1/tts",
            headers={"Authorization": f"Bearer {key}"},
            json={
                "text": spoken,
                "voice_id": voice,
                "language": "en" if language == "en" else "fr",
                "output_format": {"codec": "wav", "sample_rate": 24000},
            },
        )
    if res.status_code >= 400:
        raise RuntimeError(f"xAI TTS HTTP {res.status_code}")
    return _wav_from_stream(res.content), "audio/wav", "xai_voice"


def _synthesize_custom_voice(
    spoken: str, language: str, voice_id: str, key: str
) -> tuple[bytes, str, str]:
    """TTS Gemini via l'API Interactions avec une voix conçue ou répliquée.

    Le texte envoyé est lu tel quel : toute consigne passe par l'annotation
    `speech_metadata`, sinon elle est prononcée à voix haute.
    """
    model = _env("GEMINI_TTS_CUSTOM_MODEL", "gemini-3.8-flash-tts")
    payload = {
        "model": model,
        "input": [
            {
                "type": "user_input",
                "content": [
                    {
                        "type": "text",
                        "text": spoken,
                        "annotations": [
                            {"type": "speech_metadata", "style": _custom_voice_style(language)}
                        ],
                    }
                ],
            }
        ],
        "response_format": {"type": "audio"},
        "generation_config": {"speech_config": [{"voice": voice_id}]},
    }
    with httpx.Client(**httpx_client_kwargs(timeout=40.0)) as client:
        res = client.post(
            "https://generativelanguage.googleapis.com/v1beta/interactions",
            params={"key": key},
            json=payload,
        )
        if res.status_code >= 400:
            raise RuntimeError(f"Gemini TTS voix conçue HTTP {res.status_code}")
        data = res.json()
    blocks: list[dict] = []
    for step in data.get("steps") or []:
        blocks.extend(step.get("content") or [])
    blocks.extend(data.get("outputs") or [])
    for block in blocks:
        if block.get("type") == "audio" and block.get("data"):
            raw = base64.b64decode(block["data"])
            mime = block.get("mime_type") or block.get("mimeType") or "audio/wav"
            if "wav" in mime or raw[:4] == b"RIFF":
                return raw, "audio/wav", "gemini_custom_voice"
            return _pcm_to_wav(raw), "audio/wav", "gemini_custom_voice"
    raise RuntimeError("Gemini Interactions TTS: pas d'audio dans la réponse")


def synthesize_speech(text: str, language: str = "fr", *, prefer_prebuilt: bool = False) -> tuple[bytes, str, str]:
    """Synthèse de la voix d'Ayem, comptée ; trafic de test servi depuis son cache de 24 h."""
    def compute() -> tuple[bytes, str, str]:
        started = time.monotonic()
        try:
            wav, mime, engine = _synthesize_speech_uncached(text, language, prefer_prebuilt=prefer_prebuilt)
        except Exception:
            usage.record("tts", "échec", ok=False, seconds=time.monotonic() - started)
            raise
        usage.record("tts", engine, seconds=time.monotonic() - started)
        return wav, mime, engine

    return usage.cached("tts", usage.cache_key("tts", text, language, prefer_prebuilt), compute)


def _synthesize_speech_uncached(text: str, language: str = "fr", *, prefer_prebuilt: bool = False) -> tuple[bytes, str, str]:
    """TTS natif Gemini (audio génératif). Retourne (wav_bytes, mime, engine).

    `prefer_prebuilt` : voix préconstruite directement, sans tenter la voix conçue
    (un montant recollé dans un enregistrement n'a pas besoin de la voix d'Ayem,
    et la voix conçue répond 404 ou 429 avec la clé de bascule, à 10 s près).
    """
    spoken = for_tts(text, language)
    if not gemini_configured():
        return _synthesize_xai(spoken, language)
    prompt = gemini_speak_prompt(spoken, language)

    # Voix conçue (Voice Design) ou répliquée : identifiant `voice_…` servi par
    # l'API Interactions (gemini-3.8-flash-tts). Sans identifiant : voix préconstruite.
    custom_voice = "" if prefer_prebuilt else _env("GEMINI_TTS_VOICE_ID_EN" if language == "en" else "GEMINI_TTS_VOICE_ID")
    if custom_voice.startswith("voice") and not _voice_cooling("gemini_custom"):
        # Une voix conçue appartient au projet Google de la clé principale : avec une
        # autre clé elle répond 404. On essaie chaque clé, puis on passe au maillon
        # suivant plutôt que de laisser le navigateur lire le texte.
        for key in candidate_keys():
            try:
                return _synthesize_custom_voice(spoken, language, custom_voice, key)
            except (httpx.HTTPError, RuntimeError) as exc:
                logger.info("TTS voix conçue indisponible avec cette clé (%s), suivante", safe(exc))
        _cool_voice("gemini_custom", float(_env("TTS_VOICE_COOLDOWN_SECONDS", "300")))
        logger.warning("TTS voix conçue indisponible sur toutes les clés : maillon suivant")

    # Français : clone ElevenLabs de la même voix gabonaise, quota indépendant de Google.
    eleven_voice = "" if prefer_prebuilt or language != "fr" else _env("ELEVENLABS_VOICE_ID")
    if eleven_voice and _env("ELEVENLABS_API_KEY") and not _voice_cooling("elevenlabs"):
        try:
            return _synthesize_elevenlabs(spoken, eleven_voice)
        except (httpx.HTTPError, RuntimeError) as exc:
            # 401 / 402 : abonnement ou facture ; inutile de réessayer avant longtemps.
            blocked = any(code in str(exc) for code in ("HTTP 401", "HTTP 402", "HTTP 403"))
            _cool_voice("elevenlabs", 1800.0 if blocked else float(_env("TTS_VOICE_COOLDOWN_SECONDS", "300")))
            logger.warning("TTS ElevenLabs indisponible (%s) : voix préconstruite guidée", safe(exc))

    model = _env("GEMINI_TTS_MODEL", "gemini-2.5-flash-preview-tts")
    # Voix femme : Aoede (FR / repli fang) · Kore (EN, diction claire). En français,
    # la consigne de lecture lui donne l'accent d'Afrique centrale d'Ayem.
    voice = ayem_prebuilt_voice(language)
    models = candidate_models("GEMINI_TTS_MODEL", "GEMINI_TTS_MODELS", model, fallbacks=FALLBACK_TTS_MODELS)
    try:
        wav = _prebuilt_wav(prompt, voice, models)
    except Exception as exc:  # noqa: BLE001
        # Dernier maillon : jamais de réponse muette quand Gemini est à court de quota.
        if _voice_cooling("xai_tts"):
            raise
        logger.warning("TTS Gemini indisponible (%s) : voix xAI", safe(exc)[:160])
        try:
            return _synthesize_xai(spoken, language)
        except Exception as xai_exc:  # noqa: BLE001
            _cool_voice("xai_tts", float(_env("TTS_VOICE_COOLDOWN_SECONDS", "300")))
            raise RuntimeError(f"TTS indisponible : {safe(exc)[:120]} ; xAI : {safe(xai_exc)[:120]}") from xai_exc
    # Garde-fou : la voix préconstruite lit parfois tout ou partie de la consigne.
    # Un audio bien trop long, ou une retranscription qui en contient un fragment,
    # fait refaire la synthèse sur le texte seul, sans aucune consigne.
    if _wav_seconds(wav) > _max_spoken_seconds(spoken) or _instructions_heard(wav, language):
        logger.warning("Gemini TTS : consigne prononcée, nouvelle synthèse sur le texte seul")
        wav = _prebuilt_wav(spoken, voice, models)
    return wav, "audio/wav", "gemini_native_tts"


# Fragments de la consigne qui ne figurent jamais dans une réponse d'Ayem.
_INSTRUCTION_MARKERS = (
    "audio profile", "transcript", "read aloud", "these notes", "customer advisor",
    "respelled", "do not rephrase", "do not translate", "afrique centrale",
    "jeune femme gabonaise", "sans caricature", "lis à voix haute",
)


def _instructions_heard(wav: bytes, language: str) -> bool:
    """Retranscrit l'audio (Whisper, une demi-seconde) et y cherche la consigne."""
    if not _env("GROQ_API_KEY") and not _env("OPENAI_API_KEY"):
        return False  # pas de transcription bon marché : la durée seule fait foi
    try:
        heard, _engine = transcribe_audio(wav, "tts_check.wav", language)
    except Exception as exc:  # noqa: BLE001
        logger.info("Contrôle de la synthèse impossible (%s)", safe(exc))
        return False
    heard = (heard or "").lower()
    return any(marker in heard for marker in _INSTRUCTION_MARKERS)


def _max_spoken_seconds(spoken: str) -> float:
    """Durée au-delà de laquelle l'audio contient plus que le texte (débit lent compris)."""
    return 2.0 * len(spoken) / 14.0 + 3.0


def _wav_seconds(wav: bytes) -> float:
    try:
        with wave.open(BytesIO(wav)) as w:
            return w.getnframes() / float(w.getframerate() or 1)
    except (wave.Error, EOFError):
        return 0.0


def _prebuilt_wav(prompt: str, voice: str, models: list[str]) -> bytes:
    """Une synthèse par voix préconstruite Gemini, en WAV."""
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {
                "voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}},
            },
        },
    }
    inline = None
    # Le modèle TTS en préversion renvoie parfois une réponse sans audio : une
    # seconde tentative suffit le plus souvent, avant de laisser lire le navigateur.
    for _attempt in range(2):
        data, _model, _key = post_generate(models, payload, timeout=25.0, label="Gemini TTS")
        parts = (
            ((data.get("candidates") or [{}])[0].get("content") or {}).get("parts") or []
        )
        for part in parts:
            if "inlineData" in part:
                inline = part["inlineData"]
                break
            if "inline_data" in part:
                inline = part["inline_data"]
                break
        if inline:
            break
        logger.info("Gemini TTS : réponse sans audio, nouvelle tentative")
    if not inline:
        raise RuntimeError("Gemini TTS: pas d'audio dans la réponse")

    raw = base64.b64decode(inline.get("data") or "")
    mime = inline.get("mimeType") or inline.get("mime_type") or "audio/L16;rate=24000"
    if "wav" in mime or raw[:4] == b"RIFF":
        return raw
    rate = 24000
    if "rate=" in mime:
        try:
            rate = int(mime.split("rate=")[-1].split(";")[0])
        except ValueError:
            rate = 24000
    return _pcm_to_wav(raw, sample_rate=rate)


def wav_file_b64(path: Path) -> dict:
    """Prise de cabine servie telle quelle, sans repasser par un TTS.

    Aucun moteur de synthèse ne prononce correctement le fang : quand
    l'énoncé a été enregistré en cabine, c'est cet audio-là qu'Ayem joue.
    """
    return {
        "audio_base64": base64.b64encode(path.read_bytes()).decode("ascii"),
        "audio_mime": "audio/wav",
        "tts_engine": "cabine-wav",
    }


def maybe_tts_b64(text: str, language: str, *, enabled: bool = True) -> dict:
    if not enabled or not text.strip():
        return {"audio_base64": "", "audio_mime": "", "tts_engine": "none"}

    try:
        wav, mime, engine = synthesize_speech(text, language)
        return {
            "audio_base64": base64.b64encode(wav).decode("ascii"),
            "audio_mime": mime,
            "tts_engine": engine,
        }
    except Exception as exc:  # noqa: BLE001
        logger.warning("TTS indisponible: %s", safe(exc))
        return {"audio_base64": "", "audio_mime": "", "tts_engine": "client_tts_fallback"}
