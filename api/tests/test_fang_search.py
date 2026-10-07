"""Recherche fang : phonétique + BM25 + RRF sur les FAQ linguiste."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import fang_search  # noqa: E402
from app.knowledge import DOCS, reload_docs, search  # noqa: E402

NONSENSE = "Nlem nzame nkukuma mininga mongo eyong dzal"
# Ce que le STT générique écrit typiquement pour « Ba lôme mwaan, e Gabon yè? »
ASR_LIKE_TRANSFER = "Ba lomé mouane, é Gabon yé ?"
ASR_LIKE_CANAL = "Réabonnemant Canal plus é né tantié ?"


@pytest.fixture(autouse=True)
def _fresh(monkeypatch):
    monkeypatch.delenv("FANG_PHONETIC_SEARCH", raising=False)
    monkeypatch.delenv("FANG_INDEX_TAKES", raising=False)
    reload_docs()
    yield
    fang_search.invalidate()


def test_phonetic_key_folds_french_spellings():
    assert fang_search.phonetic_key("wué") == fang_search.phonetic_key("oué")
    assert fang_search.phonetic_key("lôme mwann") == fang_search.phonetic_key("lomé mouann")
    assert fang_search.phonetic_key("kà plication") == fang_search.phonetic_key("ka plikation")
    assert fang_search.phonetic_key("Moov Money *555#") == ["mov", "mon", "*555#"]
    assert fang_search.phonetic_word("quelle") == "kel"
    assert fang_search.phonetic_word("cinq") == "sink"
    assert fang_search.phonetic_word("tuii") == fang_search.phonetic_word("toui")


def test_evidence_ignores_weak_words():
    idx = fang_search.index_for(DOCS)
    assert idx.evidence("FQ-040", NONSENSE) == set()


def test_rank_confident_on_reference_question():
    hits = fang_search.rank("Réabonnement Canal+ e ne tant yè?", DOCS)
    assert hits and hits[0].faq_id == "FQ-016" and hits[0].confident


def test_rank_not_confident_on_nonsense():
    hits = fang_search.rank(NONSENSE, DOCS)
    assert not hits or not hits[0].confident


def test_rank_survives_asr_like_spelling(monkeypatch):
    monkeypatch.setenv("FANG_INDEX_TAKES", "0")  # pas d'aide des prises cabine
    hits = fang_search.rank(ASR_LIKE_TRANSFER, DOCS)
    assert hits and hits[0].faq_id == "FQ-004", [(h.faq_id, h.channels) for h in hits]
    assert hits[0].confident
    hits = fang_search.rank(ASR_LIKE_CANAL, DOCS)
    assert hits and hits[0].faq_id == "FQ-016" and hits[0].confident


def test_search_serves_canned_on_asr_like_query(monkeypatch):
    monkeypatch.setenv("FANG_INDEX_TAKES", "0")
    hits = search(ASR_LIKE_TRANSFER, language="fang", limit=3)
    assert hits and hits[0][0].doc_id == "FQ-004" and hits[0][1] >= 1.0


def test_fusion_can_be_disabled(monkeypatch):
    monkeypatch.setenv("FANG_PHONETIC_SEARCH", "0")
    assert fang_search.rank(ASR_LIKE_TRANSFER, DOCS) == []


def test_search_keeps_nonsense_out_of_canned():
    hits = search(NONSENSE, language="fang", limit=3)
    assert not hits or hits[0][1] < 1.0 or not hits[0][0].content_fang.strip()
