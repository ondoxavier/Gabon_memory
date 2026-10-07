"""Prise vocale sans clé Whisper : Gemini transcrit, et sans transcription du tout
le choix direct de FAQ par le modèle audio garde la main. Jamais un 502 muet.
Et le détecteur de langue connaît les mots fang attestés dans les deux corpus."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import audio_faq, language, voice  # noqa: E402
from app.main import app  # noqa: E402
from app.routers import voice as voice_router  # noqa: E402


def test_gemini_is_the_transcription_fallback(monkeypatch):
    for k in ("GROQ_API_KEY", "OPENAI_API_KEY", "FANG_STT_URL"):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setenv("GEMINI_API_KEY", "x")
    monkeypatch.setattr(voice, "_transcribe_gemini", lambda *a, **k: ("Mbolo Obiang", "gemini_stt"))
    assert voice.stt_engine_available() == "gemini_stt"
    assert voice.transcribe_audio(b"RIFF" + b"\0" * 64, "a.wav", "fr") == ("Mbolo Obiang", "gemini_stt")


def test_no_key_at_all_is_an_explicit_error(monkeypatch):
    for k in ("GROQ_API_KEY", "OPENAI_API_KEY", "FANG_STT_URL", "GEMINI_API_KEY"):
        monkeypatch.delenv(k, raising=False)
    assert voice.stt_engine_available() == ""
    with pytest.raises(RuntimeError):
        voice.transcribe_audio(b"RIFF" + b"\0" * 64, "a.wav", "fr")


def _post_turn(client: TestClient, language: str = "fr"):
    return client.post(
        "/api/voice/turn",
        files={"file": ("q.wav", b"RIFF" + b"\0" * 64, "audio/wav")},
        data={"language": language, "includeAudio": "false"},
    )


def test_turn_without_transcription_still_answers_through_audio_faq(monkeypatch):
    monkeypatch.delenv("ASSISTANT_API_KEY", raising=False)
    monkeypatch.setattr(voice_router, "transcribe_audio", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("pas de clé")))
    monkeypatch.setattr(audio_faq, "enabled", lambda: True)
    monkeypatch.setattr(
        audio_faq, "choose_faq",
        lambda *a, **k: audio_faq.Choice(faq_id="FQ-036", confidence=0.95, heard="E solde Moov Money me bele a ne tant yè?"),
    )
    r = _post_turn(TestClient(app), "fr")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["detectedLanguage"] == "fang"
    assert body["steps"][0] == "stt_failed"
    assert any(step.startswith("audio_faq_sans_stt:FQ-036") for step in body["steps"])
    assert body["persona"]["id"] == "obiang"


def test_turn_without_any_engine_says_so(monkeypatch):
    monkeypatch.delenv("ASSISTANT_API_KEY", raising=False)
    monkeypatch.setattr(voice_router, "transcribe_audio", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("pas de clé")))
    monkeypatch.setattr(audio_faq, "enabled", lambda: False)
    r = _post_turn(TestClient(app), "fr")
    assert r.status_code == 503
    assert r.json()["engine"] == "stt_unavailable"
    assert "indisponible" in r.json()["message"]


# --- Détecteur : mots fang appris des corpus ----------------------------------

def test_learned_markers_come_from_both_corpora_without_french_loanwords():
    learned = set(language._LEARNED_FANG)
    # Lot 1 (mwaan, bikang, zeuzeux…) et corpus de démonstration (macoumou, asougou, dzimeya).
    # « lôme » et « zeuzeux » restent couverts par les marqueurs écrits à la main.
    assert {"mwaan", "bikang", "macoumou", "asougou", "dzimeya"} <= learned
    for loan in ("crédit", "credit", "actif", "active", "activé", "conseillé", "conseille", "compte", "transfert", "tant"):
        assert loan not in learned, loan


@pytest.mark.parametrize("phrase", [
    "Ba lôme mwaan, e Gabon yè?",
    "Ye Dépôt, a-ne, à zeuzeux?",
    "Réabonnement Canal+ e ne tant yè?",
    "é compte wouom asougou vé?",
])
def test_lot1_and_demo_questions_are_detected_as_fang(phrase: str):
    assert language.detect_language(phrase) == "fang"


@pytest.mark.parametrize("phrase", [
    "Tant pis", "Mon solde Moov Money", "Combien coûte un retrait ?", "Je veux activer mon compte",
    "Le crédit est-il actif ?", "Parler à un conseiller",
])
def test_french_stays_french_despite_learned_markers(phrase: str):
    assert language.detect_language(phrase) == "fr"
