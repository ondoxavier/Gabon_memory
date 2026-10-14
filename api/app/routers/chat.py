"""Conversation texte, historique, compte simulé et escalade."""

from __future__ import annotations

import asyncio
import logging
import uuid

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app import conversations as conv_store
from app import mock_accounts, socle
from app.assistant import ChatIn, ChatOut, compose_chat
from app.deps import require_actor, require_operations
from app.security import Actor

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api", tags=["chat"])

ADVISOR_HINT = "Un conseiller Moov Africa vous recontacte. Suivez le dossier dans Assistance."


class EscalateIn(BaseModel):
    conversationId: str | None = None
    userId: str | None = None
    reason: str = ""
    summary: str = ""


@router.post("/chat", response_model=ChatOut)
async def chat(body: ChatIn, auth: Actor = Depends(require_actor)):
    # Contrat C2 : avec un jeton, l'acteur (id, rôle, numéro) vient du jeton et le
    # userId du corps est ignoré ; avec la seule clé de service, il est retenu en CUSTOMER.
    actor = auth.for_claimed(body.userId)
    return await asyncio.to_thread(
        compose_chat,
        (body.message or "").strip(),
        conversation_id=body.conversationId,
        user_id=actor.id,
        language_hint=body.language or "auto",
        include_audio=body.includeAudio,
        balance=body.balance,
        role=actor.role,
        # Numéro du jeton (comptes du socle) : les contrôles reconnaissent ainsi le
        # propre numéro du client, inconnu des comptes démo de l'API.
        phone=actor.phone,
    )


@router.get("/conversations")
async def list_conversations(userId: str | None = None, auth: Actor = Depends(require_actor)):
    actor = auth.for_claimed(None if auth.source != "service" else userId)
    target = actor.id
    if auth.source != "service" and userId and userId != actor.id:
        # Conseiller ou administrateur : liste d'un autre titulaire, journalisée
        # sans contenu ni identifiant (contrat C7). Un client ne voit que la sienne.
        if not actor.is_staff:
            raise HTTPException(status_code=403, detail="Accès refusé à cette conversation.")
        logger.info("Liste de conversations d'un tiers consultée (rôle %s)", actor.role)
        target = userId
    return await asyncio.to_thread(
        lambda: {"items": conv_store.list_for_user(target), "mock": True}
    )


@router.get("/conversations/{conversation_id}")
async def get_conversation(
    conversation_id: str, userId: str | None = None, auth: Actor = Depends(require_actor)
):
    actor = auth.for_claimed(userId)
    data = await asyncio.to_thread(conv_store.get, conversation_id)
    if not data:
        raise HTTPException(status_code=404, detail="Conversation introuvable")
    if not conv_store.readable_by(data, actor.id, actor.role):
        # 404 plutôt que 403 : l'existence d'une conversation d'autrui ne se révèle pas.
        raise HTTPException(status_code=404, detail="Conversation introuvable")
    if data.get("userId") != actor.id:
        logger.info("Conversation d'un tiers consultée (rôle %s)", actor.role)
    return data


@router.get("/account/summary")
async def account_summary(userId: str | None = None, auth: Actor = Depends(require_actor)):
    actor = auth.for_claimed(userId)
    if not actor.is_customer:
        raise HTTPException(status_code=403, detail="Aucun portefeuille personnel dans cet espace.")
    summary = await asyncio.to_thread(mock_accounts.account_summary, actor.id)
    if not summary:
        raise HTTPException(status_code=404, detail="Compte simulé introuvable")
    return summary


@router.post("/escalate")
async def escalate(body: EscalateIn, auth: Actor = Depends(require_actor)):
    """Crée la réclamation dans le socle Next pour que le client la retrouve
    sur l'écran Assistance. Sans pont configuré, on émet un accusé local."""
    actor = auth.for_claimed(body.userId)
    if not actor.is_customer:
        raise HTTPException(
            status_code=403,
            detail="Les dossiers se traitent depuis l’espace conseiller ou d’administration.",
        )

    def _run():
        from app import poc_metrics

        cid = conv_store.ensure_owned(body.conversationId, actor.id)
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
        account = mock_accounts.get_account(actor.id)

        created = socle.create_ticket(
            # Compte démo, sinon numéro porté par le jeton d'acteur (comptes du socle).
            customer_id=account["phone"] if account else actor.phone,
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
                "userId": actor.id,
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
                "userId": actor.id,
                "persisted": False,
                "mock": True,
                "nextStep": ADVISOR_HINT,
            }

        poc_metrics.record_escalate()
        note = (
            f"Escalade enregistrée ({ticket['id']}). "
            f"Motif : {reason[:120]}. {ticket['nextStep']}"
        )
        conv_store.append(cid, "assistant", note, language="fr", user_id=actor.id)
        return ticket

    return await asyncio.to_thread(_run)


@router.get("/metrics/poc")
async def metrics_poc(_auth: Actor = Depends(require_operations)):
    """3 KPI POC : volume tours, taux d’escalade, réponses sourcées."""
    from app import poc_metrics

    return poc_metrics.snapshot()
