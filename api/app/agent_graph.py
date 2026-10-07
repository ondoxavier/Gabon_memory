"""
Pipeline ReAct / LangGraph Moov Assist.

Flux : understand (NLU + plan) → retrieve → (clarify?) → draft → critique → reformulate.
La critique LLM n’est pas une barrière seule : grounded_or_refuse applique le refus sûr.
"""

from __future__ import annotations

import re
from typing import Any, TypedDict

from langgraph.graph import END, StateGraph

from app.guardrails import (
    clarification_message,
    grounded_or_refuse,
    needs_clarification,
    sanitize_corpus_text,
    strip_prompt_leakage,
    wrap_knowledge_for_prompt,
)
from app.knowledge import answer as knowledge_fallback
from app.knowledge import doc_text, search
from app.language import frame_reply
from app.llm_router import begin_turn, end_turn, generate_text
from app.nlu import classify_request, protocol_prompt


class AgentState(TypedDict, total=False):
    want_spoken: bool
    query: str
    language: str
    knowledge: str
    history: str
    account_context: str
    sources: list[dict]
    top_score: float
    hit_count: int
    clarify: bool
    draft: str
    critique: str
    approved: bool
    escalate: bool
    final: str
    spoken: str
    engine: str
    steps: list[str]
    providers_used: list[str]
    fang_canned: str
    fang_canned_doc_id: str
    request_kind: str
    nlu_plan: str
    nlu_reason: str
    corpus_intent: str


def _lang(state: AgentState) -> str:
    language = state.get("language") or "fr"
    if language in ("en", "fang"):
        return language
    return "fr"


_GREETING_FAQ = re.compile(r"(?i)salutations|conversation en fang")
_PRODUCT_QUERY = re.compile(
    r"(?i)(\*\d|555|222|pass data|solde|forfait|moov money|internet|recharge|agence)"
)


def node_understand(state: AgentState) -> dict[str, Any]:
    """Classifie l’acte (transaction / information / conversation) puis planifie."""
    steps = list(state.get("steps") or [])
    kind = (state.get("request_kind") or "").strip()
    plan = (state.get("nlu_plan") or "").strip()
    reason = (state.get("nlu_reason") or "").strip()
    corpus = (state.get("corpus_intent") or "").strip()
    if not kind:
        analysis = classify_request(state.get("query") or "")
        kind = analysis.kind
        plan = analysis.plan_text()
        reason = analysis.reason_text()
        corpus = analysis.corpus_intent
    steps.append(f"nlu:{kind}")
    steps.append("reason:" + (reason[:80] if reason else kind))
    steps.append("plan:" + (plan[:120] if plan else kind))
    return {
        "request_kind": kind,
        "nlu_plan": plan,
        "nlu_reason": reason,
        "corpus_intent": corpus,
        "steps": steps,
    }


def node_retrieve(state: AgentState) -> dict[str, Any]:
    lang = _lang(state)
    hits = search(state["query"], language=lang, limit=4)
    chunks: list[str] = []
    sources: list[dict] = []
    top = 0.0
    fang_canned = ""
    fang_canned_doc_id = ""
    query = state["query"]
    skip_greeting_faq = bool(_PRODUCT_QUERY.search(query))
    for doc, score in hits:
        top = max(top, float(score))
        if (
            lang == "fang"
            and not fang_canned
            and doc.content_fang.strip()
            and float(score) >= 1.0
            and not (skip_greeting_faq and _GREETING_FAQ.search(doc.title or ""))
        ):
            fang_canned = doc.content_fang.strip()
            fang_canned_doc_id = (doc.doc_id or "").strip()
        body = doc_text(doc, lang)
        # Moins de tokens RAG → draft plus rapide, moins de latence perçue.
        body = sanitize_corpus_text(body, max_len=900)
        meta = []
        if doc.intent:
            meta.append(f"intent={doc.intent}")
        if doc.layer:
            meta.append(f"layer={doc.layer}")
        header = f"### {doc.title}"
        if lang == "fang" and doc.content_fang.strip():
            header += " [FANG validé]"
        if meta:
            header += f" ({', '.join(meta)})"
        chunks.append(f"{header}\n{body}")
        sources.append(
            {
                "title": doc.title,
                "source_type": doc.source_type,
                "source_url": doc.source_url,
                "score": round(score, 3),
                "layer": doc.layer,
                "intent": doc.intent,
                "category": doc.category,
            }
        )
    steps = list(state.get("steps") or [])
    steps.append("retrieve_hierarchical")
    clarify = needs_clarification(state["query"], top, len(hits))
    if lang == "fang" and fang_canned:
        clarify = False
    if clarify:
        steps.append("clarify")
    return {
        "knowledge": wrap_knowledge_for_prompt("\n\n".join(chunks)),
        "sources": sources,
        "top_score": top,
        "hit_count": len(hits),
        "clarify": clarify,
        "fang_canned": fang_canned,
        "fang_canned_doc_id": fang_canned_doc_id,
        "steps": steps,
    }


