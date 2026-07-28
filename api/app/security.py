"""Sécurité FastAPI Moov Assist — auth service, rate-limit, tokens durables (stdlib)."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from collections import defaultdict, deque
from threading import Lock
from typing import Any

from fastapi import HTTPException, Request, WebSocket

_RATE_LOCK = Lock()
_RATE: dict[str, deque[float]] = defaultdict(deque)


def _env(name: str, default: str = "") -> str:
    return (os.getenv(name) or default).strip()


def session_secret() -> bytes:
    raw = _env("SESSION_SECRET") or _env("API_SESSION_SECRET")
    if not raw or len(raw) < 32:
        raw = "development-only-secret-moov-assist-32chars!"
    return raw.encode("utf-8")


def assistant_api_key() -> str:
    return _env("ASSISTANT_API_KEY")


def require_api_key_in_production() -> bool:
    # Railway / container : exiger la clé si configurée OU si REQUIRE_API_KEY=1
    if _env("REQUIRE_API_KEY") in {"1", "true", "yes"}:
        return True
    if _env("REQUIRE_API_KEY") in {"0", "false", "no"}:
        return False
    return bool(_env("RAILWAY_ENVIRONMENT") or _env("RAILWAY_PROJECT_ID"))


def client_ip(request: Request | None = None, websocket: WebSocket | None = None) -> str:
    if request is not None:
        forwarded = request.headers.get("x-forwarded-for") or ""
        if forwarded:
            return forwarded.split(",")[0].strip()
        if request.client:
            return request.client.host or "unknown"
    if websocket is not None:
        forwarded = websocket.headers.get("x-forwarded-for") or ""
        if forwarded:
            return forwarded.split(",")[0].strip()
        if websocket.client:
            return websocket.client.host or "unknown"
    return "unknown"


def rate_limit(key: str, limit: int = 30, window_seconds: float = 60.0) -> None:
    now = time.time()
    with _RATE_LOCK:
        q = _RATE[key]
        while q and now - q[0] > window_seconds:
            q.popleft()
        if len(q) >= limit:
            raise HTTPException(
                status_code=429,
                detail="Trop de requêtes. Réessayez dans une minute.",
                headers={"Retry-After": "60"},
            )
        q.append(now)


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode("ascii").rstrip("=")


def _b64url_decode(data: str) -> bytes:
    pad = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + pad)


def mint_access_token(user: dict[str, Any], ttl_seconds: int = 86400) -> str:
    now = int(time.time())
    header = _b64url(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
    payload = _b64url(
        json.dumps(
            {
                "sub": user.get("id") or user.get("phone"),
                "phone": user.get("phone"),
                "name": user.get("displayName"),
                "iat": now,
                "exp": now + ttl_seconds,
                "iss": "moov-assist-api",
                "aud": "moov-assist",
            },
            separators=(",", ":"),
        ).encode()
    )
    sig = _b64url(
        hmac.new(session_secret(), f"{header}.{payload}".encode(), hashlib.sha256).digest()
    )
    return f"{header}.{payload}.{sig}"


def verify_access_token(token: str) -> dict[str, Any]:
    try:
        header_b64, payload_b64, sig_b64 = token.split(".")
        expected = _b64url(
            hmac.new(
                session_secret(),
                f"{header_b64}.{payload_b64}".encode(),
                hashlib.sha256,
            ).digest()
        )
        if not hmac.compare_digest(expected, sig_b64):
            raise ValueError("bad sig")
        payload = json.loads(_b64url_decode(payload_b64))
        if int(payload.get("exp") or 0) < int(time.time()):
            raise ValueError("expired")
        if payload.get("iss") != "moov-assist-api" or payload.get("aud") != "moov-assist":
            raise ValueError("bad claims")
        return payload
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=401, detail="Session invalide ou expirée") from exc


def authorize_request(
    request: Request,
    *,
    x_assistant_api_key: str | None = None,
    authorization: str | None = None,
) -> dict[str, Any] | None:
    """Valide clé service (si configurée) et/ou JWT. Retourne claims user si présents."""
    rate_limit(f"ip:{client_ip(request=request)}", limit=90, window_seconds=60)
    expected = assistant_api_key()
    provided = (x_assistant_api_key or "").strip()
    key_ok = bool(expected) and bool(provided) and hmac.compare_digest(provided, expected)

    if expected and not key_ok:
        raise HTTPException(
            status_code=401,
            detail="Clé API assistant requise (X-Assistant-Api-Key)",
        )

    user_claims = None
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization.split(" ", 1)[1].strip()
        if token.count(".") == 2:
            user_claims = verify_access_token(token)
    return user_claims


def authorize_websocket(websocket: WebSocket, api_key: str | None = None) -> None:
    """Rate-limit WS. Clé service seulement si WS_REQUIRE_API_KEY=1 (Live navigateur sinon OK)."""
    rate_limit(f"ws:{client_ip(websocket=websocket)}", limit=40, window_seconds=60)
    if _env("WS_REQUIRE_API_KEY") not in {"1", "true", "yes"}:
        return
    expected = assistant_api_key()
    provided = (api_key or websocket.query_params.get("api_key") or "").strip()
    if expected and (not provided or not hmac.compare_digest(provided, expected)):
        raise HTTPException(status_code=401, detail="Clé API WebSocket requise")


def max_audio_bytes() -> int:
    raw = _env("MAX_AUDIO_BYTES", str(3 * 1024 * 1024))
    try:
        return max(64_000, int(raw))
    except ValueError:
        return 3 * 1024 * 1024
