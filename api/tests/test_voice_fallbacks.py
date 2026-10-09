"""Prise vocale sans clé Whisper : Gemini transcrit, et sans transcription du tout
le choix direct de FAQ par le modèle audio garde la main. Jamais un 502 muet.
Et le détecteur de langue connaît les mots fang attestés dans les deux corpus."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import audio_faq, language, voice  # noqa: E402
from app.main import app  # noqa: E402
from app.routers import voice as voice_router  # noqa: E402


def test_gemini_is_the_transcription_fallback(monkeypatch):
    for k in ("GROQ_API_KEY", "OPENAI_API_KEY", "FANG_STT_URL"):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setenv("GEMINI_API_KEY", "x")
    monkeypatch.setattr(voice, "_transcribe_gemini", lambda *a, **k: ("Mbolo Obiang", "gemini_stt"))
    assert voice.stt_engine_available() == "gemini_stt"
    assert voice.transcribe_audio(b"RIFF" + b"\0" * 64, "a.wav", "fr") == ("Mbolo Obiang", "gemini_stt")


def test_no_key_at_all_is_an_explicit_error(monkeypatch):
    import os

    for k in ("GROQ_API_KEY", "OPENAI_API_KEY", "FANG_STT_URL", "GEMINI_API_KEY"):
        monkeypatch.delenv(k, raising=False)
    for k in [n for n in os.environ if n.startswith("GEMINI_API_KEY_")]:  # clés de bascule
        monkeypatch.delenv(k, raising=False)
    assert voice.stt_engine_available() == ""
    with pytest.raises(RuntimeError):
        voice.transcribe_audio(b"RIFF" + b"\0" * 64, "a.wav", "fr")


def _post_turn(client: TestClient, language: str = "fr"):
    return client.post(
        "/api/voice/turn",
        files={"file": ("q.wav", b"RIFF" + b"\0" * 64, "audio/wav")},
        data={"language": language, "includeAudio": "false"},
    )


def test_turn_without_transcription_still_answers_through_audio_faq(monkeypatch):
    monkeypatch.delenv("ASSISTANT_API_KEY", raising=False)
    monkeypatch.setattr(voice_router, "transcribe_audio", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("pas de clé")))
    monkeypatch.setattr(audio_faq, "enabled", lambda: True)
    monkeypatch.setattr(
        audio_faq, "choose_faq",
        lambda *a, **k: audio_faq.Choice(faq_id="FQ-036", confidence=0.95, heard="E solde Moov Money me bele a ne tant yè?"),
    )
    r = _post_turn(TestClient(app), "fr")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["detectedLanguage"] == "fang"
    assert body["steps"][0] == "stt_failed"
    assert any(step.startswith("audio_faq_sans_stt:FQ-036") for step in body["steps"])
    assert body["persona"]["id"] == "obiang"


def test_turn_without_any_engine_says_so(monkeypatch):
    monkeypatch.delenv("ASSISTANT_API_KEY", raising=False)
    monkeypatch.setattr(voice_router, "transcribe_audio", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("pas de clé")))
    monkeypatch.setattr(audio_faq, "enabled", lambda: False)
    spoken: list[str] = []
    monkeypatch.setattr(voice_router, "maybe_tts_b64", lambda text, lang, enabled=True: spoken.append(text) or {
        "audio_base64": "UklGRg==", "audio_mime": "audio/wav", "tts_engine": "xai_voice"})
    r = _post_turn(TestClient(app), "fr")
    # Jamais de réponse muette : le message d'indisponibilité est dit, pas seulement affiché.
    assert r.status_code == 200
    assert r.json()["engine"] == "stt_unavailable" and r.json()["error"] == "stt_unavailable"
    assert "indisponible" in r.json()["message"]
    assert r.json()["audio_base64"] and spoken == [r.json()["message"]]


# --- Détecteur : mots fang appris des corpus ----------------------------------

def test_learned_markers_come_from_both_corpora_without_french_loanwords():
    learned = set(language._LEARNED_FANG)
    # Lot 1 (mwaan, bikang, zeuzeux…) et corpus de démonstration (macoumou, asougou, dzimeya).
    # « lôme » et « zeuzeux » restent couverts par les marqueurs écrits à la main.
    assert {"mwaan", "bikang", "macoumou", "asougou", "dzimeya"} <= learned
    for loan in ("crédit", "credit", "actif", "active", "activé", "conseillé", "conseille", "compte", "transfert", "tant"):
        assert loan not in learned, loan


@pytest.mark.parametrize("phrase", [
    "Ba lôme mwaan, e Gabon yè?",
    "Ye Dépôt, a-ne, à zeuzeux?",
    "Réabonnement Canal+ e ne tant yè?",
    "é compte wouom asougou vé?",
])
def test_lot1_and_demo_questions_are_detected_as_fang(phrase: str):
    assert language.detect_language(phrase) == "fang"


@pytest.mark.parametrize("phrase", [
    "Tant pis", "Mon solde Moov Money", "Combien coûte un retrait ?", "Je veux activer mon compte",
    "Le crédit est-il actif ?", "Parler à un conseiller",
])
def test_french_stays_french_despite_learned_markers(phrase: str):
    assert language.detect_language(phrase) == "fr"


# --- Double transcription et choix de FAQ par le LLM --------------------------

from app import text_faq  # noqa: E402
from app.language import french_share  # noqa: E402


def test_french_share_separates_french_from_garbled_fang():
    assert french_share("Comment ouvrir un compte Move Money ?") >= 0.6
    assert french_share("Je veux parler à un conseiller") >= 0.6
    assert french_share("I amene ya ne ECG, I am mouv mone") < 0.34
    assert french_share("Ake tu t'en yè, Ma nouloum") < 0.34


def _dual_stt(fr_text: str, free_text: str):
    def fake(raw, filename, language):
        return (free_text, "groq_whisper") if language == "fang" else (fr_text, "groq_whisper")
    return fake


def test_garbled_fang_audio_is_answered_through_the_llm_faq_choice(monkeypatch):
    monkeypatch.delenv("ASSISTANT_API_KEY", raising=False)
    monkeypatch.setattr(voice_router, "transcribe_audio", _dual_stt("Yemene, yana, ECG, yamouv Money.", "I amene ya ne ECG, I am mouv mone."))
    monkeypatch.setattr(audio_faq, "enabled", lambda: False)
    monkeypatch.setattr(text_faq, "choose_faq", lambda texts, language="fang": audio_faq.Choice("FQ-013", 0.9, texts[0], engine="llm_text_faq:groq"))
    r = _post_turn(TestClient(app), "fr")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["detectedLanguage"] == "fang"
    assert body["persona"]["id"] == "obiang"
    assert any(step.startswith(("text_faq:FQ-013", "phonetic:FQ-013")) for step in body["steps"])
    assert body["transcript"] == "I amene ya ne ECG, I am mouv mone."


def test_french_audio_never_goes_native(monkeypatch):
    monkeypatch.delenv("ASSISTANT_API_KEY", raising=False)
    monkeypatch.setattr(voice_router, "transcribe_audio", _dual_stt("Je veux parler à un conseiller.", "Je veux parler à un conseiller."))
    monkeypatch.setattr(audio_faq, "enabled", lambda: False)
    calls = []
    monkeypatch.setattr(text_faq, "choose_faq", lambda texts, language="fang": calls.append(texts) or audio_faq.Choice("FQ-037", 0.99, "", engine="x"))
    r = _post_turn(TestClient(app), "fr")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["detectedLanguage"] == "fr"
    assert body.get("persona") is None
    assert not calls, "le choix de FAQ fang ne doit pas être consulté sur un tour français"


def test_fang_hint_does_not_trap_a_french_sentence(monkeypatch):
    """Le client renvoie « fang » après un tour fang ; une question française doit rester française."""
    monkeypatch.delenv("ASSISTANT_API_KEY", raising=False)
    monkeypatch.setattr(voice_router, "transcribe_audio", lambda raw, filename, language: ("Combien coûte un retrait ?", "groq_whisper"))
    monkeypatch.setattr(audio_faq, "enabled", lambda: False)
    monkeypatch.setattr(text_faq, "enabled", lambda: False)
    r = _post_turn(TestClient(app), "fang")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["detectedLanguage"] == "fr"
    assert body.get("persona") is None


# --- Solde fourni par le front ---------------------------------------------

def test_balance_from_the_front_feeds_the_recorded_answer_values():
    from app.assistant import ChatIn, canned_values

    assert canned_values(None, 382750.0) == {"solde": "382 750"}
    assert canned_values("inconnu", None) == {}
    assert ChatIn(message="x", balance=12500).balance == 12500.0


# --- Lexique français du domaine : présent, et règle désactivée sans lui ----------

def test_french_domain_lexicon_is_found_in_both_layouts():
    from app.language import french_domain_lexicon, french_lexicon_ready

    lex = french_domain_lexicon()
    assert french_lexicon_ready()
    assert {"retrait", "compte", "transfert", "combien"} <= lex


def test_french_voice_turn_stays_french_even_if_the_llm_would_map_it(monkeypatch):
    """« Combien coûte un retrait ? » parlé en français : jamais la fiche fang du retrait."""
    monkeypatch.delenv("ASSISTANT_API_KEY", raising=False)
    monkeypatch.setattr(voice_router, "transcribe_audio", _dual_stt("Combien coûte un retrait ?", "Combien coûte un retrait ?"))
    monkeypatch.setattr(audio_faq, "enabled", lambda: False)
    monkeypatch.setattr(text_faq, "choose_faq", lambda texts, language="fang": audio_faq.Choice("FQ-008", 1.0, texts[0], engine="llm"))
    r = _post_turn(TestClient(app), "fr")
    assert r.status_code == 200
    body = r.json()
    assert body["detectedLanguage"] == "fr" and body.get("persona") is None
    assert not any(s.startswith("text_faq") for s in body["steps"])


def test_without_the_lexicon_the_no_french_rule_is_off(monkeypatch):
    """Image sans le jeu de données : la règle « aucun français des deux côtés » ne doit pas
    prendre une phrase française pour du fang (cause du « AYEM ne parle plus » en production)."""
    monkeypatch.delenv("ASSISTANT_API_KEY", raising=False)
    monkeypatch.setattr(voice_router, "french_lexicon_ready", lambda: False)
    monkeypatch.setattr(voice_router, "french_share", lambda text: 0.0)
    monkeypatch.setattr(voice_router, "transcribe_audio", _dual_stt("Combien coûte un retrait ?", "Combien coûte un retrait ?"))
    monkeypatch.setattr(audio_faq, "enabled", lambda: False)
    monkeypatch.setattr(text_faq, "choose_faq", lambda texts, language="fang": audio_faq.Choice("FQ-008", 1.0, texts[0], engine="llm"))
    r = _post_turn(TestClient(app), "fr")
    assert r.json()["detectedLanguage"] == "fr"


# --- Transcription en chaîne : Groq saturé → OpenAI → Gemini --------------------

def test_stt_falls_through_groq_then_openai_then_gemini(monkeypatch):
    import httpx as _httpx

    monkeypatch.setenv("GROQ_API_KEY", "g")
    monkeypatch.setenv("OPENAI_API_KEY", "o")
    monkeypatch.delenv("FANG_STT_URL", raising=False)
    voice._VOICE_COOLDOWN.clear()
    calls: list[str] = []

    def refused(url, key, model, audio, fname, mime, cfg):
        calls.append(url)
        req = _httpx.Request("POST", url)
        raise _httpx.HTTPStatusError("429", request=req, response=_httpx.Response(429, request=req))

    monkeypatch.setattr(voice, "_whisper_request", refused)
    monkeypatch.setattr(voice, "gemini_configured", lambda: True)
    monkeypatch.setattr(voice, "_transcribe_gemini", lambda *a, **k: ("Combien coûte un retrait ?", "gemini_stt"))
    text, engine = voice.transcribe_audio(b"RIFF" + b"\0" * 64, "q.wav", "fr")
    assert (text, engine) == ("Combien coûte un retrait ?", "gemini_stt")
    assert ["groq" in calls[0], "openai" in calls[1]] == [True, True]
    # OpenAI refusé (crédit) : mis en pause, le tour suivant ne l'essaie plus.
    calls.clear()
    voice.transcribe_audio(b"RIFF" + b"\0" * 64, "q.wav", "fr")
    assert len(calls) == 1 and "groq" in calls[0]
    voice._VOICE_COOLDOWN.clear()


def test_stt_second_engine_answers_when_groq_is_saturated(monkeypatch):
    import httpx as _httpx

    monkeypatch.setenv("GROQ_API_KEY", "g")
    monkeypatch.setenv("OPENAI_API_KEY", "o")
    voice._VOICE_COOLDOWN.clear()

    def groq_down(url, *a, **k):
        if "groq" in url:
            req = _httpx.Request("POST", url)
            raise _httpx.HTTPStatusError("429", request=req, response=_httpx.Response(429, request=req))
        return "Bonjour"

    monkeypatch.setattr(voice, "_whisper_request", groq_down)
    assert voice.transcribe_audio(b"RIFF" + b"\0" * 64, "q.wav", "fr") == ("Bonjour", "openai_whisper")
