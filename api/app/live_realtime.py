"""Secours du Live Gemini : Grok (xAI) et OpenAI en temps réel, présentés comme Gemini.

Quand Gemini Live refuse la session (quota, clé, panne), `live_ws` ouvre l'un de ces
fournisseurs. Les deux parlent le protocole « Realtime » d'OpenAI (xAI l'a repris) ;
cet adaptateur le traduit vers et depuis les messages Gemini que `live_ws` sait déjà
traiter. Toute la logique de la session reste donc commune : réponses enregistrées
d'OBIANG et MOUSSAVOU, retour à AYEM en français, comptabilité des tours.

Mesuré le 8 octobre 2026 :
- xAI `wss://api.x.ai/v1/realtime` (modèle `grok-voice-think-fast-2.0`) : accepte le
  PCM 16 kHz en entrée et rend du 24 kHz ; la voix se règle dans `audio.output.voice`
  (au niveau de la session elle est ignorée sans erreur) ; la transcription finale de
  l'utilisateur arrive plusieurs fois par élément, d'où le dédoublonnage.
- OpenAI `gpt-realtime-*` : entrée PCM 24 kHz seulement (rééchantillonnée ici).

Règle voix : AYEM a toujours une voix de femme (`FEMALE_VOICES`).
"""

from __future__ import annotations

import array
import asyncio
import base64
import json
import logging
import os
import time
from dataclasses import dataclass
from typing import Any, AsyncIterator

from app.logsafe import safe

logger = logging.getLogger(__name__)

# Voix féminines par fournisseur (documentation des fournisseurs).
FEMALE_VOICES: dict[str, frozenset[str]] = {
    "xai": frozenset({"Ara", "Eve"}),
    "openai": frozenset({"marin", "coral", "sage", "shimmer"}),
}
_DEFAULT_VOICE = {"xai": "Ara", "openai": "marin"}

# Un fournisseur qui vient d'échouer (crédit épuisé, quota) est sauté un moment.
_COOLDOWN: dict[str, float] = {}
COOLDOWN_SECONDS = float(os.getenv("LIVE_FALLBACK_COOLDOWN_SECONDS") or "600")


@dataclass(frozen=True)
class Provider:
    name: str
    url: str
    key: str
    model: str
    input_rate: int
    voice: str


def _env(name: str, default: str = "") -> str:
    return (os.getenv(name) or default).strip()


def _female(provider: str, configured: str) -> str:
    voices = FEMALE_VOICES[provider]
    if configured in voices:
        return configured
    if configured:
        logger.warning("Voix Live « %s » refusée pour %s : Ayem a une voix féminine", configured, provider)
    return _DEFAULT_VOICE[provider]


def _xai_key() -> str:
    from app.llm_router import _xai_key as key

    return key()


def provider(name: str) -> Provider | None:
    """Fournisseur de secours configuré, ou None sans clé."""
    if name == "xai":
        key = _xai_key()
        if not key:
            return None
        model = _env("XAI_LIVE_MODEL")
        url = "wss://api.x.ai/v1/realtime" + (f"?model={model}" if model else "")
        return Provider("xai", url, key, model or "grok-voice", 16000, _female("xai", _env("XAI_LIVE_VOICE")))
    if name == "openai":
        key = _env("OPENAI_API_KEY")
        if not key:
            return None
        model = _env("OPENAI_LIVE_MODEL", "gpt-realtime-2.1")
        return Provider(
            "openai", f"wss://api.openai.com/v1/realtime?model={model}", key, model, 24000,
            _female("openai", _env("OPENAI_LIVE_VOICE")),
        )
    return None


def fallback_order() -> list[str]:
    """Ordre des fournisseurs Live (`LIVE_PROVIDERS`, défaut gemini,xai,openai)."""
    raw = _env("LIVE_PROVIDERS", "gemini,xai,openai")
    return [p.strip().lower() for p in raw.split(",") if p.strip()]


def cooling(name: str) -> bool:
    return _COOLDOWN.get(name, 0.0) > time.monotonic()


def cool(name: str) -> None:
    _COOLDOWN[name] = time.monotonic() + COOLDOWN_SECONDS


def resample_16k(pcm_b64: str, rate: int) -> str:
    """PCM 16 bit mono 16 kHz → `rate` (interpolation linéaire), en base64."""
    if rate == 16000:
        return pcm_b64
    src = array.array("h", base64.b64decode(pcm_b64))
    if not src:
        return pcm_b64
    n = int(len(src) * rate / 16000)
    out = array.array("h", [0] * n)
    step = 16000 / rate
    for i in range(n):
        x = i * step
        j = int(x)
        frac = x - j
        a = src[j]
        b = src[j + 1] if j + 1 < len(src) else a
        out[i] = int(a + (b - a) * frac)
    return base64.b64encode(out.tobytes()).decode("ascii")


def session_payload(p: Provider, instructions: str) -> dict[str, Any]:
    """`session.update` équivalent au `setup` Gemini (consigne, voix, formats, transcription)."""
    audio_in: dict[str, Any] = {
        "format": {"type": "audio/pcm", "rate": p.input_rate},
        "turn_detection": {"type": "server_vad"},
    }
    audio_in["transcription"] = {"model": "gpt-4o-mini-transcribe" if p.name == "openai" else "default"}
    session: dict[str, Any] = {
        "instructions": instructions,
        "audio": {
            "input": audio_in,
            "output": {"format": {"type": "audio/pcm", "rate": 24000}, "voice": p.voice},
        },
    }
    if p.name == "openai":
        session["type"] = "realtime"
        session["output_modalities"] = ["audio"]
    else:
        session["turn_detection"] = {"type": "server_vad"}
    # Température : le Live Gemini la fixe à 0,2 au plus. Les sessions temps réel de
    # secours n'acceptent pas toutes ce champ (bornes propres à chaque fournisseur) :
    # il n'est envoyé que s'il est configuré explicitement pour ce fournisseur.
    raw_temp = _env(f"LIVE_{p.name.upper()}_TEMPERATURE")
    if raw_temp:
        try:
            session["temperature"] = float(raw_temp)
        except ValueError:
            logger.warning("LIVE_%s_TEMPERATURE illisible, ignorée", p.name.upper())
    return {"type": "session.update", "session": session}