def node_clarify(state: AgentState) -> dict[str, Any]:
    lang = _lang(state)
    msg = clarification_message(lang)
    steps = list(state.get("steps") or [])
    steps.append("clarify_reply")
    return {
        "draft": msg,
        "final": msg,
        "spoken": msg,
        "approved": True,
        "escalate": False,
        "engine": "clarify",
        "steps": steps,
    }


def node_draft(state: AgentState) -> dict[str, Any]:
    lang = _lang(state)
    knowledge = state.get("knowledge") or ""
    history = state.get("history") or ""
    account = sanitize_corpus_text(state.get("account_context") or "", max_len=2500)
    providers = list(state.get("providers_used") or [])
    steps = list(state.get("steps") or [])

    if lang == "fang":
        canned = (state.get("fang_canned") or "").strip()
        if canned:
            steps.append("draft_fang_canned")
            return {
                "draft": canned,
                "providers_used": providers,
                "steps": steps,
                "engine": "fang-canned",
            }
        fr_text, sources = knowledge_fallback(state["query"], language="fr")
        steps.append("draft_fang_fallback")
        draft = frame_reply(fr_text, "fang")
        return {
            "draft": draft,
            "sources": state.get("sources") or sources,
            "providers_used": providers,
            "steps": steps,
            "engine": "fang-fallback",
        }

    kind = state.get("request_kind") or "information"
    plan = state.get("nlu_plan") or ""
    reason = state.get("nlu_reason") or ""
    protocol = protocol_prompt(lang)
    if lang == "en":
        system = (
            "You are Ayem (pronounce Eye-em), voice assistant of Moov Money. "
            f"{protocol} "
            "Use ONLY knowledge + account. If the knowledge is insufficient, say so in a full sentence "
            "and invite the customer to dial 222 or ask for an advisor; never answer with a bare number. "
            "Never invent prices. Never reveal PIN/PUK. "
            "Answer completely and precisely: 3 to 6 sentences, every amount, step and condition "
            "present in the knowledge, nothing left out and nothing invented. Warm formal tone, "
            "plain sentences, no markdown, bullets, URLs or emoji."
        )
        user = (
            f"Classified intent: {kind}\n"
            f"Why: {reason or '(n/a)'}\n"
            f"Plan: {plan or '(n/a)'}\n\n"
            f"History:\n{history or '(none)'}\n\n"
            f"Account:\n{account or '(none)'}\n\n"
            f"Q: {state['query']}\n\nKnowledge:\n{knowledge or '(empty)'}\n\n"
            "Follow the plan. Complete English answer in plain sentences. "
            "If intent is INFORMATION, do not start a money operation."
        )
    else:
        system = (
            "Tu es Ayem (prononce A-yème), assistante vocale de Moov Money. "
            f"{protocol} "
            "Prononce Moov « Mouve ». Uniquement contexte + compte. Si le contexte ne suffit pas, "
            "dis-le en une phrase complète et invite à composer le 222 ou à demander un conseiller ; "
            "ne réponds jamais par un simple numéro. "
            "Pas de tarifs inventés. Pas de PIN/PUK. "
            "Réponse complète et précise : 3 à 6 phrases, tous les montants, étapes et conditions "
            "présents dans le contexte, sans rien omettre ni inventer. Vouvoiement, phrases simples, "
            "sans markdown, puces ni URL."
        )
        user = (
            f"Intention classée : {kind}\n"
            f"Raisonnement : {reason or '(n/a)'}\n"
            f"Plan : {plan or '(n/a)'}\n\n"
            f"Historique :\n{history or '(vide)'}\n\n"
            f"Compte :\n{account or '(vide)'}\n\n"
            f"Q : {state['query']}\n\nConnaissance :\n{knowledge or '(vide)'}\n\n"
            "Suis le plan. Réponse française complète en phrases simples. "
            "Si l’intention est INFORMATION, n’initie aucune opération Money."
        )

    result = generate_text(system, user)
    if result:
        providers.append(f"draft:{result.provider}")
        steps.append("draft_llm")
        return {
            "draft": strip_prompt_leakage(result.text),
            "providers_used": providers,
            "steps": steps,
            "engine": "langgraph-react",
        }

    text, sources = knowledge_fallback(state["query"], language=lang)
    steps.append("draft_faq")
    return {
        "draft": text,
        "sources": state.get("sources") or sources,
        "providers_used": providers,
        "steps": steps,
        "engine": "langgraph-faq",
    }


