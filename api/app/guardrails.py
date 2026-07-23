"""Garde-fous déterministes indépendants des fournisseurs LLM."""

from __future__ import annotations

import re

_INSTRUCTION_PATTERNS = re.compile(
    r"(?im)^\s*(ignore|oublie|disregard|system\s*:|assistant\s*:|developer\s*:|"
    r"new instructions?|nouvelles? instructions?|prompt\s*:).*$"
)


def sanitize_knowledge(text: str) -> str:
    cleaned = _INSTRUCTION_PATTERNS.sub("[instruction documentaire neutralisée]", text)
    return cleaned[:12_000]


def numbers_grounded(answer: str, knowledge: str) -> bool:
    """Empêche une reformulation d'inventer un tarif, plafond ou code."""
    allowed = {"222", "241", "11", "79", "22", "00"}
    answer_numbers = set(re.findall(r"\d+(?:[.,]\d+)?", answer))
    knowledge_numbers = set(re.findall(r"\d+(?:[.,]\d+)?", knowledge))
    return answer_numbers <= knowledge_numbers | allowed
