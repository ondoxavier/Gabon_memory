"""Consommation des fournisseurs payants, par origine, et protection des quotas pendant les tests.

- Origine d'un appel : « test » pour le trafic marqué des contrôles automatiques
  (en-tête `X-Moov-Usage: test` accompagné de la clé service, ou jeton Live portant
  `usage: test`), « client » sinon. Rien d'autre ne peut se déclarer « test ».
- `record` compte chaque appel payant (modèle de langage, transcription, synthèse,
  session Live), réussi ou non, avec sa durée : l'espace super administrateur voit
  la consommation du jour, clients et tests séparés.
- `cached` sert le trafic de test depuis un cache de 24 h (transcriptions, réponses
  du modèle, synthèses) : un contrôle relancé dans la journée ne reconsomme rien.
  Le trafic client n'est jamais mis en cache.
- `test_budget_left` borne les appels payants des tests sur la journée
  (`VOICE_TEST_DAILY_BUDGET`) ; au-delà, l'API refuse le trafic de test (429)
  plutôt que d'entamer le quota des clients.

Compteurs en mémoire, recopiés au mieux dans `api/data/runtime/usage.json` (perdu
au redéploiement Railway, sauf volume monté) ; les sept derniers jours sont gardés.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import threading
import time
from collections import OrderedDict
from contextvars import ContextVar
from pathlib import Path
from typing import Any, Callable, TypeVar

logger = logging.getLogger(__name__)

T = TypeVar("T")

_LOCK = threading.Lock()
_ORIGIN: ContextVar[str] = ContextVar("usage_origin", default="client")
_DEFAULT_PATH = Path(__file__).resolve().parents[1] / "data" / "runtime" / "usage.json"
_DAYS_KEPT = 7
_CACHE_TTL = 24 * 3600.0
_CACHE_MAX_BYTES = 64 * 1024 * 1024

# jour → origine → type → fournisseur → {calls, failures, seconds}
_DAYS: dict[str, dict[str, Any]] = {}
# Cache des tests : clé → (échéance, taille, valeur)
_CACHE: "OrderedDict[str, tuple[float, int, Any]]" = OrderedDict()
_cache_bytes = 0
_last_save = 0.0
_loaded = False

KINDS = ("llm", "stt", "tts", "live")


class TestBudgetExceeded(RuntimeError):
    """Plafond quotidien des appels payants des tests atteint."""


def _today() -> str:
    return time.strftime("%Y-%m-%d", time.gmtime())


def _path() -> Path:
    raw = (os.getenv("USAGE_PATH") or "").strip()
    return Path(raw) if raw else _DEFAULT_PATH


def _load_once() -> None:
    global _loaded
    if _loaded:
        return
    _loaded = True
    try:
        data = json.loads(_path().read_text(encoding="utf-8"))
        if isinstance(data, dict):
            _DAYS.update({k: v for k, v in data.items() if isinstance(v, dict)})
    except (OSError, ValueError):
        pass


def _save_soon() -> None:
    """Recopie au plus toutes les 30 s ; un disque en lecture seule n'est pas une panne."""
    global _last_save
    now = time.monotonic()
    if now - _last_save < 30:
        return
    _last_save = now
    try:
        path = _path()
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(_DAYS, ensure_ascii=False), encoding="utf-8")
        tmp.replace(path)
    except OSError as exc:
        logger.debug("Consommation : écriture impossible (%s)", exc)


# ——— Origine ———


def origin() -> str:
    return _ORIGIN.get()


def is_test() -> bool:
    return _ORIGIN.get() == "test"


def set_origin(value: str):
    """Fixe l'origine du contexte courant ; renvoie le jeton pour `reset_origin`."""
    return _ORIGIN.set("test" if value == "test" else "client")


def reset_origin(token) -> None:
    _ORIGIN.reset(token)


# ——— Comptage ———


def _bucket(day: str, who: str, kind: str, provider: str) -> dict[str, float]:
    by_origin = _DAYS.setdefault(day, {}).setdefault(who, {})
    return by_origin.setdefault(kind, {}).setdefault(provider or "inconnu", {"calls": 0, "failures": 0, "seconds": 0.0})


