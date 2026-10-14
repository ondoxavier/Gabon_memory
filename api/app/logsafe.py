"""Messages d'erreur et journaux sans secret ni donnée personnelle en clair.

Une URL Gemini porte la clé en paramètre ; une exception d'un client HTTP peut
recopier un en-tête Authorization ; un jeton se glisse dans un message d'erreur.
Tout ce qui part en journal passe par `safe()`. Les transcriptions du client,
elles, ne sont jamais journalisées : `masked()` n'en garde que la longueur.
"""

from __future__ import annotations

import re

_KEY = re.compile(r"(?i)((?:key|api_key|apikey|access_token|token|secret|password)=)[^&\s'\"]+")
_AUTH_HEADER = re.compile(r"(?i)((?:authorization|x-api-key|x-assistant-api-key|x-service-key|x-goog-api-key)['\"]?\s*[:=]\s*['\"]?)(?:bearer\s+)?[^\s'\",}]+")
_BEARER = re.compile(r"(?i)\bbearer\s+[A-Za-z0-9._~+/\-]{8,}=*")
_TOKENS = re.compile(
    r"AIza[0-9A-Za-z_\-]{20,}|gsk_[0-9A-Za-z]{16,}|sk-(?:ant-|proj-)?[A-Za-z0-9_\-]{16,}|"
    r"xai-[A-Za-z0-9]{16,}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}"
)


def safe(exc: object) -> str:
    """Texte d'une exception, clés, jetons et en-têtes d'authentification masqués."""
    text = str(exc)
    text = _KEY.sub(r"\1…", text)
    text = _AUTH_HEADER.sub(r"\1…", text)
    text = _BEARER.sub("Bearer …", text)
    return _TOKENS.sub("…", text)


def masked(text: object) -> str:
    """Trace d'un texte du client sans son contenu : seulement sa longueur."""
    value = str(text or "")
    return f"<{len(value)} car.>"
