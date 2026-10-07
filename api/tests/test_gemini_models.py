"""Quota journalier Gemini : passer au modèle suivant plutôt que réessayer dans la minute."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.gemini_models import candidate_models, is_daily_quota, should_switch_model  # noqa: E402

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
