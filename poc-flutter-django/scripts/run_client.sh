#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export PATH="${FLUTTER_SDK:-$HOME/flutter/flutter}/bin:$PATH"
cd "$ROOT/client"

# Port backend : fichier écrit par run_backend.sh, sinon 8010 (8000 souvent Docker)
PORT="${PORT:-}"
if [[ -z "$PORT" && -f "$ROOT/.backend_port" ]]; then
  PORT="$(tr -d '[:space:]' < "$ROOT/.backend_port")"
fi
PORT="${PORT:-8010}"
API="http://127.0.0.1:${PORT}/api"

# Évite « Failed to foreground / Lost connection » si une instance zombie tourne
pkill -f 'moov_assist.app/Contents/MacOS/moov_assist' 2>/dev/null || true
sleep 0.3

DEVICE="${1:-macos}"
# Live bidirectionnel par défaut. Mode tour : FORCE_TURN_VOICE=true ./scripts/run_client.sh
echo "Client → API $API (device: $DEVICE, live)"
flutter run -d "$DEVICE" \
  --dart-define=API_BASE_URL="$API" \
  --dart-define=ENABLE_LIVE_VOICE=true \
  --dart-define=FORCE_TURN_VOICE="${FORCE_TURN_VOICE:-false}"
