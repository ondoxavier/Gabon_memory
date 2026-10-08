"""POC fang : canned validé, pas d'invention, filet FR hors corpus."""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.assistant import compose_chat  # noqa: E402
from app.knowledge import reload_docs, search  # noqa: E402
from app.language import (  # noqa: E402
    FANG_CLOSE,
    FANG_POC,
    FANG_UNKNOWN,
    INTRO_FANG,
    coerce_llm_language,
    detect_language,
    frame_reply,
    tts_language,
)
from app.live_ws import _system_instruction  # noqa: E402


def _chat(text: str):
    return compose_chat(
        text,
        conversation_id=None,
        user_id=None,
        language_hint="auto",
        include_audio=False,
    )


def test_fang_poc_file_has_demo_script():
    assert FANG_POC.get("status") == "validated"
    script = FANG_POC.get("demo_script") or []
    assert len(script) == 9
    path = Path(__file__).resolve().parents[1] / "knowledge" / "fang_poc.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    assert data["demo_script"][0]["user"] == "Mbolo"
    assert data["demo_script"][-1]["expect"] == "fallback_fr"
    assert any(s.get("expect") == "thanks" for s in data["demo_script"])
    assert "ewoualah Ayem" in (data.get("fallbacks") or {}).get("intro", "")
    obone = data.get("obone_demo_script") or []
    assert len(obone) >= 6
    assert any("Pass Data" in (s.get("user") or "") or "internet" in (s.get("user") or "").lower() for s in obone)
    assert any(s.get("expect") == "escalate" for s in obone)


def test_coerce_keeps_fang():
    assert coerce_llm_language("fang") == "fang"
    assert coerce_llm_language("punu") == "fr"
    # « fang » déclenche la respellisation avant synthèse ; les autres
    # vernaculaires n'ont pas de corpus et repassent en français.
    assert tts_language("fang") == "fang"
    assert tts_language("punu") == "fr"


def test_live_prompt_asks_fang_reply():
    text = _system_instruction("fang", "")
    assert "RÉPONDS EN FANG" in text or "Réponds EN FANG" in text or "RÉPONDS EN FANG" in text.upper()
    assert "[FANG validé]" in text or "FANG validé" in text
    assert "guess abime" not in text.lower()
    assert FANG_UNKNOWN.strip(" :")[:12] in text or "foulassi" in text.lower()
    assert FANG_CLOSE[:8] in text or "ferme par" in text.lower()
    assert "lis à voix haute en français" not in text.lower()


def test_greeting_mbolo_replies_in_fang():
    # Règle voix (8 oct. 2026) : une salutation fang seule reçoit la présentation
    # enregistrée d'OBIANG, elle-même une salutation, avec son fichier.
    out = _chat("Mbolo")
    assert out.detectedLanguage == "fang"
    assert out.language == "fang"
    assert out.engine == "fang-demo-canned"
    assert out.persona and out.persona["id"] == "obiang"
    assert out.message.startswith("Mbolo")
    assert "OBIANG" in out.message


def test_222_serves_validated_fang():
    reload_docs()
    out = _chat("Ma koumou allouai 222")
    assert out.detectedLanguage == "fang"
    assert out.language == "fang"
    assert "222" in out.message
    assert out.engine == "fang-canned"
    assert "foulassi" not in out.message.lower()


def test_obone_pass_data_fang_not_intro():
    reload_docs()
    out = _chat("Ma koumou Pass Data *555*4#")
    assert out.detectedLanguage == "fang"
    assert out.engine == "fang-canned"
    compact = "*555*4#" in out.message.replace(" ", "")
    assert compact or ("555" in out.message and "Pass Data" in out.message)
    assert "ewoualah" not in out.message.lower()


def test_unknown_fallback_has_no_guess_abime():
    assert "guess abime" not in FANG_UNKNOWN.lower()
    assert "guess abime" not in (FANG_POC.get("fallbacks") or {}).get("unknown", "").lower()
    assert "guess abime" not in FANG_CLOSE.lower()


def test_frame_reply_opens_and_closes_in_fang():
    out = frame_reply("Composez le 222 depuis un mobile Moov.", "fang")
    assert out.lower().startswith("ma kobo foulassi")
    assert "guess abime" not in out.lower()
    assert out.rstrip().endswith("?") or "o bele dzam" in out.lower()
    assert out.lower().rstrip(" ?").endswith("affe")
    assert out.lower().count("o bele dzam") == 1
    assert "222" in out
    # Idempotent
    assert frame_reply(out, "fang") == out


def test_fang_close_not_used_outside_fang():
    leaked = "Votre solde Moov Money est de 4 200 FCFA. O bele dzam à affe ?"
    assert "bele dzam" not in frame_reply(leaked, "fr").lower()
    assert "bele dzam" not in frame_reply(leaked, "en").lower()
    punu = frame_reply(leaked, "punu")
    assert "bele dzam" not in punu.lower()
    fr_prompt = _system_instruction("fr", "")
    assert FANG_CLOSE not in fr_prompt
    en_prompt = _system_instruction("en", "")
    assert FANG_CLOSE not in en_prompt
    out = _chat("Bonjour")
    assert out.detectedLanguage == "fr"
    assert "bele dzam" not in out.message.lower()


def test_out_of_corpus_falls_back_to_french():
    out = _chat("Nlem nzame nkukuma mininga mongo eyong dzal")
    assert out.detectedLanguage == "fang"
    assert "guess abime" not in out.message.lower()
    assert (
        FANG_UNKNOWN.rstrip(" .") in out.message
        or "foulassi" in out.message.lower()
        or "Ma se yem" in out.message
    )
    if out.engine == "fang-fallback":
        assert FANG_CLOSE.rstrip(" ?")[:12].lower() in out.message.lower() or "bele dzam" in out.message.lower()
    assert out.engine in {"fang-fallback", "clarify", "langgraph-faq", "fang-canned"}


def test_search_finds_fang_faq():
    reload_docs()
    hits = search("Ma koumou allouai 222", language="fang", limit=4)
    assert hits
    titles = [d.title for d, _ in hits]
    assert any("222" in t or "Contact" in t or "conseiller" in t.lower() for t in titles)
    assert any(d.content_fang.strip() for d, _ in hits)


def test_demo_script_utterances_detected_as_fang():
    for step in FANG_POC.get("demo_script") or []:
        user = step["user"]
        assert detect_language(user) == "fang", user
