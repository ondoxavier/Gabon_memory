"""Réponses fang enregistrées : lecture du WAV cabine à la place du TTS."""

from __future__ import annotations

import base64
import json
import sys
import wave
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import assistant as assistant_mod  # noqa: E402
from app import canned_audio  # noqa: E402
from app.assistant import compose_chat  # noqa: E402
from app.knowledge import reload_docs  # noqa: E402


def _write_wav(path: Path, seconds: float = 0.3) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(16000)
        w.writeframes(b"\x00\x00" * int(16000 * seconds))


@pytest.fixture
def cabine(tmp_path, monkeypatch):
    items = [
        {"faq_id": "FQ-016", "wav_relpath": "wav/ayem_fang/fq_fang_016.wav",
         "statut_audio": "controle", "statut_texte": "ok", "notes": "", "speaker_id": "ayem_fang_01"},
        {"faq_id": "FQ-013", "wav_relpath": "wav/ayem_fang/fq_fang_013.wav",
         "statut_audio": "a_enregistrer", "statut_texte": "draft",
         "notes": "audio converti, texte natif non validé", "speaker_id": "ayem_fang_01"},
        {"faq_id": "FQ-007", "wav_relpath": "wav/ayem_fang/fq_fang_007.wav",
         "statut_audio": "a_enregistrer", "statut_texte": "ok",
         "notes": "synthèse elevenlabs 2026-10-01 ; pas pour le STT", "speaker_id": "tts_clone"},
        {"faq_id": "FQ-036", "wav_relpath": "wav/ayem_fang/fq_fang_036.wav",
         "statut_audio": "a_enregistrer", "statut_texte": "draft",
         "notes": "ne pas jouer : montant fixe", "speaker_id": "ayem_fang_01"},
        {"faq_id": "FQ-004", "wav_relpath": "wav/ayem_fang/fq_fang_004.wav",
         "statut_audio": "controle", "statut_texte": "ok", "notes": ""},  # WAV absent
    ]
    lot = tmp_path / "lot1" / "fang"
    lot.mkdir(parents=True)
    (lot / "reponses.json").write_text(json.dumps({"items": items}), encoding="utf-8")
    for fid in ("016", "013", "007", "036"):
        _write_wav(tmp_path / "wav" / "ayem_fang" / f"fq_fang_{fid}.wav")
    monkeypatch.setattr(canned_audio, "CABINE_DIRS", [tmp_path])
    monkeypatch.delenv("FANG_RECORDED_AUDIO", raising=False)
    monkeypatch.delenv("FANG_RECORDED_STRICT", raising=False)
    canned_audio.reload()
    yield tmp_path
    canned_audio.reload()


def test_index_only_lists_existing_wavs(cabine):
    idx = canned_audio.index("fang")
    assert set(idx) == {"FQ-016", "FQ-013", "FQ-007", "FQ-036"}
    assert idx["FQ-016"].engine == "fang-recorded"
    assert idx["FQ-007"].engine == "fang-synth"
    assert idx["FQ-036"].blocked


def test_find_default_plays_draft_but_not_blocked(cabine):
    assert canned_audio.find("FQ-013") is not None
    assert canned_audio.find("FQ-036") is None
    assert canned_audio.find("FQ-004") is None
    assert canned_audio.find("") is None


def test_strict_requires_validated_text_and_audio(cabine, monkeypatch):
    monkeypatch.setenv("FANG_RECORDED_STRICT", "1")
    assert canned_audio.find("FQ-016") is not None
    assert canned_audio.find("FQ-013") is None
    assert canned_audio.find("FQ-007") is None


def test_disabled_by_env(cabine, monkeypatch):
    monkeypatch.setenv("FANG_RECORDED_AUDIO", "0")
    assert canned_audio.find("FQ-016") is None


