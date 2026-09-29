"""Canal téléphone (appel vocal) : logique pure, sans dépendance LiveKit.

Le worker `app.telephony_livekit` branche ces helpers sur une salle LiveKit
reliée à un trunk SIP. Tout ce qui est testable sans réseau vit ici :
consignes spécifiques à l'appel, rattachement de l'appelant à un compte démo,
corps des outils exposés au modèle (RAG, opération Money, réclamation).
"""

from __future__ import annotations

import logging
import os
import re
import uuid
from typing import Any

from app import intents as account_intents
from app import mock_accounts as accounts
from app import money_tools
from app import poc_metrics
from app import socle
from app import ticket_tools
from app.knowledge import Doc, search
from app.language import detect_language
from app.live_ws import _knowledge_block, _normalize_live_lang, _system_instruction, _wallet_snippet_for_live
from app.nlu import classify_request

logger = logging.getLogger(__name__)

# Sujets chargés au décroché : identiques au mode Live navigateur.
OPENING_QUERIES: tuple[str, ...] = (
    "assistance forfait moov",
    "moov money",
    "recharge crédit",
    "réseau couverture",
    "contact support",
)

_GABON_PREFIX = "241"
_NON_DIGIT = re.compile(r"\D+")


def phone_addendum(language: str) -> str:
    """Consignes propres à l'appel : pas d'écran, pas d'application, pas de PIN."""
    if language == "en":
        return (
            "CHANNEL: this is a phone call. The caller has no screen in front of them: "
            "never mention a display, a button or the app. For a Moov Money operation, "
            "describe the steps and invite them to dial star five five five hash after the call. "
            "Never ask for the PIN, even partially. Speak slowly, one idea per sentence, "
            "and check that the caller has understood before moving on. "
            "If the line is noisy or the request is unclear, ask them to repeat once."
        )
    return (
        "CANAL : ceci est un appel téléphonique. Le client n'a pas d'écran sous les yeux : "
        "ne mentionne jamais un affichage, un bouton ni l'application. Pour une opération "
        "Moov Money, décris les étapes et invite à composer étoile cinq cinq cinq dièse "
        "après l'appel. Ne demande jamais le PIN, même en partie. Parle lentement, une idée "
        "par phrase, et vérifie que le client a compris avant de poursuivre. "
        "Si la ligne est bruyante ou la demande peu claire, fais répéter une fois."
    )


def national_number(raw: str | None) -> str | None:
    """Ramène un numéro E.164 gabonais au format local (06XXXXXX).

    Retourne None pour un numéro étranger ou vide : aucun rattachement à un
    compte démo ne doit être tenté sur un indicatif inconnu.
    """
    digits = _NON_DIGIT.sub("", raw or "")
    if not digits:
        return None
    if digits.startswith("00"):
        digits = digits[2:]
    if digits.startswith(_GABON_PREFIX) and len(digits) > len(_GABON_PREFIX):
        local = digits[len(_GABON_PREFIX):]
        return local if local.startswith("0") else "0" + local
    if digits.startswith("0") and len(digits) in (8, 9):
        return digits
    return None


def caller_user_id(phone: str | None) -> str | None:
    """Compte démo lié à l'appelant.

    Priorité au numéro appelant s'il correspond à un compte sandbox, puis à
    `TELEPHONY_DEMO_USER_ID` pour les démonstrations depuis un numéro étranger.
    """
    local = national_number(phone)
    if local:
        resolved = accounts.resolve_account_id(local)
        if resolved:
            return resolved
    fallback = (os.getenv("TELEPHONY_DEMO_USER_ID") or "").strip()
    if fallback:
        return accounts.resolve_account_id(fallback) or fallback
    return None


def call_language() -> str:
    return _normalize_live_lang(os.getenv("TELEPHONY_LANGUAGE") or "fr")


def _search_block(queries: tuple[str, ...] | list[str], language: str, limit: int) -> str:
    hits: list[tuple[Doc, float]] = []
    seen: set[str] = set()
    for q in queries:
        try:
            batch = search(q, language, limit)
        except Exception:  # noqa: BLE001
            logger.debug("Recherche corpus en échec pour %r", q, exc_info=True)
            continue
        for doc, score in batch:
            if doc.title in seen:
                continue
            seen.add(doc.title)
            hits.append((doc, score))
    if not hits:
        return ""
    return _knowledge_block(hits[:8], language)


