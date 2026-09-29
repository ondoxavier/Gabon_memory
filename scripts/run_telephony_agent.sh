#!/usr/bin/env bash
# Worker LiveKit : appels SIP → Ayem. Processus distinct de run_api.sh.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/api"
if [[ ! -d .venv ]]; then
  python3 -m venv .venv
fi
if ! .venv/bin/python -c "import livekit.agents" 2>/dev/null; then
  .venv/bin/pip install -r requirements-telephony.txt
fi
MODE="${1:-dev}"   # dev | start | console
echo "Moov Assist téléphonie (LiveKit) → mode ${MODE}"
exec .venv/bin/python -m app.telephony_livekit "$MODE"
