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

## Hors POC

STT/TTS Fang/Myene complets — suite CDC **si le POC est retenu**.

Lot 1 (manifeste texte, pas d’audio dans le dépôt) :

1. `python3 scripts/export_cabine_manifest.py` → `data/cabine/manifest.csv`
2. Cabine ≥2 locuteurs ntumu, WAV 16 kHz (`data/cabine/PROTOCOL.md`)
3. Clone TTS puis Whisper LoRA **hors GPU POC** (`scripts/voice_fang/`)
4. Brancher `ELEVENLABS_FANG_VOICE_ID` / `FANG_STT_MODEL` — le RAG canned reste la source texte

Prononciation fang branchée (`api/app/fang_pronunciation.py`, lexiques `data/lexicons*`) :

- consigne Live : guide syllabique (formules `validated` + marques) et ligne `[Prononciation]` sous chaque bloc `[FANG validé]` ;
- `for_tts(…, "fang")` : forme parlée pour ElevenLabs (respellisation des formes validées, `keep_fr` intact) ;
- `_STT_PROMPT_FANG` : amorce Whisper construite depuis le lexique Moov Money ;
- `poc_metrics` : `fangTurns` / `fangValidatedRate` (tours fang servis par un bloc validé plutôt qu'en repli).

Interdit : texte fang → TTS français → entraîner le STT.
