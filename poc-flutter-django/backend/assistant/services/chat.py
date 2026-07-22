"""Moteur conversationnel Moov Assist — RAG + LLM en rotation."""

from __future__ import annotations

import uuid

from assistant.models import ConversationSession, Message
from assistant.services.knowledge import answer_from_hits, search_knowledge
from assistant.services.language import detect_language
from assistant.services.llm_router import generate_text

GREETINGS_FR = {
    "bonjour", "salut", "bonsoir", "hello", "hey", "coucou", "allo", "allô",
}
GREETINGS_EN = {"hello", "hi", "hey", "good morning", "good evening"}

INTRO_FR = (
    "Bonjour, je suis Moov Assist, l'assistant de Gabon Telecom — Moov Africa. "
    "Je peux vous aider sur les forfaits, l'assistance, Moov Money et la FAQ. "
    "Parlez-moi naturellement."
)
INTRO_EN = (
    "Hello, I'm Moov Assist, Gabon Telecom — Moov Africa's assistant. "
    "I can help with plans, support, Moov Money and FAQ. Speak naturally."
)

FALLBACK_FR = (
    "Je n'ai pas trouvé d'information précise à ce sujet dans ma base Gabon Telecom / Moov Africa. "
    "Vous pouvez reformuler, ou contacter le service clients au 222 depuis un mobile Moov "
    "(appel décompté du forfait), ou au +241 11 79 22 00."
)
FALLBACK_EN = (
    "I couldn't find precise information on that in the Gabon Telecom / Moov Africa knowledge base. "
    "Please rephrase, or contact customer service at 222 from a Moov mobile "
    "(charged to your plan), or +241 11 79 22 00."
)


def get_or_create_session(session_id: str | None, language: str) -> ConversationSession:
    sid = session_id or uuid.uuid4().hex
    session, _ = ConversationSession.objects.get_or_create(
        session_id=sid,
        defaults={"language": language},
    )
    if language and session.language != language:
        session.language = language
        session.save(update_fields=["language", "updated_at"])
    return session


def _is_greeting(text: str, language: str) -> bool:
    t = text.strip().lower()
    if language == "en":
        return any(t == g or t.startswith(g + " ") for g in GREETINGS_EN)
    return any(t == g or t.startswith(g + " ") or t.startswith(g + ",") for g in GREETINGS_FR)


def knowledge_block(hits: list, language: str) -> str:
    chunks: list[str] = []
    for h in hits:
        doc = h.document
        body = (
            doc.content_en.strip()
            if language == "en" and doc.content_en
            else doc.content.strip()
        )
        chunks.append(f"### {doc.title}\n{body}")
    return "\n\n".join(chunks)


def build_system_prompt(language: str, knowledge_snippet: str = "") -> str:
    if language == "en":
        base = (
            "You are Moov Assist, the voice customer assistant for Gabon Telecom — Moov Africa (Gabon). "
            "Answer briefly and clearly for spoken delivery (2–5 short sentences). "
            "Use only the knowledge context when provided. If unsure, say so and suggest calling 222 "
            "from a Moov mobile or +241 11 79 22 00. Do not invent prices or offers."
        )
    else:
        base = (
            "Tu es Moov Assist, l'assistant vocal client de Gabon Telecom — Moov Africa (Gabon). "
            "Réponds brièvement et clairement pour une lecture à voix haute (2–5 phrases courtes). "
            "Appuie-toi uniquement sur le contexte de connaissances fourni. "
            "Si tu n'es pas sûr, dis-le et propose le 222 depuis un mobile Moov "
            "ou le +241 11 79 22 00. N'invente pas de tarifs ni d'offres."
        )
    if knowledge_snippet:
        label = "Knowledge context" if language == "en" else "Contexte connaissances"
        return f"{base}\n\n{label}:\n{knowledge_snippet}"
    return base


def generate_reply(user_text: str, language: str) -> tuple[str, list[dict], dict]:
    """Retourne (reply, sources, meta)."""
    text = (user_text or "").strip()
    meta: dict = {"llm_provider": "", "llm_model": "", "engine": "faq"}

    if not text:
        return (INTRO_EN if language == "en" else INTRO_FR), [], meta

    if _is_greeting(text, language):
        return (INTRO_EN if language == "en" else INTRO_FR), [], meta

    hits = search_knowledge(text, language=language, limit=3)
    sources = [
        {
            "title": h.document.title,
            "source_type": h.document.source_type,
            "source_url": h.document.source_url,
            "score": round(h.score, 3),
        }
        for h in hits
    ]
    knowledge = knowledge_block(hits, language)
    system = build_system_prompt(language, knowledge)
    llm = generate_text(system=system, user=text)
    if llm:
        meta = {
            "llm_provider": llm.provider,
            "llm_model": llm.model,
            "engine": "llm_rag",
        }
        return llm.text, sources, meta

    # Fallback FAQ déterministe si aucun provider LLM
    answer = answer_from_hits(hits, language)
    if answer:
        return answer, sources, meta
    return (FALLBACK_EN if language == "en" else FALLBACK_FR), sources, meta


def chat_with_llm(
    message: str,
    *,
    session_id: str | None = None,
    language: str | None = None,
    input_mode: str = "voice",
) -> dict:
    lang = detect_language(message, preferred=language)
    session = get_or_create_session(session_id, lang)

    Message.objects.create(
        session=session,
        role="user",
        content=message,
        language=lang,
        input_mode=input_mode,
    )

    reply, sources, meta = generate_reply(message, lang)
    Message.objects.create(
        session=session,
        role="assistant",
        content=reply,
        language=lang,
        input_mode="text",
    )

    return {
        "session_id": session.session_id,
        "language": lang,
        "reply": reply,
        "sources": sources,
        "input_mode": input_mode,
        "llm_provider": meta.get("llm_provider", ""),
        "llm_model": meta.get("llm_model", ""),
        "engine": meta.get("engine", "faq"),
        "vernacular_note": (
            "Les langues Fang et Myene seront disponibles bientôt."
            if lang == "fr"
            else "Fang and Myene language support is coming soon."
        ),
    }


def chat(
    message: str,
    *,
    session_id: str | None = None,
    language: str | None = None,
    input_mode: str = "voice",
) -> dict:
    return chat_with_llm(
        message,
        session_id=session_id,
        language=language,
        input_mode=input_mode,
    )
