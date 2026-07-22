#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/web"

export MOOV_API_URL="${MOOV_API_URL:-http://127.0.0.1:8020}"
# URL publique pour le WebSocket Live navigateur → FastAPI
export NEXT_PUBLIC_MOOV_API_URL="${NEXT_PUBLIC_MOOV_API_URL:-$MOOV_API_URL}"

if [[ ! -f .env.local ]]; then
  cat > .env.local <<EOF
MOOV_API_URL=${MOOV_API_URL}
NEXT_PUBLIC_MOOV_API_URL=${NEXT_PUBLIC_MOOV_API_URL}
SESSION_SECRET=development-only-secret-moov-assist-32chars!
EOF
  echo "→ .env.local créé"
elif ! grep -q '^NEXT_PUBLIC_MOOV_API_URL=' .env.local 2>/dev/null; then
  echo "NEXT_PUBLIC_MOOV_API_URL=${NEXT_PUBLIC_MOOV_API_URL}" >> .env.local
  echo "→ NEXT_PUBLIC_MOOV_API_URL ajouté à .env.local"
fi

# node_modules peut exister à moitié (install interrompue) — vérifier le binaire Next
needs_install=0
if [[ ! -x node_modules/.bin/next ]]; then
  needs_install=1
fi

if [[ "$needs_install" -eq 1 ]]; then
  echo "→ Installation des dépendances npm (1re fois ou install incomplet)…"
  echo "  Cela peut prendre 1–3 min (Prisma + Next)."
  # postinstall = prisma generate — OK sans DB
  npm install --no-fund --no-audit
  echo "→ npm install terminé"
else
  echo "→ Dépendances déjà présentes (skip npm install)"
fi

# Cache Turbopack stale → ChunkLoadError HMR + reload loop /assistant
if [[ "${CLEAN_NEXT:-1}" == "1" ]]; then
  echo "→ Nettoyage .next (évite ChunkLoadError Turbopack)"
  rm -rf .next
fi

echo "→ Next.js http://127.0.0.1:3000  (API: ${MOOV_API_URL})"
echo "  Premier compile un peu plus long ; les suivants sont rapides."
# Webpack par défaut en dev : plus stable que Turbopack HMR (ChunkLoadError).
# Pour Turbopack : USE_TURBOPACK=1 ./scripts/run_web.sh
if [[ "${USE_TURBOPACK:-0}" == "1" ]]; then
  exec npm run dev:turbo -- --hostname 127.0.0.1 --port 3000
fi
exec npm run dev:webpack -- --hostname 127.0.0.1 --port 3000
