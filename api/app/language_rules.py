"""Règles de langue partagées par les trois modes (texte, tour vocal, Live).

Règle produit (AGENTS.md, « Règles voix ») : du français littéral reçoit AYEM en
français, quel que soit l'indice de langue envoyé par le client ; un énoncé fang
reconnu reçoit OBIANG, même si le client annonce « fr ». L'indice du client ne
tranche que ce que la détection laisse ambigu.
"""

from __future__ import annotations

import csv
import json
import re
from functools import lru_cache
from pathlib import Path

from app.language import (
    VERNACULAR_LANGS,
    _FR_STOP,
    _SHARED_BRANDS,
    _strip_accents,
    detect_language,
    french_lexicon_ready,
    french_share,
)

# Seuil de part de mots français du domaine au-delà duquel l'énoncé est du français.
LITERAL_FRENCH_SHARE = 0.4
# Mots courts du français : `french_share` ignore les mots de moins de trois lettres,
# où se logent justement les particules fang (« à ne zé », « be ne », « a-ne »).
_FR_SHORT = frozenset("""
a à au aux ce ces de du des en et il je j la le les l lui ma me mes mon ne ni nos on ou
où sa se ses si son ta te tes tu un une va vu y ça c d m n s t qu est as ai été mais
""".split())
_WORD_RE = re.compile(r"[a-zà-öø-ÿ]+", re.I)

# Mots français ou interjections absents des sources françaises mais présents
# dans les corpus natifs (emprunts) : ils ne prouvent pas une langue natale.
_NOT_NATIVE_SIGNAL = frozenset("""
active activer arrive arrivent conseille conseiller correctement ecran fit instant plication
application puce reponses reponse sangle tchat mouv mouve muve moov money maney one ok eh ah oh
u so we due loue lome bote vale avale veu veux da fe ke ki bi fa na ye yo be
""".split())

_API_DIR = Path(__file__).resolve().parents[1]
_ROOT = _API_DIR.parent


def _tokens(text: str | None) -> set[str]:
    return {_strip_accents(w.lower()) for w in _WORD_RE.findall(text or "")}


def _as_texts(value) -> list[str]:
    if isinstance(value, str):
        return [value]
    if isinstance(value, list):
        return [v for v in value if isinstance(v, str)]
    return []


@lru_cache(maxsize=1)
def native_only_words() -> frozenset[str]:
    """Mots des corpus fang / yipunu qui n'apparaissent dans aucune source française.

    Construit au démarrage depuis les fichiers embarqués dans l'image (`api/`) :
    chaque fiche native ajoutée enrichit la règle sans rien écrire en dur.
    """
    native: set[str] = set()
    french: set[str] = set(_FR_STOP) | set(_FR_SHORT)
    corpora = (
        ("knowledge/test_fang.json", ("question_fang", "content_fang"), ("question_fr", "content_fr", "title")),
        ("knowledge/test_punu.json", ("question_punu", "content_punu", "question_fang", "content_fang"), ("question_fr", "content_fr", "title")),
        ("knowledge/seed_faq.json", ("content_fang",), ("content", "title")),
        ("data/lexicons/faq_correspondant.json", ("question_fang_ntumu", "answer_fang_ntumu"), ("question_fr", "answer_fr")),
    )
    for rel, native_keys, french_keys in corpora:
        try:
            items = json.loads((_API_DIR / rel).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        for item in items if isinstance(items, list) else []:
            for key in native_keys:
                for text in _as_texts(item.get(key)):
                    native |= _tokens(text)
            for key in french_keys:
                for text in _as_texts(item.get(key)):
                    french |= _tokens(text)
    for base in (_API_DIR, _ROOT):
        for lang in ("fang", "punu"):
            lot = base / "data" / "cabine" / "lot1" / lang
            try:
                for item in json.loads((lot / "reponses.json").read_text(encoding="utf-8")).get("items", []):
                    native |= _tokens(item.get("question_natif_ref")) | _tokens(item.get("texte_natif"))
                    french |= _tokens(item.get("question_fr")) | _tokens(item.get("reponse_fr"))
            except (OSError, ValueError, AttributeError):
                pass
            try:
                with (lot / "questions.csv").open(encoding="utf-8") as fh:
                    for row in csv.DictReader(fh):
                        native |= _tokens(row.get("transcript"))
                        french |= _tokens(row.get("consigne_fr"))
            except OSError:
                pass
        for path in (base / "data" / "moov_money_chatbot_dataset_complete_2026-07-21").glob("*.csv"):
            try:
                french |= _tokens(path.read_text(encoding="utf-8"))
            except OSError:
                continue
    brands = {_strip_accents(b) for b in _SHARED_BRANDS}
    return frozenset(native - french - brands - _NOT_NATIVE_SIGNAL)


def native_words(text: str) -> list[str]:
    """Mots de `text` propres au fang ou au yipunu."""
    only = native_only_words()
    return [w for w in (_strip_accents(t.lower()) for t in _WORD_RE.findall(text or "")) if w in only]


def native_match(text: str) -> str | None:
    """Langue natale reconnue avec certitude, sans le détecteur statistique.

    Le corpus de démonstration d'abord (clés validées), puis la correspondance
    phonétique avec les questions natives enregistrées.
    """
    from app import fang_demo, phonetic_match

    entry = fang_demo.match_entry(text)
    if entry is not None:
        return entry.language
    pm = phonetic_match.match(text)
    return pm.language if pm is not None else None


def is_literal_french(text: str) -> bool:
    """Phrase en français littéral : AYEM répond en français, quel que soit l'indice.

    Tous les mots sont français (ou des marques), la part de français du domaine
    est élevée, le détecteur ne voit pas de langue natale et aucune question
    native connue ne lui ressemble.
    """
    raw = (text or "").strip()
    if not raw or not french_lexicon_ready():
        return False
    if french_share(raw) < LITERAL_FRENCH_SHARE:
        return False
    # Un seul mot propre au fang ou au yipunu (« zé », « a-ne », « yè ») suffit.
    if native_words(raw):
        return False
    if detect_language(raw, preferred="fr") in VERNACULAR_LANGS:
        return False
    return native_match(raw) is None


def resolve_language(text: str, hint: str, detected: str) -> str:
    """Langue retenue pour répondre, à partir de la détection et de l'indice du client.

    Ordre : français littéral → « fr » (AYEM) ; fiche du corpus de démonstration ;
    langue natale vue par le détecteur ; question native reconnue en phonétique
    (OBIANG même si le client annonce « fr ») ; enfin l'indice du client, qui ne
    tranche que l'ambigu.
    """
    from app import fang_demo, phonetic_match

    hint = (hint or "").strip().lower()
    if is_literal_french(text):
        return "fr"
    entry = fang_demo.match_entry(text)
    if entry is not None:
        return entry.language
    if detected in VERNACULAR_LANGS:
        return detected
    pm = phonetic_match.match(text)
    if pm is not None:
        return pm.language
    if hint in VERNACULAR_LANGS or hint in ("fr", "en"):
        return hint
    return detected
