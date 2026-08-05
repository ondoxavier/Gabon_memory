"""Moov Assist API — FastAPI (LangGraph ReAct + voice Whisper/TTS)."""

from __future__ import annotations

import asyncio
import base64
import os
import re
import uuid
from pathlib import Path
from typing import Annotated

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Request, UploadFile, WebSocket
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from app.agent_graph import run_agent
from app import conversations as conv_store
from app import intents as account_intents
from app import mock_accounts
from app.knowledge import reload_docs
from app.language import (
    SUPPORTED_LANGS,
    VERNACULAR_LANGS,
    coerce_llm_language,
    detect_language,
    is_greeting_only,
    vernacular_greeting,
    vernacular_stub,
)
from app.live_ws import live_use_elevenlabs, live_voice_session, resolve_voice_mode
from app.llm_router import available_providers
from app.scraper import sync_website
from app.security import (
    authorize_request,
    max_audio_bytes,
    mint_access_token,
    verify_access_token,
)
from app.users import DEMO_OTP, lookup_user, normalize_phone
from app.voice import (
    elevenlabs_configured,
    elevenlabs_model,
    maybe_tts_b64,
    synthesize_speech,
    transcribe_audio,
)

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / ".env")
load_dotenv(Path(__file__).resolve().parents[1] / ".env")

app = FastAPI(title="Moov Assist API", version="0.3.0")

