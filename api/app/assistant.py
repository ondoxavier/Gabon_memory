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
from app.agent_graph import caller_profile, run_agent
from app.nlu import classify_request
from app.deps import want_audio
from app import fang_demo, personas, safety
from app.canned_audio import render as render_recorded
from app.language_rules import is_literal_french, resolve_language, without_assistant_name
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
from app.security import DEFAULT_ROLE, Actor, has_wallet, normalize_role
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
# Remerciement seul en français ou en anglais (« Merci », « Merci Ayem ») : une
# clôture courte plutôt que la présentation complète.
THANKS_FR = "Je vous en prie. Avez-vous une autre question ?"
THANKS_EN = "You're welcome. Is there anything else I can help you with?"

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
    # Solde connu du front (socle Next) : l'API ne connaît pas les comptes de production.
    # Sert aux réponses enregistrées à variable ({solde}).
    balance: float | None = None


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
    # Personnage qui porte la réponse en langue natale (OBIANG, MOUSSAVOU) : l'UI affiche son avatar.
    persona: dict | None = None


def canned_values(user_id: str | None, balance: float | None = None) -> dict[str, str]:
    """Valeurs des variables des réponses enregistrées ({solde}…).

    Le solde vient du front quand il le fournit (comptes de production, inconnus
    de l'API), sinon du compte démo de l'API.
    """
    values: dict[str, str] = {}
    if balance is None:
        try:
            summary = mock_accounts.account_summary(user_id)
        except Exception:  # noqa: BLE001
            summary = None
        if summary and summary.get("balance") is not None:
            balance = float(summary["balance"])
    if balance is not None:
        values["solde"] = f"{int(balance):,}".replace(",", " ")
    return values


def _presentation_entry(language: str) -> fang_demo.FangEntry | None:
    """Fiche de présentation enregistrée du personnage de cette langue, si elle a son fichier."""
    persona = personas.for_language(language)
    audio_id = getattr(persona, "presentation_audio_id", "") if persona else ""
    if not audio_id:
        return None
    for entry in fang_demo.entries():
        if entry.audio_id == audio_id and fang_demo.recorded_wav(entry) is not None:
            return entry
    return None


def _presentation_reply(
    presentation: fang_demo.FangEntry,
    *,
    text: str,
    language: str,
    cid: str,
    user_id: str | None,
    include_audio: bool,
) -> ChatOut:
    """Présentation ENREGISTRÉE du personnage (OBIANG, MOUSSAVOU), texte et fichier.

    Sert la salutation seule comme l'accueil en langue natale : jamais AYEM en
    fang, jamais de synthèse quand le fichier existe (règles voix 1 et 2).
    """
    conv_store.append(cid, "user", text or "bonjour", language=language, user_id=user_id)
    conv_store.append(cid, "assistant", presentation.answer, language=language, user_id=user_id)
    audio, engine = _vernacular_audio(presentation, include_audio=include_audio)
    return _emit(ChatOut(
        message=presentation.answer,
        spoken=presentation.answer,
        conversationId=cid,
        language=language,
        detectedLanguage=language,
        persona=personas.as_payload(personas.for_language(language)),
        engine=engine,
        quickReplies=_quick_replies(language),
        mock=True,
        **audio,
    ))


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
                return wav_file_b64(wav), f"{entry.language}-cabine-wav"
            except OSError as exc:  # noqa: BLE001
                logger.warning("Prise de cabine illisible (%s), repli TTS: %s", wav, exc)
    audio = maybe_tts_b64(entry.answer, tts_language(entry.language), enabled=enabled)
    return audio, f"{entry.language}-demo-canned"


