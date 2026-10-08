"""Composition d'un tour de conversation : intentions compte, RAG, escalade.

Isolé des routers pour être appelable aussi bien depuis `/api/chat` que depuis
le tour vocal, sans dupliquer la logique de langue et d'audio.
"""

from __future__ import annotations

import logging
import re

from pydantic import BaseModel, Field

from app import conversations as conv_store
from app import intents as account_intents
from app import mock_accounts
from app import ticket_tools
from app.agent_graph import run_agent
from app.nlu import classify_request
from app.deps import want_audio
from app import fang_demo
from app.language import (
    FANG_QUICK_REPLIES,
    FANG_THANKS,
    INTRO_FANG,
    SUPPORTED_LANGS,
    VERNACULAR_LANGS,
    coerce_llm_language,
    detect_language,
    frame_reply,
    is_greeting_only,
    is_thanks_only,
    tts_language,
    vernacular_stub,
)
from app.stt_repair import repair_spoken_text
from app.voice import maybe_tts_b64, wav_file_b64
from app import poc_metrics

logger = logging.getLogger(__name__)

INTRO_FR = (
    "Bonjour. Je suis Ayem, l’assistante Moov Money. "
    "Identité et Moov Money : solde, envois, retraits (démo *555#). "
    "Comment puis-je vous aider ?"
)
INTRO_EN = (
    "Hi. I'm Ayem, the Moov Money assistant. "
    "I help with your identity and Moov Money: balance, transfers, cash-out (demo *555#). "
    "How can I help?"
)

DEFAULT_QUICK_FR = [
    "Mon solde",
    "Envoyer de l’argent",
    "Retrait Moov Money",
    "Parler à un agent",
]
DEFAULT_QUICK_EN = [
    "My balance",
    "Send money",
    "Cash-out",
    "Talk to an agent",
]
DEFAULT_QUICK_FANG = list(FANG_QUICK_REPLIES)


def _quick_replies(lang: str) -> list[str]:
    if lang == "en":
        return list(DEFAULT_QUICK_EN)
    if lang == "fang":
        return list(DEFAULT_QUICK_FANG)
    return list(DEFAULT_QUICK_FR)


def _with_ticket_notice(
    user_id: str | None,
    msg: str,
    spoken: str,
    *,
    skip: bool = False,
) -> tuple[str, str]:
    if skip:
        ticket_tools.remember_snapshot(user_id)
        return msg, spoken
    notice = ticket_tools.status_change_notice(user_id)
    if not notice:
        return msg, spoken
    return f"{notice}\n\n{msg}", f"{notice}. {spoken}"


def _emit(out: ChatOut) -> ChatOut:
    poc_metrics.record_turn(
        engine=out.engine,
        escalate=bool(out.escalate),
        has_sources=bool(out.sources),
    )
    return out


class ChatIn(BaseModel):
    message: str = ""
    conversationId: str | None = None
    language: str = "auto"
    userId: str | None = None
    includeAudio: bool = True


class ChatOut(BaseModel):
    message: str
    spoken: str = ""
    conversationId: str
    language: str = "fr"
    detectedLanguage: str = "fr"
    sources: list[dict] = Field(default_factory=list)
    engine: str = "langgraph-react"
    approved: bool = True
    steps: list[str] = Field(default_factory=list)
    providers_used: list[str] = Field(default_factory=list)
    audio_base64: str = ""
    audio_mime: str = ""
    tts_engine: str = ""
    mock: bool = False
    quickReplies: list[str] = Field(default_factory=list)
    cards: list[dict] = Field(default_factory=list)
    escalate: bool = False
    escalateReason: str = ""
    escalateAuto: bool = False
    pendingAction: dict | None = None


def _vernacular_audio(
    entry: fang_demo.FangEntry, *, include_audio: bool
) -> tuple[dict, str]:
    """Prise de cabine si elle existe, synthèse sinon.

    La synthèse n'est qu'un filet : aucun moteur ne prononce correctement une
    langue vernaculaire, et c'est bien pourquoi on sert un enregistrement.
    """
    enabled = want_audio(include_audio)
    if enabled:
        wav = fang_demo.recorded_wav(entry)
        if wav is not None:
            try:
                return wav_file_b64(wav), "fang-cabine-wav"
            except OSError as exc:  # noqa: BLE001
                logger.warning("Prise de cabine illisible (%s), repli TTS: %s", wav, exc)
    audio = maybe_tts_b64(entry.answer, tts_language(entry.language), enabled=enabled)
    return audio, "fang-demo-canned"