def test_payload_is_wav(cabine):
    audio = canned_audio.recorded_audio_b64("FQ-016")
    assert audio and audio["audio_mime"] == "audio/wav"
    assert audio["tts_engine"] == "fang-recorded"
    assert base64.b64decode(audio["audio_base64"])[:4] == b"RIFF"


def test_chat_serves_recorded_wav_for_canned_faq(cabine, monkeypatch):
    reload_docs()

    def _no_tts(*_a, **_k):  # noqa: ANN001
        raise AssertionError("le TTS ne doit pas être appelé quand un WAV cabine existe")

    monkeypatch.setattr(assistant_mod, "maybe_tts_b64", _no_tts)
    out = compose_chat(
        "Réabonnement Canal+ e ne tant yè?",
        conversation_id=None,
        user_id=None,
        language_hint="fang",
        include_audio=True,
    )
    assert out.engine == "fang-canned"
    assert out.tts_engine == "fang-recorded"
    assert out.audio_mime == "audio/wav"
    assert "speak_fang_recorded" in out.steps


def test_chat_falls_back_to_tts_without_wav(cabine, monkeypatch):
    reload_docs()
    calls: list[str] = []

    def _fake_tts(text, language, *, enabled=True):  # noqa: ANN001
        calls.append(language)
        return {"audio_base64": "", "audio_mime": "", "tts_engine": "none"}

    monkeypatch.setattr(assistant_mod, "maybe_tts_b64", _fake_tts)
    out = compose_chat(
        "Ba lôme mwaan, e Gabon yè?",
        conversation_id=None,
        user_id=None,
        language_hint="fang",
        include_audio=True,
    )
    assert out.engine == "fang-canned"
    assert calls, "sans WAV cabine, le TTS reste la voie normale"
    assert out.tts_engine == "none"


# --- Variables : découpage + valeur prononcée --------------------------------

def _tone_speaker(text):  # noqa: ANN001
    import array
    import math

    rate = 24000  # fréquence différente du WAV cabine : vérifie le rééchantillonnage
    pcm = array.array("h", (int(3000 * math.sin(2 * math.pi * 440 * i / rate)) for i in range(int(rate * 0.2))))
    _tone_speaker.last = text  # type: ignore[attr-defined]
    return canned_audio._wav_bytes(pcm, rate), "audio/wav"


@pytest.fixture
def cabine_variables(tmp_path, monkeypatch):
    items = [
        {"faq_id": "FQ-036", "wav_relpath": "wav/ayem_fang/fq_fang_036.wav",
         "statut_audio": "controle", "statut_texte": "ok", "notes": "",
         "texte_natif": "E solde Moov Money wué a ne {solde} Franc CFA.",
         "decoupage": "solde=0.40-0.60"},
        {"faq_id": "FQ-032", "wav_relpath": "wav/ayem_fang/fq_fang_032.wav",
         "statut_audio": "controle", "statut_texte": "ok", "notes": "",
         "texte_natif": "Agence e ne {adresse}.", "decoupage": ""},
    ]
    lot = tmp_path / "lot1" / "fang"
    lot.mkdir(parents=True)
    (lot / "reponses.json").write_text(json.dumps({"items": items}), encoding="utf-8")
    for fid in ("036", "032"):
        _write_wav(tmp_path / "wav" / "ayem_fang" / f"fq_fang_{fid}.wav", seconds=1.0)
    monkeypatch.setattr(canned_audio, "CABINE_DIRS", [tmp_path])
    monkeypatch.delenv("FANG_RECORDED_AUDIO", raising=False)
    monkeypatch.delenv("FANG_RECORDED_STRICT", raising=False)
    canned_audio.reload()
    yield tmp_path
    canned_audio.reload()


