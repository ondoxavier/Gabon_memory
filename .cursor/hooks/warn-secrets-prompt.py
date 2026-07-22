#!/usr/bin/env python3
"""Alerte si le prompt utilisateur semble contenir des clés API."""

from __future__ import annotations

import json
import re
import sys

KEY_HINTS = [
    re.compile(r"sk-ant-api", re.I),
    re.compile(r"sk-or-v1-", re.I),
    re.compile(r"gsk_[A-Za-z0-9]{20,}"),
    re.compile(r"csk-[A-Za-z0-9]{20,}"),
    re.compile(r"AIza[0-9A-Za-z_-]{20,}"),
]


def main() -> None:
    raw = sys.stdin.read()
    try:
        data = json.loads(raw) if raw.strip() else {}
    except json.JSONDecodeError:
        print(json.dumps({}))
        return

    prompt = data.get("prompt") or data.get("text") or ""
    # Certains payloads mettent le prompt ailleurs
    if not prompt:
        prompt = json.dumps(data)

    if any(p.search(prompt) for p in KEY_HINTS):
        print(
            json.dumps(
                {
                    "additional_context": (
                        "ATTENTION: le message semble contenir une clé API. "
                        "Ne pas la répéter, ne pas la committer, et conseiller "
                        "de la placer uniquement dans .env (gitignored)."
                    )
                }
            )
        )
        return

    print(json.dumps({}))


if __name__ == "__main__":
    main()
