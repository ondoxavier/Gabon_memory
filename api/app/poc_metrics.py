"""Compteurs POC pour le tableau de bord (efficacité Ayem)."""

from __future__ import annotations

import threading
import time
from collections import Counter
from typing import Any

_LOCK = threading.Lock()
_STARTED = time.time()
_TURNS = 0
_ESCALATE = 0
_WITH_SOURCES = 0
_ENGINES: Counter[str] = Counter()


def record_turn(
    *,
    engine: str = "",
    escalate: bool = False,
    has_sources: bool = False,
) -> None:
    global _TURNS, _ESCALATE, _WITH_SOURCES
    with _LOCK:
        _TURNS += 1
        if escalate:
            _ESCALATE += 1
        if has_sources:
            _WITH_SOURCES += 1
        key = (engine or "unknown").strip() or "unknown"
        _ENGINES[key] += 1


def record_escalate() -> None:
    global _ESCALATE
    with _LOCK:
        _ESCALATE += 1


def snapshot() -> dict[str, Any]:
    with _LOCK:
        turns = _TURNS
        escalate = _ESCALATE
        sourced = _WITH_SOURCES
        top = _ENGINES.most_common(8)
    return {
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "uptimeSeconds": int(time.time() - _STARTED),
        "turns": turns,
        "escalateCount": escalate,
        "escalateRate": round(escalate / turns, 3) if turns else 0.0,
        "sourcedCount": sourced,
        "sourcedRate": round(sourced / turns, 3) if turns else 0.0,
        "topEngines": [{"engine": e, "count": c} for e, c in top],
    }
