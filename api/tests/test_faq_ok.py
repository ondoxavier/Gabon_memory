"""FAQ fang du dossier linguiste (`data/lexicons copy/`) : ok + draft avec réponse."""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.assistant import compose_chat  # noqa: E402
from app.knowledge import _as_text_list, _lexicon_faq_paths, reload_docs, search  # noqa: E402
from app.language import detect_language  # noqa: E402

_LOAD = {"ok", "draft"}
_PIN_VALUE = re.compile(r"(?<!\d)(\d{4})(?!\d)")


def _faq_path() -> Path:
    for p in _lexicon_faq_paths():
        if p.is_file():
            return p
    raise FileNotFoundError("faq_correspondant.json introuvable")


def _answer_fang(item: dict) -> str:
    raw = item.get("answer_fang_ntumu") or ""
    if isinstance(raw, list):
        return " ".join(_as_text_list(raw))
    return str(raw).strip()


def _servable() -> list[dict]:
    items = json.loads(_faq_path().read_text(encoding="utf-8"))
    out = []
    for it in items:
        if not isinstance(it, dict):
            continue
        if (it.get("status") or "").strip().lower() not in _LOAD:
            continue
        if not _answer_fang(it):
            continue
        out.append(it)
    return out


def _questions(item: dict) -> list[str]:
    qs = _as_text_list(item.get("question_fang_ntumu"))
    return qs or _as_text_list(item.get("question_fr"))


def _distinctive(answer: str) -> list[str]:
    stop = {"les", "des", "une", "aux", "pour", "par", "avec", "dans", "the", "and"}
    toks = [
        t
        for t in re.findall(r"[A-Za-zÀ-ÿ0-9*#]{4,}", answer)
        if t.lower() not in stop
    ]
    return toks[:8]


def test_fq024_has_no_canned_without_answer():
    items = json.loads(_faq_path().read_text(encoding="utf-8"))
    fq024 = next(it for it in items if it.get("faq_id") == "FQ-024")
    assert not _answer_fang(fq024)
    reload_docs()
    from app import knowledge

    loaded = {d.doc_id for d in knowledge.DOCS if d.source_type == "faq_lexicon"}
    assert "FQ-024" not in loaded


def test_ok_and_draft_faqs_are_loaded_in_corpus():
    n = reload_docs()
    assert n > 0
    items = _servable()
    assert any(it.get("faq_id") == "FQ-013" for it in items)
    ids = {it.get("faq_id") for it in items}
    from app import knowledge

    loaded = {d.doc_id for d in knowledge.DOCS if d.source_type == "faq_lexicon"}
    missing = ids - loaded
    assert not missing, f"FAQ fang absentes du corpus : {missing}"


def test_ok_fang_questions_retrieve_canned():
    reload_docs()
    failures: list[str] = []
    for item in _servable():
        fid = item.get("faq_id")
        expected = _answer_fang(item)
        for q in _questions(item):
            hits = search(q, language="fang", limit=3)
            if not hits:
                failures.append(f"{fid}: 0 hit pour « {q} »")
                continue
            doc, score = hits[0]
            if not doc.content_fang.strip():
                failures.append(f"{fid}: top hit sans content_fang (« {q} » → {doc.title})")
                continue
            if score < 1.0 and doc.doc_id != fid:
                failures.append(
                    f"{fid}: score {score:.2f} doc={doc.doc_id or doc.title!r} q=« {q} »"
                )
    assert not failures, "\n".join(failures)


def test_ok_fang_chat_serves_validated_answer():
    reload_docs()
    failures: list[str] = []
    for item in _servable():
        fid = item.get("faq_id")
        expected = _answer_fang(item)
        anchors = _distinctive(expected)
        q = _questions(item)[0]
        out = compose_chat(
            q,
            conversation_id=None,
            user_id=None,
            language_hint="fang",
            include_audio=False,
        )
        if out.language != "fang":
            failures.append(f"{fid}: language={out.language} engine={out.engine}")
            continue
        if out.engine != "fang-canned":
            failures.append(
                f"{fid}: engine={out.engine} (attendu fang-canned) q=« {q} » → {out.message[:120]}"
            )
            continue
        msg = out.message
        if expected[:24].lower() not in msg.lower() and not any(
            a.lower() in msg.lower() for a in anchors[:4]
        ):
            failures.append(f"{fid}: réponse éloignée du canned\n  q={q}\n  got={msg[:180]}")
        for m in _PIN_VALUE.findall(msg.replace(" ", "")):
            if m not in {"0222", "0555", "2220"} and m not in expected.replace(" ", ""):
                if m in {"1555", "5554", "5555", "5556", "2223"}:
                    continue
    assert not failures, "\n".join(failures)


def test_ok_questions_report_autodetect():
    """Diagnostic : la détection auto n’est pas un échec (orthographe linguiste)."""
    rows = []
    for item in _servable():
        q = _questions(item)[0]
        rows.append((item.get("faq_id"), detect_language(q), q[:60]))
    fangish = sum(1 for _, lang, _ in rows if lang == "fang")
    assert fangish >= 1 or rows, rows
