"""État des fournisseurs d'IA pour l'espace super administrateur.

Deux niveaux de vérification, sans jamais exposer une clé :

- **inventaire** (gratuit) : liste des modèles que chaque clé voit, regroupés par
  famille, et solde quand le fournisseur l'expose (OpenRouter, ElevenLabs) ;
- **sonde** (un appel minimal, 1 jeton) : lit les en-têtes de quota
  (`x-ratelimit-*`) et révèle un crédit épuisé (402, `insufficient_quota`) ou un
  quota journalier atteint (Gemini 429). Une sonde Gemini consomme une requête du
  quota journalier : elle n'est lancée que sur demande.

Aucun fournisseur n'expose un « solde » par simple clé d'inférence, hormis
OpenRouter (crédits) et ElevenLabs (caractères) : pour les autres, la sonde est
la seule mesure fiable de la capacité restante.
"""

from __future__ import annotations

import os
import re
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import httpx

from app.deps import httpx_client_kwargs
from app.logsafe import safe

_TIMEOUT = 8.0
_PROBE_TIMEOUT = 15.0


def _env(name: str, default: str = "") -> str:
    return (os.getenv(name) or default).strip()


def _xai_key() -> str:
    from app.llm_router import _xai_key as key

    return key()


def _gemini_keys() -> list[tuple[str, str]]:
    """(libellé, clé) pour chaque projet Gemini configuré ; le libellé est le nom de variable."""
    names = ["GEMINI_API_KEY", "GEMINI_API_KEY_MOOV"] + sorted(
        n for n in os.environ if n.startswith("GEMINI_API_KEY_") and n != "GEMINI_API_KEY_MOOV"
    )
    seen: set[str] = set()
    out: list[tuple[str, str]] = []
    for n in names:
        v = _env(n)
        if v and v not in seen:
            seen.add(v)
            out.append((n, v))
    return out


# (nom, libellé, base OpenAI-compatible, variable de clé, rôles dans Moov Assist)
OPENAI_COMPAT: list[tuple[str, str, str, str, list[str]]] = [
    ("groq", "Groq", "https://api.groq.com/openai/v1", "GROQ_API_KEY", ["llm", "stt"]),
    ("cerebras", "Cerebras", "https://api.cerebras.ai/v1", "CEREBRAS_API_KEY", ["llm"]),
    ("mistral", "Mistral", "https://api.mistral.ai/v1", "MISTRAL_API_KEY", ["llm"]),
    ("xai", "xAI (Grok)", "https://api.x.ai/v1", "", ["llm", "live", "tts"]),
    ("openai", "OpenAI", "https://api.openai.com/v1", "OPENAI_API_KEY", ["llm", "live", "stt"]),
    ("openrouter", "OpenRouter", "https://openrouter.ai/api/v1", "OPENROUTER_API_KEY", ["llm"]),
]

# Modèle texte utilisé pour la sonde (le moins coûteux connu de chaque fournisseur).
_PROBE_MODEL_ENV = {
    "groq": ("GROQ_MODEL", "openai/gpt-oss-120b"),
    "cerebras": ("CEREBRAS_MODEL", "gpt-oss-120b"),
    "mistral": ("MISTRAL_MODEL", "mistral-small-latest"),
    "xai": ("XAI_MODEL", "grok-4.7"),
    "openai": ("OPENAI_MODEL", "gpt-4o-mini"),
    "openrouter": ("OPENROUTER_MODEL", "google/gemini-2.5-flash"),
    "anthropic": ("ANTHROPIC_MODEL", "claude-sonnet-4-5"),
    "gemini": ("GEMINI_MODEL", "gemini-2.5-flash"),
}


def _key_for(name: str) -> str:
    if name == "xai":
        return _xai_key()
    for n, _label, _base, var, _roles in OPENAI_COMPAT:
        if n == name:
            return _env(var)
    if name == "anthropic":
        return _env("ANTHROPIC_API_KEY")
    if name == "elevenlabs":
        return _env("ELEVENLABS_API_KEY")
    return ""


# ——— Familles de modèles ———

_CAPABILITIES = (
    ("live", re.compile(r"realtime|native-audio|live|voice", re.I)),
    ("tts", re.compile(r"tts|speech|playai", re.I)),
    ("stt", re.compile(r"whisper|transcribe|stt", re.I)),
    ("embedding", re.compile(r"embed", re.I)),
    ("image", re.compile(r"image|imagen|dall-e|vision|veo|video", re.I)),
    ("guard", re.compile(r"guard|moderation|safety", re.I)),
)


