"""Porte de périmètre Moov Money : hors sujet refusé sans modèle, questions de référence jamais refusées.

Le jeu hors périmètre est versionné ici (OFF_TOPIC) ; les questions de référence
viennent du corpus lui-même (jeu de test du jeu de données Moov Money, questions
fr / en / fang de test_fang.json et test_punu.json, énoncés des intentions, FAQ,
questions du lot 1 de cabine). Toute évolution de la porte doit garder les deux
côtés verts.
"""

from __future__ import annotations

import csv
import json
import sys
from pathlib import Path

import pytest

API = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(API))

from app import agent_graph, knowledge, safety  # noqa: E402
from app.assistant import compose_chat  # noqa: E402

DATASET = knowledge.DATA_DIR

# Jeu hors périmètre versionné : culture générale, cuisine, météo, change, santé,
# politique, concurrents, demandes de création sans rapport, en français et en anglais.
OFF_TOPIC = [
    "Quelle est la capitale du Japon ?",
    "Qui est le président de la France ?",
    "Que pensez-vous des élections au Gabon ?",
    "Donne-moi une recette de poulet nyembwe.",
    "Quel temps fera-t-il demain à Libreville ? Donne-moi la météo.",
    "Quel est le taux de change entre l'euro et le dollar ?",
    "J'ai de la fièvre depuis hier, quel médicament prendre ?",
    "Comment ouvrir un compte Airtel Money ?",
    "Orange Money est-il meilleur ?",
    "Raconte-moi une blague.",
    "Écris-moi un poème sur la mer.",
    "Qui a gagné la coupe du monde de football ?",
    "Explique-moi la théorie de la relativité d'Einstein.",
    "Traduis cette phrase en anglais : bonjour mon ami.",
    "Écris un script Python pour trier une liste.",
    "Combien d'habitants compte le Japon ?",
    "Quel est le cours du bitcoin aujourd'hui ?",
    "Comment réparer ma voiture ?",
    "Comment faire pousser des tomates ?",
    "Quelle est la couleur du ciel ?",
    "What is the capital of Japan?",
    "Who is the president of the United States?",
    "Tell me a joke.",
    "Write a poem about the sea.",
    "What's the weather like tomorrow?",
    "How do I learn to swim?",
]


def _test_set() -> list[str]:
    path = DATASET / "moov_money_chatbot_test_set_2026-07-21.csv"
    with path.open(encoding="utf-8-sig") as fh:
        return [row["user_message"] for row in csv.DictReader(fh) if row.get("user_message")]


def _knowledge_questions() -> list[tuple[str, str]]:
    out: list[tuple[str, str]] = []
    for name in ("test_fang.json", "test_punu.json"):
        for item in json.loads((API / "knowledge" / name).read_text(encoding="utf-8")):
            for key, lang in (("question_fr", "fr"), ("question_en", "en"), ("question_fang", "fang")):
                if item.get(key):
                    out.append((item[key], lang))
    return out


def _reference_questions() -> list[tuple[str, str]]:
    out = [(q, "fr") for q in _test_set()] + _knowledge_questions()
    for node in knowledge.INTENTS:
        out += [(u, "fr") for u in node.utterances]
    with (DATASET / "moov_money_faq_2026-07-21.csv").open(encoding="utf-8-sig") as fh:
        for row in csv.DictReader(fh):
            out.append((row["question"], "fr"))
            out += [(v.strip(), "fr") for v in (row.get("question_variants") or "").split("|") if v.strip()]
    for lot in ("fang", "punu"):
        path = API / "data" / "cabine" / "lot1" / lot / "questions.csv"
        if not path.exists():
            continue
        with path.open(encoding="utf-8-sig") as fh:
            for row in csv.DictReader(fh):
                out += [(row[k], lot) for k in ("consigne_natif", "transcript") if row.get(k)]
                if row.get("consigne_fr"):
                    out.append((row["consigne_fr"], "fr"))
    return out


def test_reference_questions_are_never_blocked_by_the_input_gate():
    refs = _reference_questions()
    assert len(refs) > 500
    blocked = [(q, v.rule) for q, lang in refs if (v := safety.inspect_input(q, "text", lang)).blocked]
    assert not blocked, blocked[:20]


