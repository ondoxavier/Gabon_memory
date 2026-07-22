"""Proxy WebSocket ASGI → Gemini Live API (audio conversationnel bidirectionnel)."""

from __future__ import annotations

import asyncio
import json
import logging
from typing import Any
from urllib.parse import parse_qs

from django.conf import settings

from assistant.services.knowledge import search_knowledge
from assistant.services.voice_pipeline import live_system_instruction

logger = logging.getLogger(__name__)

GEMINI_LIVE_WS = (
    "wss://generativelanguage.googleapis.com/ws/"
    "google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent"
)


def _qs(scope: dict) -> dict[str, str]:
    raw = scope.get("query_string") or b""
    parsed = parse_qs(raw.decode("utf-8", errors="ignore"))
    return {k: (v[0] if v else "") for k, v in parsed.items()}


async def _send_json(send, payload: dict) -> None:
    await send({"type": "websocket.send", "text": json.dumps(payload, ensure_ascii=False)})


async def live_voice_app(scope, receive, send):
    if scope["type"] != "websocket":
        return

    await send({"type": "websocket.accept"})

    key = (settings.GEMINI_API_KEY or "").strip()
    if not key:
        await _send_json(send, {"type": "error", "message": "GEMINI_API_KEY manquant"})
        await send({"type": "websocket.close", "code": 1011})
        return

    try:
        import websockets
    except ImportError:
        await _send_json(
            send,
            {"type": "error", "message": "Package websockets non installé"},
        )
        await send({"type": "websocket.close", "code": 1011})
        return

    qs = _qs(scope)
    language = qs.get("language") or "fr"
    model = settings.GEMINI_LIVE_MODEL
    uri = f"{GEMINI_LIVE_WS}?key={key}"

    # Attendre le message start optionnel (ou démarrer tout de suite)
    start_msg: dict[str, Any] = {}
    first = await receive()
    if first["type"] == "websocket.disconnect":
        return
    if first["type"] == "websocket.receive" and first.get("text"):
        try:
            start_msg = json.loads(first["text"])
        except json.JSONDecodeError:
            start_msg = {}
        if start_msg.get("type") == "start":
            language = start_msg.get("language") or language
        elif start_msg.get("type") == "audio":
            # buffer jusqu'à connexion Gemini
            pass
        else:
            start_msg = {}

    from assistant.services.chat import knowledge_block

    async def _knowledge_for(*queries: str, limit: int = 2) -> str:
        hits: list = []
        seen: set[str] = set()
        for q in queries:
            try:
                batch = await asyncio.to_thread(search_knowledge, q, language, limit)
            except Exception:  # noqa: BLE001
                continue
            for h in batch:
                doc = getattr(h, "document", None)
                key = getattr(doc, "pk", None) or getattr(doc, "title", None) or id(h)
                if key in seen:
                    continue
                seen.add(key)
                hits.append(h)
        if not hits:
            return ""
        return knowledge_block(hits[:8], language)

    knowledge = ""
    try:
        knowledge = await _knowledge_for(
            "assistance forfait moov",
            "moov money",
            "recharge crédit",
            "réseau couverture",
            "contact support",
            limit=2,
        )
    except Exception:  # noqa: BLE001
        knowledge = ""

    system = live_system_instruction(language, knowledge)
    last_rag_query = ""
    rag_lock = asyncio.Lock()
    setup = {
        "setup": {
            "model": f"models/{model}",
            "generationConfig": {
                "responseModalities": ["AUDIO"],
                "speechConfig": {
                    "voiceConfig": {
                        "prebuiltVoiceConfig": {
                            "voiceName": "Aoede" if language != "en" else "Kore",
                        }
                    }
                },
            },
            "systemInstruction": {
                "parts": [{"text": system}],
            },
            "inputAudioTranscription": {},
            "outputAudioTranscription": {},
        }
    }

    try:
        async with websockets.connect(uri, max_size=8 * 1024 * 1024) as gemini:
            await gemini.send(json.dumps(setup))
            await _send_json(
                send,
                {
                    "type": "ready",
                    "model": model,
                    "input_rate": 16000,
                    "output_rate": 24000,
                    "format": "pcm16le",
                },
            )

            # Si le premier message était déjà de l'audio
            if start_msg.get("type") == "audio" and start_msg.get("data"):
                await gemini.send(
                    json.dumps(
                        {
                            "realtimeInput": {
                                "audio": {
                                    "mimeType": "audio/pcm;rate=16000",
                                    "data": start_msg["data"],
                                }
                            }
                        }
                    )
                )

            async def client_to_gemini():
                while True:
                    event = await receive()
                    if event["type"] == "websocket.disconnect":
                        break
                    if event["type"] != "websocket.receive":
                        continue
                    text = event.get("text")
                    if not text:
                        continue
                    try:
                        msg = json.loads(text)
                    except json.JSONDecodeError:
                        continue
                    mtype = msg.get("type")
                    if mtype == "audio" and msg.get("data"):
                        await gemini.send(
                            json.dumps(
                                {
                                    "realtimeInput": {
                                        "audio": {
                                            "mimeType": msg.get("mime")
                                            or "audio/pcm;rate=16000",
                                            "data": msg["data"],
                                        }
                                    }
                                }
                            )
                        )
                    elif mtype == "text" and msg.get("text"):
                        user_text = str(msg["text"]).strip()
                        ctx = ""
                        if user_text:
                            ctx = await _knowledge_for(user_text, limit=3)
                        parts = []
                        if ctx:
                            parts.append(
                                {
                                    "text": (
                                        "[Contexte Moov Africa — utiliser si pertinent]\n"
                                        f"{ctx}"
                                    )
                                }
                            )
                        parts.append({"text": user_text})
                        await gemini.send(
                            json.dumps(
                                {
                                    "clientContent": {
                                        "turns": [
                                            {
                                                "role": "user",
                                                "parts": parts,
                                            }
                                        ],
                                        "turnComplete": True,
                                    }
                                }
                            )
                        )
                    elif mtype == "end":
                        await gemini.send(
                            json.dumps({"realtimeInput": {"audioStreamEnd": True}})
                        )
                        break

            async def gemini_to_client():
                async for raw in gemini:
                    try:
                        data = json.loads(raw)
                    except json.JSONDecodeError:
                        continue

                    if data.get("setupComplete") is not None or "setupComplete" in data:
                        await _send_json(send, {"type": "setup_complete"})
                        continue

                    sc = data.get("serverContent") or {}
                    if sc.get("interrupted"):
                        await _send_json(send, {"type": "interrupted"})

                    input_tx = sc.get("inputTranscription") or {}
                    if input_tx.get("text"):
                        user_tx = str(input_tx["text"]).strip()
                        await _send_json(
                            send,
                            {
                                "type": "transcript",
                                "role": "user",
                                "text": user_tx,
                            },
                        )
                        # RAG dynamique : enrichir la session quand l’utilisateur parle.
                        if len(user_tx) >= 12:

                            async def _inject_rag(q: str) -> None:
                                nonlocal last_rag_query
                                async with rag_lock:
                                    norm = q.lower()[:80]
                                    if norm == last_rag_query:
                                        return
                                    last_rag_query = norm
                                    ctx = await _knowledge_for(q, limit=3)
                                    if not ctx:
                                        return
                                    try:
                                        await gemini.send(
                                            json.dumps(
                                                {
                                                    "clientContent": {
                                                        "turns": [
                                                            {
                                                                "role": "user",
                                                                "parts": [
                                                                    {
                                                                        "text": (
                                                                            "[Contexte Moov Africa "
                                                                            "— utiliser si pertinent]\n"
                                                                            f"{ctx}"
                                                                        )
                                                                    }
                                                                ],
                                                            }
                                                        ],
                                                        "turnComplete": False,
                                                    }
                                                }
                                            )
                                        )
                                    except Exception:  # noqa: BLE001
                                        logger.debug("Live RAG inject failed", exc_info=True)

                            asyncio.create_task(_inject_rag(user_tx))

                    output_tx = sc.get("outputTranscription") or {}
                    if output_tx.get("text"):
                        await _send_json(
                            send,
                            {
                                "type": "transcript",
                                "role": "assistant",
                                "text": output_tx["text"],
                            },
                        )

                    model_turn = sc.get("modelTurn") or {}
                    for part in model_turn.get("parts") or []:
                        inline = part.get("inlineData") or part.get("inline_data")
                        if not inline:
                            continue
                        b64 = inline.get("data")
                        if not b64:
                            continue
                        await _send_json(
                            send,
                            {
                                "type": "audio",
                                "data": b64,
                                "mime": inline.get("mimeType")
                                or inline.get("mime_type")
                                or "audio/pcm;rate=24000",
                            },
                        )

                    if sc.get("turnComplete"):
                        await _send_json(send, {"type": "turn_complete"})

                    if data.get("error"):
                        await _send_json(
                            send,
                            {
                                "type": "error",
                                "message": str(data["error"]),
                            },
                        )

            done, pending = await asyncio.wait(
                [
                    asyncio.create_task(client_to_gemini()),
                    asyncio.create_task(gemini_to_client()),
                ],
                return_when=asyncio.FIRST_COMPLETED,
            )
            for task in pending:
                task.cancel()
    except Exception as exc:  # noqa: BLE001
        logger.exception("Gemini Live proxy error")
        try:
            await _send_json(send, {"type": "error", "message": str(exc)})
            await send({"type": "websocket.close", "code": 1011})
        except Exception:  # noqa: BLE001
            pass
