"""Dépendances partagées par les routers : garde d'API et résolution de session."""

from __future__ import annotations

import os
from typing import Annotated

from fastapi import Header, HTTPException, Request

from app.security import authorize_request, verify_access_token
from app.users import lookup_user, normalize_phone

# Sessions legacy (uuid) — complétées par les JWT HMAC durables.
SESSIONS: dict[str, dict] = {}


def guard_ai(
    request: Request,
    x_assistant_api_key: Annotated[str | None, Header(alias="X-Assistant-Api-Key")] = None,
    authorization: Annotated[str | None, Header()] = None,
):
    return authorize_request(
        request,
        x_assistant_api_key=x_assistant_api_key,
        authorization=authorization,
    )


def resolve_user(authorization: str | None) -> dict | None:
    if not authorization or not authorization.lower().startswith("bearer "):
        return None
    token = authorization.split(" ", 1)[1].strip()
    if token in SESSIONS:
        return SESSIONS[token]
    if token.count(".") == 2:
        try:
            claims = verify_access_token(token)
            phone = claims.get("phone") or ""
            user = lookup_user(normalize_phone(str(phone))) if phone else None
            if user:
                return user
            return {
                "id": claims.get("sub"),
                "displayName": claims.get("name") or "Client Moov",
                "phone": phone,
                "phoneE164": phone,
                "initials": "MA",
                "locale": "fr",
            }
        except HTTPException:
            return None
    return None


def want_audio(flag: bool | None = True) -> bool:
    if flag is False:
        return False
    return (os.getenv("VOICE_TTS_ENABLED", "1") or "1").strip() not in ("0", "false", "False")


def outbound_trust_env() -> bool:
    """httpx doit-il respecter HTTP(S)_PROXY / ALL_PROXY ?

    Par défaut non : les VPN locaux (SOCKS) provoquent souvent des 403
    (ElevenLabs, Mistral, OpenRouter) et cassent Gemini. Opt-in :
    OUTBOUND_TRUST_ENV=1 ou LIVE_WS_USE_PROXY=1.
    """
    for name in ("OUTBOUND_TRUST_ENV", "LIVE_WS_USE_PROXY"):
        if (os.getenv(name) or "").strip().lower() in {"1", "true", "yes", "on"}:
            return True
    return False


def httpx_client_kwargs(**extra: object) -> dict:
    """Kwargs communs pour les clients httpx sortants (LLM / STT / TTS)."""
    kw: dict = {"trust_env": outbound_trust_env()}
    kw.update(extra)
    return kw
