"""Comptes provisoires Gabon — POC.

Les comptes proviennent de `data/sandbox/accounts.json`, partagé avec le socle
Next.js, pour qu'un numéro accepté à la connexion soit exactement un numéro
disposant d'un portefeuille de démonstration.
"""

from __future__ import annotations

from functools import lru_cache

from app import sandbox_data


@lru_cache(maxsize=1)
def _users() -> dict[str, dict]:
    return {
        seed["phone"]: {
            "id": seed["id"],
            "displayName": seed["displayName"],
            "phone": seed["phone"],
            "phoneE164": seed["phoneE164"],
            "locale": seed.get("locale", "fr"),
            "initials": seed["initials"],
            "role": seed.get("role", "CUSTOMER"),
        }
        for seed in sandbox_data.accounts()
    }


def __getattr__(name: str):
    if name == "PROVISIONAL_USERS":
        return _users()
    if name == "DEMO_OTP":
        return sandbox_data.demo_otp()
    raise AttributeError(name)


def normalize_phone(raw: str) -> str:
    digits = "".join(c for c in (raw or "") if c.isdigit())
    if digits.startswith("241") and len(digits) >= 11:
        digits = digits[3:]
    if len(digits) == 8 and digits[0] in "1234567":
        digits = "0" + digits
    return digits


def lookup_user(phone: str) -> dict | None:
    return _users().get(normalize_phone(phone))
