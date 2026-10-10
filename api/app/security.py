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
        raise RuntimeError(
            "SESSION_SECRET (ou API_SESSION_SECRET) doit être défini avec au moins "
            "32 caractères : aucun secret de repli n'est utilisé."
        )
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


def _verify_hs256_jwt(token: str, *, issuer: str, audience: str) -> dict[str, Any]:
    """Vérifie un JWT compact HS256 (header_b64.payload_b64.sig_b64) signé avec
    `session_secret()`. Compatible avec les jetons émis par `jose` (Next.js) et
    par `mint_access_token` (FastAPI), qui partagent le même format JWS."""
    header_b64, payload_b64, sig_b64 = token.split(".")
    expected = _b64url(
        hmac.new(session_secret(), f"{header_b64}.{payload_b64}".encode(), hashlib.sha256).digest()
    )
    if not hmac.compare_digest(expected, sig_b64):
        raise ValueError("bad sig")
    payload = json.loads(_b64url_decode(payload_b64))
    if int(payload.get("exp") or 0) < int(time.time()):
        raise ValueError("expired")
    if payload.get("iss") != issuer or payload.get("aud") != audience:
        raise ValueError("bad claims")
    return payload


def verify_access_token(token: str) -> dict[str, Any]:
    try:
        return _verify_hs256_jwt(token, issuer="moov-assist-api", audience="moov-assist")
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=401, detail="Session invalide ou expirée") from exc


def verify_live_token(token: str) -> dict[str, Any]:
    """Vérifie le jeton Live (scope `assistant:live`, TTL 5 min) émis par Next.js
    (`createLiveToken`) pour autoriser une session `/ws/live`."""
    try:
        payload = _verify_hs256_jwt(token, issuer="moov-assist", audience="moov-money")
        if payload.get("scope") != "assistant:live" or not payload.get("sub"):
            raise ValueError("bad scope")
        return payload
    except Exception as exc:  # noqa: BLE001
        # Raison précise (journalisée par /ws/live, jamais le jeton) : un jeton expiré se
        # règle côté navigateur (jeton neuf), une signature non reconnue côté configuration
        # (SESSION_SECRET différent entre Vercel et Railway).
        reason = str(exc)
        detail = {
            "expired": "Jeton Live expiré",
            "bad sig": "Jeton Live non reconnu (signature)",
            "bad claims": "Jeton Live d'un autre émetteur",
            "bad scope": "Jeton Live sans droit d'accès au Live",
        }.get(reason, "Jeton Live illisible")
        raise HTTPException(status_code=401, detail=detail) from exc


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


def authorize_websocket(
    websocket: WebSocket,
    api_key: str | None = None,
    access_token: str | None = None,
) -> dict[str, Any]:
    """Rate-limit puis authentification obligatoire — jamais de bascule fail-open.

    Aucune connexion `/ws/live` n'est acceptée sans un jeton Live valide (fourni
    par le navigateur via `access_token`) ou, pour un appel serveur à serveur,
    une clé API service valide. Ce n'est plus conditionné par l'environnement
    (dev/prod) ni par une variable d'activation optionnelle : par défaut on
    refuse, quel que soit `NODE_ENV`/`ENV`.
    """
    rate_limit(f"ws:{client_ip(websocket=websocket)}", limit=40, window_seconds=60)

    expected_key = assistant_api_key()
    provided_key = (api_key or websocket.query_params.get("api_key") or "").strip()
    if expected_key and provided_key and hmac.compare_digest(provided_key, expected_key):
        return {}

    token = (access_token or websocket.query_params.get("access_token") or "").strip()
    if not token:
        raise HTTPException(status_code=401, detail="Authentification requise pour /ws/live")
    return verify_live_token(token)


def max_audio_bytes() -> int:
    raw = _env("MAX_AUDIO_BYTES", str(3 * 1024 * 1024))
    try:
        return max(64_000, int(raw))
    except ValueError:
        return 3 * 1024 * 1024
