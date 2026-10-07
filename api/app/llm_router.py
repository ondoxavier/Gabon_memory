"""Rotation multi-provider LLM — sticky par tour, timeouts courts, async-ready."""

from __future__ import annotations

import logging
import os

from app.gemini_models import candidate_models, post_generate, primary_key
from app.logsafe import safe
import threading
from contextvars import ContextVar
from dataclasses import dataclass

import httpx

from app.deps import httpx_client_kwargs

logger = logging.getLogger(__name__)
_lock = threading.Lock()
_rr = 0
_sticky_provider: ContextVar[str | None] = ContextVar("sticky_provider", default=None)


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


def max_output_tokens() -> int:
    """Budget de réponse. 500 tronquait les réponses complètes (texte) ;
    sur Gemini 2.5 la « réflexion » consommait en plus ce même budget."""
    try:
        return max(256, int(_env("LLM_MAX_OUTPUT_TOKENS", "1200") or "1200"))
    except ValueError:
        return 1200


def _env(name: str, default: str = "") -> str:
    return (os.getenv(name) or default).strip()


def _xai_key() -> str:
    for name in ["XAI_API_KEY", "XAI_GROK_API_MOOV", *sorted(n for n in os.environ if n.startswith("XAI_GROK_API_"))]:
        value = _env(name)
        if value:
            return value
    return ""


def providers() -> list[ProviderSpec]:
    mapping = [
        ("groq", _env("GROQ_API_KEY"), _env("GROQ_MODEL", "openai/gpt-oss-120b"), "openai_compat"),
        # xAI (Grok) : clé `XAI_API_KEY`, ou `XAI_GROK_API_MOOV` / toute `XAI_GROK_API_*` posée par l'équipe.
        ("xai", _xai_key(), _env("XAI_MODEL", "grok-4.7"), "openai_compat"),
        ("cerebras", _env("CEREBRAS_API_KEY"), _env("CEREBRAS_MODEL", "gpt-oss-120b"), "openai_compat"),
        ("mistral", _env("MISTRAL_API_KEY"), _env("MISTRAL_MODEL", "mistral-small-latest"), "openai_compat"),
        ("gemini", primary_key(), _env("GEMINI_MODEL", "gemini-2.5-flash"), "gemini"),
        ("openrouter", _env("OPENROUTER_API_KEY"), _env("OPENROUTER_MODEL", "google/gemini-2.5-flash"), "openai_compat"),
        ("anthropic", _env("ANTHROPIC_API_KEY"), _env("ANTHROPIC_MODEL", "claude-sonnet-4-5"), "anthropic"),
        ("openai", _env("OPENAI_API_KEY"), _env("OPENAI_MODEL", "gpt-4o-mini"), "openai_compat"),
    ]
    by_name = {n: ProviderSpec(n, k, m, kind) for n, k, m, kind in mapping if k}
    order = [
        p.strip().lower()
        for p in _env(
            "LLM_ROTATION",
            "groq,xai,cerebras,mistral,gemini,openrouter,anthropic,openai",
        ).split(",")
        if p.strip()
    ]
    premium = _env("PREMIUM_LLM_PROVIDER").lower()
    if premium and premium in by_name:
        order = [premium] + [p for p in order if p != premium]
    ordered: list[ProviderSpec] = []
    for name in order:
        if name in by_name:
            ordered.append(by_name.pop(name))
    ordered.extend(by_name.values())
    return ordered


def available_providers() -> list[str]:
    return [p.name for p in providers()]


def begin_turn(preferred: str | None = None) -> None:
    specs = providers()
    if not specs:
        _sticky_provider.set(None)
        return
    if preferred and any(s.name == preferred for s in specs):
        _sticky_provider.set(preferred)
        return
    global _rr
    with _lock:
        pick = specs[_rr % len(specs)].name
        _rr += 1
    _sticky_provider.set(pick)


def end_turn() -> None:
    _sticky_provider.set(None)


