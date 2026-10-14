"""Secours du Live : Grok (xAI) / OpenAI en temps réel, vus comme Gemini par la session."""

from __future__ import annotations

import asyncio
import base64
import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import live_canned, live_realtime, live_ws  # noqa: E402

from test_live_session_rules import SegmentVad, ScriptedClient, _audio, _index  # noqa: E402
from test_ws_live_auth import SECRET  # noqa: E402


# ------------------------------------------------------------- traduction
def _adapter(name="xai"):
    p = live_realtime.Provider(name, "wss://x", "k", "m", 16000 if name == "xai" else 24000, "Ara" if name == "xai" else "marin")
    return live_realtime.RealtimeAsGemini(p, ws=None)


def test_realtime_events_become_gemini_messages():
    a = _adapter()
    assert a.translate({"type": "input_audio_buffer.speech_started"}) == []  # personne ne parlait
    assert a.translate({"type": "response.created"}) == []
    assert a.translate({"type": "response.output_audio.delta", "delta": "QUJD"}) == [
        {"serverContent": {"modelTurn": {"parts": [{"inlineData": {"mimeType": "audio/pcm;rate=24000", "data": "QUJD"}}]}}}
    ]
    assert a.translate({"type": "input_audio_buffer.speech_started"}) == [{"serverContent": {"interrupted": True}}]
    assert a.translate({"type": "response.output_audio_transcript.delta", "delta": "Le coût"}) == [
        {"serverContent": {"outputTranscription": {"text": "Le coût"}}}
    ]
    assert a.translate({"type": "response.done"}) == [{"serverContent": {"turnComplete": True}}]


def test_user_transcript_is_sent_once_per_item():
    """xAI renvoie la transcription finale plusieurs fois pour un même élément."""
    a = _adapter()
    ev = {"type": "conversation.item.input_audio_transcription.completed", "item_id": "i1", "transcript": "Combien coûte un retrait ?"}
    assert a.translate(ev) == [{"serverContent": {"inputTranscription": {"text": " Combien coûte un retrait ?"}}}]
    assert a.translate(ev) == [] and a.translate(dict(ev)) == []


def test_growing_user_transcript_sends_only_the_new_words():
    """Mesuré le 8 oct. 2026 : « Combien » d'abord, puis la phrase entière."""
    a = _adapter()
    def ev(t, ty="completed"):
        return {"type": f"conversation.item.input_audio_transcription.{ty}", "item_id": "i1", "transcript": t}
    out = a.translate(ev("Combien")) + a.translate(ev("Combien coûte un retrait ?", "updated")) + a.translate(ev("Combien coûte un retrait ?"))
    text = "".join(m["serverContent"]["inputTranscription"]["text"] for m in out)
    assert text == " Combien coûte un retrait ?"


def test_openai_input_is_resampled_to_24k():
    pcm16 = base64.b64encode(b"\x10\x00" * 1600).decode()  # 100 ms à 16 kHz
    assert len(base64.b64decode(live_realtime.resample_16k(pcm16, 24000))) == 2 * 2400
    assert live_realtime.resample_16k(pcm16, 16000) == pcm16


@pytest.mark.parametrize("name,configured", [("xai", "Rex"), ("xai", "Leo"), ("xai", ""), ("openai", "cedar"), ("openai", "echo")])
def test_fallback_voice_is_always_female(monkeypatch, name, configured):
    monkeypatch.setenv("XAI_GROK_API_MOOV", "k")
    monkeypatch.setenv("OPENAI_API_KEY", "k")
    monkeypatch.setenv("XAI_LIVE_VOICE", configured)
    monkeypatch.setenv("OPENAI_LIVE_VOICE", configured)
    p = live_realtime.provider(name)
    assert p and p.voice in live_realtime.FEMALE_VOICES[name]
    assert live_realtime.session_payload(p, "x")["session"]["audio"]["output"]["voice"] == p.voice


