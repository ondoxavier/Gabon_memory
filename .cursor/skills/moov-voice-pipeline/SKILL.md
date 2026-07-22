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

STT/TTS Fang/Myene complets, Whisper/Azure serveur dédié — documenter comme suite CDC.
