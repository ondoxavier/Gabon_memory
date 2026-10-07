# Déploiement fullstack — Next (Vercel) + FastAPI (Railway)

## Architecture

| Couche | Hébergeur | Source |
|--------|-----------|--------|
| Frontend Next.js + socle métier | Vercel | branche `teste` / `preprod` / `prod` |
| API FastAPI (assistant, voix, RAG) | Railway | dossier `api/` (même commit) |
| PostgreSQL (socle des 9 modules) | Railway | base `moov_assist` du service `pigap-db` |

```
Navigateur ──HTTP──► Vercel (Next)
                │ MOOV_API_URL (server)
                ├──► Railway (FastAPI) /api/chat, /api/voice/…
                └──► Railway (PostgreSQL) via DATABASE_URL
Navigateur ──WSS───► Railway /ws/live   (NEXT_PUBLIC_MOOV_API_URL)
FastAPI ────HTTP───► Vercel /api/escalate  (SOCLE_API_URL + SOCLE_SERVICE_KEY)
```

## Variables

### Sécurité service (obligatoire en prod)

Voir le guide détaillé : [`docs/SECRETS_ASSISTANT_API.md`](SECRETS_ASSISTANT_API.md)

| Variable | Où | Notes |
|----------|----|-------|
| `ASSISTANT_API_KEY` | Railway **et** Vercel | **identique** ; **jamais** `NEXT_PUBLIC_` |
| `SESSION_SECRET` | Railway | JWT API (≥ 32 chars) |
| `WS_REQUIRE_API_KEY` | Railway | `0` pour garder Live navigateur |
| `SERVICE_API_KEY` / `SOCLE_SERVICE_KEY` | Vercel / Railway | **identique** ; autorise l’assistant à créer une réclamation dans le socle |

### Railway (`api`)

- Clés LLM / voix (voir `api/.env.example`)
- `CORS_ORIGINS` = URLs Vercel de l’environnement (séparées par des virgules)
- `SOCLE_API_URL` = URL Vercel de l’environnement, `SOCLE_SERVICE_KEY` = `SERVICE_API_KEY` de Vercel

Sans ces deux dernières variables, `POST /api/escalate` renvoie `persisted: false` : la demande reste un accusé local et n’apparaît pas sur l’écran Assistance. `GET /api/health` expose `ticketing: "socle" | "local"` pour le vérifier.

Sync local → Railway (sans afficher les secrets) :

```bash
cd api
CORS_ORIGINS="https://….vercel.app,…" python3 scripts/sync_railway_env.py
railway up -y
```

### Railway (`telephony`) — worker appels vocaux

Service dédié du même projet Railway, construit depuis `api/` avec `Dockerfile.telephony` (variable de service `dockerfilePath`). Processus long sans port public ni healthcheck : il s'enregistre auprès de LiveKit Cloud sous le nom d'agent `ayem` et reçoit les appels du numéro configuré dans la règle de dispatch.

| Variable | Notes |
|----------|-------|
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | Projet LiveKit |
| `LIVEKIT_AGENT_NAME` | Doit être égal au nom d'agent de la règle de dispatch (`ayem`) |
| `TELEPHONY_LANGUAGE`, `TELEPHONY_DEMO_USER_ID` | Langue de décroché, compte démo pour un appelant hors sandbox |
| `GEMINI_API_KEY`, `GEMINI_LIVE_MODEL` | Session vocale |
| `SOCLE_API_URL`, `SOCLE_SERVICE_KEY` | Références `${{api.…}}` vers le service `api` pour ouvrir les réclamations |
| `GROQ_*`, `CEREBRAS_*`, `MISTRAL_*` | Références `${{api.…}}` : fournisseurs du pipeline de repli |
| `OPENAI_API_KEY` | Optionnel : active le palier temps réel OpenAI |
| `TELEPHONY_THINKING_SOUND`, `TELEPHONY_STALL_SECONDS` | Son de réflexion et délai de bascule (voir `api/.env.example`) |

Sync local → Railway et déploiement :

```bash
cd api
python3 scripts/sync_railway_env.py --service telephony
railway up --service telephony --detach
railway logs --service telephony --lines 50   # attendu : "registered worker" avec agent_name "ayem"
```