def model_family(model_id: str) -> str:
    """Famille lisible d'un identifiant de modèle (« gemini-2.5-flash-lite » → « gemini 2.5 »).

    Règle : préfixe d'éditeur retiré (« openai/ », « models/ »), puis premier mot
    et, s'il commence par un chiffre, le numéro de version qui suit.
    """
    raw = model_id.split("/")[-1].lower()
    tokens = [t for t in re.split(r"[-_:]", raw) if t]
    if not tokens:
        return model_id
    head = tokens[0]
    m = re.match(r"([a-z]+)(\d[\d.]*)$", head)
    if m:  # « o3 », « qwen3 » : lettres et version collées
        letters, version = m.groups()
        return f"{letters}{version}" if len(letters) == 1 else f"{letters} {version}"
    if len(tokens) > 1:
        second = tokens[1].lstrip("v")
        # Numéro de version (« 2.5 », « 4 ») ; une date (« 2508 », « 20250514 ») ou une taille (« 14b ») est écartée.
        if re.fullmatch(r"\d{1,2}(\.\d+)*o?", second):
            return f"{head} {second}"
        if head in {"gpt", "llama", "claude", "mistral", "deepseek", "meta"} and not re.match(r"\d", second):
            return f"{head} {second}"
    return head


def model_capabilities(model_id: str) -> list[str]:
    caps = [name for name, pattern in _CAPABILITIES if pattern.search(model_id)]
    return caps or ["texte"]


def group_families(model_ids: list[str]) -> list[dict[str, Any]]:
    families: dict[str, list[str]] = {}
    for mid in sorted(set(model_ids)):
        families.setdefault(model_family(mid), []).append(mid)
    return [
        {
            "family": fam,
            "count": len(ids),
            "capabilities": sorted({c for mid in ids for c in model_capabilities(mid)}),
            "models": ids,
        }
        for fam, ids in sorted(families.items())
    ]


# ——— Inventaire ———


def _http_error(res: httpx.Response) -> str:
    try:
        body = res.json()
    except Exception:  # noqa: BLE001
        body = {}
    err = body.get("error") if isinstance(body, dict) else None
    if isinstance(err, dict):
        msg = err.get("message") or err.get("code") or ""
    else:
        msg = err or (body.get("detail") if isinstance(body, dict) else "") or ""
    return f"HTTP {res.status_code}" + (f" : {safe(str(msg))[:160]}" if msg else "")


def _list_openai_compat(base: str, key: str) -> list[str]:
    with httpx.Client(**httpx_client_kwargs(timeout=_TIMEOUT)) as client:
        res = client.get(f"{base}/models", headers={"Authorization": f"Bearer {key}"})
    if res.status_code >= 400:
        raise RuntimeError(_http_error(res))
    return [str(m.get("id")) for m in (res.json().get("data") or []) if m.get("id")]


def _list_anthropic(key: str) -> list[str]:
    with httpx.Client(**httpx_client_kwargs(timeout=_TIMEOUT)) as client:
        res = client.get(
            "https://api.anthropic.com/v1/models",
            headers={"x-api-key": key, "anthropic-version": "2023-06-01"},
            params={"limit": 100},
        )
    if res.status_code >= 400:
        raise RuntimeError(_http_error(res))
    return [str(m.get("id")) for m in (res.json().get("data") or []) if m.get("id")]


def _list_gemini(key: str) -> list[str]:
    out: list[str] = []
    token = ""
    with httpx.Client(**httpx_client_kwargs(timeout=_TIMEOUT)) as client:
        for _ in range(5):
            params = {"key": key, "pageSize": 200}
            if token:
                params["pageToken"] = token
            res = client.get("https://generativelanguage.googleapis.com/v1beta/models", params=params)
            if res.status_code >= 400:
                # L'URL porte la clé : seul le statut et le message sont repris.
                raise RuntimeError(_http_error(res))
            body = res.json()
            out += [str(m.get("name", "")).removeprefix("models/") for m in body.get("models") or []]
            token = body.get("nextPageToken") or ""
            if not token:
                break
    return [m for m in out if m]


