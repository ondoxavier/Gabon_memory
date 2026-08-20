"""Authentification de démonstration : mot de passe d'accès + OTP (jamais exposé)."""

from __future__ import annotations

import hmac
import os
import re
import uuid

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel

from app.deps import SESSIONS, resolve_user
from app.security import mint_access_token
from app.users import DEMO_OTP, lookup_user, normalize_phone

router = APIRouter(prefix="/api/auth", tags=["auth"])

TOKEN_TTL_SECONDS = 86_400


class OtpIn(BaseModel):
    phone: str
    code: str | None = None
    password: str | None = None


def _normalize_otp(raw: str | None) -> str:
    return re.sub(r"\D", "", raw or "")


def _access_password() -> str:
    return (os.getenv("DEMO_ACCESS_PASSWORD") or "").strip()


def _password_ok(candidate: str | None) -> bool:
    expected = _access_password()
    if not expected:
        # Sans secret : autoriser uniquement hors production (dev local).
        env = (os.getenv("RAILWAY_ENVIRONMENT") or os.getenv("ENV") or "").lower()
        return env not in {"production", "prod"}
    return hmac.compare_digest(candidate or "", expected)


@router.post("/otp")
def auth_otp(body: OtpIn):
    if not _password_ok(body.password):
        raise HTTPException(status_code=401, detail="Mot de passe d’accès incorrect.")

    phone = normalize_phone(body.phone)
    user = lookup_user(phone)
    if not user:
        raise HTTPException(status_code=403, detail="Numéro non autorisé sur ce POC.")

    if body.code:
        if _normalize_otp(body.code) != _normalize_otp(DEMO_OTP):
            raise HTTPException(status_code=400, detail="Code invalide.")
        legacy = uuid.uuid4().hex
        SESSIONS[legacy] = user
        return {
            "verified": True,
            "mock": True,
            "accessToken": mint_access_token(user, ttl_seconds=TOKEN_TTL_SECONDS),
            "legacyToken": legacy,
            "user": {
                "id": user["id"],
                "displayName": user["displayName"],
                "phone": user["phone"],
                "phoneE164": user["phoneE164"],
                "initials": user["initials"],
                "locale": user["locale"],
            },
            "expiresIn": TOKEN_TTL_SECONDS,
        }

    # Aucun hint contenant l’OTP.
    return {
        "challengeId": uuid.uuid4().hex,
        "expiresIn": 300,
        "mock": True,
        "userPreview": user["displayName"],
    }


@router.get("/me")
def auth_me(authorization: str | None = Header(default=None)):
    user = resolve_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Non authentifié")
    return {"user": user}