Un worker local (`scripts/run_telephony_agent.sh dev`) enregistré sous le même nom partage les appels avec le service Railway : l'arrêter avant une démonstration.

### Voix fang d'Ayem (audios de cabine)

Les réponses fang ne sont pas synthétisées : Ayem rejoue un enregistrement. Ces
fichiers voyagent **dans l'image Docker**, pas par un volume — Railway construit
depuis le dépôt, il n'y a pas de chemin de téléversement vers un volume.

| | |
|---|---|
| Versionné | `api/data/ayem_voix/speaker_a/*.wav` — 11 fichiers, 2,7 Mo |
| Embarqué par | `COPY data ./data` du `Dockerfile`, déjà présent |
| Trouvé en | `/app/data/ayem_voix` — premier chemin que cherche `fang_demo.voice_root()` |
| Variable à poser | **aucune** |

Rien à configurer sur Railway : si les fichiers sont dans le dépôt, ils sont dans
l'image, et le code les trouve. Pour pointer un autre emplacement (volume monté,
dossier synchronisé), `AYEM_VOICE_DIR` prend le dessus ; `CABINE_WAV_DIR` fait de
même pour les prises humaines, qui ne sont **pas** embarquées.

Vérifier après déploiement :

```bash
curl -s https://<api>.up.railway.app/api/health | jq .cabine
# attendu : voix_lecture.wav == 11
```

`voix_lecture.wav` à `0` signifie que les audios manquent : Ayem répondra en voix
de synthèse, sans autre signe.

Deux points à connaître pour une démonstration :

- `VOICE_MODE=turn` est **nécessaire** pour entendre les enregistrements. En mode
  `live` (défaut), la conversation passe par la voix Gemini en flux et ne joue
  aucun fichier.
- Régénérer la voix retouchée depuis les prises humaines :
  `scripts/ayem_voix_retouche.sh` (nécessite ffmpeg avec `rubberband`).

### Vercel (`web`)

| Variable | Scope | Valeur |
|----------|-------|--------|
| `MOOV_API_URL` | Preview / Production | URL publique Railway (ex. `https://api-….up.railway.app`) |
| `NEXT_PUBLIC_MOOV_API_URL` | Preview / Production | **même URL** (WebSocket Live côté navigateur) |
| `ASSISTANT_API_KEY` | Preview / Production / Development | même clé que Railway (serveur only) |
| `DATABASE_URL` | Preview / Production | chaîne PostgreSQL Railway via proxy TCP (voir ci-dessous) |
| `SESSION_SECRET`, `OTP_SECRET`, `ADMIN_API_KEY`, `SERVICE_API_KEY` | Preview / Production | secrets indépendants, ≥ 32 caractères |
| `ALLOW_DEMO_AUTH` | Preview / Production | `true` pour autoriser les comptes sandbox en production |
| `DEMO_ACCESS_PASSWORD` | Preview / Production | mot de passe d’accès au POC (jamais exposé côté client) |
| `DEMO_OTP` | Preview / Production | optionnel — surcharge l’OTP sandbox (jamais affiché dans l’UI) |
| `MOOV_SANDBOX` | Preview / Production | `1` tant que Moov Gabon n’a pas livré les accès API |
| `WEBAUTHN_RP_ID`, `WEBAUTHN_ORIGIN` | Preview / Production | domaine réel du déploiement (passkeys) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Preview / Production | paire Web Push (`npx web-push generate-vapid-keys`) |
| `VAPID_SUBJECT` | Preview / Production | `https://moovmoney.ga` ou une adresse `mailto:` dédiée (contact VAPID) |

Après changement d’env Vercel : **redeploy** obligatoire (les `NEXT_PUBLIC_*` sont baked au build ; la clé service est lue au runtime).

### Push web (optionnel)

Sans clés VAPID, les notifications restent **in-app** uniquement (écran Notifications). Avec la paire :

1. Générer : `cd web && npx web-push generate-vapid-keys`
2. Poser `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` sur Vercel (Preview + Production)
3. Appliquer la migration `PushSubscription` (automatique au `vercel-build` si `DATABASE_URL` est posé)
4. Sur un appareil : installer la PWA → Notifications → **Activer**

Les 8 points d’émission métier (`notify()` : transfert, facture, airtime, ticket, KYC, offre) envoient alors aussi un push système.

### Base de données du socle