def test_fr_number_words():
    assert canned_audio.fr_number_words(0) == "zéro"
    assert canned_audio.fr_number_words(21) == "vingt et un"
    assert canned_audio.fr_number_words(71) == "soixante et onze"
    assert canned_audio.fr_number_words(80) == "quatre-vingts"
    assert canned_audio.fr_number_words(99) == "quatre-vingt-dix-neuf"
    assert canned_audio.fr_number_words(200) == "deux cents"
    assert canned_audio.fr_number_words(1000) == "mille"
    assert canned_audio.fr_number_words(12500) == "douze mille cinq cents"
    assert canned_audio.fr_number_words(1_000_000) == "un million"
    assert canned_audio.spoken_value("solde", "12 500") == "douze mille cinq cents"
    assert canned_audio.spoken_value("adresse", "Boulevard Triomphal") == "Boulevard Triomphal"


def test_parse_and_format_decoupage():
    spans = canned_audio.parse_decoupage("solde=0,95-1.30 ; adresse=2.1-3.4")
    assert spans == {"solde": (0.95, 1.30), "adresse": (2.1, 3.4)}
    assert canned_audio.format_decoupage(spans) == "solde=0.95-1.30;adresse=2.10-3.40"
    assert canned_audio.parse_decoupage("solde=2.0-1.0") == {}


def test_render_splices_value_into_recording(cabine_variables):
    out = canned_audio.render("FQ-036", {"solde": "12 500"}, "fang", speak=_tone_speaker)
    assert out and out["tts_engine"] == "fang-recorded+valeur"
    assert out["text"] == "E solde Moov Money wué a ne 12 500 Franc CFA."
    assert _tone_speaker.last == "douze mille cinq cents"
    pcm, rate = canned_audio._read_wav_bytes(base64.b64decode(out["audio_base64"]))
    assert rate == 16000
    # 0.40 s avant + 2 × 0.06 s de jointure + 0.20 s de valeur + 0.40 s après
    assert abs(len(pcm) / rate - 1.12) < 0.02


def test_render_requires_decoupage_and_mutes_unknown_values(cabine_variables):
    # Règle voix : sans valeur connue, le fichier reste servi ; la plage de la valeur
    # devient un silence et la valeur s'affiche « … » (jamais de resynthèse complète).
    muted = canned_audio.render("FQ-036", {}, "fang", speak=_tone_speaker)
    assert muted and muted["tts_engine"].endswith("+valeur_muette") and "…" in muted["text"]
    # Sans découpage, aucune plage à remplacer : pas de rendu.
    assert canned_audio.render("FQ-032", {"adresse": "Louis"}, "fang", speak=_tone_speaker) is None
    rec = canned_audio.find("FQ-032")
    assert rec and rec.variables == ["adresse"] and not rec.renderable


def test_chat_renders_balance_with_recording(cabine_variables, monkeypatch):
    reload_docs()
    monkeypatch.setattr(canned_audio, "_default_speak", _tone_speaker)
    monkeypatch.setattr(assistant_mod, "canned_values", lambda _uid, _balance=None: {"solde": "12 500"})
    monkeypatch.setattr(assistant_mod, "maybe_tts_b64", lambda *_a, **_k: (_ for _ in ()).throw(AssertionError("TTS inattendu")))
    out = compose_chat(
        "E solde Moov Money me bele a ne tant yè?",
        conversation_id=None,
        user_id=None,
        language_hint="fang",
        include_audio=True,
    )
    assert out.engine == "fang-canned"
    assert out.tts_engine == "fang-recorded+valeur"
    assert "12 500" in out.message and "{solde}" not in out.message
    assert "speak_fang_recorded_valeur" in out.steps


def test_canned_values_from_demo_account():
    from app import mock_accounts

    acc_id = next(iter(mock_accounts._accounts()))
    values = assistant_mod.canned_values(acc_id)
    assert set(values) == {"solde"}
    assert values["solde"].replace(" ", "").isdigit()


# --- Voix de la valeur recollée : un homme proche du personnage ---------------

