"""Live : une question fang reconnue est servie par l'API, texte et audio humain, pas par le modèle."""

from __future__ import annotations

import base64
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import live_canned  # noqa: E402


def test_obiang_is_served_from_the_recorded_presentation():
    plan = live_canned.plan_for("Mbolo Obiang")
    assert plan is not None
    assert plan.language == "fang"
    assert plan.persona and plan.persona["id"] == "obiang"
    assert plan.engine == "fang-cabine-wav"
    assert plan.rate in (16000, 24000, 44100, 48000) and len(plan.pcm) > 16000


def test_demo_question_is_served_verbatim():
    plan = live_canned.plan_for("Mi bele be za be forfaits Heures Liberté ?")
    assert plan is not None
    assert plan.text.startswith("a Mouv Gabon")
    assert plan.engine == "fang-cabine-wav"


def test_moussavou_is_served_from_his_recorded_presentation():
    plan = live_canned.plan_for("Marambura Moussavou")
    assert plan is not None and plan.language == "punu"
    assert plan.persona and plan.persona["id"] == "moussavou"
    assert plan.engine == "punu-cabine-wav" and plan.pcm


@pytest.mark.parametrize("dit", ["Mbolwani Igondjo", "Mbolwani"])
def test_igondjo_is_served_from_his_recorded_presentation(dit):
    plan = live_canned.plan_for(dit)
    assert plan is not None and plan.language == "myene"
    assert plan.persona and plan.persona["id"] == "igondjo"
    assert plan.engine == "myene-cabine-wav" and plan.pcm
    assert plan.text.startswith("Mbolwani miè kokonè Igondjo.")


def test_naming_igondjo_in_french_is_left_to_the_model():
    assert live_canned.plan_for("Je veux parler à Igondjo") is None


def test_moussavou_has_text_and_persona_even_without_a_recording(monkeypatch):
    from app import fang_demo

    monkeypatch.setattr(fang_demo, "recorded_wav", lambda entry: None)
    monkeypatch.setattr(live_canned, "_tts_pcm", lambda text, language: (b"", 0, ""))
    plan = live_canned.plan_for("Mbolu Moussavou")
    assert plan is not None
    assert plan.language == "punu"
    assert plan.persona and plan.persona["id"] == "moussavou"
    assert "MOUSSAVOU" in plan.text
    assert plan.pcm == b""  # le client affichera le texte ; rien à jouer


def test_lot1_question_is_served_from_the_linguist_faq(monkeypatch):
    monkeypatch.setattr(live_canned, "_tts_pcm", lambda text, language: (b"\0\0" * 100, 16000, "fang-synth"))
    plan = live_canned.plan_for("Ye solde wué a ne tant yè", None)
    assert plan is not None
    assert plan.language == "fang"
    assert plan.persona and plan.persona["id"] == "obiang"
    assert plan.text
    assert plan.engine.startswith("fang-")


def test_french_and_english_leave_the_turn_to_the_model():
    assert live_canned.plan_for("Comment ouvrir un compte Moov Money ?") is None
    assert live_canned.plan_for("What is my balance?") is None
    assert live_canned.plan_for("") is None


def test_messages_replace_the_model_turn():
    plan = live_canned.LivePlan("fang", "Mbolo.", {"id": "obiang"}, b"\1\0" * 40_000, 16000, "fang-cabine-wav")
    msgs = live_canned.messages(plan)
    assert [m["type"] for m in msgs][:3] == ["language", "persona", "transcript"]
    assert msgs[-1] == {"type": "turn_complete"}
    audio = [m for m in msgs if m["type"] == "audio"]
    assert len(audio) == 3 and all(m["mime"] == "audio/pcm;rate=16000" for m in audio)
    assert sum(len(base64.b64decode(m["data"])) for m in audio) == 80_000


# --- Audio parlé : découpage et reconnaissance ------------------------------

import array  # noqa: E402
import math  # noqa: E402