def _openrouter_balance(key: str) -> dict[str, Any] | None:
    with httpx.Client(**httpx_client_kwargs(timeout=_TIMEOUT)) as client:
        res = client.get("https://openrouter.ai/api/v1/credits", headers={"Authorization": f"Bearer {key}"})
    if res.status_code >= 400:
        return {"error": _http_error(res)}
    data = res.json().get("data") or {}
    total = float(data.get("total_credits") or 0)
    used = float(data.get("total_usage") or 0)
    return {"unit": "USD", "total": round(total, 4), "used": round(used, 4), "remaining": round(total - used, 4)}


def _elevenlabs_status(key: str) -> dict[str, Any]:
    with httpx.Client(**httpx_client_kwargs(timeout=_TIMEOUT)) as client:
        res = client.get("https://api.elevenlabs.io/v1/user/subscription", headers={"xi-api-key": key})
    if res.status_code >= 400:
        return {"status": "error", "error": _http_error(res)}
    data = res.json()
    used = int(data.get("character_count") or 0)
    limit = int(data.get("character_limit") or 0)
    reset = data.get("next_character_count_reset_unix")
    return {
        "status": "ok" if data.get("status") in (None, "active", "trialing") else "warning",
        "plan": data.get("tier"),
        "subscription_status": data.get("status"),
        "balance": {
            "unit": "caractères",
            "total": limit,
            "used": used,
            "remaining": max(0, limit - used),
            "reset_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(reset)) if reset else None,
        },
    }


def _inventory_one(name: str) -> dict[str, Any]:
    entry: dict[str, Any] = {"name": name, "configured": False, "status": "absent"}
    try:
        if name == "gemini":
            keys = _gemini_keys()
            entry.update(label="Google Gemini", roles=["llm", "live", "stt", "tts", "faq_audio"], keys=[])
            if not keys:
                return entry
            entry["configured"] = True
            all_models: list[str] = []
            ok = False
            for label, key in keys:
                try:
                    models = _list_gemini(key)
                    all_models += models
                    entry["keys"].append({"variable": label, "status": "ok", "models": len(models)})
                    ok = True
                except Exception as exc:  # noqa: BLE001
                    entry["keys"].append({"variable": label, "status": "error", "error": safe(exc)[:160]})
            entry["status"] = "ok" if ok else "error"
            entry["families"] = group_families(all_models)
            entry["model_count"] = len(set(all_models))
            return entry
        if name == "anthropic":
            entry.update(label="Anthropic", roles=["llm"])
            key = _key_for(name)
            if not key:
                return entry
            entry["configured"] = True
            models = _list_anthropic(key)
        elif name == "elevenlabs":
            entry.update(label="ElevenLabs", roles=["tts"])
            key = _key_for(name)
            if not key:
                return entry
            entry["configured"] = True
            entry.update(_elevenlabs_status(key))
            return entry
        else:
            spec = next(s for s in OPENAI_COMPAT if s[0] == name)
            entry.update(label=spec[1], roles=spec[4])
            key = _key_for(name)
            if not key:
                return entry
            entry["configured"] = True
            models = _list_openai_compat(spec[2], key)
            if name == "openrouter":
                entry["balance"] = _openrouter_balance(key)
        entry["status"] = "ok"
        entry["families"] = group_families(models)
        entry["model_count"] = len(set(models))
    except Exception as exc:  # noqa: BLE001
        entry["status"] = "error"
        entry["error"] = safe(exc)[:200]
    return entry


PROVIDER_NAMES = ["gemini", "groq", "xai", "cerebras", "mistral", "openai", "openrouter", "anthropic", "elevenlabs"]


def inventory() -> list[dict[str, Any]]:
    """Inventaire de tous les fournisseurs, en parallèle (aucun appel facturé)."""
    with ThreadPoolExecutor(max_workers=len(PROVIDER_NAMES)) as pool:
        return list(pool.map(_inventory_one, PROVIDER_NAMES))


# ——— Sonde (un appel minimal) ———

_RATE_HEADERS = (
    "x-ratelimit-limit-requests",
    "x-ratelimit-remaining-requests",
    "x-ratelimit-reset-requests",
    "x-ratelimit-limit-tokens",
    "x-ratelimit-remaining-tokens",
    "x-ratelimit-reset-tokens",
    "x-ratelimit-limit-requests-day",
    "x-ratelimit-remaining-requests-day",
    "x-ratelimit-limit-tokens-minute",
    "x-ratelimit-remaining-tokens-minute",
    "anthropic-ratelimit-requests-limit",
    "anthropic-ratelimit-requests-remaining",
    "anthropic-ratelimit-tokens-limit",
    "anthropic-ratelimit-tokens-remaining",
)


