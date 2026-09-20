#!/usr/bin/env python3
"""Prépare le clone TTS Ayem (hors POC / GPU). Refuse sans WAV cabine.

Ne synthétise pas de français pour « faire » du fang. Après clone, l’audio
généré ne sert qu’à augmenter le STT (prepare_whisper_jsonl --synth-dir).
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import CABINE, SPEAKERS, filter_rows, load_manifest_rows, speaker_dirs, wav_path


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--split", default="gold")
    parser.add_argument("--speakers-min", type=int, default=2)
    parser.add_argument(
        "-o",
        "--output",
        type=Path,
        default=CABINE / "tts_clone_recipe.json",
    )
    args = parser.parse_args()

    rows = filter_rows(load_manifest_rows(), split=args.split, language="fang")
    files: list[str] = []
    speakers: list[str] = []
    for d in speaker_dirs():
        hits = [str(wav_path(d.name, r["audio_id"])) for r in rows if wav_path(d.name, r["audio_id"]).is_file()]
        if hits:
            speakers.append(d.name)
            files.extend(hits)

    if len(speakers) < args.speakers_min or not files:
        print(
            "Clone TTS impossible : pas de WAV locuteurs ntumu.\n"
            "Ordre : geler le texte → cabine 16 kHz → clone sur ces WAV → "
            "ensuite seulement synthétiser des variantes.\n"
            "Interdit : Gemini/ElevenLabs FR qui lit le manifeste fang.",
            file=sys.stderr,
        )
        return 2

    recipe = {
        "task": "clone_tts_ayem_fang_ntumu",
        "status": "ready_for_external_trainer",
        "note": (
            "Exécuter le fine-tune / Instant Voice Clone hors de ce dépôt (atelier GPU). "
            "Poser ensuite ELEVENLABS_FANG_VOICE_ID dans le .env. "
            "Ne pas committer les WAV ni les checkpoints."
        ),
        "speakers": speakers,
        "n_wavs": len(files),
        "sample_rate_hz": 16000,
        "suggested_voice_name": "Ayem-ntumu",
        "env_after_clone": {
            "ELEVENLABS_FANG_VOICE_ID": "<id ElevenLabs du clone>",
            "FANG_STT_MODEL": "à remplir après adapt_whisper.py",
        },
        "speakers_expected": list(SPEAKERS),
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(recipe, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Recette clone TTS ({len(files)} WAV, locuteurs={speakers}) → {args.output}")
    print("Entraînement GPU : hors POC. Brancher l’id voix, ne pas inverser TTS et STT.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
