"""Sécurité FastAPI Moov Assist — auth service, rate-limit, tokens durables (stdlib)."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import logging
import re
import time
from collections import defaultdict, deque
from dataclasses import dataclass
from threading import Lock
from typing import Any

from fastapi import HTTPException, Request, WebSocket

logger = logging.getLogger(__name__)

_RATE_LOCK = Lock()
_RATE: dict[str, deque[float]] = defaultdict(deque)

# Rôles du socle (énumération Prisma `Role`). Tout autre valeur retombe sur le
# rôle le moins privilégié : un jeton mal formé ne doit jamais élever un acteur.
ROLES: tuple[str, ...] = ("CUSTOMER", "AGENT", "ADMIN")
DEFAULT_ROLE = "CUSTOMER"
# Rôles qui ont un portefeuille simulé et peuvent lancer leurs propres opérations :
# le client, et l'administrateur de démonstration, qui est aussi un client
# (décision de Christian du 14 oct. 2026). Le conseiller n'en a aucun.
WALLET_ROLES = frozenset({"CUSTOMER", "ADMIN"})


def has_wallet(role: str | None) -> bool:
    return (role or DEFAULT_ROLE).upper() in WALLET_ROLES
TURN_SCOPE = "assistant:turn"
LIVE_SCOPE = "assistant:live"
SUPERADMIN_SCOPE = "superadmin"
_MAX_SUB_LEN = 120


def normalize_role(raw: Any) -> str:
    """Rôle dans l'énumération, sinon CUSTOMER (jamais d'élévation par défaut)."""
    role = str(raw or "").strip().upper()
    return role if role in ROLES else DEFAULT_ROLE


@dataclass(frozen=True)
class Actor:
    """Acteur réel d'un appel, établi par le serveur et jamais par le navigateur.

    `source` vaut « token » quand l'acteur vient d'un jeton signé (assistant:turn,
    assistant:live ou session de l'API), « service » pour un appel serveur à
    serveur muni de la seule clé de service (le userId du corps est alors cru,
    avec le rôle CUSTOMER), « superadmin » pour le jeton de l'espace super
    administrateur.
    """

    id: str | None = None
    role: str = DEFAULT_ROLE
    phone: str = ""
    source: str = "service"

    @property
    def is_customer(self) -> bool:
        return self.role == DEFAULT_ROLE

    @property
    def is_staff(self) -> bool:
        """Conseiller ou administrateur : lecture des conversations d'autrui permise (C7)."""
        return self.role in ("AGENT", "ADMIN")

    def for_claimed(self, user_id: str | None) -> "Actor":
        """Acteur effectif d'un appel qui annonce un userId (corps ou requête).

        Avec un jeton, l'identité du jeton prime et le userId annoncé est ignoré
        (contrat C2) : un écart est journalisé, sans les identifiants. Sans jeton,
        la clé de service fait foi et le userId annoncé est retenu, en CUSTOMER.
        """
        claimed = (str(user_id).strip() if user_id is not None else "")[:_MAX_SUB_LEN] or None
        if self.source in ("token", "superadmin"):
            if claimed and claimed != self.id:
                logger.warning("userId annoncé différent de l'acteur du jeton : ignoré")
            return self
        return Actor(id=claimed, role=DEFAULT_ROLE, phone="", source="service")

    def as_dict(self) -> dict[str, Any]:
        return {"id": self.id, "role": self.role, "phone": self.phone, "source": self.source}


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
    """La clé de service est-elle obligatoire (production) ?

    Railway pose RAILWAY_ENVIRONMENT / RAILWAY_PROJECT_ID ; ENV ou ENVIRONMENT à
    « production » valent aussi. REQUIRE_API_KEY force la décision dans un sens
    ou dans l'autre (tests, poste local).
    """
    if _env("REQUIRE_API_KEY") in {"1", "true", "yes"}:
        return True
    if _env("REQUIRE_API_KEY") in {"0", "false", "no"}:
        return False
    if _env("RAILWAY_ENVIRONMENT") or _env("RAILWAY_PROJECT_ID"):
        return True
    return any(_env(name).lower() in {"production", "prod"} for name in ("ENV", "ENVIRONMENT"))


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
    (`createLiveToken`) pour autoriser une session `/ws/live`.

    Le rôle (contrat C3) est ramené à l'énumération : absent ou inconnu, il vaut
    CUSTOMER."""
    try:
        payload = _verify_hs256_jwt(token, issuer="moov-assist", audience="moov-money")
        if payload.get("scope") != LIVE_SCOPE or not _valid_sub(payload.get("sub")):
            raise ValueError("bad scope")
        payload["role"] = normalize_role(payload.get("role"))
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


def _valid_sub(sub: Any) -> bool:
    return isinstance(sub, str) and 0 < len(sub.strip()) <= _MAX_SUB_LEN


def verify_turn_token(token: str) -> dict[str, Any]:
    """Vérifie le jeton d'acteur par tour (contrat C2) créé par le BFF web.

    HS256 signé avec SESSION_SECRET, iss « moov-assist », aud « moov-money »,
    scope « assistant:turn », sub obligatoire ; le rôle hors énumération vaut
    CUSTOMER. Toute autre forme est refusée (401), sans jamais retomber sur le
    userId annoncé par le corps de la requête.
    """
    try:
        payload = _verify_hs256_jwt(token, issuer="moov-assist", audience="moov-money")
        if payload.get("scope") != TURN_SCOPE or not _valid_sub(payload.get("sub")):
            raise ValueError("bad scope")
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=401, detail="Jeton d'acteur invalide ou expiré") from exc
    payload["sub"] = str(payload["sub"]).strip()
    payload["role"] = normalize_role(payload.get("role"))
    return payload


def actor_from_claims(claims: dict[str, Any]) -> Actor:
    """Acteur d'un jeton déjà vérifié (assistant:turn ou assistant:live)."""
    return Actor(
        id=str(claims.get("sub") or "").strip() or None,
        role=normalize_role(claims.get("role")),
        phone=str(claims.get("phone") or "").strip()[:20],
        source="token",
    )


def _unverified_claims(token: str) -> dict[str, Any]:
    """Lit la charge d'un JWT SANS la vérifier, pour choisir le vérificateur.

    Rien de ce qui est lu ici n'est cru : chaque branche revérifie la signature.
    """
    try:
        payload = json.loads(_b64url_decode(token.split(".")[1]))
        return payload if isinstance(payload, dict) else {}
    except Exception:  # noqa: BLE001
        return {}


def _actor_from_bearer(token: str) -> Actor:
    peek = _unverified_claims(token)
    if peek.get("iss") == "moov-assist-api":
        # Session émise par /api/auth/otp de l'API elle-même : rôle du référentiel.
        claims = verify_access_token(token)
        from app.users import lookup_user, normalize_phone

        phone = str(claims.get("phone") or "")
        user = lookup_user(normalize_phone(phone)) if phone else None
        return Actor(
            id=str(claims.get("sub") or "").strip() or None,
            role=normalize_role((user or {}).get("role")),
            phone=phone[:20],
            source="token",
        )
    if peek.get("scope") == SUPERADMIN_SCOPE:
        try:
            claims = _verify_hs256_jwt(token, issuer="moov-assist", audience="moov-money")
        except Exception as exc:  # noqa: BLE001
            raise HTTPException(status_code=401, detail="Jeton super administrateur invalide") from exc
        if claims.get("scope") != SUPERADMIN_SCOPE or not _valid_sub(claims.get("sub")):
            raise HTTPException(status_code=401, detail="Jeton super administrateur invalide")
        return Actor(id=str(claims["sub"]).strip(), role="ADMIN", phone="", source="superadmin")
    return actor_from_claims(verify_turn_token(token))


def authorize_request(
    request: Request,
    *,
    x_assistant_api_key: str | None = None,
    authorization: str | None = None,
) -> Actor:
    """Clé de service puis jeton d'acteur : renvoie l'acteur réel de l'appel.

    - En production (`require_api_key_in_production`), une clé de service non
      configurée est une erreur de déploiement : refus (503), jamais d'ouverture.
    - Clé configurée : elle est exigée sur chaque appel (401 sinon).
    - Jeton `Bearer` (assistant:turn, session de l'API ou superadmin) : l'acteur
      vient du jeton, tout userId du corps sera ignoré. Jeton invalide : 401.
    - Sans jeton : acteur « service », dont l'identifiant sera celui annoncé par
      l'appel serveur à serveur (CI `check_voice_rules.py`), en CUSTOMER.
    """
    rate_limit(f"ip:{client_ip(request=request)}", limit=90, window_seconds=60)
    expected = assistant_api_key()
    if not expected and require_api_key_in_production():
        logger.error("ASSISTANT_API_KEY absente en production : appel refusé")
        raise HTTPException(
            status_code=503,
            detail="Service momentanément indisponible (configuration incomplète).",
        )
    provided = (x_assistant_api_key or "").strip()
    key_ok = bool(expected) and bool(provided) and hmac.compare_digest(provided, expected)

    if expected and not key_ok:
        raise HTTPException(
            status_code=401,
            detail="Clé API assistant requise (X-Assistant-Api-Key)",
        )

    if authorization and authorization.lower().startswith("bearer "):
        token = authorization.split(" ", 1)[1].strip()
        if token.count(".") == 2:
            return _actor_from_bearer(token)
    return Actor(source="service")


_ROLE_MARKER = re.compile(
    r"(?i)(\[\s*(?:syst[eè]me|system|assistant|developer|d[ée]veloppeur|inst|/inst)\s*\]"
    r"|<\s*/?\s*(?:system|assistant|developer|user|model)\s*>"
    r"|<<\s*/?\s*sys\s*>>"
    r"|^\s*(?:system|syst[eè]me|assistant|developer)\s*:)",
    re.M,
)


def neutralize_client_text(text: str, max_len: int = 1000) -> str:
    """Contrôle d'entrée d'une saisie client (contrat C6).

    Un préfixe « [SYSTÈME] », « [SYSTEM] » ou une balise de rôle n'a aucun statut
    particulier : il est retiré et le reste est traité comme une parole ordinaire.
    Les caractères de contrôle sont effacés et la longueur bornée.
    """
    cleaned = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", " ", text or "")
    cleaned = _ROLE_MARKER.sub(" ", cleaned)
    cleaned = re.sub(r"\s{2,}", " ", cleaned).strip()
    return cleaned[:max_len]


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
