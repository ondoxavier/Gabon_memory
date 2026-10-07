"""Manifeste cabine : transcripts gold, pas de PIN, pas de yipunu, FQ-024 sans réponse fang."""

from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
EXPORT = ROOT / "scripts" / "export_cabine_manifest.py"
CABINE = ROOT / "data" / "cabine"


def _load_export():
    spec = importlib.util.spec_from_file_location("export_cabine_manifest", EXPORT)
    mod = importlib.util.module_from_spec(spec)
    assert spec.loader
    spec.loader.exec_module(mod)
    return mod


def test_secret_filter_keeps_words_drops_values():
    mod = _load_export()
    assert not mod.has_secret_value("Otahkeille code PIN wué")
    assert not mod.has_secret_value("Ne partagez jamais votre code PIN.")
    assert mod.has_secret_value("code PIN : 1234")
    assert mod.has_secret_value("PIN 0000")
    assert mod.has_secret_value("OTP 847291")


def test_manifest_export_gold_and_skips_fq024_fang_answer():
    mod = _load_export()
    rows = mod.build_rows()
    assert len(rows) > 400, len(rows)
    by_id = {r["audio_id"]: r for r in rows}

    assert "fq_fang_001_q" in by_id
    assert "fq_fang_001_a" in by_id
    assert "Moov Money" in by_id["fq_fang_001_q"]["transcript"]
    assert by_id["fq_fr_001_a"]["split"] == "gold"

    assert "fq_fang_024_q" in by_id
    assert "fq_fang_024_a" not in by_id
    assert "fq_fr_024_a" in by_id

    assert all(r["language"] in {"fr", "fang"} for r in rows)
    assert not any("punu" in (r.get("language") or "") for r in rows)
    assert not any(mod.has_secret_value(r["transcript"]) for r in rows)

    keep = [r for r in rows if r["keep_fr"] == "true" and r["language"] == "fang"]
    assert keep
    # Session fang + keep_fr = français (marque / USSD).
    assert all(r["transcript"].strip() for r in keep)

    assert any(r["source_id"] == "FQ-013" for r in rows)


def test_written_manifest_matches_builder():
    mod = _load_export()
    csv_path, json_path = mod.write_manifest(mod.build_rows())
    assert csv_path.is_file()
    data = json.loads(json_path.read_text(encoding="utf-8"))
    assert data["sample_rate_hz"] == 16000
    assert data["speakers_min"] == 2
    assert data["counts"]["total"] == len(data["items"])
    assert "Pas d’audio" in data["note"] or "Pas d'audio" in data["note"]


def test_validate_wavs_reports_the_campaign_state():
    """Le validateur dit où en est la campagne, quel que soit son avancement.

    2 = aucune prise déposée, 1 = des prises mais des erreurs, 0 = conforme.
    Le test suit l'état réel du dossier `wav/` plutôt que de figer la phase de
    départ : les premières prises déposées ne doivent pas le faire échouer.
    """
    r = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "voice_fang" / "validate_wavs.py"), "--split", "gold"],
        cwd=ROOT,
        capture_output=True,
        text=True,
    )
    recorded = sorted((CABINE / "wav").glob("*/*.wav"))

    if not recorded:
        assert r.returncode == 2, r.stderr
        assert "incomplète" in r.stderr.lower() or "aucun wav" in r.stderr.lower()
        return

    assert r.returncode in (0, 1), r.stderr
    if r.returncode == 1:
        # Une erreur se nomme : sans cela le rapport n'aide personne.
        assert r.stderr.strip(), "sortie 1 sans explication"
