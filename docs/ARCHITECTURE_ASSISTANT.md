# Moov Assist — Architecture de référence

Document destiné à **répliquer ou adapter** l’assistant vocal/texte dans d’autres solutions (autre marque, autre canal, autre backend).  
Référence produit : **Moov Money (Moov Africa Gabon) · Moov Assist** (POC Kimba Connect / CDC-MM-BOT-2026-03). Site officiel de référence : moovmoney.ga.

---

## 1. Principes de conception

| Principe | Décision |
|----------|----------|
| **Séparation des services** | Frontend et API sont **deux processus distincts**. Ne jamais servir le SPA depuis FastAPI. |
| **Vocal par défaut** | Conversation Live bidirectionnelle en priorité ; texte en option ; mode tour (clip) en fallback. |
| **RAG grounded** | Réponses basées sur un corpus local (seed + scrape + CSV métier). Pas d’invention de tarifs. |
| **Contrôle qualité** | Pipeline LangGraph : understand (NLU) → plan → retrieve → draft → critique → reformulation orale. |
| **Ports locaux** | API `:8020` · Web `:3000` (éviter `:8000` souvent pris par Docker). |
| **Secrets** | Uniquement via `.env` (racine + `api/`). Jamais en dur ni commités. |

### Ce qui est réutilisable ailleurs

- Contrat HTTP/WebSocket de l’API
- Client Live PCM navigateur (`live-voice.ts`)
- RAG hiérarchique (intent → couches documentaires)
- Pipeline ReAct LangGraph
- Rotation multi-LLM + STT/TTS

### Ce qui est spécifique Moov

- Branding orange/bleu, copy FR, OTP démo
- Corpus `data/moov_money_*` + site officiel `moovmoney.ga`
- Auth démo `06123456` / `06123457` / `06123458` + OTP `123456`

---

## 2. Vue d’ensemble

```mermaid
flowchart TB
  subgraph client [Client]
    UI[Next.js AssistantStage]
    LV[LiveVoiceSession PCM]
    BFF[Route Handlers BFF]
    UI --> LV
    UI -->|chat / voice tour| BFF
  end

  subgraph api [API FastAPI :8020]
    WS["/ws/live"]
    Chat["/api/chat"]
    Turn["/api/voice/turn"]
    KG[knowledge.py RAG]
    AG[agent_graph LangGraph]
    VR[voice.py STT/TTS]
    LR[llm_router]
    WS --> GeminiLive[Gemini Live Bidi]
    Chat --> AG
    Turn --> VR
    Turn --> AG
    AG --> KG
    AG --> LR
    VR --> Whisper[Whisper Groq/OpenAI]
    VR --> GeminiTTS[Gemini TTS]
  end

  LV -->|WebSocket direct| WS
  BFF -->|HTTP MOOV_API_URL| Chat
  BFF --> Turn
  KG --> Seed[seed_faq.json]
  KG --> Scraped[scraped.json site + social]
  KG --> CSV[data/*.csv Moov Money]
```

**Règle WebSocket** : le navigateur se connecte **directement** à FastAPI (`ws://host:8020/ws/live`).  
Les Route Handlers Next.js ne conviennent pas aux sessions Live longue durée.

---

## 3. Monorepo — découpage

| Dossier | Stack | Responsabilité |
|---------|-------|----------------|
| `web/` | Next.js 16 (App Router) | UI produit, auth démo, BFF HTTP, client Live |
| `api/` | FastAPI + Uvicorn ASGI | RAG, agent, voix tour, proxy Live |
| `data/` | CSV | Corpus Moov Money (FAQ, intents, tarifs, procédures…) |
| `poc-flutter-django/` | Flutter + Django | POC vocal historique — **ne pas mélanger** avec le produit web |
| `docs/` | Markdown | Architecture et intégration |
| `.cursor/skills/` | Skills agent | Runbooks voix / knowledge / CDC |

### Démarrage local

```bash
./scripts/run_api.sh   # http://127.0.0.1:8020
./scripts/run_web.sh   # http://127.0.0.1:3000
```

Variables clés :

