#!/usr/bin/env python3
"""Manifeste cabine TTS/STT — transcripts gold, aucun WAV, aucune valeur PIN.

Source : data/lexicons copy/ (linguiste). Yipunu exclu. keep_fr = français même
en session fang. Ne synthétise pas d’audio.
"""

from __future__ import annotations

import csv
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
COPY = ROOT / "data" / "lexicons copy"
OUT = ROOT / "data" / "cabine"

# PIN / PUK / OTP numériques — on garde les mots, jamais une valeur.
_PIN_VALUE = re.compile(
    r"(?i)(?:code\s+)?(?:pin|puk|otp)\s*[:\-/=]?\s*\d{3,8}"
)
_BARE_SECRET = re.compile(r"(?i)\b(?:pin|puk|otp)\s+\d{4,8}\b")

FIELDS = [
    "audio_id",
    "wav_relpath",
    "source",
    "source_id",
    "role",
    "language",
    "split",
    "keep_fr",
    "transcript",
    "lemma_fr",
    "status",
]


def _as_list(val: object) -> list[str]:
    if val is None:
        return []
    if isinstance(val, list):
        return [str(x).strip() for x in val if str(x).strip()]
    s = str(val).strip()
    return [s] if s else []


def has_secret_value(text: str) -> bool:
    t = text or ""
    return bool(_PIN_VALUE.search(t) or _BARE_SECRET.search(t))


def _fang_audio_id(audio_id: str) -> str:
    if "_fr_" in audio_id:
        return audio_id.replace("_fr_", "_fang_", 1)
    return f"{audio_id}_fang"


def _split_for(status: str, keep_fr: bool) -> str:
    if keep_fr:
        return "gold"
    st = (status or "").strip().lower()
    if st in {"ok", "validated", "keep_fr"}:
        return "gold"
    return "draft"


def _row(
    *,
    audio_id: str,
    source: str,
    source_id: str,
    role: str,
    language: str,
    split: str,
    keep_fr: bool,
    transcript: str,
    lemma_fr: str,
    status: str,
) -> dict[str, str] | None:
    text = (transcript or "").strip()
    if not text or has_secret_value(text):
        return None
    speaker_slot = "{speaker}"
    return {
        "audio_id": audio_id,
        "wav_relpath": f"wav/{speaker_slot}/{audio_id}.wav",
        "source": source,
        "source_id": source_id,
        "role": role,
        "language": language,
        "split": split,
        "keep_fr": "true" if keep_fr else "false",
        "transcript": text,
        "lemma_fr": lemma_fr,
        "status": status,
    }


def _lexicon_rows(path: Path, source: str) -> list[dict[str, str]]:
    rows: list[dict[str, str]] = []
    items = json.loads(path.read_text(encoding="utf-8"))
    for it in items:
        if not isinstance(it, dict):
            continue
        lid = (it.get("id") or "").strip()
        audio = (it.get("audio_id") or "").strip()
        if not lid or not audio:
            continue
        status = (it.get("status") or "draft").strip()
        keep = (it.get("keep_fr_in_speech") or "").strip().lower() in {
            "true",
            "1",
            "yes",
        } or status == "keep_fr"
        lemma = (it.get("lemma_fr") or "").strip()
        split = _split_for(status, keep)
        fr = (it.get("example_fr") or "").strip()
        fang = (it.get("example_fang_ntumu") or "").strip()
        r_fr = _row(
            audio_id=audio,
            source=source,
            source_id=lid,
            role="example",
            language="fr",
            split=split,
            keep_fr=keep,
            transcript=fr,
            lemma_fr=lemma,
            status=status,
        )
        if r_fr:
            rows.append(r_fr)
        # Session fang : native, ou français si keep_fr (code-switching réel).
        fang_text = fr if keep else fang
        r_fang = _row(
            audio_id=_fang_audio_id(audio),
            source=source,
            source_id=lid,
            role="example",
            language="fang",
            split=split,
            keep_fr=keep,
            transcript=fang_text,
            lemma_fr=lemma,
            status=status,
        )
        if r_fang:
            rows.append(r_fang)
    return rows


