# Moov Assist — monorepo

Dépôt : [dbeyeme/moov-ass-ai](https://github.com/dbeyeme/moov-ass-ai) — frontend Next.js (`web/`) + **API FastAPI** (`api/`). Template d’origine : [GabonT_Chatbot](https://github.com/jeandirel/GabonT_Chatbot).  
Le POC historique Flutter/Django est conservé à part dans `poc-flutter-django/`.

## Architecture (projets séparés)

```
Moov-Ai/
├── web/                 # Frontend Next.js / React (template GabonT)
├── api/                 # Backend FastAPI — chat RAG + auth provisoire
├── poc-flutter-django/  # Ancien POC (référence UX bulle / Django)
├── scripts/
└── cdc-assistant-moov.pdf
```

### FastAPI vs React — ne pas confondre

- **FastAPI** = API JSON (comme Django REST). On peut servir des fichiers statiques, mais ce n’est **pas** le bon endroit pour héberger une app React/Next.
- **Flask** peut rendre des templates HTML côté serveur ; ce n’est pas le cas d’usage ici.
- **Choix retenu** : frontend **Next.js** (`web/`) + backend **FastAPI** (`api/`) — deux processus, CORS ouvert en local.

## Démarrage

```bash
# Terminal 1 — FastAPI (port 8020)
./scripts/run_api.sh

# Terminal 2 — Next.js (port 3000)
./scripts/run_web.sh
```

Ouvrir http://127.0.0.1:3000/auth puis l’assistant http://127.0.0.1:3000/assistant

### Auth provisoire (OTP `123456`)

| Numéro | Utilisateur |
|--------|-------------|
| +241 **06123456** | Jean Direl |
| +241 **06123457** | Christian BEYEME |
| +241 **06123458** | Xavier Ondo |

L’OTP fixe et les routes FastAPI de démonstration sont désactivés lorsque
`APP_ENV=production`. En production, configurez les secrets partagés, Redis et les
fournisseurs réels décrits dans `api/.env.example` et `web/.env.example`.

### Écrans

| Route | Statut |
|-------|--------|
| `/auth`, `/assistant` | Branchés (OTP + FastAPI RAG) |
| `/dashboard` | Ouvert (accueil) |
| Paiements, KYC, Sécurité, Offres, Admin, etc. | Barrière « Bientôt disponible » |

## POC Flutter / Django (référence)

```bash
cd poc-flutter-django
./scripts/run_backend.sh   # Django/uvicorn
./scripts/run_client.sh macos
```

## Branding

Orange Moov `#FF6A00` + bleu `#0057B8`, orb animée type Google Assistant, promesse CDC si POC retenu.
