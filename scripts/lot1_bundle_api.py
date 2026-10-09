#!/usr/bin/env python3
"""Lot 1 → image de production.

L'image Docker de l'API est construite depuis `api/` seulement (COPY data ./data) :
les réponses de cabine du lot 1 (`data/cabine/lot1/*/reponses.json` et
`data/cabine/wav/ayem_*/*.wav`) doivent donc avoir une copie sous `api/data/cabine/`,
que `app/canned_audio.py` lit en second (CABINE_DIRS). Ce script la régénère ;
elle est versionnée comme les audios de démonstration (`api/data/ayem_voix/`).

Usage : python3 scripts/lot1_bundle_api.py   (après lot1_convert_audio.py)
"""

from __future__ import annotations

import filecmp
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "data" / "cabine"
DST = ROOT / "api" / "data" / "cabine"


def sync(src: Path, dst: Path) -> bool:
    if dst.exists() and filecmp.cmp(src, dst, shallow=False):
        return False
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dst)
    return True


def main() -> int:
    copied = 0
    kept: set[Path] = set()
    for lang_dir in sorted((SRC / "lot1").glob("*/")):
        for name in ("reponses.json", "questions.csv"):  # réponses servies ; prises = formes connues (phonetic_match)
            src = lang_dir / name
            if src.is_file():
                dst = DST / "lot1" / lang_dir.name / name
                copied += sync(src, dst)
                kept.add(dst)
    for wav in sorted((SRC / "wav").glob("ayem_*/*.wav")):
        if wav.read_bytes()[:4] != b"RIFF":
            # Un m4a renommé en .wav ne serait pas lisible par l'API : convertir d'abord
            # (scripts/lot1_convert_audio.py) plutôt que l'embarquer.
            print(f"IGNORÉ (pas un WAV) : {wav.relative_to(ROOT)}")
            continue
        dst = DST / "wav" / wav.parent.name / wav.name
        copied += sync(wav, dst)
        kept.add(dst)
    removed = 0
    if DST.exists():
        for old in list(DST.rglob("*")):
            if old.is_file() and old not in kept:
                old.unlink()
                removed += 1
    print(f"api/data/cabine : {copied} fichier(s) copié(s), {removed} retiré(s), {len(kept)} au total")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