def compose_chat(
    text: str,
    *,
    conversation_id: str | None,
    user_id: str | None,
    language_hint: str,
    include_audio: bool,
) -> ChatOut:
    text = repair_spoken_text(text)

    canned_entry = fang_demo.match_entry(text)
    if canned_entry is not None:
        canned = canned_entry.answer
        # La langue vient de la fiche, pas d'une détection : c'est le corpus qui
        # sait dans quelle langue il répond. Un déclencheur punu ne doit pas
        # faire afficher « fang reconnu » au client.
        langue = canned_entry.language
        cid = conv_store.ensure(conversation_id, user_id)
        conv_store.append(cid, "user", text, language=langue, user_id=user_id)
        conv_store.append(cid, "assistant", canned, language=langue, user_id=user_id)
        audio, engine = _vernacular_audio(canned_entry, include_audio=include_audio)
        return _emit(ChatOut(
            message=canned,
            spoken=canned,
            conversationId=cid,
            language=langue,
            detectedLanguage=langue,
            engine=engine,
            quickReplies=_quick_replies(langue),
            mock=True,
            **audio,
        ))

    preferred = None
    summary = mock_accounts.account_summary(user_id)
    if summary:
        preferred = summary.get("preferredLanguage")
    detected = detect_language(
        text,
        preferred=preferred or (language_hint if language_hint not in ("auto", "") else "fr"),
    )
    if language_hint in SUPPORTED_LANGS:
        detected = language_hint  # type: ignore[assignment]

    cid = conv_store.ensure(conversation_id, user_id)

    # Fang : réponses natives validées. Autres vernaculaires : cadre natal + français.
    if detected in VERNACULAR_LANGS:
        if detected == "fang" and is_thanks_only(text):
            vern = FANG_THANKS
            conv_store.append(cid, "user", text, language=detected, user_id=user_id)
            conv_store.append(cid, "assistant", vern, language=detected, user_id=user_id)
            audio = maybe_tts_b64(
                vern, tts_language("fang"), enabled=want_audio(include_audio)
            )
            return _emit(ChatOut(
                message=vern,
                spoken=vern,
                conversationId=cid,
                language="fang",
                detectedLanguage=detected,
                engine="vernacular-thanks",
                quickReplies=_quick_replies("fang"),
                mock=True,
                **audio,
            ))
        if is_greeting_only(text):
            vern = vernacular_stub(detected) or ""
            if detected == "fang":
                vern = INTRO_FANG
            conv_store.append(cid, "user", text, language=detected, user_id=user_id)
            conv_store.append(cid, "assistant", vern, language=detected, user_id=user_id)
            out_lang = "fang" if detected == "fang" else "fr"
            audio = maybe_tts_b64(
                vern, tts_language(out_lang), enabled=want_audio(include_audio)
            )
            return _emit(ChatOut(
                message=vern,
                spoken=vern,
                conversationId=cid,
                language=out_lang,
                detectedLanguage=detected,
                engine="vernacular-greeting",
                quickReplies=_quick_replies(out_lang),
                mock=True,
                **audio,
            ))

    llm_lang = coerce_llm_language(detected)
    analysis = classify_request(text)
    intent = analysis.handler
    # Fang FAQ produit (Heures Liberté, etc.) : laisser le RAG canned, pas le carrousel compte.
    if intent == "offers" and detected == "fang":
        intent = None
        analysis.handler = None
    # FAQ linguiste (status=ok) : le canned prime sur solde / PIN / retrait
    # info, sauf opération avec montant ou numéro.
    if detected == "fang" and intent:
        from app.knowledge import search as _fang_search
        from app import money_tools as _mt

        hits = _fang_search(text, language="fang", limit=1)
        has_slots = bool(_mt._extract_amount(text) or _mt._extract_phone(text))
        if (
            not has_slots
            and hits
            and hits[0][0].content_fang.strip()
            and hits[0][0].source_type == "faq_lexicon"
            and float(hits[0][1]) >= 1.0
        ):
            intent = None
            analysis.handler = None
    if intent:
        handled = account_intents.handle_intent(
            intent, user_id, language=llm_lang, utterance=text
        )
        msg = frame_reply(handled["message"], detected)
        spoken = frame_reply(handled.get("spoken") or handled["message"], detected)
        msg, spoken = _with_ticket_notice(
            user_id, msg, spoken, skip=intent == "ticket_status"
        )
        conv_store.append(cid, "user", text, language=detected, user_id=user_id)
        conv_store.append(cid, "assistant", msg, language=detected, user_id=user_id)
        audio = maybe_tts_b64(
            spoken, tts_language(llm_lang), enabled=want_audio(include_audio)
        )
        return _emit(ChatOut(
            message=msg,
            spoken=spoken,
            conversationId=cid,
            language=llm_lang,
            detectedLanguage=detected,
            engine=handled.get("engine") or "account-intent",
            quickReplies=handled.get("quickReplies") or _quick_replies(llm_lang),
            cards=handled.get("cards") or [],
            escalate=bool(handled.get("escalate")),
            escalateReason=handled.get("escalateReason") or "",
            escalateAuto=bool(handled.get("escalateAuto")),
            pendingAction=handled.get("pendingAction"),
            mock=True,
            steps=[
                f"nlu:{analysis.kind}",
                f"plan:{analysis.plan_text()}",
                "intent:" + intent,
            ],
            **audio,
        ))

    if analysis.kind == "conversational" or not text or re.fullmatch(
        r"(bonjour|salut|bonsoir|hello|hi|hey)\b.*", text.lower()
    ):
        if llm_lang == "en":
            reply = INTRO_EN
        elif llm_lang == "fang":
            reply = INTRO_FANG
        else:
            reply = INTRO_FR
        conv_store.append(cid, "user", text or "bonjour", language=detected, user_id=user_id)
        conv_store.append(cid, "assistant", reply, language=detected, user_id=user_id)
        audio = maybe_tts_b64(
            reply, tts_language(llm_lang), enabled=want_audio(include_audio)
        )
        return _emit(ChatOut(
            message=reply,
            spoken=reply,
            conversationId=cid,
            language=llm_lang,
            detectedLanguage=detected,
            engine="intro",
            quickReplies=_quick_replies(llm_lang),
            steps=["nlu:conversational", "plan:" + analysis.plan_text()],
            **audio,
        ))

    hist = conv_store.history_prompt(cid, limit=10)
    acct = mock_accounts.knowledge_block(user_id)
    result = run_agent(
        text,
        language=llm_lang,
        history=hist,
        account_context=acct,
        request_kind=analysis.kind,
        nlu_plan=analysis.plan_text(),
        nlu_reason=analysis.reason_text(),
        corpus_intent=analysis.corpus_intent,
        want_spoken=want_audio(include_audio),
    )
    fully_native = result.get("engine") in {
        "fang-canned",
        "clarify",
        "vernacular-greeting",
        "vernacular-thanks",
        "intro",
    }
    spoken = frame_reply(
        result.get("spoken") or result.get("message") or "",
        detected,
        fully_native=fully_native,
    )
    msg = frame_reply(result["message"], detected, fully_native=fully_native)
    msg, spoken = _with_ticket_notice(user_id, msg, spoken)
    escalate = bool(result.get("escalate")) or bool(
        re.search(r"(?i)\b(222|conseiller|agent|escalad)\b", msg)
        and re.search(
            r"(?i)\b(impossible|bloqué|bloque|urgence|plainte|puk|pin verrouill|fiable)\b",
            text + " " + msg,
        )
    )
    if result.get("engine") == "clarify":
        escalate = False
    conv_store.append(cid, "user", text, language=detected, user_id=user_id)
    conv_store.append(cid, "assistant", msg, language=detected, user_id=user_id)
    audio = maybe_tts_b64(
        spoken, tts_language(llm_lang), enabled=want_audio(include_audio)
    )
    offers = mock_accounts.list_offers(user_id)[:3]
    cards = [
        {
            "type": "offer",
            "id": o["id"],
            "title": o["title"],
            "text": o["text"],
            "price": o.get("price", ""),
            "color": o.get("color", "orange"),
        }
        for o in offers
    ] if re.search(r"(?i)forfait|offre|pass|liberté|liberte|internet|data|connexion", text) else []
    quick = _quick_replies(llm_lang)
    if escalate:
        if llm_lang == "en":
            quick = ["Talk to an agent", "My balance", "Send money"]
        elif llm_lang == "fang":
            quick = ["Parler à un agent", "Solde", "Ma koumou mwan"]
        else:
            quick = ["Parler à un agent", "Mon solde", "Envoyer de l’argent"]
    elif result.get("engine") == "clarify":
        if llm_lang == "en":
            quick = ["My balance", "Send money", "Talk to an agent"]
        else:
            quick = _quick_replies(llm_lang)
    return _emit(ChatOut(
        message=msg,
        spoken=spoken,
        conversationId=cid,
        language=llm_lang,
        detectedLanguage=detected,
        sources=result.get("sources") or [],
        engine=result.get("engine") or "langgraph-react",
        approved=bool(result.get("approved", True)),
        steps=result.get("steps") or [],
        providers_used=result.get("providers_used") or [],
        quickReplies=quick,
        cards=cards,
        escalate=escalate,
        escalateReason=(
            "Réponse non ancrée / orientation conseiller"
            if escalate
            else ""
        ),
        mock=bool(summary),
        **audio,
    ))