def _openai_base(name: str) -> str:
    return {
        "groq": "https://api.groq.com/openai/v1",
        "cerebras": "https://api.cerebras.ai/v1",
        "mistral": "https://api.mistral.ai/v1",
        "openrouter": "https://openrouter.ai/api/v1",
        "openai": "https://api.openai.com/v1",
        "xai": "https://api.x.ai/v1",
    }.get(name, "")


def _call_openai_compat(spec: ProviderSpec, system: str, user: str, timeout: float) -> str:
    url = f"{_openai_base(spec.name)}/chat/completions"
    headers = {"Authorization": f"Bearer {spec.api_key}", "Content-Type": "application/json"}
    if spec.name == "openrouter":
        headers["HTTP-Referer"] = "https://moov-africa.ga"
        headers["X-Title"] = "Moov Assist"
    payload = {
        "model": spec.model,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
        "temperature": 0.25,
        "max_tokens": max_output_tokens(),
    }
    with httpx.Client(**httpx_client_kwargs(timeout=timeout)) as client:
        res = client.post(url, headers=headers, json=payload)
        res.raise_for_status()
        return (res.json()["choices"][0]["message"]["content"] or "").strip()


def _call_anthropic(spec: ProviderSpec, system: str, user: str, timeout: float) -> str:
    url = "https://api.anthropic.com/v1/messages"
    headers = {
        "x-api-key": spec.api_key,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
    }
    payload = {
        "model": spec.model,
        "max_tokens": max_output_tokens(),
        "system": system,
        "messages": [{"role": "user", "content": user}],
    }
    with httpx.Client(**httpx_client_kwargs(timeout=timeout)) as client:
        res = client.post(url, headers=headers, json=payload)
        res.raise_for_status()
        parts = res.json().get("content") or []
        return "\n".join(p.get("text", "") for p in parts if p.get("type") == "text").strip()


def _call_gemini(spec: ProviderSpec, system: str, user: str, timeout: float) -> str:
    """Gemini avec bascule de clé puis de modèle (`post_generate`) : quand le projet
    d'une clé ne connaît pas le modèle configuré (404) ou a épuisé son quota du
    jour, la clé suivante puis le modèle suivant prennent le relais."""
    payload = {
        "systemInstruction": {"parts": [{"text": system}]},
        "contents": [{"role": "user", "parts": [{"text": user}]}],
        "generationConfig": {
            "temperature": 0.25,
            "maxOutputTokens": max_output_tokens(),
            # Gemini 2.5 : la réflexion interne est décomptée du budget de sortie
            # et laissait des réponses coupées en pleine phrase.
            "thinkingConfig": {"thinkingBudget": 0},
        },
    }
    data, _model, _key = post_generate(
        candidate_models("GEMINI_MODEL", "GEMINI_MODELS", spec.model), payload, timeout=timeout, label="LLM gemini",
    )
    parts = ((data.get("candidates") or [{}])[0].get("content") or {}).get("parts") or []
    return "".join(p.get("text", "") for p in parts).strip()


def _ordered_specs() -> list[ProviderSpec]:
    specs = providers()
    if not specs:
        return []
    sticky = _sticky_provider.get()
    if sticky:
        primary = [s for s in specs if s.name == sticky]
        rest = [s for s in specs if s.name != sticky]
        return primary + rest
    return specs


def generate_text(system: str, user: str) -> LlmResult | None:
    timeout = float(_env("LLM_TIMEOUT_SECONDS", "12") or "12")
    ordered = _ordered_specs()
    if not ordered:
        return None
    last_err: Exception | None = None
    for spec in ordered:
        try:
            if spec.kind == "anthropic":
                text = _call_anthropic(spec, system, user, timeout)
            elif spec.kind == "gemini":
                text = _call_gemini(spec, system, user, timeout)
            else:
                text = _call_openai_compat(spec, system, user, timeout)
            if text:
                if not _sticky_provider.get():
                    _sticky_provider.set(spec.name)
                return LlmResult(text=text, provider=spec.name, model=spec.model)
        except Exception as exc:  # noqa: BLE001
            last_err = exc
            logger.warning("LLM %s failed: %s", spec.name, safe(exc))
    if last_err:
        logger.error("All LLM providers failed: %s", safe(last_err))
    return None