# --------------------------------------------- session complète sur Grok
class FakeRealtime:
    """xAI Realtime scripté : répond au session.update, puis rejoue des événements."""

    def __init__(self, script):
        self.script = list(script)
        self.sent: list[dict] = []
        self._configured = asyncio.Event()

    async def send(self, data: str) -> None:
        msg = json.loads(data)
        self.sent.append(msg)
        if msg.get("type") == "session.update":
            self._configured.set()

    async def recv(self) -> str:
        await self._configured.wait()
        return json.dumps({"type": "session.updated", "session": {}})

    async def close(self) -> None:
        return None

    def __aiter__(self):
        return self._stream()

    async def _stream(self):
        for delay, ev in self.script:
            await asyncio.sleep(delay)
            yield json.dumps(ev)
        await asyncio.sleep(3600)


def _grok_audio():
    return {"type": "response.output_audio.delta", "delta": base64.b64encode(b"\x01\x00" * 2400).decode()}


def test_live_falls_back_to_grok_and_keeps_the_voice_rules(monkeypatch):
    import websockets

    monkeypatch.setenv("SESSION_SECRET", SECRET)
    monkeypatch.delenv("ASSISTANT_API_KEY", raising=False)
    monkeypatch.setenv("GEMINI_API_KEY", "test")
    monkeypatch.setenv("XAI_GROK_API_MOOV", "test-xai")
    monkeypatch.setenv("LIVE_CANNED_DEBOUNCE_SECONDS", "5")
    monkeypatch.setattr(live_canned, "EnergyVad", SegmentVad)
    monkeypatch.setattr(live_canned, "pcm_to_wav", lambda pcm, rate: pcm)
    live_realtime._COOLDOWN.clear()
    fang_plan = live_canned.plan_for_faq("FQ-004", "ci", "fang", None)
    monkeypatch.setattr(live_canned, "plan_for_audio", lambda wav, user, balance: fang_plan if wav.startswith(b"SEG1") else None)

    grok = FakeRealtime([
        (0.6, {"type": "conversation.item.input_audio_transcription.completed", "item_id": "a", "transcript": "Balo moi ye gabon."}),
        (0.0, {"type": "conversation.item.input_audio_transcription.completed", "item_id": "a", "transcript": "Balo moi ye gabon."}),
        (0.1, {"type": "response.created"}),
        (0.0, _grok_audio()),
        (0.1, {"type": "response.done"}),
        (0.9, {"type": "conversation.item.input_audio_transcription.completed", "item_id": "b", "transcript": "Combien coûte un retrait ?"}),
        (0.1, {"type": "response.created"}),
        (0.0, _grok_audio()),
        (0.1, {"type": "response.done"}),
    ])

    async def fake_connect(url, *a, **k):
        if "generativelanguage" in url:
            raise OSError("quota Gemini épuisé")
        assert "x.ai" in url and k.get("additional_headers", {}).get("Authorization") == "Bearer test-xai"
        return grok

    monkeypatch.setattr(websockets, "connect", fake_connect)
    client = ScriptedClient([
        (0.0, {"type": "start", "language": "fr", "userId": "ci"}),
        (0.1, _audio(b"SEG1 question fang")),
        (0.3, _audio(b"SEG2 fin de la question fang")),
        (1.2, _audio(b"SEG3 combien coute un retrait")),
    ], tail=1.2)
    asyncio.run(asyncio.wait_for(live_ws.live_voice_session(client, "fr"), timeout=15))
    received = client.received

    ready = next(m for m in received if m.get("type") == "ready")
    # Ni fournisseur ni modèle envoyés au navigateur (contrat C4) : le secours sur
    # Grok se vérifie sur la connexion elle-même.
    assert "provider" not in ready and "model" not in ready
    assert any(m.get("type") == "session.update" for m in grok.sent)
    update = next(m for m in grok.sent if m.get("type") == "session.update")["session"]
    assert update["audio"]["output"]["voice"] in live_realtime.FEMALE_VOICES["xai"]
    assert any(m.get("type") == "input_audio_buffer.append" for m in grok.sent)

    start = _index(received, lambda m: m.get("type") == "persona" and (m.get("persona") or {}).get("name") == "OBIANG")
    french = _index(received, lambda m: m.get("type") == "transcript" and m.get("role") == "user" and "Combien" in m.get("text", ""))
    fang_turn, french_turn = received[start:french], received[french:]
    assert any(m.get("type") == "audio" and "recorded" in (m.get("engine") or "") for m in fang_turn)
    assert not [m for m in fang_turn if m.get("type") == "audio" and not m.get("engine")], "Grok parle par-dessus OBIANG"
    assert not [m for m in fang_turn if m.get("type") == "persona" and m.get("persona") is None]
    assert any(m.get("type") == "persona" and m.get("persona") is None for m in french_turn)
    assert any(m.get("type") == "audio" and not m.get("engine") for m in french_turn), "AYEM muette sur Grok"