origins = [
    o.strip()
    for o in os.getenv(
        "CORS_ORIGINS",
        "http://localhost:3000,http://127.0.0.1:3000",
    ).split(",")
    if o.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins or ["*"],
    allow_origin_regex=r"https://.*\.vercel\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Sessions legacy (uuid) — complétées par JWT HMAC durables
SESSIONS: dict[str, dict] = {}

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


class ChatIn(BaseModel):
    message: str = ""
    conversationId: str | None = None
    language: str = "auto"
    userId: str | None = None
    includeAudio: bool = True


class OtpIn(BaseModel):
    phone: str
    code: str | None = None


class TtsIn(BaseModel):
    text: str
    language: str = "fr"


class EscalateIn(BaseModel):
    conversationId: str | None = None
    userId: str | None = None
    reason: str = ""
    summary: str = ""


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


def _want_audio(flag: bool | None = True) -> bool:
    if flag is False:
        return False
    return (os.getenv("VOICE_TTS_ENABLED", "1") or "1").strip() not in ("0", "false", "False")


def _guard_ai(
    request: Request,
    x_assistant_api_key: Annotated[str | None, Header(alias="X-Assistant-Api-Key")] = None,
    authorization: Annotated[str | None, Header()] = None,
):
    return authorize_request(
        request,
        x_assistant_api_key=x_assistant_api_key,
        authorization=authorization,
    )


def _resolve_user(authorization: str | None) -> dict | None:
    if not authorization or not authorization.lower().startswith("bearer "):
        return None
    token = authorization.split(" ", 1)[1].strip()
    if token in SESSIONS:
        return SESSIONS[token]
    if token.count(".") == 2:
        try:
            claims = verify_access_token(token)
            phone = claims.get("phone") or ""
            user = lookup_user(normalize_phone(str(phone))) if phone else None
            if user:
                return user
            return {
                "id": claims.get("sub"),
                "displayName": claims.get("name") or "Client Moov",
                "phone": phone,
                "phoneE164": phone,
                "initials": "MA",
                "locale": "fr",
            }
        except HTTPException:
            return None
    return None


def _compose_chat(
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
            audio = maybe_tts_b64(vern, "fr", enabled=_want_audio(include_audio))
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
        audio = maybe_tts_b64(spoken, llm_lang, enabled=_want_audio(include_audio))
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
        audio = maybe_tts_b64(reply, llm_lang, enabled=_want_audio(include_audio))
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
    audio = maybe_tts_b64(spoken, llm_lang, enabled=_want_audio(include_audio))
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


@app.get("/health")
@app.get("/api/health")
def health():
    from app.users import PROVISIONAL_USERS

    voice_mode = resolve_voice_mode()
    return {
        "status": "ok",
        "service": "moov-assist-api",
        "stack": "fastapi+langgraph",
        "voice_default": True,
        "voice_mode": voice_mode,
        "live_ws": "/ws/live",
        "stt_model": os.getenv("GROQ_STT_MODEL", "whisper-large-v3-turbo"),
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
        "provisional_users": [
            {"phone": u["phoneE164"], "name": u["displayName"]}
            for u in PROVISIONAL_USERS.values()
        ],
    }


@app.websocket("/ws/live")
async def ws_live(websocket: WebSocket, language: str = "fr"):
    """Conversation audio bidirectionnelle (Gemini Live)."""
    await live_voice_session(websocket, language=language)


@app.post("/api/auth/otp")
def auth_otp(body: OtpIn):
    phone = normalize_phone(body.phone)
    user = lookup_user(phone)
    if not user:
        raise HTTPException(
            status_code=403,
            detail=(
                "Numéro non autorisé sur ce POC. Utilisez +241 06123456 (Jean Direl), "
                "+241 06123457 (Christian BEYEME) ou +241 06123458 (Xavier Ondo)."
            ),
        )

    if body.code:
        if body.code.strip() != DEMO_OTP:
            raise HTTPException(status_code=400, detail="Code invalide (démo : 123456)")
        legacy = uuid.uuid4().hex
        SESSIONS[legacy] = user
        token = mint_access_token(user, ttl_seconds=86400)
        return {
            "verified": True,
            "mock": True,
            "accessToken": token,
            "legacyToken": legacy,
            "user": {
                "id": user["id"],
                "displayName": user["displayName"],
                "phone": user["phone"],
                "phoneE164": user["phoneE164"],
                "initials": user["initials"],
                "locale": user["locale"],
            },
            "expiresIn": 86400,
        }

    return {
        "challengeId": uuid.uuid4().hex,
        "expiresIn": 300,
        "mock": True,
        "hint": f"Code démo pour {user['displayName']} : {DEMO_OTP}",
        "userPreview": user["displayName"],
    }


@app.get("/api/auth/me")
def auth_me(authorization: str | None = Header(default=None)):
    user = _resolve_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Non authentifié")
    return {"user": user}


@app.post("/api/chat", response_model=ChatOut)
async def chat(
    body: ChatIn,
    request: Request,
    _auth=Depends(_guard_ai),
):
    text = (body.message or "").strip()
    return await asyncio.to_thread(
        _compose_chat,
        text,
        conversation_id=body.conversationId,
        user_id=body.userId,
        language_hint=body.language or "auto",
        include_audio=body.includeAudio,
    )


@app.get("/api/conversations")
async def list_conversations(
    request: Request,
    userId: str | None = None,
    _auth=Depends(_guard_ai),
):
    return await asyncio.to_thread(
        lambda: {"items": conv_store.list_for_user(userId), "mock": True}
    )


@app.get("/api/conversations/{conversation_id}")
async def get_conversation(
    conversation_id: str,
    request: Request,
    _auth=Depends(_guard_ai),
):
    data = await asyncio.to_thread(conv_store.get, conversation_id)
    if not data:
        raise HTTPException(status_code=404, detail="Conversation introuvable")
    return data


@app.get("/api/account/summary")
async def account_summary(
    request: Request,
    userId: str | None = None,
    _auth=Depends(_guard_ai),
):
    summary = await asyncio.to_thread(mock_accounts.account_summary, userId)
    if not summary:
        raise HTTPException(status_code=404, detail="Compte simulé introuvable")
    return summary


@app.post("/api/escalate")
async def escalate(
    body: EscalateIn,
    request: Request,
    _auth=Depends(_guard_ai),
):
    def _run():
        cid = conv_store.ensure(body.conversationId, body.userId)
        hist = conv_store.history(cid, limit=20)
        ticket = {
            "id": f"TKT-{uuid.uuid4().hex[:8].upper()}",
            "status": "queued",
            "channel": "moov-assist",
            "reason": body.reason or "Demande conseiller",
            "summary": body.summary
            or (hist[-1]["text"] if hist else "Escalade depuis Moov Assist"),
            "conversationId": cid,
            "userId": body.userId,
            "mock": True,
            "nextStep": "Un conseiller Moov Africa vous contactera · ou composez le 222",
        }
        note = f"Escalade enregistrée ({ticket['id']}). {ticket['nextStep']}"
        conv_store.append(cid, "assistant", note, language="fr", user_id=body.userId)
        return ticket

    return await asyncio.to_thread(_run)


@app.post("/api/stt")
async def stt(
    request: Request,
    file: UploadFile = File(...),
    language: str = Form("fr"),
    _auth=Depends(_guard_ai),
):
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Audio vide")
    if len(raw) > max_audio_bytes():
        raise HTTPException(status_code=413, detail="Audio trop volumineux")
    try:
        transcript, engine = await asyncio.to_thread(
            transcribe_audio,
            raw,
            file.filename or "audio.webm",
            language,
        )
    except ValueError as exc:
        raise HTTPException(status_code=413, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"STT indisponible: {exc}") from exc
    return {"transcript": transcript, "engine": engine, "language": language}


@app.post("/api/tts")
async def tts(
    body: TtsIn,
    request: Request,
    _auth=Depends(_guard_ai),
):
    text = (body.text or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="Texte vide")
    lang = "en" if body.language == "en" else "fr"
    try:
        wav, mime, engine = await asyncio.to_thread(synthesize_speech, text[:900], lang)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"TTS indisponible: {exc}") from exc
    return {
        "audio_base64": base64.b64encode(wav).decode("ascii"),
        "audio_mime": mime,
        "tts_engine": engine,
        "language": lang,
    }


@app.post("/api/voice/turn")
async def voice_turn(
    request: Request,
    file: UploadFile = File(...),
    language: str = Form("fr"),
    conversationId: str | None = Form(None),
    includeAudio: bool = Form(True),
    userId: str | None = Form(None),
    _auth=Depends(_guard_ai),
):
    """Tour vocal : Whisper → LangGraph (contrôle) → TTS Gemini."""
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Audio vide")
    if len(raw) > max_audio_bytes():
        raise HTTPException(status_code=413, detail="Audio trop volumineux")
    lang = "en" if language == "en" else "fr"
    cid = conversationId or uuid.uuid4().hex

    try:
        transcript, stt_engine = await asyncio.to_thread(
            transcribe_audio,
            raw,
            file.filename or "audio.webm",
            lang,
        )
    except ValueError as exc:
        raise HTTPException(status_code=413, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"STT indisponible: {exc}") from exc

    if not transcript:
        empty = (
            "I didn't catch that. Please speak a bit closer, or type your question."
            if lang == "en"
            else "Je n'ai pas bien saisi. Parlez un peu plus près, ou tapez votre question."
        )
        audio = await asyncio.to_thread(
            lambda: maybe_tts_b64(empty, lang, enabled=_want_audio(includeAudio))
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

    # « auto » en FR : le transcript Whisper peut contenir du fang / yipunu /
    # ikota / myènè — forcer « fr » ici empêcherait toute détection.
    result = await asyncio.to_thread(
        _compose_chat,
        transcript,
        conversation_id=cid,
        user_id=userId,
        language_hint="en" if lang == "en" else "auto",
        include_audio=includeAudio,
    )
    payload = result.model_dump()
    payload["transcript"] = transcript
    payload["stt_engine"] = stt_engine
    payload["steps"] = ["stt", *(payload.get("steps") or [])]
    return payload


@app.post("/api/knowledge/sync")
async def knowledge_sync(
    request: Request,
    _auth=Depends(_guard_ai),
):
    def _run():
        result = sync_website()
        count = reload_docs()
        return {"ok": True, "docs_loaded": count, **result}

    return await asyncio.to_thread(_run)


@app.get("/api/knowledge/stats")
async def knowledge_stats(
    request: Request,
    _auth=Depends(_guard_ai),
):
    from app.knowledge import corpus_stats

    return await asyncio.to_thread(corpus_stats)


@app.on_event("startup")
def _startup_load_scraped():
    reload_docs()


@app.get("/")
def root():
    return {
        "service": "Moov Assist FastAPI",
        "docs": "/docs",
        "pipeline": "Live /ws/live · turn Whisper→LangGraph→TTS",
        "live_ws": "/ws/live",
        "note": "Frontend Next.js séparé (web/). FastAPI = API uniquement.",
    }
