"""Espace super administrateur : accès par jeton dédié, réglages contrôlés et réversibles,
voix féminines seules, ordre de transcription réglable, familles de modèles."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import sys
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import provider_status, runtime_settings, voice  # noqa: E402
from app.main import app  # noqa: E402

SECRET = "test-session-secret-at-least-32-chars!!"


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode("ascii").rstrip("=")


def _token(scope: str = "superadmin", ttl: int = 900) -> str:
    now = int(time.time())
    head = _b64url(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    body = _b64url(
        json.dumps({"sub": "user-1", "scope": scope, "iss": "moov-assist", "aud": "moov-money", "iat": now, "exp": now + ttl}).encode()
    )
    sig = _b64url(hmac.new(SECRET.encode(), f"{head}.{body}".encode(), hashlib.sha256).digest())
    return f"{head}.{body}.{sig}"


@pytest.fixture()
def client(monkeypatch, tmp_path):
    monkeypatch.setenv("SESSION_SECRET", SECRET)
    monkeypatch.delenv("ASSISTANT_API_KEY", raising=False)
    monkeypatch.setenv("RUNTIME_SETTINGS_PATH", str(tmp_path / "settings.json"))
    for s in runtime_settings.SETTINGS:
        monkeypatch.delenv(s.key, raising=False)
    runtime_settings._BASELINE.clear()
    runtime_settings.load()
    yield TestClient(app)
    runtime_settings.update({k: None for k in list(runtime_settings._STATE["overrides"])})


def _auth(scope: str = "superadmin") -> dict[str, str]:
    return {"Authorization": f"Bearer {_token(scope)}"}


def test_admin_requires_the_superadmin_scope(client):
    assert client.get("/api/admin/overview").status_code == 401
    # Le jeton Live d'un client ordinaire ne suffit pas.
    assert client.get("/api/admin/overview", headers=_auth("assistant:live")).status_code == 403
    assert client.get("/api/admin/overview", headers=_auth()).status_code == 200


def test_voice_mode_switch_applies_live_and_can_be_reset(client):
    res = client.put("/api/admin/settings", json={"changes": {"VOICE_MODE": "turn"}}, headers=_auth())
    assert res.status_code == 200 and res.json()["applied"] == ["VOICE_MODE"]
    assert client.get("/api/health").json()["voice_mode"] == "turn"
    overview = client.get("/api/admin/overview", headers=_auth()).json()
    assert overview["history"][0]["key"] == "VOICE_MODE" and overview["history"][0]["to"] == "turn"

    client.put("/api/admin/settings", json={"changes": {"VOICE_MODE": None}}, headers=_auth())
    assert client.get("/api/health").json()["voice_mode"] == "live"


def test_overrides_survive_a_reload(client):
    client.put("/api/admin/settings", json={"changes": {"LIVE_PROVIDERS": "xai,gemini"}}, headers=_auth())
    import os

    os.environ.pop("LIVE_PROVIDERS")
    runtime_settings.load()
    assert os.environ["LIVE_PROVIDERS"] == "xai,gemini"


@pytest.mark.parametrize(
    "changes",
    [
        {"GEMINI_LIVE_VOICE": "Puck"},  # voix masculine : règle voix n° 4
        {"XAI_LIVE_VOICE": "Rex"},
        {"VOICE_MODE": "hybride"},
        {"LIVE_PROVIDERS": "gemini,gemini"},
        {"STT_PROVIDERS": ""},
        {"LLM_MAX_OUTPUT_TOKENS": "99999"},
        {"GEMINI_MODEL": "gemini 2.5; rm -rf"},
        {"GEMINI_API_KEY": "nouvelle-cle"},  # aucune clé d'API modifiable ici
    ],
)
def test_invalid_or_forbidden_changes_are_refused_atomically(client, changes):
    changes = {"VOICE_MODE": "turn", **changes}
    res = client.put("/api/admin/settings", json={"changes": changes}, headers=_auth())
    assert res.status_code == 400
    assert runtime_settings.current("VOICE_MODE") == "live"  # rien n'a été appliqué


def test_only_female_voices_are_offered():
    from app.live_realtime import FEMALE_VOICES

    for s in runtime_settings.SETTINGS:
        if s.key in ("GEMINI_LIVE_VOICE", "GEMINI_TTS_VOICE_FR"):
            assert set(s.options) <= voice.FEMALE_PREBUILT_VOICES
        if s.key == "XAI_LIVE_VOICE":
            assert set(s.options) <= FEMALE_VOICES["xai"]
        if s.key == "OPENAI_LIVE_VOICE":
            assert set(s.options) <= FEMALE_VOICES["openai"]


def test_stt_order_puts_gemini_first_when_asked(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "x")
    monkeypatch.setenv("GEMINI_API_KEY", "x")
    monkeypatch.delenv("FANG_STT_URL", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.setenv("STT_PROVIDERS", "gemini,groq")
    monkeypatch.setattr(voice, "_transcribe_gemini", lambda *a, **k: ("Mbolo", "gemini_stt"))
    monkeypatch.setattr(voice, "_whisper_request", lambda *a, **k: pytest.fail("Whisper appelé avant Gemini"))
    assert voice.transcribe_audio(b"RIFF" + b"\0" * 64, "a.wav", "fr") == ("Mbolo", "gemini_stt")


def test_stt_default_order_keeps_whisper_first(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "x")
    monkeypatch.setenv("GEMINI_API_KEY", "x")
    monkeypatch.delenv("FANG_STT_URL", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.delenv("STT_PROVIDERS", raising=False)
    monkeypatch.setattr(voice, "_whisper_request", lambda *a, **k: "Bonjour")
    monkeypatch.setattr(voice, "_transcribe_gemini", lambda *a, **k: pytest.fail("Gemini appelé avant Whisper"))
    assert voice.transcribe_audio(b"RIFF" + b"\0" * 64, "a.wav", "fr") == ("Bonjour", "groq_whisper")


@pytest.mark.parametrize(
    ("model", "family"),
    [
        ("gemini-2.5-flash-lite", "gemini 2.5"),
        ("openai/gpt-oss-120b", "gpt oss"),
        ("gpt-4o-mini", "gpt 4o"),
        ("o3-mini", "o3"),
        ("claude-opus-4-1-20250805", "claude opus"),
        ("codestral-2508", "codestral"),
        ("whisper-large-v3-turbo", "whisper"),
        ("meta-llama/llama-4-scout", "llama 4"),
    ],
)
def test_model_families(model, family):
    assert provider_status.model_family(model) == family


def test_probe_reads_credit_exhaustion():
    assert provider_status._diagnose(402, "") == "credit_exhausted"
    assert provider_status._diagnose(400, "Your credit balance is too low") == "credit_exhausted"
    assert provider_status._diagnose(429, '{"quotaId": "GenerateRequestsPerDayPerProjectPerModel-FreeTier"}') == "daily_quota"
    assert provider_status._diagnose(429, "slow down") == "rate_limited"
