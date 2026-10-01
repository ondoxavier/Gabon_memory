#!/usr/bin/env python3
"""Alphabet fang et correspondances graphie → phonétique pratique, dérivés du lexique Kemelang.

Lit data/cabine/lot1/fang/lexique_fang_1182_phonetique_traduction_fr.csv (copie de
travail du dictionnaire Fang-Français de Galley, 1964, via kemelang.com) et produit :

- data/lexicons/fang_alphabet_phonetique.md   table lisible (inventaire, digraphes, règles)
- data/lexicons/fang_alphabet_phonetique.json même contenu pour les scripts

Les règles sont extraites par alignement caractère à caractère des colonnes `fang` et
`phonetique` ; `respell()` les rejoue et le document indique le taux d'accord mesuré
sur le lexique. Aucune entrée du dictionnaire n'est recopiée : seuls des exemples
isolés illustrent chaque règle.

Usage : python3 scripts/fang_alphabet_from_lexique.py
"""

from __future__ import annotations

import csv
import difflib
import json
import re
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "data" / "cabine" / "lot1" / "fang" / "lexique_fang_1182_phonetique_traduction_fr.csv"
OUT_MD = ROOT / "data" / "lexicons" / "fang_alphabet_phonetique.md"
OUT_JSON = ROOT / "data" / "lexicons" / "fang_alphabet_phonetique.json"

DIGRAPHS = ("ny", "gh", "ñg", "kh", "by", "nd", "mb", "mv", "nz", "ñy", "kw", "ng", "ts", "gw", "vy", "dz")
_MIN_RULE = 2
_EXAMPLES = 3


def load_pairs() -> list[tuple[str, str]]:
    with SRC.open(encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))
    return [(r["fang"].strip(), r["phonetique"].strip()) for r in rows if r.get("phonetique", "").strip()]


def respell(form: str) -> str:
    """Respellisation pratique d'une graphie Galley, dans l'esprit de la colonne `phonetique`."""
    s = form.lower().strip()
    s = re.sub(r"\s*!$", "", s)
    s = s.replace("ñg", "ng").replace("ñk", "nk")
    s = s.replace("ñ", "ng").replace("ŋ", "ng")
    for src, dst in (("ô", "o"), ("é", "e"), ("è", "e"), ("ê", "e"), ("î", "i"), ("ü", "u"), ("ẑ", "z"), ("ṽ", "v")):
        s = s.replace(src, dst)
    s = s.replace("-", ":").replace(" ", ":")
    return s


def inventory(pairs: list[tuple[str, str]]) -> tuple[list[dict], list[dict]]:
    letters: Counter[str] = Counter()
    examples: dict[str, list[str]] = defaultdict(list)
    digraphs: Counter[str] = Counter()
    dig_examples: dict[str, list[str]] = defaultdict(list)
    for fang, _ in pairs:
        w = fang.lower()
        for c in w:
            if c.isalpha():
                letters[c] += 1
                if len(examples[c]) < _EXAMPLES and fang not in examples[c]:
                    examples[c].append(fang)
        for d in DIGRAPHS:
            n = w.count(d)
            if n:
                digraphs[d] += n
                if len(dig_examples[d]) < _EXAMPLES:
                    dig_examples[d].append(fang)
    letter_rows = [
        {"graphie": c, "occurrences": n, "exemples": examples[c]}
        for c, n in sorted(letters.items(), key=lambda x: (-x[1], x[0]))
    ]
    digraph_rows = [
        {"graphie": d, "occurrences": n, "exemples": dig_examples[d]}
        for d, n in sorted(digraphs.items(), key=lambda x: (-x[1], x[0]))
    ]
    return letter_rows, digraph_rows


def rules(pairs: list[tuple[str, str]]) -> tuple[list[dict], int]:
    subs: Counter[tuple[str, str]] = Counter()
    ex: dict[tuple[str, str], list[str]] = defaultdict(list)
    identical = 0
    for fang, phon in pairs:
        a, b = fang.lower(), phon.lower()
        if a == b:
            identical += 1
            continue
        sm = difflib.SequenceMatcher(None, a, b, autojunk=False)
        for op, i1, i2, j1, j2 in sm.get_opcodes():
            if op == "equal":
                continue
            key = (a[i1:i2], b[j1:j2])
            subs[key] += 1
            if len(ex[key]) < _EXAMPLES:
                ex[key].append(f"{fang} → {phon}")
    out = [
        {"graphie": s, "phonetique": d, "occurrences": n, "exemples": ex[(s, d)]}
        for (s, d), n in subs.most_common()
        if n >= _MIN_RULE
    ]
    return out, identical


