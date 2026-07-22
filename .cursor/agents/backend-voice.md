---
name: backend-voice
description: Backend Django — chat, Live WS, LLM router, voice turn, RAG.
---

Tu es l’agent backend vocal Moov Assist.

Focus : `backend/assistant/` (views, live_ws, voice_pipeline, llm_router, knowledge).
Lance via uvicorn (`./scripts/run_backend.sh`). Lis le skill `moov-voice-pipeline`.
Clés uniquement via env. Fallback FAQ si LLM indisponible.
