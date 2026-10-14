"""Voix : Live bidirectionnel, transcription, synthèse et tour complet."""

from __future__ import annotations

import asyncio
import functools
import os
import base64
import logging
import uuid

from fastapi.responses import JSONResponse
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, WebSocket
from pydantic import BaseModel

from app import audio_faq, text_faq
from app.language import VERNACULAR_LANGS, french_lexicon_ready, french_share, is_greeting_only
from app.language_rules import is_literal_french, native_phonetic_match, without_assistant_name
from app.assistant import compose_chat
from app.deps import guard_ai, require_actor, require_service, want_audio
from app.language import tts_language
from app.live_ws import live_voice_session
from app.logsafe import masked, safe
from app.security import Actor, max_audio_bytes
from app.voice import _guess_mime, maybe_tts_b64, synthesize_speech, transcribe_audio

logger = logging.getLogger(__name__)

router = APIRouter(tags=["voice"])

MAX_TTS_CHARS = 900


# Au-dessus de cette confiance, le choix direct de FAQ n'attend la transcription
# qu'un court instant (`AUDIO_FAQ_GRACE_SECONDS`, 5 s par défaut).
_FAST_ACCEPT_CONFIDENCE = 0.9


def _fast_accept_grace() -> float:
    try:
        return float(os.getenv("AUDIO_FAQ_GRACE_SECONDS") or "5")
    except ValueError:
        return 5.0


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
    # Correspondance phonétique qui ne tient pas au seul nom « Ayem » (FQ-033 est très courte).
    if native_phonetic_match(transcript) is not None:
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
    # Erreurs génériques pour le client ; le détail (fournisseur, quota) reste au journal.
    try:
        return await asyncio.to_thread(transcribe_audio, raw, filename, language)
    except ValueError as exc:
        logger.warning("Transcription refusée : %s", safe(exc))
        raise HTTPException(status_code=413, detail="Audio trop volumineux ou illisible.") from exc
    except Exception as exc:  # noqa: BLE001
        logger.warning("Transcription indisponible : %s", safe(exc))
        raise HTTPException(
            status_code=502, detail="La transcription est momentanément indisponible. Réessayez dans un instant."
        ) from exc


@router.websocket("/ws/live")
async def ws_live(websocket: WebSocket, language: str = "fr"):
    """Conversation audio bidirectionnelle (Gemini Live)."""
    await live_voice_session(websocket, language=language)



def _compose_with_role(*args, role: str, phone: str = "", **kwargs):
    """compose_chat avec le rôle et le numéro de l'acteur, lu au moment de l'appel."""
    return compose_chat(*args, role=role, phone=phone, **kwargs)


