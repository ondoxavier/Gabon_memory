"""Voix française d'Ayem : une femme d'Afrique centrale, quel que soit le moteur."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import live_ws, voice  # noqa: E402


@pytest.fixture(autouse=True)
def _clean(monkeypatch):
    voice._VOICE_COOLDOWN.clear()
    # Sans clé de transcription, le contrôle « consigne entendue » ne part pas sur le réseau.
    for name in ("AYEM_VOICE_FR", "GEMINI_LIVE_VOICE_STYLE", "TTS_VOICE_COOLDOWN_SECONDS", "GROQ_API_KEY", "OPENAI_API_KEY"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("GEMINI_TTS_VOICE_ID", "voice_test")
    monkeypatch.setenv("ELEVENLABS_VOICE_ID", "eleven_test")
    monkeypatch.setenv("ELEVENLABS_API_KEY", "x")
    monkeypatch.setattr(voice, "gemini_configured", lambda: True)
    monkeypatch.setattr(voice, "candidate_keys", lambda: ["k1"])
    yield
    voice._VOICE_COOLDOWN.clear()


def _prebuilt_spy(monkeypatch):
    seen: dict = {}

    def fake_post(models, payload, timeout, label):
        seen["prompt"] = payload["contents"][0]["parts"][0]["text"]
        seen["voice"] = payload["generationConfig"]["speechConfig"]["voiceConfig"]["prebuiltVoiceConfig"]["voiceName"]
        return {"candidates": [{"content": {"parts": [{"inlineData": {"data": "AAAA", "mimeType": "audio/L16;rate=24000"}}]}}]}, "m", "k"

    monkeypatch.setattr(voice, "post_generate", fake_post)
    return seen


def _fail(*_a, **_k):
    raise RuntimeError("HTTP 429")


def test_french_prompt_and_designed_style_carry_the_central_african_accent():
    prompt = voice.gemini_speak_prompt("Bonjour", "fr").lower()
    assert "afrique centrale" in prompt and "femme" in prompt
    assert "afrique centrale" in voice._custom_voice_style("fr").lower()
    # Le fang et l'anglais ne reçoivent pas la consigne française.
    assert "afrique centrale" not in voice.gemini_speak_prompt("Mbolo", "fang").lower()
    assert "afrique centrale" not in voice._custom_voice_style("en").lower()


def test_designed_voice_first(monkeypatch):
    monkeypatch.setattr(voice, "_synthesize_custom_voice", lambda *a: (b"RIFFdesigned", "audio/wav", "gemini_custom_voice"))
    monkeypatch.setattr(voice, "_synthesize_elevenlabs", lambda *a: pytest.fail("ElevenLabs ne doit pas être appelé"))
    assert voice.synthesize_speech("Bonjour", "fr")[2] == "gemini_custom_voice"


def test_elevenlabs_clone_when_designed_voice_is_out_of_quota(monkeypatch):
    monkeypatch.setattr(voice, "_synthesize_custom_voice", _fail)
    monkeypatch.setattr(voice, "_synthesize_elevenlabs", lambda spoken, vid: (b"RIFFeleven", "audio/wav", "elevenlabs_voice"))
    assert voice.synthesize_speech("Bonjour", "fr")[2] == "elevenlabs_voice"


def test_guided_prebuilt_voice_last_and_failed_voices_are_skipped(monkeypatch):
    calls = {"custom": 0, "eleven": 0}

    def custom(*a):
        calls["custom"] += 1
        raise RuntimeError("HTTP 429")

    def eleven(*a):
        calls["eleven"] += 1
        raise RuntimeError("ElevenLabs HTTP 401")

    monkeypatch.setattr(voice, "_synthesize_custom_voice", custom)
    monkeypatch.setattr(voice, "_synthesize_elevenlabs", eleven)
    seen = _prebuilt_spy(monkeypatch)
    assert voice.synthesize_speech("Bonjour", "fr")[2] == "gemini_native_tts"
    assert "afrique centrale" in seen["prompt"].lower()
    # Tour suivant : les deux voix en échec sont en pause, pas de requête perdue.
    voice.synthesize_speech("Merci", "fr")
    assert calls == {"custom": 1, "eleven": 1}


def test_elevenlabs_is_french_only(monkeypatch):
    monkeypatch.setattr(voice, "_synthesize_custom_voice", _fail)
    monkeypatch.setattr(voice, "_synthesize_elevenlabs", lambda *a: pytest.fail("pas de clone français pour le fang"))
    _prebuilt_spy(monkeypatch)
    assert voice.synthesize_speech("Mbolo", "fang")[2] == "gemini_native_tts"


def test_live_french_instruction_asks_for_the_same_voice(monkeypatch):
    fr = live_ws._system_instruction("fr")
    assert "afrique centrale" in fr.lower()
    monkeypatch.setenv("GEMINI_LIVE_VOICE_STYLE", "none")
    assert "afrique centrale" not in live_ws._system_instruction("fr").lower()


def test_prebuilt_retries_once_on_an_empty_audio_answer(monkeypatch):
    monkeypatch.setattr(voice, "_synthesize_custom_voice", _fail)
    monkeypatch.setattr(voice, "_synthesize_elevenlabs", _fail)
    answers = iter([
        {"candidates": [{"content": {"parts": []}, "finishReason": "OTHER"}]},
        {"candidates": [{"content": {"parts": [{"inlineData": {"data": "AAAA", "mimeType": "audio/L16;rate=24000"}}]}}]},
    ])
    monkeypatch.setattr(voice, "post_generate", lambda *a, **k: (next(answers), "m", "k"))
    assert voice.synthesize_speech("Bonjour", "fr")[2] == "gemini_native_tts"


def test_spoken_instructions_are_detected_and_redone_on_the_text_alone(monkeypatch):
    monkeypatch.setattr(voice, "_instructions_heard", lambda wav, language: False)
    """Audio de 33 s pour une phrase de 9 s : la consigne a été lue, on refait sur le texte seul."""
    monkeypatch.setattr(voice, "_synthesize_custom_voice", _fail)
    monkeypatch.setattr(voice, "_synthesize_elevenlabs", _fail)
    prompts: list[str] = []

    def fake_wav(prompt, voice_name, models):
        prompts.append(prompt)
        seconds = 33 if len(prompts) == 1 else 8
        return voice._pcm_to_wav(b"\x00\x00" * 24000 * seconds, sample_rate=24000)

    monkeypatch.setattr(voice, "_prebuilt_wav", fake_wav)
    text = "Bonjour, je suis Ayem, votre assistante Moov Money. Pour connaître votre solde, composez *555#."
    wav, _mime, engine = voice.synthesize_speech(text, "fr")
    assert engine == "gemini_native_tts" and voice._wav_seconds(wav) == 8
    assert "#### TRANSCRIPT" in prompts[0] and "TRANSCRIPT" not in prompts[1]


def test_normal_length_audio_is_kept(monkeypatch):
    monkeypatch.setattr(voice, "_instructions_heard", lambda wav, language: False)
    monkeypatch.setattr(voice, "_synthesize_custom_voice", _fail)
    monkeypatch.setattr(voice, "_synthesize_elevenlabs", _fail)
    calls = []
    monkeypatch.setattr(
        voice, "_prebuilt_wav",
        lambda p, v, m: calls.append(p) or voice._pcm_to_wav(b"\x00\x00" * 24000 * 7, sample_rate=24000),
    )
    voice.synthesize_speech("Bonjour, je suis Ayem, votre assistante Moov Money. Composez *555#.", "fr")
    assert len(calls) == 1


def test_a_partly_spoken_instruction_is_caught_by_transcription(monkeypatch):
    """Seule la première ligne de la consigne est lue : la durée ne le voit pas, la retranscription si."""
    monkeypatch.setattr(voice, "_synthesize_custom_voice", _fail)
    monkeypatch.setattr(voice, "_synthesize_elevenlabs", _fail)
    monkeypatch.setenv("GROQ_API_KEY", "x")
    prompts: list[str] = []
    monkeypatch.setattr(
        voice, "_prebuilt_wav",
        lambda p, v, m: prompts.append(p) or voice._pcm_to_wav(b"\x00\x00" * 24000 * 9, sample_rate=24000),
    )
    heard = iter(["Audio profile. Bonjour, je suis Ayem.", "Bonjour, je suis Ayem."])
    monkeypatch.setattr(voice, "transcribe_audio", lambda *a, **k: (next(heard), "groq_whisper"))
    voice.synthesize_speech("Bonjour, je suis Ayem, votre assistante Moov Money. Composez *555#.", "fr")
    assert len(prompts) == 2 and "TRANSCRIPT" not in prompts[1]


def test_prompts_have_no_prose_before_the_notes():
    for lang in ("fr", "en", "fang"):
        prompt = voice.gemini_speak_prompt("Bonjour", lang)
        assert prompt.startswith("# AUDIO PROFILE:") and "#### TRANSCRIPT\nBonjour" in prompt
