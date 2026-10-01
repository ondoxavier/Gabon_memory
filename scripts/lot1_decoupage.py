#!/usr/bin/env python3
"""Lot 1 cabine — découpage d'une réponse enregistrée autour de ses variables.

Une réponse comme « E solde Moov Money wué a ne {solde} Franc CFA. » est enregistrée
avec une pause à la place de la valeur. La colonne `decoupage` de reponses.csv note la
plage (secondes) que la valeur occupe : `solde=0.95-1.30`. À la lecture, Ayem retire
cette plage, prononce la valeur du moment et recolle (app.canned_audio.render).

Modes :
  --profile            affiche l'enveloppe d'énergie et la liste des pauses du WAV
  --auto-pause         propose la pause interne la plus longue pour la variable (une seule
                       variable) ; avec --write, l'enregistre
  --set solde=0.95-1.30  fixe la plage à la main (plusieurs : --set a=.. --set b=..)
  --stt                repère les chiffres prononcés avec les horodatages de mots du STT
                       (clé API dans api/.env, langue fr : les montants sont dits en français)
  --preview 12500      rend la réponse avec cette valeur et un bip à la place du TTS
                       (--preview-tts pour la vraie voix) → data/cabine/wav/preview/

Usage : python3 scripts/lot1_decoupage.py --langue fang --faq FQ-036 --profile
"""

from __future__ import annotations

import argparse
import array
import csv
import math
import os
import subprocess
import sys
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
API = ROOT / "api"
CABINE = ROOT / "data" / "cabine"
LOT = CABINE / "lot1"
sys.path.insert(0, str(API))

try:
    from dotenv import load_dotenv

    load_dotenv(ROOT / ".env")
    load_dotenv(API / ".env")
except ImportError:  # pragma: no cover
    pass

from app import canned_audio  # noqa: E402

_WIN = 0.02  # s
_PAUSE_MIN = 0.22  # s
_ON = 0.06  # seuil relatif d'énergie


def _load(path: Path) -> tuple[array.array, int]:
    with wave.open(str(path), "rb") as w:
        pcm = array.array("h")
        pcm.frombytes(w.readframes(w.getnframes()))
        return pcm, w.getframerate()


def _envelope(pcm: array.array, rate: int) -> list[float]:
    win = max(1, int(rate * _WIN))
    out = []
    for i in range(0, len(pcm) - win + 1, win):
        seg = pcm[i : i + win]
        out.append(math.sqrt(sum(x * x for x in seg) / len(seg)))
    peak = max(out) or 1.0
    return [v / peak for v in out]


def _pauses(env: list[float]) -> list[tuple[float, float]]:
    """Plages silencieuses internes (début, fin) en secondes, hors bords."""
    spans: list[tuple[float, float]] = []
    start = None
    for i, v in enumerate(env + [1.0]):
        if v < _ON and start is None:
            start = i
        elif v >= _ON and start is not None:
            spans.append((start * _WIN, i * _WIN))
            start = None
    total = len(env) * _WIN
    return [(a, b) for a, b in spans if b - a >= _PAUSE_MIN and a > 0.05 and b < total - 0.05]


def _profile(path: Path) -> None:
    pcm, rate = _load(path)
    env = _envelope(pcm, rate)
    total = len(pcm) / rate
    print(f"{path.relative_to(ROOT)} : {total:.2f} s, {rate} Hz")
    line = "".join("#" if v > 0.25 else ("." if v >= _ON else " ") for v in env)
    for off in range(0, len(line), 100):
        print(f"{off * _WIN:5.2f}s |{line[off:off + 100]}|")
    pauses = _pauses(env)
    if pauses:
        print("Pauses internes :")
        for a, b in pauses:
            print(f"  {a:.2f}-{b:.2f} s ({b - a:.2f} s)")
    else:
        print("Aucune pause interne ≥ %.2f s : réenregistrer avec un silence à la place de la valeur." % _PAUSE_MIN)


def _stt_digits(path: Path) -> list[tuple[float, float, str]]:
    """Mots chiffrés avec horodatage (Whisper via Groq / OpenAI, langue fr)."""
    import httpx

    key = os.getenv("GROQ_API_KEY") or os.getenv("OPENAI_API_KEY") or ""
    if not key:
        raise RuntimeError("GROQ_API_KEY ou OPENAI_API_KEY requis pour --stt")
    url = (
        "https://api.groq.com/openai/v1/audio/transcriptions"
        if os.getenv("GROQ_API_KEY")
        else "https://api.openai.com/v1/audio/transcriptions"
    )
    model = "whisper-large-v3" if os.getenv("GROQ_API_KEY") else "whisper-1"
    with httpx.Client(timeout=60.0) as client:
        res = client.post(
            url,
            headers={"Authorization": f"Bearer {key}"},
            files={"file": (path.name, path.read_bytes(), "audio/wav")},
            data={"model": model, "response_format": "verbose_json", "language": "fr",
                  "timestamp_granularities[]": "word"},
        )
        res.raise_for_status()
    words = res.json().get("words") or []
    out = []
    for w in words:
        token = str(w.get("word") or "").strip().lower()
        if any(ch.isdigit() for ch in token) or token in {"mille", "cent", "cents", "million", "millions"}:
            out.append((float(w.get("start") or 0), float(w.get("end") or 0), token))
    return out


