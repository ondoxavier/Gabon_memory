"""Rotation LLM : un fournisseur en échec ou trop lent passe en fin de file un moment."""
from __future__ import annotations

import sys
import time
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import llm_router  # noqa: E402
from app.llm_router import ProviderSpec  # noqa: E402

SPECS = [ProviderSpec("lent", "k", "m", "openai_compat"), ProviderSpec("rapide", "k", "m", "openai_compat")]


@pytest.fixture(autouse=True)
def isolated(monkeypatch):
    monkeypatch.setattr(llm_router, "providers", lambda: list(SPECS))
    monkeypatch.setattr(llm_router, "_COOLING", {})
    monkeypatch.setattr(llm_router, "_BY_CONVERSATION", llm_router.OrderedDict())
    monkeypatch.delenv("LLM_COOLDOWN_SECONDS", raising=False)
    monkeypatch.delenv("LLM_SLOW_SECONDS", raising=False)
    yield
    llm_router.end_turn()


def test_failing_provider_moves_to_the_back(monkeypatch):
    calls: list[str] = []

    def call(spec, system, user, timeout):
        calls.append(spec.name)
        if spec.name == "lent":
            raise RuntimeError("402 Payment Required")
        return "réponse"

    monkeypatch.setattr(llm_router, "_call_openai_compat", call)
    llm_router.begin_turn()
    assert llm_router.generate_text("s", "u").provider == "rapide"
    assert llm_router.cooling("lent")
    calls.clear()
    llm_router.begin_turn()
    assert llm_router.generate_text("s", "u").provider == "rapide"
    assert calls == ["rapide"], "le fournisseur écarté n'est plus essayé en premier"


def test_slow_answer_is_served_then_avoided(monkeypatch):
    monkeypatch.setenv("LLM_SLOW_SECONDS", "0.005")

    def slow_call(spec, *args):
        time.sleep(0.02)
        return "réponse"

    monkeypatch.setattr(llm_router, "_call_openai_compat", slow_call)
    llm_router.begin_turn("lent")
    result = llm_router.generate_text("s", "u")
    assert result.provider == "lent", "la réponse lente est tout de même servie"
    assert llm_router.cooling("lent")
    assert [s.name for s in llm_router._ordered_specs()][0] == "rapide"


def test_cooldown_expires(monkeypatch):
    monkeypatch.setenv("LLM_COOLDOWN_SECONDS", "60")
    clock = [1000.0]
    monkeypatch.setattr(llm_router.time, "monotonic", lambda: clock[0])
    llm_router._cool("lent", "essai")
    assert llm_router.cooling("lent")
    clock[0] += 61
    assert not llm_router.cooling("lent")


def test_new_conversation_avoids_cooling_providers(monkeypatch):
    llm_router._cool("lent", "essai")
    for i in range(20):
        llm_router.begin_turn(conversation=f"conv-{i}")
        assert llm_router._sticky_provider.get() == "rapide"
