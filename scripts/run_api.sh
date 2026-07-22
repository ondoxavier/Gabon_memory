#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/api"
if [[ ! -d .venv ]]; then
  python3 -m venv .venv
  .venv/bin/pip install -r requirements.txt
fi
PORT="${PORT:-8020}"
echo "Moov Assist FastAPI → http://127.0.0.1:${PORT}/docs"
.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port "$PORT" --reload
