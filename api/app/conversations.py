"""Historique conversations — mémoire process + persistance fichier (POC)."""

from __future__ import annotations

import json
import logging
import os
import threading
import time
import uuid
from pathlib import Path
from typing import Any

_LOCK = threading.Lock()
_STORE: dict[str, dict[str, Any]] = {}
_BY_USER: dict[str, list[str]] = {}
_PERSIST = Path(
    os.getenv("CONVERSATION_STORE_PATH")
    or "/tmp/moov_assist_conversations.json"
)
_loaded = False

logger = logging.getLogger(__name__)


def _title_from(text: str) -> str:
    t = (text or "").strip().replace("\n", " ")
    return (t[:48] + "…") if len(t) > 48 else (t or "Nouvelle conversation")


def _persist_unlocked() -> None:
    try:
        payload = {"store": _STORE, "by_user": _BY_USER}
        tmp = _PERSIST.with_suffix(".tmp")
        tmp.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
        tmp.replace(_PERSIST)
    except OSError:
        pass


def _ensure_loaded() -> None:
    global _loaded
    if _loaded:
        return
    with _LOCK:
        if _loaded:
            return
        try:
            if _PERSIST.is_file():
                data = json.loads(_PERSIST.read_text(encoding="utf-8"))
                _STORE.update(data.get("store") or {})
                for uid, ids in (data.get("by_user") or {}).items():
                    _BY_USER[uid] = list(ids)
        except (OSError, json.JSONDecodeError, TypeError):
            pass
        _loaded = True


def ensure(conversation_id: str | None, user_id: str | None = None) -> str:
    _ensure_loaded()
    cid = (conversation_id or "").strip() or uuid.uuid4().hex
    with _LOCK:
        if cid not in _STORE:
            _STORE[cid] = {
                "id": cid,
                "userId": user_id,
                "title": "Nouvelle conversation",
                "createdAt": time.time(),
                "updatedAt": time.time(),
                "messages": [],
            }
            if user_id:
                _BY_USER.setdefault(user_id, [])
                if cid not in _BY_USER[user_id]:
                    _BY_USER[user_id].insert(0, cid)
            _persist_unlocked()
        elif user_id and not _STORE[cid].get("userId"):
            _STORE[cid]["userId"] = user_id
            _BY_USER.setdefault(user_id, [])
            if cid not in _BY_USER[user_id]:
                _BY_USER[user_id].insert(0, cid)
            _persist_unlocked()
    return cid


def owner(conversation_id: str | None) -> str | None:
    """Propriétaire d'une conversation (None si inconnue ou sans propriétaire)."""
    _ensure_loaded()
    with _LOCK:
        conv = _STORE.get((conversation_id or "").strip())
        return (conv or {}).get("userId") or None


def ensure_owned(conversation_id: str | None, user_id: str | None) -> str:
    """Comme `ensure`, mais jamais dans la conversation d'un autre (contrat C7).

    Un identifiant de conversation appartenant à un autre propriétaire n'est pas
    rejoint : son historique partirait vers le modèle et la réponse s'y ajouterait.
    Une conversation neuve est ouverte à la place ; le journal ne garde aucun
    identifiant.
    """
    cid = (conversation_id or "").strip()
    if cid:
        current = owner(cid)
        if current and current != (user_id or None):
            logger.warning("Conversation d'un autre propriétaire demandée : nouvelle conversation ouverte")
            cid = ""
    return ensure(cid or None, user_id)


def readable_by(conv: dict[str, Any] | None, actor_id: str | None, role: str) -> bool:
    """Lecture permise au propriétaire, ou à un conseiller / administrateur (C7)."""
    if not conv:
        return False
    if role in ("AGENT", "ADMIN"):
        return True
    return bool(actor_id) and conv.get("userId") == actor_id


def append(
    conversation_id: str,
    role: str,
    text: str,
    *,
    language: str = "fr",
    user_id: str | None = None,
) -> None:
    cid = ensure(conversation_id, user_id)
    with _LOCK:
        conv = _STORE[cid]
        if role == "user" and not conv["messages"]:
            conv["title"] = _title_from(text)
        conv["messages"].append(
            {
                "role": role,
                "text": text,
                "language": language,
                "ts": time.time(),
            }
        )
        conv["updatedAt"] = time.time()
        if len(conv["messages"]) > 160:
            conv["messages"] = conv["messages"][-160:]
        _persist_unlocked()


def history(conversation_id: str, limit: int = 12) -> list[dict[str, Any]]:
    _ensure_loaded()
    with _LOCK:
        conv = _STORE.get(conversation_id)
        if not conv:
            return []
        return list(conv["messages"][-limit:])


def history_prompt(conversation_id: str, limit: int = 8) -> str:
    msgs = history(conversation_id, limit=limit)
    if not msgs:
        return ""
    lines = []
    for m in msgs:
        who = "Client" if m["role"] == "user" else "Moov Assist"
        lines.append(f"{who}: {m['text']}")
    return "\n".join(lines)


def get(conversation_id: str) -> dict[str, Any] | None:
    _ensure_loaded()
    with _LOCK:
        conv = _STORE.get(conversation_id)
        return dict(conv) if conv else None


def list_for_user(user_id: str | None, limit: int = 20) -> list[dict[str, Any]]:
    _ensure_loaded()
    if not user_id:
        return []
    with _LOCK:
        ids = list(_BY_USER.get(user_id) or [])[:limit]
        out = []
        for cid in ids:
            conv = _STORE.get(cid)
            if not conv:
                continue
            msgs = conv.get("messages") or []
            preview = msgs[-1]["text"] if msgs else ""
            out.append(
                {
                    "id": cid,
                    "title": conv.get("title") or "Conversation",
                    "updatedAt": conv.get("updatedAt") or 0,
                    "preview": (preview[:120] + "…") if len(preview) > 120 else preview,
                    "messageCount": len(msgs),
                }
            )
        return out
