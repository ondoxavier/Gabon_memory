"""Règles voix en Live, sur une session complète simulée (client et Gemini scriptés).

Reproduit la production du 8 octobre 2026 : la question fang est découpée en deux
segments par le détecteur de silence, Gemini la transcrit « Balo moi ye gabon. »,
et l'API rendait la main à AYEM (personnage retiré) pendant qu'OBIANG parlait.
Puis le client repasse au français : AYEM doit reprendre, avec la voix de Gemini.
"""

from __future__ import annotations

import asyncio
import base64
import json
import sys
import time
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi import WebSocketDisconnect  # noqa: E402

from app import live_canned, live_ws  # noqa: E402

from test_ws_live_auth import SECRET, _live_token  # noqa: E402


class ScriptedClient:
    """Navigateur : envoie un script de messages, note tout ce que l'API lui renvoie."""

    def __init__(self, script: list[tuple[float, dict]], tail: float):
        self.query_params = {"access_token": _live_token()}
        self.headers: dict[str, str] = {}
        self.client = None
        self.script = list(script)
        self.tail = tail
        self.received: list[dict] = []

    async def accept(self) -> None:
        return None

    async def send_text(self, data: str) -> None:
        self.received.append(json.loads(data))

    async def close(self, code: int = 1000) -> None:
        return None

    async def receive_text(self) -> str:
        if not self.script:
            await asyncio.sleep(self.tail)
            raise WebSocketDisconnect()
        delay, msg = self.script.pop(0)
        await asyncio.sleep(delay)
        return json.dumps(msg)


class ScriptedGemini:
    """Gemini Live : rejoue des messages serveur à heure fixe, ignore ce qu'on lui envoie."""

    def __init__(self, script: list[tuple[float, dict]]):
        self.script = list(script)

    async def send(self, data: str) -> None:
        return None

    async def recv(self) -> str:
        """Le premier message (setupComplete) est lu à l'ouverture de la session."""
        delay, msg = self.script.pop(0)
        await asyncio.sleep(delay)
        return json.dumps(msg)

    async def close(self) -> None:
        return None

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc) -> bool:
        return False

    def __aiter__(self):
        return self._stream()

    async def _stream(self):
        for delay, msg in self.script:
            await asyncio.sleep(delay)
            yield json.dumps(msg)
        await asyncio.sleep(3600)


class SegmentVad:
    """Détecteur de silence simulé : « VOIX… » = parole en cours, « SEG… » = phrase terminée."""

    def __init__(self, *_a, **_k):
        self.in_speech = False

    def feed(self, pcm: bytes):
        if pcm.startswith(b"SEG"):
            self.in_speech = False
            return pcm
        self.in_speech = True
        return None


def _audio(tag: bytes) -> dict:
    return {"type": "audio", "data": base64.b64encode(tag).decode()}


def _gemini_audio() -> dict:
    pcm = base64.b64encode(b"\x01\x00" * 2400).decode()
    return {"serverContent": {"modelTurn": {"parts": [{"inlineData": {"mimeType": "audio/pcm;rate=24000", "data": pcm}}]}}}


def _tx(text: str) -> dict:
    return {"serverContent": {"inputTranscription": {"text": text}}}


TURN_DONE = {"serverContent": {"turnComplete": True}}


@pytest.fixture
def session(monkeypatch):
    import websockets

    monkeypatch.setenv("SESSION_SECRET", SECRET)
    monkeypatch.delenv("ASSISTANT_API_KEY", raising=False)
    monkeypatch.setenv("GEMINI_API_KEY", "test")
    monkeypatch.setenv("LIVE_CANNED_DEBOUNCE_SECONDS", "5")
    monkeypatch.setattr(live_canned, "EnergyVad", SegmentVad)
    monkeypatch.setattr(live_canned, "pcm_to_wav", lambda pcm, rate: pcm)
    fang_plan = live_canned.plan_for_faq("FQ-004", "ci", "fang", None)
    assert fang_plan is not None and "recorded" in fang_plan.engine
    # Seul le premier segment est reconnu comme une question fang.
    monkeypatch.setattr(live_canned, "plan_for_audio", lambda wav, user, balance: fang_plan if wav.startswith(b"SEG1") else None)

    def run(client_script, gemini_script, tail=1.2) -> list[dict]:
        client = ScriptedClient(client_script, tail)
        gemini = ScriptedGemini(gemini_script)

        async def fake_connect(*_a, **_k):
            return gemini

        monkeypatch.setattr(websockets, "connect", fake_connect)
        asyncio.run(asyncio.wait_for(live_ws.live_voice_session(client, "fr"), timeout=15))
        return client.received

    return run


