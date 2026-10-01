#!/usr/bin/env python3
"""Lot 1 cabine — synthétiser les réponses d'Ayem qui n'ont pas encore d'enregistrement.

Cible par défaut : les FAQ qui ont déjà une question audio (filière B) mais aucune
réponse audio (filière A). `--all` étend à toute ligne avec un texte natif.

Voix : la même que le mode Live en fang, c'est-à-dire la voix clonée
`ELEVENLABS_FANG_VOICE_ID` (voir scripts/voice_fang/clone_voice_elevenlabs.py), ou à
défaut une voix conçue Gemini (`GEMINI_TTS_VOICE_ID`). Sans l'une ni l'autre, le TTS
lirait le fang avec une phonologie française : le script refuse, sauf `--allow-fr-voice`.

Résultat : source audio sous data/cabine/wav/synth_{langue}/{audio_id}.(mp3|wav), WAV
cabine 16 kHz mono sous data/cabine/{wav_relpath}, ligne `reponses.csv` mise à jour
(`lien_audio`, `speaker_id` = tts_clone ou tts_gemini, note « synthèse … ; pas pour le STT »).
Ces fichiers servent à la lecture (app.canned_audio, moteur `fang-synth`), jamais à
l'entraînement du STT.

Usage : python3 scripts/lot1_synth_reponses.py --langue fang [--all] [--dry-run] [--force] [--allow-fr-voice]
"""

from __future__ import annotations

import argparse
import base64
import csv
import os
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
API = ROOT / "api"
CABINE = ROOT / "data" / "cabine"
LOT = CABINE / "lot1"
sys.path.insert(0, str(API))
sys.path.insert(0, str(Path(__file__).resolve().parent))

try:
    from dotenv import load_dotenv

    load_dotenv(ROOT / ".env")
    load_dotenv(API / ".env")
except ImportError:  # pragma: no cover
    pass

from lot1_convert_audio import convert, describe  # noqa: E402


def _rows(path: Path) -> tuple[list[str], list[dict]]:
    with path.open(encoding="utf-8-sig", newline="") as f:
        rd = csv.DictReader(f)
        return list(rd.fieldnames or []), list(rd)


def _write(path: Path, fields: list[str], rows: list[dict]) -> None:
    with path.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        w.writerows(rows)


def _voice_plan(language: str, allow_fr: bool) -> tuple[str, str] | None:
    """(moteur attendu, speaker_id) ou None si aucune voix native n'est disponible."""
    from app.language import fang_tts_configured

    if language == "fang" and fang_tts_configured():
        return "elevenlabs clone", "tts_clone"
    if (os.getenv("GEMINI_TTS_VOICE_ID") or "").strip().startswith("voice"):
        return "gemini voix conçue", "tts_gemini"
    if allow_fr:
        return "gemini voix préconstruite (lecture à la française)", "tts_gemini"
    return None


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--langue", required=True, choices=["fang", "punu"])
    ap.add_argument("--all", action="store_true", help="toutes les lignes avec texte natif, pas seulement celles qui ont une question audio")
    ap.add_argument("--force", action="store_true", help="resynthétiser même si un audio est déjà lié")
    ap.add_argument("--dry-run", action="store_true", help="lister sans appeler le TTS")
    ap.add_argument("--allow-fr-voice", action="store_true", help="accepter une voix FR générique (démonstration seulement)")
    args = ap.parse_args()

    rep_path = LOT / args.langue / "reponses.csv"
    q_path = LOT / args.langue / "questions.csv"
    fields, rows = _rows(rep_path)
    _, questions = _rows(q_path) if q_path.exists() else ([], [])
    with_question_audio = {q["faq_id"] for q in questions if q.get("lien_audio") or (CABINE / (q.get("wav_relpath") or "x")).is_file()}

    targets = []
    for r in rows:
        if not (r.get("texte_natif") or "").strip():
            continue
        if r.get("lien_audio") and not args.force:
            continue
        if not args.all and r["faq_id"] not in with_question_audio:
            continue
        if "{" in r["texte_natif"]:
            print(f"{r['faq_id']} : texte avec variable, à reformuler avant synthèse")
            continue
        targets.append(r)

    plan = _voice_plan(args.langue, args.allow_fr_voice)
    print(f"{len(targets)} réponse(s) à synthétiser : {', '.join(r['faq_id'] for r in targets) or '—'}")
    if not targets:
        return 0
    if plan is None:
        print(
            "Aucune voix native disponible : poser ELEVENLABS_FANG_VOICE_ID (clone de la voix cabine, "
            "voir scripts/voice_fang/clone_voice_elevenlabs.py) ou GEMINI_TTS_VOICE_ID (voix conçue). "
            "Une voix FR lirait le fang à la française ; forcer avec --allow-fr-voice pour une démonstration.",
            file=sys.stderr,
        )
        return 2
    engine_label, speaker_id = plan
    print(f"Voix : {engine_label}")
    if args.dry_run:
        for r in targets:
            print(f"  {r['faq_id']} [{r['statut_texte']}] {r['texte_natif'][:90]}")
        return 0

    from app.voice import maybe_tts_b64

    synth_dir = CABINE / "wav" / f"synth_{args.langue}"
    synth_dir.mkdir(parents=True, exist_ok=True)
    done = 0
    for r in targets:
        audio = maybe_tts_b64(r["texte_natif"], args.langue, enabled=True)
        if not audio.get("audio_base64"):
            print(f"  {r['faq_id']} : synthèse impossible ({audio.get('tts_engine')})", file=sys.stderr)
            continue
        raw = base64.b64decode(audio["audio_base64"])
        ext = "mp3" if "mpeg" in (audio.get("audio_mime") or "") or raw[:3] == b"ID3" or raw[:2] == b"\xff\xfb" else "wav"
        src = synth_dir / f"{r['audio_id']}.{ext}"
        src.write_bytes(raw)
        dst = CABINE / r["wav_relpath"]
        convert(src, dst)
        r["lien_audio"] = str(src.relative_to(ROOT))
        r["speaker_id"] = speaker_id
        r["date_enregistrement"] = r.get("date_enregistrement") or date.today().isoformat()
        note = f"synthèse {audio.get('tts_engine')} {date.today().isoformat()} ; pas pour le STT"
        if note not in (r.get("notes") or ""):
            r["notes"] = f"{r['notes']} ; {note}" if r.get("notes") else note
        print(f"  {r['faq_id']} {describe(dst)}  ← {src.name} ({audio.get('tts_engine')})")
        done += 1
    _write(rep_path, fields, rows)
    print(f"{done} réponse(s) synthétisée(s). Régénérer le JSON : python3 scripts/lot1_csv_to_json.py --check")
    return 0 if done else 1


if __name__ == "__main__":
    raise SystemExit(main())
