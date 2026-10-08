#!/usr/bin/env python3
"""Lot 1 cabine — convertir les prises sources (m4a, mp3, wav…) au format cabine.

Pour chaque ligne de questions.csv et de reponses.csv dont `lien_audio` pointe vers un
fichier existant, produit data/cabine/{wav_relpath} en WAV PCM 16 kHz mono 16 bit (ffmpeg),
puis passe `statut_audio` à « controle » si la conversion réussit. Les sources ne sont
jamais modifiées.

Réponses : le statut audio n'avance que si le texte natif est « ok » ou « validated »
(règle du lot 1, vérifiée par lot1_csv_to_json.py --check) ; sinon le WAV est produit
mais la ligne reste « a_enregistrer » et une note le signale.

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
    for table in ("questions", "reponses"):
        path = LOT / args.langue / f"{table}.csv"
        if path.exists():
            process(path, table, force=args.force)
    return 0


def process(path: Path, table: str, *, force: bool) -> None:
    key = "question_id" if table == "questions" else "audio_id"
    with path.open(encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        fields, rows = list(reader.fieldnames or []), list(reader)
    done = skipped = held = 0
    for r in rows:
        src = ROOT / r["lien_audio"] if r.get("lien_audio") else None
        if not src or not src.exists():
            continue
        dst = CABINE / r["wav_relpath"]
        if dst.exists() and not force:
            skipped += 1
        else:
            convert(src, dst)
            done += 1
        text_ok = table == "questions" or r.get("statut_texte") in ("ok", "validated")
        if text_ok:
            if r["statut_audio"] in ("", "a_enregistrer", "enregistre"):
                r["statut_audio"] = "controle"
        else:
            held += 1
            note = "audio converti, texte natif non validé"
            if note not in (r.get("notes") or ""):
                r["notes"] = f"{r['notes']} ; {note}" if r.get("notes") else note
        print(f"{r[key]:24} {describe(dst)}  ← {src.name}" + ("" if text_ok else "  (texte non validé)"))
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        w.writerows(rows)
    print(f"{table}: {done} converties, {skipped} déjà présentes, {held} en attente de validation du texte")


if __name__ == "__main__":
    raise SystemExit(main())
