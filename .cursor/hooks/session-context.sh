#!/usr/bin/env bash
# Injecte le contexte ports / scripts au démarrage de session.
set -euo pipefail

ROOT="$(pwd)"
PORT_FILE="$ROOT/.backend_port"
PORT="8010"
if [[ -f "$PORT_FILE" ]]; then
  PORT="$(tr -d '[:space:]' < "$PORT_FILE")"
fi

HEALTH="unknown"
if command -v curl >/dev/null 2>&1; then
  CODE="$(curl -s -o /dev/null -w '%{http_code}' --max-time 1 "http://127.0.0.1:${PORT}/api/health/" 2>/dev/null || echo 000)"
  if [[ "$CODE" == "200" ]]; then
    HEALTH="up"
  else
    HEALTH="down"
  fi
fi

python3 - <<PY
import json
ctx = """Moov Assist session context:
- Branding: Gabon Telecom / Moov Africa — Moov Assist (POC CDC Kimba Connect)
- Backend port (from .backend_port or default): ${PORT} — health: ${HEALTH}
- Start backend: ./scripts/run_backend.sh
- Start client: ./scripts/run_client.sh macos
- Skills: .cursor/skills/moov-assist-dev, moov-voice-pipeline, moov-knowledge, moov-cdc-scope
- Never commit or echo .env secrets
"""
print(json.dumps({"additional_context": ctx}))
PY
