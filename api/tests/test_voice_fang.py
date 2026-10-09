"""Hooks TTS/STT fang : respellisation avant synthèse, pas de « lis en français »."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.language import fang_stt_configured, tts_language  # noqa: E402
from app.live_ws import _system_instruction  # noqa: E402
from app.voice import _STT_PROMPT_FANG, for_tts, gemini_speak_prompt, stt_request_config  # noqa: E402


def test_tts_language_keeps_fang_for_respelling():
    """« fang » ne désigne pas une locale de moteur : il déclenche la
    respellisation de `for_tts()` avant la synthèse Gemini."""
    assert tts_language("fang") == "fang"
    assert tts_language("en") == "en"
    assert tts_language("punu") == "fr"


def test_for_tts_fang_keeps_french_ussd():
    spoken = for_tts("O-ne louai *555#", "fang")
    assert "étoile" in spoken
    assert "dièse" in spoken
    prompt = gemini_speak_prompt("Ma kùmù *555#", "fang")
    assert "lis à voix haute en français" not in prompt.lower()
    assert "do not translate" in prompt.lower()
    fr = gemini_speak_prompt("Bonjour", "fr")
    assert "french" in fr.lower() and fr.rstrip().endswith("Bonjour")
    # Seul le bloc TRANSCRIPT est lu : la consigne n'est jamais en prose devant le texte.
    for text in (prompt, fr, gemini_speak_prompt("Hello", "en")):
        assert "#### TRANSCRIPT\n" in text and text.startswith("# AUDIO PROFILE:")


def test_stt_fang_does_not_force_french_locale():
    cfg = stt_request_config("fang")
    assert cfg["whisper_language"] is None
    assert "kùmù" in (cfg["prompt"] or "")
    assert "lôme mwaan" in (cfg["prompt"] or "")
    assert cfg["prompt"] == _STT_PROMPT_FANG
    fr = stt_request_config("fr")
    assert fr["whisper_language"] == "fr"


def test_stt_fang_uses_checkpoint_env(monkeypatch):
    monkeypatch.setenv("FANG_STT_MODEL", "whisper-fang-ntumu-lora")
    monkeypatch.setenv("FANG_STT_URL", "http://127.0.0.1:8080/v1/audio/transcriptions")
    assert fang_stt_configured()
    cfg = stt_request_config("fang")
    assert cfg["model"] == "whisper-fang-ntumu-lora"
    assert cfg["url"] == "http://127.0.0.1:8080/v1/audio/transcriptions"


def test_prepare_whisper_and_clone_refuse_without_wavs():
    prep = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "voice_fang" / "prepare_whisper_jsonl.py")],
        cwd=ROOT,
        capture_output=True,
        text=True,
    )
    assert prep.returncode == 2, prep.stderr
    synth = subprocess.run(
        [
            sys.executable,
            str(ROOT / "scripts" / "voice_fang" / "prepare_whisper_jsonl.py"),
            "--synth-only",
        ],
        cwd=ROOT,
        capture_output=True,
        text=True,
    )
    assert synth.returncode == 1
    assert "seule source" in synth.stderr.lower() or "refus" in synth.stderr.lower()
    clone = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "voice_fang" / "clone_tts.py")],
        cwd=ROOT,
        capture_output=True,
        text=True,
    )
    assert clone.returncode == 2, clone.stderr
    adapt = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "voice_fang" / "adapt_whisper.py")],
        cwd=ROOT,
        capture_output=True,
        text=True,
    )
    assert adapt.returncode == 2, adapt.stderr


# --- Noms propres annoncés au moteur de transcription ----------------------

def test_trigger_names_reach_every_stt_prompt():
    """Whisper n'écrit un nom que s'il l'a vu passer.

    Sans « Obiang » dans l'amorce, la transcription donnait « O bien » et le
    personnage ne répondait jamais à la voix. Les termes viennent du corpus,
    donc une fiche ajoutée est annoncée au moteur sans qu'on y pense.
    """
    from app import voice
    from app.fang_demo import trigger_terms

    termes = trigger_terms()
    assert "Obiang" in termes
    assert "Mbolo Obiang" in termes, "la phrase entière compte autant que le mot"
    # FR et EN seulement. Le premier tour vocal part en français — le front ne
    # connaît pas encore la langue — donc c'est là que le déclencheur sert.
    for amorce in (voice._STT_PROMPT_FR, voice._STT_PROMPT_EN):
        assert "obiang" in amorce.lower()


def test_the_fang_prompt_is_left_untouched():
    """L'amorce fang ne supporte pas qu'on la bouscule.

    Y insérer les déclencheurs l'a fait dépasser son plafond, et la queue
    tronquée a suffi à faire boucler Whisper : la question du plafond de compte
    se transcrivait « Mbolo, Akiba, Mbolo, Akiba… » au lieu de « Nso lani yè
    konte yue ». Elle reste donc exactement celle que le lexique produit.
    """
    from app import voice
    from app.fang_pronunciation import stt_prompt

    attendu = stt_prompt()
    if not attendu:
        pytest.skip("lexique absent ici")
    assert voice._STT_PROMPT_FANG == attendu


def test_the_fang_prompt_keeps_its_full_lexicon():
    """Mesuré : raccourcie, l'amorce fang fait boucler Whisper.

    À 418 et 282 caractères, la transcription de vrai audio humain dégénère en
    « Mbolo, Mbolo, Mbolo… ». C'est le lexique au complet qui tient le moteur.
    Ce test empêche de la rogner pour gagner de la place.
    """
    from app import voice

    assert len(voice._STT_PROMPT_FANG) >= 500, len(voice._STT_PROMPT_FANG)
