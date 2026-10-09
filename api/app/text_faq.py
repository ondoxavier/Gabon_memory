"""Choix direct de FAQ à partir d'un transcript, par le LLM de rotation.

Secours du choix par le modèle audio (`audio_faq`) quand celui-ci est à sec
(quota) ou peu sûr : on donne au LLM le ou les transcripts, souvent déformés
par un STT qui écrit le fang « à la française », et la liste des FAQ du lot 1
avec leurs formes natives et leur question française. Il renvoie l'identifiant
et une confiance. Même format de sortie que `audio_faq.Choice`.
"""

from __future__ import annotations

import json
import logging
import os

from app import audio_faq
from app.llm_router import generate_text

logger = logging.getLogger(__name__)
_TRUE = {"1", "true", "yes", "on"}


def enabled() -> bool:
    return (os.getenv("FANG_TEXT_FAQ") or "1").strip().lower() in _TRUE


def min_confidence() -> float:
    """Plus exigeant que le modèle audio : une mauvaise réponse en fang coûte plus qu'une reformulation."""
    try:
        return float(os.getenv("TEXT_FAQ_MIN_CONFIDENCE") or "0.75")
    except ValueError:
        return 0.75


def _system(cands: list[dict]) -> str:
    lines = [
        "Tu relies une phrase entendue, transcrite approximativement (fang du Gabon écrit à la française, "
        "avec des mots français), à l'une des questions ci-dessous. Compare les sons, pas l'orthographe : "
        "« Balom mwaniye » ≈ « Ba lôme mwaan ».",
        "Réponds UNIQUEMENT en JSON : {\"faq_id\": \"FQ-000\" ou \"\", \"confidence\": 0.0 à 1.0, \"heard\": \"phrase reconnue\"}.",
        "faq_id vide si rien ne correspond franchement, ou si la phrase est simplement du français ordinaire.",
        "Questions :",
    ]
    for c in cands:
        natives = " | ".join(c.get("questions_fang") or [])
        lines.append(f"- {c['faq_id']} : {c.get('question_fr','')} ; en fang : {natives}")
    return "\n".join(lines)


def choose_faq(transcripts: list[str], language: str = "fang") -> audio_faq.Choice:
    """Choix par le LLM. Lève RuntimeError si aucun fournisseur ne répond."""
    texts = [t.strip() for t in transcripts if t and t.strip()]
    if not texts:
        return audio_faq.Choice("", 0.0, "", engine="llm_text_faq")
    cands = audio_faq.candidates(language)
    if not cands:
        return audio_faq.Choice("", 0.0, "", engine="llm_text_faq")
    user = "Transcriptions de la même phrase :\n" + "\n".join(f"- {t}" for t in texts)
    result = generate_text(_system(cands), user)
    if result is None:
        raise RuntimeError("aucun fournisseur LLM pour le choix de FAQ")
    choice = audio_faq._parse(result.text, {c["faq_id"] for c in cands})
    return audio_faq.Choice(choice.faq_id, choice.confidence, choice.heard or texts[0], engine=f"llm_text_faq:{result.provider}")