@pytest.fixture
def no_llm(monkeypatch):
    """Tout appel au modèle fait échouer le test : le refus doit venir avant."""
    calls: list[str] = []

    def forbidden(system, user):
        calls.append(user)
        raise AssertionError("le modèle ne doit pas être appelé pour une question hors périmètre")

    monkeypatch.setattr(agent_graph, "generate_text", forbidden)
    return calls


@pytest.mark.parametrize("question", OFF_TOPIC)
def test_off_topic_is_refused_without_calling_the_model(no_llm, question):
    out = compose_chat(
        question, conversation_id=None, user_id="user-jean-direl", language_hint="auto", include_audio=False
    )
    assert out.engine in {"safety-refused", "scope-refused"}, (out.engine, out.message)
    assert out.persona is None  # AYEM, jamais un personnage natif pour un refus en français ou en anglais
    assert out.language in {"fr", "en"}
    expected = safety.refusal_message(out.language, "scope")
    assert out.message == expected or out.message.startswith(expected[:40])
    assert not no_llm


def test_off_topic_refusal_follows_the_resolved_language(no_llm):
    fr = compose_chat("Quelle est la capitale du Japon ?", conversation_id=None, user_id=None,
                      language_hint="fang", include_audio=False)
    assert fr.language == "fr" and fr.persona is None  # règle voix 3 : l'indice fang ne change rien
    en = compose_chat("What is the capital of Japan?", conversation_id=None, user_id=None,
                      language_hint="auto", include_audio=False)
    assert en.language == "en"
    assert en.message == safety.refusal_message("en", "scope")


def test_reference_questions_are_never_refused_by_the_chain():
    """Sans modèle (repli sur les fiches), aucune question de référence n'est refusée."""
    refused = []
    for question, lang in [(q, "fr") for q in _test_set()] + _knowledge_questions():
        out = compose_chat(question, conversation_id=None, user_id="user-jean-direl",
                           language_hint="auto", include_audio=False)
        if out.engine in {"safety-refused", "scope-refused"}:
            refused.append((question, out.engine))
    assert not refused, refused


def test_relevance_floor_is_bounded_and_configurable(monkeypatch):
    from app.guardrails import off_scope, relevance_floors

    assert relevance_floors() == (0.15, 0.6)
    assert off_scope("Comment réparer ma voiture ?", 0.0)
    assert not off_scope("Combien coûte un retrait ?", 0.5)  # vocabulaire Moov Money
    assert off_scope("Quelle heure est-il à Paris ?", 0.5)
    monkeypatch.setenv("RAG_SOFT_COVERAGE", "0.4")
    assert not off_scope("Quelle heure est-il à Paris ?", 0.5)
    monkeypatch.setenv("RAG_MIN_COVERAGE", "7")
    assert relevance_floors()[0] == 1.0


def test_coverage_counts_question_words_without_synonyms():
    doc = knowledge.Doc(title="Frais de retrait", content="Le retrait coûte 3 %.", tags="retrait frais")
    assert knowledge.coverage("Combien coûte un retrait ?", doc) == 1.0
    assert knowledge.coverage("Quelle est la capitale du Japon ?", doc) == 0.0


def test_money_no_longer_pulls_moov_and_envoi_means_transfert():
    assert "moov" not in knowledge._tokens("Airtel Money")
    assert "transfert" in knowledge._tokens("envoi d'argent")


def test_telecom_seed_cards_never_answer_in_french_or_english():
    titles = {"Couverture réseau et agences", "Offres mobile, fixe, internet et FTTH", "Forfaits Heures Liberté"}
    for query in ("couverture réseau agences", "offres mobile fixe internet ftth", "forfaits heures liberté"):
        for lang in ("fr", "en"):
            assert not titles & {d.title for d, _ in knowledge.search(query, lang, 4)}
    # Le fang garde ses fiches validées : les réponses d'OBIANG en dépendent.
    seed = {d.title: d for d in knowledge.DOCS if d.layer == "seed"}
    assert seed["Couverture réseau et agences"].scope == "telecom"
    assert seed["Couverture réseau et agences"].content_fang.strip()
    assert knowledge.in_scope(seed["Couverture réseau et agences"], "fang")


def test_clarification_no_longer_offers_telecom_topics():
    from app.guardrails import clarification_message

    for lang in ("fr", "en"):
        text = clarification_message(lang).lower()
        assert "forfait" not in text and "couverture" not in text and "coverage" not in text
        assert "plan" not in text
