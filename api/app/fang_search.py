"""Recherche fang : phonétique + BM25, fusionnés par RRF.

Le STT générique écrit le fang avec une orthographe française approximative
(« wué » → « oué », « lôme mwann » → « lomé mouane »). Le recouvrement lexical de
`knowledge.search` exige des mots exacts et rate ces variantes. Ce module classe
les FAQ fang sur trois canaux et fusionne les rangs (reciprocal rank fusion) :

1. BM25 sur les mots normalisés (ancre lexicale : Moov Money, Pass Data, Canal+, 555…) ;
2. BM25 sur une clé phonétique à la française (é/è/ê → e, ou → u, qu → k, c doux → s,
   consonnes doublées réduites, e muet final retiré…) ;
3. BM25 sur les trigrammes de la chaîne phonétique (variantes de césure : « tant yè »
   contre « tantié »).

Chaque FAQ est indexée sur ses formes de surface : questions natives de référence,
question française, et, si `FANG_INDEX_TAKES` n'est pas à 0, les prises du lot 1
(`data/cabine/lot1/fang/questions.json`, jeu `exemple` : consigne native et transcript).

Un résultat n'est « confiant » que s'il arrive en tête d'au moins deux canaux, ou en
tête d'un canal avec une avance nette : un énoncé hors corpus ne doit pas remonter
une réponse canned au hasard. `FANG_PHONETIC_SEARCH=0` désactive la fusion.
"""

from __future__ import annotations

import json
import math
import os
import re
import unicodedata
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

API_DIR = Path(__file__).resolve().parents[1]
ROOT = API_DIR.parent
_TAKES_PATHS = [
    ROOT / "data" / "cabine" / "lot1" / "fang" / "questions.json",
    API_DIR / "data" / "cabine" / "lot1" / "fang" / "questions.json",
]

RRF_K = 60
CONFIDENT_MIN = 0.030  # ≈ premier sur deux canaux (1/61 + 1/62)
CONFIDENT_SINGLE = 0.0164  # premier sur un seul canal…
CONFIDENT_MARGIN = 0.006  # …avec cette avance sur le second
_TRUE = {"1", "true", "yes", "on"}
_STOP = {"le", "la", "les", "un", "une", "des", "de", "du", "et", "ou", "au", "aux", "en",
         "je", "tu", "il", "est", "mon", "ma", "mes", "ce", "cette", "pas", "ye", "e", "a", "o"}
# Mots présents dans la plupart des questions ou purement grammaticaux : ils classent,
# mais ne prouvent rien à eux seuls (aligné sur le garde-fou de knowledge.search).
WEAK = {"eyong", "fang", "compte", "yaan", "yaann", "mote", "gueki", "ligne", "mone", "nlem",
        "moov", "money", "mouve", "comment", "quel", "quelle", "faire", "avec", "pour", "dans",
        "tant", "zee", "ane", "one", "bah", "yes"}
_STRONG_MIN = 4  # longueur minimale d'un mot de preuve
_LONG_MIN = 5  # un seul mot suffit s'il est au moins aussi long


def enabled() -> bool:
    return (os.getenv("FANG_PHONETIC_SEARCH") or "1").strip().lower() in _TRUE


def _index_takes() -> bool:
    return (os.getenv("FANG_INDEX_TAKES") or "1").strip().lower() in _TRUE


# --- Normalisation ------------------------------------------------------------

_PRE = (("ñ", "ng"), ("ŋ", "ng"), ("ẑ", "z"), ("ç", "s"), ("œ", "e"), ("æ", "e"))