| Variable | Où | Rôle |
|----------|-----|------|
| `MOOV_API_URL` | `web/.env.local` (serveur) | Base HTTP FastAPI pour le BFF |
| `NEXT_PUBLIC_MOOV_API_URL` | `web/.env.local` (navigateur) | Base pour construire `ws://…/ws/live` |
| `VOICE_MODE` | `.env` / `api` | `auto` \| `live` \| `turn` |
| `GEMINI_API_KEY` | `.env` | Live + TTS (+ LLM si rotation) |
| `GEMINI_LIVE_MODEL` | `.env` | Modèle audio natif Live |
| `CORS_ORIGINS` | `api` | Origines Next autorisées |
| `LLM_ROTATION` | `.env` | Ordre des providers LLM |

---

## 4. Backend (`api/`)

### 4.1 Modules

| Fichier | Rôle |
|---------|------|
| `app/main.py` | Routes HTTP, CORS, health, montage WebSocket |
| `app/live_ws.py` | Proxy ASGI ↔ Gemini Live + inject RAG |
| `app/knowledge.py` | Corpus + **retrieval hiérarchique** |
| `app/nlu.py` | Acte de dialogue : transaction / information / conversation + plan |
| `app/agent_graph.py` | LangGraph ReAct (understand → retrieve → draft → critique) |
| `app/llm_router.py` | Rotation multi-providers |
| `app/voice.py` | Whisper STT + Gemini TTS (mode tour) |
| `app/scraper.py` | Sync pages site → `scraped.json` |
| `app/users.py` | Utilisateurs / OTP démo |
| `app/telephony.py` | Canal téléphone : consignes d’appel, rattachement appelant → compte, corps des outils (RAG, Money, réclamation) |
| `app/telephony_livekit.py` | Worker LiveKit (processus séparé) : salle SIP ↔ Gemini Live + outils |

### 4.2 Contrats HTTP

#### Santé

`GET /api/health`

```json
{
  "status": "ok",
  "service": "moov-assist-api",
  "voice_mode": "live",
  "live_ws": "/ws/live",
  "live_model": "…",
  "llm_providers": ["gemini", "groq", "…"]
}
```

`voice_mode` : si `VOICE_MODE=auto` → `live` dès qu’une `GEMINI_API_KEY` est présente, sinon `turn`.

#### Chat texte (+ TTS optionnel)

`POST /api/chat`

```json
{
  "message": "frais de retrait",
  "conversationId": null,
  "language": "fr",
  "includeAudio": true
}
```

Réponse (extrait) :

```json
{
  "message": "…",
  "spoken": "…",
  "conversationId": "…",
  "sources": [{ "title": "…", "layer": "pricing", "intent": "retrait_argent", "score": 2.4 }],
  "steps": ["retrieve_hierarchical", "draft_llm", "critique_llm", "reformulate_llm"],
  "audio_base64": "…",
  "audio_mime": "audio/wav"
}
```

#### Tour vocal

`POST /api/voice/turn` — `multipart/form-data` :

| Champ | Type |
|-------|------|
| `file` | audio (webm/wav…) |
| `language` | `fr` \| `en` |
| `conversationId` | optionnel |
| `includeAudio` | bool |

Flux : **Whisper → LangGraph → Gemini TTS**.

#### Connaissance

| Route | Rôle |
|-------|------|
| `GET /api/knowledge/stats` | Volumes par couche (`seed`, `scraped`, `faq`, …) |
| `POST /api/knowledge/sync` | Rescrape site + `reload_docs()` |

### 4.3 WebSocket Live — protocole client ↔ API

Endpoint : `WS /ws/live?language=fr`

Le navigateur envoie JSON texte. L’API proxy vers Gemini `BidiGenerateContent`.

#### Client → API

| `type` | Payload | Effet |
|--------|---------|--------|
| `start` | `{ language }` | Setup session + system prompt + RAG initial |
| `audio` | `{ mime, data }` base64 PCM16LE | `realtimeInput.audio` → Gemini |
| `text` | `{ text }` | Tour texte + RAG ciblé |
| `end` | — | Fin de flux audio |

Formats audio attendus :

- **Entrée** : PCM 16-bit LE mono **16 kHz** (`audio/pcm;rate=16000`)
- **Sortie** : PCM 16-bit LE mono **24 kHz** (typique Gemini)

#### API → Client