def record(kind: str, provider: str, *, ok: bool = True, seconds: float = 0.0) -> None:
    """Compte un appel payant (réussi ou non) pour l'origine courante."""
    with _LOCK:
        _load_once()
        day = _today()
        bucket = _bucket(day, origin(), kind, provider)
        bucket["calls"] += 1
        if not ok:
            bucket["failures"] += 1
        bucket["seconds"] = round(bucket["seconds"] + max(0.0, seconds), 2)
        for old in sorted(_DAYS)[:-_DAYS_KEPT]:
            _DAYS.pop(old, None)
        _save_soon()


def _test_calls_today() -> int:
    day = _DAYS.get(_today(), {}).get("test", {})
    return int(sum(p["calls"] for kind in KINDS for p in (day.get(kind) or {}).values()))


def test_budget() -> int:
    try:
        return max(0, int(float(os.getenv("VOICE_TEST_DAILY_BUDGET", "200") or 200)))
    except ValueError:
        return 200


def test_budget_left() -> int:
    with _LOCK:
        _load_once()
        return max(0, test_budget() - _test_calls_today())


def ensure_test_budget() -> None:
    """À l'entrée d'un appel de test : refuse s'il ne reste plus de budget."""
    if is_test() and test_budget_left() <= 0:
        raise TestBudgetExceeded("Budget quotidien des tests de voix atteint")


# ——— Cache des tests ———


def _size(value: Any) -> int:
    if isinstance(value, (bytes, bytearray)):
        return len(value)
    if isinstance(value, str):
        return len(value.encode("utf-8", "ignore"))
    if isinstance(value, (tuple, list)):
        return sum(_size(v) for v in value) + 16
    return len(repr(value))


def cache_key(kind: str, *parts: Any) -> str:
    digest = hashlib.sha256()
    for part in parts:
        digest.update(part if isinstance(part, (bytes, bytearray)) else repr(part).encode("utf-8", "ignore"))
        digest.update(b"\x00")
    return f"{kind}:{digest.hexdigest()}"


def cached(kind: str, key: str, compute: Callable[[], T]) -> T:
    """Trafic de test : valeur du cache de 24 h si elle existe, sinon calculée puis gardée.

    Trafic client : toujours calculée, jamais gardée.
    """
    global _cache_bytes
    if not is_test():
        return compute()
    now = time.monotonic()
    with _LOCK:
        hit = _CACHE.get(key)
        if hit and hit[0] > now:
            _CACHE.move_to_end(key)
            _load_once()
            _bucket(_today(), "test", "cache", kind)["calls"] += 1
            return hit[2]
    value = compute()
    if value is None:
        return value  # échec : rien à garder, le contrôle suivant réessaiera
    size = _size(value)
    if size > _CACHE_MAX_BYTES // 4:
        return value
    with _LOCK:
        old = _CACHE.pop(key, None)
        if old:
            _cache_bytes -= old[1]
        _CACHE[key] = (now + _CACHE_TTL, size, value)
        _cache_bytes += size
        while _cache_bytes > _CACHE_MAX_BYTES and _CACHE:
            _, (_, dropped, _) = _CACHE.popitem(last=False)
            _cache_bytes -= dropped
    return value


# ——— Vue super administrateur ———


def snapshot() -> dict[str, Any]:
    """Consommation du jour (UTC) et des jours précédents, clients et tests séparés."""
    with _LOCK:
        _load_once()
        today = _today()
        days = []
        for day in sorted(_DAYS, reverse=True):
            entry = {"day": day}
            for who in ("client", "test"):
                by_kind = _DAYS[day].get(who, {})
                entry[who] = {
                    kind: {name: dict(stats) for name, stats in sorted((by_kind.get(kind) or {}).items())}
                    for kind in KINDS
                    if by_kind.get(kind)
                }
                entry[f"{who}_calls"] = int(
                    sum(p["calls"] for kind in KINDS for p in (by_kind.get(kind) or {}).values())
                )
            entry["test_cache_hits"] = int(
                sum(p["calls"] for p in (_DAYS[day].get("test", {}).get("cache") or {}).values())
            )
            days.append(entry)
        return {
            "today": today,
            "test_budget": test_budget(),
            "test_budget_left": max(0, test_budget() - _test_calls_today()),
            "test_cache_entries": len(_CACHE),
            "days": days,
        }


def reset_for_tests() -> None:
    """Remise à zéro (tests unitaires)."""
    global _cache_bytes, _loaded
    with _LOCK:
        _DAYS.clear()
        _CACHE.clear()
        _cache_bytes = 0
        _loaded = True