# ------------------------------- bascule EN COURS de session (Gemini 1007)
class DroppingGemini:
    """Gemini Live qui accepte la session puis la ferme sur erreur, comme en production."""

    def __init__(self, drop_after: float):
        self.drop_after = drop_after

    async def send(self, data: str) -> None:
        return None

    async def recv(self) -> str:
        return json.dumps({"setupComplete": {}})

    async def close(self) -> None:
        return None

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    def __aiter__(self):
        return self._stream()

    async def _stream(self):
        from websockets.exceptions import ConnectionClosedError
        from websockets.frames import Close

        yield json.dumps({"setupComplete": {}})
        await asyncio.sleep(self.drop_after)
        raise ConnectionClosedError(Close(1007, "The audio content type (CONTENT_TYPE_AUDIO) is not supported"), None)


def test_live_switches_to_grok_when_gemini_drops_mid_session(monkeypatch):
    import websockets

    monkeypatch.setenv("SESSION_SECRET", SECRET)
    monkeypatch.delenv("ASSISTANT_API_KEY", raising=False)
    monkeypatch.setenv("GEMINI_API_KEY", "test")
    monkeypatch.setenv("XAI_GROK_API_MOOV", "test-xai")
    monkeypatch.setenv("LIVE_CANNED_DEBOUNCE_SECONDS", "5")
    monkeypatch.setattr(live_canned, "EnergyVad", SegmentVad)
    monkeypatch.setattr(live_canned, "pcm_to_wav", lambda pcm, rate: pcm)
    live_realtime._COOLDOWN.clear()
    fang_plan = live_canned.plan_for_faq("FQ-004", "ci", "fang", None)
    monkeypatch.setattr(live_canned, "plan_for_audio", lambda wav, user, balance: fang_plan if wav.startswith(b"SEG1") else None)

    grok = FakeRealtime([
        (0.8, {"type": "conversation.item.input_audio_transcription.completed", "item_id": "b", "transcript": "Combien coûte un retrait ?"}),
        (0.1, {"type": "response.created"}),
        (0.0, _grok_audio()),
        (0.1, {"type": "response.done"}),
    ])

    opened: list[str] = []

    async def fake_connect(url, *a, **k):
        opened.append("gemini" if "generativelanguage" in url else "xai")
        return DroppingGemini(drop_after=0.6) if "generativelanguage" in url else grok

    monkeypatch.setattr(websockets, "connect", fake_connect)
    client = ScriptedClient([
        (0.0, {"type": "start", "language": "fr", "userId": "ci"}),
        (0.1, _audio(b"SEG1 question fang")),
        (1.0, _audio(b"SEG3 combien coute un retrait")),
    ], tail=1.5)
    asyncio.run(asyncio.wait_for(live_ws.live_voice_session(client, "fr"), timeout=15))
    received = client.received

    ready = next(m for m in received if m.get("type") == "ready")
    assert "provider" not in ready and "model" not in ready
    assert opened and opened[0] == "gemini"  # session ouverte sur Gemini, secours ensuite
    assert any(m.get("type") == "audio" and "recorded" in (m.get("engine") or "") for m in received), "OBIANG avant la coupure"
    assert not [m for m in received if m.get("type") in ("error", "session_ended")], "la session a été coupée"
    french = _index(received, lambda m: m.get("type") == "transcript" and m.get("role") == "user" and "Combien" in m.get("text", ""))
    assert any(m.get("type") == "audio" and not m.get("engine") for m in received[french:]), "AYEM muette après la coupure de Gemini"
    assert any(m.get("type") == "persona" and m.get("persona") is None for m in received[french:])
