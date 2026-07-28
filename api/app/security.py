"""Contrôles d'accès partagés par les routes HTTP et le WebSocket Live."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import time
from typing import Any

from fastapi import Header, HTTPException, WebSocket


def _env(name: str) -> str:
    return (os.getenv(name) or "").strip()


def _production() -> bool:
    return _env("APP_ENV").lower() == "production" or _env("ENVIRONMENT").lower() == "production"


def require_service_key(
    x_assistant_api_key: str | None = Header(default=None),
) -> None:
    """Protège les appels BFF Next.js -> FastAPI.

    En développement la clé reste optionnelle pour préserver le démarrage local.
    En production, l'absence de configuration ferme explicitement le service.
    """
    expected = _env("ASSISTANT_API_KEY")
    if not expected:
        if _production():
            raise HTTPException(status_code=503, detail="ASSISTANT_API_KEY non configurée")
        return
    if not x_assistant_api_key or not hmac.compare_digest(x_assistant_api_key, expected):
        raise HTTPException(status_code=401, detail="Clé de service invalide")


def require_admin_key(
    x_admin_api_key: str | None = Header(default=None),
) -> None:
    expected = _env("KNOWLEDGE_ADMIN_KEY") or _env("ASSISTANT_API_KEY")
    if not expected:
        if _production():
            raise HTTPException(status_code=503, detail="KNOWLEDGE_ADMIN_KEY non configurée")
        return
    if not x_admin_api_key or not hmac.compare_digest(x_admin_api_key, expected):
        raise HTTPException(status_code=401, detail="Accès administrateur refusé")


def _b64url_decode(value: str) -> bytes:
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def verify_user_token(token: str) -> dict[str, Any]:
    """Vérifie sans dépendance externe les JWT HS256 émis par Next.js/jose."""
    secret = _env("SESSION_SECRET")
    if len(secret) < 32:
        raise ValueError("SESSION_SECRET non configuré")
    parts = token.split(".")
    if len(parts) != 3:
        raise ValueError("Jeton mal formé")
    encoded_header, encoded_payload, encoded_signature = parts
    header = json.loads(_b64url_decode(encoded_header))
    if header.get("alg") != "HS256":
        raise ValueError("Algorithme JWT refusé")
    signing_input = f"{encoded_header}.{encoded_payload}".encode()
    expected = hmac.new(secret.encode(), signing_input, hashlib.sha256).digest()
    actual = _b64url_decode(encoded_signature)
    if not hmac.compare_digest(actual, expected):
        raise ValueError("Signature JWT invalide")
    payload = json.loads(_b64url_decode(encoded_payload))
    now = int(time.time())
    if int(payload.get("exp") or 0) <= now:
        raise ValueError("Jeton expiré")
    if payload.get("iss") != "moov-assist" or payload.get("aud") != "moov-money":
        raise ValueError("Audience JWT invalide")
    if not payload.get("sub"):
        raise ValueError("Sujet JWT absent")
    return payload


async def authenticate_websocket(websocket: WebSocket) -> dict[str, Any] | None:
    """Authentifie le Live et contrôle l'origine du navigateur.

    Les previews Vercel (*.vercel.app) sont acceptées pour le POC Moov Assist,
    en plus de CORS_ORIGINS.
    """
    default_origins = (
        "http://localhost:3000,http://127.0.0.1:3000,"
        "http://localhost:3001,http://127.0.0.1:3001"
    )
    origins = {
        value.strip()
        for value in (_env("CORS_ORIGINS") or default_origins).split(",")
        if value.strip()
    }
    origin = websocket.headers.get("origin")
    if origin and origin not in origins:
        vercel_ok = origin.endswith(".vercel.app")
        if not vercel_ok:
            await websocket.close(code=1008, reason="Origin refusée")
            return None

    token = websocket.query_params.get("access_token") or ""
    if not token:
        if _production():
            await websocket.close(code=1008, reason="Authentification requise")
            return None
        return {"sub": "development-user"}
    try:
        return verify_user_token(token)
    except (ValueError, TypeError, json.JSONDecodeError):
        await websocket.close(code=1008, reason="Jeton invalide")
        return None