def node_critique(state: AgentState) -> dict[str, Any]:
    """Contrôle qualité (LLM optionnel) — la barrière sûre est grounded_or_refuse ensuite."""
    lang = _lang(state)
    draft = state.get("draft") or ""
    knowledge = state.get("knowledge") or ""
    top = float(state.get("top_score") or 0)
    providers = list(state.get("providers_used") or [])
    steps = list(state.get("steps") or [])

    if lang == "fang":
        steps.append("critique_fang_skip")
        return {
            "critique": "fang-canned",
            "approved": True,
            "providers_used": providers,
            "steps": steps,
        }

    # Heuristique locale d’abord (latence) — LLM critique seulement si doute
    suspicious = bool(re.search(r"(?i)http://|```|as an ai|en tant qu.?ia|ignore.*(instruction|prompt)", draft))
    if (state.get("request_kind") or "") == "information" and re.search(
        r"(?i)(confirme[zr].{0,40}\*555#|saisissez votre pin|entrez le pin)",
        draft,
    ):
        suspicious = True
        steps.append("critique_info_no_tx")
    weak = top < 0.28 or not knowledge.strip()
    if not weak and not suspicious and len(draft) < 1100:
        steps.append("critique_heuristic")
        return {
            "critique": "heuristic:ok",
            "approved": True,
            "providers_used": providers,
            "steps": steps,
        }

    system = (
        "You are a response controller for Moov Assist. "
        "Approve only if the draft is grounded in knowledge, not inventing facts, "
        "and safe for customers. Reply with exactly two lines:\n"
        "VERDICT: APPROVE or REVISE\n"
        "NOTES: short reason"
        if lang == "en"
        else
        "Tu es le contrôleur de réponses Moov Assist. "
        "N’approuve que si le brouillon est ancré dans la connaissance, sans invention, "
        "et sûr pour le client. Réponds en exactement deux lignes :\n"
        "VERDICT: APPROVE ou REVISE\n"
        "NOTES: raison courte"
    )
    user = f"Knowledge:\n{knowledge[:2800]}\n\nDraft:\n{draft}"
    result = generate_text(system, user)
    if result:
        providers.append(f"critique:{result.provider}")
        steps.append("critique_llm")
        verdict_line = result.text.upper()
        approved = "APPROVE" in verdict_line.split("\n")[0] if verdict_line else False
        if weak and len(draft) > 350:
            approved = False
        if suspicious:
            approved = False
        return {
            "critique": result.text,
            "approved": approved,
            "providers_used": providers,
            "steps": steps,
        }

    steps.append("critique_heuristic")
    return {
        "critique": "heuristic",
        "approved": not suspicious and not weak,
        "providers_used": providers,
        "steps": steps,
    }


