#!/usr/bin/env python3
"""Lot 1 cabine — gabarits de suivi fang ntumu / yipunu Ngounié.

Génère et complète data/cabine/lot1/{fang,punu}/reponses.csv et questions.csv
depuis les FAQ alignées (data/lexicons/faq_correspondant.json) et les lexiques.
Fusion, jamais écrasement : une ligne déjà renseignée par l'équipe est conservée
telle quelle ; seules les lignes manquantes sont ajoutées.
N'invente aucun texte natif.

Périmètre (colonne `perimetre`) :
  moov_money  service Moov Money (compte, transfert, dépôt, retrait, factures payées
              via Moov Money, plafonds, sécurité, réclamation, support, agence)
  telecom     produit Moov Télécom (crédit, pass data / voix), même acheté via Moov Money ;
              hors lot assistant sauf décision contraire
  assistant   dialogue avec Ayem (salutations, langue, identité, reformulation)
Les grilles de questions ne sont générées que pour moov_money et assistant.
"""

from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LEX = ROOT / "data" / "lexicons"
OUT = ROOT / "data" / "cabine" / "lot1"
INTENTS_CSV = ROOT / "data" / "moov_money_chatbot_dataset_complete_2026-07-21" / "moov_money_intents_2026-07-21.csv"

PERIMETRE = {
    "moov_money": ["FQ-002", "FQ-003", "FQ-004", "FQ-005", "FQ-006", "FQ-007", "FQ-008",
                   "FQ-013", "FQ-016", "FQ-030", "FQ-031", "FQ-032", "FQ-035", "FQ-036",
                   "FQ-037", "FQ-041", "FQ-042", "FQ-043", "FQ-044"],
    "telecom": ["FQ-010", "FQ-011", "FQ-012", "FQ-015", "FQ-038"],
    "assistant": ["FQ-033", "FQ-034", "FQ-039", "FQ-045", "FQ-046", "FQ-047", "FQ-048"],
}
PERIMETRE_OF = {fid: p for p, ids in PERIMETRE.items() for fid in ids}

# (faq_id, priorité, question FR si absente des 40 FAQ). Priorité 3 = hors lot assistant.
SELECTION_FANG = [
    ("FQ-036", 1, None), ("FQ-004", 1, None), ("FQ-008", 1, None), ("FQ-005", 1, None),
    ("FQ-007", 1, None), ("FQ-032", 1, None), ("FQ-006", 1, None), ("FQ-013", 1, None),
    ("FQ-016", 1, None), ("FQ-031", 1, None), ("FQ-037", 1, None), ("FQ-002", 1, None),
    ("FQ-003", 1, None), ("FQ-030", 1, None),
    ("FQ-041", 1, "Mon code PIN est bloqué ou je l’ai oublié, que faire ?"),
    ("FQ-042", 1, "Je vois une transaction que je ne reconnais pas, je crains une fraude."),
    ("FQ-043", 1, "J’ai perdu mon téléphone ou ma carte SIM, comment protéger mon compte ?"),
    ("FQ-044", 1, "Mon transfert ou mon retrait a échoué, que se passe-t-il ?"),
    ("FQ-034", 2, None), ("FQ-039", 2, None), ("FQ-033", 2, None), ("FQ-035", 2, None),
    ("FQ-045", 2, "Peux-tu répéter ?"),
    ("FQ-046", 2, "Parle plus lentement, s’il te plaît."),
    ("FQ-047", 2, "Je n’ai pas compris."),
    ("FQ-048", 2, "Passe en français."),
    # Télécom via Moov Money : conservés car déjà enregistrés, hors lot assistant.
    ("FQ-010", 3, None), ("FQ-012", 3, None),
]
# Dix questions yipunu, toutes Moov Money sauf FQ-035 (sécurité) : usage quotidien, réponse FR existante.
SELECTION_PUNU = [
    ("FQ-036", 1, None), ("FQ-004", 1, None), ("FQ-008", 1, None), ("FQ-007", 1, None),
    ("FQ-006", 1, None), ("FQ-005", 1, None), ("FQ-003", 1, None), ("FQ-002", 1, None),
    ("FQ-037", 1, None), ("FQ-035", 2, None),
]
CAT_NEW = {
    "FQ-041": "Sécurité", "FQ-042": "Sécurité", "FQ-043": "Sécurité", "FQ-044": "Réclamation",
    "FQ-045": "dialogue", "FQ-046": "dialogue", "FQ-047": "dialogue", "FQ-048": "language",
}
LANGS = {
    "fang": {"variete": "fang_ntumu", "col_native": "fang_ntumu",
             "faq_answer": "answer_fang_ntumu", "faq_question": "question_fang_ntumu"},
    "punu": {"variete": "punu_ngounie", "col_native": "punu_ngounie",
             "faq_answer": None, "faq_question": None},
}
VOIX_AYEM = {"fang": "ayem_fang_01", "punu": "ayem_punu_01"}
# Plan de prise par question et par locuteur : q1 lue (question native du tableau), q2 spontanée.
PRISES = [(1, "lu", "cabine"), (2, "spontane", "cabine")]
LOCUTEURS_DEFAUT = {"fang": ["f01"], "punu": ["p01"]}

