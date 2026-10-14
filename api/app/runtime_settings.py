"""Réglages modifiables à chaud depuis l'espace super administrateur.

Chaque réglage est une variable d'environnement déjà lue dynamiquement par
l'API (`os.getenv` à chaque appel) : la surcharge est écrite dans `os.environ`
et prend effet au tour suivant, sans redémarrage. Les surcharges sont gardées
dans un fichier JSON (`RUNTIME_SETTINGS_PATH`) pour survivre à un rechargement
du processus ; sur Railway, ce fichier disparaît au redéploiement (sauf volume
monté) et l'API reprend alors les variables du service.

Seules les clés de `SETTINGS` sont acceptées, avec des valeurs contrôlées : les
voix proposées sont exclusivement féminines (règle voix n° 4), et aucune clé
d'API ne transite par ce module.
"""

from __future__ import annotations

import json
import logging
import os
import re
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from app.live_realtime import FEMALE_VOICES
from app.voice import FEMALE_PREBUILT_VOICES

logger = logging.getLogger(__name__)

_LOCK = threading.Lock()
_DEFAULT_PATH = Path(__file__).resolve().parents[1] / "data" / "runtime" / "settings.json"
_MODEL_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._/:@-]{0,95}$")
_HISTORY_MAX = 50


@dataclass(frozen=True)
class Setting:
    key: str
    label: str
    group: str
    kind: str  # choice | order | model | number | bool
    default: str
    help: str = ""
    options: tuple[str, ...] = ()
    provider: str = ""  # pour `model` : fournisseur dont l'inventaire propose les modèles
    minimum: float = 0
    maximum: float = 0
    option_labels: dict[str, str] = field(default_factory=dict)


_GEMINI_FEMALE = tuple(sorted(FEMALE_PREBUILT_VOICES))

