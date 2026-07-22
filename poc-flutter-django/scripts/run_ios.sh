#!/usr/bin/env bash
# Lance Flutter sur iPhone avec la bonne URL API (IP du Mac).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${PORT:-8010}"
FLUTTER_BIN="${FLUTTER_SDK:-$HOME/flutter/flutter}/bin/flutter"
if [[ ! -x "$FLUTTER_BIN" ]]; then
  FLUTTER_BIN="$(command -v flutter || true)"
fi
if [[ -z "${FLUTTER_BIN}" ]]; then
  echo "Flutter introuvable. Ajoutez-le au PATH ou définissez FLUTTER_SDK."
  exit 1
fi

detect_ip() {
  local ip=""
  for iface in en0 en1 en7 bridge0; do
    ip="$(ipconfig getifaddr "$iface" 2>/dev/null || true)"
    if [[ -n "${ip}" && "${ip}" != "127.0.0.1" ]]; then
      echo "${ip}"
      return 0
    fi
  done
  return 1
}

IP="$(detect_ip || true)"
if [[ -z "${IP}" ]]; then
  echo "Aucune IP réseau trouvée. Connectez le Mac au Wi‑Fi (même réseau que l’iPhone)."
  exit 1
fi

if [[ "${IP}" == "192.0.0.2" ]] || ! networksetup -getairportnetwork en0 2>/dev/null | grep -qi "Current Wi-Fi Network"; then
  echo "⚠  Le Mac n’est pas (ou mal) associé à un Wi‑Fi classique (IP=${IP})."
  echo "   Les captures montrent l’iPhone en 5G → il ne peut pas joindre le backend local."
  echo "   Action : connectez Mac + iPhone au MÊME Wi‑Fi, puis relancez."
fi

API="http://${IP}:${PORT}/api"
echo "API → ${API}"
if ! curl -sf --max-time 3 "${API}/health/" >/dev/null; then
  echo "Backend injoignable sur ${API}"
  echo "Lancez d’abord : PORT=${PORT} ./scripts/run_backend.sh"
  exit 1
fi

DEVICE="${DEVICE:-}"
if [[ -z "${DEVICE}" ]]; then
  DEVICE="$("$FLUTTER_BIN" devices 2>/dev/null | awk -F'•' '/ios/{gsub(/^ +| +$/,"",$2); print $2; exit}')"
fi
if [[ -z "${DEVICE}" ]]; then
  echo "Aucun iPhone détecté. Branchez-le, déverrouillez, faites confiance au Mac."
  "$FLUTTER_BIN" devices
  exit 1
fi

echo "Device → ${DEVICE}"
cd "$ROOT/client"
exec "$FLUTTER_BIN" run -d "${DEVICE}" --dart-define="API_BASE_URL=${API}"
