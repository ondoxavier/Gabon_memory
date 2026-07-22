"""Recherche type RAG sur la base de connaissances Moov Africa (lexical enrichi)."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

from assistant.models import KnowledgeDocument

# Synonymes / alias métier Gabon Telecom — Moov Africa (FR + EN).
_SYNONYMS: dict[str, set[str]] = {
    "moov": {"moov", "africa", "gabon", "telecom", "gt"},
    "money": {"money", "argent", "mobile", "paiement", "transfer", "transfert", "555"},
    "forfait": {"forfait", "forfaits", "offre", "offres", "plan", "plans", "bundle", "liberte"},
    "liberte": {"liberte", "heures", "appel", "appels", "minutes"},
    "contact": {"contact", "service", "client", "clients", "assistance", "aide", "support", "222"},
    "agence": {"agence", "agences", "boutique", "boutiques", "couverture", "reseau"},
    "internet": {"internet", "data", "4g", "fibre", "ftth", "adsl", "wifi"},
    "recharge": {"recharge", "credit", "solde", "ussd", "222", "555"},
    "facture": {"facture", "factures", "efacture", "bill"},
}


def _normalize(text: str) -> str:
    text = unicodedata.normalize("NFKD", text or "")
    text = "".join(c for c in text if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9\s]", " ", text.lower())


def _tokens(text: str) -> set[str]:
    stop = {
        "le", "la", "les", "un", "une", "des", "de", "du", "et", "ou", "a", "à",
        "en", "au", "aux", "pour", "par", "sur", "avec", "dans", "je", "tu",
        "il", "elle", "nous", "vous", "ils", "elles", "mon", "ma", "mes",
        "the", "an", "and", "or", "to", "of", "in", "on", "for", "is",
        "are", "my", "your", "me", "i", "how", "what", "where", "do", "can",
        "quoi", "comment", "quel", "quelle", "quels", "quelles", "cest", "est",
        "pas", "plus", "tres", "donc", "alors", "bien", "fait", "veux", "voudrais",
        "dire", "savoir", "donne", "donner", "parle", "parler", "dis",
    }
    return {t for t in _normalize(text).split() if len(t) > 2 and t not in stop}


def _expand_tokens(tokens: set[str]) -> set[str]:
    """Ajoute synonymes + racines courtes pour mieux matcher la FAQ."""
    out = set(tokens)
    for t in list(tokens):
        for key, syns in _SYNONYMS.items():
            if t == key or t in syns or t.startswith(key[:4]):
                out |= syns
                out.add(key)
        # préfixe 4+ chars (ex. forfait ↔ forfaits)
        if len(t) >= 4:
            out.add(t[:4])
    return out


def _partial_overlap(q: set[str], d: set[str]) -> float:
    """Score soft : token requête contenu dans un token document (ou inverse)."""
    if not q or not d:
        return 0.0
    hits = 0.0
    for qt in q:
        if qt in d:
            hits += 1.0
            continue
        for dt in d:
            if len(qt) >= 4 and (qt in dt or dt in qt):
                hits += 0.55
                break
    return hits / max(len(q), 1)


@dataclass
class Hit:
    document: KnowledgeDocument
    score: float


def search_knowledge(query: str, language: str = "fr", limit: int = 5) -> list[Hit]:
    q_raw = _tokens(query)
    if not q_raw:
        return []
    q_tokens = _expand_tokens(q_raw)
    norm_q = _normalize(query)

    docs = KnowledgeDocument.objects.filter(is_active=True)
    hits: list[Hit] = []
    for doc in docs:
        hay = f"{doc.title} {doc.content} {doc.content_en} {doc.tags}"
        norm_hay = _normalize(hay)
        d_tokens = _expand_tokens(_tokens(hay))
        if not d_tokens:
            continue

        overlap = q_tokens & d_tokens
        soft = _partial_overlap(q_raw, _tokens(hay))
        score = 0.0

        if overlap:
            score = len(overlap) / max(len(q_tokens), 1)
            score += 0.25 * soft
        elif soft >= 0.25:
            score = 0.2 + 0.35 * soft
        elif norm_q and norm_q in norm_hay:
            score = 0.4
        else:
            # mots individuels en sous-chaîne
            sub = sum(1 for t in q_raw if len(t) >= 4 and t in norm_hay)
            if sub:
                score = 0.12 * sub
            else:
                continue

        # Bonus titre / tags
        title_tokens = _expand_tokens(_tokens(doc.title))
        tag_tokens = _expand_tokens(_tokens(doc.tags))
        score += 0.35 * len(q_raw & title_tokens) / max(len(q_raw), 1)
        score += 0.2 * len(q_tokens & tag_tokens) / max(len(q_tokens), 1)

        if language == "en" and doc.content_en:
            score += 0.05

        hits.append(Hit(document=doc, score=score))

    hits.sort(key=lambda h: h.score, reverse=True)
    # Seuil bas : mieux récupérer pour le LLM que de renvoyer zéro contexte.
    return [h for h in hits if h.score >= 0.08][:limit]


def answer_from_hits(hits: list[Hit], language: str) -> str | None:
    if not hits:
        return None
    best = hits[0].document
    if language == "en" and best.content_en:
        return best.content_en.strip()
    return best.content.strip()
