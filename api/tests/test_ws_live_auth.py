"""P0-6 : /ws/live doit refuser toute connexion sans authentification valide,
même hors production — aucune bascule fail-open selon l'environnement."""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi import HTTPException, WebSocketDisconnect  # noqa: E402

from app.live_ws import live_voice_session  # noqa: E402
from app.security import authorize_websocket  # noqa: E402

SECRET = "test-session-secret-at-least-32-chars!!"


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode("ascii").rstrip("=")


def _live_token(
    *,
    secret: str = SECRET,
    sub: str = "user-1",
    scope: str = "assistant:live",
    iss: str = "moov-assist",
    aud: str = "moov-money",
    ttl: int = 300,
) -> str:
    """Reproduit le format JWS HS256 émis par `jose` côté Next.js (createLiveToken)."""
    now = int(time.time())
    header_b64 = _b64url(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    payload_b64 = _b64url(
        json.dumps({"sub": sub, "scope": scope, "iss": iss, "aud": aud, "iat": now, "exp": now + ttl}).encode()
    )
    sig_b64 = _b64url(
        hmac.new(secret.encode("utf-8"), f"{header_b64}.{payload_b64}".encode(), hashlib.sha256).digest()
    )
    return f"{header_b64}.{payload_b64}.{sig_b64}"


class FakeWebSocket:
    """Double minimal de `fastapi.WebSocket` pour exercer `live_voice_session`
    sans ouvrir de vraie socket ni dépendre de Gemini."""

    def __init__(self, query_params: dict[str, str] | None = None):
        self.query_params = query_params or {}
        self.headers: dict[str, str] = {}
        self.client = None
        self.accepted = False
        self.closed_code: int | None = None
        self.sent: list[str] = []

    async def accept(self) -> None:
        self.accepted = True

    async def send_text(self, data: str) -> None:
        self.sent.append(data)

    async def close(self, code: int = 1000) -> None:
        self.closed_code = code

    async def receive_text(self) -> str:
        raise WebSocketDisconnect()


def test_authorize_websocket_rejects_missing_token(monkeypatch):
    monkeypatch.setenv("SESSION_SECRET", SECRET)
    monkeypatch.delenv("ASSISTANT_API_KEY", raising=False)
    ws = FakeWebSocket()
    try:
        authorize_websocket(ws)
        assert False, "devait lever HTTPException"
    except HTTPException as exc:
        assert exc.status_code == 401


def test_authorize_websocket_rejects_garbage_token(monkeypatch):
    monkeypatch.setenv("SESSION_SECRET", SECRET)
    monkeypatch.delenv("ASSISTANT_API_KEY", raising=False)
    ws = FakeWebSocket({"access_token": "not-a-jwt"})
    try:
        authorize_websocket(ws)
        assert False, "devait lever HTTPException"
    except HTTPException as exc:
        assert exc.status_code == 401


def test_authorize_websocket_rejects_expired_token(monkeypatch):
    monkeypatch.setenv("SESSION_SECRET", SECRET)
    monkeypatch.delenv("ASSISTANT_API_KEY", raising=False)
    token = _live_token(ttl=-10)
    ws = FakeWebSocket({"access_token": token})
    try:
        authorize_websocket(ws)
        assert False, "devait lever HTTPException"
    except HTTPException as exc:
        assert exc.status_code == 401


def test_authorize_websocket_rejects_wrong_scope(monkeypatch):
    monkeypatch.setenv("SESSION_SECRET", SECRET)
    monkeypatch.delenv("ASSISTANT_API_KEY", raising=False)
    token = _live_token(scope="transaction:confirm")
    ws = FakeWebSocket({"access_token": token})
    try:
        authorize_websocket(ws)
        assert False, "devait lever HTTPException"
    except HTTPException as exc:
        assert exc.status_code == 401


def test_authorize_websocket_accepts_valid_live_token(monkeypatch):
    monkeypatch.setenv("SESSION_SECRET", SECRET)
    monkeypatch.delenv("ASSISTANT_API_KEY", raising=False)
    token = _live_token(sub="user-42")
    ws = FakeWebSocket({"access_token": token})
    claims = authorize_websocket(ws)
    assert claims["sub"] == "user-42"


def test_authorize_websocket_accepts_service_api_key(monkeypatch):
    monkeypatch.setenv("SESSION_SECRET", SECRET)
    monkeypatch.setenv("ASSISTANT_API_KEY", "service-key-123")
    ws = FakeWebSocket({"api_key": "service-key-123"})
    assert authorize_websocket(ws) == {}


def test_authorize_websocket_ignores_wrong_service_api_key_without_token(monkeypatch):
    monkeypatch.setenv("SESSION_SECRET", SECRET)
    monkeypatch.setenv("ASSISTANT_API_KEY", "service-key-123")
    ws = FakeWebSocket({"api_key": "wrong-key"})
    try:
        authorize_websocket(ws)
        assert False, "devait lever HTTPException"
    except HTTPException as exc:
        assert exc.status_code == 401


def test_live_voice_session_closes_connection_without_jwt(monkeypatch):
    """Bout en bout : la session doit accepter la poignée de main WS (requis par le
    protocole) puis la fermer immédiatement (code 1008) si aucune preuve d'identité
    n'est fournie — jamais de session Gemini ouverte sans authentification."""
    monkeypatch.setenv("SESSION_SECRET", SECRET)
    monkeypatch.delenv("ASSISTANT_API_KEY", raising=False)
    ws = FakeWebSocket()

    asyncio.run(live_voice_session(ws))

    assert ws.accepted is True
    assert ws.closed_code == 1008
    assert ws.sent, "un message d'erreur doit être envoyé avant la fermeture"
    assert json.loads(ws.sent[0])["type"] == "error"


def test_live_voice_session_rejects_when_session_secret_missing(monkeypatch):
    """P0-8 : sans SESSION_SECRET, on échoue explicitement (401), jamais avec un
    secret de repli codé en dur qui permettrait de forger un jeton Live valide."""
    monkeypatch.delenv("SESSION_SECRET", raising=False)
    monkeypatch.delenv("API_SESSION_SECRET", raising=False)
    monkeypatch.delenv("ASSISTANT_API_KEY", raising=False)
    ws = FakeWebSocket({"access_token": _live_token()})

    asyncio.run(live_voice_session(ws))

    assert ws.accepted is True
    assert ws.closed_code == 1008



# --- Raison précise du refus (diagnostic « Live inactif ») -------------------------

def _reason(token: str) -> str:
    from app.security import verify_live_token

    try:
        verify_live_token(token)
    except HTTPException as exc:
        return str(exc.detail)
    return "accepté"


def test_live_token_rejections_say_why(monkeypatch):
    monkeypatch.setenv("SESSION_SECRET", SECRET)
    assert _reason(_live_token()) == "accepté"
    assert _reason(_live_token(ttl=-10)) == "Jeton Live expiré"
    assert _reason(_live_token(secret="un-autre-secret-de-plus-de-32-caracteres")) == "Jeton Live non reconnu (signature)"
    assert _reason(_live_token(iss="ailleurs")) == "Jeton Live d'un autre émetteur"
    assert _reason(_live_token(scope="customer")) == "Jeton Live sans droit d'accès au Live"
    assert _reason("pas-un-jeton") == "Jeton Live illisible"


def test_missing_token_still_requires_authentication(monkeypatch):
    monkeypatch.setenv("SESSION_SECRET", SECRET)
    monkeypatch.delenv("ASSISTANT_API_KEY", raising=False)
    try:
        authorize_websocket(FakeWebSocket())
    except HTTPException as exc:
        assert exc.status_code == 401 and "Authentification requise" in str(exc.detail)
    else:
        raise AssertionError("connexion sans jeton acceptée")


# --- Contrat C3 : l'acteur du Live vient du jeton, jamais du navigateur ----------

def _live_token_with(claims: dict, *, ttl: int = 300) -> str:
    now = int(time.time())
    header_b64 = _b64url(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    payload_b64 = _b64url(
        json.dumps({"iss": "moov-assist", "aud": "moov-money", "scope": "assistant:live",
                    "iat": now, "exp": now + ttl, **claims}).encode()
    )
    sig_b64 = _b64url(hmac.new(SECRET.encode(), f"{header_b64}.{payload_b64}".encode(), hashlib.sha256).digest())
    return f"{header_b64}.{payload_b64}.{sig_b64}"


class StartingWebSocket(FakeWebSocket):
    """Envoie un message « start » qui annonce un autre client que le jeton."""

    def __init__(self, query_params: dict[str, str], start: dict):
        super().__init__(query_params)
        self._start = json.dumps(start)

    async def receive_text(self) -> str:
        if self._start:
            raw, self._start = self._start, ""
            return raw
        raise WebSocketDisconnect()


class _Stop(Exception):
    pass


def test_live_token_role_is_normalized(monkeypatch):
    from app.security import verify_live_token

    monkeypatch.setenv("SESSION_SECRET", SECRET)
    assert verify_live_token(_live_token_with({"sub": "u", "role": "AGENT"}))["role"] == "AGENT"
    assert verify_live_token(_live_token_with({"sub": "u", "role": "ROOT"}))["role"] == "CUSTOMER"
    assert verify_live_token(_live_token_with({"sub": "u"}))["role"] == "CUSTOMER"


def _run_until_prompt(monkeypatch, token: str, start: dict) -> dict:
    """Ouvre une session jusqu'à la construction du prompt système, puis l'arrête."""
    from app import live_ws

    monkeypatch.setenv("SESSION_SECRET", SECRET)
    monkeypatch.delenv("ASSISTANT_API_KEY", raising=False)
    monkeypatch.setattr(live_ws, "primary_key", lambda: "fake-key")
    seen: dict = {}

    def capture(language, knowledge_snippet="", wallet_snippet="", caller=""):
        seen.update(language=language, wallet=wallet_snippet, caller=caller)
        raise _Stop()

    monkeypatch.setattr(live_ws, "_system_instruction", capture)
    ws = StartingWebSocket({"access_token": token}, start)
    try:
        asyncio.run(live_voice_session(ws))
    except _Stop:
        pass
    return seen


def test_live_session_uses_the_token_sub_not_the_start_message(monkeypatch):
    token = _live_token_with({"sub": "user-xavier-ondo", "role": "CUSTOMER"})
    seen = _run_until_prompt(
        monkeypatch, token, {"type": "start", "language": "fr", "userId": "user-jean-direl", "balance": 999999}
    )
    assert "Xavier" in seen["wallet"]
    assert "Jean" not in seen["wallet"]
    assert "Prénom : Xavier" in seen["caller"]


def test_live_session_for_an_agent_has_no_wallet(monkeypatch):
    token = _live_token_with({"sub": "user-conseiller-demo", "role": "AGENT"})
    seen = _run_until_prompt(
        monkeypatch, token, {"type": "start", "language": "fr", "userId": "user-jean-direl"}
    )
    assert "Aucun portefeuille personnel" in seen["wallet"]
    assert "Jean" not in seen["wallet"]
    assert "conseiller" in seen["caller"].lower()
