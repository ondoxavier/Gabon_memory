"""Statut des réclamations sandbox — à la demande, et si le statut change."""

from __future__ import annotations

import re
import threading
import time
from typing import Any

from app import mock_accounts as accounts
from app import socle
from app.language import frame_reply

STATUS_LABELS = {
    "OPEN": "ouverte",
    "IN_PROGRESS": "en cours de traitement",
    "WAITING_CUSTOMER": "en attente de votre réponse",
    "RESOLVED": "résolue",
    "CLOSED": "clôturée",
}

STATUS_LABELS_EN = {
    "OPEN": "open",
    "IN_PROGRESS": "in progress",
    "WAITING_CUSTOMER": "waiting for your reply",
    "RESOLVED": "resolved",
    "CLOSED": "closed",
}

_REF = re.compile(r"\bMV-\d{4}-\d{4,6}\b", re.I)
_STATUS = re.compile(
    r"(?i)\b(statut|suivi|avancement|traitement|où en est|ou en est|où en es|status)\b",
)
_TICKET = re.compile(
    r"(?i)\b(ticket|réclamation|reclamation|plainte|dossier|incident)\b",
)
_MINE = re.compile(
    r"(?i)\b(mon ticket|ma réclamation|ma reclamation|ma plainte|mon dossier)\b",
)
_PROBLEM = re.compile(
    r"(?i)\b(problème|probleme|transfert en attente|pin verrouill|code pin)\b",
)
_HANDOFF = re.compile(
    r"(?i)("
    r"cr[ée]er un ticket|ouvrir un ticket|ouvrir (une |un )?(r[ée]clamation|dossier)|"
    r"d[ée]poser une (plainte|r[ée]clamation)|"
    r"adresser (mon |le |ma |la )?(probl[eè]me|plainte|r[ée]clamation)|"
    r"transmettre (mon |le )?(probl[eè]me|dossier)|"
    r"\b(agent|conseiller|humain|op[ée]rateur)\b|"
    r"parler (à|a) (un )?(agent|quelqu)|escalade"
    r")",
)

_SNAPSHOTS: dict[str, dict[str, str]] = {}

# Lecture du socle (contrat C5) : un tour lit les dossiers deux ou trois fois
# (suivi, changement de statut) ; un cache court évite autant d'appels réseau.
_SOCLE_TTL_SECONDS = 20.0
_SOCLE_CACHE: dict[str, tuple[float, list[dict[str, Any]]]] = {}
_SOCLE_LOCK = threading.Lock()


def _from_socle(row: dict[str, Any]) -> dict[str, Any]:
    """Dossier du socle ramené à la forme du jeu de démonstration."""
    reply = row.get("lastAgentReply") or {}
    return {
        "reference": str(row.get("reference") or ""),
        "category": str(row.get("category") or ""),
        "description": "",
        "summary": str(row.get("category") or ""),
        "status": str(row.get("status") or "OPEN"),
        "updatedAt": str(row.get("updatedAt") or ""),
        "lastNote": str(reply.get("text") or ""),
    }


def list_tickets(user_id: str | None) -> list[dict[str, Any]]:
    """Dossiers de l'acteur : socle si le pont est configuré, sinon démonstration.

    Le socle désigne le client par son identifiant (ou son numéro). S'il ne
    répond pas, le jeu de démonstration reste la référence, comme sans pont.
    """
    if not user_id:
        return []
    if socle.configured():
        now = time.monotonic()
        with _SOCLE_LOCK:
            cached = _SOCLE_CACHE.get(user_id)
        if cached and now - cached[0] < _SOCLE_TTL_SECONDS:
            return list(cached[1])
        rows = socle.list_tickets(user_id)
        if rows is not None:
            tickets = [_from_socle(row) for row in rows]
            with _SOCLE_LOCK:
                _SOCLE_CACHE[user_id] = (now, tickets)
            return list(tickets)
    return accounts.list_tickets(user_id)


def looks_like_handoff(text: str) -> bool:
    """Demande qu’Ayem prenne le relais (ticket / conseiller), pas un suivi."""
    t = text or ""
    if looks_like_status_query(t):
        return False
    return bool(_HANDOFF.search(t))


def looks_like_status_query(text: str) -> bool:
    t = text or ""
    if _REF.search(t):
        return True
    if _STATUS.search(t) and (_TICKET.search(t) or _PROBLEM.search(t)):
        return True
    if _MINE.search(t):
        return True
    return False


def _labels(language: str) -> dict[str, str]:
    return STATUS_LABELS_EN if language == "en" else STATUS_LABELS


def _snapshot_key(user_id: str | None) -> str:
    # Compte démo, ou identifiant du socle quand le pont est configuré.
    return accounts.resolve_account_id(user_id) or (str(user_id) if user_id and socle.configured() else "")


def remember_snapshot(user_id: str | None) -> None:
    key = _snapshot_key(user_id)
    if not key:
        return
    _SNAPSHOTS[key] = {
        str(ticket.get("reference") or ""): str(ticket.get("status") or "")
        for ticket in list_tickets(user_id)
        if ticket.get("reference")
    }


