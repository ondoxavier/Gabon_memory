#!/usr/bin/env python3
"""Mesure : question vocale fang → FAQ retrouvée → réponse audio disponible ?

Pour chaque prise de `data/cabine/lot1/{langue}/questions.csv` dont le WAV cabine
existe, le script rejoue la chaîne d'Ayem :

1. texte de la question (colonne `transcript`, ce qui a réellement été dit) ;
2. avec `--stt`, transcription du WAV par le STT configuré (`app.voice.transcribe_audio`,
   clé API requise dans `api/.env`), puis réparation `repair_spoken_text` ;
3. détection de langue, recherche `app.knowledge.search(language="fang")`, rang de la
   bonne FAQ (`faq_id`) dans les 3 premiers résultats ;
4. présence d'une réponse audio pour cette FAQ (`app.canned_audio`).

Sortie : `data/cabine/lot1/{langue}/mesure_reconnaissance.csv` + résumé console.
Le mode `transcript` mesure la recherche seule ; le mode `stt` mesure la chaîne
complète. Les prises du jeu `test` sont comptées à part quand il y en a.

Usage : python3 scripts/voice_fang/measure_recognition.py --langue fang [--stt] [--out chemin]
"""

from __future__ import annotations

import argparse
import csv
import sys
from collections import Counter
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
API = ROOT / "api"
CABINE = ROOT / "data" / "cabine"
sys.path.insert(0, str(API))

try:
    from dotenv import load_dotenv

    load_dotenv(ROOT / ".env")
    load_dotenv(API / ".env")
except ImportError:  # pragma: no cover
    pass

import os  # noqa: E402

_pre = argparse.ArgumentParser(add_help=False)
_pre.add_argument("--no-phonetic", action="store_true")
_pre.add_argument("--index-takes", choices=["0", "1"], default="1")
_pre_args, _ = _pre.parse_known_args()
if _pre_args.no_phonetic:
    os.environ["FANG_PHONETIC_SEARCH"] = "0"
os.environ["FANG_INDEX_TAKES"] = _pre_args.index_takes

from app import canned_audio  # noqa: E402
from app.knowledge import reload_docs, search  # noqa: E402
from app.language import detect_language  # noqa: E402
from app.stt_repair import repair_spoken_text  # noqa: E402

FIELDS = [
    "question_id", "faq_id", "speaker_id", "jeu", "mode", "texte", "langue_detectee",
    "faq_top", "score_top", "rang", "reponse_audio", "moteur_stt",
]


# Confusions typiques du STT générique sur le fang (orthographe à la française).
_ASR_NOISE = (
    ("wué", "oué"), ("wè", "oué"), ("mwann", "mouane"), ("mwaan", "mouane"), ("mwan", "mouan"),
    ("lôme", "lomé"), ("yè", "yé"), ("tant yè", "tantié"), ("kà", "ka"), ("tuii", "toui"),
    ("ngue", "ngué"), ("gue-ki", "guéki"), ("yaan", "yan"), ("kùmù", "koumou"), ("sôme", "somé"),
    ("ne tant", "n'étant"), ("a-ne", "ané"), ("o-ne", "oné"), ("dzo", "zo"), ("ye", "yé"),
)


def asr_noise(text: str) -> str:
    """Perturbation déterministe imitant le STT : à défaut de clé STT, mesure la robustesse."""
    out = text
    for a, b in _ASR_NOISE:
        out = out.replace(a, b)
    return out


def _rank(hits, faq_id: str) -> int:
    for i, (doc, _score) in enumerate(hits, start=1):
        if doc.source_type == "faq_lexicon" and doc.doc_id == faq_id:
            return i
    return 0


def _evaluate(row: dict, text: str, mode: str, language: str, engine: str = "") -> dict:
    text = (text or "").strip()
    hits = search(text, language=language, limit=3) if text else []
    top = hits[0][0] if hits else None
    rec = canned_audio.find(row["faq_id"], language)
    return {
        "question_id": row["question_id"],
        "faq_id": row["faq_id"],
        "speaker_id": row["speaker_id"],
        "jeu": row.get("jeu") or "",
        "mode": mode,
        "texte": text,
        "langue_detectee": detect_language(text) if text else "",
        "faq_top": (top.doc_id or top.title) if top else "",
        "score_top": f"{hits[0][1]:.2f}" if hits else "",
        "rang": _rank(hits, row["faq_id"]),
        "reponse_audio": rec.engine if rec else "aucune",
        "moteur_stt": engine,
    }