REP_FIELDS = [
    "faq_id", "priorite", "perimetre", "langue", "categorie", "question_fr", "reponse_fr",
    "question_natif_ref", "texte_natif", "prononciation_practical", "decoupage", "statut_texte",
    "reperes_lexique", "validateur", "date_validation",
    "audio_id", "wav_relpath", "speaker_id", "date_enregistrement", "statut_audio",
    "lien_audio", "notes",
]
Q_FIELDS = [
    "question_id", "faq_id", "perimetre", "langue", "speaker_id", "variante", "mode", "condition",
    "consigne_fr", "consigne_natif", "transcript", "statut_transcript",
    "audio_id", "wav_relpath", "jeu", "intent_attendu",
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


def question_id(lang: str, fid: str, spk: str, variante: int) -> str:
    return f"fq_{lang}_{fid.split('-')[1]}_{spk}_q{variante}"


def load_json_items(path: Path) -> list[dict]:
    d = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(d, list):
        return d
    return d.get("items") or next(v for v in d.values() if isinstance(v, list))


def read_csv(path: Path) -> list[dict]:
    if not path.exists():
        return []
    with path.open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def write_csv(path: Path, fields: list[str], rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields, extrasaction="ignore")
        w.writeheader()
        for r in rows:
            w.writerow({k: r.get(k, "") for k in fields})


def build_lexicon_index() -> dict[str, dict]:
    idx: dict[str, dict] = {}
    for name in ("lexicon_metier.json", "lexicon_conversationnel.json"):
        for it in load_json_items(LEX / name):
            idx[it["id"]] = it
    return idx


def load_intent_names() -> dict[str, str]:
    names: dict[str, str] = {}
    with INTENTS_CSV.open(encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            names[row["intent_id"].strip()] = row["intent_name"].strip()
    return names


def reperes(lexicon_ids: str, lang: str, idx: dict[str, dict]) -> str:
    col = LANGS[lang]["col_native"]
    parts = []
    for lid in [x.strip() for x in (lexicon_ids or "").split("|") if x.strip()]:
        it = idx.get(lid)
        native = txt(it.get(col)) if it else ""
        if native:
            parts.append(f"{lid} {txt(it.get('lemma_fr'))} → {native} ({txt(it.get('status'))})")
    return " ; ".join(parts)


def reponse_template(lang: str, fid: str, prio: int, qfr: str | None, faq: dict, idx: dict) -> dict:
    spec = LANGS[lang]
    src = faq.get(fid)
    num = fid.split("-")[1]
    if src:
        cat, question, rep_fr = src["category"], src["question_fr"], txt(src["answer_fr"])
        natif = txt(src.get(spec["faq_answer"])) if spec["faq_answer"] else ""
        q_ref = txt(src.get(spec["faq_question"])) if spec["faq_question"] else ""
        statut = src["status"] if natif else "a_traduire"
        rep_lex = reperes(txt(src.get("lexicon_ids")), lang, idx)
    else:
        cat, question, rep_fr, natif, q_ref, statut, rep_lex = CAT_NEW[fid], qfr or "", "", "", "", "a_rediger", ""
    return {
        "faq_id": fid, "priorite": prio, "perimetre": PERIMETRE_OF.get(fid, "moov_money"), "langue": lang,
        "categorie": cat, "question_fr": question, "reponse_fr": rep_fr, "question_natif_ref": q_ref,
        "texte_natif": natif, "prononciation_practical": "", "statut_texte": statut,
        "reperes_lexique": rep_lex, "validateur": "", "date_validation": "",
        "audio_id": f"fq_{lang}_{num}", "wav_relpath": f"wav/ayem_{lang}/fq_{lang}_{num}.wav",
        "speaker_id": VOIX_AYEM[lang], "date_enregistrement": "", "statut_audio": "a_enregistrer",
        "lien_audio": "", "notes": "",
    }


def merge_reponses(lang: str, selection: list, faq: dict, idx: dict) -> list[dict]:
    existing = {r["faq_id"]: r for r in read_csv(OUT / lang / "reponses.csv")}
    rows = []
    for fid, prio, qfr in selection:
        tpl = reponse_template(lang, fid, prio, qfr, faq, idx)
        row = existing.get(fid)
        if row:
            # saisie équipe conservée ; périmètre et priorité recalculés, colonnes nouvelles complétées
            merged = {**tpl, **{k: v for k, v in row.items() if v not in (None, "")}}
            merged["perimetre"], merged["priorite"] = tpl["perimetre"], prio
            rows.append(merged)
        else:
            rows.append(tpl)
    return rows


def merge_questions(lang: str, selection: list, faq: dict, intents: dict, reponses: list[dict],
                    locuteurs: list[str]) -> list[dict]:
    spec = LANGS[lang]
    rep_by_id = {r["faq_id"]: r for r in reponses}
    existing = read_csv(OUT / lang / "questions.csv")
    seen = {(r["faq_id"], r["speaker_id"], str(r["variante"])) for r in existing}
    rows = list(existing)
    for r in rows:  # colonnes nouvelles sur les lignes déjà saisies
        r.setdefault("perimetre", PERIMETRE_OF.get(r["faq_id"], "moov_money"))
        r["perimetre"] = r.get("perimetre") or PERIMETRE_OF.get(r["faq_id"], "moov_money")
    for fid, _prio, qfr in selection:
        perim = PERIMETRE_OF.get(fid, "moov_money")
        if perim == "telecom":
            continue
        src = faq.get(fid)
        rep = rep_by_id.get(fid, {})
        question = rep.get("question_fr") or (src["question_fr"] if src else qfr)
        natif = rep.get("question_natif_ref") or (txt(src.get(spec["faq_question"])) if (src and spec["faq_question"]) else "")
        intent = ""
        if src:
            ids = [x.strip() for x in txt(src.get("intent_ids")).split("|") if x.strip()]
            intent = "|".join(intents.get(i, i) for i in ids)
        for spk in locuteurs:
            for variante, mode, condition in PRISES:
                if (fid, spk, str(variante)) in seen:
                    continue
                qid = question_id(lang, fid, spk, variante)
                rows.append({
                    "question_id": qid, "faq_id": fid, "perimetre": perim, "langue": lang,
                    "speaker_id": spk, "variante": variante, "mode": mode, "condition": condition,
                    "consigne_fr": question, "consigne_natif": natif if mode == "lu" else "",
                    "transcript": "", "statut_transcript": "brut",
                    "audio_id": qid, "wav_relpath": f"wav/clients_{lang}/{spk}/{qid}.wav",
                    "jeu": "exemple", "intent_attendu": intent,
                    "date_enregistrement": "", "statut_audio": "a_enregistrer", "lien_audio": "", "notes": "",
                })
    order = {fid: i for i, (fid, _, _) in enumerate(selection)}
    rows.sort(key=lambda r: (order.get(r["faq_id"], 99), r["speaker_id"], int(r["variante"] or 0)))
    return rows


def merge_locuteurs(lang: str, locuteurs: list[str]) -> list[dict]:
    existing = read_csv(OUT / lang / "locuteurs.csv")
    ids = {r["speaker_id"] for r in existing}
    rows = list(existing)
    base = {"langue": lang, "variete": LANGS[lang]["variete"], "sexe": "", "tranche_age": "",
            "consentement_date": "", "consentement_ref": "", "notes": ""}
    if VOIX_AYEM[lang] not in ids:
        rows.insert(0, {"speaker_id": VOIX_AYEM[lang], "role": "ayem", "condition": "cabine", **base})
    for spk in locuteurs:
        if spk not in ids:
            rows.append({"speaker_id": spk, "role": "client", "condition": "cabine|telephone", **base})
    return rows


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--locuteurs", help="locuteurs clients à prévoir, ex. f01,f02 (défaut : f01 / p01)")
    ap.add_argument("--langue", choices=list(LANGS), help="ne traiter qu'une langue")
    args = ap.parse_args()

    faq = {i["faq_id"]: i for i in load_json_items(LEX / "faq_correspondant.json")}
    idx = build_lexicon_index()
    intents = load_intent_names()
    for lang, selection in (("fang", SELECTION_FANG), ("punu", SELECTION_PUNU)):
        if args.langue and lang != args.langue:
            continue
        locs = [x.strip() for x in args.locuteurs.split(",")] if args.locuteurs else LOCUTEURS_DEFAUT[lang]
        d = OUT / lang
        reponses = merge_reponses(lang, selection, faq, idx)
        write_csv(d / "reponses.csv", REP_FIELDS, reponses)
        questions = merge_questions(lang, selection, faq, intents, reponses, locs)
        write_csv(d / "questions.csv", Q_FIELDS, questions)
        write_csv(d / "locuteurs.csv", LOC_FIELDS, merge_locuteurs(lang, locs))
        print(f"{lang}: {len(reponses)} réponses, {len(questions)} prises, locuteurs {locs} → {d}")


if __name__ == "__main__":
    main()
