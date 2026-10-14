"""Correspondance phonétique entre une transcription et les questions natives connues.

Whisper écrit le fang « à la française » et coupe les mots ailleurs que le
corpus : « Eh solde w mwmw mw nem bleu ane taia » pour « E solde Moov Money
me bele a ne tant yè ». Comparer des mots ne marche pas ; comparer des
squelettes sonores sans espaces (même réduction que `fang_demo`) retrouve la
bonne fiche. Les formes connues sont les questions natives des deux corpus
(FAQ linguiste du lot 1, transcriptions des prises, corpus de démonstration).

Cette voie ne dépend d'aucun service externe : elle tient quand le modèle
audio Gemini est à sec. Garde-fou : l'énoncé doit ressembler nettement plus à
une forme native qu'à n'importe quelle question française des corpus
(« Comment ouvrir un compte Moov Money » ressemble à « …ne me wiè compte Moov
Money » par ses emprunts, mais colle à 100 % à sa version française). Mesuré le
7 oct. 2026 : avance d'au moins +0,23 sur dix transcriptions fang, au plus
-0,19 sur sept phrases françaises ; marge retenue 0,10.
"""

from __future__ import annotations

import csv
import difflib
import json
import os
from dataclasses import dataclass
from pathlib import Path

from app.fang_demo import _phonetic_line

ROOT = Path(__file__).resolve().parents[2]
API_DIR = Path(__file__).resolve().parents[1]
LOT1_DIRS = (ROOT / "data" / "cabine" / "lot1", API_DIR / "data" / "cabine" / "lot1")
MIN_SKELETON = 6


@dataclass(frozen=True)
class Form:
    faq_id: str
    language: str
    text: str
    skeleton: str


@dataclass(frozen=True)
class Match:
    faq_id: str
    language: str
    text: str
    ratio: float


def min_ratio() -> float:
    try:
        return float(os.getenv("PHONETIC_MIN_RATIO") or "0.6")
    except ValueError:
        return 0.6


def margin() -> float:
    """Avance exigée de la forme native sur la meilleure question française."""
    try:
        return float(os.getenv("PHONETIC_FRENCH_MARGIN") or "0.1")
    except ValueError:
        return 0.1


def _split_variants(raw: str) -> list[str]:
    """« Ye solde wué a ne tant yè? Ye wa yem e solde wom? » → deux formes."""
    out: list[str] = []
    for part in raw.replace("?", "?|").split("|"):
        part = part.strip()
        if part:
            out.append(part)
    return out


def _lot1_forms(language: str) -> list[Form]:
    forms: list[Form] = []
    seen: set[Path] = set()
    for base in LOT1_DIRS:
        d = base / language
        rep = d / "reponses.json"
        if rep.is_file() and rep.resolve() not in seen:
            seen.add(rep.resolve())
            try:
                for item in json.loads(rep.read_text(encoding="utf-8")).get("items") or []:
                    for variant in _split_variants(str(item.get("question_natif_ref") or "")):
                        forms.append(Form(item["faq_id"], language, variant, _phonetic_line(variant)))
            except (OSError, ValueError, KeyError):
                pass
        q = d / "questions.csv"
        if q.is_file() and q.resolve() not in seen:
            seen.add(q.resolve())
            try:
                with q.open(encoding="utf-8", newline="") as f:
                    for row in csv.DictReader(f):
                        tx = (row.get("transcript") or "").strip()
                        if tx:
                            forms.append(Form(row["faq_id"], language, tx, _phonetic_line(tx)))
            except (OSError, KeyError):
                pass
    return forms


def _demo_forms() -> list[Form]:
    from app import fang_demo

    return [Form(e.audio_id or e.title, e.language, e.question, _phonetic_line(e.question)) for e in fang_demo.entries()]


def _french_forms() -> list[str]:
    """Questions françaises des mêmes corpus : un énoncé plus proche d'elles que
    d'une forme native est du français, quel que soit le score natif."""
    out: list[str] = []
    seen: set[Path] = set()
    for base in LOT1_DIRS:
        for language in ("fang", "punu"):
            rep = base / language / "reponses.json"
            if rep.is_file() and rep.resolve() not in seen:
                seen.add(rep.resolve())
                try:
                    for item in json.loads(rep.read_text(encoding="utf-8")).get("items") or []:
                        q = str(item.get("question_fr") or "").strip()
                        if q:
                            out.append(_phonetic_line(q))
                except (OSError, ValueError):
                    pass
    for path in (
        API_DIR / "knowledge" / "test_fang.json",
        API_DIR / "knowledge" / "test_punu.json",
        API_DIR / "knowledge" / "test_myene.json",
    ):
        try:
            for case in json.loads(path.read_text(encoding="utf-8")):
                q = str(case.get("question_fr") or "").strip()
                if q:
                    out.append(_phonetic_line(q))
        except (OSError, ValueError):
            pass
    return [f for f in out if len(f) >= MIN_SKELETON]


_french_cache: tuple[str, ...] | None = None


def french_forms() -> tuple[str, ...]:
    global _french_cache
    if _french_cache is None:
        _french_cache = tuple(_french_forms())
    return _french_cache


_forms_cache: tuple[Form, ...] | None = None


def forms() -> tuple[Form, ...]:
    global _forms_cache
    if _forms_cache is None:
        collected = [f for f in (*_lot1_forms("fang"), *_lot1_forms("punu"), *_demo_forms()) if len(f.skeleton) >= MIN_SKELETON]
        _forms_cache = tuple(collected)
    return _forms_cache


def reload() -> None:
    global _forms_cache, _french_cache
    _forms_cache = None
    _french_cache = None


def match(transcript: str) -> Match | None:
    """Meilleure forme native proche de `transcript`, ou None (français, trop court, trop loin)."""
    text = (transcript or "").strip()
    if not text:
        return None
    skeleton = _phonetic_line(text)
    if len(skeleton) < MIN_SKELETON:
        return None
    best: Form | None = None
    best_ratio = 0.0
    for form in forms():
        ratio = difflib.SequenceMatcher(None, skeleton, form.skeleton).ratio()
        if ratio > best_ratio:
            best_ratio, best = ratio, form
    if best is None or best_ratio < min_ratio():
        return None
    # Un énoncé plus proche d'une question française que de la forme native est du
    # français : « Comment ouvrir un compte Moov Money » ressemble à la forme fang
    # « …ne me wiè compte Moov Money » par ses emprunts, mais colle mieux à sa version française.
    french_ratio = max(
        (difflib.SequenceMatcher(None, skeleton, f).ratio() for f in french_forms()), default=0.0
    )
    if french_ratio + margin() >= best_ratio:
        return None
    return Match(best.faq_id, best.language, best.text, best_ratio)