def _summary(results: list[dict], language: str) -> None:
    by_mode: dict[str, list[dict]] = {}
    for r in results:
        by_mode.setdefault(r["mode"], []).append(r)
    for mode, rows in by_mode.items():
        n = len(rows)
        top1 = sum(1 for r in rows if r["rang"] == 1)
        top3 = sum(1 for r in rows if 1 <= r["rang"] <= 3)
        lang_ok = sum(1 for r in rows if r["langue_detectee"] == language)
        full = sum(1 for r in rows if r["rang"] == 1 and r["reponse_audio"] != "aucune")
        print(f"\n[{mode}] {n} prises")
        print(f"  langue détectée = {language} : {lang_ok}/{n}")
        print(f"  bonne FAQ en 1er : {top1}/{n}   dans les 3 premiers : {top3}/{n}")
        print(f"  bonne FAQ + réponse audio disponible : {full}/{n}")
        jeux = Counter(r["jeu"] for r in rows)
        if len(jeux) > 1:
            for jeu, count in sorted(jeux.items()):
                ok = sum(1 for r in rows if r["jeu"] == jeu and r["rang"] == 1)
                print(f"  jeu {jeu or '(vide)'} : {ok}/{count} en 1er")
        misses = [r for r in rows if r["rang"] != 1]
        for r in misses:
            print(f"  ✗ {r['question_id']} attendu {r['faq_id']}, obtenu {r['faq_top'] or '—'} "
                  f"(rang {r['rang'] or '>3'}) : « {r['texte'][:70]} »")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--langue", default="fang", choices=["fang", "punu"])
    ap.add_argument("--stt", action="store_true", help="transcrire les WAV (clé API requise)")
    ap.add_argument("--noise", action="store_true", help="mode supplémentaire : transcripts perturbés façon STT")
    ap.add_argument("--audio-faq", action="store_true", help="mode supplémentaire : choix direct de la FAQ par le modèle audio (clé Gemini)")
    ap.add_argument("--no-phonetic", action="store_true", help="désactiver la fusion phonétique (mesure avant)")
    ap.add_argument("--index-takes", choices=["0", "1"], default="1", help="0 = prises cabine hors index (mesure honnête)")
    ap.add_argument("--out", type=Path, default=None)
    args = ap.parse_args()

    questions = CABINE / "lot1" / args.langue / "questions.csv"
    with questions.open(encoding="utf-8-sig", newline="") as f:
        rows = [r for r in csv.DictReader(f) if (CABINE / (r.get("wav_relpath") or "")).is_file()]
    if not rows:
        print("Aucune prise avec WAV cabine — lancer lot1_convert_audio.py d'abord", file=sys.stderr)
        return 1

    reload_docs()
    canned_audio.reload()
    results: list[dict] = []
    for r in rows:
        said = r.get("transcript") or r.get("consigne_natif") or ""
        results.append(_evaluate(r, said, "transcript", args.langue))
    if args.noise:
        for r in rows:
            said = r.get("transcript") or r.get("consigne_natif") or ""
            results.append(_evaluate(r, asr_noise(said), "noise", args.langue))
    if args.stt:
        from app.voice import transcribe_audio

        try:
            transcribe_audio(b"RIFF", filename="probe.wav", language=args.langue)
        except RuntimeError as exc:
            if "requis" in str(exc):
                print(f"STT indisponible ({exc}) : mode stt ignoré, poser la clé dans .env", file=sys.stderr)
                args.stt = False
        except Exception:  # noqa: BLE001
            pass  # la sonde a atteint le service : le STT est configuré
    if args.stt:
        import time

        for n, r in enumerate(rows):
            wav = CABINE / r["wav_relpath"]
            if n:
                time.sleep(float(os.getenv("STT_MEASURE_PAUSE", "2")))  # quota par minute
            try:
                text, engine = transcribe_audio(wav.read_bytes(), filename=wav.name, language=args.langue)
            except Exception as exc:  # noqa: BLE001
                print(f"STT impossible pour {r['question_id']} : {type(exc).__name__} {str(exc)[:80]}", file=sys.stderr)
                text, engine = "", "erreur"
            results.append(_evaluate(r, repair_spoken_text(text), "stt", args.langue, engine))

    if args.audio_faq:
        import time

        from app import audio_faq

        if not audio_faq.enabled():
            print("Choix direct indisponible (GEMINI_API_KEY absente ou FANG_AUDIO_FAQ=0)", file=sys.stderr)
        else:
            for n, r in enumerate(rows):
                wav = CABINE / r["wav_relpath"]
                if n:
                    time.sleep(float(os.getenv("STT_MEASURE_PAUSE", "2")))
                try:
                    choice = audio_faq.choose_faq(wav.read_bytes(), "audio/wav", args.langue)
                except Exception as exc:  # noqa: BLE001
                    print(f"Choix direct impossible pour {r['question_id']} : {type(exc).__name__} {str(exc)[:80]}", file=sys.stderr)
                    choice = None
                rec = canned_audio.find(r["faq_id"], args.langue)
                chosen = choice.faq_id if choice and choice.confident else ""
                results.append({
                    "question_id": r["question_id"], "faq_id": r["faq_id"], "speaker_id": r["speaker_id"],
                    "jeu": r.get("jeu") or "", "mode": "audio_faq",
                    "texte": (choice.heard if choice else ""),
                    "langue_detectee": args.langue if chosen else "",
                    "faq_top": chosen or (choice.faq_id if choice else ""),
                    "score_top": f"{choice.confidence:.2f}" if choice else "",
                    "rang": 1 if chosen == r["faq_id"] else 0,
                    "reponse_audio": rec.engine if rec else "aucune",
                    "moteur_stt": choice.engine if choice else "erreur",
                })

    out = args.out or (CABINE / "lot1" / args.langue / "mesure_reconnaissance.csv")
    with out.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        w.writeheader()
        w.writerows(results)
    mode = ("sans" if args.no_phonetic else "avec") + " fusion phonétique, prises " + ("dans" if args.index_takes == "1" else "hors") + " index"
    shown = out.relative_to(ROOT) if out.is_relative_to(ROOT) else out
    print(f"{len(rows)} prises évaluées le {date.today().isoformat()} ({mode}) → {shown}")
    _summary(results, args.langue)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