def _fold(text: str) -> str:
    out = (text or "").lower()
    for a, b in _PRE:
        out = out.replace(a, b)
    out = unicodedata.normalize("NFKD", out)
    out = "".join(c for c in out if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9*#]+", " ", out)


def tokens(text: str) -> list[str]:
    """Mots normalisés (sans accents), hors mots vides très courts."""
    return [t for t in _fold(text).split() if t and t not in _STOP]


_PH_RULES: tuple[tuple[str, str], ...] = (
    ("eau", "o"), ("au", "o"), ("oi", "ua"), ("w", "u"), ("ou", "u"), ("ai", "e"), ("ei", "e"),
    ("ey", "e"), ("ay", "e"), ("eu", "e"), ("qu", "k"), ("q", "k"), ("ck", "k"), ("ph", "f"),
    ("gn", "ny"), ("tch", "ch"), ("sch", "ch"), ("sh", "ch"), ("x", "ks"),
)


def phonetic_word(word: str) -> str:
    w = word
    if w.isdigit() or any(c in "*#" for c in w):
        return w
    w = re.sub(r"(.)\1+", r"\1", w)
    for a, b in _PH_RULES:
        w = w.replace(a, b)
    w = re.sub(r"c(?=[eiy])", "s", w)
    w = w.replace("c", "k")
    w = re.sub(r"g(?=[eiy])", "j", w)
    w = w.replace("h", "")
    w = re.sub(r"(.)\1+", r"\1", w)
    if len(w) > 2 and w.endswith("e"):
        w = w[:-1]
    return w


def phonetic_key(text: str) -> list[str]:
    """Clé phonétique à la française, mot par mot."""
    return [p for p in (phonetic_word(t) for t in _fold(text).split()) if p]


def _trigrams(parts: list[str]) -> list[str]:
    joined = "".join(parts)
    if len(joined) < 3:
        return [joined] if joined else []
    return [joined[i : i + 3] for i in range(len(joined) - 2)]


# --- BM25 ---------------------------------------------------------------------

class _BM25:
    def __init__(self, docs: list[list[str]], k1: float = 1.2, b: float = 0.75) -> None:
        self.k1, self.b = k1, b
        self.tf = [Counter(d) for d in docs]
        self.len = [len(d) for d in docs]
        self.avg = (sum(self.len) / len(self.len)) if self.len else 1.0
        df: Counter[str] = Counter()
        for d in docs:
            df.update(set(d))
        n = len(docs)
        self.idf = {t: math.log(1 + (n - c + 0.5) / (c + 0.5)) for t, c in df.items()}

    def scores(self, query: list[str]) -> list[float]:
        out = []
        for tf, ln in zip(self.tf, self.len):
            s = 0.0
            for t in query:
                f = tf.get(t)
                if not f:
                    continue
                denom = f + self.k1 * (1 - self.b + self.b * ln / (self.avg or 1.0))
                s += self.idf.get(t, 0.0) * f * (self.k1 + 1) / denom
            out.append(s)
        return out


# --- Index ----------------------------------------------------------------------

@dataclass
class Hit:
    faq_id: str
    fused: float
    confident: bool
    channels: dict[str, int] = field(default_factory=dict)  # rang par canal (1 = premier)


@dataclass
class FangIndex:
    ids: list[str]
    surfaces: dict[str, list[str]]
    lexical: _BM25
    phonetic: _BM25
    trigram: _BM25

    lex_sets: dict[str, set[str]] = field(default_factory=dict)
    pho_sets: dict[str, set[str]] = field(default_factory=dict)

    @classmethod
    def build(cls, entries: dict[str, list[str]]) -> "FangIndex":
        ids = list(entries)
        lex = [sum((tokens(s) for s in entries[i]), []) for i in ids]
        pho = [sum((phonetic_key(s) for s in entries[i]), []) for i in ids]
        tri = [sum((_trigrams(phonetic_key(s)) for s in entries[i]), []) for i in ids]
        idx = cls(ids, entries, _BM25(lex), _BM25(pho), _BM25(tri))
        idx.lex_sets = {i: set(t) for i, t in zip(ids, lex)}
        idx.pho_sets = {i: set(t) for i, t in zip(ids, pho)}
        return idx

    def evidence(self, faq_id: str, query: str) -> set[str]:
        """Mots forts de la requête retrouvés dans la FAQ (lexical ou phonétique)."""
        found: set[str] = set()
        lex, pho = self.lex_sets.get(faq_id, set()), self.pho_sets.get(faq_id, set())
        for t in tokens(query):
            if len(t) < _STRONG_MIN or t in WEAK:
                continue
            if t in lex or phonetic_word(t) in pho:
                found.add(t)
        return found

    def rank(self, query: str, limit: int = 5) -> list[Hit]:
        if not self.ids:
            return []
        channels = {
            "lexical": self.lexical.scores(tokens(query)),
            "phonetic": self.phonetic.scores(phonetic_key(query)),
            "trigram": self.trigram.scores(_trigrams(phonetic_key(query))),
        }
        fused: dict[str, float] = {}
        ranks: dict[str, dict[str, int]] = {}
        for name, scores in channels.items():
            order = sorted(
                ((s, i) for i, s in enumerate(scores) if s > 0), key=lambda x: -x[0]
            )
            for rank, (_s, i) in enumerate(order, start=1):
                fid = self.ids[i]
                fused[fid] = fused.get(fid, 0.0) + 1.0 / (RRF_K + rank)
                ranks.setdefault(fid, {})[name] = rank
        ordered = sorted(fused.items(), key=lambda x: -x[1])
        hits: list[Hit] = []
        for pos, (fid, score) in enumerate(ordered[:limit]):
            runner = ordered[1][1] if len(ordered) > 1 else 0.0
            confident = pos == 0 and (
                score >= CONFIDENT_MIN
                or (score >= CONFIDENT_SINGLE and score - runner >= CONFIDENT_MARGIN)
            )
            if confident:
                proof = self.evidence(fid, query)
                confident = len(proof) >= 2 or any(len(t) >= _LONG_MIN for t in proof)
            hits.append(Hit(fid, score, confident, ranks.get(fid, {})))
        return hits


def _takes() -> dict[str, list[str]]:
    """Formes de surface des prises du lot 1 (jeu `exemple`), par FAQ."""
    out: dict[str, list[str]] = {}
    if not _index_takes():
        return out
    for path in _TAKES_PATHS:
        if not path.is_file():
            continue
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        for item in (data.get("items") if isinstance(data, dict) else data) or []:
            if not isinstance(item, dict) or (item.get("jeu") or "exemple") != "exemple":
                continue
            fid = str(item.get("faq_id") or "").strip()
            for key in ("consigne_natif", "transcript"):
                text = " ".join(str(item.get(key) or "").split())
                if fid and text and text not in out.setdefault(fid, []):
                    out[fid].append(text)
        break
    return out


def build_from_docs(docs) -> FangIndex:  # noqa: ANN001  (Doc de app.knowledge)
    """Index des FAQ fang (source_type faq_lexicon) : variantes + titre + prises."""
    entries: dict[str, list[str]] = {}
    for doc in docs:
        if getattr(doc, "source_type", "") != "faq_lexicon" or not getattr(doc, "doc_id", ""):
            continue
        if not (getattr(doc, "content_fang", "") or "").strip():
            continue
        forms = [s.strip() for s in (getattr(doc, "variants", "") or "").split("|") if s.strip()]
        if doc.title and doc.title not in forms:
            forms.append(doc.title)
        entries[doc.doc_id] = forms
    for fid, forms in _takes().items():
        if fid in entries:
            for f in forms:
                if f not in entries[fid]:
                    entries[fid].append(f)
    return FangIndex.build(entries)


_INDEX: FangIndex | None = None
_INDEX_KEY: tuple[int, bool] | None = None


def invalidate() -> None:
    global _INDEX, _INDEX_KEY
    _INDEX, _INDEX_KEY = None, None


def index_for(docs) -> FangIndex:  # noqa: ANN001
    """Index mémorisé, reconstruit quand le corpus ou le réglage des prises change."""
    global _INDEX, _INDEX_KEY
    key = (id(docs), _index_takes())
    if _INDEX is None or _INDEX_KEY != key:
        _INDEX = build_from_docs(docs)
        _INDEX_KEY = key
    return _INDEX


def rank(query: str, docs, limit: int = 5) -> list[Hit]:  # noqa: ANN001
    if not enabled() or not (query or "").strip():
        return []
    return index_for(docs).rank(query, limit=limit)