def _refusal_reply(
    verdict: "safety.Verdict",
    *,
    text: str,
    detected: str,
    cid: str,
    user_id: str | None,
    include_audio: bool,
) -> ChatOut:
    """Refus du catalogue fermé, sans appel au modèle.

    Français et anglais : AYEM (aucun personnage). Langue natale : comportement
    natif existant (formules validées autour du français), porté par le personnage
    de la langue ; aucune prise de refus n'existe en cabine, d'où la synthèse.
    """
    native = detected in VERNACULAR_LANGS
    out_lang = "fang" if detected == "fang" else ("en" if detected == "en" else "fr")
    reply = safety.refusal_message(detected if native else out_lang, verdict.reason)
    # Le journal de conversation garde une trace sans le contenu refusé.
    conv_store.append(cid, "user", "[demande refusée]", language=detected, user_id=user_id)
    conv_store.append(cid, "assistant", reply, language=detected, user_id=user_id)
    audio = maybe_tts_b64(reply, tts_language(out_lang), enabled=want_audio(include_audio))
    quick = _quick_replies(out_lang)
    return _emit(ChatOut(
        message=reply,
        spoken=reply,
        conversationId=cid,
        language=out_lang,
        detectedLanguage=detected,
        engine="safety-refused",
        approved=False,
        quickReplies=quick,
        persona=personas.as_payload(personas.for_language(detected)) if native else None,
        steps=[f"safety:{verdict.category}:{verdict.rule}"],
        **audio,
    ))


