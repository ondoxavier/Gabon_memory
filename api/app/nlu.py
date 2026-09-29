"""Classification d’acte de dialogue — avant toute réponse.

Trois kinds (CDC : pas un NLU 200 intents) :

- ``transaction`` : exécuter une opération sandbox (envoi, retrait, facture, airtime)
- ``information`` : savoir (frais, comment faire, solde, FAQ)
- ``conversational`` : salutation, remerciement, petit-talk

Le handler (money, balance, escalate, …) est un routage interne, pas un 4ᵉ kind.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Literal

from app.knowledge import route_intents
from app.language import is_greeting_only, is_thanks_only
from app import money_tools
from app import ticket_tools

RequestKind = Literal["transaction", "information", "conversational"]

_INFO_Q = re.compile(
    r"(?i)("
    r"^\s*(comment|how\s+(do|to|can)|what\s+(are|is)|quels?\s+sont|quel\s+est|"
    r"qu['’]est[- ]ce|c['’]est\s+quoi)"
    r"|\bcomment(?:\s+faire)?\b|\bhow\s+to\b|\bhow\s+do\s+i\b"
    r"|\bquels?\s+sont\b|\bquel\s+est\b|\bqu['’]est[- ]ce\b|\bc['’]est\s+quoi\b"
    r"|\bcombien\s+(co[uû]te|sont|est)\b|\bhow\s+much\s+(does|is|are)\b"
    r"|\bfrais\b|\btarifs?\b|\bgrille\b|\bproc[ée]dure\b|\bmarche\s+[àa]\s+suivre\b"
    r"|\bexplain\b|\bexpliqu"
    r")",
)

_WANT_OP = re.compile(
    r"(?i)\b(je\s+(veux|voudrais|souhaite)|j['’]aimerais|i\s+(want|would like)|"
    r"peux[- ]tu|pouvez[- ]vous)\b.{0,48}\b("
    r"envoy|transf[ée]r|retir|paye|payer|acheter|recharge|envoie"
    r")",
)

_IMPERATIVE_OP = re.compile(
    r"(?i)^\s*("
    r"envoie|envoyez|transf[eè]re|transferer|retirer|retrait|"
    r"paie|payer|ach[eè]te|recharge|send|transfer|withdraw"
    r")\b",
)

_CHITCHAT = re.compile(
    r"(?i)^\W*("
    r"[çc]a\s+va|comment\s+(vas[- ]tu|allez[- ]vous)|how\s+are\s+you|"
    r"tu\s+es\s+qui|c['’]est\s+qui\s+ayem|qui\s+es[- ]tu|who\s+are\s+you|"
    r"quel\s+est\s+ton\s+nom|comment\s+tu\s+t['’]appelles|what['’]?s\s+your\s+name|"
    r"tu\s+fais\s+quoi|what\s+can\s+you\s+do"
    r")\W*$",
)

_CONTACT = re.compile(
    r"(?i)\b(papa|p[eè]re|parents?|koumba|maman|m[eè]re|dad)\b",
)

_BAL = re.compile(
    r"(?i)\b(solde|balance|combien\s+(j['’.]?ai|il\s+me\s+reste)|"
    r"argent\s+(sur|disponible)|available)\b",
)
_TX = re.compile(
    r"(?i)\b(transaction|op[ée]rations?|operations?|historique\s+(des\s+)?paiements?|"
    r"mes\s+(achats|envois)|p[ée]riodicit[ée]|en\s+moyenne|moyenne|"
    r"fr[ée]quence)\b",
)
_PIN = re.compile(r"(?i)\b(pin|code secret|code moov money|mot de passe moov)\b")
_PUK = re.compile(
    r"(?i)\b(puk|sim\s+(bloqu|lock)|code puk|d[ée]bloquer\s+(la\s+)?sim)\b",
)
_OFFER = re.compile(
    r"(?i)\b(offre|forfaits?|pass data|pass internet|heures?\s+libert[ée]|"
    r"promo|promotion)\b",
)


@dataclass
class RequestAnalysis:
    kind: RequestKind
    handler: str | None = None
    corpus_intent: str = ""
    confidence: float = 0.5
    reasons: list[str] = field(default_factory=list)
    plan: list[str] = field(default_factory=list)

    def plan_text(self) -> str:
        return " | ".join(self.plan) if self.plan else self.kind

    def reason_text(self) -> str:
        return " ; ".join(self.reasons) if self.reasons else self.kind


def _has_execute_slots(text: str) -> bool:
    t = text or ""
    amount = money_tools._extract_amount(t)
    phone = money_tools._extract_phone(t)
    matricule = money_tools._extract_matricule(t)
    contact = bool(_CONTACT.search(t))
    agency = bool(money_tools._agency_query(t))
    return bool(amount or phone or matricule or contact or agency)


def _is_info_question(text: str) -> bool:
    return bool(_INFO_Q.search(text or ""))


def _plans(kind: RequestKind, handler: str | None, corpus: str) -> list[str]:
    topic = corpus or handler or kind
    if kind == "transaction":
        return [
            "Confirmer une opération sandbox (pas un simple renseignement)",
            "Extraire montant, destinataire ou matricule",
            "Proposer la confirmation *555# — jamais le PIN en chat",
        ]
    if kind == "conversational":
        return [
            "Répondre brièvement et cordialement",
            "Proposer l’aide Moov Money sans lancer d’opération",
        ]
    if handler == "balance":
        return [
            "Annoncer le solde simulé du compte démo, sans inventer de chiffre",
        ]
    if handler in {"escalate", "ticket_status"}:
        return [
            "Prendre en charge le dossier (ticket / conseiller), sans dire « je ne peux pas »",
        ]
    return [
        f"Sujet : {topic} — répondre depuis le corpus Moov Money",
        "Expliquer, citer frais ou procédure officiels",
        "Ne pas proposer *555# ni extraire de slots d’opération",
    ]


def classify_request(text: str) -> RequestAnalysis:
    """Classe l’énoncé avant tout handler / LLM."""
    t = (text or "").strip()
    reasons: list[str] = []
    handler: str | None = None
    kind: RequestKind = "information"
    confidence = 0.55
    corpus_intent = ""
    corpus_sensitive: bool | None = None

    if not t:
        return RequestAnalysis(
            kind="conversational",
            confidence=0.9,
            reasons=["énoncé vide"],
            plan=_plans("conversational", None, ""),
        )

    try:
        hits = route_intents(t, limit=2)
    except Exception:  # noqa: BLE001
        hits = []
    if hits:
        node, score = hits[0]
        corpus_intent = node.name
        corpus_sensitive = bool(node.transaction_sensitive)
        reasons.append(f"corpus:{node.name}({score:.2f})")

    info_q = _is_info_question(t)
    slots = _has_execute_slots(t)
    greeting = is_greeting_only(t) or is_thanks_only(t) or bool(_CHITCHAT.match(t))

    # « Comment vas-tu » matche aussi « comment … » : le petit-talk prime.
    if greeting and not slots:
        return RequestAnalysis(
            kind="conversational",
            confidence=0.95,
            corpus_intent=corpus_intent,
            reasons=["salutation ou petit-talk"],
            plan=_plans("conversational", None, corpus_intent),
        )

    # How-to / tarifs : jamais une opération, même si le verbe « envoyer » apparaît.
    if info_q:
        reasons.append("question d’information (comment / frais / tarif)")
        kind = "information"
        confidence = 0.9
        if ticket_tools.looks_like_status_query(t):
            handler = "ticket_status"
        elif _PUK.search(t):
            handler = "puk"
        elif _PIN.search(t) and not money_tools.looks_like_money(t):
            handler = "pin"
        elif _BAL.search(t) and not re.search(r"(?i)\bfrais|tarif|co[uû]t", t):
            handler = "balance"
        elif _TX.search(t) and not re.search(
            r"(?i)\bfrais|tarif|comment|plafond|limite|maximum|minimum|montant\s+max", t
        ):
            handler = "transactions"
        return RequestAnalysis(
            kind=kind,
            handler=handler,
            corpus_intent=corpus_intent,
            confidence=confidence,
            reasons=reasons,
            plan=_plans(kind, handler, corpus_intent),
        )

    if ticket_tools.looks_like_status_query(t):
        return RequestAnalysis(
            kind="information",
            handler="ticket_status",
            corpus_intent=corpus_intent,
            confidence=0.9,
            reasons=["suivi de ticket"],
            plan=_plans("information", "ticket_status", corpus_intent),
        )

    # Corpus non sensible (tarif_retrait, …) : information même avec le mot « retrait ».
    if corpus_sensitive is False and corpus_intent and not slots:
        reasons.append("intent corpus non transactionnel")
        if ticket_tools.looks_like_handoff(t):
            return RequestAnalysis(
                kind="information",
                handler="escalate",
                corpus_intent=corpus_intent,
                confidence=0.85,
                reasons=reasons + ["demande conseiller"],
                plan=_plans("information", "escalate", corpus_intent),
            )
        if _BAL.search(t):
            handler = "balance"
        elif _TX.search(t):
            handler = "transactions"
        return RequestAnalysis(
            kind="information",
            handler=handler,
            corpus_intent=corpus_intent,
            confidence=0.8,
            reasons=reasons,
            plan=_plans("information", handler, corpus_intent),
        )

    want_op = bool(_WANT_OP.search(t) or _IMPERATIVE_OP.search(t))
    money_like = bool(money_tools.looks_like_money(t) or money_tools.classify_money(t))

    # Opération : verbe d’action + slots, ou « je veux envoyer … », pas un renseignement.
    if (want_op or money_like) and (slots or want_op) and not info_q:
        # « Parler à un agent » ne doit pas être un retrait, mais
        # « retrait … agent Moov M001 » reste une opération.
        if ticket_tools.looks_like_handoff(t) and not (
            money_tools.looks_like_cash(t) or slots
        ):
            return RequestAnalysis(
                kind="information",
                handler="escalate",
                corpus_intent=corpus_intent,
                confidence=0.9,
                reasons=["demande conseiller"],
                plan=_plans("information", "escalate", corpus_intent),
            )
        reasons.append("acte d’opération (verbe + slots ou intention d’exécuter)")
        return RequestAnalysis(
            kind="transaction",
            handler="money",
            corpus_intent=corpus_intent,
            confidence=0.9 if slots else 0.75,
            reasons=reasons,
            plan=_plans("transaction", "money", corpus_intent),
        )

    if ticket_tools.looks_like_handoff(t):
        return RequestAnalysis(
            kind="information",
            handler="escalate",
            corpus_intent=corpus_intent,
            confidence=0.88,
            reasons=["demande conseiller"],
            plan=_plans("information", "escalate", corpus_intent),
        )

    if _PUK.search(t):
        handler = "puk"
    elif _PIN.search(t) and not money_like:
        handler = "pin"
    elif _BAL.search(t):
        handler = "balance"
    elif _TX.search(t):
        handler = "transactions"
    elif _OFFER.search(t):
        handler = "offers"

    if handler:
        reasons.append(f"handler compte:{handler}")
        return RequestAnalysis(
            kind="information",
            handler=handler,
            corpus_intent=corpus_intent,
            confidence=0.82,
            reasons=reasons,
            plan=_plans("information", handler, corpus_intent),
        )

    if greeting:
        return RequestAnalysis(
            kind="conversational",
            confidence=0.7,
            corpus_intent=corpus_intent,
            reasons=["conversation"],
            plan=_plans("conversational", None, corpus_intent),
        )

    reasons.append("défaut : demande d’information")
    return RequestAnalysis(
        kind="information",
        corpus_intent=corpus_intent,
        confidence=confidence,
        reasons=reasons,
        plan=_plans("information", None, corpus_intent),
    )


def protocol_prompt(language: str = "fr") -> str:
    """Consigne courte pour Live / draft : classer puis planifier puis répondre."""
    if language == "en":
        return (
            "PROTOCOL (before speaking): "
            "1) Classify the user turn as TRANSACTION (execute a send/cash-out/bill/airtime), "
            "INFORMATION (fees, how-to, balance, FAQ), or CONVERSATIONAL (greeting, thanks, small talk). "
            "2) Plan: collect slots, or cite official facts, or reply socially. "
            "3) Answer from that plan. A how-to or fees question is NEVER an operation — "
            "explain only, do not propose *555# unless they clearly ask to send, withdraw or pay an amount. "
            "Never ask for the PIN aloud. This protocol is internal: never write the steps, "
            "the classification or the plan; output the final answer only."
        )
    return (
        "PROTOCOLE (avant de parler) : "
        "1) Classe l’intention : TRANSACTION (exécuter un envoi/retrait/facture/recharge), "
        "INFORMATION (frais, comment faire, solde, FAQ) ou CONVERSATION (salut, merci, petit-talk). "
        "2) Planifie : slots à collecter, ou faits officiels à citer, ou réponse sociale. "
        "3) Réponds selon le plan. Une question « comment / quels frais / tarif » n’est JAMAIS "
        "une opération — explique seulement, ne propose pas *555# sauf demande claire d’envoyer, "
        "retirer ou payer un montant. Ne demande jamais le PIN à voix haute. "
        "Ce protocole est interne : n’écris jamais les étapes, la classification ni le plan ; "
        "donne uniquement la réponse finale."
    )


def steer_prefix(analysis: RequestAnalysis, language: str = "fr") -> str:
    """Préfixe injecté sur un tour texte Live pour figer le routage."""
    kind = analysis.kind
    plan = analysis.plan_text()
    if language == "en":
        label = {
            "transaction": "TRANSACTION — propose on-screen *555#, never ask for the PIN",
            "information": "INFORMATION — explain from knowledge, do not start an operation",
            "conversational": "CONVERSATIONAL — short social reply, offer Moov Money help",
        }[kind]
        return f"[Intent: {label}. Plan: {plan}]"
    label = {
        "transaction": "TRANSACTION — proposer *555# à l’écran, jamais le PIN",
        "information": "INFORMATION — expliquer depuis le corpus, ne pas lancer d’opération",
        "conversational": "CONVERSATION — réponse brève, proposer l’aide Moov Money",
    }[kind]
    return f"[Intention : {label}. Plan : {plan}]"
