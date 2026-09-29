"""Longueur des réponses : texte complet, voix condensée par phrases, repli propre."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.agent_graph import _sanitize_spoken, _sanitize_text, condense_for_speech  # noqa: E402
from app.guardrails import strip_prompt_leakage  # noqa: E402
from app.knowledge import clean_fallback_text  # noqa: E402
from app.llm_router import max_output_tokens  # noqa: E402
from app.nlu import classify_request  # noqa: E402

LONG = (
    "Les frais de retrait sans carte dépendent du montant. "
    "Pour un montant entre 5 000 et 160 000 FCFA, les frais sont de 3 %. "
    "Au-delà, ils sont plafonnés à 5 000 FCFA. "
    "Le retrait se fait auprès d'un distributeur agréé avec le code reçu par SMS. "
    "Composez *555# puis choisissez Retrait pour générer le code. "
    "Le code est valable trente minutes et ne doit être communiqué qu'au distributeur."
)


def test_full_text_is_not_capped():
    long_text = " ".join(["Phrase complète numéro %d." % i for i in range(120)])
    assert len(_sanitize_text(long_text)) > 900
    assert len(_sanitize_spoken(long_text)) <= 900


def test_condense_keeps_whole_sentences_and_ussd():
    spoken = condense_for_speech(LONG, max_chars=200)
    assert spoken.endswith(".")
    assert spoken.count(".") >= 2
    assert len(spoken) <= 260
    assert "*555#" in condense_for_speech(LONG, max_chars=330)
    assert condense_for_speech("Court.") == "Court."


def test_fallback_text_drops_english_boilerplate():
    raw = (
        "Frais: 8 % (Pourcentage). Sécurité : Never request or disclose a PIN, password, "
        "OTP, or biometric data. The user must verify transaction details and confirm only "
        "through the secure Moov Money flow."
    )
    assert clean_fallback_text(raw) == "Frais: 8 % (Pourcentage)."


def test_transaction_limit_is_information_not_history():
    out = classify_request("Quels sont les plafonds de transaction sur Moov Money ?")
    assert out.kind == "information"
    assert out.handler != "transactions"


def test_output_budget_default(monkeypatch):
    monkeypatch.delenv("LLM_MAX_OUTPUT_TOKENS", raising=False)
    assert max_output_tokens() == 1200
    monkeypatch.setenv("LLM_MAX_OUTPUT_TOKENS", "100")
    assert max_output_tokens() == 256


def test_protocol_reasoning_is_stripped():
    leaked = (
        "Bonjour. Je suis Ayem, votre assistante Moov Money. 1) Intention : INFORMATION "
        "2) Plan : Répondre sur les plafonds. La documentation ne contient pas cette information. "
        "3) Réponse : Je n'ai pas d'informations sur les plafonds. Composez le 222."
    )
    out = strip_prompt_leakage(leaked)
    assert out.startswith("Je n'ai pas d'informations")
    assert "Intention" not in out and "Plan" not in out
    clean = "Les frais sont de 3 %. Composez *555#."
    assert strip_prompt_leakage(clean) == clean


def test_bare_number_answer_is_replaced(monkeypatch):
    from app import agent_graph

    state = {
        "language": "fr", "draft": "222", "approved": True, "knowledge": "x",
        "top_score": 1.0, "request_kind": "information", "steps": [], "providers_used": [],
    }
    out = agent_graph.node_reformulate(state)
    assert "guardrail_too_short" in out["steps"]
    assert len(out["final"]) > 40 and "222" in out["final"]