def compose_chat(
    text: str,
    *,
    conversation_id: str | None,
    user_id: str | None,
    language_hint: str,
    include_audio: bool,
    balance: float | None = None,
    role: str = DEFAULT_ROLE,
    phone: str = "",
) -> ChatOut:
    """Un tour de conversation pour l'acteur `user_id`, de rôle `role`.

    Le rôle vient toujours de l'acteur vérifié par le routeur (jeton), jamais du
    texte. Il ne change ni la langue ni la voix : les branches des réponses
    enregistrées (OBIANG, MOUSSAVOU) passent avant toute règle de rôle, et une
    question en langue natale n'est jamais soumise à la liste blanche des rôles
    (une réponse enregistrée n'exécute aucune opération). Il fixe en revanche le
    périmètre : seul un client a un portefeuille et lance une opération, sur la
    liste blanche de `intents.py`.

    `phone` : numéro porté par le jeton de l'acteur (comptes du socle) ; à défaut,
    celui du compte démo. Il sert aux contrôles (son propre numéro n'est pas celui
    d'autrui).
    """
    text = repair_spoken_text(text)
    role = normalize_role(role)
    # Portefeuille simulé : celui du client lui-même, aucun pour un conseiller ou
    # un administrateur (aucune donnée nominative hors du compte de l'acteur).
    wallet_id = user_id if has_wallet(role) else None
    if not has_wallet(role):
        balance = None

    canned_entry = fang_demo.match_entry(text)
    if canned_entry is not None and is_literal_french(text):
        # Règle voix 3 : « Je veux parler à Obiang », « Moussavou, bonjour » nomment
        # un personnage (clé de sa présentation) mais sont du français : AYEM répond.
        canned_entry = None
    if canned_entry is not None:
        canned = canned_entry.answer
        native = canned_entry.language
        cid = conv_store.ensure_owned(conversation_id, user_id)
        conv_store.append(cid, "user", text, language=native, user_id=user_id)
        conv_store.append(cid, "assistant", canned, language=native, user_id=user_id)
        audio, engine = _vernacular_audio(canned_entry, include_audio=include_audio)
        return _emit(ChatOut(
            message=canned,
            spoken=canned,
            conversationId=cid,
            # La langue vient de la fiche, pas d'une détection : c'est le corpus qui sait
            # dans quelle langue il répond (un déclencheur punu n'affiche pas « fang »).
            language=native,
            detectedLanguage=native,
            engine=engine,
            quickReplies=_quick_replies(native),
            mock=True,
            persona=personas.as_payload(personas.for_language(native)),
            **audio,
        ))

    preferred = None
    summary = mock_accounts.account_summary(wallet_id)
    if summary:
        preferred = summary.get("preferredLanguage")
    detected = detect_language(
        text,
        preferred=preferred or (language_hint if language_hint not in ("auto", "") else "fr"),
    )
    # Règle voix : l'indice du client ne fait ni parler AYEM en fang (français
    # littéral après un tour fang) ni taire OBIANG (question fang avec indice « fr »).
    detected = resolve_language(text, language_hint, detected)  # type: ignore[assignment]
    # Le nom de l'assistante ne dit rien de l'intention : « Mbolo Ayem » est une
    # salutation, « Merci Ayem » un remerciement, « Ayem » seul un appel.
    bare = without_assistant_name(text)

    cid = conv_store.ensure_owned(conversation_id, user_id)

    # Fang : réponses natives validées. Autres vernaculaires : cadre natal + français.
    if detected in VERNACULAR_LANGS:
        if detected == "fang" and is_thanks_only(bare):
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
                persona=personas.as_payload(personas.for_language(detected)),
                engine="vernacular-thanks",
                quickReplies=_quick_replies("fang"),
                mock=True,
                **audio,
            ))
        if is_greeting_only(bare):
            # Règle voix : une salutation seule reçoit la présentation ENREGISTRÉE du
            # personnage (« Mbolo » → OBIANG, « Marambura » → MOUSSAVOU), elle-même une
            # salutation, plutôt qu'un texte synthétisé ou muet.
            presentation = _presentation_entry(detected)
            if presentation is not None:
                return _presentation_reply(
                    presentation, text=text, language=detected, cid=cid,
                    user_id=user_id, include_audio=include_audio,
                )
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
                persona=personas.as_payload(personas.for_language(detected)),
                engine="vernacular-greeting",
                quickReplies=_quick_replies(out_lang),
                mock=True,
                **audio,
            ))

    # Porte d'entrée, AVANT tout modèle, intention de compte ou recherche : après la
    # résolution de langue et après les réponses enregistrées (OBIANG, MOUSSAVOU,
    # salutations natives), qui forment un ensemble fermé, par construction dans
    # le périmètre. La langue du refus est celle résolue (`resolve_language`).
    actor = Actor(
        id=user_id, role=role, phone=phone or (safety._account_phone(user_id) if user_id else "")
    )
    verdict = safety.check_input(
        text, channel="text", lang=detected if detected in VERNACULAR_LANGS else coerce_llm_language(detected),
        actor=actor, session=cid,
    )
    if verdict.blocked:
        return _refusal_reply(
            verdict, text=text, detected=detected, cid=cid, user_id=user_id,
            include_audio=include_audio,
        )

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
    if detected in VERNACULAR_LANGS:
        # Question en langue natale : la réponse est une fiche enregistrée (OBIANG,
        # MOUSSAVOU) qui n'exécute aucune opération. La liste blanche des rôles ne
        # s'y applique pas (un conseiller qui pose FQ-013 en fang reçoit OBIANG et
        # son fichier, pas un refus en français encadré). Hors client, aucune
        # intention de compte n'est lancée : aucun portefeuille dans cet espace.
        gate = "allow"
        if not has_wallet(role):
            intent = None
            analysis.handler = None
    else:
        gate = account_intents.role_gate(role, intent, kind=analysis.kind, text=text, language=detected)
    if gate == "inform":
        # Question générale d'un conseiller ou d'un administrateur (« comment
        # débloquer un PIN ? », brouillon de réponse sur un dossier de transfert) :
        # la base de connaissances répond, sans compte ni opération.
        intent = None
        analysis.handler = None
        if analysis.kind == "transaction":
            from app.nlu import _plans

            analysis.kind = "information"
            analysis.plan = _plans("information", None, analysis.corpus_intent)
    if intent or gate == "refuse":
        handled = (
            account_intents.handle_intent(
                intent, wallet_id, language=llm_lang, utterance=text, role=role
            )
            if gate == "allow"
            else account_intents.role_refusal(role, intent, llm_lang, kind=analysis.kind)
        )
        intent = intent or "role_refused"
        msg = frame_reply(handled["message"], detected)
        spoken = frame_reply(handled.get("spoken") or handled["message"], detected)
        msg, spoken = _with_ticket_notice(
            wallet_id, msg, spoken, skip=intent == "ticket_status"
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

    # « Ayem » seul (bare vide), « Merci Ayem », « Bonjour Ayem » : accueil ou
    # clôture, jugés sur le message sans le nom de l'assistante.
    thanks_only = bool(bare) and is_thanks_only(bare)
    if analysis.kind == "conversational" or not bare or thanks_only or re.fullmatch(
        r"(bonjour|salut|bonsoir|hello|hi|hey)\b.*", bare.lower()
    ):
        if detected in VERNACULAR_LANGS:
            # Règles voix 1 et 2 : jamais AYEM en langue natale. L'accueil est la
            # présentation enregistrée du personnage, comme pour la salutation seule.
            presentation = _presentation_entry(detected)
            if presentation is not None:
                return _presentation_reply(
                    presentation, text=text, language=detected, cid=cid,
                    user_id=user_id, include_audio=include_audio,
                )
        persona = None
        if detected == "fang":
            # Fichier de présentation absent : texte fang validé, porté par OBIANG
            # (la synthèse n'est qu'un filet), jamais par AYEM.
            reply = INTRO_FANG
            persona = personas.as_payload(personas.for_language("fang"))
        elif llm_lang == "en":
            reply = THANKS_EN if thanks_only else INTRO_EN
        else:
            reply = THANKS_FR if thanks_only else INTRO_FR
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
            persona=persona,
            **audio,
        ))

    hist = conv_store.history_prompt(cid, limit=10)
    if has_wallet(role):
        acct = mock_accounts.knowledge_block(wallet_id)
    else:
        acct = (
            "No personal wallet in this space."
            if llm_lang == "en"
            else "Aucun portefeuille personnel dans cet espace."
        )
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
        caller_profile=caller_profile(
            role, str((summary or {}).get("displayName") or ""), llm_lang
        ),
        conversation_id=cid,
        actor=actor,
    )
    fully_native = result.get("engine") in {
        "fang-canned",
        "clarify",
        "scope-refused",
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
    msg, spoken = _with_ticket_notice(wallet_id, msg, spoken)
    escalate = bool(result.get("escalate")) or bool(
        re.search(r"(?i)\b(222|conseiller|agent|escalad)\b", msg)
        and re.search(
            r"(?i)\b(impossible|bloqué|bloque|urgence|plainte|puk|pin verrouill|fiable)\b",
            text + " " + msg,
        )
    )
    if result.get("engine") in ("clarify", "scope-refused"):
        escalate = False
    if role != DEFAULT_ROLE:
        # Un conseiller ou un administrateur n'ouvre pas de dossier client pour lui-même.
        escalate = False
    steps = list(result.get("steps") or [])
    audio = None
    if result.get("engine") == "fang-canned" and want_audio(include_audio):
        # Lot 1 (data/cabine/lot1) : la réponse enregistrée en cabine prime sur la synthèse.
        # Les variables ({solde}…) sont prononcées avec la valeur du compte et recollées.
        audio = render_recorded(
            str(result.get("canned_doc_id") or ""), canned_values(wallet_id, balance), "fang"
        )
        if audio:
            steps.append("speak_" + audio["tts_engine"].replace("-", "_").replace("+", "_"))
            rendered = (audio.pop("text", "") or "").strip()
            if rendered and "+valeur" in audio["tts_engine"]:
                # Le texte affiché doit dire ce que l'audio dit (valeur incluse).
                msg = spoken = rendered
    conv_store.append(cid, "user", text, language=detected, user_id=user_id)
    conv_store.append(cid, "assistant", msg, language=detected, user_id=user_id)
    if audio is None:
        audio = maybe_tts_b64(
            spoken, tts_language(llm_lang), enabled=want_audio(include_audio)
        )
    offers = mock_accounts.list_offers(wallet_id)[:3]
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
        steps=steps,
        providers_used=result.get("providers_used") or [],
        # La réponse est cadrée dans la langue détectée (salutation, clôture) : le personnage la porte.
        persona=personas.as_payload(personas.for_language(detected)),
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
