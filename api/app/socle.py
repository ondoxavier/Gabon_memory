"""Pont vers le socle Next.js (référentiel unique des réclamations).

L'assistant ne tient pas son propre registre de tickets : une escalade doit
créer la même réclamation que l'écran Assistance, sans quoi le client ne
retrouve pas son dossier. Si le socle n'est pas joignable, on retombe sur un
accusé local plutôt que de perdre la demande — l'appelant est prévenu par
`persisted: False`.
"""

from __future__ import annotations

import os
from typing import Any

import httpx

TIMEOUT_SECONDS = 8.0


def base_url() -> str:
    return (os.getenv("SOCLE_API_URL") or "").rstrip("/")


def service_key() -> str:
    return (os.getenv("SOCLE_SERVICE_KEY") or "").strip()


def configured() -> bool:
    return bool(base_url() and service_key())


def create_ticket(
    *,
    customer_id: str,
    reason: str,
    summary: str = "",
    conversation_id: str | None = None,
    category: str | None = None,
) -> dict[str, Any] | None:
    """Crée une réclamation via `POST /api/escalate`. Retourne None si le socle
    n'est pas configuré ou refuse l'appel."""
    if not configured() or not customer_id:
        return None

    payload: dict[str, Any] = {"customerId": customer_id, "reason": reason}
    if summary:
        payload["summary"] = summary[:1200]
    if conversation_id:
        payload["conversationId"] = conversation_id
    if category:
        payload["category"] = category

    try:
        response = httpx.post(
            f"{base_url()}/api/escalate",
            json=payload,
            headers={"X-Service-Key": service_key()},
            timeout=TIMEOUT_SECONDS,
        )
        response.raise_for_status()
        return response.json()
    except Exception as exc:  # noqa: BLE001
        print(f"[socle] escalade non transmise : {exc}")
        return None
