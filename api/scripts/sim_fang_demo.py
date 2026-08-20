#!/usr/bin/env python3
"""Simulation conversation fang — enchaîne demo_script (fang_poc.json + seed FAQ)."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.assistant import compose_chat  # noqa: E402
from app.knowledge import reload_docs  # noqa: E402
from app.language import FANG_POC  # noqa: E402


def main() -> int:
    reload_docs()
    script = FANG_POC.get("demo_script") or []
    print(f"=== Simulation Fang — {len(script)} tours ===\n")
    for step in script:
        user = step["user"]
        out = compose_chat(
            user,
            conversation_id=None,
            user_id=None,
            language_hint="auto",
            include_audio=False,
        )
        print(f"T{step['turn']} [{step['expect']}] U: {user}")
        print(f"     A ({out.engine}/{out.language}): {out.message}")
        print()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
