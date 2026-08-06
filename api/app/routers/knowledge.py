"""Corpus de connaissances Moov : synchronisation et statistiques."""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, Depends

from app.deps import guard_ai
from app.knowledge import corpus_stats, reload_docs
from app.scraper import sync_website

router = APIRouter(prefix="/api/knowledge", tags=["knowledge"])


@router.post("/sync")
async def knowledge_sync(_auth=Depends(guard_ai)):
    def _run():
        result = sync_website()
        return {"ok": True, "docs_loaded": reload_docs(), **result}

    return await asyncio.to_thread(_run)


@router.get("/stats")
async def knowledge_stats(_auth=Depends(guard_ai)):
    return await asyncio.to_thread(corpus_stats)
