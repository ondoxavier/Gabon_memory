"""Statut de ticket : à la demande, et notification si le statut change."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.assistant import compose_chat  # noqa: E402
from app.intents import classify  # noqa: E402
from app import ticket_tools  # noqa: E402


JEAN = "user-jean-direl"


def setup_function() -> None:
    ticket_tools._SNAPSHOTS.clear()


def test_ticket_ref_is_status_not_escalate():
    assert classify("Statut du ticket MV-2026-10482") == "ticket_status"
    assert classify("Parler à un agent") == "escalate"
    assert classify("Je souhaite parler à un conseiller pour une réclamation") == "escalate"
    assert classify("Peux-tu créer un ticket ou bien adresser mon problème ?") == "escalate"


def test_ticket_status_by_reference():
    out = ticket_tools.handle_utterance("Statut du ticket MV-2026-10482", JEAN)
    assert out["engine"] == "ticket-status"
    assert "MV-2026-10482" in out["message"]
    assert "en cours" in out["message"].lower()


def test_ticket_status_by_problem():
    out = ticket_tools.handle_utterance("Où en est le traitement de mon transfert en attente ?", JEAN)
    assert out["engine"] == "ticket-status"
    assert "MV-2026-10482" in out["message"]


def test_ticket_status_latest_on_generic_ask():
    out = ticket_tools.handle_utterance("Statut de ma réclamation", JEAN)
    assert classify("Statut de ma réclamation") == "ticket_status"
    assert "MV-2026-10482" in out["message"]


def test_compose_chat_ticket_status():
    out = compose_chat(
        "Statut du ticket MV-2026-10482",
        conversation_id=None,
        user_id=JEAN,
        language_hint="auto",
        include_audio=False,
    )
    assert out.engine == "ticket-status"
    assert "MV-2026-10482" in out.message


def test_status_change_notice_is_silent_then_reports():
    assert ticket_tools.status_change_notice(JEAN) is None
    key = JEAN
    ticket_tools._SNAPSHOTS[key]["MV-2026-10482"] = "OPEN"
    notice = ticket_tools.status_change_notice(JEAN)
    assert notice
    assert "MV-2026-10482" in notice
    assert "en cours" in notice.lower()
