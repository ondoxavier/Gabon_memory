"""Messages d'erreur sans secret : une URL Gemini porte la clé en paramètre."""

from __future__ import annotations

import re

_KEY = re.compile(r"(key=)[^&\s'\"]+")


def safe(exc: object) -> str:
    """Texte d'une exception, clé d'API masquée."""
    return _KEY.sub(r"\1…", str(exc))
