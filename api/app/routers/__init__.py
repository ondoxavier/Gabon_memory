"""Routers FastAPI par domaine."""

from app.routers import auth, chat, health, knowledge, voice

__all__ = ["auth", "chat", "health", "knowledge", "voice"]
