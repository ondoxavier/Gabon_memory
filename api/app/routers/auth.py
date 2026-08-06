"""Authentification de démonstration : OTP sur comptes provisoires."""

from __future__ import annotations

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


@router.post("/otp")
def auth_otp(body: OtpIn):
    phone = normalize_phone(body.phone)
    user = lookup_user(phone)
    if not user:
        raise HTTPException(
            status_code=403,
            detail=(
                "Numéro non autorisé sur ce POC. Utilisez +241 06123456 (Jean Direl), "
                "+241 06123457 (Christian BEYEME) ou +241 06123458 (Xavier Ondo)."
            ),
        )

    if body.code:
        if body.code.strip() != DEMO_OTP:
            raise HTTPException(status_code=400, detail=f"Code invalide (démo : {DEMO_OTP})")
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

    return {
        "challengeId": uuid.uuid4().hex,
        "expiresIn": 300,
        "mock": True,
        "hint": f"Code démo pour {user['displayName']} : {DEMO_OTP}",
        "userPreview": user["displayName"],
    }


@router.get("/me")
def auth_me(authorization: str | None = Header(default=None)):
    user = resolve_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Non authentifié")
    return {"user": user}