| `type` | Signification |
|--------|----------------|
| `ready` | Proxy prêt (démarrer le micro) |
| `setup_complete` | Setup Gemini OK |
| `audio` | Chunk PCM assistant |
| `transcript` | `{ role: user\|assistant, text }` |
| `interrupted` | Barge-in — couper la lecture locale |
| `turn_complete` | Fin de tour conversational |
| `error` | Échec (clé, modèle, réseau…) |

### 4.4 Pipeline agent (LangGraph)

```text
understand (transaction | information | conversational) → plan → retrieve_hierarchical → draft_llm → critique_llm → reformulate_llm → (TTS si includeAudio)
```

1. **Understand** — acte de dialogue : opération Money, demande d’information, ou conversation  
2. **Plan** — slots `*555#`, faits corpus, ou réponse sociale  
3. **Retrieve** — RAG hiérarchique (voir §4.5) ; sauté pour la conversation  
4. **Draft** — réponse factuelle grounded, conditionnée par le plan  
5. **Critique** — contrôle hallucinations / tarifs inventés / opération indue  
6. **Reformulate** — le texte affiché est la réponse complète (3 à 6 phrases, tous les montants et étapes du contexte) ; la voix (`spoken`) en est un condensé par phrases entières d’environ 480 caractères, calculé localement, uniquement quand l’audio est demandé  

Une question « comment / frais / tarif » ne déclenche **pas** d’opération sandbox. Fallback FAQ déterministe si aucun LLM disponible.

### 4.5 RAG hiérarchique

Implémentation : `api/app/knowledge.py`.

```text
Niveau 1 — Intent   (moov_money_intents_*.csv)
Niveau 2 — Filtrage (même intent / catégorie)
Niveau 3 — Ranking multi-couches + diversité
```