def _faq_rows(path: Path) -> list[dict[str, str]]:
    rows: list[dict[str, str]] = []
    items = json.loads(path.read_text(encoding="utf-8"))
    for it in items:
        if not isinstance(it, dict):
            continue
        fid = (it.get("faq_id") or "").strip()
        audio = (it.get("audio_id") or "").strip()
        if not fid or not audio:
            continue
        status = (it.get("status") or "draft").strip()
        split = _split_for(status, False)
        q_fr = (it.get("question_fr") or "").strip()
        a_fr = (it.get("answer_fr") or "").strip()
        q_fang = _as_list(it.get("question_fang_ntumu"))
        a_fang_raw = it.get("answer_fang_ntumu")
        a_fang = " ".join(_as_list(a_fang_raw)) if isinstance(a_fang_raw, list) else str(
            a_fang_raw or ""
        ).strip()

        pairs: list[tuple[str, str, str, str]] = [
            ("question", "fr", f"{audio}_q", q_fr),
            ("answer", "fr", f"{audio}_a", a_fr),
        ]
        fang_audio = _fang_audio_id(audio)
        for i, q in enumerate(q_fang[:3]):
            suffix = "_q" if i == 0 else f"_q{i + 1}"
            pairs.append(("question", "fang", f"{fang_audio}{suffix}", q))
        pairs.append(("answer", "fang", f"{fang_audio}_a", a_fang))

        for role, lang, aid, text in pairs:
            r = _row(
                audio_id=aid,
                source="faq",
                source_id=fid,
                role=role,
                language=lang,
                split=split,
                keep_fr=False,
                transcript=text,
                lemma_fr="",
                status=status,
            )
            if r:
                rows.append(r)
    return rows


def build_rows() -> list[dict[str, str]]:
    rows: list[dict[str, str]] = []
    rows.extend(_lexicon_rows(COPY / "lexicon_metier.json", "metier"))
    rows.extend(_lexicon_rows(COPY / "lexicon_conversationnel.json", "conversationnel"))
    rows.extend(_faq_rows(COPY / "faq_correspondant.json"))
    seen: set[str] = set()
    uniq: list[dict[str, str]] = []
    for r in rows:
        if r["audio_id"] in seen:
            continue
        seen.add(r["audio_id"])
        uniq.append(r)
    return uniq


def write_manifest(rows: list[dict[str, str]], dest: Path = OUT) -> tuple[Path, Path]:
    dest.mkdir(parents=True, exist_ok=True)
    csv_path = dest / "manifest.csv"
    json_path = dest / "manifest.json"
    with csv_path.open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=FIELDS)
        w.writeheader()
        for r in rows:
            w.writerow({k: r.get(k, "") for k in FIELDS})
    gold = sum(1 for r in rows if r["split"] == "gold")
    fang = sum(1 for r in rows if r["language"] == "fang")
    payload = {
        "dialect": "fang_ntumu",
        "sample_rate_hz": 16000,
        "format": "wav_pcm_s16le_mono",
        "speakers_min": 2,
        "note": (
            "Pas d’audio dans ce dépôt. Enregistrer {speaker}=speaker_a|speaker_b. "
            "Ne pas fine-tuner un TTS FR sur ce texte. Pas de valeur PIN/PUK/OTP."
        ),
        "counts": {
            "total": len(rows),
            "gold": gold,
            "draft": len(rows) - gold,
            "fang": fang,
            "fr": sum(1 for r in rows if r["language"] == "fr"),
        },
        "items": rows,
    }
    json_path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return csv_path, json_path


def main() -> None:
    rows = build_rows()
    csv_path, json_path = write_manifest(rows)
    n_gold = sum(1 for r in rows if r["split"] == "gold")
    n_fang = sum(1 for r in rows if r["language"] == "fang")
    print(
        f"cabine: {len(rows)} énoncés (gold={n_gold} fang={n_fang}) → "
        f"{csv_path.relative_to(ROOT)} {json_path.relative_to(ROOT)}"
    )


if __name__ == "__main__":
    main()