def opening_knowledge(language: str) -> str:
    return _search_block(OPENING_QUERIES, language, limit=2)


def call_instructions(language: str, user_id: str | None) -> str:
    """Prompt système complet du canal téléphone."""
    base = _system_instruction(
        language,
        opening_knowledge(language),
        wallet_snippet=_wallet_snippet_for_live(user_id, language),
    )
    return f"{base}\n\n{phone_addendum(language)}"


def greeting_instruction(language: str) -> str:
    if language == "en":
        return (
            "Greet the caller as Ayem, the Moov Money assistant, in one short sentence, "
            "then ask how you can help."
        )
    return (
        "Salue le client en une phrase courte en te présentant comme Ayem, "
        "l'assistante Moov Money, puis demande comment tu peux l'aider."
    )


# --- Corps des outils exposés au modèle -------------------------------------

def knowledge_lookup(question: str, language: str) -> str:
    """RAG hiérarchique sur une question du client."""
    q = (question or "").strip()
    if not q:
        return ""
    detected = detect_language(q)
    out_lang = "fang" if detected == "fang" else language
    if classify_request(q).kind == "conversational":
        return ""
    return _search_block([q], out_lang, limit=3)


def money_check(request: str, user_id: str | None, language: str) -> str:
    """Prépare une opération Moov Money sans l'exécuter.

    Renvoie le message factuel à dire au client : proposition, solde ou
    refus motivé. Jamais d'exécution : la confirmation reste sur *555#.
    """
    text = (request or "").strip()
    if not text:
        return ""
    analysis = classify_request(text)
    if analysis.kind == "transaction":
        try:
            evt = money_tools.propose_from_live(text, user_id, language)
        except Exception:  # noqa: BLE001
            logger.debug("money_check en échec", exc_info=True)
            evt = None
        if evt and evt.get("message"):
            return str(evt["message"])
    intent = account_intents.classify(text)
    if intent in {"balance", "transactions", "pin"}:
        try:
            handled = account_intents.handle_intent(
                intent, user_id, language=language, utterance=text
            )
        except Exception:  # noqa: BLE001
            logger.debug("intent compte en échec", exc_info=True)
            handled = {}
        return str(handled.get("message") or "")
    return ""


def ticket_check(request: str, user_id: str | None, language: str) -> str:
    """Statut d'une réclamation ou prise en charge d'un problème."""
    text = (request or "").strip()
    if not text:
        return ""
    try:
        evt = ticket_tools.propose_from_live(text, user_id, language)
    except Exception:  # noqa: BLE001
        logger.debug("ticket_check en échec", exc_info=True)
        evt = None
    if not evt:
        return ""
    pending = evt.get("pendingAction") or {}
    if pending.get("kind") == "escalate":
        return open_case(
            user_id,
            reason=str(pending.get("reason") or "Demande conseiller"),
            summary=str(pending.get("summary") or text),
            language=language,
        )
    return str(evt.get("message") or "")


def open_case(user_id: str | None, *, reason: str, summary: str, language: str) -> str:
    """Ouvre la réclamation dans le socle (ou accusé local) et renvoie la phrase à dire.

    Même contrat que `POST /api/escalate` côté chat : référence du socle si le
    pont est configuré, sinon référence locale marquée non persistée.
    """
    account = accounts.get_account(user_id)
    created = None
    try:
        created = socle.create_ticket(
            customer_id=account["phone"] if account else "",
            reason=reason[:500],
            summary=f"[Appel téléphonique] {summary}"[:1200],
            category="telephony",
        )
    except Exception:  # noqa: BLE001
        logger.debug("escalade socle en échec", exc_info=True)
    if created:
        ref = str(created.get("reference") or created.get("id") or "")
        persisted = True
    else:
        ref = f"TKT-{uuid.uuid4().hex[:8].upper()}"
        persisted = False
    try:
        poc_metrics.record_escalate()
    except Exception:  # noqa: BLE001
        pass
    if language == "en":
        msg = f"Case opened, reference {ref}. An advisor will call back on this number."
        if not persisted:
            msg += " Note: the case is recorded locally only for this demo."
        return msg
    msg = f"Dossier ouvert, référence {ref}. Un conseiller rappellera sur ce numéro."
    if not persisted:
        msg += " Précision : le dossier est enregistré localement pour cette démonstration."
    return msg


