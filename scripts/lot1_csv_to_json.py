#!/usr/bin/env python3
"""Lot 1 cabine — CSV (édition équipe / Excel) → JSON (scripts, Ayem).

Usage : python3 scripts/lot1_csv_to_json.py [--check]
Le CSV est la source ; le JSON est régénéré à l'identique, jamais édité à la main.
"""

from __future__ import annotations

import csv
import json
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LOT = ROOT / "data" / "cabine" / "lot1"

VARIETE = {"fang": "fang_ntumu", "punu": "punu_ngounie"}
INT_FIELDS = {"priorite", "variante"}
STATUTS = {
    "statut_texte": ["a_rediger", "a_traduire", "draft", "ok", "validated"],
    "statut_audio": ["a_enregistrer", "enregistre", "controle", "valide", "branche"],
    "statut_transcript": ["brut", "relu", "valide"],
}
ENUMS = {
    "mode": ["lu", "spontane"], "condition": ["cabine", "telephone"],
    "jeu": ["exemple", "test"], "role": ["ayem", "client"],
    "perimetre": ["moov_money", "telecom", "assistant"],
}


def convert(csv_path: Path, lang: str) -> dict:
    with csv_path.open(encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        fields = reader.fieldnames or []
        items = []
        for row in reader:
            item = {}
            for k in fields:
                v = (row.get(k) or "").strip()
                if k in INT_FIELDS and v:
                    v = int(v)
                item[k] = v
            items.append(item)
    return {
        "lot": 1,
        "table": csv_path.stem,
        "langue": lang,
        "variete": VARIETE[lang],
        "source_csv": str(csv_path.relative_to(ROOT)),
        "genere_le": date.today().isoformat(),
        "colonnes": fields,
        "statuts": {k: v for k, v in STATUTS.items() if k in fields},
        "valeurs": {k: v for k, v in ENUMS.items() if k in fields},
        "count": len(items),
        "items": items,
    }


def check(doc: dict) -> list[str]:
    errs = []
    for i, it in enumerate(doc["items"], 1):
        for col, allowed in {**doc["statuts"], **doc["valeurs"]}.items():
            v = it.get(col)
            # locuteurs.condition peut cumuler plusieurs valeurs : « cabine|telephone »
            for part in [x for x in str(v or "").split("|") if x]:
                if part not in allowed:
                    errs.append(f"{doc['source_csv']} ligne {i}: {col}={part!r} hors {allowed}")
        if doc["table"] == "reponses" and it.get("statut_audio") not in ("", "a_enregistrer") \
                and it.get("statut_texte") not in ("ok", "validated"):
            errs.append(f"{doc['source_csv']} ligne {i}: audio {it['statut_audio']} mais texte {it['statut_texte']}")
    return errs


def main() -> int:
    do_check = "--check" in sys.argv
    errors: list[str] = []
    for lang in VARIETE:
        for name in ("reponses", "questions", "locuteurs"):
            p = LOT / lang / f"{name}.csv"
            if not p.exists():
                continue
            doc = convert(p, lang)
            errors += check(doc)
            out = p.with_suffix(".json")
            out.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            print(f"{out.relative_to(ROOT)}: {doc['count']} lignes")
    for e in errors:
        print("ERREUR", e)
    return 1 if (do_check and errors) else 0


if __name__ == "__main__":
    raise SystemExit(main())