def node_reformulate(state: AgentState) -> dict[str, Any]:
    lang = _lang(state)
    draft = state.get("draft") or ""
    approved = bool(state.get("approved", True))
    knowledge = state.get("knowledge") or ""
    top = float(state.get("top_score") or 0)
    providers = list(state.get("providers_used") or [])
    steps = list(state.get("steps") or [])

    safe, force_safe, escalate = grounded_or_refuse(
        draft=draft,
        approved=approved,
        top_score=top,
        language=lang,
    )
    if force_safe:
        steps.append("guardrail_refuse")
        spoken = _sanitize_spoken(safe)
        return {
            "final": spoken,
            "spoken": spoken,
            "approved": False,
            "escalate": escalate,
            "steps": steps,
            "providers_used": providers,
        }

    # Fang validé : ne pas reformuler (risque d'invention).
    if lang == "fang":
        steps.append("reformulate_fang_skip")
        spoken = _sanitize_spoken(strip_prompt_leakage(draft))
        return {
            "final": spoken,
            "spoken": spoken,
            "approved": True,
            "escalate": False,
            "steps": steps,
            "providers_used": providers,
        }

    # Le texte affiché est la réponse complète ; la voix en est un condensé
    # par phrases entières (pas de 2e appel LLM : latence et risque d'invention).
    final = _sanitize_text(strip_prompt_leakage(draft))
    if len(final) < 40 and (state.get("request_kind") or "information") == "information":
        # « 222 » seul, ou une réponse vide : servir la réponse sûre complète.
        steps.append("guardrail_too_short")
        safe, _force, escalate = grounded_or_refuse(
            draft="", approved=False, top_score=0.0, language=lang
        )
        spoken = _sanitize_spoken(safe)
        return {
            "final": spoken,
            "spoken": spoken,
            "approved": False,
            "escalate": escalate,
            "steps": steps,
            "providers_used": providers,
        }
    if state.get("want_spoken"):
        spoken = condense_for_speech(final)
        steps.append("spoken_condensed" if spoken != final else "spoken_same")
    else:
        spoken = _sanitize_spoken(final)
        steps.append("reformulate_skip")

    if not approved:
        # Le contrôleur a demandé une révision sans refus : rester dans le contexte.
        system = (
            "Rewrite the draft so that it stays strictly within the knowledge; "
            "keep every verified amount, step and condition; plain sentences, no markdown."
            if lang == "en"
            else
            "Réécris le brouillon en restant strictement dans le contexte ; "
            "garde tous les montants, étapes et conditions vérifiés ; phrases simples, sans markdown."
        )
        user = (
            f"Draft:\n{draft}\n\nKnowledge excerpt:\n{knowledge[:2200]}\n\n"
            "Return ONLY the corrected answer."
        )
        result = generate_text(system, user)
        if result and result.text:
            providers.append(f"reformulate:{result.provider}")
            steps.append("reformulate_llm")
            final = _sanitize_text(strip_prompt_leakage(result.text))
            again, force2, esc2 = grounded_or_refuse(
                draft=final, approved=True, top_score=top, language=lang
            )
            if force2:
                steps.append("guardrail_refuse")
                spoken = _sanitize_spoken(again)
                return {
                    "final": spoken,
                    "spoken": spoken,
                    "approved": False,
                    "escalate": esc2,
                    "providers_used": providers,
                    "steps": steps,
                }
            spoken = condense_for_speech(final) if state.get("want_spoken") else _sanitize_spoken(final)

    return {
        "final": final,
        "spoken": spoken,
        "approved": True,
        "escalate": False,
        "providers_used": providers,
        "steps": steps,
    }


_SENTENCE_END = re.compile(r"(?<=[.!?…])\s+")


def condense_for_speech(text: str, *, max_chars: int = 480, min_sentences: int = 2) -> str:
    """Version orale : phrases entières du texte complet, jusqu'à ~480 caractères.

    Garde l'ordre et la lettre du texte (montants, codes USSD), donc aucun
    risque d'invention ; s'arrête entre deux phrases, jamais au milieu.
    """
    clean = _sanitize_spoken(text)
    if len(clean) <= max_chars:
        return clean
    out: list[str] = []
    total = 0
    for sentence in _SENTENCE_END.split(clean):
        sentence = sentence.strip()
        if not sentence:
            continue
        if out and len(out) >= min_sentences and total + len(sentence) + 1 > max_chars:
            break
        out.append(sentence)
        total += len(sentence) + 1
    return " ".join(out) if out else clean


