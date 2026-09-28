#!/usr/bin/env python3
"""Lot 1 cabine — reprendre dans les CSV des saisies faites directement dans les JSON.

Le CSV reste la source. Ce script sert quand une équipe a rempli le JSON :
il normalise puis écrit le CSV, et signale chaque correction.

Normalisations (questions) :
- question_id / audio_id → fq_{langue}_{nnn}_{locuteur}_q{variante}
- wav_relpath → wav/clients_{langue}/{locuteur}/{question_id}.wav (cible cabine 16 kHz)
- lien_audio : chemin réel du fichier source s'il est retrouvé sous data/cabine/wav/
- consigne_natif : si elle contient le texte de la réponse, remplacée par la question native
- statut_transcript « ok » → « relu » ; doublons (même audio référencé deux fois) retirés

Usage : python3 scripts/lot1_import_json.py --langue fang [--dry-run]
"""

from __future__ import annotations

import argparse
import csv
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LOT = ROOT / "data" / "cabine" / "lot1"
WAV_ROOT = ROOT / "data" / "cabine" / "wav"

QID = re.compile(r"^fq_(?P<lang>[a-z]+)_(?P<num>\d{3})_(?P<spk>[a-z]\d{2})_q(?P<v>\d)$")
STATUT_TRANSCRIPT = {"ok": "relu", "valide": "valide", "relu": "relu", "brut": "brut", "": "brut"}


def load(path: Path) -> tuple[list[str], list[dict]]:
    d = json.loads(path.read_text(encoding="utf-8"))
    return list(d.get("colonnes") or []), list(d.get("items") or [])


def find_audio(hint: str) -> Path | None:
    """Retrouve un fichier audio à partir d'un chemin approximatif (nom de base, avec tolérance)."""
    name = Path(hint).name
    if not name:
        return None
    candidates = [name]
    if not name.startswith("fq_"):
        candidates.append("f" + name if name.startswith("q_") else "fq_" + name)
    for c in candidates:
        hits = list(WAV_ROOT.rglob(c))
        if hits:
            return hits[0]
    return None


def normalize_questions(items: list[dict], reponses: dict[str, dict], lang: str, log: list[str]) -> list[dict]:
    out: list[dict] = []
    used_audio: set[Path] = set()
    for it in items:
        fid, spk, var = it.get("faq_id", ""), it.get("speaker_id", ""), str(it.get("variante", "") or "")
        filled = bool((it.get("transcript") or "").strip() or (it.get("lien_audio") or "").strip()
                      or it.get("statut_audio") not in ("", "a_enregistrer"))
        if not filled:
            continue  # les lignes vides sont regénérées par lot1_build.py
        src = find_audio(it.get("lien_audio") or it.get("wav_relpath") or "")
        if src and src in used_audio:
            log.append(f"doublon retiré : {it.get('question_id')} référence déjà {src.name}")
            continue
        if src:
            used_audio.add(src)
        else:
            log.append(f"audio introuvable : {it.get('question_id')} ← {it.get('lien_audio')}")
        qid = f"fq_{lang}_{fid.split('-')[1]}_{spk}_q{var}" if fid and spk and var else it.get("question_id", "")
        if qid != it.get("question_id"):
            log.append(f"identifiant : {it.get('question_id')} → {qid}")
        rep = reponses.get(fid, {})
        consigne = (it.get("consigne_natif") or "").strip()
        if consigne and rep and consigne[:40] == (rep.get("texte_natif") or "")[:40]:
            consigne = rep.get("question_natif_ref", "")
            log.append(f"consigne_natif : {qid} contenait la réponse, remplacée par la question native")
        st = STATUT_TRANSCRIPT.get((it.get("statut_transcript") or "").lower(), "relu")
        row = dict(it)
        row.update({
            "question_id": qid, "audio_id": qid,
            "consigne_natif": consigne if it.get("mode") == "lu" else (it.get("consigne_natif") or ""),
            "statut_transcript": st,
            "wav_relpath": f"wav/clients_{lang}/{spk}/{qid}.wav",
            "lien_audio": str(src.relative_to(ROOT)) if src else (it.get("lien_audio") or ""),
        })
        out.append(row)
    return out


def normalize_reponses(items: list[dict], log: list[str]) -> list[dict]:
    out = []
    for it in items:
        row = dict(it)
        if row.get("validateur", "").lower() == "draft":
            row["validateur"] = ""
            log.append(f"validateur : {row['faq_id']} « draft » n'est pas un validateur, statut_texte conservé")
        fixed = row.get("reponse_fr", "").replace("Mooov Oney", "Moov Money")
        if fixed != row.get("reponse_fr"):
            row["reponse_fr"] = fixed
            log.append(f"coquille : {row['faq_id']} « Mooov Oney » → « Moov Money »")
        if "{" in row.get("texte_natif", "") + row.get("reponse_fr", ""):
            log.append(f"variable : {row['faq_id']} contient un {{...}} ; un audio enregistré ne peut pas le porter")
        out.append(row)
    return out


def write_csv(path: Path, fields: list[str], rows: list[dict]) -> None:
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields, extrasaction="ignore")
        w.writeheader()
        for r in rows:
            w.writerow({k: r.get(k, "") for k in fields})


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--langue", required=True, choices=["fang", "punu"])
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    d = LOT / args.langue
    log: list[str] = []

    rep_cols, rep_items = load(d / "reponses.json")
    reponses = normalize_reponses(rep_items, log)
    q_cols, q_items = load(d / "questions.json")
    questions = normalize_questions(q_items, {r["faq_id"]: r for r in reponses}, args.langue, log)

    for line in log:
        print("·", line)
    print(f"{args.langue}: {len(reponses)} réponses, {len(questions)} prises renseignées reprises")
    if not args.dry_run:
        write_csv(d / "reponses.csv", rep_cols, reponses)
        write_csv(d / "questions.csv", q_cols, questions)
        print("CSV écrits ; lancer lot1_build.py puis lot1_csv_to_json.py --check")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
