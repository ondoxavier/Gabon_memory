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


# Lecture des dossiers d'un client (contrat C5). Délai court : la lecture se fait
# pendant un tour de conversation, qui ne doit pas attendre le socle 8 secondes.
LIST_TIMEOUT_SECONDS = 3.0


def list_tickets(customer_id: str) -> list[dict[str, Any]] | None:
    """Dossiers du client via `GET /api/service/tickets?customerId=…`.

    Renvoie la liste (éventuellement vide) lue dans le socle, ou None si le
    socle n'est pas configuré ou ne répond pas : l'appelant garde alors le jeu
    de démonstration. Aucune note interne n'en sort, seulement le statut et la
    dernière réponse publique de l'équipe. Le journal ne cite pas le client.
    """
    if not configured() or not customer_id:
        return None
    try:
        response = httpx.get(
            f"{base_url()}/api/service/tickets",
            params={"customerId": customer_id[:120]},
            headers={"X-Service-Key": service_key()},
            timeout=LIST_TIMEOUT_SECONDS,
        )
        response.raise_for_status()
        rows = (response.json() or {}).get("tickets")
    except Exception as exc:  # noqa: BLE001
        print(f"[socle] lecture des dossiers impossible : {type(exc).__name__}")
        return None
    if not isinstance(rows, list):
        return None
    out: list[dict[str, Any]] = []
    for row in rows:
        if not isinstance(row, dict) or not row.get("reference"):
            continue
        reply = row.get("lastAgentReply") if isinstance(row.get("lastAgentReply"), dict) else None
        out.append(
            {
                "reference": str(row.get("reference") or "")[:40],
                "status": str(row.get("status") or "OPEN"),
                "statusLabel": str(row.get("statusLabel") or ""),
                "category": str(row.get("category") or ""),
                "updatedAt": str(row.get("updatedAt") or ""),
                "lastAgentReply": (
                    {"text": str(reply.get("text") or "")[:600], "at": str(reply.get("at") or "")}
                    if reply
                    else None
                ),
            }
        )
    return out