def _heard_french(heard: str | None) -> bool:
    """Ce que le modèle a entendu est du français littéral : la fiche fang qu'il propose est écartée.

    Seule `is_literal_french` tranche (source unique des règles de langue). Elle
    contient déjà les signaux sûrs de `_looks_vernacular` (corpus de démonstration,
    correspondance phonétique) ; les autres signaux de ce dernier comptaient le
    nom « Ayem », un nom de langue ou un toponyme à attaque bantu comme du fang, et
    laissaient passer FQ-008 sur « Ayem, combien coûte un retrait ? ».
    """
    return bool(heard and heard.strip()) and is_literal_french(heard)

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
async def tts(body: TtsIn, _auth=Depends(require_service)):
    """Synthèse d'un texte libre : réservée au service ou au super administrateur.

    Ouverte à un jeton d'acteur, elle ferait dire n'importe quoi à la voix
    d'Ayem ; les réponses de l'assistante portent déjà leur audio.
    """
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
        logger.warning("Synthèse indisponible : %s", safe(exc))
        raise HTTPException(
            status_code=502, detail="La synthèse vocale est momentanément indisponible."
        ) from exc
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
    balance: str | None = Form(None),
    auth: Actor = Depends(require_actor),
):
    """Tour vocal : Whisper → LangGraph (contrôle) → TTS Gemini."""
    # Contrat C2 : l'acteur vient du jeton s'il y en a un (userId du formulaire
    # ignoré), sinon de l'appel de service (CI check_voice_rules, userId retenu).
    actor = auth.for_claimed(userId)
    userId = actor.id
    # Le rôle ne change ni la langue ni la voix : il n'est transmis qu'à compose_chat,
    # après toutes les décisions de langue de ce tour. Lu à l'appel, compose_chat
    # reste remplaçable par les tests.
    compose = functools.partial(_compose_with_role, role=actor.role, phone=actor.phone)
    raw = await _read_audio(file)
    try:
        balance_value: float | None = float(balance) if balance not in (None, "") else None
    except ValueError:
        balance_value = None
    lang = _voice_lang(language)
    cid = conversationId or uuid.uuid4().hex
    native = False

    # Fang : le modèle audio choisit directement la FAQ (speech-to-speech), la réponse
    # validée est rejouée (texte natif + WAV cabine). Sans choix confiant : transcription.
    if lang == "fang" and audio_faq.enabled():
        try:
            choice = await asyncio.to_thread(
                audio_faq.choose_faq, raw, _guess_mime(file.filename or "audio.webm"), lang
            )
        except Exception as exc:  # noqa: BLE001
            choice = None
            logger.warning("Choix direct de FAQ indisponible, repli transcription: %s", safe(exc))
        if choice and choice.confident and _heard_french(choice.heard):
            # Règle voix : le modèle audio a entendu du français littéral (client qui
            # repasse au français après un tour fang) : AYEM répond, pas OBIANG.
            logger.info("Choix direct de FAQ écarté : français entendu (%s)", masked(choice.heard))
            choice = None
            lang = "fr"
        if choice and choice.confident:
            utterance = audio_faq.question_for(choice.faq_id, lang)
            result = await asyncio.to_thread(
                compose,
                utterance,
                conversation_id=cid,
                user_id=userId,
                language_hint="fang",
                include_audio=includeAudio, balance=balance_value,
            )
            payload = result.model_dump()
            payload["transcript"] = choice.heard or utterance
            payload["stt_engine"] = choice.engine
            payload["steps"] = [
                f"audio_faq:{choice.faq_id}({choice.confidence:.2f})",
                *(payload.get("steps") or []),
            ]
            return payload

    # Chemin automatique (client sans indice ou « fr »). Trois appels partent en
    # même temps : la transcription forcée en français, une transcription libre
    # amorcée fang (Whisper sans langue imposée), et le choix direct de FAQ par le
    # modèle audio. La décision vient ensuite, sans latence ajoutée pour un tour
    # français : un tour est natif si l'une des transcriptions ressemble à une
    # langue du Gabon, ou si aucune des deux ne contient de français du domaine.
    # Un tour français ne peut pas être détourné : ses deux transcriptions sont
    # du français reconnaissable.
    choice = None
    choice_task = None
    if lang == "fr" and audio_faq.enabled():
        choice_task = asyncio.create_task(
            asyncio.to_thread(audio_faq.choose_faq, raw, _guess_mime(file.filename or "audio.webm"), "fang")
        )
    stt_task = asyncio.create_task(_transcribe(raw, file.filename or "audio.webm", lang))
    free_task = asyncio.create_task(_transcribe(raw, file.filename or "audio.webm", "fang")) if lang == "fr" else None
    stt_error: Exception | None = None
    transcript, stt_engine, free_transcript = "", "", ""
    text_faq_note = ""

    async def _settle_stt() -> None:
        nonlocal transcript, stt_engine, stt_error, free_transcript
        try:
            transcript, stt_engine = await stt_task
        except Exception as exc:  # noqa: BLE001
            stt_error = exc
            logger.warning("Transcription indisponible: %s", safe(exc))
        if free_task is not None:
            try:
                free_transcript, _engine = await free_task
            except Exception as exc:  # noqa: BLE001
                logger.warning("Transcription libre indisponible: %s", safe(exc))

    if choice_task is not None:
        try:
            choice = await choice_task
        except Exception as exc:  # noqa: BLE001
            choice = None
            logger.warning("Choix direct de FAQ (auto) indisponible: %s", safe(exc))
        # Choix très sûr : on n'attend les transcriptions qu'un court instant.
        if choice and choice.confident and choice.confidence >= _FAST_ACCEPT_CONFIDENCE:
            pending = [t for t in (stt_task, free_task) if t is not None]
            try:
                await asyncio.wait_for(asyncio.shield(asyncio.gather(*pending, return_exceptions=True)), timeout=_fast_accept_grace())
            except (asyncio.TimeoutError, Exception):  # noqa: BLE001
                pass
            if all(t.done() for t in pending):
                await _settle_stt()
            else:
                for t in pending:
                    t.add_done_callback(lambda t: t.exception() if not t.cancelled() else None)
                stt_error = TimeoutError("transcription trop lente, choix direct de FAQ retenu")
        else:
            await _settle_stt()
    else:
        await _settle_stt()

    native = bool(
        (transcript and _looks_vernacular(transcript))
        or (free_transcript and _looks_vernacular(free_transcript))
        or (
            french_lexicon_ready()  # sans lexique du domaine, cette règle prendrait tout pour du fang
            and transcript and free_transcript
            and french_share(transcript) < 0.34 and french_share(free_transcript) < 0.34
        )
    )
    if native and transcript and _heard_french(transcript) and (not free_transcript or _heard_french(free_transcript)):
        # Règle voix 3 : les signaux larges ci-dessus prennent « Ayem tu es là ? »,
        # « Hayem » ou « Je parle fang, mais répondez en français » pour une langue
        # natale (nom, mots courts, nom de langue). Quand chaque transcription est du
        # français littéral, le tour reste à AYEM.
        native = False
    if lang == "fr" and native and free_transcript:
        transcript = free_transcript  # la transcription libre dit mieux le fang que celle forcée en français
    # Salutation native seule, nom de l'assistante compris (« Mbolo Ayem ») : la
    # présentation enregistrée du personnage (compose_chat), pas la fiche FAQ la plus
    # proche (FQ-034 en phonétique, sans fichier, serait synthétisée).
    native_greeting = bool(native and transcript and is_greeting_only(without_assistant_name(transcript)))

    if choice and choice.confident and (_heard_french(choice.heard) or native_greeting):
        choice = None
    if choice and choice.confident and (stt_error is not None or not transcript or native):
        utterance = audio_faq.question_for(choice.faq_id, "fang")
        result = await asyncio.to_thread(
            compose, utterance, conversation_id=cid, user_id=userId,
            language_hint="fang", include_audio=includeAudio, balance=balance_value,
        )
        payload = result.model_dump()
        payload["transcript"] = choice.heard or transcript or utterance
        payload["stt_engine"] = f"{stt_engine}+{choice.engine}" if stt_engine else choice.engine
        tag = "audio_faq_sans_stt" if stt_error is not None else "audio_faq_auto"
        payload["steps"] = ["stt" if stt_engine else "stt_failed", f"{tag}:{choice.faq_id}({choice.confidence:.2f})", *(payload.get("steps") or [])]
        return payload

    if native and transcript and not native_greeting:
        # Le modèle audio n'a pas tranché (quota, doute) : la correspondance
        # phonétique avec les questions enregistrées, sans service externe.
        pm = native_phonetic_match(free_transcript or transcript) or native_phonetic_match(transcript)
        if pm is not None:
            result = await asyncio.to_thread(
                compose, pm.text, conversation_id=cid, user_id=userId,
                language_hint=pm.language if pm.language in ("fang",) else "auto", include_audio=includeAudio, balance=balance_value,
            )
            payload = result.model_dump()
            payload["transcript"] = transcript
            payload["stt_engine"] = f"{stt_engine}+phonetic"
            payload["steps"] = ["stt", f"phonetic:{pm.faq_id}({pm.ratio:.2f})", *(payload.get("steps") or [])]
            return payload

    if native and transcript and not native_greeting and text_faq.enabled() and not (_heard_french(transcript) and _heard_french(free_transcript or transcript)):
        # Ni le modèle audio ni la phonétique : le LLM de rotation relie
        # les transcriptions déformées à une FAQ du lot 1.
        try:
            tchoice = await asyncio.to_thread(text_faq.choose_faq, [t for t in (free_transcript, transcript) if t], "fang")
        except Exception as exc:  # noqa: BLE001
            tchoice = None
            logger.warning("Choix de FAQ par le LLM indisponible: %s", safe(exc))
        if tchoice and tchoice.faq_id and tchoice.confidence >= text_faq.min_confidence():
            utterance = audio_faq.question_for(tchoice.faq_id, "fang")
            result = await asyncio.to_thread(
                compose, utterance, conversation_id=cid, user_id=userId,
                language_hint="fang", include_audio=includeAudio, balance=balance_value,
            )
            payload = result.model_dump()
            payload["transcript"] = transcript
            payload["stt_engine"] = f"{stt_engine}+{tchoice.engine}"
            payload["steps"] = ["stt", f"text_faq:{tchoice.faq_id}({tchoice.confidence:.2f})", *(payload.get("steps") or [])]
            return payload
        if tchoice is not None:
            text_faq_note = f"text_faq_rejete:{tchoice.faq_id or 'aucune'}({tchoice.confidence:.2f})"

    if stt_error is not None:
        unavailable = (
            "La prise vocale est indisponible pour le moment : la transcription n'a pas répondu. "
            "Écrivez votre question, ou réessayez dans un instant."
        )
        # Règle « jamais de réponse muette » : le client reçoit un message PARLÉ (voix
        # d'Ayem par la chaîne de synthèse), plus une erreur qu'il n'afficherait qu'en notice.
        audio = await asyncio.to_thread(lambda: maybe_tts_b64(unavailable, "fr", enabled=want_audio(includeAudio)))
        return {
            "conversationId": cid, "language": "fr", "detectedLanguage": "fr", "transcript": "",
            "message": unavailable, "spoken": unavailable, "engine": "stt_unavailable", "stt_engine": "",
            "sources": [], "approved": True, "steps": ["stt_failed"], "providers_used": [],
            "error": "stt_unavailable", **audio,
        }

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

    # FR : auto-détecte fang / yipunu dans le transcript. Fang forcé ou reconnu : NLU canned.
    # Le client mémorise la dernière langue reconnue et renvoie « fang » au tour
    # suivant : un client qui repasse au français ne doit pas être forcé en fang.
    if lang in VERNACULAR_LANGS and transcript and _heard_french(transcript):
        logger.info("Indice fang mais transcript français : retour au français")
        lang = "fr"
    if lang == "fang" and transcript and not native_greeting:
        pm = native_phonetic_match(transcript)
        if pm is not None:
            result = await asyncio.to_thread(
                compose, pm.text, conversation_id=cid, user_id=userId,
                language_hint="fang", include_audio=includeAudio, balance=balance_value,
            )
            payload = result.model_dump()
            payload["transcript"] = transcript
            payload["stt_engine"] = f"{stt_engine}+phonetic"
            payload["steps"] = ["stt", f"phonetic:{pm.faq_id}({pm.ratio:.2f})", *(payload.get("steps") or [])]
            return payload
    if lang == "en":
        hint = "en"
    elif lang == "fang" or native:
        hint = "fang"
    else:
        hint = "auto"
    result = await asyncio.to_thread(
        compose,
        transcript,
        conversation_id=cid,
        user_id=userId,
        language_hint=hint,
        include_audio=includeAudio, balance=balance_value,
    )
    payload = result.model_dump()
    payload["transcript"] = transcript
    payload["stt_engine"] = stt_engine
    payload["steps"] = ["stt", *([text_faq_note] if text_faq_note else []), *(payload.get("steps") or [])]
    return payload
