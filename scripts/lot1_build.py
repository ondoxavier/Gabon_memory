#!/usr/bin/env python3
"""Lot 1 cabine — gabarits de suivi fang ntumu / yipunu Ngounié.

Génère data/cabine/lot1/{fang,punu}/reponses.csv depuis les FAQ alignées
(data/lexicons/faq_correspondant.json) et les lexiques, puis les JSON
via lot1_csv_to_json.py. N'invente aucun texte natif : les colonnes
natives viennent des FAQ « ok / validated / draft » ou restent vides.
"""

from __future__ import annotations

import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LEX = ROOT / "data" / "lexicons"
OUT = ROOT / "data" / "cabine" / "lot1"

# (faq_id, priorité, question FR si absente des 40 FAQ)
SELECTION_FANG = [
    ("FQ-036", 1, None), ("FQ-004", 1, None), ("FQ-008", 1, None), ("FQ-005", 1, None),
    ("FQ-007", 1, None), ("FQ-032", 1, None), ("FQ-006", 1, None), ("FQ-010", 1, None),
    ("FQ-012", 1, None), ("FQ-013", 1, None), ("FQ-016", 1, None), ("FQ-031", 1, None),
    ("FQ-037", 1, None), ("FQ-002", 1, None), ("FQ-003", 1, None), ("FQ-030", 1, None),
    ("FQ-041", 1, "Mon code PIN est bloqué ou je l’ai oublié, que faire ?"),
    ("FQ-042", 1, "Je vois une transaction que je ne reconnais pas, je crains une fraude."),
    ("FQ-043", 1, "J’ai perdu mon téléphone ou ma carte SIM, comment protéger mon compte ?"),
    ("FQ-044", 1, "Mon transfert ou mon retrait a échoué, que se passe-t-il ?"),
    ("FQ-034", 2, None), ("FQ-039", 2, None), ("FQ-033", 2, None), ("FQ-035", 2, None),
    ("FQ-045", 2, "Peux-tu répéter ?"),
    ("FQ-046", 2, "Parle plus lentement, s’il te plaît."),
    ("FQ-047", 2, "Je n’ai pas compris."),
    ("FQ-048", 2, "Passe en français."),
]
# Dix questions yipunu : usage quotidien, réponse FR déjà écrite, un seul cas sécurité.
SELECTION_PUNU = [
    ("FQ-036", 1, None), ("FQ-004", 1, None), ("FQ-008", 1, None), ("FQ-007", 1, None),
    ("FQ-006", 1, None), ("FQ-010", 1, None), ("FQ-012", 1, None), ("FQ-002", 1, None),
    ("FQ-037", 1, None), ("FQ-035", 2, None),
]
CAT_NEW = {
    "FQ-041": "Sécurité", "FQ-042": "Sécurité", "FQ-043": "Sécurité", "FQ-044": "Réclamation",
    "FQ-045": "dialogue", "FQ-046": "dialogue", "FQ-047": "dialogue", "FQ-048": "language",
}
LANGS = {
    "fang": {"variete": "fang_ntumu", "col_native": "fang_ntumu", "col_pron": "pron_fang_practical",
             "faq_answer": "answer_fang_ntumu", "faq_question": "question_fang_ntumu"},
    "punu": {"variete": "punu_ngounie", "col_native": "punu_ngounie", "col_pron": "pron_punu_practical",
             "faq_answer": None, "faq_question": None},
}

REP_FIELDS = [
    "faq_id", "priorite", "langue", "categorie", "question_fr", "reponse_fr",
    "question_natif_ref", "texte_natif", "prononciation_practical", "statut_texte",
    "reperes_lexique", "validateur", "date_validation",
    "audio_id", "wav_relpath", "speaker_id", "date_enregistrement", "statut_audio",
    "lien_audio", "notes",
]
Q_FIELDS = [
    "question_id", "faq_id", "langue", "speaker_id", "variante", "mode", "condition",
    "consigne_fr", "consigne_natif", "transcript", "statut_transcript",
    "audio_id", "wav_relpath", "jeu", "intent_attendu",
    "date_enregistrement", "statut_audio", "lien_audio", "notes",
]

# Plan de prise par locuteur et par question : v1 lue en cabine, v2 spontanée en cabine,
# v3 spontanée au téléphone. Les locuteurs 1 à 3 amorcent la reconnaissance, le 4e sert au test.
PRISES = [(1, "lu", "cabine"), (2, "spontane", "cabine"), (3, "spontane", "telephone")]
LOCUTEURS_CLIENTS = {"fang": ["f01", "f02", "f03", "f04"], "punu": ["p01", "p02", "p03", "p04"]}
JEU_TEST = {"f04", "p04"}
VOIX_AYEM = {"fang": "ayem_fang_01", "punu": "ayem_punu_01"}
INTENTS_CSV = ROOT / "data" / "moov_money_chatbot_dataset_complete_2026-07-21" / "moov_money_intents_2026-07-21.csv"
LOC_FIELDS = [
    "speaker_id", "role", "langue", "variete", "sexe", "tranche_age", "condition",
    "consentement_date", "consentement_ref", "notes",
]


def txt(v: object) -> str:
    if isinstance(v, list):
        return " ".join(str(x) for x in v if str(x).strip())
    return str(v or "").strip()


def load_json_items(path: Path) -> list[dict]:
    d = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(d, list):
        return d
    return d.get("items") or next(v for v in d.values() if isinstance(v, list))


def build_lexicon_index() -> dict[str, dict]:
    idx: dict[str, dict] = {}
    for name in ("lexicon_metier.json", "lexicon_conversationnel.json"):
        for it in load_json_items(LEX / name):
            idx[it["id"]] = it
    return idx