def _tone_speaker(text: str) -> tuple[bytes, str]:
    rate, secs, freq = 16000, 0.6, 440.0
    pcm = array.array("h", (int(6000 * math.sin(2 * math.pi * freq * i / rate)) for i in range(int(rate * secs))))
    return canned_audio._wav_bytes(pcm, rate), "audio/wav"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--langue", default="fang", choices=["fang", "punu"])
    ap.add_argument("--faq", required=True)
    ap.add_argument("--profile", action="store_true")
    ap.add_argument("--auto-pause", action="store_true")
    ap.add_argument("--set", action="append", default=[], metavar="VAR=T1-T2")
    ap.add_argument("--stt", action="store_true")
    ap.add_argument("--write", action="store_true", help="écrire la plage proposée (auto-pause / stt)")
    ap.add_argument("--preview", metavar="VALEUR")
    ap.add_argument("--preview-tts", action="store_true", help="vraie voix pour la valeur (clé API)")
    args = ap.parse_args()

    rep_path = LOT / args.langue / "reponses.csv"
    with rep_path.open(encoding="utf-8-sig", newline="") as f:
        rd = csv.DictReader(f)
        fields, rows = list(rd.fieldnames or []), list(rd)
    row = next((r for r in rows if r["faq_id"] == args.faq), None)
    if not row:
        print(f"{args.faq} absent de {rep_path.relative_to(ROOT)}")
        return 1
    if "decoupage" not in fields:
        print("Colonne `decoupage` absente : relancer scripts/lot1_build.py")
        return 1
    wav = CABINE / row["wav_relpath"]
    if not wav.is_file():
        print(f"WAV absent : {wav.relative_to(ROOT)} (lot1_convert_audio.py)")
        return 1
    variables = canned_audio._VAR.findall(row["texte_natif"])
    print(f"{args.faq} : variables {variables or 'aucune'} ; découpage actuel « {row['decoupage']} »")
    print(f"  texte : {row['texte_natif']}")

    spans = canned_audio.parse_decoupage(row["decoupage"])
    proposed: dict[str, tuple[float, float]] = {}

    if args.profile:
        _profile(wav)

    if args.auto_pause:
        pcm, rate = _load(wav)
        pauses = _pauses(_envelope(pcm, rate))
        if not variables:
            print("Pas de variable dans le texte : rien à découper")
        elif len(variables) > 1:
            print("Plusieurs variables : utiliser --set pour chacune")
        elif not pauses:
            print("Aucune pause interne détectée")
        else:
            a, b = max(pauses, key=lambda p: p[1] - p[0])
            proposed[variables[0]] = (a, b)
            print(f"Proposition : {variables[0]}={a:.2f}-{b:.2f} (pause la plus longue)")

    if args.stt:
        hits = _stt_digits(wav)
        if hits:
            print("Chiffres prononcés : " + ", ".join(f"« {t} » {a:.2f}-{b:.2f}" for a, b, t in hits))
            if len(variables) == 1:
                proposed[variables[0]] = (hits[0][0], hits[-1][1])
                print(f"Proposition : {variables[0]}={hits[0][0]:.2f}-{hits[-1][1]:.2f}")
        else:
            print("Aucun chiffre repéré par le STT")

    for item in args.set:
        parsed = canned_audio.parse_decoupage(item)
        if not parsed:
            print(f"Plage illisible : {item} (attendu var=t1-t2)")
            return 1
        proposed.update(parsed)

    if proposed and (args.set or args.write):
        spans.update(proposed)
        row["decoupage"] = canned_audio.format_decoupage(spans)
        with rep_path.open("w", encoding="utf-8", newline="") as f:
            w = csv.DictWriter(f, fieldnames=fields)
            w.writeheader()
            w.writerows(rows)
        subprocess.run([sys.executable, str(ROOT / "scripts" / "lot1_csv_to_json.py")], check=False, capture_output=True)
        print(f"Écrit : decoupage = « {row['decoupage']} »")
    elif proposed:
        print("Non écrit (ajouter --write)")

    if args.preview is not None:
        canned_audio.reload()
        if not canned_audio.find(args.faq, args.langue):
            print("Prévisualisation impossible : ligne non jouable (note « ne pas jouer », WAV absent…)")
            return 1
        speaker = None if args.preview_tts else _tone_speaker
        values = {v: args.preview for v in variables}
        out = canned_audio.render(args.faq, values, args.langue, speak=speaker)
        if not out:
            print("Prévisualisation impossible : découpage incomplet ou valeur manquante")
            return 1
        import base64

        dst = CABINE / "wav" / "preview" / f"{row['audio_id']}_preview.wav"
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_bytes(base64.b64decode(out["audio_base64"]))
        print(f"Prévisualisation → {dst.relative_to(ROOT)} ({out['tts_engine']})")
        print(f"  texte : {out['text']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
