"""Rotation multi-provider pour LLM conversationnels (texte)."""

from __future__ import annotations

import logging
import threading
from dataclasses import dataclass
from typing import Any

import requests
from django.conf import settings

logger = logging.getLogger(__name__)

_lock = threading.Lock()
_rr_index = 0


@dataclass
class ProviderSpec:
    name: str
    api_key: str
    model: str
    kind: str  # openai_compat | anthropic | gemini


@dataclass
class LlmResult:
    text: str
    provider: str
    model: str


def _providers() -> list[ProviderSpec]:
    specs: list[ProviderSpec] = []
    mapping = [
        ("groq", settings.GROQ_API_KEY, settings.GROQ_MODEL, "openai_compat"),
        ("cerebras", settings.CEREBRAS_API_KEY, settings.CEREBRAS_MODEL, "openai_compat"),
        ("mistral", settings.MISTRAL_API_KEY, settings.MISTRAL_MODEL, "openai_compat"),
        ("gemini", settings.GEMINI_API_KEY, settings.GEMINI_MODEL, "gemini"),
        ("openrouter", settings.OPENROUTER_API_KEY, settings.OPENROUTER_MODEL, "openai_compat"),
        ("anthropic", settings.ANTHROPIC_API_KEY, settings.ANTHROPIC_MODEL, "anthropic"),
    ]
    by_name = {
        name: ProviderSpec(name, key.strip(), model, kind)
        for name, key, model, kind in mapping
        if key and str(key).strip()
    }

    order = [p.strip().lower() for p in settings.LLM_ROTATION if p.strip()]
    premium = (settings.PREMIUM_LLM_PROVIDER or "").strip().lower()
    if premium and premium in by_name and premium not in order:
        order.insert(0, premium)
    elif premium and premium in by_name:
        order = [premium] + [p for p in order if p != premium]

    ordered: list[ProviderSpec] = []
    for name in order:
        if name in by_name:
            ordered.append(by_name.pop(name))
    ordered.extend(by_name.values())
    return ordered


def available_providers() -> list[str]:
    return [p.name for p in _providers()]


def _openai_base(name: str) -> str:
    return {
        "groq": "https://api.groq.com/openai/v1",
        "cerebras": "https://api.cerebras.ai/v1",
        "mistral": "https://api.mistral.ai/v1",
        "openrouter": "https://openrouter.ai/api/v1",
    }.get(name, "")


def _call_openai_compat(spec: ProviderSpec, system: str, user: str, timeout: float) -> str:
    url = f"{_openai_base(spec.name)}/chat/completions"
    headers = {
        "Authorization": f"Bearer {spec.api_key}",
        "Content-Type": "application/json",
    }
    if spec.name == "openrouter":
        headers["HTTP-Referer"] = "https://moov-africa.ga"
        headers["X-Title"] = "Moov Assist"
    payload = {
        "model": spec.model,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
        "temperature": 0.4,
        "max_tokens": 700,
    }
    res = requests.post(url, headers=headers, json=payload, timeout=timeout)
    res.raise_for_status()
    data = res.json()
    return (data["choices"][0]["message"]["content"] or "").strip()


def _call_anthropic(spec: ProviderSpec, system: str, user: str, timeout: float) -> str:
    url = "https://api.anthropic.com/v1/messages"
    headers = {
        "x-api-key": spec.api_key,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
    }
    payload = {
        "model": spec.model,
        "max_tokens": 700,
        "system": system,
        "messages": [{"role": "user", "content": user}],
    }
    res = requests.post(url, headers=headers, json=payload, timeout=timeout)
    res.raise_for_status()
    data = res.json()
    parts = data.get("content") or []
    texts = [p.get("text", "") for p in parts if p.get("type") == "text"]
    return "\n".join(t for t in texts if t).strip()


def _call_gemini(spec: ProviderSpec, system: str, user: str, timeout: float) -> str:
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{spec.model}:generateContent"
    )
    payload: dict[str, Any] = {
        "system_instruction": {"parts": [{"text": system}]},
        "contents": [{"role": "user", "parts": [{"text": user}]}],
        "generationConfig": {
            "temperature": 0.4,
            "maxOutputTokens": 700,
        },
    }
    res = requests.post(
        url,
        params={"key": spec.api_key},
        headers={"Content-Type": "application/json"},
        json=payload,
        timeout=timeout,
    )
    res.raise_for_status()
    data = res.json()
    candidates = data.get("candidates") or []
    if not candidates:
        raise RuntimeError("Gemini: empty candidates")
    parts = candidates[0].get("content", {}).get("parts") or []
    return "".join(p.get("text", "") for p in parts).strip()


def _invoke(spec: ProviderSpec, system: str, user: str, timeout: float) -> str:
    if spec.kind == "openai_compat":
        return _call_openai_compat(spec, system, user, timeout)
    if spec.kind == "anthropic":
        return _call_anthropic(spec, system, user, timeout)
    if spec.kind == "gemini":
        return _call_gemini(spec, system, user, timeout)
    raise RuntimeError(f"Unknown provider kind: {spec.kind}")


def generate_text(
    *,
    system: str,
    user: str,
    timeout: float | None = None,
) -> LlmResult | None:
    """Essaie les providers en rotation ; bascule sur erreur / rate-limit."""
    providers = _providers()
    if not providers:
        return None

    global _rr_index
    with _lock:
        start = _rr_index % len(providers)
        _rr_index = (start + 1) % len(providers)

    ordered = providers[start:] + providers[:start]
    to = timeout if timeout is not None else settings.LLM_TIMEOUT_SECONDS
    errors: list[str] = []

    for spec in ordered:
        try:
            text = _invoke(spec, system, user, to)
            if text:
                return LlmResult(text=text, provider=spec.name, model=spec.model)
            errors.append(f"{spec.name}: empty response")
        except Exception as exc:  # noqa: BLE001 — failover intentional
            msg = f"{spec.name}: {exc}"
            errors.append(msg)
            logger.warning("LLM failover — %s", msg)

    logger.error("All LLM providers failed: %s", " | ".join(errors))
    return None