| Couche (`layer`) | Source | Usage typique |
|------------------|--------|----------------|
| `faq` | CSV FAQ | Q/R Moov Money |
| `knowledge` | CSV KB | Pages / chunks enrichis |
| `pricing` | CSV tarifs | Frais / tranches |
| `procedure` | CSV procédures agrégées | Parcours USSD / app |
| `support` | CSV cas support | PIN, fraude, escalade |
| `anomaly` | CSV anomalies | Garde-fou tarifs contradictoires |
| `seed` | `seed_faq.json` | FAQ Moov Money (contact, *555#, services) |
| `scraped` | `scraped.json` | Site officiel `moovmoney.ga` (`MOOV_SITE_URL`) + réseaux sociaux |

Boosts heuristiques : mots « frais/tarif » → pricing ; « comment/*555 » → procedure ; « PIN/fraude » → support.

Pour **porter** ce RAG ailleurs :

1. Remplacer les CSV / JSON par votre corpus  
2. Garder le modèle `Doc(title, content, intent, category, layer, …)`  
3. Adapter `route_intents()` + `search()`  
4. Brancher `search()` dans l’agent et dans le Live (`live_ws` injecte le contexte)

### 4.6 Mode tour vs Live

| | Live | Tour |
|---|------|------|
| Transport | WebSocket PCM | HTTP multipart |
| Latence | Conversation continue | STT→LLM→TTS par clip |
| VAD | Côté Gemini | Silence client (~3 s) ou envoi manuel |
| RAG | Setup : 4 fiches jusqu’à 900 caractères + inject sur transcription | Retrieve par requête |
| Fallback | Si Live échoue → tour | Whisper / TTS OS côté client possible |

### 4.7 Canal téléphone (LiveKit SIP)

L’assistant répond aussi aux **appels vocaux**. Le flux :

```text
Appelant ──RTC/SIP──► Trunk (fournisseur ou opérateur) ──► LiveKit SIP ──► Salle LiveKit
                                                                          ▲
   Worker `app.telephony_livekit` (processus séparé) ◄── règle de dispatch ┘
        └── AgentSession(Gemini Live) + outils `app/telephony.py` (RAG, Money, réclamation)
```

| Élément | Détail |
|---------|--------|
| Processus | `scripts/run_telephony_agent.sh dev` (local) ou `start` (prod) ; **pas** dans Uvicorn |
| Dépendances | `api/requirements-telephony.txt` (`livekit-agents[google]` + greffons OpenAI, Groq, Silero) |
| Variables | `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `LIVEKIT_AGENT_NAME`, `TELEPHONY_LANGUAGE`, `TELEPHONY_DEMO_USER_ID`, `GEMINI_API_KEY`, `GEMINI_LIVE_MODEL` |
| Dispatch | `LIVEKIT_AGENT_NAME` vide = le worker rejoint toute salle ; renseigné = la règle de dispatch doit citer ce nom |
| Consignes | Prompt Live (`_system_instruction`) + addendum canal : pas d’écran, pas d’application, jamais de PIN, `*555#` après l’appel |
| Appelant | `sip.phoneNumber` → compte sandbox si numéro gabonais connu, sinon `TELEPHONY_DEMO_USER_ID` ; numéro masqué dans les logs |
| Outils | `rechercher_information` (RAG), `preparer_operation` (propose, n’exécute jamais), `suivre_reclamation` (statut ou ouverture dans le socle) |
| Escalade | Même contrat que `POST /api/escalate` : référence socle si `SOCLE_API_URL` est configuré, sinon référence locale annoncée comme telle |

**Paliers de voix et bascule.** La même ligne enchaîne, sans raccrocher et avec l’historique conservé :

| Palier | Composants | Déclencheur de sortie |
|--------|------------|-----------------------|
| 1. Gemini Live | modèle natif audio, une seule reconnexion (8 s), fenêtre de contexte glissante | erreur non récupérable (ex. code 1007 observé en appel réel) ou silence > `TELEPHONY_STALL_SECONDS` en réflexion |
| 2. Temps réel OpenAI | si `OPENAI_API_KEY` | idem |
| 3. Pipeline | Whisper (Groq → OpenAI → LiveKit) → LLM avec repli (Groq → Cerebras → Mistral → OpenAI → LiveKit) → OpenAI → LiveKit, VAD Silero | raccroché |

À la reprise, Ayem s’excuse en une phrase et poursuit d’après l’historique. `app/telephony.py::fallback_plan` liste les fournisseurs disponibles d’après les clés présentes ; `scripts/sim_telephony_call.py` avec `GEMINI_LIVE_MODEL` invalide rejoue la bascule sans téléphone.

**Son de réflexion.** Un clip discret (`TELEPHONY_THINKING_SOUND`, clip LiveKit ou fichier, `none` pour couper) démarre après 0,6 s d’état « réflexion » et s’arrête dès qu’Ayem parle. Il ne couvre pas la panne du modèle : c’est la veille de silence qui déclenche alors la bascule.

Différences avec le Live navigateur : pas d’événements `pending_action` ni de cartes UI (tout passe par la voix), audio 8 kHz côté ligne (rééchantillonné par LiveKit).

Pour la cible production au Gabon, le trunk doit être fourni par l’opérateur ; LiveKit peut être auto-hébergé (serveur + SIP, licence Apache 2.0) pour garder la voix des clients dans le pays.

---

## 5. Frontend (`web/`)

### 5.1 Rôle de Next.js

Next.js = **UI + BFF HTTP**, pas le moteur vocal.

| Couche | Fichiers | Notes |
|--------|----------|-------|
| Écran assistant | `components/AssistantStage.tsx` | Bulle, états, Live / tour / texte |
| Client Live | `lib/live-voice.ts` | Micro PCM → WS → lecture PCM |
| Proxy HTTP | `lib/server/moov-api.ts` | `moovApiChat`, `moovApiVoiceTurn` |
| BFF | `app/api/chat`, `voice`, `assistant/status` | Rate-limit, pas de WS Live |
| Shell app | `components/MoovApp.tsx` | Navigation écrans (auth → assistant) |

### 5.2 UX assistant (contrat UI)

États bulle (orb) :

| État | Signification |
|------|----------------|
| `idle` | En attente d’action |
| `listening` | Micro ouvert (Live) ou enregistrement (tour) |
| `thinking` | Traitement HTTP (tour / texte) |
| `speaking` | Lecture audio assistant |

Règles Live côté UI :

1. **Ne pas auto-démarrer** le micro au chargement (AudioContext suspendu sans geste → silence).  
2. Démarrer au **tap** sur la bulle (permission micro + `AudioContext.resume()`).  
3. Afficher un **niveau micro** pour diagnostiquer « je parle, rien ».  
4. Sur `interrupted` : couper la file de lecture PCM immédiatement.  
5. Afficher les transcriptions partielles dès réception.

Mode tour (fallback) : `MediaRecorder` → `POST /api/voice` → lecture `audio_base64`.

### 5.3 Client Live — responsabilités

`LiveVoiceSession` (`web/lib/live-voice.ts`) :

1. Ouvrir `ws://{NEXT_PUBLIC_MOOV_API_URL}/ws/live?language=`  
2. Attendre `ready`  
3. `getUserMedia` + `ScriptProcessor` → downsample **16 kHz** → base64 PCM  
4. Envoyer **tous** les chunks (VAD serveur Gemini — pas de gate local agressif)  
5. Jouer les chunks `audio` 24 kHz via `AudioContext`  
6. `interrupt()` sur barge-in  

Portage vers une autre stack front (React, Vue, Flutter web) : **réimplémenter ce protocole**, pas le BFF Next.

### 5.4 Variables front

```env
MOOV_API_URL=http://127.0.0.1:8020
NEXT_PUBLIC_MOOV_API_URL=http://127.0.0.1:8020
```

`GET /api/assistant/status` (BFF) renvoie `voice_mode`, `ws_url`, `online` pour que l’UI choisisse Live vs tour.

---

## 6. Guide de portage (autre solution)

### Étape A — Isoler le moteur

1. Copier / publier le package `api/` (ou extraire un service `assistant-api`)  
2. Remplacer le corpus (`knowledge/` + `data/`)  
3. Ajuster le system prompt (`live_ws._system_instruction`, nœuds LangGraph)  
4. Brancher vos clés LLM / STT / TTS  

### Étape B — Brancher un nouveau frontend

Implémenter au minimum :

| Capacité | Endpoint |
|----------|----------|
| Health | `GET /api/health` |
| Texte | `POST /api/chat` |
| Live (recommandé) | `WS /ws/live` + protocole §4.3 |
| Tour (optionnel) | `POST /api/voice/turn` |

Conserver la **séparation** front ↔ API.

### Étape C — Checklist qualité

- [ ] `voice_mode` exposé dans health  
- [ ] CORS + `NEXT_PUBLIC_*` / équivalent WS  
- [ ] Live démarré après geste utilisateur  
- [ ] Niveau micro visible en debug  
- [ ] Sources RAG renvoyées (`layer`, `intent`, `score`)  
- [ ] Fallback tour si Live timeout / erreur  
- [ ] Aucun secret dans le dépôt  

### Étape D — Ce qu’il ne faut pas recopier tel quel

- OTP / users démo Moov  
- Branding Moov Money (logo officiel moovmoney.ga)  
- Pages `ComingSoonBarrier` du template GabonT  
- POC Flutter/Django (sauf inspiration protocole Live déjà aligné)

---

## 7. Séquence Live (référence)

```mermaid
sequenceDiagram
  participant U as Utilisateur
  participant UI as AssistantStage
  participant LV as LiveVoiceSession
  participant API as FastAPI /ws/live
  participant G as Gemini Live

  U->>UI: Tap bulle
  UI->>LV: start(fr)
  LV->>API: WS connect + start
  API->>G: setup + system + RAG
  API-->>LV: ready
  LV->>LV: getUserMedia + AudioContext.resume
  loop Audio continu
    LV->>API: audio PCM 16k
    API->>G: realtimeInput.audio
  end
  G-->>API: transcript / audio / turn_complete
  API-->>LV: transcript / audio / turn_complete
  LV-->>UI: onTranscript / onSpeaking / play PCM
  U->>LV: (barge-in parole)
  G-->>API: interrupted
  API-->>LV: interrupted
  LV->>LV: player.interrupt()
```

---

## 8. Observabilité minimale

| Signal | Où |
|--------|-----|
| `GET /api/health` | `voice_mode`, providers |
| `GET /api/knowledge/stats` | volumes corpus |
| Logs API `Live audio chunks from client: N` | Confirme que le micro atteint le backend |
| Console nav `[Moov Live]` | URL WS, état AudioContext, chunks envoyés |
| `sources[]` dans `/api/chat` | Qualité du retrieve |

### Sécurité et état conversationnel

- Les appels HTTP Next.js → FastAPI portent `X-Assistant-Api-Key`.
- Le navigateur reçoit un JWT Live de cinq minutes après authentification.
- FastAPI vérifie signature, audience, expiration et origine du WebSocket.
- La mémoire est isolée par utilisateur et conversation, bornée en taille et en durée.
- `REDIS_URL` rend cette mémoire partageable entre plusieurs instances.
- Les uploads et messages Live ont des limites strictes.
- Les contenus documentaires sont traités comme des données non fiables.
- Les nombres absents des sources sont bloqués après reformulation.
- Les conflits documentaires sur les tarifs déclenchent une orientation vers le 222.

---

## 9. Hors POC (ne pas implémenter sans accord CDC)

- Transactions Moov Money (PIN / biométrie)  
- Escalade agent + ticketing production  
- STT/TTS Fang & Myene complets  

### Langues natales : chaîne standard et personnages

Un tour en langue du Gabon suit toujours le même ordre : corpus de démonstration figé (réponse et audio mot pour mot), détection automatique de la langue, puis corpus de cabine du lot 1 (texte natif validé, audio humain joué tel quel, variables recollées), enfin salutation native et français cadré pour les langues non encore traduites. Un personnage porte chaque réponse native et son avatar s'affiche dans l'interface : OBIANG pour le fang, MOUSSAVOU pour le yipunu. Détail dans `data/cabine/lot1/README.md`.
- Canaux Huawei / WhatsApp / widget tiers  
- Dashboard CSAT / monitoring ops  

Voir skill `.cursor/skills/moov-cdc-scope`.

---

## 10. Fichiers pivots (carte rapide)

```text
api/app/main.py              # surface HTTP + WS
api/app/live_ws.py           # Live + RAG inject
api/app/knowledge.py         # corpus hiérarchique
api/app/agent_graph.py       # ReAct
api/app/voice.py             # STT/TTS tour
api/app/llm_router.py        # rotation LLM
web/components/AssistantStage.tsx
web/lib/live-voice.ts
web/lib/server/moov-api.ts
web/app/api/assistant/status/route.ts
web/app/api/chat/route.ts
web/app/api/voice/route.ts
data/moov_money_chatbot_dataset_complete_2026-07-21/
docs/ARCHITECTURE_ASSISTANT.md   # ce document
```

---

*Dernière alignement code : stack produit Next.js + FastAPI, Live par défaut si clé Gemini, RAG seed + scraped + CSV `data/`.*

## Espace super administrateur

- **Accès** : à l'écran de connexion, « Accès super administrateur », code confidentiel `SUPER_ADMIN_CODE` (variable du web, serveur seulement). Le code est vérifié dès l'envoi de l'OTP ; après vérification, un cookie `moov_superadmin` (JWT `scope=superadmin`, 8 h, lié à l'utilisateur) ouvre l'écran `/superadmin`. La déconnexion le révoque.
- **Relais** : `web/app/api/superadmin/[...path]` → FastAPI `/api/admin/*` (`api/app/routers/admin.py`), avec un jeton de 5 min signé par `SESSION_SECRET` (le même secret que le Live) et la clé service. Chemins et méthodes en liste blanche.
- **Quotas** (`api/app/provider_status.py`) : inventaire gratuit des modèles par clé, regroupés par famille ; soldes d'OpenRouter (crédits) et d'ElevenLabs (caractères) ; sonde d'un jeton qui lit les en-têtes `x-ratelimit-*` et reconnaît crédit épuisé, quota du jour, clé refusée, modèle indisponible. Une sonde Gemini consomme une requête du quota journalier de chaque clé.
- **Réglages à chaud** (`api/app/runtime_settings.py`) : mode vocal par défaut, fournisseurs du Live, ordre de transcription (`STT_PROVIDERS`), synthèse, voix d'Ayem (féminines seulement), rotation et modèle de chaque fournisseur. Écrits dans `os.environ`, effectifs au tour suivant, conservés dans `api/data/runtime/settings.json` (`RUNTIME_SETTINGS_PATH`) jusqu'à la reconstruction du conteneur. Les clés d'API ne sont jamais modifiables.