def _index(received: list[dict], pred) -> int:
    if not any(pred(m) for m in received):
        raise AssertionError("message attendu absent ; reçus : " + repr([{k: v for k, v in m.items() if k != "data"} for m in received])[:3000])
    return next(i for i, m in enumerate(received) if pred(m))


def test_obiang_keeps_the_turn_then_ayem_takes_back_french(session):
    received = session(
        client_script=[
            (0.0, {"type": "start", "language": "fr", "userId": "ci"}),
            (0.1, _audio(b"SEG1 question fang")),
            (0.3, _audio(b"SEG2 fin de la question fang")),
            (1.2, _audio(b"SEG3 combien coute un retrait")),
        ],
        gemini_script=[
            (0.0, {"setupComplete": {}}),
            (0.6, _tx("Balo moi ye gabon.")),
            (0.1, _gemini_audio()),
            (0.1, TURN_DONE),
            (0.9, _tx("Combien coûte un retrait ?")),
            (0.1, _gemini_audio()),
            (0.1, TURN_DONE),
        ],
    )
    start = _index(received, lambda m: m.get("type") == "persona" and (m.get("persona") or {}).get("name") == "OBIANG")
    french = _index(received, lambda m: m.get("type") == "transcript" and m.get("role") == "user" and "Combien" in m.get("text", ""))
    fang_turn, french_turn = received[start:french], received[french:]

    # OBIANG : son fichier, sans retour à AYEM ni voix de Gemini pendant son tour.
    assert any(m.get("type") == "audio" and "recorded" in (m.get("engine") or "") for m in fang_turn)
    assert not [m for m in fang_turn if m.get("type") == "persona" and m.get("persona") is None], fang_turn
    assert not [m for m in fang_turn if m.get("type") == "audio" and not m.get("engine")]

    # Retour au français : AYEM (personnage retiré) et voix de Gemini.
    assert any(m.get("type") == "persona" and m.get("persona") is None for m in french_turn)
    assert any(m.get("type") == "language" and m.get("lang") == "fr" for m in french_turn)
    assert any(m.get("type") == "audio" and not m.get("engine") for m in french_turn)


def test_a_late_recorded_answer_does_not_mute_the_next_french_turn(session):
    """Correctif du 7 octobre : réponse enregistrée servie après la fin du tour Gemini."""
    received = session(
        client_script=[
            (0.0, {"type": "start", "language": "fr", "userId": "ci"}),
            (0.1, _audio(b"VOIX debut de la question fang")),
            (0.5, _audio(b"SEG1 question fang")),
            (1.0, _audio(b"SEG3 combien coute un retrait")),
        ],
        gemini_script=[
            (0.0, {"setupComplete": {}}),
            (0.2, _tx("Balo moi ye gabon.")),
            (0.1, TURN_DONE),  # Gemini a fini avant que la réponse enregistrée parte
            (1.3, _tx("Combien coûte un retrait ?")),
            (0.1, _gemini_audio()),
            (0.1, TURN_DONE),
        ],
    )
    french = _index(received, lambda m: m.get("type") == "transcript" and m.get("role") == "user" and "Combien" in m.get("text", ""))
    assert any(m.get("type") == "audio" and not m.get("engine") for m in received[french:]), "Ayem muette après un tour fang"


