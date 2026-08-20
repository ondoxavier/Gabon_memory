"""Accès au jeu de données de démonstration partagé.

Source unique de vérité : `data/sandbox/accounts.json` à la racine du dépôt,
recopié dans `api/data/sandbox/` par `scripts/sync_sandbox_data.sh` parce que
`api/` est déployé depuis son propre sous-dossier. Les mêmes comptes alimentent
le socle Next.js, ce qui évite que l'assistant annonce un solde différent de
celui affiché à l'écran.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any

_API_DIR = Path(__file__).resolve().parents[1]
_CANDIDATES = (
    _API_DIR / "data" / "sandbox" / "accounts.json",
    _API_DIR.parent / "data" / "sandbox" / "accounts.json",
)


def dataset_path() -> Path:
    for candidate in _CANDIDATES:
        if candidate.exists():
            return candidate
    raise FileNotFoundError(
        "Jeu de données de démonstration introuvable. "
        "Lancez scripts/sync_sandbox_data.sh depuis la racine du dépôt."
    )


@lru_cache(maxsize=1)
def dataset() -> dict[str, Any]:
    return json.loads(dataset_path().read_text(encoding="utf-8"))


def accounts() -> list[dict[str, Any]]:
    return dataset()["accounts"]


def offer_catalog() -> list[dict[str, Any]]:
    return dataset()["offerCatalog"]


def currency() -> str:
    return dataset().get("currency", "XAF")


def demo_otp() -> str:
    import os
    import re

    from_env = re.sub(r"\D", "", os.getenv("DEMO_OTP") or "")
    return from_env or re.sub(r"\D", "", str(dataset().get("demoOtp", "")))


def demo_pin() -> str:
    """PIN sandbox 4 chiffres — jamais loggé ni renvoyé au client."""
    import os
    import re

    from_env = re.sub(r"\D", "", os.getenv("DEMO_PIN") or "")
    return from_env or re.sub(r"\D", "", str(dataset().get("demoPin", "")))


def agencies() -> list[dict[str, Any]]:
    return list(dataset().get("agencies") or [])


def hours_ago(hours: float) -> datetime:
    """Les dates du jeu de données sont relatives pour que la démo ne vieillisse pas."""
    return datetime.now(timezone.utc) - timedelta(hours=hours)