SETTINGS: tuple[Setting, ...] = (
    # ——— Voix ———
    Setting(
        "VOICE_MODE", "Mode vocal par défaut", "voix", "choice", "live",
        "Live : conversation bidirectionnelle en continu. Tour : transcription Whisper, agent, puis synthèse. "
        "Automatique : Live si une clé Gemini existe, sinon tour.",
        options=("live", "turn", "auto"),
        option_labels={"live": "Live bidirectionnel", "turn": "Tour par tour (Whisper)", "auto": "Automatique"},
    ),
    Setting(
        "LIVE_PROVIDERS", "Fournisseurs du Live, par ordre d'essai", "voix", "order", "gemini,xai,openai",
        "Le premier qui ouvre la session est retenu ; les suivants prennent le relais en cas de coupure.",
        options=("gemini", "xai", "openai"),
        option_labels={"gemini": "Gemini Live", "xai": "Grok (xAI)", "openai": "OpenAI Realtime"},
    ),
    Setting(
        "STT_PROVIDERS", "Transcription (mode tour), par ordre d'essai", "voix", "order", "groq,openai,gemini",
        "Le modèle fang dédié, s'il est configuré, passe toujours en premier.",
        options=("groq", "openai", "gemini"),
        option_labels={"groq": "Whisper (Groq)", "openai": "Whisper (OpenAI)", "gemini": "Gemini audio"},
    ),
    Setting(
        "VOICE_TTS_ENABLED", "Synthèse vocale des réponses", "voix", "bool", "1",
        "Désactivée, le mode tour ne renvoie que du texte. Les fichiers d'OBIANG et de MOUSSAVOU restent servis.",
    ),
    Setting(
        "GEMINI_LIVE_VOICE", "Voix d'Ayem en Live (Gemini)", "voix", "choice", "Aoede",
        "Voix féminines uniquement.", options=_GEMINI_FEMALE,
    ),
    Setting(
        "GEMINI_TTS_VOICE_FR", "Voix préconstruite d'Ayem en mode tour", "voix", "choice", "Aoede",
        "Utilisée quand la voix conçue et le clone ne répondent pas. Voix féminines uniquement.",
        options=_GEMINI_FEMALE,
    ),
    Setting(
        "LIVE_THINKING_BUDGET", "Réflexion du modèle Live", "voix", "choice", "0",
        "Sans réflexion, Ayem répond deux à trois fois plus vite (mesure du 14 oct. 2026 : 2,0 à 2,8 s "
        "contre 4,3 à 7,5 s).",
        options=("0", "256", "1024", "auto"),
        option_labels={"0": "Sans réflexion (le plus réactif)", "256": "Courte", "1024": "Moyenne", "auto": "Réglage du modèle"},
    ),
    Setting(
        "VOICE_TEST_DAILY_BUDGET", "Plafond quotidien des tests de voix (appels payants)", "voix", "number", "200",
        "Au-delà, l'API refuse le trafic des contrôles automatiques jusqu'au lendemain (UTC) : "
        "le quota des clients n'est jamais entamé par les tests.",
        minimum=0, maximum=5000,
    ),
    Setting(
        "XAI_LIVE_VOICE", "Voix d'Ayem en Live (Grok)", "voix", "choice", "Ara",
        "Voix féminines uniquement.", options=tuple(sorted(FEMALE_VOICES["xai"])),
    ),
    Setting(
        "OPENAI_LIVE_VOICE", "Voix d'Ayem en Live (OpenAI)", "voix", "choice", "marin",
        "Voix féminines uniquement.", options=tuple(sorted(FEMALE_VOICES["openai"])),
    ),
    # ——— Modèles de langage ———
    Setting(
        "LLM_ROTATION", "Rotation des modèles de langage", "llm", "order",
        "groq,xai,cerebras,mistral,gemini,openrouter,anthropic,openai",
        "Ordre d'essai ; un fournisseur retiré de la liste n'est plus appelé que s'il est le seul configuré.",
        options=("groq", "xai", "cerebras", "mistral", "gemini", "openrouter", "anthropic", "openai"),
    ),
    Setting(
        "PREMIUM_LLM_PROVIDER", "Fournisseur prioritaire", "llm", "choice", "",
        "Placé en tête de la rotation, quel que soit l'ordre ci-dessus.",
        options=("", "groq", "xai", "cerebras", "mistral", "gemini", "openrouter", "anthropic", "openai"),
        option_labels={"": "Aucun"},
    ),
    Setting(
        "LLM_MAX_OUTPUT_TOKENS", "Budget de réponse (jetons)", "llm", "number", "1200",
        "En deçà de 800, les réponses texte complètes sont tronquées.", minimum=256, maximum=4000,
    ),
    Setting(
        "LLM_TIMEOUT_SECONDS", "Délai maximal par fournisseur (s)", "llm", "number", "12",
        "Au-delà, le fournisseur suivant de la rotation est essayé.", minimum=4, maximum=60,
    ),
    Setting(
        "LLM_SLOW_SECONDS", "Réponse jugée trop lente (s)", "llm", "number", "8",
        "Un fournisseur plus lent est écarté un moment, comme un fournisseur en échec. 0 : jamais.",
        minimum=0, maximum=60,
    ),
    Setting(
        "LLM_COOLDOWN_SECONDS", "Durée d'écart d'un fournisseur (s)", "llm", "number", "300",
        "Temps pendant lequel un fournisseur en échec ou trop lent passe en fin de rotation. 0 : jamais.",
        minimum=0, maximum=3600,
    ),
    # ——— Modèles par fournisseur ———
    Setting("GEMINI_MODEL", "Gemini (texte)", "modeles", "model", "gemini-2.5-flash", provider="gemini"),
    Setting("GROQ_MODEL", "Groq (texte)", "modeles", "model", "openai/gpt-oss-120b", provider="groq"),
    Setting("XAI_MODEL", "Grok (texte)", "modeles", "model", "grok-4.7", provider="xai"),
    Setting("CEREBRAS_MODEL", "Cerebras (texte)", "modeles", "model", "gpt-oss-120b", provider="cerebras"),
    Setting("MISTRAL_MODEL", "Mistral (texte)", "modeles", "model", "mistral-small-latest", provider="mistral"),
    Setting("OPENAI_MODEL", "OpenAI (texte)", "modeles", "model", "gpt-4o-mini", provider="openai"),
    Setting("OPENROUTER_MODEL", "OpenRouter (texte)", "modeles", "model", "google/gemini-2.5-flash", provider="openrouter"),
    Setting("ANTHROPIC_MODEL", "Anthropic (texte)", "modeles", "model", "claude-sonnet-4-5", provider="anthropic"),
    Setting(
        "GEMINI_LIVE_MODEL", "Gemini Live", "modeles", "model",
        "gemini-2.5-flash-native-audio-preview-12-2025", provider="gemini",
    ),
    Setting("XAI_LIVE_MODEL", "Grok Live", "modeles", "model", "", provider="xai"),
    Setting("OPENAI_LIVE_MODEL", "OpenAI Realtime", "modeles", "model", "gpt-realtime-2.1", provider="openai"),
    Setting("GROQ_STT_MODEL", "Whisper (Groq)", "modeles", "model", "whisper-large-v3-turbo", provider="groq"),
    Setting("OPENAI_STT_MODEL", "Whisper (OpenAI)", "modeles", "model", "whisper-1", provider="openai"),
    Setting("GEMINI_STT_MODEL", "Transcription Gemini", "modeles", "model", "gemini-2.5-flash", provider="gemini"),
    Setting(
        "GEMINI_TTS_MODEL", "Synthèse Gemini", "modeles", "model", "gemini-2.5-flash-preview-tts", provider="gemini",
    ),
    Setting(
        "GEMINI_AUDIO_FAQ_MODEL", "Choix de FAQ sur l'audio (Gemini)", "modeles", "model", "gemini-2.5-flash",
        provider="gemini",
    ),
)

