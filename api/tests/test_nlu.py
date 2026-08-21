"""NLU : distinguer transaction, information et conversation avant de répondre."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.assistant import compose_chat  # noqa: E402
from app.intents import classify  # noqa: E402
from app.money_tools import propose_from_live  # noqa: E402
from app.nlu import classify_request  # noqa: E402


JEAN = "user-jean-direl"


def test_how_to_send_is_information_not_money():
    analysis = classify_request("Comment envoyer de l’argent ?")
    assert analysis.kind == "information"
    assert analysis.handler != "money"
    assert classify("Comment envoyer de l’argent ?") != "money"


def test_how_to_send_to_parents_is_information():
    analysis = classify_request("Comment envoyer de l’argent à mes parents ?")
    assert analysis.kind == "information"
    assert classify("Comment envoyer de l’argent à mes parents ?") != "money"


def test_cashout_fees_are_information():
    analysis = classify_request("Quels sont les frais de retrait ?")
    assert analysis.kind == "information"
    assert analysis.handler != "money"
    assert classify("Quels sont les frais de retrait ?") != "money"


def test_transfer_fees_are_information():
    analysis = classify_request("Combien coûte un transfert de 20 000 F ?")
    assert analysis.kind == "information"
    assert classify("Combien coûte un transfert de 20 000 F ?") != "money"


def test_execute_transfer_is_transaction():
    analysis = classify_request("Envoie 5000 à papa")
    assert analysis.kind == "transaction"
    assert analysis.handler == "money"
    assert classify("Envoie 5000 à papa") == "money"


def test_want_to_send_without_amount_is_transaction():
    analysis = classify_request("Je veux envoyer de l’argent à mes parents")
    assert analysis.kind == "transaction"
    assert classify("Je veux envoyer de l’argent à mes parents") == "money"


def test_cash_out_execute_is_transaction():
    analysis = classify_request("Retrait 20000 agent Moov M001")
    assert analysis.kind == "transaction"
    assert classify("Retrait 20000 agent Moov M001") == "money"


def test_greeting_is_conversational():
    assert classify_request("Bonjour").kind == "conversational"
    assert classify_request("Ça va ?").kind == "conversational"
    assert classify("Bonjour") is None


def test_agent_handoff_not_cash_out():
    assert classify("Parler à un agent") == "escalate"
    assert classify_request("Parler à un agent").handler == "escalate"


def test_compose_chat_fees_do_not_open_ussd():
    out = compose_chat(
        "Quels sont les frais de retrait ?",
        conversation_id=None,
        user_id=JEAN,
        language_hint="auto",
        include_audio=False,
    )
    assert out.pendingAction is None
    assert not (out.engine or "").startswith("money")
    assert any(s.startswith("nlu:information") for s in (out.steps or []))


def test_compose_chat_how_to_does_not_open_ussd():
    out = compose_chat(
        "Comment transférer de l’argent avec Moov Money ?",
        conversation_id=None,
        user_id=JEAN,
        language_hint="auto",
        include_audio=False,
    )
    assert out.pendingAction is None
    assert not (out.engine or "").startswith("money")


def test_live_propose_ignores_information():
    assert propose_from_live("Quels sont les frais de retrait ?", JEAN) is None
    assert propose_from_live("Comment envoyer de l’argent ?", JEAN) is None
    assert propose_from_live("Envoie 5000 à papa", JEAN) is not None
