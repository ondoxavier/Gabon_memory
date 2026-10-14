"""Espace super administrateur : quotas des fournisseurs, modèles disponibles, réglages à chaud.

Accès : jeton `scope=superadmin` (HS256, `SESSION_SECRET`, 15 min) émis par le
socle Next après saisie du code confidentiel, plus la clé service quand elle est
configurée. Aucune clé de fournisseur n'est jamais renvoyée.
"""

from __future__ import annotations

import hmac
import time
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field

from app import provider_status, runtime_settings, usage
from app.security import _verify_hs256_jwt, assistant_api_key, client_ip, rate_limit

router = APIRouter(prefix="/api/admin", tags=["super-admin"])

_INVENTORY_TTL = 300.0
_inventory_cache: dict[str, Any] = {"at": 0.0, "data": None}


def require_super_admin(
    request: Request,
    x_assistant_api_key: Annotated[str | None, Header(alias="X-Assistant-Api-Key")] = None,
    authorization: Annotated[str | None, Header()] = None,
) -> dict[str, Any]:
    rate_limit(f"admin:{client_ip(request=request)}", limit=60, window_seconds=60)
    expected = assistant_api_key()
    if expected and not hmac.compare_digest((x_assistant_api_key or "").strip(), expected):
        raise HTTPException(status_code=401, detail="Clé service requise")
    token = (authorization or "").split(" ", 1)[1].strip() if (authorization or "").lower().startswith("bearer ") else ""
    try:
        claims = _verify_hs256_jwt(token, issuer="moov-assist", audience="moov-money")
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=401, detail="Accès super administrateur requis") from exc
    if claims.get("scope") != "superadmin" or not claims.get("sub"):
        raise HTTPException(status_code=403, detail="Accès super administrateur requis")
    return claims


Admin = Annotated[dict[str, Any], Depends(require_super_admin)]


@router.get("/overview")
def overview(_claims: Admin):
    from app.live_ws import resolve_voice_mode
    from app.llm_router import available_providers
    from app.routers.health import _live_providers
    from app.voice import stt_order

    return {
        "effective": {
            "voice_mode": resolve_voice_mode(),
            "live_providers": _live_providers(),
            "llm_providers": available_providers(),
            "stt_order": stt_order(),
        },
        "settings": runtime_settings.describe(),
        "history": runtime_settings.history(),
        "cooldowns": runtime_settings.cooldowns(),
        # Consommation du jour par fournisseur, clients et contrôles automatiques séparés.
        "usage": usage.snapshot(),
    }


@router.get("/providers")
def providers(_claims: Admin, refresh: bool = False):
    now = time.monotonic()
    cached = _inventory_cache["data"]
    if refresh or cached is None or now - _inventory_cache["at"] > _INVENTORY_TTL:
        cached = provider_status.inventory()
        _inventory_cache.update(at=now, data=cached, checked_at=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()))
    return {"providers": cached, "checked_at": _inventory_cache.get("checked_at")}


class ProbeBody(BaseModel):
    providers: list[str] = Field(default_factory=list, max_length=10)
    model: str | None = Field(default=None, max_length=96)


@router.post("/providers/probe")
def probe(body: ProbeBody, _claims: Admin):
    names = body.providers or list(provider_status._PROBE_MODEL_ENV)
    if body.model and len(names) == 1:
        return {"results": [provider_status.probe(names[0], body.model)]}
    return {"results": provider_status.probe_many(names)}


class SettingsBody(BaseModel):
    # Valeur `null` : retour à la valeur du service.
    changes: dict[str, str | None] = Field(default_factory=dict)


@router.put("/settings")
def update_settings(body: SettingsBody, claims: Admin):
    try:
        applied = runtime_settings.update(body.changes, actor=str(claims.get("sub") or ""))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"applied": applied, "settings": runtime_settings.describe(), "history": runtime_settings.history()}


@router.post("/cooldowns/clear")
def clear_cooldowns(_claims: Admin):
    return {"cleared": runtime_settings.clear_cooldowns()}
