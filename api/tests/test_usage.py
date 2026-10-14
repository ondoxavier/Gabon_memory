"""Consommation par origine et protection des quotas pendant les contrôles automatiques."""
from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import usage  # noqa: E402


@pytest.fixture(autouse=True)
def fresh(monkeypatch, tmp_path):
    monkeypatch.setenv("USAGE_PATH", str(tmp_path / "usage.json"))
    monkeypatch.delenv("VOICE_TEST_DAILY_BUDGET", raising=False)
    usage.reset_for_tests()
    yield
    usage.reset_for_tests()


def test_client_traffic_is_counted_and_never_cached():
    calls = []
    for _ in range(2):
        usage.cached("llm", "clé", lambda: calls.append(1) or "réponse")
    usage.record("llm", "groq", seconds=0.5)
    snap = usage.snapshot()
    assert len(calls) == 2, "le trafic client n'est jamais servi depuis le cache"
    assert snap["days"][0]["client"]["llm"]["groq"]["calls"] == 1
    assert snap["days"][0]["test_calls"] == 0


def test_test_traffic_is_cached_counted_apart_and_budgeted(monkeypatch):
    monkeypatch.setenv("VOICE_TEST_DAILY_BUDGET", "2")
    token = usage.set_origin("test")
    try:
        computed = []
        for _ in range(3):
            assert usage.cached("tts", "même phrase", lambda: computed.append(1) or (b"wav", "audio/wav", "xai_voice"))
        usage.record("tts", "xai_voice")
        assert computed == [1], "un contrôle relancé ne resynthétise pas la même phrase"
        assert usage.test_budget_left() == 1
        usage.record("llm", "groq")
        assert usage.test_budget_left() == 0
        with pytest.raises(usage.TestBudgetExceeded):
            usage.ensure_test_budget()
    finally:
        usage.reset_origin(token)
    snap = usage.snapshot()
    assert snap["days"][0]["test_cache_hits"] == 2
    assert snap["days"][0]["client_calls"] == 0
    usage.ensure_test_budget()  # le trafic client n'est jamais bloqué par le plafond des tests


def test_failed_result_is_not_cached():
    token = usage.set_origin("test")
    try:
        calls = []
        for _ in range(2):
            usage.cached("llm", "échec", lambda: calls.append(1) or None)
        assert len(calls) == 2
    finally:
        usage.reset_origin(token)


def test_marker_requires_the_service_key_and_budget_refuses(monkeypatch):
    from app.main import app

    monkeypatch.setenv("ASSISTANT_API_KEY", "cle-de-service-test")
    monkeypatch.setenv("VOICE_TEST_DAILY_BUDGET", "0")
    client = TestClient(app)
    # Sans la clé service, le marqueur est ignoré : traité comme un client.
    assert client.get("/api/health/", headers={"X-Moov-Usage": "test"}).status_code == 200
    refused = client.get("/api/health/", headers={"X-Moov-Usage": "test", "X-Assistant-Api-Key": "cle-de-service-test"})
    assert refused.status_code == 429
    assert refused.json()["code"] == "test_budget"


def test_super_admin_overview_shows_usage():
    from app.routers import admin

    usage.record("tts", "xai_voice")
    view = admin.overview({"sub": "admin", "scope": "superadmin"})
    assert view["usage"]["days"][0]["client"]["tts"]["xai_voice"]["calls"] == 1
    assert "test_budget_left" in view["usage"]
    keys = {s["key"] for s in view["settings"]}
    assert {"VOICE_TEST_DAILY_BUDGET", "LIVE_THINKING_BUDGET", "LLM_SLOW_SECONDS", "LLM_COOLDOWN_SECONDS"} <= keys
