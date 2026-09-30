"""Hooks TTS/STT fang : repli FR tant qu’il n’y a pas de clone ; pas de « lis en français »."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.language import fang_stt_configured, fang_tts_configured, tts_language  # noqa: E402
from app.live_ws import _system_instruction, live_use_elevenlabs  # noqa: E402
from app.voice import _STT_PROMPT_FANG, for_tts, gemini_speak_prompt, stt_request_config  # noqa: E402


def test_tts_language_fang_defaults_to_fr(monkeypatch):
    monkeypatch.delenv("ELEVENLABS_FANG_VOICE_ID", raising=False)
    monkeypatch.delenv("ELEVENLABS_API_KEY", raising=False)
    assert tts_language("fang") == "fr"
    assert tts_language("en") == "en"
    assert not fang_tts_configured()


def test_tts_language_fang_when_clone_configured(monkeypatch):
    monkeypatch.setenv("ELEVENLABS_API_KEY", "test-key")
    monkeypatch.setenv("ELEVENLABS_FANG_VOICE_ID", "fang-voice")
    assert fang_tts_configured()
    assert tts_language("fang") == "fang"


def test_for_tts_fang_keeps_french_ussd():
    spoken = for_tts("O-ne louai *555#", "fang")
    assert "étoile" in spoken
    assert "dièse" in spoken
    prompt = gemini_speak_prompt("Ma kùmù *555#", "fang")
    assert "lis à voix haute en français" not in prompt.lower()
    assert "sans le traduire" in prompt.lower()
    fr = gemini_speak_prompt("Bonjour", "fr")
    assert "lis à voix haute en français" in fr.lower()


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


def test_live_fang_tts_bridge_only_when_clone(monkeypatch):
    monkeypatch.delenv("LIVE_ELEVENLABS", raising=False)
    monkeypatch.delenv("ELEVENLABS_FANG_VOICE_ID", raising=False)
    monkeypatch.delenv("ELEVENLABS_API_KEY", raising=False)
    assert live_use_elevenlabs("fang") is False
    monkeypatch.setenv("ELEVENLABS_API_KEY", "test-key")
    monkeypatch.setenv("ELEVENLABS_FANG_VOICE_ID", "fang-voice")
    assert live_use_elevenlabs("fang") is True
    assert live_use_elevenlabs("fr") is False
    monkeypatch.setenv("LIVE_FANG_TTS", "0")
    assert live_use_elevenlabs("fang") is False


def test_live_system_native_voice_when_configured(monkeypatch):
    monkeypatch.delenv("ELEVENLABS_FANG_VOICE_ID", raising=False)
    monkeypatch.delenv("ELEVENLABS_API_KEY", raising=False)
    text = _system_instruction("fang", "")
    assert "lis à voix haute en français" not in text.lower()
    monkeypatch.setenv("ELEVENLABS_API_KEY", "test-key")
    monkeypatch.setenv("ELEVENLABS_FANG_VOICE_ID", "fang-voice")
    text2 = _system_instruction("fang", "")
    assert "voix native ntumu" in text2.lower()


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


# --- La voix clonée n'est pas une voix fang --------------------------------

def test_cloned_voice_is_refused_for_fang_without_a_fang_clone(monkeypatch):
    """Sans clone ntumu, le fang ne doit pas emprunter la voix d'Ayem.

    La voix clonée l'a été sur du français : lui faire lire du fang donne une
    prononciation fausse portée par la bonne voix, ce qui est plus trompeur
    qu'une voix neutre.
    """
    from app import voice

    monkeypatch.setenv("ELEVENLABS_API_KEY", "clé-de-test")
    monkeypatch.setenv("ELEVENLABS_VOICE_ID", "voix-fr")
    monkeypatch.delenv("ELEVENLABS_FANG_VOICE_ID", raising=False)

    assert voice.elevenlabs_for("fr") is True
    assert voice.elevenlabs_for("en") is True
    assert voice.elevenlabs_for("fang") is False


def test_cloned_voice_is_used_for_fang_once_a_fang_clone_exists(monkeypatch):
    from app import voice

    monkeypatch.setenv("ELEVENLABS_API_KEY", "clé-de-test")
    monkeypatch.setenv("ELEVENLABS_VOICE_ID", "voix-fr")
    monkeypatch.setenv("ELEVENLABS_FANG_VOICE_ID", "voix-ntumu")

    assert voice.elevenlabs_for("fang") is True


def test_turn_and_live_agree_on_the_fang_voice(monkeypatch):
    """Les deux chemins doivent sonner pareil : même règle, même décision."""
    from app import voice
    from app.live_ws import live_use_elevenlabs

    monkeypatch.setenv("ELEVENLABS_API_KEY", "clé-de-test")
    monkeypatch.setenv("ELEVENLABS_VOICE_ID", "voix-fr")
    monkeypatch.delenv("ELEVENLABS_FANG_VOICE_ID", raising=False)
    monkeypatch.delenv("LIVE_ELEVENLABS", raising=False)
    assert voice.elevenlabs_for("fang") == live_use_elevenlabs("fang") is False

    monkeypatch.setenv("ELEVENLABS_FANG_VOICE_ID", "voix-ntumu")
    assert voice.elevenlabs_for("fang") == live_use_elevenlabs("fang") is True
