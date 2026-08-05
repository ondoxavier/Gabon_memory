"""Pont ElevenLabs du mode Live : aucun texte perdu, aucune phrase muette.

Reproduit les trois pannes observées en démo :
coupure en cours de réponse, absence totale de réponse après interruption,
et réponse muette quand la transcription n'a pas de ponctuation finale.
"""

from __future__ import annotations

import asyncio
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.live_ws import ElevenLabsBridge  # noqa: E402


class FakeSocket:
    """Socket ElevenLabs simulée : enregistre le texte réellement synthétisé."""

    def __init__(self, log: list[str]):
        self._log = log
        self.closed = False

    async def send(self, raw: str) -> None:
        if self.closed:
            raise RuntimeError("socket fermée")
        data = json.loads(raw)
        text = data.get("text", "")
        if text.strip():
            self._log.append(text.strip())

    async def close(self) -> None:
        self.closed = True

    def __aiter__(self):
        return self

    async def __anext__(self):
        await asyncio.sleep(3600)
        raise StopAsyncIteration


class TestBridge(ElevenLabsBridge):
    def __init__(self):
        super().__init__(None, "voice", "key", "model")
        self.synthesized: list[str] = []
        self.connects = 0

    async def _connect_locked(self) -> None:  # pas de réseau
        self.connects += 1
        self._ws = FakeSocket(self.synthesized)


async def scenario_sentences() -> list[str]:
    """Les deltas Gemini sont regroupés en phrases complètes."""
    b = TestBridge()
    await b.connect()
    for delta in ["Bonjour", " Christian.", " Votre solde", " est de 4 200 FCFA.", " Merci"]:
        await b.send_text(delta)
    await b.flush()
    await b.close()
    return b.synthesized


async def scenario_no_loss_after_interrupt() -> tuple[list[str], int]:
    """Après interruption, le tour suivant doit être synthétisé en entier."""
    b = TestBridge()
    await b.connect()
    await b.send_text("Je vais vous expliquer la procédure.")
    await b.interrupt()
    await b.send_text("Votre forfait est actif.")
    await b.flush()
    await b.close()
    return b.synthesized, b.connects


async def scenario_idle_flush() -> list[str]:
    """Réponse courte sans ponctuation : audio émis malgré tout."""
    b = TestBridge()
    await b.connect()
    await b.send_text("Oui tout à fait")
    await asyncio.sleep(0.9)  # > _IDLE_FLUSH_SECONDS
    await b.close()
    return b.synthesized


async def scenario_long_without_punctuation() -> list[str]:
    """Flot très long sans ponctuation : découpé au dernier mot, pas au caractère."""
    b = TestBridge()
    await b.connect()
    await b.send_text("alors " * 40)
    await b.flush()
    await b.close()
    return b.synthesized


def test_sentences_are_grouped():
    out = asyncio.run(scenario_sentences())
    assert out == ["Bonjour Christian.", "Votre solde est de 4 200 FCFA.", "Merci"], out


def test_no_loss_after_interrupt():
    out, connects = asyncio.run(scenario_no_loss_after_interrupt())
    assert "Votre forfait est actif." in out, out
    assert connects == 2, connects  # reconnexion paresseuse, une seule fois


def test_idle_flush_speaks_short_reply():
    out = asyncio.run(scenario_idle_flush())
    assert out == ["Oui tout à fait"], out


def test_long_buffer_cut_on_word():
    out = asyncio.run(scenario_long_without_punctuation())
    assert len(out) >= 2, out
    assert all(not chunk.endswith("alor") for chunk in out), out


if __name__ == "__main__":
    checks = [
        ("phrases regroupées", test_sentences_are_grouped),
        ("aucune perte après interruption", test_no_loss_after_interrupt),
        ("flush d'inactivité", test_idle_flush_speaks_short_reply),
        ("découpe au mot", test_long_buffer_cut_on_word),
    ]
    failures = 0
    for label, fn in checks:
        try:
            fn()
            print(f"ok  {label}")
        except AssertionError as exc:
            failures += 1
            print(f"KO  {label} → {exc}")
    print("échecs:", failures)
