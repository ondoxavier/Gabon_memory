"""Prononciation fang : guide Live, forme parlée TTS, amorce Whisper, compteur."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import fang_pronunciation as fp  # noqa: E402
from app import poc_metrics  # noqa: E402
from app.knowledge import Doc  # noqa: E402
from app.live_ws import _knowledge_block, _system_instruction  # noqa: E402
from app.voice import _STT_PROMPT_FANG, for_tts  # noqa: E402


def test_spoken_form_respells_validated_forms_and_keeps_french_items():
    spoken = fp.spoken_form("Ma yem. O bele dzam à affe ? Composez *555#, Moov Money. Akiba abui.")
    assert "ma yèm" in spoken.lower()
    assert "o bé-lé dzam a a-ffé ?" in spoken.lower()
    assert "a-ki-ba a-bwi" in spoken.lower()
    assert "*555#" in spoken and "Moov Money" in spoken


def test_spoken_form_ignores_pure_syllabification_and_short_forms():
    # « solde » = « sol-de » n'apporte rien ; « E » est trop court pour être remplacé.
    assert fp.spoken_form("solde E compte") == "solde E compte"
    assert fp.spoken_form("") == ""


def test_pronunciation_guide_lists_forms_present_in_text():
    guide = fp.pronunciation_guide("Ma se yem abo. Akiba.")
    assert "Ma se yem abo = ma sé yèm a-bo" in guide
    assert "Akiba = a-ki-ba" in guide
    assert fp.pronunciation_guide("Bonjour tout le monde") == ""


def test_core_guide_has_formulas_and_brands():
    guide = fp.core_guide()
    assert "Mbolo = m-bo-lo" in guide
    assert "Ayem = A-yème" in guide
    assert "Moov Money = mouv mo-ni" in guide
    assert "Gabon Telecom" not in guide


def test_live_system_instruction_carries_pronunciation_guide():
    system = _system_instruction("fang")
    assert "PRONONCIATION" in system
    assert "Mbolo = m-bo-lo" in system
    assert "PRONONCIATION" not in _system_instruction("fr")


def test_knowledge_block_adds_pronunciation_line_for_validated_fang():
    doc = Doc(
        title="Solde",
        content="Composez *555# pour consulter le solde.",
        content_fang="O-ne louai *555#. Ma se yem abo.",
        tags="fang solde",
        source_url="https://moovmoney.ga/",
        source_type="faq_lexicon",
        layer="seed",
    )
    block = _knowledge_block([(doc, 0.9)], "fang")
    assert "[FANG validé]" in block
    assert "[Prononciation]" in block
    assert "Ma se yem abo = ma sé yèm a-bo" in block
    assert "[Prononciation]" not in _knowledge_block([(doc, 0.9)], "fr")


def test_for_tts_fang_uses_spoken_form_and_spells_ussd():
    spoken = for_tts("Ma yem. O-ne louai *555#. Moov Money.", "fang")
    assert "ma yèm" in spoken.lower()
    assert "étoile" in spoken and "dièse" in spoken
    assert "Mouve Money" in spoken


def test_stt_prompt_is_built_from_moov_money_lexicon():
    # L'amorce s'ouvre désormais sur les noms propres des déclencheurs, le
    # lexique Moov Money venant juste après. L'ordre compte : l'amorce est à son
    # plafond de longueur, donc ce qui est en queue est tronqué, et un nom de
    # personnage que le moteur n'a jamais vu pèse plus qu'un lemme supplémentaire.
    assert "Moov Money" in _STT_PROMPT_FANG
    assert _STT_PROMPT_FANG.index("Moov Money") < 120
    assert "*555#" in _STT_PROMPT_FANG
    assert "Mbolo" in _STT_PROMPT_FANG
    assert "Heures Liberté" not in _STT_PROMPT_FANG
    assert "Gabon Telecom" not in _STT_PROMPT_FANG
    assert len(_STT_PROMPT_FANG) <= 620
    assert ", E," not in _STT_PROMPT_FANG


def test_fang_turn_counter():
    before = poc_metrics.snapshot()
    poc_metrics.record_fang_turn(validated=True)
    poc_metrics.record_fang_turn(validated=False)
    after = poc_metrics.snapshot()
    assert after["fangTurns"] == before["fangTurns"] + 2
    assert after["fangValidatedCount"] == before["fangValidatedCount"] + 1
    assert 0.0 <= after["fangValidatedRate"] <= 1.0
