from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.logsafe import safe  # noqa: E402


def test_api_key_never_reaches_the_logs():
    exc = RuntimeError("Client error 429 for url 'https://generativelanguage.googleapis.com/v1beta/interactions?key=AQ.secret-123&x=1'")
    out = safe(exc)
    assert "secret-123" not in out
    assert "key=…" in out
