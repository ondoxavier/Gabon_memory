#!/usr/bin/env python3
"""JSONL Whisper (audio réel + transcript gold).

L’audio TTS n’est accepté qu’en --synth-dir, et seulement en plus des WAV cabine.
Refus si la seule source est de la synthèse, ou s’il n’y a pas 2 locuteurs.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import (
    CABINE,
    ROOT,
    filter_rows,
    load_manifest_rows,
    speaker_dirs,
    wav_path,
)


def _rows_for_speaker(speaker: str, rows: list[dict[str, str]]) -> list[dict]:
    items: list[dict] = []
    for r in rows:
        path = wav_path(speaker, r["audio_id"])
        if not path.is_file():
            continue
        items.append(
            {
                "audio": str(path.relative_to(ROOT)),
                "text": r["transcript"],
                "language": r["language"],
                "speaker": speaker,
                "audio_id": r["audio_id"],
                "split": r["split"],
                "source": r["source"],
                "kind": "recorded",
            }
        )
    return items


def _synth_rows(synth_dir: Path, rows: list[dict[str, str]]) -> list[dict]:
    by_id = {r["audio_id"]: r for r in rows}
    items: list[dict] = []
    for path in sorted(synth_dir.glob("*.wav")):
        meta = by_id.get(path.stem)
        if not meta:
            continue
        items.append(
            {
                "audio": str(path.resolve()),
                "text": meta["transcript"],
                "language": meta["language"],
                "speaker": "tts_clone",
                "audio_id": path.stem,
                "split": meta["split"],
                "source": meta["source"],
                "kind": "synth_augmentation",
            }
        )
    return items


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--split", default="gold", choices=("gold", "draft", "all"))
    parser.add_argument("--language", default="fang", choices=("fang", "fr", "all"))
    parser.add_argument("--speakers-min", type=int, default=2)
    parser.add_argument(
        "--synth-dir",
        type=Path,
        default=None,
        help="WAV clonés TTS — augmentation uniquement, jamais seule source",
    )
    parser.add_argument(
        "--synth-only",
        action="store_true",
        help="Interdit (garde-fou) : refuse toujours — ne pas entraîner sur de la synthèse seule",
    )
    parser.add_argument(
        "-o",
        "--output",
        type=Path,
        default=CABINE / "whisper_train.jsonl",
    )
    args = parser.parse_args()

    if args.synth_only:
        print(
            "Refus : l’audio TTS ne peut pas être la seule source STT "
            "(texte → TTS FR → Whisper entraînerait du français qui lit du fang).",
            file=sys.stderr,
        )
        return 1

    lang = None if args.language == "all" else args.language
    rows = filter_rows(load_manifest_rows(), split=args.split, language=lang)
    recorded: list[dict] = []
    speakers_used: list[str] = []
    for d in speaker_dirs():
        chunk = _rows_for_speaker(d.name, rows)
        if chunk:
            speakers_used.append(d.name)
            recorded.extend(chunk)

    if len(speakers_used) < args.speakers_min or not recorded:
        print(
            "Pas assez de WAV cabine (il faut ≥"
            f"{args.speakers_min} locuteurs ntumu + transcripts gold).\n"
            "Enregistrer selon data/cabine/PROTOCOL.md puis "
            "python3 scripts/voice_fang/validate_wavs.py --split gold",
            file=sys.stderr,
        )
        return 2

    items = list(recorded)
    if args.synth_dir:
        extra = _synth_rows(args.synth_dir, rows)
        if extra and not recorded:
            print("Refus : synthèse sans WAV réels.", file=sys.stderr)
            return 1
        items.extend(extra)

    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8") as fh:
        for row in items:
            fh.write(json.dumps(row, ensure_ascii=False) + "\n")

    n_synth = sum(1 for x in items if x["kind"] == "synth_augmentation")
    print(
        f"whisper jsonl : {len(items)} lignes "
        f"(réel={len(recorded)} synth_aug={n_synth}) → {args.output}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
