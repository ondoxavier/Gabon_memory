# Guide — `ASSISTANT_API_KEY` + `SESSION_SECRET` (Railway + Vercel)

Objectif : le BFF Next.js (Vercel) est le **seul** client autorisé à appeler l’API FastAPI (Railway). Le navigateur ne voit jamais `ASSISTANT_API_KEY`.

```
Navigateur ──► Vercel (Next BFF)
                  │ header X-Assistant-Api-Key  (ASSISTANT_API_KEY serveur)
                  └──► Railway FastAPI /api/chat, /api/voice, …
Navigateur ──WSS──► Railway /ws/live   (pas de clé côté browser ; WS_REQUIRE_API_KEY=0)
```

## 1. Générer les secrets (une fois)

```bash
# Ne pas committer ces valeurs
openssl rand -hex 32   # → ASSISTANT_API_KEY
openssl rand -hex 32   # → SESSION_SECRET (API Railway)
```

Ou :

```bash
python3 - <<'PY'
import secrets
print("ASSISTANT_API_KEY=" + secrets.token_urlsafe(48))
print("SESSION_SECRET=" + secrets.token_urlsafe(48))
PY
```

Règles :
- **même** `ASSISTANT_API_KEY` sur Railway **et** Vercel
- `SESSION_SECRET` sur **Railway** = secret des JWT API (`mint_access_token`)
- côté Vercel, `SESSION_SECRET` sert aux cookies Next (peut être différent)
- **jamais** de préfixe `NEXT_PUBLIC_` pour `ASSISTANT_API_KEY` (sinon exposé au navigateur)

## 2. Railway (API)

Dashboard : Project `api` → service `api` → Variables → Add :

| Variable | Valeur |
|----------|--------|
| `ASSISTANT_API_KEY` | la clé générée |
| `SESSION_SECRET` | ≥ 32 caractères aléatoires |
| `WS_REQUIRE_API_KEY` | `0` (Live navigateur OK) |
| `LIVE_RAG_INJECT` | `0` |
| `LLM_TIMEOUT_SECONDS` | `12` |
| `MAX_AUDIO_BYTES` | `3145728` |

CLI (service déjà linké dans `api/`) :

```bash
cd api
railway variables set \
  ASSISTANT_API_KEY='…' \
  SESSION_SECRET='…' \
  WS_REQUIRE_API_KEY=0 \
  LIVE_RAG_INJECT=0 \
  LLM_TIMEOUT_SECONDS=12 \
  MAX_AUDIO_BYTES=3145728
```

Sans `--skip-deploys`, Railway redéploie. Sinon :

```bash
railway up -y
# ou Redeploy depuis le dashboard
```

Vérifier (ne montre pas la clé) :

```bash
curl -s https://api-production-c0fd.up.railway.app/api/health | jq '.auth'
# attendu : "api_key_required": true
```

Sans header → 401 :

```bash
curl -s -o /dev/null -w "%{http_code}\n" -X POST \
  https://api-production-c0fd.up.railway.app/api/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"bonjour"}'
# attendu : 401
```

Avec clé → 200 :

```bash
curl -s -X POST https://api-production-c0fd.up.railway.app/api/chat \
  -H 'Content-Type: application/json' \
  -H "X-Assistant-Api-Key: $ASSISTANT_API_KEY" \
  -d '{"message":"bonjour","includeAudio":false}' | jq '.engine,.message'
```

## 3. Vercel (web)

Dashboard : projet `moov-ass-ai` → Settings → Environment Variables :

| Variable | Environments | Notes |
|----------|--------------|-------|
| `ASSISTANT_API_KEY` | Production, Preview, Development | **identique** à Railway ; **pas** `NEXT_PUBLIC_` |
| `MOOV_API_URL` | idem | `https://api-production-c0fd.up.railway.app` |
| `NEXT_PUBLIC_MOOV_API_URL` | idem | même URL (WebSocket Live) |

CLI :

```bash
cd web   # ou racine monorepo si Root Directory = web
printf '%s' "$ASSISTANT_API_KEY" | vercel env add ASSISTANT_API_KEY production --scope byd-digital1 --yes
printf '%s' "$ASSISTANT_API_KEY" | vercel env add ASSISTANT_API_KEY preview --scope byd-digital1 --yes
printf '%s' "$ASSISTANT_API_KEY" | vercel env add ASSISTANT_API_KEY development --scope byd-digital1 --yes
```

Pour remplacer une valeur existante : `vercel env rm ASSISTANT_API_KEY <env> --yes` puis `env add` à nouveau.

## 4. Redeploy

Ordre conseillé : **API d’abord**, puis **web**.

```bash
# API
cd api && railway up -y

# Web (prod)
cd ..   # monorepo root si Root Directory = web
vercel deploy --prod --yes --scope byd-digital1
```

Ou boutons **Redeploy** dans Railway / Vercel (après changement d’env, un redeploy est obligatoire pour que le BFF lise la nouvelle clé).

## 5. Smoke test bout-en-bout

```bash
# Front → BFF → API (clé injectée côté serveur)
curl -s https://moov-ass-ai.vercel.app/api/assistant/status
# online: true

# Chat via BFF (session cookie optionnelle selon route)
curl -s -X POST https://moov-ass-ai.vercel.app/api/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"Quels forfaits Heures Liberté ?","includeAudio":false}'
```

## 6. Local

Dans `api/.env` et `web/.env.local` (gitignored) :

```bash
ASSISTANT_API_KEY=même_valeur_que_prod_ou_dev_locale
# api seulement :
SESSION_SECRET=dev-secret-au-moins-32-caracteres!!!!
```

Si `ASSISTANT_API_KEY` est vide partout, l’API reste ouverte (rate-limit seulement) — pratique en local, **à éviter en prod**.

## Checklist

- [ ] Même `ASSISTANT_API_KEY` Railway + Vercel
- [ ] Aucune variable `NEXT_PUBLIC_ASSISTANT_API_KEY`
- [ ] `SESSION_SECRET` défini sur Railway (≥ 32 chars)
- [ ] `WS_REQUIRE_API_KEY=0` (Live inchangé)
- [ ] Redeploy API + web
- [ ] `/api/health` → `auth.api_key_required: true`
- [ ] POST `/api/chat` sans clé → 401 ; via Vercel BFF → OK
