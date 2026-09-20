#!/usr/bin/env python3
"""Aligne fang_ntumu / example_fang_ntumu (lexicons copy) sur le FAQ linguiste.

Ne touche pas au yipunu ni aux items keep_fr. Ne marque pas les lemmes `ok`.
"""

from __future__ import annotations

import json
import re
from collections import defaultdict
from copy import deepcopy
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
COPY = ROOT / "data" / "lexicons copy"
FAQ_PATH = COPY / "faq_correspondant.json"

EXPLICIT: dict[str, tuple[str, str]] = {
    "MM-051": ("compte Moov Money", "Ma kùmù ùaie compte Moov Money."),
    "MM-095": ("a-gnon mwann", "A-gnon mwann, a ne tant yè?"),
    "MM-075": ("lôme mwaan", "Ma kùmù lôme mwaan."),
}

PROTECTED_PREFIXES = (
    "mbolo",
    "mbolani",
    "akiba",
    "ma yem",
    "ma kobo foulassi",
    "o bele dzam",
    "o bele, dzam",
)

# Substitutions mécaniques (ordre : plus long d’abord).
_SUBS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\blôme mwan\b", re.I), "lôme mwaan"),
    (re.compile(r"\blome mwan\b", re.I), "lôme mwaan"),
    (re.compile(r"\bMa koumou\b"), "Ma kùmù"),
    (re.compile(r"\bma koumou\b"), "ma kùmù"),
    (re.compile(r"\bkoumou\b", re.I), "kùmù"),
    (re.compile(r"\byiane\b", re.I), "yaan"),
    (re.compile(r"\btôle compte\b", re.I), "ùaie compte"),
    (re.compile(r"\bO tôle\b"), "O-ne ùaie"),
    (re.compile(r"\bo tôle\b"), "o-ne ùaie"),
    (re.compile(r"\bO ne louai\b"), "O-ne louai"),
    (re.compile(r"\bo ne louai\b"), "o-ne louai"),
    (re.compile(r"\bO louai\b"), "O-ne louai"),
    (re.compile(r"\bo louai\b"), "o-ne louai"),
    (re.compile(r"^E\.\s+"), "O-oué! "),
    (re.compile(r"^E,\s+"), "O-oué! "),
]


def _as_list(val: object) -> list[str]:
    if val is None:
        return []
    if isinstance(val, list):
        return [str(x).strip() for x in val if str(x).strip()]
    s = str(val).strip()
    return [s] if s else []


def _protected(text: str) -> bool:
    t = (text or "").strip().lower()
    return any(t.startswith(p) for p in PROTECTED_PREFIXES)


def _nge_ve(text: str) -> str:
    def repl(m: re.Match[str]) -> str:
        rest = m.group(1).strip().rstrip(" ?")
        return f"Ba {rest} yè?"

    return re.sub(r"(?i)^Nge ve o\s+(.+)$", repl, text.strip())


def apply_subs(text: str) -> str:
    if not (text or "").strip():
        return text
    if _protected(text):
        return re.sub(r"\bkoumou\b", "kùmù", text, flags=re.I)
    out = _nge_ve(text)
    for pat, repl in _SUBS:
        out = pat.sub(repl, out)
    return out


def _score(lemma: str, example_fr: str, question_fr: str) -> int:
    blob = f"{lemma} {example_fr}".lower()
    q = (question_fr or "").lower()
    skip = {
        "moov",
        "money",
        "africa",
        "gabon",
        "telecom",
        "ayem",
        "mbolo",
        "assist",
    }
    toks = set(re.findall(r"[a-zà-ÿ0-9*]{4,}", blob)) - skip
    qtoks = set(re.findall(r"[a-zà-ÿ0-9*]{4,}", q)) - skip
    return len(toks & qtoks)


def pick_faq(lid: str, lemma: str, example_fr: str, by_id: dict) -> dict | None:
    cands = by_id.get(lid) or []
    if not cands:
        return None
    return max(cands, key=lambda f: _score(lemma, example_fr, f.get("question_fr") or ""))


def load_faq_index() -> dict[str, list[dict]]:
    items = json.loads(FAQ_PATH.read_text(encoding="utf-8"))
    by_id: dict[str, list[dict]] = defaultdict(list)
    for it in items:
        if not isinstance(it, dict):
            continue
        for lid in (it.get("lexicon_ids") or "").split("|"):
            lid = lid.strip()
            if lid:
                by_id[lid].append(it)
    return by_id


def align_row(row: dict, by_id: dict) -> tuple[dict, bool]:
    if (row.get("status") or "").strip().lower() == "keep_fr":
        return row, False
    if (row.get("keep_fr_in_speech") or "").strip().lower() == "true" and (
        row.get("status") or ""
    ).lower() == "keep_fr":
        return row, False

    out = deepcopy(row)
    changed = False
    lemma = row.get("lemma_fr") or ""
    example_fr = row.get("example_fr") or ""
    faq = pick_faq(row.get("id") or "", lemma, example_fr, by_id)

    fang = row.get("fang_ntumu") or ""
    example = row.get("example_fang_ntumu") or ""

    new_fang = apply_subs(fang)
    new_ex = apply_subs(example)

    if faq and not _protected(example):
        qs = _as_list(faq.get("question_fang_ntumu"))
        if qs and _score(lemma, example_fr, faq.get("question_fr") or "") >= 2:
            new_ex = qs[0]

    rid = row.get("id") or ""
    if rid in EXPLICIT:
        new_fang, new_ex = EXPLICIT[rid]

    if new_fang != fang:
        out["fang_ntumu"] = new_fang
        changed = True
    if new_ex != example:
        out["example_fang_ntumu"] = new_ex
        changed = True
    return out, changed


def align_file(path: Path, by_id: dict) -> int:
    rows = json.loads(path.read_text(encoding="utf-8"))
    n = 0
    out = []
    for row in rows:
        aligned, changed = align_row(row, by_id)
        out.append(aligned)
        n += int(changed)
    path.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return n


def main() -> None:
    by_id = load_faq_index()
    m = align_file(COPY / "lexicon_metier.json", by_id)
    c = align_file(COPY / "lexicon_conversationnel.json", by_id)
    print(f"metier changed={m} conv changed={c} faq_links={len(by_id)}")


if __name__ == "__main__":
    main()
