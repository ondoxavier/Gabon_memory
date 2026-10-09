---
name: moov-voice-pipeline
description: >-
  Implements and debugs Moov Assist voice modes: Gemini Live WebSocket (/ws/live)
  and turn-based pipeline (Whisper STT → LLM rotation → Gemini TTS), plus Flutter
  LiveVoiceService/VoiceService. Use when changing VOICE_MODE, live audio, voice
  turn, LLM router, or orb listening/speaking states.
---

# Pipeline vocal Moov Assist

## Modes (`VOICE_MODE`)

| Valeur | Comportement |
|--------|----------------|
| `auto` | Live si clé Gemini + modèle Live OK, sinon turn |
| `live` | Forcer WebSocket `/ws/live` |
| `turn` | Clip → Whisper → LLM → TTS |

## Produit actuel (Next.js + FastAPI)

- Live : `api/app/live_ws.py` → `WS /ws/live` (uvicorn) — RAG initial + inject sur transcription
- Turn : `api/app/voice.py` + `POST /api/voice/turn`
- Health : `voice_mode`, `live_ws` (`VOICE_MODE=auto|live|turn`)
- Web : `web/lib/live-voice.ts` + `AssistantStage` — Live par défaut si health=`live`
- WS navigateur : `NEXT_PUBLIC_MOOV_API_URL` → `ws://…/ws/live` (pas via Route Handler Next)
- Fallback tour : Whisper MediaRecorder si Live indisponible

## POC Flutter (référence)

- Live : `poc-flutter-django/.../live_ws.py` + `LiveVoiceService`
- **Live par défaut** si health `voice_mode=live` ; `FORCE_TURN_VOICE=true` pour forcer le tour
- UI : `AssistantController` — états orb `idle|listening|thinking|speaking`

## Checklist debug

1. `GET /api/health/` → `voice_mode`, `llm_providers`
2. Clés dans `.env` racine (jamais en dur)
3. Backend lancé via uvicorn (script), pas runserver sync seul
4. Client pointe le **même** port que le backend
5. Micro autorisé (macOS Info.plist + entitlements)

## Chaîne fang / yipunu (standard depuis le 7 octobre 2026)

Ordre de résolution dans `compose_chat` (`api/app/assistant.py`) :

1. corpus de démonstration (`fang_demo.py`, `knowledge/test_fang.json` + `test_punu.json`, audios `api/data/ayem_voix/`) : réponse et audio mot pour mot ;
2. détection automatique de la langue (`language.py`, marqueurs appris des deux corpus) ; au micro, transcription (Whisper, sinon Gemini `gemini_stt`) et choix direct de FAQ (`audio_faq.py`) en parallèle ; sans modèle audio, `phonetic_match.py` relie la transcription aux questions natives connues (squelettes sonores, marge sur le français) ; puis `text_faq.py` (LLM) ; 503 explicite sans moteur ;
3. lot 1 (`data/cabine/lot1/`) : `fang_search.py` (phonétique + BM25) → texte natif `fang-canned` → WAV cabine via `canned_audio.py` (`fang-recorded`, variables recollées) ;
4. autres langues natales : salutation puis français cadré.

Personnages (`personas.py`) : OBIANG = fang, MOUSSAVOU = yipunu ; `persona` dans la réponse, avatar côté web (`PersonaAvatar.tsx`). Deux corpus fang coexistent volontairement, ne pas les réconcilier (voir `data/cabine/lot1/README.md`).

Mode Live (`live_ws.py`, défaut `VOICE_MODE=live`) : l'API découpe les phrases du micro (`live_canned.EnergyVad`), les reconnaît comme en mode tour (`live_canned.plan_for_audio` : modèle audio → Whisper libre → LLM) et, si elles sont natives, sert elle-même texte + audio enregistré + `persona` en coupant la réponse de Gemini (`canned_turn`). Texte tapé pendant le Live : `plan_for`. Whisper (mode tour) = secours quand le Live ne répond pas. `/ws/live` exige un jeton signé par `SESSION_SECRET` partagé front/API.

## Règles voix (8 octobre 2026, voir AGENTS.md)

- Fang : OBIANG, fichier audio, dans les trois modes ; yipunu : MOUSSAVOU.
- Français littéral : AYEM en français strict, quel que soit l'indice client (`app/language_rules.py`).
- Voix d'AYEM toujours féminine d'Afrique centrale ; navigateur : voix féminine seulement, jamais pour le natal.
- Avant de livrer : `pytest api/tests/test_voice_rules.py` puis `python api/scripts/check_voice_rules.py --api <url>`.

## Hors POC

STT/TTS Fang/Myene complets — suite CDC **si le POC est retenu**.

Lot 1 (manifeste texte, pas d’audio dans le dépôt) :

1. `python3 scripts/export_cabine_manifest.py` → `data/cabine/manifest.csv`
2. Cabine ≥2 locuteurs ntumu, WAV 16 kHz (`data/cabine/PROTOCOL.md`)
3. Clone TTS puis Whisper LoRA **hors GPU POC** (`scripts/voice_fang/`)
4. Brancher `FANG_STT_MODEL` — le RAG canned reste la source texte

Prononciation fang branchée (`api/app/fang_pronunciation.py`, lexiques `data/lexicons*`) :

- consigne Live : guide syllabique (formules `validated` + marques) et ligne `[Prononciation]` sous chaque bloc `[FANG validé]` ;
- `for_tts(…, "fang")` : forme parlée pour la synthèse (respellisation des formes validées, `keep_fr` intact) ;
- `_STT_PROMPT_FANG` : amorce Whisper construite depuis le lexique Moov Money ;
- `poc_metrics` : `fangTurns` / `fangValidatedRate` (tours fang servis par un bloc validé plutôt qu'en repli).

Interdit : texte fang → TTS français → entraîner le STT.