def _tone(ms: int, amp: int = 4000, rate: int = 16000) -> bytes:
    n = rate * ms // 1000
    return array.array("h", [int(amp * math.sin(2 * math.pi * 220 * i / rate)) for i in range(n)]).tobytes()


def _silence(ms: int, rate: int = 16000) -> bytes:
    return b"\0\0" * (rate * ms // 1000)


def test_energy_vad_cuts_a_sentence_after_silence():
    vad = live_canned.EnergyVad(16000)
    out = None
    for _ in range(6):  # 600 ms de parole
        out = vad.feed(_tone(100))
        assert out is None
    for _ in range(6):  # 600 ms de silence : pas encore
        out = vad.feed(_silence(100))
        assert out is None
    out = vad.feed(_silence(100))  # 700 ms : phrase rendue
    assert out is not None and len(out) >= 2 * 16000 * 1.2
    assert vad.feed(_silence(100)) is None  # tampon vidé


def test_energy_vad_ignores_short_noise():
    vad = live_canned.EnergyVad(16000)
    vad.feed(_tone(200))
    for _ in range(8):
        assert vad.feed(_silence(100)) is None


def test_plan_for_audio_prefers_whisper_and_phonetics_over_the_audio_model(monkeypatch):
    """La phonétique répond en une seconde sans quota : le modèle audio n'est consulté qu'à défaut."""
    from app import audio_faq, voice

    calls: list[str] = []
    monkeypatch.setattr(audio_faq, "enabled", lambda: True)
    monkeypatch.setattr(audio_faq, "choose_faq", lambda wav, mime, lang: calls.append("audio_faq") or audio_faq.Choice("FQ-004", 0.95, "…"))
    monkeypatch.setattr(voice, "transcribe_audio", lambda wav, name, language: ("Balom mwaan ai agent, O Gabon.", "groq_whisper"))
    monkeypatch.setattr(live_canned, "_tts_pcm", lambda text, language: (b"\0\0" * 10, 16000, "fang-synth"))
    plan = live_canned.plan_for_audio(live_canned.pcm_to_wav(_tone(500)), None)
    assert plan is not None and plan.language == "fang" and plan.persona["id"] == "obiang"
    assert calls == []


def test_plan_for_audio_asks_the_audio_model_when_phonetics_cannot_decide(monkeypatch):
    from app import audio_faq, voice

    monkeypatch.setattr(audio_faq, "enabled", lambda: True)
    monkeypatch.setattr(audio_faq, "choose_faq", lambda wav, mime, lang: audio_faq.Choice("FQ-004", 0.95, "…"))
    monkeypatch.setattr(voice, "transcribe_audio", lambda wav, name, language: ("Mbolo mbolo zama", "groq_whisper"))
    monkeypatch.setattr(live_canned, "_tts_pcm", lambda text, language: (b"\0\0" * 10, 16000, "fang-synth"))
    plan = live_canned.plan_for_audio(live_canned.pcm_to_wav(_tone(500)), None)
    assert plan is not None and plan.persona["id"] == "obiang"


def test_plan_for_audio_falls_back_to_whisper_then_leaves_french_alone(monkeypatch):
    from app import audio_faq, voice

    monkeypatch.setattr(audio_faq, "enabled", lambda: True)
    monkeypatch.setattr(audio_faq, "choose_faq", lambda wav, mime, lang: audio_faq.Choice("", 0.0, ""))
    monkeypatch.setattr(voice, "transcribe_audio", lambda wav, name, language: ("Mbolo Obiang", "groq_whisper"))
    plan = live_canned.plan_for_audio(live_canned.pcm_to_wav(_tone(500)), None)
    assert plan is not None and plan.persona["id"] == "obiang"
    monkeypatch.setattr(voice, "transcribe_audio", lambda wav, name, language: ("Comment ouvrir un compte ?", "groq_whisper"))
    assert live_canned.plan_for_audio(live_canned.pcm_to_wav(_tone(500)), None) is None
