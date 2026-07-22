#!/usr/bin/env python3
"""Bloque les commandes shell dangereuses pour les secrets Moov Assist."""

from __future__ import annotations

import json
import re
import sys

DENY_PATTERNS = [
    re.compile(r"git\s+add\s+.*\.env\b", re.I),
    re.compile(r"git\s+commit\b.*\.env\b", re.I),
    re.compile(r"git\s+add\s+.*\.backend_port\b", re.I),
    re.compile(r"(cat|type|less|more|head|tail)\s+.*\.env\b", re.I),
    re.compile(r"printenv\s+.*(API_KEY|SECRET|TOKEN)", re.I),
    re.compile(r"echo\s+\$\{?(ANTHROPIC|GEMINI|GROQ|MISTRAL|OPENROUTER|CEREBRAS)_API_KEY", re.I),
]


def main() -> None:
    raw = sys.stdin.read()
    try:
        data = json.loads(raw) if raw.strip() else {}
    except json.JSONDecodeError:
        print(json.dumps({"permission": "allow"}))
        return

    command = data.get("command") or ""
    for pat in DENY_PATTERNS:
        if pat.search(command):
            print(
                json.dumps(
                    {
                        "permission": "deny",
                        "user_message": "Commande bloquée : risque d’exposer ou de committer des secrets (.env / clés API).",
                        "agent_message": (
                            "Hook protect-secrets-shell: refuse les commandes qui lisent ou "
                            "stagent .env / clés API. Utilise backend/.env.example pour les exemples."
                        ),
                    }
                )
            )
            return

    print(json.dumps({"permission": "allow"}))


if __name__ == "__main__":
    main()
