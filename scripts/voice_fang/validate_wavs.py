#!/usr/bin/env python3
"""Contrôle cabine : WAV PCM 16 kHz mono, un énoncé / audio_id, ≥2 locuteurs.

Ne crée pas d’audio. Sortie 2 si la campagne n’a pas encore d’enregistrements.
"""

from __future__ import annotations

import argparse
import sys
import wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import (
    CHANNELS,
    SAMPLE_RATE,
    SAMPLE_WIDTH,
    SPEAKERS,
    filter_rows,
    load_manifest_rows,
    speaker_dirs,
)

_MAX_SECONDS = 30.0
_MIN_SECONDS = 0.15


def _inspect(path: Path) -> list[str]:
    errors: list[str] = []
    try:
        with wave.open(str(path), "rb") as wf:
            if wf.getnchannels() != CHANNELS:
                errors.append(f"{path.name}: {wf.getnchannels()} canaux (attendu {CHANNELS})")
            if wf.getsampwidth() != SAMPLE_WIDTH:
                errors.append(
                    f"{path.name}: {wf.getsampwidth() * 8}-bit (attendu {SAMPLE_WIDTH * 8}-bit PCM)"
                )
            if wf.getframerate() != SAMPLE_RATE:
                errors.append(f"{path.name}: {wf.getframerate()} Hz (attendu {SAMPLE_RATE})")
            n = wf.getnframes()
            dur = n / float(wf.getframerate() or 1)
            if dur < _MIN_SECONDS:
                errors.append(f"{path.name}: trop court ({dur:.2f}s)")
            if dur > _MAX_SECONDS:
                errors.append(f"{path.name}: trop long ({dur:.1f}s) — un énoncé par fichier")
    except wave.Error as exc:
        errors.append(f"{path.name}: WAV illisible ({exc})")
    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--split",
        default="gold",
        choices=("gold", "draft", "all"),
        help="Lot à contrôler (gold = linguiste / keep_fr / phrasebook)",
    )
    parser.add_argument(
        "--language",
        default="fang",
        choices=("fang", "fr", "all"),
        help="Langue des transcripts (fang = session ntumu)",
    )
    parser.add_argument("--speakers-min", type=int, default=2)
    args = parser.parse_args()

    lang = None if args.language == "all" else args.language
    rows = filter_rows(load_manifest_rows(), split=args.split, language=lang)
    if not rows:
        print("Aucune ligne manifeste — relancer export_cabine_manifest.py", file=sys.stderr)
        return 1

    dirs = speaker_dirs()
    wavs: list[Path] = []
    for d in dirs:
        wavs.extend(sorted(d.glob("*.wav")))

    print(
        f"cabine: {len(rows)} énoncés ({args.split}/{args.language}) · "
        f"{len(dirs)} locuteur(s) · {len(wavs)} WAV sous data/cabine/wav"
    )

    if not wavs:
        print(
            "Campagne d’enregistrement incomplète : aucun WAV.\n"
            "Protocole : data/cabine/PROTOCOL.md\n"
            "Déposer speaker_a/{audio_id}.wav et reppnse_a/{audio_id}.wav "
            f"(PCM {SAMPLE_RATE} Hz mono 16-bit). Locuteurs cibles : {', '.join(SPEAKERS)}.",
            file=sys.stderr,
        )
        return 2

    errors: list[str] = []
    speakers_with_files = [d.name for d in dirs if any(d.glob("*.wav"))]
    if len(speakers_with_files) < args.speakers_min:
        errors.append(
            f"Au moins {args.speakers_min} locuteurs ntumu requis "
            f"(trouvés : {speakers_with_files or 'aucun'})"
        )

    expected = {r["audio_id"] for r in rows}
    for path in wavs:
        errors.extend(_inspect(path))
        stem = path.stem
        if stem not in expected:
            errors.append(f"{path.name}: audio_id absent du manifeste {args.split}/{args.language}")

    covered: dict[str, set[str]] = {}
    for d in dirs:
        have = {p.stem for p in d.glob("*.wav")}
        covered[d.name] = have & expected

    missing_any = expected - set().union(*covered.values()) if covered else expected
    if missing_any and len(wavs) < len(expected):
        preview = ", ".join(sorted(missing_any)[:8])
        more = f" (+{len(missing_any) - 8})" if len(missing_any) > 8 else ""
        print(
            f"Manquants (ok tant que la campagne tourne) : {preview}{more}",
            file=sys.stderr,
        )

    if errors:
        print("\n".join(errors), file=sys.stderr)
        return 1

    print(
        "WAV OK : 16 kHz PCM mono, noms alignés sur le manifeste, "
        f"locuteurs={speakers_with_files}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
