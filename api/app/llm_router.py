"""Rotation multi-provider LLM : fournisseur stable par conversation, timeouts courts.

Un même échange garde le même fournisseur (ton, longueur et style constants) ;
la bascule vers le suivant n'a lieu qu'en cas d'échec. La température est basse
et explicite pour chaque fournisseur : l'assistante cite des faits du corpus,
elle n'a rien à inventer.
"""

from __future__ import annotations

import logging
import os

from app import usage
from app.gemini_models import candidate_models, post_generate, primary_key
from app.logsafe import safe
import hashlib
import threading
import time
from collections import OrderedDict
from contextvars import ContextVar
from dataclasses import dataclass

import httpx

from app.deps import httpx_client_kwargs

logger = logging.getLogger(__name__)
_lock = threading.Lock()
_sticky_provider: ContextVar[str | None] = ContextVar("sticky_provider", default=None)
_conversation: ContextVar[str | None] = ContextVar("llm_conversation", default=None)
# Fournisseur retenu par conversation (borné : les plus anciennes sont oubliées).
_BY_CONVERSATION: "OrderedDict[str, str]" = OrderedDict()
_MAX_CONVERSATIONS = 5000
# Fournisseurs en échec ou trop lents, mis en fin de file un moment (nom → échéance).
# Sans cela, une conversation liée à un fournisseur lent l'était à chaque tour (pics
# de 22 à 28 s mesurés le 14 oct. 2026), et un fournisseur sans crédit était réessayé
# à chaque question.
_COOLING: dict[str, float] = {}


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


def llm_temperature() -> float:
    """Température commune à tous les fournisseurs, bornée entre 0 et 0,2 (`LLM_TEMPERATURE`)."""
    try:
        value = float(_env("LLM_TEMPERATURE", "0.1") or "0.1")
    except ValueError:
        value = 0.1
    return max(0.0, min(0.2, value))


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


def _seconds(name: str, default: float) -> float:
    try:
        return max(0.0, float(_env(name, str(default)) or default))
    except ValueError:
        return default


def cooling(name: str) -> bool:
    """Vrai tant que le fournisseur est écarté après un échec ou une réponse trop lente."""
    with _lock:
        until = _COOLING.get(name)
        if until is None:
            return False
        if until <= time.monotonic():
            _COOLING.pop(name, None)
            return False
        return True


def _cool(name: str, reason: str) -> None:
    pause = _seconds("LLM_COOLDOWN_SECONDS", 300.0)
    if pause <= 0:
        return
    with _lock:
        _COOLING[name] = time.monotonic() + pause
    logger.info("LLM %s écarté %.0f s (%s)", name, pause, reason)


def available_providers() -> list[str]:
    return [p.name for p in providers()]


def _remember(conversation: str | None, provider: str) -> None:
    if not conversation:
        return
    with _lock:
        _BY_CONVERSATION[conversation] = provider
        _BY_CONVERSATION.move_to_end(conversation)
        while len(_BY_CONVERSATION) > _MAX_CONVERSATIONS:
            _BY_CONVERSATION.popitem(last=False)


def begin_turn(preferred: str | None = None, *, conversation: str | None = None) -> None:
    """Fixe le fournisseur du tour.

    Ordre : fournisseur demandé, puis celui déjà retenu pour la conversation,
    puis un choix stable dérivé de l'identifiant de conversation (la charge se
    répartit entre conversations sans changer au fil d'un même échange). Sans
    conversation, le premier fournisseur de la rotation configurée.
    """
    _conversation.set(conversation or None)
    specs = providers()
    if not specs:
        _sticky_provider.set(None)
        return
    names = [s.name for s in specs]
    if preferred and preferred in names:
        _sticky_provider.set(preferred)
        _remember(conversation, preferred)
        return
    if conversation:
        with _lock:
            known = _BY_CONVERSATION.get(conversation)
        if known in names:
            _sticky_provider.set(known)
            return
        # Répartition stable entre conversations, parmi les fournisseurs qui répondent.
        candidates = [n for n in names if not cooling(n)] or names
        digest = int(hashlib.sha256(conversation.encode()).hexdigest()[:8], 16)
        pick = candidates[digest % len(candidates)]
        _remember(conversation, pick)
        _sticky_provider.set(pick)
        return
    _sticky_provider.set(names[0])


def end_turn() -> None:
    _sticky_provider.set(None)
    _conversation.set(None)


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
        "temperature": llm_temperature(),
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
        "temperature": llm_temperature(),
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
            "temperature": llm_temperature(),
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
        specs = [s for s in specs if s.name == sticky] + [s for s in specs if s.name != sticky]
    # Les fournisseurs écartés passent en dernier : ils restent un recours, jamais un détour.
    return [s for s in specs if not cooling(s.name)] + [s for s in specs if cooling(s.name)]


def generate_text(system: str, user: str) -> LlmResult | None:
    """Réponse du premier fournisseur qui répond ; trafic de test servi depuis son cache de 24 h."""
    return usage.cached("llm", usage.cache_key("llm", system, user), lambda: _generate_text(system, user))


def _generate_text(system: str, user: str) -> LlmResult | None:
    timeout = float(_env("LLM_TIMEOUT_SECONDS", "12") or "12")
    ordered = _ordered_specs()
    if not ordered:
        return None
    last_err: Exception | None = None
    slow = _seconds("LLM_SLOW_SECONDS", 8.0)
    for spec in ordered:
        started = time.monotonic()
        try:
            if spec.kind == "anthropic":
                text = _call_anthropic(spec, system, user, timeout)
            elif spec.kind == "gemini":
                text = _call_gemini(spec, system, user, timeout)
            else:
                text = _call_openai_compat(spec, system, user, timeout)
            elapsed = time.monotonic() - started
            usage.record("llm", spec.name, ok=bool(text), seconds=elapsed)
            if text and slow and elapsed > slow:
                # Réponse servie, mais trop lente : les tours suivants passent ailleurs.
                _cool(spec.name, f"réponse en {elapsed:.1f} s")
            if text:
                if _sticky_provider.get() != spec.name:
                    # Bascule après échec : le fournisseur qui a répondu devient
                    # celui de la conversation pour les tours suivants.
                    _sticky_provider.set(spec.name)
                    _remember(_conversation.get(), spec.name)
                return LlmResult(text=text, provider=spec.name, model=spec.model)
        except Exception as exc:  # noqa: BLE001
            last_err = exc
            logger.warning("LLM %s failed: %s", spec.name, safe(exc))
            usage.record("llm", spec.name, ok=False, seconds=time.monotonic() - started)
            _cool(spec.name, "échec")
    if last_err:
        logger.error("All LLM providers failed: %s", safe(last_err))
    return None
