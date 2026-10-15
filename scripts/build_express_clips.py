#!/usr/bin/env python3
"""Phrases enregistrées et signaux de la fenêtre Ayem (application Android et PWA).

La fenêtre Ayem, ouverte hors de l'application, annonce chaque étape par un court
signal et une phrase d'Ayem. Ces phrases sont enregistrées une fois avec la voix
d'Ayem (voix conçue « Ayem Gabon », sinon le clone ou la voix préconstruite
féminine guidée : règle voix 4), puis livrées avec l'application : aucune synthèse
locale, aucun quota consommé à l'usage.

Source unique des textes : `VOICE_CLIPS` dans `mobile/src/express/flow.ts`.
Sorties (WAV PCM mono) :
  - mobile/assets/express/<nom>.wav et clips.json (textes et voix utilisées) ;
  - web/public/audio/express/<nom>.wav (PWA).

Usage, depuis la racine :
  api/.venv/bin/python scripts/build_express_clips.py            # voix locale (clés de .env)
  ASSISTANT_API_KEY=… api/.venv/bin/python scripts/build_express_clips.py \
      --api https://api-production-c0fd.up.railway.app --voice gemini_custom_voice --force

`--api` passe par la synthèse de l'API déployée (clé service, trafic marqué « test »).
`--voice` exige une voix précise pour toutes les phrases (même timbre partout).
"""

from __future__ import annotations

import argparse
import base64
import io
import json
import math
import os
import re
import struct
import sys
import time
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FLOW = ROOT / "mobile" / "src" / "express" / "flow.ts"
SOURCES_TS = ROOT / "mobile" / "src" / "express" / "sources.ts"
MOBILE_OUT = ROOT / "mobile" / "assets" / "express"
WEB_OUT = ROOT / "web" / "public" / "audio" / "express"

# Voix d'Ayem acceptées pour une phrase livrée avec l'application (règle voix 4).
AYEM_ENGINES = {"gemini_custom_voice", "elevenlabs_voice", "gemini_native_tts"}
EARCON_RATE = 24000


def read_clips() -> dict[str, str]:
    source = FLOW.read_text(encoding="utf-8")
    block = re.search(r"export const VOICE_CLIPS[^=]*=\s*\{(.*?)\n\};", source, re.S)
    if not block:
        raise SystemExit(f"VOICE_CLIPS introuvable dans {FLOW}")
    clips = dict(re.findall(r'^\s*([a-z]+):\s*"([^"]+)",?$', block.group(1), re.M))
    if not clips:
        raise SystemExit("Aucune phrase lue dans VOICE_CLIPS")
    return clips


