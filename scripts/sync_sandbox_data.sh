#!/usr/bin/env bash
# Propage la source unique du mode démonstration vers les deux services.
# `web/` (Vercel) et `api/` (Railway) sont déployés depuis leur propre
# sous-dossier : chacun a donc besoin de sa copie du fichier.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SOURCE="$ROOT/data/sandbox/accounts.json"

if [ ! -f "$SOURCE" ]; then
  echo "Source introuvable : $SOURCE" >&2
  exit 1
fi

for target in "$ROOT/web/data/sandbox" "$ROOT/api/data/sandbox"; do
  mkdir -p "$target"
  cp "$SOURCE" "$target/accounts.json"
  echo "→ $target/accounts.json"
done

echo "Synchronisation terminée."
