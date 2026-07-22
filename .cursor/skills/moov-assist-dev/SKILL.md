---
name: moov-assist-dev
description: >-
  Runs and debugs the Moov Assist POC (Flutter client + Django/uvicorn backend),
  including ports, Docker conflicts on 8000, macOS launch issues, and
  dart-define API_BASE_URL. Use when starting the stack, fixing Lost connection,
  Address already in use, or local run scripts.
---

# Moov Assist — développement local

## Démarrage (produit actuel)

```bash
# Terminal 1 — FastAPI
./scripts/run_api.sh          # http://127.0.0.1:8020

# Terminal 2 — Next.js
./scripts/run_web.sh          # http://127.0.0.1:3000
```

## POC Flutter/Django (référence)

```bash
cd poc-flutter-django
./scripts/run_backend.sh
./scripts/run_client.sh macos
```

## Santé

```bash
# Produit Next + FastAPI
curl -s http://127.0.0.1:8020/api/health

# POC Flutter + Django
curl -s http://127.0.0.1:8010/api/health/
```

Attendu FastAPI : `"service":"moov-assist-api"`, `voice_mode`, `live_ws`.
Attendu Django POC : `"service":"moov-assist"`, `voice_mode`.

## macOS — Lost connection / Failed to foreground

1. `pkill -f 'moov_assist.app/Contents/MacOS/moov_assist' || true`
2. Vérifier entitlements : `network.client`, `device.audio-input`
3. Relancer via `./scripts/run_client.sh macos` (pas seulement hot reload après changement entitlements)
4. Police Outfit bundlée — ne pas réintroduire `google_fonts` runtime

## Flutter SDK

Souvent : `$HOME/flutter/flutter/bin` (pas toujours dans le PATH).

## Ne pas faire

- Relancer le backend en arrière-plan agent si l’utilisateur peut le tenir dans son terminal (processus souvent tués).
- Committer `.env` ou `.backend_port`.
