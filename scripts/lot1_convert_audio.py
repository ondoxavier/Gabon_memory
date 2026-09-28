#!/usr/bin/env python3
"""Lot 1 cabine — convertir les prises sources (m4a, mp3, wav…) au format cabine.

Pour chaque ligne de questions.csv dont `lien_audio` pointe vers un fichier existant,
produit data/cabine/{wav_relpath} en WAV PCM 16 kHz mono 16 bit (ffmpeg), puis passe
`statut_audio` à « controle » si la conversion réussit. Les sources ne sont jamais modifiées.

Usage : python3 scripts/lot1_convert_audio.py --langue fang [--force]
"""

from __future__ import annotations

import argparse
import csv
import shutil
import subprocess
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LOT = ROOT / "data" / "cabine" / "lot1"
CABINE = ROOT / "data" / "cabine"


def convert(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", str(src), "-ac", "1", "-ar", "16000",
         "-sample_fmt", "s16", "-c:a", "pcm_s16le", str(dst)],
        check=True,
    )


def describe(path: Path) -> str:
    with wave.open(str(path), "rb") as w:
        frames, rate = w.getnframes(), w.getframerate()
        return f"{frames / rate:.2f}s {rate} Hz {w.getnchannels()} canal {w.getsampwidth() * 8} bit"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--langue", required=True, choices=["fang", "punu"])
    ap.add_argument("--force", action="store_true", help="reconvertir même si le WAV existe")
    args = ap.parse_args()
    if not shutil.which("ffmpeg"):
        print("ffmpeg introuvable")
        return 1
    path = LOT / args.langue / "questions.csv"
    with path.open(encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        fields, rows = list(reader.fieldnames or []), list(reader)
    done = skipped = 0
    for r in rows:
        src = ROOT / r["lien_audio"] if r.get("lien_audio") else None
        if not src or not src.exists():
            continue
        dst = CABINE / r["wav_relpath"]
        if dst.exists() and not args.force:
            skipped += 1
        else:
            convert(src, dst)
            done += 1
        if r["statut_audio"] in ("", "a_enregistrer", "enregistre"):
            r["statut_audio"] = "controle"
        print(f"{r['question_id']:24} {describe(dst)}  ← {src.name}")
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        w.writerows(rows)
    print(f"{done} converties, {skipped} déjà présentes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