def test_value_is_spoken_by_the_persona_male_voice(cabine_variables, monkeypatch):
    """Un montant recollé dans la prise d'OBIANG est dit par une voix d'homme,
    jamais par la voix féminine d'Ayem."""
    from app import voice

    canned_audio._SPOKEN_CACHE.clear()
    asked: list[tuple[str, str]] = []

    def male(text, persona_id):
        asked.append((text, persona_id))
        audio, mime = _tone_speaker(text)
        return audio, mime, "gemini_male_value"

    monkeypatch.setattr(voice, "synthesize_persona_value", male)
    monkeypatch.setattr(voice, "synthesize_speech", lambda *a, **k: (_ for _ in ()).throw(AssertionError("voix d'Ayem")))
    out = canned_audio.render("FQ-036", {"solde": "12 500"}, "fang")
    assert out and out["tts_engine"] == "fang-recorded+valeur"
    assert asked == [("douze mille cinq cents", "obiang")]
    assert canned_audio.value_speaker_for("punu").__name__ == "speak"


def test_punu_value_uses_moussavou_voice(monkeypatch):
    from app import voice

    canned_audio._SPOKEN_CACHE.clear()
    asked: list[str] = []
    monkeypatch.setattr(voice, "synthesize_persona_value", lambda text, pid: (asked.append(pid), _tone_speaker(text))[1] + ("x",))
    canned_audio.value_speaker_for("punu")("mille")
    assert asked == ["moussavou"]


def test_myene_value_uses_igondjo_voice(monkeypatch):
    from app import voice

    canned_audio._SPOKEN_CACHE.clear()
    asked: list[str] = []
    monkeypatch.setattr(voice, "synthesize_persona_value", lambda text, pid: (asked.append(pid), _tone_speaker(text))[1] + ("x",))
    canned_audio.value_speaker_for("myene")("mille")
    assert asked == ["igondjo"]


def test_no_male_voice_mutes_the_value_never_a_female_voice(cabine_variables, monkeypatch):
    from app import voice

    canned_audio._SPOKEN_CACHE.clear()
    monkeypatch.setattr(voice, "synthesize_persona_value", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("quota")))
    monkeypatch.setattr(voice, "synthesize_speech", lambda *a, **k: (_ for _ in ()).throw(AssertionError("voix d'Ayem")))
    out = canned_audio.render("FQ-036", {"solde": "12 500"}, "fang")
    assert out and out["tts_engine"].endswith("+valeur_muette")
    assert "12 500" in out["text"]


def test_persona_value_voice_refuses_a_female_voice(monkeypatch):
    from app import voice

    monkeypatch.setenv("OBIANG_VALUE_VOICE", "Aoede")
    assert voice.persona_value_voice("obiang") == "Charon"
    monkeypatch.setenv("OBIANG_VALUE_VOICE", "Algenib")
    assert voice.persona_value_voice("obiang") == "Algenib"
    assert voice.persona_value_voice("moussavou") in voice.MALE_PREBUILT_VOICES
    # IGONDJO : voix d'homme distincte de celles d'OBIANG et de MOUSSAVOU.
    assert voice.persona_value_voice("igondjo") in voice.MALE_PREBUILT_VOICES
    assert voice.persona_value_voice("igondjo") not in {"Charon", "Iapetus"}
    monkeypatch.setenv("IGONDJO_VALUE_VOICE", "Kore")
    assert voice.persona_value_voice("igondjo") == "Puck"
    assert not (voice.MALE_PREBUILT_VOICES & voice.FEMALE_PREBUILT_VOICES)


def test_value_level_is_matched_to_the_recording():
    import array

    loud = array.array("h", [8000, -8000] * 400)
    soft = array.array("h", [4000, -4000] * 400)
    matched = canned_audio._match_level(soft, loud)
    assert abs(canned_audio._rms(matched) - canned_audio._rms(loud)) < 50
    # Gain borné : une valeur presque muette n'est pas amplifiée au-delà de ×3.
    faint = array.array("h", [600, -600] * 400)
    assert canned_audio._rms(canned_audio._match_level(faint, loud)) <= 600 * 3 + 1

