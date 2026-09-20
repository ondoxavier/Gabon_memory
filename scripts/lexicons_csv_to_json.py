#!/usr/bin/env python3
"""Régénère lexicon_*.json depuis les CSV (source d’édition linguiste)."""

from __future__ import annotations

import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LEX = ROOT / "data" / "lexicons"

FILES = ("lexicon_metier", "lexicon_conversationnel", "faq_correspondant")


def main() -> None:
    for stem in FILES:
        csv_path = LEX / f"{stem}.csv"
        rows = list(csv.DictReader(csv_path.open(encoding="utf-8")))
        out = LEX / f"{stem}.json"
        out.write_text(json.dumps(rows, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"{stem}: {len(rows)} lignes → {out.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