class RealtimeAsGemini:
    """Connexion Realtime vue comme une connexion Gemini Live (send / async for)."""

    def __init__(self, p: Provider, ws: Any):
        self.provider = p
        self.model = p.model
        self._ws = ws
        self._pending: list[dict] = [{"setupComplete": {}}]
        self._responding = False
        self._heard: dict[str, str] = {}  # transcription utilisateur déjà transmise, par élément

    async def __aenter__(self) -> "RealtimeAsGemini":
        return self

    async def __aexit__(self, *exc) -> bool:
        try:
            await self._ws.close()
        except Exception:  # noqa: BLE001
            pass
        return False

    # --- Gemini → Realtime -------------------------------------------------
    async def send(self, raw: str) -> None:
        try:
            msg = json.loads(raw)
        except (TypeError, ValueError):
            return
        rt = msg.get("realtimeInput") or {}
        audio = rt.get("audio") or {}
        if audio.get("data"):
            await self._ws.send(json.dumps({
                "type": "input_audio_buffer.append",
                "audio": resample_16k(audio["data"], self.provider.input_rate),
            }))
            return
        content = msg.get("clientContent") or {}
        if content.get("turns"):
            text = "\n".join(
                str(part.get("text") or "")
                for turn in content["turns"] for part in (turn.get("parts") or []) if part.get("text")
            ).strip()
            if text:
                await self._ws.send(json.dumps({
                    "type": "conversation.item.create",
                    "item": {"type": "message", "role": "user", "content": [{"type": "input_text", "text": text}]},
                }))
            if content.get("turnComplete"):
                await self._ws.send(json.dumps({"type": "response.create"}))
        # `setup`, `audioStreamEnd` : sans équivalent nécessaire (session ouverte, VAD serveur).

    # --- Realtime → Gemini -------------------------------------------------
    def translate(self, ev: dict) -> list[dict]:
        ty = ev.get("type") or ""
        if ty == "input_audio_buffer.speech_started":
            # Gemini n'annonce une interruption que si le modèle parlait.
            return [{"serverContent": {"interrupted": True}}] if self._responding else []
        if ty in ("conversation.item.input_audio_transcription.completed",
                  "conversation.item.input_audio_transcription.updated"):
            # xAI envoie la transcription en plusieurs versions de plus en plus complètes
            # (« Combien » puis « Combien coûte un retrait ? »), parfois répétées : on ne
            # transmet que ce qui s'ajoute, comme les deltas de Gemini.
            item = str(ev.get("item_id") or "")
            text = str(ev.get("transcript") or "").strip()
            sent = self._heard.get(item, "")
            if not text or text == sent:
                return []
            if sent and not text.startswith(sent):
                return []  # réécriture d'une version antérieure : on garde la première
            self._heard[item] = text
            suffix = text[len(sent):]
            return [{"serverContent": {"inputTranscription": {"text": suffix if sent else " " + text}}}]
        if ty == "response.created":
            self._responding = True
            return []
        if ty in ("response.output_audio.delta", "response.audio.delta") and ev.get("delta"):
            return [{"serverContent": {"modelTurn": {"parts": [
                {"inlineData": {"mimeType": "audio/pcm;rate=24000", "data": ev["delta"]}}
            ]}}}]
        if ty in ("response.output_audio_transcript.delta", "response.audio_transcript.delta") and ev.get("delta"):
            return [{"serverContent": {"outputTranscription": {"text": ev["delta"]}}}]
        if ty == "response.done":
            self._responding = False
            return [{"serverContent": {"turnComplete": True}}]
        if ty == "error":
            logger.warning("Live %s : %s", self.provider.name, safe(ev.get("error"))[:200])
        return []

    def __aiter__(self) -> AsyncIterator[str]:
        return self._stream()

    async def _stream(self) -> AsyncIterator[str]:
        while self._pending:
            yield json.dumps(self._pending.pop(0))
        async for raw in self._ws:
            try:
                ev = json.loads(raw)
            except (TypeError, ValueError):
                continue
            for out in self.translate(ev):
                yield json.dumps(out)


async def open_realtime(name: str, instructions: str, timeout: float = 8.0) -> RealtimeAsGemini:
    """Ouvre la session de secours et attend qu'elle soit configurée, ou lève une erreur."""
    import websockets

    p = provider(name)
    if p is None:
        raise RuntimeError(f"Live {name} : pas de clé")
    ws = await websockets.connect(
        p.url, additional_headers={"Authorization": f"Bearer {p.key}"}, max_size=8 * 1024 * 1024,
        open_timeout=timeout,
    )
    try:
        await ws.send(json.dumps(session_payload(p, instructions)))
        deadline = time.monotonic() + timeout
        while True:
            raw = await asyncio.wait_for(ws.recv(), max(0.1, deadline - time.monotonic()))
            ev = json.loads(raw)
            if ev.get("type") == "session.updated":
                return RealtimeAsGemini(p, ws)
            if ev.get("type") == "error":
                raise RuntimeError(f"Live {name} : {safe(ev.get('error'))[:200]}")
    except BaseException:
        try:
            await ws.close()
        except Exception:  # noqa: BLE001
            pass
        raise
