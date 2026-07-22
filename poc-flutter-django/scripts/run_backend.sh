#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/backend"

if [[ ! -d .venv ]]; then
  python3 -m venv .venv
  .venv/bin/pip install -r requirements.txt
fi
.venv/bin/pip install -q -r requirements.txt
.venv/bin/python manage.py migrate --noinput
.venv/bin/python manage.py seed_knowledge

port_free() {
  local p="$1"
  ! lsof -nP -iTCP:"$p" -sTCP:LISTEN >/dev/null 2>&1
}

pick_port() {
  if [[ -n "${PORT:-}" ]]; then
    echo "$PORT"
    return
  fi
  # 8000 est souvent pris par Docker sur cette machine
  for p in 8010 8000 8001 8080 8888; do
    if port_free "$p"; then
      echo "$p"
      return
    fi
  done
  echo "8010"
}

PORT="$(pick_port)"
if ! port_free "$PORT"; then
  echo "ERROR: le port ${PORT} est déjà utilisé."
  echo "  → libère-le, ou lance avec: PORT=8010 ./scripts/run_backend.sh"
  echo "  → processus: $(lsof -nP -iTCP:"$PORT" -sTCP:LISTEN | awk 'NR==2{print $1,$2}')"
  exit 1
fi

echo "$PORT" > "$ROOT/.backend_port"
echo "API Moov Assist → http://127.0.0.1:${PORT}/api/health/"
echo "Live WS         → ws://127.0.0.1:${PORT}/ws/live"
# uvicorn requis pour le WebSocket Gemini Live
.venv/bin/uvicorn config.asgi:application --host 0.0.0.0 --port "${PORT}" --reload
