"""Choix direct de la FAQ par le modèle audio (speech-to-speech sans transcription).

Pour une question vocale en fang, le modèle audio reçoit l'enregistrement et la
liste des questions du corpus (formes natives et question française), et renvoie
l'identifiant de la FAQ qui correspond, avec une confiance, ou « none ». Aucune
transcription écrite n'est nécessaire : l'appariement se fait dans le modèle.
La réponse servie reste la réponse validée de la FAQ (texte natif, WAV cabine).

Réglages :
- `FANG_AUDIO_FAQ=0` désactive le choix direct (retour transcription → recherche) ;
- `AUDIO_FAQ_MIN_CONFIDENCE` (défaut 0.6) : sous ce seuil, repli sur la transcription ;
- `GEMINI_AUDIO_FAQ_MODEL` (défaut gemini-2.5-flash).
"""

from __future__ import annotations

import base64
import json
import os
import re
import time
from dataclasses import dataclass

import httpx

from app.deps import httpx_client_kwargs
from app.gemini_models import candidate_models, should_switch_model

_TRUE = {"1", "true", "yes", "on"}
_ID = re.compile(r"\bFQ-\d{3}\b")


def enabled() -> bool:
    return (os.getenv("FANG_AUDIO_FAQ") or "1").strip().lower() in _TRUE and bool(
        (os.getenv("GEMINI_API_KEY") or "").strip()
    )


def min_confidence() -> float:
    try:
        return float(os.getenv("AUDIO_FAQ_MIN_CONFIDENCE") or "0.6")
    except ValueError:
        return 0.6


@dataclass(frozen=True)
class Choice:
    faq_id: str  # "" si aucune FAQ retenue
    confidence: float
    heard: str  # ce que le modèle dit avoir entendu (indicatif, affiché comme transcript)
    engine: str = "gemini_audio_faq"

    @property
    def confident(self) -> bool:
        return bool(self.faq_id) and self.confidence >= min_confidence()


def candidates(language: str = "fang") -> list[dict]:
    """FAQ servables : identifiant, questions natives, question française."""
    from app import fang_search
    from app.knowledge import DOCS

    index = fang_search.index_for(DOCS)
    titles = {d.doc_id: d.title for d in DOCS if d.source_type == "faq_lexicon"}
    out: list[dict] = []
    for faq_id, surfaces in index.surfaces.items():
        title = titles.get(faq_id, "")
        native = [s for s in surfaces if s != title][:4]
        out.append({"faq_id": faq_id, "question_fr": title, "questions_fang": native})
    return out


def _instruction(cands: list[dict]) -> str:
    lines = []
    for c in cands:
        natives = " | ".join(c["questions_fang"]) or "—"
        lines.append(f"{c['faq_id']} · {c['question_fr']} · fang : {natives}")
    return (
        "Tu écoutes une question posée en fang du Gabon (variété ntumu), parfois mêlée de "
        "mots français (Moov Money, Pass Data, Canal+, SEEG, codes *555#, montants). "
        "Choisis, parmi les questions fréquentes ci-dessous, celle que l'audio pose. "
        "Les formes fang listées sont des variantes de référence : l'audio peut être formulé "
        "autrement, mais doit porter sur le même sujet.\n\n"
        + "\n".join(lines)
        + "\n\nRéponds uniquement en JSON : "
        '{"faq_id": "FQ-000" ou "none", "confidence": nombre entre 0 et 1, '
        '"heard": "ce que tu as entendu, en orthographe pratique"}. '
        "Mets \"none\" si l'audio ne correspond clairement à aucune question, s'il est vide "
        "ou s'il s'agit d'une simple salutation ou d'un remerciement."
    )


def _parse(text: str, allowed: set[str]) -> Choice:
    raw = (text or "").strip()
    raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw)
    data: dict = {}
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        m = _ID.search(raw)
        if m and m.group(0) in allowed:
            return Choice(m.group(0), 0.5, "")
        return Choice("", 0.0, "")
    if not isinstance(data, dict):
        return Choice("", 0.0, "")
    fid = str(data.get("faq_id") or "").strip().upper()
    try:
        conf = max(0.0, min(1.0, float(data.get("confidence") or 0)))
    except (TypeError, ValueError):
        conf = 0.0
    heard = " ".join(str(data.get("heard") or "").split())
    if fid not in allowed:
        return Choice("", 0.0 if fid in {"", "NONE"} else conf, heard)
    return Choice(fid, conf, heard)


def choose_faq(audio_bytes: bytes, mime: str = "audio/wav", language: str = "fang") -> Choice:
    """Appel au modèle audio. Lève RuntimeError si le service est indisponible."""
    key = (os.getenv("GEMINI_API_KEY") or "").strip()
    if not key:
        raise RuntimeError("GEMINI_API_KEY requis pour le choix direct de FAQ")
    cands = candidates(language)
    if not cands:
        return Choice("", 0.0, "")
    payload = {
        "contents": [
            {
                "parts": [
                    {"text": _instruction(cands)},
                    {"inline_data": {"mime_type": mime, "data": base64.b64encode(audio_bytes).decode("ascii")}},
                ]
            }
        ],
        "generationConfig": {"temperature": 0, "responseMimeType": "application/json"},
    }
    data: dict = {}
    last_error = "aucun modèle"
    for model in candidate_models("GEMINI_AUDIO_FAQ_MODEL", "GEMINI_AUDIO_FAQ_MODELS", "gemini-2.5-flash"):
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        switched = False
        for attempt, pause in enumerate((0.0, 4.0, 10.0), start=1):
            if pause:
                time.sleep(pause)
            try:
                with httpx.Client(**httpx_client_kwargs(timeout=40.0)) as client:
                    res = client.post(url, params={"key": key}, json=payload)
            except httpx.HTTPError as exc:
                # Modèle trop lent ou injoignable : le suivant, sans attendre trois fois.
                last_error = f"{model}: {type(exc).__name__}"
                switched = True
                break
            try:
                body = res.json() if isinstance(res.json(), dict) else {}
            except Exception:  # noqa: BLE001  (corps non JSON, ou réponse simulée)
                body = {}
            if should_switch_model(res.status_code, body):
                last_error = f"{model}: HTTP {res.status_code} (quota journalier ou modèle retiré)"
                switched = True
                break
            if res.status_code in (429, 503) and attempt < 3:
                continue  # quota par minute ou service surchargé : réessayer après une pause
            if res.status_code >= 400:
                raise RuntimeError(f"Gemini audio FAQ HTTP {res.status_code}")  # jamais l'URL (clé)
            data = body
            break
        if data:
            break
        if not switched:
            raise RuntimeError(f"Gemini audio FAQ indisponible ({model})")
    if not data:
        raise RuntimeError(f"Gemini audio FAQ indisponible : {last_error}")
    parts = (((data.get("candidates") or [{}])[0].get("content") or {}).get("parts") or [])
    text = " ".join(str(p.get("text") or "") for p in parts)
    return _parse(text, {c["faq_id"] for c in cands})


def question_for(faq_id: str, language: str = "fang") -> str:
    """Question native de référence d'une FAQ (énoncé rejoué dans la chaîne de réponse)."""
    for c in candidates(language):
        if c["faq_id"] == faq_id:
            return (c["questions_fang"] or [c["question_fr"]])[0]
    return ""
