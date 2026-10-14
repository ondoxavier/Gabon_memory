"""Personnages par langue natale : OBIANG (fang), MOUSSAVOU (yipunu) et IGONDJO (myènè).

Le personnage est porté par la réponse (`persona`) pour que l'interface
affiche son avatar, et la langue est reconnue automatiquement : aucun indice
du client n'est nécessaire pour que « Mbolo Obiang » ou « Mbolu Moussavou »
déclenchent la présentation.
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import fang_demo, personas  # noqa: E402
from app.assistant import compose_chat  # noqa: E402
from app.routers.voice import _looks_vernacular, _voice_lang  # noqa: E402


def _chat(text: str, hint: str = "auto"):
    return compose_chat(text, conversation_id=None, user_id=None, language_hint=hint, include_audio=False)


def test_each_native_language_has_a_persona():
    assert personas.for_language("fang").name == "OBIANG"
    assert personas.for_language("punu").name == "MOUSSAVOU"
    assert personas.for_language("myene").name == "IGONDJO"
    assert personas.for_language("fr") is None
    assert personas.for_language("en") is None


def test_payload_carries_what_the_ui_needs():
    payload = personas.as_payload(personas.for_language("fang"))
    assert payload == {
        "id": "obiang", "name": "OBIANG", "language": "fang", "label": "fang", "avatar": "/avatars/obiang.png",
    }
    assert personas.as_payload(None) is None


@pytest.mark.parametrize("dit", ["Mbolo Obiang", "mbolo obiang", "Mbolo OBIANG"])
def test_obiang_presents_himself_with_his_avatar(dit: str):
    out = _chat(dit)
    assert out.detectedLanguage == "fang"
    assert out.persona and out.persona["id"] == "obiang"
    assert out.engine in {"fang-cabine-wav", "fang-demo-canned"}


@pytest.mark.parametrize("dit", ["Marambura Moussavou", "Mbolu Moussavou", "mbolu moussavou", "Mbolo Moussavou"])
def test_moussavou_presents_himself_in_punu_frame(dit: str):
    out = _chat(dit)
    assert out.detectedLanguage == "punu"
    assert out.persona and out.persona["id"] == "moussavou"
    assert out.language == "punu"  # présentation validée en yipunu (corpus de Xavier, 8 oct. 2026)
    assert "MOUSSAVOU" in out.message
    assert out.engine == "punu-demo-canned"


@pytest.mark.parametrize("dit", ["Mbolwani Igondjo", "mbolwani igondjo", "Igondjo", "Mbolwani"])
def test_igondjo_presents_himself_in_myene(dit: str):
    out = _chat(dit)
    assert out.detectedLanguage == "myene"
    assert out.language == "myene"
    assert out.persona and out.persona["id"] == "igondjo"
    assert out.persona["label"] == "myènè"
    assert out.message.startswith("Mbolwani miè kokonè Igondjo.")


@pytest.mark.parametrize("hint", ["fr", "fang", "punu"])
def test_igondjo_greeting_wins_over_the_client_hint(hint: str):
    out = _chat("Mbolwani Igondjo", hint=hint)
    assert out.persona and out.persona["id"] == "igondjo"


@pytest.mark.parametrize("dit", ["Mbolu", "Matondu", "Mbolo", "Akiba", "Mbolwani"])
def test_a_bare_greeting_summons_nobody_by_name(dit: str):
    entry = fang_demo.match_entry(dit)
    assert entry is None


def test_fang_demo_answer_wears_obiang():
    entry = next(e for e in fang_demo.entries() if e.language == "fang" and e.audio_id.startswith("fq_"))
    out = _chat(entry.question)
    assert out.persona and out.persona["id"] == "obiang"


def test_french_turn_has_no_persona():
    out = _chat("Comment ouvrir un compte Moov Money ?", hint="fr")
    assert out.persona is None


def test_punu_greeting_frames_in_french_with_moussavou():
    out = _chat("Mbolu, ni yipunu")
    assert out.detectedLanguage == "punu"
    assert out.persona and out.persona["id"] == "moussavou"


def test_health_lists_personas_and_lot1_recordings():
    from fastapi.testclient import TestClient

    from app.main import app

    data = TestClient(app).get("/api/health/").json()
    ids = {p["id"] for p in data["personas"]}
    assert ids == {"obiang", "moussavou", "igondjo"}
    igondjo = next(p for p in data["personas"] if p["id"] == "igondjo")
    assert igondjo["label"] == "myènè" and igondjo["avatar"] == "/avatars/igondjo.png"
    assert igondjo["presentation"] is True
    obiang = next(p for p in data["personas"] if p["id"] == "obiang")
    assert obiang["presentation"] is True
    assert isinstance(data["lot1_recorded"], int)


# --- Langue automatique au micro ------------------------------------------

def test_voice_language_hint_defaults_to_automatic_french():
    assert _voice_lang("auto") == "fr"
    assert _voice_lang("") == "fr"
    assert _voice_lang("fang") == "fang"
    assert _voice_lang("EN") == "en"


@pytest.mark.parametrize("transcript", [
    "Mi bele be za be forfaits Heures Liberté",          # fiche du corpus de démonstration
    "Ye solde wué a ne tant yè",                          # marqueurs du dictionnaire
    "Ma yièn a bô ya ne me wiè compte Moov Money",       # fang écrit à la française par Whisper
])
def test_vernacular_transcripts_are_recognised_without_a_hint(transcript: str):
    assert _looks_vernacular(transcript) is True


@pytest.mark.parametrize("transcript", [
    "Comment ouvrir un compte Moov Money ?",
    "Je veux parler à un conseiller",
    "What is my balance?",
    "",
])
def test_french_and_english_transcripts_stay_french(transcript: str):
    assert _looks_vernacular(transcript) is False