def test_model_never_speaks_before_obiang_and_french_is_not_lost(session, monkeypatch):
    """Grok (8 oct. 2026) répondait « Mbolo » 0,3 s avant le fichier d'OBIANG : la sortie du
    modèle est retenue pendant la reconnaissance native, puis jetée (fang) ou envoyée (français)."""
    import time as _time

    fang_plan = live_canned.plan_for_faq("FQ-004", "ci", "fang", None)

    def slow_plan(wav, user, balance):
        _time.sleep(0.4)  # reconnaissance (Whisper + phonétique) plus lente que le modèle
        return fang_plan if wav.startswith(b"SEG1") else None

    monkeypatch.setattr(live_canned, "plan_for_audio", slow_plan)
    received = session(
        client_script=[
            (0.0, {"type": "start", "language": "fr", "userId": "ci"}),
            (0.1, _audio(b"SEG1 question fang")),
            (1.5, _audio(b"SEG3 combien coute un retrait")),
        ],
        gemini_script=[
            (0.0, {"setupComplete": {}}),
            (0.15, _gemini_audio()),  # le modèle répond pendant la reconnaissance fang
            (0.1, TURN_DONE),
            (1.35, _tx("Combien coûte un retrait ?")),
            (0.05, _gemini_audio()),  # idem pendant la reconnaissance française
            (0.6, TURN_DONE),
        ],
    )
    obiang = _index(received, lambda m: m.get("type") == "persona" and (m.get("persona") or {}).get("name") == "OBIANG")
    french = _index(received, lambda m: m.get("type") == "transcript" and m.get("role") == "user" and "Combien" in m.get("text", ""))
    assert not [m for m in received[:french] if m.get("type") == "audio" and not m.get("engine")], "le modèle a parlé sur la question fang"
    assert any(m.get("type") == "audio" and "recorded" in (m.get("engine") or "") for m in received[obiang:french])
    assert any(m.get("type") == "audio" and not m.get("engine") for m in received[french:]), "réponse d'AYEM perdue"


