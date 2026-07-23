"""Mémoire conversationnelle bornée, avec Redis optionnel en production."""

from __future__ import annotations

import json
import os
import threading
import time
from collections import OrderedDict

TTL_SECONDS = int(os.getenv("CONVERSATION_TTL_SECONDS", "3600"))
MAX_CONVERSATIONS = int(os.getenv("MAX_IN_MEMORY_CONVERSATIONS", "1000"))
MAX_TURNS = int(os.getenv("CONVERSATION_MAX_TURNS", "8"))

_lock = threading.Lock()
_memory: OrderedDict[str, tuple[float, list[dict[str, str]]]] = OrderedDict()


def _redis():
    url = (os.getenv("REDIS_URL") or "").strip()
    if not url:
        return None
    try:
        import redis

        return redis.Redis.from_url(url, decode_responses=True, socket_timeout=2)
    except Exception:
        return None


def _key(conversation_id: str, user_id: str | None) -> str:
    owner = user_id or "anonymous"
    return f"moov:conversation:{owner}:{conversation_id}"


def get_history(conversation_id: str, user_id: str | None = None) -> list[dict[str, str]]:
    key = _key(conversation_id, user_id)
    client = _redis()
    if client:
        try:
            raw = client.get(key)
            return json.loads(raw) if raw else []
        except Exception:
            pass
    now = time.time()
    with _lock:
        item = _memory.get(key)
        if not item or item[0] <= now:
            _memory.pop(key, None)
            return []
        _memory.move_to_end(key)
        return [dict(turn) for turn in item[1]]


def append_turn(
    conversation_id: str,
    user_message: str,
    assistant_message: str,
    user_id: str | None = None,
) -> None:
    key = _key(conversation_id, user_id)
    history = get_history(conversation_id, user_id)
    history.extend(
        [
            {"role": "user", "content": user_message[:2000]},
            {"role": "assistant", "content": assistant_message[:3000]},
        ]
    )
    history = history[-MAX_TURNS * 2 :]
    client = _redis()
    if client:
        try:
            client.setex(key, TTL_SECONDS, json.dumps(history, ensure_ascii=False))
            return
        except Exception:
            pass
    with _lock:
        _memory[key] = (time.time() + TTL_SECONDS, history)
        _memory.move_to_end(key)
        while len(_memory) > MAX_CONVERSATIONS:
            _memory.popitem(last=False)


def format_history(history: list[dict[str, str]]) -> str:
    labels = {"user": "Utilisateur", "assistant": "Assistant"}
    return "\n".join(
        f"{labels.get(turn.get('role', ''), 'Message')}: {turn.get('content', '')}"
        for turn in history[-MAX_TURNS * 2 :]
    )
