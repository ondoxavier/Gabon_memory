#!/usr/bin/env python3
"""Adaptation Whisper domaine Moov Money / fang ntumu — hors POC.

N’accepte que du JSONL issu de WAV réels (+ synth en augmentation).
N’exécute pas de training GPU ici.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import CABINE


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--jsonl",
        type=Path,
        default=CABINE / "whisper_train.jsonl",
        help="Produit par prepare_whisper_jsonl.py",
    )
    parser.add_argument(
        "-o",
        "--output",
        type=Path,
        default=CABINE / "whisper_adapt_recipe.json",
    )
    args = parser.parse_args()

    if not args.jsonl.is_file():
        print(
            f"{args.jsonl} absent. D’abord enregistrer les locuteurs, puis :\n"
            "  python3 scripts/voice_fang/prepare_whisper_jsonl.py --split gold",
            file=sys.stderr,
        )
        return 2

    n_real = 0
    n_synth = 0
    with args.jsonl.open(encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            row = json.loads(line)
            if row.get("kind") == "synth_augmentation":
                n_synth += 1
            else:
                n_real += 1

    if n_real == 0:
        print(
            "Refus : aucun WAV réel dans le JSONL. "
            "L’audio TTS n’est qu’une augmentation.",
            file=sys.stderr,
        )
        return 1

    recipe = {
        "task": "whisper_lora_fang_ntumu",
        "status": "ready_for_external_trainer",
        "base_model": "openai/whisper-large-v3-turbo",
        "jsonl": str(args.jsonl),
        "n_recorded": n_real,
        "n_synth_augmentation": n_synth,
        "note": (
            "LoRA / fine-tune hors de ce dépôt (GPU atelier). "
            "Ensuite FANG_STT_MODEL=… et optionnellement FANG_STT_URL="
            "http://127.0.0.1:8080/v1/audio/transcriptions"
        ),
        "forbidden": "texte JSON → TTS français → entraînement STT",
        "env_after_adapt": {
            "FANG_STT_MODEL": "<nom du checkpoint OpenAI-compatible>",
            "FANG_STT_URL": "",
        },
    }
    args.output.write_text(json.dumps(recipe, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(
        f"Recette Whisper (réel={n_real} synth_aug={n_synth}) → {args.output}\n"
        "Training GPU : hors POC CDC. Le RAG canned reste la source texte."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