def mono_pcm16(wav_bytes: bytes) -> bytes:
    """Contrôle et normalisation : WAV PCM 16 bits mono, lisible partout."""
    with wave.open(io.BytesIO(wav_bytes)) as src:
        channels, width, rate = src.getnchannels(), src.getsampwidth(), src.getframerate()
        frames = src.readframes(src.getnframes())
    if width != 2:
        raise ValueError(f"échantillons de {8 * width} bits, 16 attendus")
    if channels == 2:
        samples = struct.unpack(f"<{len(frames) // 2}h", frames)
        frames = struct.pack(f"<{len(samples) // 2}h", *((samples[i] + samples[i + 1]) // 2 for i in range(0, len(samples), 2)))
    elif channels != 1:
        raise ValueError(f"{channels} canaux")
    return to_wav(frames, rate)


def to_wav(frames: bytes, rate: int) -> bytes:
    out = io.BytesIO()
    with wave.open(out, "wb") as dst:
        dst.setnchannels(1)
        dst.setsampwidth(2)
        dst.setframerate(rate)
        dst.writeframes(frames)
    return out.getvalue()


def tone(notes: list[tuple[float, float]], gap: float = 0.03, volume: float = 0.32) -> bytes:
    """Signal court : suite de notes douces (attaque et extinction progressives)."""
    samples: list[int] = []
    for freq, seconds in notes:
        n = int(EARCON_RATE * seconds)
        for i in range(n):
            t = i / EARCON_RATE
            envelope = min(1.0, i / (0.008 * EARCON_RATE)) * math.exp(-4.0 * t / seconds)
            value = math.sin(2 * math.pi * freq * t) + 0.25 * math.sin(4 * math.pi * freq * t)
            samples.append(int(max(-1.0, min(1.0, volume * envelope * value / 1.25)) * 32767))
        samples.extend([0] * int(EARCON_RATE * gap))
    return to_wav(struct.pack(f"<{len(samples)}h", *samples), EARCON_RATE)


EARCONS = {
    # Début d'écoute : deux notes montantes.
    "debut": [(660.0, 0.09), (990.0, 0.12)],
    # Fin d'écoute : deux notes descendantes, plus discrètes.
    "fin": [(880.0, 0.07), (660.0, 0.09)],
    # Succès : accord montant.
    "succes": [(523.25, 0.08), (659.25, 0.08), (783.99, 0.16)],
    # Erreur : deux notes graves.
    "erreur": [(392.0, 0.12), (311.13, 0.18)],
}


def synthesize_remote(text: str, api: str) -> tuple[bytes, str]:
    import httpx

    key = os.environ.get("ASSISTANT_API_KEY", "")
    if not key:
        raise SystemExit("ASSISTANT_API_KEY absente : la synthèse de l'API est réservée au service")
    res = httpx.post(
        f"{api.rstrip('/')}/api/tts",
        json={"text": text, "language": "fr"},
        headers={"X-Assistant-Api-Key": key, "X-Moov-Usage": "test"},
        timeout=90,
    )
    if res.status_code != 200:
        raise RuntimeError(f"HTTP {res.status_code}")
    body = res.json()
    return base64.b64decode(body["audio_base64"]), str(body.get("tts_engine") or "")


def synthesize(text: str) -> tuple[bytes, str]:
    sys.path.insert(0, str(ROOT / "api"))
    from dotenv import load_dotenv

    load_dotenv(ROOT / ".env")
    load_dotenv(ROOT / "api" / ".env")
    from app.voice import synthesize_speech

    wav, _mime, engine = synthesize_speech(text, "fr")
    return wav, engine


def write_sources(names: list[str]) -> None:
    """Index des fichiers présents : une phrase pas encore enregistrée est simplement absente."""
    present = [n for n in names if (MOBILE_OUT / f"{n}.wav").exists()]
    lines = [
        "// Généré par scripts/build_express_clips.py : ne pas modifier à la main.",
        'import type { Cue } from "./flow";',
        "",
        "export const SOURCES: Partial<Record<Cue, number>> = {",
        *(f'  {n}: require("../../assets/express/{n}.wav"),' for n in present),
        "};",
        "",
    ]
    SOURCES_TS.write_text("\n".join(lines), encoding="utf-8")
    missing = [n for n in names if n not in present]
    if missing:
        print(f"Phrases absentes de l'application : {', '.join(missing)}", file=sys.stderr)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--force", action="store_true", help="réenregistrer toutes les phrases")
    parser.add_argument("--api", help="adresse de l'API déployée (synthèse côté serveur)")
    parser.add_argument("--voice", choices=sorted(AYEM_ENGINES), help="voix exigée pour toutes les phrases")
    parser.add_argument("--tries", type=int, default=3, help="essais par phrase quand la voix exigée manque")
    parser.add_argument("--only", default="", help="phrases à traiter, séparées par des virgules")
    args = parser.parse_args()
    only = {n.strip() for n in args.only.split(",") if n.strip()}
    accepted = {args.voice} if args.voice else AYEM_ENGINES

    MOBILE_OUT.mkdir(parents=True, exist_ok=True)
    WEB_OUT.mkdir(parents=True, exist_ok=True)
    manifest_path = MOBILE_OUT / "clips.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}
    recorded: dict[str, str] = dict(manifest.get("clips", {}))
    engines: dict[str, str] = dict(manifest.get("engines", {}))

    for name, notes in EARCONS.items():
        data = tone(notes)
        (MOBILE_OUT / f"{name}.wav").write_bytes(data)
        (WEB_OUT / f"{name}.wav").write_bytes(data)

    failures = 0
    for name, text in read_clips().items():
        target = MOBILE_OUT / f"{name}.wav"
        if only and name not in only:
            continue
        if not args.force and recorded.get(name) == text and target.exists() and (WEB_OUT / f"{name}.wav").exists():
            print(f"= {name:13} {text}")
            continue
        data, engine, error = b"", "", ""
        for attempt in range(max(1, args.tries)):
            try:
                raw, engine = synthesize_remote(text, args.api) if args.api else synthesize(text)
                if engine not in accepted:
                    raise RuntimeError(f"voix « {engine} » refusée pour une phrase enregistrée")
                data, error = mono_pcm16(raw), ""
                break
            except Exception as exc:  # noqa: BLE001
                error = str(exc)
                time.sleep(2 + 3 * attempt)
        if error:
            failures += 1
            print(f"! {name:13} {text} — {error}", file=sys.stderr)
            continue
        target.write_bytes(data)
        (WEB_OUT / f"{name}.wav").write_bytes(data)
        recorded[name] = text
        engines[name] = engine
        print(f"+ {name:13} {text} ({engine}, {len(data) // 1024} Ko)")

    write_sources([*EARCONS, *read_clips()])
    manifest_path.write_text(
        json.dumps({"clips": recorded, "engines": engines}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    if failures:
        print(f"{failures} phrase(s) non enregistrée(s) : relancer plus tard (quota de voix).", file=sys.stderr)
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