# --- Repli et confort d'écoute --------------------------------------------

def _has(name: str) -> bool:
    return bool((os.getenv(name) or "").strip())


def fallback_plan() -> dict[str, list[str]]:
    """Fournisseurs de repli disponibles d'après les clés présentes (noms seulement).

    Ordre = priorité. Le worker construit les objets LiveKit correspondants.
    `realtime` : modèles conversationnels complets ; `stt`, `llm`, `tts` :
    pipeline découpé utilisé quand aucun modèle temps réel ne répond.
    """
    realtime: list[str] = []
    if _has("OPENAI_API_KEY") and not (os.getenv("TELEPHONY_DISABLE_OPENAI_REALTIME") or "").strip():
        realtime.append("openai")
    stt: list[str] = []
    if _has("GROQ_API_KEY"):
        stt.append("groq")
    if _has("OPENAI_API_KEY"):
        stt.append("openai")
    stt.append("livekit")  # LiveKit Inference : aucune clé tierce, facturé au projet LiveKit
    llm: list[str] = []
    for key, name in (
        ("GROQ_API_KEY", "groq"),
        ("CEREBRAS_API_KEY", "cerebras"),
        ("MISTRAL_API_KEY", "mistral"),
        ("OPENAI_API_KEY", "openai"),
    ):
        if _has(key):
            llm.append(name)
    llm.append("livekit")  # dernier recours : passerelle d'inférence LiveKit
    tts: list[str] = []
    if _has("ELEVENLABS_API_KEY") and _has("ELEVENLABS_VOICE_ID"):
        tts.append("elevenlabs")
    if _has("OPENAI_API_KEY"):
        tts.append("openai")
    tts.append("livekit")
    return {"realtime": realtime, "stt": stt, "llm": llm, "tts": tts}


def pipeline_available(plan: dict[str, list[str]] | None = None) -> bool:
    plan = plan or fallback_plan()
    return bool(plan["stt"] and plan["llm"] and plan["tts"])


def stall_seconds() -> float:
    """Silence toléré en état « réflexion » avant de considérer le modèle muet."""
    raw = (os.getenv("TELEPHONY_STALL_SECONDS") or "10").strip()
    try:
        return max(3.0, float(raw))
    except ValueError:
        return 10.0


def thinking_sound_config() -> dict[str, Any] | None:
    """Son joué pendant la réflexion : nom d'un clip LiveKit ou chemin de fichier.

    `TELEPHONY_THINKING_SOUND=none` désactive. Le son ne démarre qu'après
    `delay` secondes de réflexion pour ne pas s'entendre à chaque tour.
    """
    raw = (os.getenv("TELEPHONY_THINKING_SOUND") or "KEYBOARD_TYPING2").strip()
    if raw.lower() in {"none", "off", "0", "false"}:
        return None
    try:
        volume = min(1.0, max(0.05, float(os.getenv("TELEPHONY_THINKING_VOLUME") or "0.3")))
    except ValueError:
        volume = 0.3
    try:
        delay = max(0.0, float(os.getenv("TELEPHONY_THINKING_DELAY") or "0.6"))
    except ValueError:
        delay = 0.6
    return {"source": raw, "volume": volume, "delay": delay}


def resume_instruction(language: str, tier_label: str) -> str:
    """Consigne de reprise après bascule : s'excuser brièvement, reprendre le fil."""
    if language == "en":
        return (
            "The line was briefly interrupted. Apologise in one short sentence, "
            "then pick the conversation up where it was, using the history above. "
            "Do not repeat the greeting."
        )
    return (
        "La ligne a été brièvement interrompue. Excuse-toi en une phrase courte, "
        "puis reprends la conversation là où elle en était, d'après l'historique. "
        "Ne répète pas la salutation."
    )


def describe_call(attributes: dict[str, Any]) -> dict[str, str]:
    """Résumé loggable d'un appel SIP, sans exposer le numéro complet."""
    phone = str(attributes.get("sip.phoneNumber") or "")
    masked = f"…{phone[-4:]}" if len(phone) >= 4 else ("inconnu" if not phone else phone)
    return {
        "caller": masked,
        "trunk_number": str(attributes.get("sip.trunkPhoneNumber") or ""),
        "call_id": str(attributes.get("sip.callID") or ""),
        "trunk_id": str(attributes.get("sip.trunkID") or ""),
    }
