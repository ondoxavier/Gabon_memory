"""Moov Assist API — FastAPI (LangGraph ReAct + voix Whisper/TTS).

Assemblage seul : chaque domaine vit dans `app/routers/`.
"""

from __future__ import annotations

import logging

import os
from contextlib import asynccontextmanager
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.knowledge import reload_docs
from app import runtime_settings
from app.routers import admin, auth, chat, health, knowledge, voice

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / ".env")
load_dotenv(Path(__file__).resolve().parents[1] / ".env")
# Surcharges posées depuis l'espace super administrateur (après le .env).
runtime_settings.load()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    reload_docs()
    yield


app = FastAPI(title="Moov Assist API", version="0.4.0", lifespan=lifespan)

origins = [
    o.strip()
    for o in os.getenv(
        "CORS_ORIGINS",
        "http://localhost:3000,http://127.0.0.1:3000",
    ).split(",")
    if o.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins or ["*"],
    allow_origin_regex=r"https://.*\.vercel\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health.router)
app.include_router(auth.router)
app.include_router(chat.router)
app.include_router(voice.router)
app.include_router(knowledge.router)
app.include_router(admin.router)


# Les traces métier (réponses enregistrées, reconnaissance fang) sont en INFO.
logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
for _noisy in ("httpx", "httpcore", "watchfiles", "websockets"):
    logging.getLogger(_noisy).setLevel(logging.WARNING)
logging.getLogger("app").setLevel(logging.INFO)
