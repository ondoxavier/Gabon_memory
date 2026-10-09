"""Conversation texte, historique, compte simulé et escalade."""

from __future__ import annotations

import asyncio
import uuid

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app import conversations as conv_store
from app import mock_accounts, socle
from app.assistant import ChatIn, ChatOut, compose_chat
from app.deps import guard_ai

router = APIRouter(prefix="/api", tags=["chat"])

ADVISOR_HINT = "Un conseiller Moov Africa vous recontacte. Suivez le dossier dans Assistance."


class EscalateIn(BaseModel):
    conversationId: str | None = None
    userId: str | None = None
    reason: str = ""
    summary: str = ""


@router.post("/chat", response_model=ChatOut)
async def chat(body: ChatIn, _auth=Depends(guard_ai)):
    return await asyncio.to_thread(
        compose_chat,
        (body.message or "").strip(),
        conversation_id=body.conversationId,
        user_id=body.userId,
        language_hint=body.language or "auto",
        include_audio=body.includeAudio,
        balance=body.balance,
    )


@router.get("/conversations")
async def list_conversations(userId: str | None = None, _auth=Depends(guard_ai)):
    return await asyncio.to_thread(
        lambda: {"items": conv_store.list_for_user(userId), "mock": True}
    )


@router.get("/conversations/{conversation_id}")
async def get_conversation(conversation_id: str, _auth=Depends(guard_ai)):
    data = await asyncio.to_thread(conv_store.get, conversation_id)
    if not data:
        raise HTTPException(status_code=404, detail="Conversation introuvable")
    return data


@router.get("/account/summary")
async def account_summary(userId: str | None = None, _auth=Depends(guard_ai)):
    summary = await asyncio.to_thread(mock_accounts.account_summary, userId)
    if not summary:
        raise HTTPException(status_code=404, detail="Compte simulé introuvable")
    return summary


@router.post("/escalate")
async def escalate(body: EscalateIn, _auth=Depends(guard_ai)):
    """Crée la réclamation dans le socle Next pour que le client la retrouve
    sur l'écran Assistance. Sans pont configuré, on émet un accusé local."""

    def _run():
        from app import poc_metrics

        cid = conv_store.ensure(body.conversationId, body.userId)
        hist = conv_store.history(cid, limit=12)
        reason = (body.reason or "Demande conseiller").strip()
        # Résumé enrichi : motif + derniers tours (utile au conseiller).
        turns = []
        for m in hist[-8:]:
            role = "Client" if m.get("role") == "user" else "Ayem"
            snippet = (m.get("text") or "").replace("\n", " ").strip()
            if snippet:
                turns.append(f"{role}: {snippet[:220]}")
        transcript = " | ".join(turns)
        summary = (body.summary or "").strip()
        if not summary:
            summary = transcript or "Escalade depuis Moov Assist"
        elif transcript and transcript not in summary:
            summary = f"{summary} || Contexte: {transcript}"
        summary = summary[:1200]
        account = mock_accounts.get_account(body.userId)

        created = socle.create_ticket(
            customer_id=account["phone"] if account else "",
            reason=reason[:500],
            summary=summary,
            conversation_id=cid,
        )
        if created:
            ticket = {
                "id": created.get("reference") or created.get("id"),
                "status": (created.get("status") or "OPEN").lower(),
                "channel": "moov-assist",
                "reason": reason,
                "summary": summary,
                "conversationId": cid,
                "userId": body.userId,
                "persisted": True,
                "mock": bool(created.get("simulated", True)),
                "nextStep": ADVISOR_HINT,
            }
        else:
            ticket = {
                "id": f"TKT-{uuid.uuid4().hex[:8].upper()}",
                "status": "queued",
                "channel": "moov-assist",
                "reason": reason,
                "summary": summary,
                "conversationId": cid,
                "userId": body.userId,
                "persisted": False,
                "mock": True,
                "nextStep": ADVISOR_HINT,
            }

        poc_metrics.record_escalate()
        note = (
            f"Escalade enregistrée ({ticket['id']}). "
            f"Motif : {reason[:120]}. {ticket['nextStep']}"
        )
        conv_store.append(cid, "assistant", note, language="fr", user_id=body.userId)
        return ticket

    return await asyncio.to_thread(_run)


@router.get("/metrics/poc")
async def metrics_poc(_auth=Depends(guard_ai)):
    """3 KPI POC : volume tours, taux d’escalade, réponses sourcées."""
    from app import poc_metrics

    return poc_metrics.snapshot()