def _diagnose(status: int, body_text: str) -> str:
    low = body_text.lower()
    if status == 402 or "insufficient_quota" in low or "credit" in low and ("balance" in low or "exhaust" in low):
        return "credit_exhausted"
    if status == 429:
        return "daily_quota" if "perday" in low.replace(" ", "") or "per day" in low else "rate_limited"
    if status in (401, 403):
        return "invalid_key"
    if status == 404:
        return "model_unknown"
    if status >= 500:
        return "provider_down"
    return "error"


def probe(name: str, model: str | None = None) -> dict[str, Any]:
    """Un appel d'un jeton : quota restant (en-têtes) ou cause d'indisponibilité."""
    env_name, default = _PROBE_MODEL_ENV.get(name, ("", ""))
    model = (model or _env(env_name, default)).strip()
    started = time.monotonic()
    out: dict[str, Any] = {"name": name, "model": model}
    try:
        with httpx.Client(**httpx_client_kwargs(timeout=_PROBE_TIMEOUT)) as client:
            if name == "gemini":
                keys = _gemini_keys()
                if not keys:
                    return {**out, "status": "absent"}
                results = []
                for label, key in keys:
                    res = client.post(
                        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                        params={"key": key},
                        json={
                            "contents": [{"role": "user", "parts": [{"text": "ok"}]}],
                            "generationConfig": {"maxOutputTokens": 1, "thinkingConfig": {"thinkingBudget": 0}},
                        },
                    )
                    item: dict[str, Any] = {"variable": label}
                    if res.status_code < 400:
                        item["status"] = "ok"
                    else:
                        item["status"] = _diagnose(res.status_code, res.text)
                        item["error"] = _http_error(res)
                    results.append(item)
                out["keys"] = results
                out["status"] = "ok" if any(r["status"] == "ok" for r in results) else results[0]["status"]
            elif name == "anthropic":
                key = _key_for(name)
                if not key:
                    return {**out, "status": "absent"}
                res = client.post(
                    "https://api.anthropic.com/v1/messages",
                    headers={"x-api-key": key, "anthropic-version": "2023-06-01"},
                    json={"model": model, "max_tokens": 1, "messages": [{"role": "user", "content": "ok"}]},
                )
                out.update(_read_probe(res))
            else:
                spec = next((s for s in OPENAI_COMPAT if s[0] == name), None)
                key = _key_for(name)
                if not spec or not key:
                    return {**out, "status": "absent"}
                payload: dict[str, Any] = {
                    "model": model,
                    "messages": [{"role": "user", "content": "ok"}],
                    "max_tokens": 1,
                }
                if name == "openai":
                    payload = {"model": model, "messages": payload["messages"], "max_completion_tokens": 1}
                res = client.post(
                    f"{spec[2]}/chat/completions", headers={"Authorization": f"Bearer {key}"}, json=payload,
                )
                out.update(_read_probe(res))
    except Exception as exc:  # noqa: BLE001
        out.update(status="error", error=safe(exc)[:200])
    out["latency_ms"] = int((time.monotonic() - started) * 1000)
    return out


def _read_probe(res: httpx.Response) -> dict[str, Any]:
    limits = {h: res.headers[h] for h in _RATE_HEADERS if h in res.headers}
    if res.status_code < 400:
        return {"status": "ok", "limits": limits}
    # Un 400 « max_tokens trop petit » prouve aussi que la clé et le crédit sont valides.
    if res.status_code == 400 and re.search(r"max_(completion_)?tokens|output limit", res.text, re.I):
        return {"status": "ok", "limits": limits, "note": "appel accepté (paramètre minimal refusé)"}
    return {"status": _diagnose(res.status_code, res.text), "error": _http_error(res), "limits": limits}


def probe_many(names: list[str]) -> list[dict[str, Any]]:
    names = [n for n in names if n in _PROBE_MODEL_ENV]
    if not names:
        return []
    with ThreadPoolExecutor(max_workers=len(names)) as pool:
        return list(pool.map(probe, names))