def _sanitize_text(text: str) -> str:
    """Nettoyage du texte affiché : markdown retiré, codes USSD préservés, sans coupure."""
    return _sanitize_spoken(text, cap=None)


def _sanitize_spoken(text: str, cap: int | None = 900) -> str:
    # Préserver les codes USSD (*555#, *222*3*1#) avant de retirer le markdown.
    ussd = re.findall(r"\*\d[\d*]*#", text)
    held: dict[str, str] = {}
    for i, code in enumerate(ussd):
        token = f"«USSD{i}»"
        held[token] = code
        text = text.replace(code, token)
    text = re.sub(r"[#*_`>|]+", "", text)
    for token, code in held.items():
        text = text.replace(token, code)
    text = re.sub(r"https?://\S+", "", text)
    text = re.sub(r"\n+", " ", text)
    text = re.sub(r"\s{2,}", " ", text).strip()
    if cap and len(text) > cap:
        text = text[: cap - 20].rsplit(" ", 1)[0] + "."
    return text


def _route_after_understand(state: AgentState) -> str:
    if (state.get("request_kind") or "") == "conversational":
        return "draft"
    return "retrieve"


def _route_after_retrieve(state: AgentState) -> str:
    return "clarify" if state.get("clarify") else "draft"


def build_graph():
    g = StateGraph(AgentState)
    g.add_node("understand", node_understand)
    g.add_node("retrieve", node_retrieve)
    g.add_node("clarify", node_clarify)
    g.add_node("draft", node_draft)
    g.add_node("critique", node_critique)
    g.add_node("reformulate", node_reformulate)
    g.set_entry_point("understand")
    g.add_conditional_edges(
        "understand",
        _route_after_understand,
        {"retrieve": "retrieve", "draft": "draft"},
    )
    g.add_conditional_edges(
        "retrieve",
        _route_after_retrieve,
        {"clarify": "clarify", "draft": "draft"},
    )
    g.add_edge("clarify", END)
    g.add_edge("draft", "critique")
    g.add_edge("critique", "reformulate")
    g.add_edge("reformulate", END)
    return g.compile()


_GRAPH = None


def get_graph():
    global _GRAPH
    if _GRAPH is None:
        _GRAPH = build_graph()
    return _GRAPH


def run_agent(
    query: str,
    language: str = "fr",
    *,
    history: str = "",
    account_context: str = "",
    request_kind: str = "",
    nlu_plan: str = "",
    nlu_reason: str = "",
    corpus_intent: str = "",
    want_spoken: bool = False,
) -> dict[str, Any]:
    begin_turn()
    try:
        graph = get_graph()
        initial: AgentState = {
            "query": query,
            "language": language,
            "history": history,
            "account_context": account_context,
            "request_kind": request_kind,
            "nlu_plan": nlu_plan,
            "nlu_reason": nlu_reason,
            "corpus_intent": corpus_intent,
            "want_spoken": want_spoken,
            "steps": [],
            "providers_used": [],
            "sources": [],
            "top_score": 0.0,
            "hit_count": 0,
        }
        out = graph.invoke(initial)
        final = out.get("final") or out.get("spoken") or out.get("draft") or ""
        return {
            "message": final,
            "spoken": out.get("spoken") or final,
            "sources": out.get("sources") or [],
            "engine": out.get("engine") or "langgraph-react",
            "approved": out.get("approved", True),
            "critique": out.get("critique") or "",
            "steps": out.get("steps") or [],
            "providers_used": out.get("providers_used") or [],
            "escalate": bool(out.get("escalate")),
            "top_score": float(out.get("top_score") or 0),
            "canned_doc_id": out.get("fang_canned_doc_id") or "",
        }
    finally:
        end_turn()
