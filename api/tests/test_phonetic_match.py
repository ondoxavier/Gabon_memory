"""Transcriptions Whisper réelles de prises fang → bonne fiche, sans service externe."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import phonetic_match  # noqa: E402

# Transcriptions Whisper (sans langue imposée, amorce fang) relevées le 7 oct. 2026.
HEARD = [
    ("FQ-004", "Balom mwaan ai agent, O Gabon."),
    ("FQ-004", "Balou mwaan ai agent, O Gabon,"),
    ("FQ-007", "Yo ba ye a notre dépôt,"),
    ("FQ-036", "Eh solde w mwmw mw nem bleu ane taia."),
    ("FQ-036", "Eh solde w mwmw mw nem bleu ane tajè."),
    ("FQ-013", "I amene ya ne ECG, I am mouv mone."),
    ("FQ-006", "Mwondi kya kei e nha bikyan, Mbako maki ghe transfer."),
    ("FQ-032", "Lôr yè ma, Ajons a nou, A yin Aye Kwin."),
    ("FQ-005", "Ake tu t'en yè, Ma nouloum."),
    ("FQ-008", "Maia, le temps yè, n'amon yon moan."),
]
FRENCH = [
    "Comment ouvrir un compte Moov Money ?",
    "Je veux parler à un conseiller.",
    "Combien coûte un retrait ?",
    "Bonjour, quel est mon solde ?",
    "Je voudrais envoyer de l'argent à mon frère",
    "Mon transfert a échoué, que faire ?",
    "Quels sont les frais pour un retrait de vingt mille ?",
    "Oui",
]


@pytest.mark.parametrize("faq_id,heard", HEARD, ids=[h for _, h in HEARD])
def test_whisper_transcripts_find_their_faq(faq_id: str, heard: str):
    m = phonetic_match.match(heard)
    assert m is not None, heard
    assert m.faq_id == faq_id
    assert m.language == "fang"
    assert m.ratio >= 0.6


@pytest.mark.parametrize("heard", FRENCH)
def test_french_never_matches(heard: str):
    assert phonetic_match.match(heard) is None


def test_demo_corpus_forms_are_indexed():
    m = phonetic_match.match("Mi bele be za be forfait heure liberté")
    assert m is not None and m.faq_id == "fq_fang_02_a"
