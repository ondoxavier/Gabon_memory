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
_FANG_TURNS = 0
_FANG_VALIDATED = 0
_ENGINES: Counter[str] = Counter()
# Contrôles de sécurité (entrée et sortie) : compteurs agrégés seulement, sans
# texte ni identifiant, pour l'écran du super administrateur.
_SAFETY_EVENTS = 0
_SAFETY_BLOCKED = 0
_SAFETY_BY_CATEGORY: Counter[str] = Counter()
_SAFETY_BY_CHANNEL: Counter[str] = Counter()
_SAFETY_BY_DIRECTION: Counter[str] = Counter()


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


def record_fang_turn(*, validated: bool) -> None:
    """Tour en fang : la réponse s'appuie-t-elle sur un bloc [FANG validé] ou sur le repli français ?"""
    global _FANG_TURNS, _FANG_VALIDATED
    with _LOCK:
        _FANG_TURNS += 1
        if validated:
            _FANG_VALIDATED += 1


def record_escalate() -> None:
    global _ESCALATE
    with _LOCK:
        _ESCALATE += 1


def record_safety(*, channel: str, category: str, action: str, direction: str = "input") -> None:
    """Un contrôle de sécurité s'est déclenché (refus ou simple signalement)."""
    global _SAFETY_EVENTS, _SAFETY_BLOCKED
    with _LOCK:
        _SAFETY_EVENTS += 1
        if action == "block":
            _SAFETY_BLOCKED += 1
        _SAFETY_BY_CATEGORY[(category or "unknown").strip() or "unknown"] += 1
        _SAFETY_BY_CHANNEL[(channel or "unknown").strip() or "unknown"] += 1
        _SAFETY_BY_DIRECTION[(direction or "input").strip() or "input"] += 1


def safety_snapshot() -> dict[str, Any]:
    with _LOCK:
        return {
            "events": _SAFETY_EVENTS,
            "blocked": _SAFETY_BLOCKED,
            "byCategory": [{"category": c, "count": n} for c, n in _SAFETY_BY_CATEGORY.most_common()],
            "byChannel": dict(_SAFETY_BY_CHANNEL),
            "byDirection": dict(_SAFETY_BY_DIRECTION),
        }


def snapshot() -> dict[str, Any]:
    with _LOCK:
        turns = _TURNS
        escalate = _ESCALATE
        sourced = _WITH_SOURCES
        fang_turns = _FANG_TURNS
        fang_validated = _FANG_VALIDATED
        top = _ENGINES.most_common(8)
    return {
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "uptimeSeconds": int(time.time() - _STARTED),
        "turns": turns,
        "escalateCount": escalate,
        "escalateRate": round(escalate / turns, 3) if turns else 0.0,
        "sourcedCount": sourced,
        "sourcedRate": round(sourced / turns, 3) if turns else 0.0,
        "fangTurns": fang_turns,
        "fangValidatedCount": fang_validated,
        "fangValidatedRate": round(fang_validated / fang_turns, 3) if fang_turns else 0.0,
        "topEngines": [{"engine": e, "count": c} for e, c in top],
        "safety": safety_snapshot(),
    }
