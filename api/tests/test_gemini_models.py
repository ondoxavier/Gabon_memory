"""Quota journalier Gemini : passer au modèle suivant plutôt que réessayer dans la minute."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import gemini_models  # noqa: E402
from app.gemini_models import candidate_keys, candidate_models, is_daily_quota, post_generate, should_switch_model  # noqa: E402

DAILY = {"error": {"code": 429, "details": [{"violations": [{"quotaId": "GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]}]}}
MINUTE = {"error": {"code": 429, "details": [{"violations": [{"quotaId": "GenerateRequestsPerMinutePerProjectPerModel"}]}]}}


def test_configured_model_comes_first_then_the_fallback(monkeypatch):
    monkeypatch.delenv("GEMINI_STT_MODELS", raising=False)
    monkeypatch.setenv("GEMINI_STT_MODEL", "gemini-3.5-flash")
    assert candidate_models("GEMINI_STT_MODEL", "GEMINI_STT_MODELS", "gemini-2.5-flash") == [
        "gemini-3.5-flash", "gemini-2.5-flash-lite",
    ]


def test_explicit_list_wins_and_drops_duplicates(monkeypatch):
    monkeypatch.setenv("GEMINI_STT_MODELS", "a, b, a ,c")
    monkeypatch.setenv("GEMINI_STT_MODEL", "zzz")
    assert candidate_models("GEMINI_STT_MODEL", "GEMINI_STT_MODELS", "d") == ["a", "b", "c"]


def test_daily_quota_switches_minute_quota_retries():
    assert is_daily_quota(DAILY) is True
    assert is_daily_quota(MINUTE) is False
    assert should_switch_model(429, DAILY) is True
    assert should_switch_model(429, MINUTE) is False
    assert should_switch_model(404, {}) is True
    assert should_switch_model(503, {}) is False


def test_keys_are_ordered_main_then_moov_then_others(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k1")
    monkeypatch.setenv("GEMINI_API_KEY_MOOV", "k2")
    monkeypatch.setenv("GEMINI_API_KEY_ZZZ", "k3")
    monkeypatch.setenv("GEMINI_API_KEY_AAA", "k1")  # doublon ignoré
    assert candidate_keys() == ["k1", "k2", "k3"]


class _Resp:
    def __init__(self, status: int, body: dict):
        self.status_code = status
        self._body = body

    def json(self):
        return self._body


def test_post_generate_switches_key_on_daily_quota_then_model_on_404(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k1")
    monkeypatch.setenv("GEMINI_API_KEY_MOOV", "k2")
    calls: list[tuple[str, str]] = []

    def fake_post(self, url, params=None, json=None):
        model = url.split("/models/")[1].split(":")[0]
        key = params["key"]
        calls.append((model, key))
        if model == "m1" and key == "k1":
            return _Resp(429, DAILY)
        if model == "m1" and key == "k2":
            return _Resp(404, {"error": {"message": "no such model"}})
        return _Resp(200, {"candidates": [{"content": {"parts": [{"text": "ok"}]}}]})

    import httpx

    monkeypatch.setattr(httpx.Client, "post", fake_post)
    monkeypatch.setattr(gemini_models.time, "sleep", lambda s: None)
    data, model, key = post_generate(["m1", "m2"], {"x": 1}, timeout=5, label="t")
    assert (model, key) == ("m2", "k1")
    assert calls == [("m1", "k1"), ("m1", "k2"), ("m2", "k1")]
    assert data["candidates"][0]["content"]["parts"][0]["text"] == "ok"


def test_post_generate_raises_on_other_errors_without_the_key(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k-secret")
    monkeypatch.delenv("GEMINI_API_KEY_MOOV", raising=False)
    import httpx

    monkeypatch.setattr(httpx.Client, "post", lambda self, url, params=None, json=None: _Resp(400, {"error": {"message": "bad request key=k-secret"}}))
    import pytest

    with pytest.raises(RuntimeError) as exc:
        post_generate(["m1"], {}, timeout=5, label="t")
    assert "k-secret" not in str(exc.value)