_BY_KEY = {s.key: s for s in SETTINGS}
# Valeurs de l'environnement au démarrage, pour revenir en arrière.
_BASELINE: dict[str, str | None] = {}
_STATE: dict[str, Any] = {"overrides": {}, "history": []}


def _path() -> Path:
    raw = (os.getenv("RUNTIME_SETTINGS_PATH") or "").strip()
    return Path(raw) if raw else _DEFAULT_PATH


def _save() -> None:
    path = _path()
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(_STATE, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(path)
    except OSError as exc:
        # Système de fichiers en lecture seule : la surcharge vaut jusqu'au redémarrage.
        logger.warning("Réglages : écriture impossible (%s), surcharge en mémoire seulement", exc)


def load() -> None:
    """Capture l'environnement de départ puis applique les surcharges enregistrées."""
    with _LOCK:
        for s in SETTINGS:
            _BASELINE.setdefault(s.key, os.environ.get(s.key))
        try:
            data = json.loads(_path().read_text(encoding="utf-8"))
        except (OSError, ValueError):
            data = {}
        overrides = {k: str(v) for k, v in (data.get("overrides") or {}).items() if k in _BY_KEY}
        _STATE["overrides"] = {}
        _STATE["history"] = list(data.get("history") or [])[-_HISTORY_MAX:]
        for key, value in overrides.items():
            try:
                _STATE["overrides"][key] = _validate(_BY_KEY[key], value)
                os.environ[key] = _STATE["overrides"][key]
            except ValueError as exc:
                logger.warning("Réglage %s ignoré : %s", key, exc)
        if _STATE["overrides"]:
            logger.info("Réglages super administrateur appliqués : %s", ", ".join(sorted(_STATE["overrides"])))


def _validate(setting: Setting, raw: Any) -> str:
    value = str(raw if raw is not None else "").strip()
    if setting.kind == "choice":
        if value not in setting.options:
            raise ValueError(f"valeur non autorisée pour {setting.label}")
        return value
    if setting.kind == "bool":
        if value.lower() in {"1", "true", "oui", "on"}:
            return "1"
        if value.lower() in {"0", "false", "non", "off"}:
            return "0"
        raise ValueError(f"{setting.label} : oui ou non attendu")
    if setting.kind == "number":
        try:
            number = float(value)
        except ValueError as exc:
            raise ValueError(f"{setting.label} : nombre attendu") from exc
        if not setting.minimum <= number <= setting.maximum:
            raise ValueError(f"{setting.label} : entre {setting.minimum:g} et {setting.maximum:g}")
        return str(int(number)) if number.is_integer() else str(number)
    if setting.kind == "order":
        items = [v.strip().lower() for v in value.split(",") if v.strip()]
        if not items:
            raise ValueError(f"{setting.label} : au moins un fournisseur")
        unknown = [v for v in items if v not in setting.options]
        if unknown or len(set(items)) != len(items):
            raise ValueError(f"{setting.label} : fournisseurs inconnus ou en double")
        return ",".join(items)
    if setting.kind == "model":
        if not value:
            return ""
        if not _MODEL_RE.match(value):
            raise ValueError(f"{setting.label} : identifiant de modèle invalide")
        return value
    raise ValueError("type de réglage inconnu")


def current(key: str) -> str:
    s = _BY_KEY[key]
    return (os.getenv(key) or "").strip() or s.default


def describe() -> list[dict[str, Any]]:
    out = []
    for s in SETTINGS:
        baseline = (_BASELINE.get(s.key) or "").strip()
        out.append(
            {
                "key": s.key,
                "label": s.label,
                "group": s.group,
                "kind": s.kind,
                "help": s.help,
                "options": [{"value": o, "label": s.option_labels.get(o, o)} for o in s.options],
                "provider": s.provider,
                "min": s.minimum if s.kind == "number" else None,
                "max": s.maximum if s.kind == "number" else None,
                "value": current(s.key),
                # Valeur du service (Railway ou .env) et défaut du code, pour savoir ce que « Rétablir » rendra.
                "baseline": baseline or s.default,
                "overridden": s.key in _STATE["overrides"],
            }
        )
    return out


def history() -> list[dict[str, Any]]:
    return list(reversed(_STATE["history"]))


def update(changes: dict[str, Any], actor: str = "") -> list[str]:
    """Valide puis applique toutes les modifications, ou aucune. `None` rétablit la valeur du service."""
    validated: dict[str, str | None] = {}
    for key, raw in changes.items():
        setting = _BY_KEY.get(key)
        if not setting:
            raise ValueError(f"réglage inconnu : {key}")
        validated[key] = None if raw is None else _validate(setting, raw)
    applied: list[str] = []
    with _LOCK:
        for key, value in validated.items():
            before = current(key)
            if value is None:
                _STATE["overrides"].pop(key, None)
                base = _BASELINE.get(key)
                if base is None:
                    os.environ.pop(key, None)
                else:
                    os.environ[key] = base
            else:
                _STATE["overrides"][key] = value
                os.environ[key] = value
            after = current(key)
            if before != after or value is None:
                applied.append(key)
                _STATE["history"].append(
                    {
                        "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                        "key": key,
                        "from": before,
                        "to": after,
                        "reset": value is None,
                        "actor": actor,
                    }
                )
        _STATE["history"] = _STATE["history"][-_HISTORY_MAX:]
        _save()
    if applied:
        logger.info("Réglages modifiés par le super administrateur : %s", ", ".join(applied))
    return applied


def clear_cooldowns() -> dict[str, int]:
    """Lève les pauses posées après un échec (fournisseurs Live, voix, transcription)."""
    from app import live_realtime, voice

    live = len(live_realtime._COOLDOWN)
    voices = len(voice._VOICE_COOLDOWN)
    live_realtime._COOLDOWN.clear()
    voice._VOICE_COOLDOWN.clear()
    return {"live": live, "voice": voices}


def cooldowns() -> dict[str, list[str]]:
    from app import live_realtime, voice

    now = time.monotonic()
    return {
        "live": sorted(n for n, t in live_realtime._COOLDOWN.items() if t > now),
        "voice": sorted(n for n, t in voice._VOICE_COOLDOWN.items() if t > now),
    }