def status_change_notice(user_id: str | None, language: str = "fr") -> str | None:
    """Premier appel silencieux. Ensuite, signale chaque changement de statut."""
    key = _snapshot_key(user_id)
    if not key:
        return None
    current = {
        str(ticket.get("reference") or ""): str(ticket.get("status") or "")
        for ticket in list_tickets(user_id)
        if ticket.get("reference")
    }
    previous = _SNAPSHOTS.get(key)
    _SNAPSHOTS[key] = current
    if previous is None:
        return None
    labels = _labels(language)
    lines: list[str] = []
    for ref, status in current.items():
        old = previous.get(ref)
        if old and old != status:
            if language == "en":
                lines.append(
                    f"Ticket {ref} is now {labels.get(status, status)} (was {labels.get(old, old)})."
                )
            else:
                lines.append(
                    f"Votre réclamation {ref} est maintenant {labels.get(status, status)} "
                    f"(précédemment {labels.get(old, old)})."
                )
    if not lines:
        return None
    return " ".join(lines)


def find_ticket(user_id: str | None, text: str) -> dict[str, Any] | None:
    tickets = list_tickets(user_id)
    if not tickets:
        return None
    ref_match = _REF.search(text or "")
    if ref_match:
        needle = ref_match.group(0).upper()
        for ticket in tickets:
            if str(ticket.get("reference") or "").upper() == needle:
                return ticket
        return None
    blob_query = (text or "").lower()
    scored: list[tuple[int, dict[str, Any]]] = []
    keywords = (
        "transfert",
        "pin",
        "code",
        "attente",
        "facture",
        "retrait",
        "électricité",
        "electricite",
    )
    for ticket in tickets:
        hay = " ".join(
            str(ticket.get(key) or "")
            for key in ("category", "description", "summary")
        ).lower()
        hits = sum(1 for word in keywords if word in blob_query and word in hay)
        if hits:
            scored.append((hits, ticket))
    if scored:
        scored.sort(key=lambda row: -row[0])
        return scored[0][1]
    if looks_like_status_query(text or ""):
        return tickets[0]
    return None


def format_ticket(ticket: dict[str, Any], language: str = "fr") -> str:
    labels = _labels(language)
    status = str(ticket.get("status") or "OPEN")
    label = labels.get(status, status)
    ref = ticket.get("reference") or ""
    summary = ticket.get("summary") or ticket.get("description") or ""
    note = ticket.get("lastNote") or ""
    if language == "en":
        msg = f"Ticket {ref} is {label}."
        if summary:
            msg += f" Subject: {summary}"
        if note:
            msg += f" Latest update: {note}"
        return msg
    msg = f"Votre réclamation {ref} est {label}."
    if summary:
        msg += f" Objet : {summary}"
    if note:
        msg += f" Dernière mise à jour : {note}"
    return msg


def handle_utterance(
    text: str,
    user_id: str | None,
    language: str = "fr",
) -> dict[str, Any]:
    remember_snapshot(user_id)
    tickets = list_tickets(user_id)
    if not tickets:
        real = socle.configured()
        if language == "en":
            msg = "I don’t see a support ticket on your account yet." if real else "I don’t see a support ticket on this demo account yet."
        else:
            msg = (
                "Je ne trouve pas de réclamation sur votre compte pour le moment."
                if real
                else "Je ne trouve pas de réclamation sur ce compte démo pour le moment."
            )
        return {
            "message": msg,
            "spoken": msg,
            "escalate": False,
            "escalateReason": "",
            "quickReplies": (
                ["Talk to an agent", "My balance"]
                if language == "en"
                else ["Parler à un agent", "Mon solde"]
            ),
            "cards": [],
            "engine": "ticket-none",
        }

    ticket = find_ticket(user_id, text or "")
    if not ticket:
        refs = ", ".join(str(row.get("reference") or "") for row in tickets[:3])
        if language == "en":
            msg = f"I couldn’t match that ticket. Your open cases: {refs}."
        else:
            msg = f"Je ne reconnais pas ce ticket. Vos dossiers : {refs}."
        return {
            "message": msg,
            "spoken": msg,
            "escalate": False,
            "escalateReason": "",
            "quickReplies": [str(tickets[0].get("reference") or ""), "Parler à un agent"],
            "cards": [],
            "engine": "ticket-unknown",
        }

    msg = format_ticket(ticket, language=language)
    status = str(ticket.get("status") or "")
    return {
        "message": msg,
        "spoken": msg,
        "escalate": False,
        "escalateReason": "",
        "quickReplies": (
            ["Talk to an agent", "My balance"]
            if language == "en"
            else ["Parler à un agent", "Mon solde", "Mes transactions"]
        ),
        "cards": [
            {
                "type": "ticket",
                "title": ticket.get("reference") or "Réclamation",
                "text": STATUS_LABELS.get(status, status),
                "meta": ticket.get("summary") or ticket.get("description") or "",
                "color": "blue",
            }
        ],
        "engine": "ticket-status",
    }


def propose_from_live(text: str, user_id: str | None, language: str = "fr") -> dict[str, Any] | None:
    from app.stt_repair import repair_spoken_text

    utterance = repair_spoken_text(text or "")
    if looks_like_status_query(utterance):
        out = handle_utterance(utterance, user_id, language=language)
        message = out.get("message") or ""
        if language in {"fang", "punu", "bakota", "myene"}:
            message = frame_reply(message, language)
        return {"type": "pending_action", "pendingAction": None, "message": message}
    if looks_like_handoff(utterance):
        reason = (
            "The customer asked Ayem to open a case."
            if language == "en"
            else "Le client demande qu’Ayem prenne en charge et ouvre un dossier."
        )
        return {
            "type": "pending_action",
            "pendingAction": {
                "kind": "escalate",
                "auto": True,
                "reason": reason,
                "summary": utterance[:800],
            },
            "message": "",
        }
    return None
