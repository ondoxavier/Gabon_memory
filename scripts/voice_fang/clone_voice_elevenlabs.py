#!/usr/bin/env python3
"""Clone instantané de la voix cabine d'Ayem (réponses fang) chez ElevenLabs.

Aligne la voix du mode Live, des réponses synthétisées et des réponses enregistrées
sur une seule voix : celle de la personne qui a enregistré `wav/ayem_fang/`.
Après création, poser `ELEVENLABS_FANG_VOICE_ID=<id>` dans api/.env : le Live fang
(`live_use_elevenlabs`) et le tour TTS (`tts_language("fang")`) basculent sur ce clone.

Garde-fous :
- refuse sans `--consent-ref` (référence du consentement écrit du locuteur, conservé
  hors dépôt ; colonne `consentement_ref` de locuteurs.csv) ;
- n'envoie que des prises humaines (les fichiers de synthèse sont exclus) ;
- `--dry-run` liste les fichiers sans rien transmettre.

Usage : python3 scripts/voice_fang/clone_voice_elevenlabs.py --consent-ref CONSENT-2026-001 [--name Ayem-ntumu] [--dry-run]
"""

from __future__ import annotations

import argparse
import csv
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
API = ROOT / "api"
CABINE = ROOT / "data" / "cabine"
sys.path.insert(0, str(API))

try:
    from dotenv import load_dotenv

    load_dotenv(ROOT / ".env")
    load_dotenv(API / ".env")
except ImportError:  # pragma: no cover
    pass

ELEVEN_ADD_VOICE = "https://api.elevenlabs.io/v1/voices/add"


def _human_wavs(language: str) -> list[Path]:
    """WAV cabine des réponses, hors synthèse (d'après reponses.csv)."""
    rep = CABINE / "lot1" / language / "reponses.csv"
    out: list[Path] = []
    if not rep.is_file():
        return out
    with rep.open(encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            notes = (r.get("notes") or "").lower()
            if "synthèse" in notes or (r.get("speaker_id") or "").startswith("tts_"):
                continue
            wav = CABINE / (r.get("wav_relpath") or "")
            if r.get("wav_relpath") and wav.is_file():
                out.append(wav)
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--langue", default="fang", choices=["fang", "punu"])
    ap.add_argument("--name", default="Ayem-ntumu")
    ap.add_argument("--consent-ref", required=True, help="référence du consentement écrit du locuteur")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    wavs = _human_wavs(args.langue)
    total = 0.0
    import wave

    for w in wavs:
        with wave.open(str(w), "rb") as fh:
            total += fh.getnframes() / float(fh.getframerate() or 1)
    print(f"{len(wavs)} prise(s) humaine(s), {total:.0f} s d'audio, consentement {args.consent_ref}")
    if not wavs:
        print("Aucune prise humaine sous data/cabine/wav — rien à cloner", file=sys.stderr)
        return 2
    if total < 30:
        print("Moins de 30 s d'audio : le clone sera pauvre, compléter la cabine d'abord", file=sys.stderr)
    for w in wavs:
        print(f"  {w.relative_to(ROOT)}")
    if args.dry_run:
        return 0

    key = (os.getenv("ELEVENLABS_API_KEY") or "").strip()
    if not key:
        print("ELEVENLABS_API_KEY manquant dans api/.env", file=sys.stderr)
        return 2

    import httpx

    files = [("files", (w.name, w.read_bytes(), "audio/wav")) for w in wavs]
    data = {
        "name": args.name,
        "description": f"Ayem, voix cabine {args.langue} (lot 1), consentement {args.consent_ref}",
        "labels": '{"language": "%s", "use": "moov-assist"}' % args.langue,
    }
    with httpx.Client(timeout=120.0) as client:
        res = client.post(ELEVEN_ADD_VOICE, headers={"xi-api-key": key}, data=data, files=files)
    if res.status_code >= 400:
        print(f"ElevenLabs {res.status_code} : {res.text[:300]}", file=sys.stderr)
        return 1
    voice_id = (res.json() or {}).get("voice_id") or ""
    if not voice_id:
        print("Réponse sans voice_id", file=sys.stderr)
        return 1
    print(f"Voix créée : {voice_id}")
    print("Poser dans api/.env (ne pas committer) :")
    print(f"  ELEVENLABS_FANG_VOICE_ID={voice_id}")
    print("Puis : python3 scripts/lot1_synth_reponses.py --langue fang")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