def reperes(lexicon_ids: str, lang: str, idx: dict[str, dict]) -> str:
    """Lemmes liés à la FAQ, avec leur forme native et son statut (jamais présenté comme validé)."""
    spec = LANGS[lang]
    parts = []
    for lid in [x.strip() for x in (lexicon_ids or "").split("|") if x.strip()]:
        it = idx.get(lid)
        if not it:
            continue
        native = txt(it.get(spec["col_native"]))
        if not native:
            continue
        parts.append(f"{lid} {txt(it.get('lemma_fr'))} → {native} ({txt(it.get('status'))})")
    return " ; ".join(parts)


def build_reponses(lang: str, selection: list, faq: dict[str, dict], idx: dict[str, dict]) -> list[dict]:
    spec = LANGS[lang]
    rows = []
    for fid, prio, qfr in selection:
        src = faq.get(fid)
        num = fid.split("-")[1]
        if src:
            cat, question, rep_fr = src["category"], src["question_fr"], txt(src["answer_fr"])
            natif = txt(src.get(spec["faq_answer"])) if spec["faq_answer"] else ""
            q_ref = txt(src.get(spec["faq_question"])) if spec["faq_question"] else ""
            statut = src["status"] if natif else "a_traduire"
            rep_lex = reperes(txt(src.get("lexicon_ids")), lang, idx)
        else:
            cat, question, rep_fr, natif, q_ref, statut, rep_lex = CAT_NEW[fid], qfr, "", "", "", "a_rediger", ""
        rows.append({
            "faq_id": fid, "priorite": prio, "langue": lang, "categorie": cat,
            "question_fr": question, "reponse_fr": rep_fr, "question_natif_ref": q_ref,
            "texte_natif": natif, "prononciation_practical": "", "statut_texte": statut,
            "reperes_lexique": rep_lex, "validateur": "", "date_validation": "",
            "audio_id": f"fq_{lang}_{num}", "wav_relpath": f"wav/ayem_{lang}/fq_{lang}_{num}.wav",
            "speaker_id": VOIX_AYEM[lang], "date_enregistrement": "", "statut_audio": "a_enregistrer",
            "lien_audio": "", "notes": "",
        })
    return rows


def load_intent_names() -> dict[str, str]:
    names: dict[str, str] = {}
    with INTENTS_CSV.open(encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            names[row["intent_id"].strip()] = row["intent_name"].strip()
    return names


def build_questions(lang: str, selection: list, faq: dict[str, dict], intents: dict[str, str]) -> list[dict]:
    spec = LANGS[lang]
    rows = []
    for fid, _prio, qfr in selection:
        src = faq.get(fid)
        num = fid.split("-")[1]
        question = src["question_fr"] if src else qfr
        natif = txt(src.get(spec["faq_question"])) if (src and spec["faq_question"]) else ""
        intent = ""
        if src:
            ids = [x.strip() for x in txt(src.get("intent_ids")).split("|") if x.strip()]
            intent = "|".join(intents.get(i, i) for i in ids)
        for spk in LOCUTEURS_CLIENTS[lang]:
            for variante, mode, condition in PRISES:
                qid = f"fq_{lang}_{num}_q_{spk}_v{variante}"
                rows.append({
                    "question_id": qid, "faq_id": fid, "langue": lang, "speaker_id": spk,
                    "variante": variante, "mode": mode, "condition": condition,
                    "consigne_fr": question, "consigne_natif": natif if mode == "lu" else "",
                    "transcript": "", "statut_transcript": "brut",
                    "audio_id": qid, "wav_relpath": f"wav/clients_{lang}/{spk}/{qid}.wav",
                    "jeu": "test" if spk in JEU_TEST else "exemple", "intent_attendu": intent,
                    "date_enregistrement": "", "statut_audio": "a_enregistrer",
                    "lien_audio": "", "notes": "",
                })
    return rows


def build_locuteurs(lang: str) -> list[dict]:
    variete = LANGS[lang]["variete"]
    base = {"langue": lang, "variete": variete, "sexe": "", "tranche_age": "",
            "consentement_date": "", "consentement_ref": "", "notes": ""}
    rows = [{"speaker_id": VOIX_AYEM[lang], "role": "ayem", "condition": "cabine", **base}]
    for spk in LOCUTEURS_CLIENTS[lang]:
        rows.append({"speaker_id": spk, "role": "client", "condition": "cabine|telephone",
                     "notes": "jeu test" if spk in JEU_TEST else "", **{k: v for k, v in base.items() if k != "notes"}})
    return rows


def has_data(path: Path) -> bool:
    if not path.exists():
        return False
    with path.open(encoding="utf-8", newline="") as f:
        return any(True for _ in csv.DictReader(f))


def write_csv(path: Path, fields: list[str], rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        w.writerows(rows)


def main() -> None:
    faq = {i["faq_id"]: i for i in load_json_items(LEX / "faq_correspondant.json")}
    idx = build_lexicon_index()
    intents = load_intent_names()
    for lang, selection in (("fang", SELECTION_FANG), ("punu", SELECTION_PUNU)):
        d = OUT / lang
        write_csv(d / "reponses.csv", REP_FIELDS, build_reponses(lang, selection, faq, idx))
        # questions / locuteurs : générés seulement s'ils sont vides, pour ne jamais écraser une saisie
        if not has_data(d / "questions.csv"):
            write_csv(d / "questions.csv", Q_FIELDS, build_questions(lang, selection, faq, intents))
        if not has_data(d / "locuteurs.csv"):
            write_csv(d / "locuteurs.csv", LOC_FIELDS, build_locuteurs(lang))
        print(f"{lang}: {len(selection)} réponses → {d}")


if __name__ == "__main__":
    main()
