"""Choix direct de la FAQ par le modèle audio (speech-to-speech sans transcription)."""

from __future__ import annotations

import io
import json
import sys
import wave
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import audio_faq  # noqa: E402
from app.knowledge import reload_docs  # noqa: E402
from app.main import app  # noqa: E402


def _wav(seconds: float = 0.3) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(16000)
        w.writeframes(b"\x00\x00" * int(16000 * seconds))
    return buf.getvalue()


class _Resp:
    def __init__(self, text: str, status: int = 200) -> None:
        self.status_code = status
        self._text = text

    def json(self) -> dict:
        return {"candidates": [{"content": {"parts": [{"text": self._text}]}}]}


@pytest.fixture(autouse=True)
def _env(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.delenv("FANG_AUDIO_FAQ", raising=False)
    monkeypatch.delenv("AUDIO_FAQ_MIN_CONFIDENCE", raising=False)
    monkeypatch.delenv("ASSISTANT_API_KEY", raising=False)
    reload_docs()


def _fake_post(text: str, calls: list | None = None):
    def post(self, url, params=None, json=None):  # noqa: ANN001
        if calls is not None:
            calls.append(json)
        return _Resp(text)

    return post


def test_candidates_cover_servable_faqs():
    cands = audio_faq.candidates()
    ids = {c["faq_id"] for c in cands}
    assert "FQ-016" in ids and "FQ-004" in ids
    fq16 = next(c for c in cands if c["faq_id"] == "FQ-016")
    assert "Canal+" in fq16["question_fr"]
    assert any("Réabonnement" in q for q in fq16["questions_fang"])


def test_parse_accepts_json_and_rejects_unknown_ids():
    allowed = {"FQ-016", "FQ-004"}
    c = audio_faq._parse('{"faq_id": "FQ-016", "confidence": 0.91, "heard": "Réabonnement Canal+ e ne tant yè"}', allowed)
    assert c.faq_id == "FQ-016" and c.confident and "Canal" in c.heard
    c = audio_faq._parse('{"faq_id": "none", "confidence": 0.9, "heard": "Mbolo"}', allowed)
    assert not c.faq_id and not c.confident
    c = audio_faq._parse('{"faq_id": "FQ-999", "confidence": 0.9}', allowed)
    assert not c.faq_id
    c = audio_faq._parse("```json\n{\"faq_id\": \"FQ-004\", \"confidence\": 0.4}\n```", allowed)
    assert c.faq_id == "FQ-004" and not c.confident
    c = audio_faq._parse("La question correspond à FQ-004.", allowed)
    assert c.faq_id == "FQ-004"


def test_choose_faq_sends_audio_and_candidates(monkeypatch):
    import httpx

    calls: list = []
    monkeypatch.setattr(httpx.Client, "post", _fake_post('{"faq_id": "FQ-016", "confidence": 0.88, "heard": "Canal+"}', calls))
    choice = audio_faq.choose_faq(_wav(), "audio/wav", "fang")
    assert choice.faq_id == "FQ-016" and choice.confident
    parts = calls[0]["contents"][0]["parts"]
    assert "FQ-016" in parts[0]["text"] and "FQ-004" in parts[0]["text"]
    assert parts[1]["inline_data"]["mime_type"] == "audio/wav"
    assert calls[0]["generationConfig"]["responseMimeType"] == "application/json"


def test_voice_turn_serves_canned_from_audio_choice(monkeypatch):
    monkeypatch.setattr(
        audio_faq, "choose_faq",
        lambda raw, mime, lang: audio_faq.Choice("FQ-016", 0.9, "Réabonnement Canal+ e ne tant yè"),
    )
    client = TestClient(app)
    res = client.post(
        "/api/voice/turn",
        files={"file": ("q.wav", _wav(), "audio/wav")},
        data={"language": "fang", "includeAudio": "false"},
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["engine"] == "fang-canned"
    assert body["stt_engine"] == "gemini_audio_faq"
    assert body["steps"][0].startswith("audio_faq:FQ-016")
    assert "Canal+" in body["message"]
    assert body["transcript"].startswith("Réabonnement")


def test_voice_turn_falls_back_to_transcription_when_unsure(monkeypatch):
    monkeypatch.setattr(audio_faq, "choose_faq", lambda raw, mime, lang: audio_faq.Choice("FQ-016", 0.3, "..."))
    # Le secours par le LLM de rotation est testé à part ; ici on vérifie le repli transcription seul.
    from app import text_faq

    monkeypatch.setattr(text_faq, "enabled", lambda: False)
    seen: list[str] = []

    def fake_transcribe(raw, filename, language):  # noqa: ANN001
        seen.append(language)
        return "Réabonnement Canal+ e ne tant yè?", "fake_stt"

    from app.routers import voice as voice_router

    monkeypatch.setattr(voice_router, "transcribe_audio", fake_transcribe)
    client = TestClient(app)
    res = client.post(
        "/api/voice/turn",
        files={"file": ("q.wav", _wav(), "audio/wav")},
        data={"language": "fang", "includeAudio": "false"},
    )
    assert res.status_code == 200, res.text
    assert seen == ["fang"]
    # La transcription a bien été utilisée ; la correspondance phonétique peut s'y ajouter.
    assert res.json()["stt_engine"].startswith("fake_stt")


def test_disabled_by_env(monkeypatch):
    monkeypatch.setenv("FANG_AUDIO_FAQ", "0")
    assert not audio_faq.enabled()
