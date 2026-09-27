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
    "transcript", "statut_transcript", "audio_id", "wav_relpath", "jeu", "intent_attendu",
    "date_enregistrement", "statut_audio", "lien_audio", "notes",
]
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
            "speaker_id": "", "date_enregistrement": "", "statut_audio": "a_enregistrer",
            "lien_audio": "", "notes": "",
        })
    return rows


def write_csv(path: Path, fields: list[str], rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        w.writerows(rows)


def main() -> None:
    faq = {i["faq_id"]: i for i in load_json_items(LEX / "faq_correspondant.json")}
    idx = build_lexicon_index()
    for lang, selection in (("fang", SELECTION_FANG), ("punu", SELECTION_PUNU)):
        d = OUT / lang
        write_csv(d / "reponses.csv", REP_FIELDS, build_reponses(lang, selection, faq, idx))
        for name, fields in (("questions.csv", Q_FIELDS), ("locuteurs.csv", LOC_FIELDS)):
            if not (d / name).exists():  # ne jamais écraser une saisie d'équipe
                write_csv(d / name, fields, [])
        print(f"{lang}: {len(selection)} réponses → {d}")


if __name__ == "__main__":
    main()
