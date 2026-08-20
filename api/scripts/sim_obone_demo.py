#!/usr/bin/env python3
"""Simulation parcours Obone — data → solde → envoi parents → agent (vision POC)."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.assistant import compose_chat  # noqa: E402
from app.knowledge import reload_docs  # noqa: E402
from app.language import FANG_POC  # noqa: E402


def main() -> int:
    reload_docs()
    script = FANG_POC.get("obone_demo_script") or []
    print(f"=== Simulation Obone — {len(script)} tours ===\n")
    for step in script:
        user = step["user"]
        out = compose_chat(
            user,
            conversation_id="obone-demo",
            user_id=None,
            language_hint="auto",
            include_audio=False,
        )
        print(f"T{step['turn']} [{step.get('lang')}/{step['expect']}] U: {user}")
        print(f"     A ({out.engine}/{out.language}): {out.message[:220]}")
        if out.escalate:
            print(f"     → escalate: {out.escalateReason}")
        print()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
