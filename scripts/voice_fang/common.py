"""Chemins et lecture du manifeste cabine."""

from __future__ import annotations

import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CABINE = ROOT / "data" / "cabine"
MANIFEST_CSV = CABINE / "manifest.csv"
MANIFEST_JSON = CABINE / "manifest.json"
WAV_ROOT = CABINE / "wav"
SPEAKERS = ("speaker_a", "reppnse_a")  # speaker_a = questions clients, reppnse_a = réponses d’Ayem (sources m4a)
SAMPLE_RATE = 16000
SAMPLE_WIDTH = 2
CHANNELS = 1


def load_manifest_rows(path: Path | None = None) -> list[dict[str, str]]:
    csv_path = path or MANIFEST_CSV
    if not csv_path.is_file():
        raise FileNotFoundError(
            f"{csv_path} introuvable — lancer python3 scripts/export_cabine_manifest.py"
        )
    with csv_path.open(encoding="utf-8", newline="") as fh:
        return list(csv.DictReader(fh))


def filter_rows(
    rows: list[dict[str, str]],
    *,
    split: str = "gold",
    language: str | None = "fang",
) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    for r in rows:
        if split and split != "all" and (r.get("split") or "") != split:
            continue
        if language and (r.get("language") or "") != language:
            continue
        out.append(r)
    return out


def wav_path(speaker: str, audio_id: str) -> Path:
    return WAV_ROOT / speaker / f"{audio_id}.wav"


def speaker_dirs() -> list[Path]:
    if not WAV_ROOT.is_dir():
        return []
    found = []
    for child in sorted(WAV_ROOT.iterdir()):
        if not child.is_dir() or child.name.startswith("."):
            continue
        # Dossiers du lot 1 (ayem_*, clients_*, synth_*, preview) : suivis par lot1_*.py, pas par le manifeste.
        if child.name.startswith(("ayem_", "clients_", "synth_", "preview")):
            continue
        found.append(child)
    return found


def load_counts() -> dict:
    if MANIFEST_JSON.is_file():
        data = json.loads(MANIFEST_JSON.read_text(encoding="utf-8"))
        return dict(data.get("counts") or {})
    rows = load_manifest_rows()
    return {"total": len(rows)}