Les 9 modules (paiements, assistance, identité, sécurité, notifications, offres, profil, administration) écrivent en PostgreSQL. Sans `DATABASE_URL`, ils basculent sur une projection en mémoire du jeu de démonstration : les écrans restent navigables mais rien ne persiste d’une requête à l’autre.

La base tourne sur le service Postgres `pigap-db` du projet Railway `api`, dans une base `moov_assist` et sous un rôle `moov_assist` distincts de ceux de PIGAP : le plan gratuit Railway n’autorise pas un service supplémentaire. L’accès depuis Vercel passe par un proxy TCP sur le port applicatif 5432.

```bash
# 1. Exposer Postgres vers l’extérieur (une seule fois) — hôte et port dans l’onglet Networking
railway variables --service pigap-db     # POSTGRES_USER / POSTGRES_PASSWORD (rôle admin)

# 2. Créer la base et le rôle dédiés au socle, isolés de PIGAP
psql -h <proxy>.rlwy.net -p <port> -U pigap -d pigap \
  -c "CREATE ROLE moov_assist LOGIN PASSWORD '…';" \
  -c "CREATE DATABASE moov_assist OWNER moov_assist;"

# 3. Poser DATABASE_URL sur Vercel (Preview + Production)
vercel env add DATABASE_URL production   # postgresql://moov_assist:…@<proxy>.rlwy.net:<port>/moov_assist

# 4. Charger les comptes de démonstration une première fois
cd web && DATABASE_URL="postgresql://…" npm run db:migrate && npm run db:seed
```

Le jour où le compte Railway passe en plan payant, un service Postgres dédié (`railway add --database postgres`) est préférable : seule `DATABASE_URL` change.

Les migrations sont ensuite appliquées automatiquement à chaque build Vercel par `npm run vercel-build` (`scripts/migrate-if-configured.mjs` puis `next build`). Sans `DATABASE_URL`, l’étape est ignorée au lieu de faire échouer le déploiement.

### Bascule vers les API Moov Gabon

Chaque domaine se résout indépendamment : `live` dès que l’URL du domaine (et, pour Moov Money, le couple identifiant / mot de passe marchand) est fournie, sinon `sandbox` si `MOOV_SANDBOX=1`, sinon `disabled`. `MOOV_<DOMAINE>_PROVIDER` force la valeur.

| Domaine | Variables live | Variable de forçage |
|---------|----------------|---------------------|
| Moov Money | `MOOV_MONEY_API_URL` + `MOOV_MONEY_USERNAME` + `MOOV_MONEY_PASSWORD` (API marchand SOAP, voir [`MOOV_MONEY_MERCHANT_API.md`](MOOV_MONEY_MERCHANT_API.md)) | `MOOV_MONEY_PROVIDER` |
| CRM / offres | `CRM_API_URL`, `CRM_API_KEY` | `MOOV_CRM_PROVIDER` |
| Ticketing | `TICKETING_API_URL`, `TICKETING_API_KEY` | `MOOV_TICKETING_PROVIDER` |
| Identité | `KYC_API_URL`, `KYC_API_KEY` | `MOOV_KYC_PROVIDER` |
| SMS | `SMS_API_URL`, `SMS_API_KEY` | `MOOV_SMS_PROVIDER` |
| Notifications | `NOTIFICATIONS_API_URL`, `NOTIFICATIONS_API_KEY` | `MOOV_NOTIFICATIONS_PROVIDER` |

Un domaine forcé en `live` sans identifiants passe en `disabled` plutôt que de simuler silencieusement.

## Smoke test

```bash
# API assistant
curl -s https://api-….up.railway.app/api/health | jq '{auth, ticketing}'
# attendu : api_key_required: true · ticketing: "socle"

# Socle : mode de chaque domaine et présence de la base
curl -s https://….vercel.app/api/health | jq '{database, providers}'
# attendu : database: true · providers tous en "sandbox" avant livraison des API Moov

# Front → proxy santé
curl -s https://….vercel.app/api/assistant/status
# attendu : "online": true
```

Guide secrets : [`SECRETS_ASSISTANT_API.md`](SECRETS_ASSISTANT_API.md)

## Pipeline GitHub Actions

Workflow **Deploy** : valide → déploie Railway (`api/`) → déploie Vercel (web) → gate de promotion.
