#!/usr/bin/env python3
"""Rejoue les Q/R prédéfinies (api/knowledge/test_fang.json) sur l'assistant réel.

Les tours fang ont un verdict : la voix clonée ne sait prononcer que les
`content_fang` du corpus, donc la réponse doit être ce texte mot pour mot —
un écart est une régression et le script sort en code 1.

Les tours fr/en passent, eux, par le pipeline complet (RAG + LLM) : ils sont
affichés pour relecture à l'œil, sans verdict, et demandent des clés API.

    python scripts/test_predefined_qa.py             # fang + fr + en
    python scripts/test_predefined_qa.py --lang fang # fang seul, hors ligne

N'écrit rien dans la base de connaissances.
"""

from __future__ import annotations

import argparse
import io
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")

from app.assistant import compose_chat  # noqa: E402
from app.fang_demo import FIXTURE, reload_fang_demo  # noqa: E402
from app.knowledge import reload_docs  # noqa: E402

LANG_FIELDS = {
    "fr": ("question_fr", "content_fr"),
    "en": ("question_en", "content_en"),
    "fang": ("question_fang", "content_fang"),
}


def run_case(question: str, expected: str, *, strict: bool) -> bool | None:
    """Joue un tour. Renvoie True/False en mode strict, None sinon (affichage seul)."""
    try:
        out = compose_chat(
            question,
            conversation_id=None,
            user_id=None,
            language_hint="auto",
            include_audio=False,
        )
    except Exception as exc:  # noqa: BLE001
        print(f"      Q          : {question}")
        print(f"      ERREUR     : {type(exc).__name__}: {exc}")
        return False if strict else None

    print(f"      Q          : {question}")
    print(f"      détecté    : {out.detectedLanguage} (engine={out.engine})")
    print(f"      réponse    : {out.message}")
    if not strict:
        print(f"      attendu    : {expected}")
        return None

    ok = out.message.strip() == expected.strip() and out.language == "fang"
    if ok:
        print("      verdict    : OK (fang, mot pour mot)")
    else:
        print(f"      attendu    : {expected}")
        print(f"      verdict    : ÉCHEC (langue={out.language})")
    return ok


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--lang",
        default="fang,fr,en",
        help="langues à rejouer, séparées par des virgules (défaut: fang,fr,en)",
    )
    args = parser.parse_args()
    langs = [x.strip() for x in args.lang.split(",") if x.strip() in LANG_FIELDS]
    if not langs:
        parser.error(f"--lang doit contenir au moins une de {sorted(LANG_FIELDS)}")

    reload_docs()
    reload_fang_demo()
    cases = json.loads(FIXTURE.read_text(encoding="utf-8"))
    print(f"=== {len(cases)} entrée(s) — {FIXTURE.name} — langues: {','.join(langs)} ===\n")

    checked = 0
    failed = 0
    for i, case in enumerate(cases, start=1):
        print(f"--- [{i}] {case.get('title', '(sans titre)')} ---")
        for lang in langs:
            q_key, a_key = LANG_FIELDS[lang]
            question = (case.get(q_key) or "").strip()
            if not question:
                continue
            print(f"  [{lang}]")
            verdict = run_case(
                question, (case.get(a_key) or "").strip(), strict=(lang == "fang")
            )
            if verdict is not None:
                checked += 1
                failed += 0 if verdict else 1
            print()
        print()

    if checked:
        print(f"=== fang : {checked - failed}/{checked} OK ===")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
