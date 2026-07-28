"""Tests unitaires — recherche web + confrontation RAG."""

from __future__ import annotations

import os
import sys
from pathlib import Path

API_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(API_DIR))

from app.agent_graph import node_confront, reset_graph  # noqa: E402
from app.web_search import WebHit, format_web_knowledge, web_search_enabled  # noqa: E402


def test_format_web_knowledge_marks_trusted():
    hits = [
        WebHit(
            title="Heures Liberté",
            url="https://www.moov-africa.ga/heures",
            snippet="Forfait Heures Liberté Moov Africa Gabon.",
            trusted=True,
            score=1.2,
            provider="test",
        )
    ]
    text, sources = format_web_knowledge(hits, language="fr")
    assert "trusted" in text
    assert sources[0]["layer"] == "web"
    assert sources[0]["trusted"] is True


def test_confront_prefers_rag_for_tariffs():
    state = {
        "query": "quels sont les frais de retrait Moov Money ?",
        "language": "fr",
        "web_knowledge": "<web_document>\n### Site (Web, trusted)\nURL: https://moov-africa.ga\nfrais retrait\n</web_document>",
        "rag_knowledge": "<document>\n### Frais retrait (layer=pricing)\nRetrait 1000-5000 FCFA : 200 FCFA\n</document>",
        "steps": [],
        "providers_used": [],
    }
    out = node_confront(state)
    assert out["preferred"] in {"rag_only", "hybrid"}
    assert "RAG" in out["knowledge"] or "pricing" in out["knowledge"]
    assert any(s.startswith("confront_") for s in out["steps"])


def test_confront_web_when_rag_empty():
    state = {
        "query": "où trouver une agence Moov à Libreville ?",
        "language": "fr",
        "web_knowledge": (
            "<web_document>\n### Agences (Web, trusted)\nURL: https://www.moov-africa.ga\n"
            "Agences Moov Africa Gabon Telecom Libreville\n</web_document>"
        ),
        "rag_knowledge": "",
        "steps": [],
        "providers_used": [],
    }
    out = node_confront(state)
    assert out["preferred"] in {"web_only", "hybrid"}
    assert "WEB" in out["knowledge"]


def test_web_search_can_be_disabled(monkeypatch=None):
    os.environ["WEB_SEARCH_ENABLED"] = "0"
    try:
        assert web_search_enabled() is False
    finally:
        os.environ["WEB_SEARCH_ENABLED"] = "1"
        reset_graph()


if __name__ == "__main__":
    test_format_web_knowledge_marks_trusted()
    test_confront_prefers_rag_for_tariffs()
    test_confront_web_when_rag_empty()
    test_web_search_can_be_disabled()
    print("ok")
