"""Composition d'un tour de conversation : intentions compte, RAG, escalade.

Isolé des routers pour être appelable aussi bien depuis `/api/chat` que depuis
le tour vocal, sans dupliquer la logique de langue et d'audio.
"""

from __future__ import annotations

import re

from pydantic import BaseModel, Field

from app import conversations as conv_store
from app import intents as account_intents
from app import mock_accounts
from app.agent_graph import run_agent
from app.deps import want_audio
from app.language import (
    SUPPORTED_LANGS,
    VERNACULAR_LANGS,
    coerce_llm_language,
    detect_language,
    is_greeting_only,
    vernacular_greeting,
    vernacular_stub,
)
from app.voice import maybe_tts_b64

INTRO_FR = (
    "Bonjour et bienvenue. Je suis Ahyème, l'assistante virtuelle de Gabon Telecom — Moov Africa. "
    "Je peux vous renseigner sur les forfaits, Moov Money, l'assistance et nos offres, "
    "et vous mettre en relation avec un conseiller si nécessaire. "
    "Vous pouvez me parler ou m'écrire. Comment puis-je vous aider ?"
)
INTRO_EN = (
    "Welcome. I'm Ahyème, the virtual assistant of Gabon Telecom — Moov Africa. "
    "I can help with plans, Moov Money, support and offers, and connect you to an advisor "
    "if needed. You may speak or type. How can I help you?"
)

DEFAULT_QUICK_FR = [
    "Mon solde",
    "Mes transactions",
    "Voir mes offres",
    "Parler à un agent",
]
DEFAULT_QUICK_EN = [
    "My balance",
    "My transactions",
    "See offers",
    "Talk to an agent",
]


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


def compose_chat(
    text: str,
    *,
    conversation_id: str | None,
    user_id: str | None,
    language_hint: str,
    include_audio: bool,
) -> ChatOut:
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

    # Langue natale reconnue : on salue dans la langue du client, puis on
    # traite réellement sa demande en français (au lieu de la refuser).
    vern_prefix = ""
    if detected in VERNACULAR_LANGS:
        if is_greeting_only(text):
            vern = vernacular_stub(detected) or ""
            conv_store.append(cid, "user", text, language=detected, user_id=user_id)
            conv_store.append(cid, "assistant", vern, language=detected, user_id=user_id)
            audio = maybe_tts_b64(vern, "fr", enabled=want_audio(include_audio))
            return ChatOut(
                message=vern,
                spoken=vern,
                conversationId=cid,
                language="fr",
                detectedLanguage=detected,
                engine="vernacular-greeting",
                quickReplies=DEFAULT_QUICK_FR,
                mock=True,
                **audio,
            )
        greeting = vernacular_greeting(detected)
        if greeting:
            vern_prefix = f"{greeting} "

    llm_lang = coerce_llm_language(detected)
    intent = account_intents.classify(text)
    if intent:
        handled = account_intents.handle_intent(intent, user_id, language=llm_lang)
        msg = vern_prefix + handled["message"]
        spoken = vern_prefix + (handled.get("spoken") or handled["message"])
        conv_store.append(cid, "user", text, language=detected, user_id=user_id)
        conv_store.append(cid, "assistant", msg, language=detected, user_id=user_id)
        audio = maybe_tts_b64(spoken, llm_lang, enabled=want_audio(include_audio))
        return ChatOut(
            message=msg,
            spoken=spoken,
            conversationId=cid,
            language=llm_lang,
            detectedLanguage=detected,
            engine=handled.get("engine") or "account-intent",
            quickReplies=handled.get("quickReplies") or (
                DEFAULT_QUICK_EN if llm_lang == "en" else DEFAULT_QUICK_FR
            ),
            cards=handled.get("cards") or [],
            escalate=bool(handled.get("escalate")),
            escalateReason=handled.get("escalateReason") or "",
            mock=True,
            steps=["intent:" + intent],
            **audio,
        )

    if not text or re.fullmatch(r"(bonjour|salut|bonsoir|hello|hi|hey)\b.*", text.lower()):
        reply = INTRO_EN if llm_lang == "en" else INTRO_FR
        conv_store.append(cid, "user", text or "bonjour", language=detected, user_id=user_id)
        conv_store.append(cid, "assistant", reply, language=detected, user_id=user_id)
        audio = maybe_tts_b64(reply, llm_lang, enabled=want_audio(include_audio))
        return ChatOut(
            message=reply,
            spoken=reply,
            conversationId=cid,
            language=llm_lang,
            detectedLanguage=detected,
            engine="intro",
            quickReplies=DEFAULT_QUICK_EN if llm_lang == "en" else DEFAULT_QUICK_FR,
            **audio,
        )

    hist = conv_store.history_prompt(cid, limit=10)
    acct = mock_accounts.knowledge_block(user_id)
    result = run_agent(
        text,
        language=llm_lang,
        history=hist,
        account_context=acct,
    )
    spoken = vern_prefix + (result.get("spoken") or result.get("message") or "")
    msg = vern_prefix + result["message"]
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
    audio = maybe_tts_b64(spoken, llm_lang, enabled=want_audio(include_audio))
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
    ] if re.search(r"(?i)forfait|offre|pass|liberté|liberte", text) else []
    quick = DEFAULT_QUICK_EN if llm_lang == "en" else DEFAULT_QUICK_FR
    if escalate:
        quick = (
            ["Talk to an agent", "My balance", "See offers"]
            if llm_lang == "en"
            else ["Parler à un agent", "Mon solde", "Voir mes offres"]
        )
    elif result.get("engine") == "clarify":
        quick = (
            ["My balance", "See offers", "Talk to an agent", "Network coverage"]
            if llm_lang == "en"
            else ["Mon solde", "Voir mes offres", "Parler à un agent", "Couverture réseau"]
        )
    return ChatOut(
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
    )
