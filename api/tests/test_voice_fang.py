"""Hooks TTS/STT fang : respellisation avant synthèse, pas de « lis en français »."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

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
