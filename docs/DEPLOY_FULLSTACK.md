# Déploiement fullstack — Next (Vercel) + FastAPI (Railway)

## Architecture

| Couche | Hébergeur | Source |
|--------|-----------|--------|
| Frontend Next.js | Vercel | branche `teste` / `preprod` / `prod` |
| API FastAPI | Railway | dossier `api/` (même commit) |

```
Navigateur ──HTTP──► Vercel (Next)
                │ MOOV_API_URL (server)
                └──► Railway (FastAPI) /api/chat, /api/voice/…
Navigateur ──WSS───► Railway /ws/live   (NEXT_PUBLIC_MOOV_API_URL)
```

## Variables

### Sécurité service (obligatoire en prod)

Voir le guide détaillé : [`docs/SECRETS_ASSISTANT_API.md`](SECRETS_ASSISTANT_API.md)

| Variable | Où | Notes |
|----------|----|-------|
| `ASSISTANT_API_KEY` | Railway **et** Vercel | **identique** ; **jamais** `NEXT_PUBLIC_` |
| `SESSION_SECRET` | Railway | JWT API (≥ 32 chars) |
| `WS_REQUIRE_API_KEY` | Railway | `0` pour garder Live navigateur |

### Railway (`api`)

- Clés LLM / voix (voir `api/.env.example`)
- `CORS_ORIGINS` = URLs Vercel de l’environnement (séparées par des virgules)

Sync local → Railway (sans afficher les secrets) :

```bash
cd api
CORS_ORIGINS="https://….vercel.app,…" python3 scripts/sync_railway_env.py
railway up -y
```

### Vercel (`web`)

| Variable | Scope | Valeur |
|----------|-------|--------|
| `MOOV_API_URL` | Preview / Production | URL publique Railway (ex. `https://api-….up.railway.app`) |
| `NEXT_PUBLIC_MOOV_API_URL` | Preview / Production | **même URL** (WebSocket Live côté navigateur) |
| `ASSISTANT_API_KEY` | Preview / Production / Development | même clé que Railway (serveur only) |

Après changement d’env Vercel : **redeploy** obligatoire (les `NEXT_PUBLIC_*` sont baked au build ; la clé service est lue au runtime).

## Smoke test

```bash
# API
curl -s https://api-….up.railway.app/api/health | jq '.auth'
# attendu : api_key_required: true

# Front → proxy santé
curl -s https://….vercel.app/api/assistant/status
# attendu : "online": true
```

Guide secrets : [`SECRETS_ASSISTANT_API.md`](SECRETS_ASSISTANT_API.md)

## Pipeline GitHub Actions

Workflow **Deploy** : valide → déploie Railway (`api/`) → déploie Vercel (web) → gate de promotion.