def test_mute_model_gets_a_spoken_fallback_answer(session, monkeypatch):
    """Règle « jamais de réponse muette » : le modèle ne dit rien → la chaîne du tour répond."""
    import base64 as _b64
    import io as _io
    import wave as _wave
    from types import SimpleNamespace

    from app import assistant

    buf = _io.BytesIO()
    with _wave.open(buf, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(24000); w.writeframes(b"\x01\x00" * 4800)
    monkeypatch.setattr(live_ws, "LIVE_SILENCE_WATCHDOG_SECONDS", 0.4)
    asked: list[str] = []

    def fake_compose(text, **kw):
        asked.append(text)
        return SimpleNamespace(audio_base64=_b64.b64encode(buf.getvalue()).decode(), message="Le retrait coûte…",
                               persona=None, detectedLanguage="fr", tts_engine="xai_voice")

    monkeypatch.setattr(assistant, "compose_chat", fake_compose)
    received = session(
        client_script=[
            (0.0, {"type": "start", "language": "fr", "userId": "ci"}),
            (0.2, _audio(b"SEG3 combien coute un retrait")),
        ],
        gemini_script=[
            (0.0, {"setupComplete": {}}),
            (0.1, _tx("Combien coûte un retrait ?")),  # puis plus rien : modèle muet
        ],
        tail=1.5,
    )
    assert [a.replace(" ?", "?") for a in asked] == ["Combien coûte un retrait?"]  # réparation orale du texte
    audio = [m for m in received if m.get("type") == "audio"]
    assert audio and all((m.get("engine") or "").startswith("secours-tour") for m in audio)
    assert any(m.get("type") == "transcript" and m.get("role") == "assistant" and "retrait" in m.get("text", "") for m in received)


def test_native_answer_without_any_audio_leaves_the_turn_to_the_model(session, monkeypatch):
    silent = live_canned.LivePlan("punu", "Du ma rambuga…", {"id": "moussavou", "name": "MOUSSAVOU"}, b"", 0, "punu-tts")
    monkeypatch.setattr(live_canned, "plan_for_audio", lambda wav, user, balance: silent)
    received = session(
        client_script=[
            (0.0, {"type": "start", "language": "fr", "userId": "ci"}),
            (0.1, _audio(b"SEG1 question")),
        ],
        gemini_script=[
            (0.0, {"setupComplete": {}}),
            (0.3, _tx("Marambura Moussavou")),
            (0.1, _gemini_audio()),
            (0.1, TURN_DONE),
        ],
    )
    assert not [m for m in received if m.get("type") == "persona" and (m.get("persona") or {}).get("name") == "MOUSSAVOU"]
    assert any(m.get("type") == "audio" and not m.get("engine") for m in received), "tour muet"


def test_live_thinking_is_off_by_default(monkeypatch):
    """Réactivité : sans réglage, le Live ne réfléchit pas avant de parler (budget 0)."""
    monkeypatch.delenv("LIVE_THINKING_BUDGET", raising=False)
    assert live_ws.live_thinking_budget() == 0
    monkeypatch.setenv("LIVE_THINKING_BUDGET", "auto")
    assert live_ws.live_thinking_budget() is None
    monkeypatch.setenv("LIVE_THINKING_BUDGET", "512")
    assert live_ws.live_thinking_budget() == 512
    monkeypatch.setenv("LIVE_THINKING_BUDGET", "n'importe quoi")
    assert live_ws.live_thinking_budget() == 0


def test_ayem_answers_french_after_obiang_even_if_the_model_never_closed_the_fang_turn(session, monkeypatch):
    """Correctif du 14 oct. 2026 : Gemini n'avait rien dit (ni clos de tour) sur la question
    fang ; la coupure posée pour OBIANG jetait alors la réponse d'AYEM à la question française
    suivante, et seul le secours parlait 8 s plus tard. Une phrase non native commencée après
    la fin de la voix d'OBIANG lève la coupure."""
    import dataclasses

    full = live_canned.plan_for_faq("FQ-004", "ci", "fang", None)
    short = dataclasses.replace(full, pcm=full.pcm[: full.rate * 2 // 2])  # une demi-seconde de voix
    monkeypatch.setattr(live_canned, "plan_for_audio", lambda wav, user, balance: short if wav.startswith(b"SEG1") else None)
    received = session(
        client_script=[
            (0.0, {"type": "start", "language": "fr", "userId": "ci"}),
            (0.1, _audio(b"SEG1 question fang")),
            (1.4, _audio(b"SEG3 combien coute un retrait")),
        ],
        gemini_script=[
            (0.0, {"setupComplete": {}}),
            # Aucun tour du modèle sur la question fang, puis la question française.
            (1.8, _tx("Combien coûte un retrait ?")),
            (0.1, _gemini_audio()),
            (0.1, TURN_DONE),
        ],
    )
    obiang = _index(received, lambda m: m.get("type") == "persona" and (m.get("persona") or {}).get("name") == "OBIANG")
    assert any(m.get("type") == "audio" and "recorded" in (m.get("engine") or "") for m in received[obiang:])
    french = _index(received, lambda m: m.get("type") == "transcript" and m.get("role") == "user" and "Combien" in m.get("text", ""))
    assert any(m.get("type") == "audio" and not m.get("engine") for m in received[french:]), "AYEM muette après OBIANG"


def test_typed_money_request_during_live_opens_the_ussd_confirmation(session, monkeypatch):
    """Correctif du 14 oct. 2026 : un texte tapé pendant le Live allait au modèle seul,
    sans proposition d'opération ; le pavé *555# ne s'ouvrait jamais."""
    import test_ws_live_auth

    monkeypatch.setattr(sys.modules[__name__], "_live_token", lambda: test_ws_live_auth._live_token(sub="user-jean-direl"))
    received = session(
        client_script=[
            (0.0, {"type": "start", "language": "fr", "userId": "user-jean-direl"}),
            (0.2, {"type": "text", "text": "Envoie 5000 francs à maman"}),
        ],
        gemini_script=[(0.0, {"setupComplete": {}}), (0.6, _gemini_audio()), (0.1, TURN_DONE)],
    )
    pending = [m for m in received if m.get("type") == "pending_action" and m.get("pendingAction")]
    assert pending, [m.get("type") for m in received]
    action = pending[0]["pendingAction"]
    assert action["type"] == "transfer" and action["recipient"] == "06555113" and action["amount"] == 5000