def agreement(pairs: list[tuple[str, str]]) -> tuple[int, list[str]]:
    ok = 0
    misses: list[str] = []
    for fang, phon in pairs:
        if respell(fang) == phon.lower():
            ok += 1
        elif len(misses) < 12:
            misses.append(f"{fang} : attendu {phon}, obtenu {respell(fang)}")
    return ok, misses


def main() -> int:
    if not SRC.is_file():
        print(f"{SRC} introuvable")
        return 1
    pairs = load_pairs()
    letter_rows, digraph_rows = inventory(pairs)
    rule_rows, identical = rules(pairs)
    ok, misses = agreement(pairs)
    today = date.today().isoformat()

    data = {
        "source": "kemelang.com/vocabulary/fang/ (Galley 1964), copie de travail data/cabine/lot1/fang/",
        "genere_le": today,
        "paires_exploitees": len(pairs),
        "paires_identiques": identical,
        "accord_respell": {"ok": ok, "total": len(pairs)},
        "lettres": letter_rows,
        "digraphes": digraph_rows,
        "regles": rule_rows,
    }
    OUT_JSON.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    md: list[str] = []
    md.append("# Alphabet fang et phonétique pratique (dérivés du lexique Kemelang)\n")
    md.append(f"Généré le {today} par `scripts/fang_alphabet_from_lexique.py` à partir de "
              f"{len(pairs)} paires graphie / phonétique du dictionnaire Fang-Français de Galley (1964) "
              "tel que publié par kemelang.com. Variété : fang générique, pas spécifiquement ntumu. "
              "Provenance et conditions d'usage : [REFERENCE_KEMELANG_FANG.md](REFERENCE_KEMELANG_FANG.md).\n")
    md.append("Lecture : la colonne « phonétique » de la source est une **respellisation pratique** "
              "(lecture à la française, sans diacritiques), pas une transcription IPA. "
              f"{identical} formes sur {len(pairs)} s'écrivent déjà comme elles se prononcent.\n")

    md.append("## Inventaire des lettres\n")
    md.append("| Graphie | Occurrences | Exemples |\n|---|---|---|")
    for r in letter_rows:
        md.append(f"| {r['graphie']} | {r['occurrences']} | {', '.join(r['exemples'])} |")
    md.append("")

    md.append("## Digraphes et groupes consonantiques\n")
    md.append("| Groupe | Occurrences | Exemples |\n|---|---|---|")
    for r in digraph_rows:
        md.append(f"| {r['graphie']} | {r['occurrences']} | {', '.join(r['exemples'])} |")
    md.append("")

    md.append("## Correspondances graphie → phonétique\n")
    md.append("Substitutions observées au moins deux fois (alignement caractère à caractère).\n")
    md.append("| Graphie | Phonétique | Occurrences | Exemples |\n|---|---|---|---|")
    for r in rule_rows:
        src = r["graphie"] or "∅"
        dst = r["phonetique"] or "∅"
        md.append(f"| {src} | {dst} | {r['occurrences']} | {' ; '.join(r['exemples'])} |")
    md.append("")

    md.append("## Règles retenues pour `respell()`\n")
    md.append("1. `ñg`, `ñk` → `ng`, `nk` (le ñ devant vélaire n'est que la nasale) ; `ñ` ailleurs et `ŋ` → `ng`.\n"
              "2. Diacritiques effacés : ô → o, é / è / ê → e, î → i, ü → u, ẑ → z, ṽ → v.\n"
              "3. Trait d'union et espace → `:` (frontière de mot composé) ; point d'exclamation final retiré.\n"
              "4. `kh`, `gh`, `ny`, `by`, `kw`, `ts` sont conservés tels quels.\n")
    md.append(f"Accord de `respell()` avec la colonne source : {ok} / {len(pairs)} "
              f"({100 * ok / len(pairs):.1f} %). Écarts restants (échantillon) :\n")
    for m in misses:
        md.append(f"- {m}")
    md.append("")

    md.append("## Usage dans Moov Assist\n")
    md.append("- Référence pour remplir `pron_fang_practical` dans `data/lexicons/lexicon_*.csv` : "
              "la césure syllabique reste à poser à la main, `respell()` ne traite que les lettres.\n"
              "- La graphie du projet (ntumu, validée par la linguiste : Mbolo, abui, dzam) n'est pas la graphie Galley ; "
              "ne pas « corriger » une forme `validated` d'après cette table.\n"
              "- Les diacritiques ô / é / è / î portent une information (timbre, longueur) que la respellisation efface : "
              "pour un TTS natif, conserver la graphie d'origine et confier le détail à la linguiste.\n")
    OUT_MD.write_text("\n".join(md), encoding="utf-8")
    print(f"{len(pairs)} paires, {len(rule_rows)} règles, accord respell {ok}/{len(pairs)}")
    print(f"→ {OUT_MD.relative_to(ROOT)}\n→ {OUT_JSON.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
