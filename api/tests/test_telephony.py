"""Canal téléphone : helpers purs du worker LiveKit (sans réseau ni SIP)."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest  # noqa: E402

from app import telephony  # noqa: E402
from app.knowledge import reload_docs  # noqa: E402

JEAN = "user-jean-direl"


@pytest.fixture(scope="module", autouse=True)
def _corpus():
    reload_docs()


def test_national_number_gabon_and_foreign():
    assert telephony.national_number("+24106123456") == "06123456"
    assert telephony.national_number("0024106123456") == "06123456"
    assert telephony.national_number("06123456") == "06123456"
    # Numéro étranger : jamais rattaché à un compte sandbox.
    assert telephony.national_number("+33758319388") is None
    assert telephony.national_number("") is None


def test_caller_user_id_prefers_sandbox_number(monkeypatch):
    monkeypatch.delenv("TELEPHONY_DEMO_USER_ID", raising=False)
    assert telephony.caller_user_id("+24106123456") == JEAN
    assert telephony.caller_user_id("+33758319388") is None


def test_caller_user_id_demo_fallback(monkeypatch):
    monkeypatch.setenv("TELEPHONY_DEMO_USER_ID", "06123456")
    assert telephony.caller_user_id("+33758319388") == JEAN


def test_call_instructions_carry_phone_addendum():
    fr = telephony.call_instructions("fr", None)
    assert "appel téléphonique" in fr
    assert "PIN" in fr
    assert "portefeuille démo" in fr.lower()
    en = telephony.call_instructions("en", JEAN)
    assert "phone call" in en
    assert "Jean Direl" in en


def test_knowledge_lookup_grounded_on_corpus():
    block = telephony.knowledge_lookup("quels sont les frais de retrait ?", "fr")
    assert "DOCUMENTATION_MOOV" in block
    assert "retrait" in block.lower()
    assert telephony.knowledge_lookup("", "fr") == ""


def test_money_check_balance_and_no_execution():
    msg = telephony.money_check("quel est mon solde", JEAN, "fr")
    assert "solde" in msg.lower()
    assert "FCFA" in msg
    # Une question « comment » n'est pas une opération.
    assert telephony.money_check("comment faire un retrait", JEAN, "fr") == ""


def test_ticket_check_status():
    msg = telephony.ticket_check("où en est ma réclamation", JEAN, "fr")
    assert "MV-2026" in msg


def test_ticket_check_handoff_opens_local_case(monkeypatch):
    monkeypatch.delenv("SOCLE_API_URL", raising=False)
    monkeypatch.delenv("SOCLE_SERVICE_KEY", raising=False)
    msg = telephony.ticket_check("je veux parler à un conseiller, j'ai un problème", JEAN, "fr")
    assert msg.startswith("Dossier ouvert, référence TKT-")
    assert "localement" in msg


def test_describe_call_masks_number():
    out = telephony.describe_call({"sip.phoneNumber": "+33758319388", "sip.callID": "x1"})
    assert out["caller"] == "…9388"
    assert "+33758319388" not in str(out)


def test_fallback_plan_from_keys(monkeypatch):
    for k in ("OPENAI_API_KEY", "GROQ_API_KEY", "CEREBRAS_API_KEY", "MISTRAL_API_KEY",
              "ELEVENLABS_API_KEY", "ELEVENLABS_VOICE_ID"):
        monkeypatch.delenv(k, raising=False)
    plan = telephony.fallback_plan()
    assert plan["realtime"] == []
    assert plan["stt"] == ["livekit"] and plan["tts"] == ["livekit"]
    assert plan["llm"] == ["livekit"]  # dernier recours sans clé tierce
    assert telephony.pipeline_available(plan)
    monkeypatch.setenv("GROQ_API_KEY", "x")
    monkeypatch.setenv("ELEVENLABS_API_KEY", "x")
    monkeypatch.setenv("ELEVENLABS_VOICE_ID", "v")
    plan = telephony.fallback_plan()
    assert plan["stt"][0] == "groq" and plan["llm"][:1] == ["groq"] and plan["tts"][0] == "elevenlabs"
    assert telephony.pipeline_available(plan)
    monkeypatch.setenv("OPENAI_API_KEY", "x")
    assert telephony.fallback_plan()["realtime"] == ["openai"]


def test_thinking_sound_and_stall(monkeypatch):
    monkeypatch.delenv("TELEPHONY_THINKING_SOUND", raising=False)
    cfg = telephony.thinking_sound_config()
    assert cfg and cfg["source"] == "KEYBOARD_TYPING2" and 0 < cfg["volume"] <= 1 and cfg["delay"] > 0
    monkeypatch.setenv("TELEPHONY_THINKING_SOUND", "none")
    assert telephony.thinking_sound_config() is None
    monkeypatch.setenv("TELEPHONY_STALL_SECONDS", "1")
    assert telephony.stall_seconds() == 3.0  # plancher
    monkeypatch.setenv("TELEPHONY_STALL_SECONDS", "abc")
    assert telephony.stall_seconds() == 10.0


def test_resume_instruction_mentions_history():
    assert "historique" in telephony.resume_instruction("fr", "pipeline")
    assert "history" in telephony.resume_instruction("en", "pipeline")
