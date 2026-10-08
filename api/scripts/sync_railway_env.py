#!/usr/bin/env python3
"""Charge les clés LLM depuis le .env monorepo et les pousse vers Railway (sans les afficher)."""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

KEYS = [
    "GROQ_API_KEY",
    "GROQ_MODEL",
    "CEREBRAS_API_KEY",
    "CEREBRAS_MODEL",
    "MISTRAL_API_KEY",
    "MISTRAL_MODEL",
    "GEMINI_API_KEY",
    "GEMINI_MODEL",
    "OPENROUTER_API_KEY",
    "OPENROUTER_MODEL",
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_MODEL",
    "OPENAI_API_KEY",
    "OPENAI_MODEL",
    "LLM_ROTATION",
    "PREMIUM_LLM_PROVIDER",
    "LLM_TIMEOUT_SECONDS",
    "VOICE_MODE",
    "GROQ_STT_MODEL",
    "GEMINI_TTS_MODEL",
    "GEMINI_LIVE_MODEL",
    "VOICE_TTS_ENABLED",
    "FANG_STT_MODEL",
    "FANG_STT_URL",
    # Bascules de clés et de modèles (7 oct. 2026) : chaque projet Google a son quota.
    "GEMINI_API_KEY_MOOV",
    "GEMINI_STT_MODEL",
    "GEMINI_STT_MODELS",
    "GEMINI_AUDIO_FAQ_MODEL",
    "GEMINI_AUDIO_FAQ_MODELS",
    "GEMINI_TTS_MODELS",
    "GEMINI_TTS_VOICE_ID",
    "GEMINI_TTS_VOICE_ID_EN",
    "GEMINI_TTS_CUSTOM_MODEL",
    "XAI_API_KEY",
    "XAI_GROK_API_MOOV",
    "XAI_MODEL",
    "FANG_AUDIO_FAQ",
    "FANG_TEXT_FAQ",
    "AUDIO_FAQ_MIN_CONFIDENCE",
    "TEXT_FAQ_MIN_CONFIDENCE",
    "STT_TIMEOUT_SECONDS",
]

# Worker téléphonie (service Railway « telephony ») : sous-ensemble + LiveKit.
TELEPHONY_KEYS = [
    "LIVEKIT_URL",
    "LIVEKIT_API_KEY",
    "LIVEKIT_API_SECRET",
    "LIVEKIT_AGENT_NAME",
    "TELEPHONY_LANGUAGE",
    "TELEPHONY_DEMO_USER_ID",
    "GEMINI_API_KEY",
    "GEMINI_LIVE_MODEL",
    "GEMINI_LIVE_VOICE",
    "GEMINI_LIVE_VOICE_EN",
    "SOCLE_API_URL",
    "SOCLE_SERVICE_KEY",
]


def load_dotenv(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    if not path.is_file():
        return out
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, val = line.partition("=")
        key = key.strip()
        val = val.strip().strip('"').strip("'")
        if key:
            out[key] = val
    return out


def main() -> int:
    # `--service telephony` : pousse TELEPHONY_KEYS vers le worker LiveKit.
    service = ""
    if "--service" in sys.argv:
        service = sys.argv[sys.argv.index("--service") + 1]
    keys = TELEPHONY_KEYS if service == "telephony" else KEYS
    api_dir = Path(__file__).resolve().parents[1]
    root = api_dir.parent
    env: dict[str, str] = {}
    env.update(load_dotenv(root / ".env"))
    env.update(load_dotenv(api_dir / ".env"))

    cors = "" if service == "telephony" else (os.environ.get("CORS_ORIGINS") or env.get("CORS_ORIGINS") or "")
    pairs: list[str] = []
    for key in keys:
        val = env.get(key, "").strip()
        if val:
            pairs.append(f"{key}={val}")
    if cors:
        pairs.append(f"CORS_ORIGINS={cors}")

    if not pairs:
        print("Aucune variable à synchroniser (vérifiez le .env monorepo).", file=sys.stderr)
        return 1

    cmd = ["railway", "variables", "set", *pairs, "--skip-deploys"]
    if service:
        cmd += ["--service", service]
    result = subprocess.run(cmd, cwd=api_dir)
    print(f"Synchronisé {len(pairs)} variable(s) Railway (valeurs non affichées).")
    return result.returncode


if __name__ == "__main__":
    raise SystemExit(main())
