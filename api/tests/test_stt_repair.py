"""Réparation de dictée Live (syllabes séparées)."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.assistant import compose_chat  # noqa: E402
from app.intents import classify  # noqa: E402
from app.stt_repair import repair_spoken_text  # noqa: E402


GARBLE = "peux-tu cré er un tic ket ou bi en att ra sser mon pro blème ? à rien ne réunit."


def test_repairs_live_syllable_splits():
    out = repair_spoken_text(GARBLE)
    assert "créer un ticket" in out
    assert "bien adresser" in out
    assert "problème" in out
    assert "cré er" not in out
    assert "tic ket" not in out
    assert "n'aboutit à rien" in out or "n’aboutit à rien" in out


def test_repair_keeps_ussd_and_fang():
    fang = "Ma koumou Pass Data *555*4#"
    assert repair_spoken_text(fang) == fang


def test_repair_is_idempotent_on_clean_french():
    clean = "Peux-tu créer un ticket ou bien adresser mon problème ?"
    assert repair_spoken_text(clean).rstrip(" ?") == clean.rstrip(" ?")


def test_garbled_ticket_request_is_handoff():
    repaired = repair_spoken_text(GARBLE)
    assert classify(repaired) == "escalate"


def test_compose_chat_takes_charge_without_refusal():
    out = compose_chat(
        GARBLE,
        conversation_id=None,
        user_id="user-jean-direl",
        language_hint="auto",
        include_audio=False,
    )
    assert out.engine == "account-escalate"
    assert out.escalateAuto is True
    assert "je m’en occupe" in out.message.lower() or "je m'en occupe" in out.message.lower()
    assert "je ne peux pas" not in out.message.lower()
    assert "composez le 222" not in out.message.lower()
