"""RAG hiérarchique Moov Assist — seed JSON + corpus `data/` Moov Money.

MVP : source de vérité = CSV Moov Money
(`api/data/moov_money_chatbot_dataset_complete_2026-07-21/`).
Seed/scraped telecom restent disponibles mais secondaires.
"""

from __future__ import annotations

import csv
import json
import os
import re
import unicodedata
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path

API_DIR = Path(__file__).resolve().parents[1]
ROOT = API_DIR.parent
SEED = API_DIR / "knowledge" / "seed_faq.json"
SCRAPED = API_DIR / "knowledge" / "scraped.json"
_DEFAULT_DATA = ROOT / "data" / "moov_money_chatbot_dataset_complete_2026-07-21"
_BUNDLED_DATA = API_DIR / "data" / "moov_money_chatbot_dataset_complete_2026-07-21"
DATA_DIR = Path(
    os.getenv("MOOV_DATA_DIR")
    or (_BUNDLED_DATA if _BUNDLED_DATA.is_dir() else _DEFAULT_DATA)
)

# Priorité des couches pour le contexte (plus haut = préféré à score égal).
LAYER_PRIORITY = {
    "faq": 1.0,
    "knowledge": 0.92,
    "procedure": 0.88,
    "pricing": 0.9,
    "support": 0.85,
    "seed": 0.8,
    "scraped": 0.75,
    "anomaly": 0.55,
}

TARIFF_HINTS = {
    "tarif",
    "tarifs",
    "frais",
    "cout",
    "coût",
    "prix",
    "combien",
    "fee",
    "fees",
    "cost",
    "price",
    "grille",
}
PROCEDURE_HINTS = {
    "comment",
    "how",
    "etape",
    "étape",
    "procedure",
    "procédure",
    "faire",
    "ouvrir",
    "activer",
    "composer",
    "ussd",
    "*555",
    "555",
}


def _normalize(text: str) -> str:
    text = unicodedata.normalize("NFKD", text or "")
    text = "".join(c for c in text if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9*\s]", " ", text.lower())


# Proxy sémantique léger (sans embeddings) — expansion de synonymes métier Moov
_SYNONYMS: dict[str, set[str]] = {
    "solde": {"balance", "argent", "disponible", "compte"},
    "balance": {"solde", "disponible"},
    "forfait": {"pass", "offre", "bundle", "pack"},
    "pass": {"forfait", "offre"},
    "recharge": {"credit", "créditer", "airtime", "units"},
    "credit": {"recharge", "airtime"},
    "reseau": {"couverture", "signal", "network", "4g", "5g"},
    "couverture": {"reseau", "signal", "network"},
    "puk": {"sim", "debloquer", "code"},
    "pin": {"code", "secret", "sim"},
    "agent": {"conseiller", "humain", "escalade", "222"},
    "conseiller": {"agent", "humain", "222"},
    "tarif": {"prix", "frais", "cout", "grille"},
    "prix": {"tarif", "frais", "cout"},
    "mbolo": {"bonjour", "salut"},
    "nsua": {"veux", "vouloir"},
    "koumou": {"veux", "vouloir", "besoin", "composer", "kumu"},
    "kumu": {"veux", "vouloir", "besoin", "koumou"},
    "lome": {"envoyer", "transfert", "argent", "mwaan"},
    "mwaan": {"argent", "transfert", "envoyer"},
    "yaan": {"payer", "paiement", "facture"},
    "uaie": {"ouvrir", "compte"},
    "agnon": {"retrait"},
    "sope": {"agence", "boutique", "revendeur"},
    "wome": {"mon", "solde", "wom"},
    "calarte": {"grille", "tarif", "frais"},
    "zeuzeux": {"gratuit"},
    "abbouigne": {"maximal", "plafond"},
    "otah": {"jamais", "pin"},
    "allouaie": {"composer", "ussd", "louai"},
    "akuann": {"marchand", "paiement"},
    "allouai": {"appeler", "composer", "telephone"},
    "louai": {"appeler", "composer", "telephone"},
    "kobo": {"appeler", "composer", "parler"},
    "yem": {"savoir", "comprendre", "aide"},
    "ayem": {"assistant", "moov", "assist"},
    "akiba": {"merci", "thanks"},
    "wom": {"mon", "solde"},
    "555": {"moov", "money", "ussd"},
    # « money » n'implique plus « moov » : « Airtel Money » faisait remonter les
    # fiches Moov Money. « envoi » rejoint « transfert », vocabulaire des fiches.
    "envoi": {"transfert", "envoyer"},
    "envois": {"transfert", "envoyer"},
    "envoyer": {"transfert", "envoi"},
    "transfert": {"envoi", "envoyer"},
}


def _tokens(text: str) -> set[str]:
    stop = {
        "le", "la", "les", "un", "une", "des", "de", "du", "et", "ou", "a", "en",
        "au", "aux", "pour", "par", "sur", "avec", "dans", "je", "tu", "il",
        "the", "and", "or", "to", "of", "in", "on", "for", "is", "are", "my",
        "quoi", "comment", "quel", "quelle", "est", "mon", "ma", "mes", "ce",
        "cette", "vos", "votre", "une", "pas",
    }
    base = {t for t in _normalize(text).split() if len(t) > 2 and t not in stop}
    expanded = set(base)
    for t in base:
        expanded |= _SYNONYMS.get(t, set())
    return expanded


def _split_variants(raw: str) -> list[str]:
    if not raw:
        return []
    return [p.strip() for p in re.split(r"\s*\|\s*", raw) if p.strip()]


@dataclass
class Doc:
    title: str
    content: str
    content_en: str = ""
    content_fang: str = ""
    tags: str = ""
    source_url: str = ""
    source_type: str = "faq"
    intent: str = ""
    category: str = ""
    layer: str = "seed"
    doc_id: str = ""
    confidence: float = 0.5
    variants: str = ""  # formes de surface (questions natives) séparées par « | »
    # Périmètre : « » pour Moov Money ; « telecom » (fiches seed de l'opérateur) et
    # « external » (pages hors domaines Moov) ne servent qu'aux réponses natives
    # (content_fang d'OBIANG), jamais aux réponses françaises ou anglaises.
    scope: str = ""


@dataclass
class IntentNode:
    name: str
    category: str
    utterances: list[str] = field(default_factory=list)
    response_scope: str = ""
    source_url: str = ""
    tokens: set[str] = field(default_factory=set)
    transaction_sensitive: bool = False


def _read_csv(path: Path) -> list[dict[str, str]]:
    if not path.exists():
        return []
    # utf-8-sig gère le BOM éventuel des exports.
    with path.open(encoding="utf-8-sig", newline="") as fh:
        return list(csv.DictReader(fh))


def _items_from_json(path: Path) -> list[dict]:
    if not path.exists():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except (json.JSONDecodeError, OSError):
        return []


def _load_intents(dataset: Path) -> list[IntentNode]:
    rows = _read_csv(dataset / "moov_money_intents_2026-07-21.csv")
    nodes: list[IntentNode] = []
    for row in rows:
        name = (row.get("intent_name") or "").strip()
        if not name:
            continue
        utts = [row.get("example_utterance") or ""]
        utts.extend(_split_variants(row.get("alternative_utterances") or ""))
        utts = [u for u in utts if u]
        blob = " ".join([name, row.get("category") or "", *utts])
        sensitive = (row.get("transaction_sensitive") or "").strip().lower() in {
            "oui",
            "yes",
            "true",
            "1",
        }
        nodes.append(
            IntentNode(
                name=name,
                category=(row.get("category") or "").strip(),
                utterances=utts,
                response_scope=(row.get("response_scope") or "").strip(),
                source_url=(row.get("source_url") or "").strip(),
                tokens=_tokens(blob),
                transaction_sensitive=sensitive,
            )
        )
    return nodes


def _load_dataset_docs(dataset: Path) -> list[Doc]:
    docs: list[Doc] = []

    for row in _read_csv(dataset / "moov_money_faq_2026-07-21.csv"):
        q = (row.get("question") or "").strip()
        a = (row.get("answer") or "").strip()
        if not q or not a:
            continue
        variants = row.get("question_variants") or ""
        notice = (row.get("security_notice") or "").strip()
        body = a
        if notice:
            body = f"{a}\n\nSécurité : {notice}"
        tags = ", ".join(
            x
            for x in [
                row.get("intent") or "",
                row.get("category") or "",
                "faq",
                "moov money",
                * _tokens(variants),
            ]
            if x
        )
        docs.append(
            Doc(
                title=q,
                content=body,
                tags=tags,
                source_url=(row.get("source_url") or "").strip(),
                source_type="faq",
                intent=(row.get("intent") or "").strip(),
                category=(row.get("category") or "").strip(),
                layer="faq",
                doc_id=(row.get("faq_id") or "").strip(),
                confidence=float(row.get("confidence_score") or 0.65),
            )
        )

    for row in _read_csv(dataset / "moov_money_chatbot_knowledge_2026-07-21.csv"):
        title = (row.get("title") or row.get("user_question") or "").strip()
        answer = (row.get("chatbot_answer") or "").strip()
        detail = (row.get("detailed_context") or "").strip()
        procedure = (row.get("procedure") or "").strip()
        fees = (row.get("fee_information") or "").strip()
        limits = (row.get("limit_information") or "").strip()
        parts = [p for p in [answer, detail, procedure, fees, limits] if p]
        if not title or not parts:
            continue
        notice = (row.get("security_notice") or "").strip()
        if notice:
            parts.append(f"Sécurité : {notice}")
        ussd = (row.get("ussd_code") or "").strip()
        if ussd:
            parts.append(f"USSD : {ussd}")
        docs.append(
            Doc(
                title=title,
                content="\n".join(parts),
                tags=(row.get("keywords") or row.get("intent") or "").strip(),
                source_url=(row.get("source_url") or "").strip(),
                source_type=(row.get("record_type") or "knowledge").strip(),
                intent=(row.get("intent") or "").strip(),
                category=(row.get("category") or "").strip(),
                layer="knowledge",
                doc_id=(row.get("chunk_id") or "").strip(),
                confidence=float(row.get("confidence_score") or 0.7),
            )
        )

    # Procédures : agrégation par (intent, channel, service).
    proc_groups: dict[tuple[str, str, str], list[dict[str, str]]] = defaultdict(list)
    for row in _read_csv(dataset / "moov_money_procedures_2026-07-21.csv"):
        key = (
            (row.get("intent") or "").strip(),
            (row.get("channel") or "").strip(),
            (row.get("service_name") or "").strip(),
        )
        if not key[0] and not key[2]:
            continue
        proc_groups[key].append(row)

    for (intent, channel, service), steps in proc_groups.items():
        steps_sorted = sorted(
            steps,
            key=lambda r: int(r.get("step_number") or 0),
        )
        lines = []
        entry = ""
        url = ""
        notice = ""
        category = ""
        for r in steps_sorted:
            n = r.get("step_number") or "?"
            instr = (r.get("instruction") or "").strip()
            if instr:
                lines.append(f"{n}. {instr}")
            entry = entry or (r.get("entry_point") or "")
            url = url or (r.get("source_url") or "")
            notice = notice or (r.get("security_notice") or "")
            category = category or (r.get("category") or "")
        if not lines:
            continue
        head = f"Parcours {service or intent}"
        if channel:
            head += f" ({channel}"
            if entry:
                head += f" · {entry}"
            head += ")"
        body = "\n".join(lines)
        if notice:
            body += f"\n\nSécurité : {notice}"
        docs.append(
            Doc(
                title=head,
                content=body,
                tags=f"{intent}, {category}, procedure, {channel}, moov money",
                source_url=url.strip(),
                source_type="procedure",
                intent=intent,
                category=category.strip(),
                layer="procedure",
                doc_id=f"PROC:{intent}:{channel}",
                confidence=0.9,
            )
        )

    for row in _read_csv(dataset / "moov_money_pricing_2026-07-21.csv"):
        op = (row.get("operation") or "").strip()
        fee = (row.get("fee_description") or "").strip()
        if not op or not fee:
            continue
        amin = row.get("amount_min_fcfa") or "?"
        amax = row.get("amount_max_fcfa") or "?"
        intent = (row.get("intent") or "").strip()
        body = (
            f"Opération : {op}\n"
            f"Tranche : {amin} – {amax} FCFA\n"
            f"{fee}\n"
            f"Type de frais : {row.get('fee_type') or ''} "
            f"({row.get('fee_value') or ''} {row.get('fee_unit') or ''})."
        )
        docs.append(
            Doc(
                title=f"Tarif — {op} ({amin}-{amax} FCFA)",
                content=body,
                tags=f"{intent}, tarif, frais, pricing, moov money",
                source_url=(row.get("source_url") or "").strip(),
                source_type="pricing",
                intent=intent,
                category="Tarifs",
                layer="pricing",
                doc_id=(row.get("tariff_id") or "").strip(),
                confidence=0.95,
            )
        )

    for row in _read_csv(dataset / "moov_money_support_cases_2026-07-21.csv"):
        scenario = (row.get("user_scenario") or "").strip()
        answer = (row.get("recommended_answer") or "").strip()
        if not scenario or not answer:
            continue
        escalate = (row.get("should_escalate") or "").strip()
        action = (row.get("expected_action") or "").strip()
        body = answer
        if action:
            body += f"\nAction : {action}"
        if escalate.lower() == "yes":
            body += "\nEscalade recommandée si le doute persiste (222 / assistance)."
        docs.append(
            Doc(
                title=f"Support — {scenario[:80]}",
                content=body,
                tags=f"{row.get('intent') or ''}, support, securite, moov money",
                source_url=(row.get("source_url") or "").strip(),
                source_type="support",
                intent=(row.get("intent") or "").strip(),
                category="Support",
                layer="support",
                doc_id=(row.get("case_id") or "").strip(),
                confidence=0.8,
            )
        )

    for row in _read_csv(dataset / "moov_money_anomalies_2026-07-21.csv"):
        subject = (row.get("subject") or "").strip()
        desc = (row.get("description") or "").strip()
        if not subject:
            continue
        body = (
            f"Anomalie documentaire : {desc}\n"
            f"Valeur A : {row.get('value_a')} ({row.get('source_a')})\n"
            f"Valeur B : {row.get('value_b')} ({row.get('source_b')})\n"
            f"Risque : {row.get('business_risk')}\n"
            f"Action : {row.get('recommended_action')}\n"
            "Ne pas affirmer un tarif contradictoire — orienter vers confirmation officielle / 222."
        )
        docs.append(
            Doc(
                title=f"Attention — {subject}",
                content=body,
                tags="anomalie, tarif, validation, moov money",
                source_url=(row.get("source_a") or "").strip(),
                source_type="anomaly",
                intent="",
                category="Anomalies",
                layer="anomaly",
                doc_id=(row.get("anomaly_id") or "").strip(),
                confidence=0.5,
            )
        )

    return docs


def _as_text_list(val: object) -> list[str]:
    if val is None:
        return []
    if isinstance(val, list):
        return [str(x).strip() for x in val if str(x).strip()]
    s = str(val).strip()
    return [s] if s else []


def _lexicon_dirs() -> list[Path]:
    """Linguiste local, puis copie embarquée dans l’image API (Railway)."""
    return [
        ROOT / "data" / "lexicons copy",
        API_DIR / "data" / "lexicons copy",
        API_DIR / "data" / "lexicons",
        ROOT / "data" / "lexicons",
    ]


def _lexicon_lemma_paths() -> list[Path]:
    names = ("lexicon_metier.json", "lexicon_conversationnel.json")
    for folder in _lexicon_dirs():
        found = [folder / name for name in names if (folder / name).is_file()]
        if found:
            return found
    return []


def _lexicon_example_index() -> dict[str, str]:
    """example_fang_ntumu par id de lemme (copy linguiste en priorité)."""
    idx: dict[str, str] = {}
    for path in _lexicon_lemma_paths():
        try:
            rows = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        if not isinstance(rows, list):
            continue
        for row in rows:
            if not isinstance(row, dict):
                continue
            lid = (row.get("id") or "").strip()
            ex = (row.get("example_fang_ntumu") or "").strip()
            if lid and ex and lid not in idx:
                idx[lid] = ex
    return idx


def _lexicon_faq_paths() -> list[Path]:
    """Fichier linguiste en priorité (`lexicons copy`), puis lot embarqué / généré."""
    return [d / "faq_correspondant.json" for d in _lexicon_dirs()]


def _load_lexicon_faq_docs(*, statuses: set[str] | None = None) -> list[Doc]:
    """FAQ fang relues (ok + draft) — canned uniquement s’il y a une réponse fang."""
    allow = {s.lower() for s in (statuses or {"ok", "draft"})}
    examples = _lexicon_example_index()
    docs: list[Doc] = []
    for path in _lexicon_faq_paths():
        if not path.is_file():
            continue
        try:
            items = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        if not isinstance(items, list):
            continue
        for item in items:
            if not isinstance(item, dict):
                continue
            if (item.get("status") or "").strip().lower() not in allow:
                continue
            answer_fang = item.get("answer_fang_ntumu") or ""
            if isinstance(answer_fang, list):
                answer_fang = " ".join(_as_text_list(answer_fang))
            answer_fang = str(answer_fang).strip()
            if not answer_fang:
                continue
            answer_fr = (item.get("answer_fr") or "").strip()
            title = (item.get("question_fr") or item.get("faq_id") or "").strip()
            if not title:
                continue
            qs = _as_text_list(item.get("question_fang_ntumu")) + _as_text_list(
                item.get("question_fr")
            )
            faq_toks = _tokens(" ".join(qs))
            for lid in (item.get("lexicon_ids") or "").split("|"):
                lid = lid.strip()
                ex = examples.get(lid) or ""
                if not ex or ex in qs:
                    continue
                # Ne pas coller un lemme hors sujet (ex. CV-066 « Nge nlem » sur le solde).
                if faq_toks & _tokens(ex):
                    qs.append(ex)
            faq_id = (item.get("faq_id") or "").strip()
            tags = " ".join(
                qs
                + [
                    "fang",
                    str(item.get("category") or ""),
                    str(item.get("intent_ids") or ""),
                    faq_id,
                ]
            )
            docs.append(
                Doc(
                    title=title,
                    content=answer_fr or answer_fang,
                    content_fang=answer_fang,
                    tags=tags,
                    source_url=(item.get("source_url") or "").strip(),
                    source_type="faq_lexicon",
                    intent=(item.get("intent_ids") or "").split("|")[0].strip(),
                    category=(item.get("category") or "").strip(),
                    layer="seed",
                    doc_id=faq_id,
                    confidence=0.95,
                    variants="|".join(qs),
                )
            )
        if docs:
            break
    return docs


def _load_json_docs() -> list[Doc]:
    docs: list[Doc] = []
    for path, layer in ((SEED, "seed"), (SCRAPED, "scraped")):
        for item in _items_from_json(path):
            if not item.get("title") or not item.get("content"):
                continue
            docs.append(
                Doc(
                    title=item["title"],
                    content=item["content"],
                    content_en=item.get("content_en", ""),
                    content_fang=item.get("content_fang", ""),
                    tags=item.get("tags", ""),
                    source_url=item.get("source_url", ""),
                    source_type=item.get("source_type", layer),
                    intent="",
                    category="",
                    layer=layer,
                    doc_id=item.get("id") or "",
                    confidence=0.7 if layer == "seed" else 0.6,
                    scope=_doc_scope(item, layer),
                )
            )
    return docs


def _doc_scope(item: dict, layer: str) -> str:
    """Périmètre d'une fiche seed ou extraite : marquage explicite, sinon page hors Moov."""
    scope = str(item.get("scope") or "").strip().lower()
    if scope:
        return scope
    if layer == "scraped":
        host = re.sub(r"(?i)^https?://(www\.)?", "", item.get("source_url") or "").split("/")[0].lower()
        if host and "moov" not in host:
            return "external"
    return ""


OUT_OF_SCOPE = frozenset({"telecom", "external"})


def in_scope(doc: Doc, language: str) -> bool:
    """La fiche peut-elle nourrir une réponse dans cette langue ?

    Les fiches télécom restent servies en fang : les réponses validées d'OBIANG
    reposent sur leur `content_fang`, qui n'est pas touché.
    """
    return language == "fang" or doc.scope not in OUT_OF_SCOPE


_COVERAGE_STOP = frozenset("""
les des une pour par sur avec dans est sont quel quelle quels quelles quoi comment combien
mon mes votre vos son ses aux que qui pas plus faire peut puis dois doit faut avoir etre
the and for what how can are you your with this that from does have
""".split())


def _content_words(text: str) -> list[str]:
    """Mots de contenu (3 lettres et plus, hors mots outils), SANS expansion de synonymes."""
    return [t for t in _normalize(text).split() if len(t) > 2 and t not in _COVERAGE_STOP]


def coverage(query: str, doc: Doc, language: str = "fr") -> float:
    """Part des mots de contenu de la question présents dans la fiche (0 à 1).

    Borné, contrairement au score brut du classement : sert de seuil de
    pertinence. Un mot compte s'il figure dans la fiche, ou si ses cinq
    premières lettres y figurent (« coûte » / « coût », « transférer » / « transfert »).
    """
    words = _content_words(query)
    if not words:
        return 0.0
    body = f"{doc.title} {doc.content} {doc.content_en} {doc.tags} {doc.intent} {doc.category} {doc.variants}"
    if language == "fang":
        body += f" {doc.content_fang}"
    hay = set(_normalize(body).split())
    prefixes = {t[:5] for t in hay if len(t) >= 5}
    hits = sum(1 for w in words if w in hay or (len(w) >= 5 and w[:5] in prefixes))
    return hits / len(words)


def load_corpus() -> tuple[list[Doc], list[IntentNode]]:
    docs = _load_json_docs()
    docs.extend(_load_lexicon_faq_docs())
    intents: list[IntentNode] = []
    if DATA_DIR.is_dir():
        intents = _load_intents(DATA_DIR)
        docs.extend(_load_dataset_docs(DATA_DIR))
    return docs, intents


DOCS: list[Doc]
INTENTS: list[IntentNode]
DOCS, INTENTS = load_corpus()


def reload_docs() -> int:
    """Recharge seed + scraped + corpus data/ en mémoire."""
    global DOCS, INTENTS
    from app import fang_search

    fang_search.invalidate()
    DOCS, INTENTS = load_corpus()
    return len(DOCS)


def corpus_stats() -> dict:
    by_layer: dict[str, int] = {}
    by_type: dict[str, int] = {}
    for d in DOCS:
        by_layer[d.layer] = by_layer.get(d.layer, 0) + 1
        by_type[d.source_type] = by_type.get(d.source_type, 0) + 1
    return {
        "total": len(DOCS),
        "intents": len(INTENTS),
        "by_layer": by_layer,
        "by_type": by_type,
        "data_dir": str(DATA_DIR.relative_to(ROOT)) if DATA_DIR.exists() else "",
        "hierarchical": True,
    }


def _char_ngrams(text: str, n: int = 3) -> set[str]:
    s = _normalize(text).replace(" ", "")
    if len(s) < n:
        return {s} if s else set()
    return {s[i : i + n] for i in range(len(s) - n + 1)}


def _score_overlap(q: set[str], text: str, tags: str = "") -> float:
    """Score lexical + n-grammes (proxy sémantique léger sans embeddings)."""
    if not q:
        return 0.0
    hay_tokens = _tokens(text)
    tag_tokens = _tokens(tags)
    overlap = q & hay_tokens
    norm_hay = _normalize(text)
    score = 0.0
    if overlap:
        score = len(overlap) / max(len(q), 1)
        score += 0.18 * len(overlap & tag_tokens)
    else:
        if norm_hay and any(t in norm_hay for t in q if len(t) > 4):
            score = 0.22
        else:
            score = 0.0
    for t in q:
        if len(t) >= 5 and t in norm_hay:
            score += 0.03
    # Similarité n-grammes (compense synonymes / typos légères)
    q_ng = set()
    for t in q:
        q_ng |= _char_ngrams(t, 3)
    d_ng = _char_ngrams(text[:800], 3)
    if q_ng and d_ng:
        jacc = len(q_ng & d_ng) / max(len(q_ng | d_ng), 1)
        score += 0.35 * jacc
    return score


def route_intents(query: str, limit: int = 3) -> list[tuple[IntentNode, float]]:
    """Niveau 1 — routage d’intention."""
    q = _tokens(query)
    qn = _normalize(query)
    if not q and not qn:
        return []
    scored: list[tuple[IntentNode, float]] = []
    for node in INTENTS:
        score = _score_overlap(q, " ".join(node.utterances) + " " + node.name, node.category)
        # Match intent_name snake_case
        intent_bits = set(node.name.replace("_", " ").split())
        score += 0.25 * len(q & intent_bits)
        for utt in node.utterances:
            un = _normalize(utt)
            if un and (un in qn or qn in un):
                score += 0.45
                break
        if score >= 0.18:
            scored.append((node, score))
    scored.sort(key=lambda x: x[1], reverse=True)
    return scored[:limit]


def _layer_boost(query: str, layer: str) -> float:
    q = _tokens(query) | set(_normalize(query).split())
    # Mots courts utiles (pin) exclus du tokenizer len>2 stop — on les réinjecte.
    qn = _normalize(query)
    if "pin" in qn.split() or "pin" in qn:
        q.add("pin")
    if q & TARIFF_HINTS:
        if layer == "pricing":
            return 0.55
        if layer == "faq":
            return 0.05  # préfère la grille tarifaire structurée
    if q & PROCEDURE_HINTS and layer == "procedure":
        return 0.28
    if layer == "faq":
        return 0.12
    if {"pin", "fraude", "bloque", "bloqué", "vol"} & q or "code pin" in qn:
        if layer == "support":
            return 0.85
        if layer == "faq":
            return -0.15
    return 0.0


def doc_text(doc: Doc, language: str = "fr") -> str:
    """Corps à servir selon la langue de sortie. Fang uniquement si validé."""
    if language == "en" and doc.content_en.strip():
        return doc.content_en.strip()
    if language == "fang" and doc.content_fang.strip():
        return doc.content_fang.strip()
    return (doc.content or "").strip()


def search(query: str, language: str = "fr", limit: int = 3) -> list[tuple[Doc, float]]:
    """
    Retrieval hiérarchique :
      1) intents → 2) filtrage catégorie/intent → 3) ranking documents multi-couches.
    """
    q = _tokens(query)
    if not q:
        return []

    intent_hits = route_intents(query, limit=3)
    top_intents = {n.name for n, _ in intent_hits}
    top_categories = {_normalize(n.category) for n, _ in intent_hits if n.category}
    intent_scores = {n.name: s for n, s in intent_hits}

    scored: list[tuple[Doc, float]] = []
    for doc in DOCS:
        if not in_scope(doc, language):
            continue
        hay = (
            f"{doc.title} {doc.content} {doc.content_en} {doc.content_fang} "
            f"{doc.tags} {doc.intent} {doc.category}"
        )
        # FAQ linguiste : overlap distinctif avec la question, pas un seul
        # mot grammatical (eyong, etc.) qui ferait un faux canned hors corpus.
        if language == "fang" and doc.source_type == "faq_lexicon":
            overlap = q & _tokens(f"{doc.tags} {doc.title}")
            weak = {
                "eyong",
                "fang",
                "compte",
                "yaan",
                "yaann",
                "mote",
                "gueki",
                "ligne",
                "mone",
                "nlem",
            }
            distinctive = overlap - weak
            if not distinctive and not any(len(t) >= 6 for t in overlap):
                continue
        base = _score_overlap(q, hay, doc.tags)
        if base <= 0:
            continue

        score = base
        # Niveau 2 — boost si même intent / catégorie que le routage.
        if doc.intent and doc.intent in top_intents:
            score += 0.4 + 0.15 * intent_scores.get(doc.intent, 0)
        elif doc.category and _normalize(doc.category) in top_categories:
            score += 0.2

        score += _layer_boost(query, doc.layer)
        # Si un montant est cité, privilégier la tranche tarifaire correspondante.
        if doc.layer == "pricing":
            amounts = [int(x) for x in re.findall(r"\d{3,9}", query.replace(" ", ""))]
            # title format: Tarif — … (min-max FCFA)
            m = re.search(r"\((\d+)\s*-\s*(\d+)\s*FCFA\)", doc.title, re.I)
            if m and amounts:
                lo, hi = int(m.group(1)), int(m.group(2))
                if any(lo <= a <= hi for a in amounts):
                    score += 0.5
                else:
                    score -= 0.15
        score *= 0.85 + 0.15 * LAYER_PRIORITY.get(doc.layer, 0.7)
        score *= 0.9 + 0.1 * min(max(doc.confidence, 0.3), 1.0)

        if language == "en" and doc.content_en:
            score += 0.05
        # Fang POC : prioriser le corpus validé (seed) — uniquement si overlap lexical réel.
        if language == "fang":
            if doc.content_fang.strip() and base >= 0.16:
                score += 0.65
                if doc.layer == "seed":
                    score += 0.22
            elif not doc.content_fang.strip():
                score *= 0.55
            elif base < 0.16:
                # Bruit n-grammes hors corpus → ne pas remonter un canned au hasard.
                continue

        if score >= 0.16:
            scored.append((doc, score))

    # Fang : recherche phonétique + BM25 fusionnés (RRF) sur les FAQ linguiste.
    # Un résultat confiant vaut canned (score ≥ 1.0) même si le recouvrement
    # lexical exact a échoué (STT qui écrit « oué » pour « wué »).
    if language == "fang":
        from app import fang_search

        for hit in fang_search.rank(query, DOCS, limit=3):
            if not hit.confident:
                break
            doc = next(
                (d for d in DOCS if d.source_type == "faq_lexicon" and d.doc_id == hit.faq_id),
                None,
            )
            if doc is None or not doc.content_fang.strip():
                continue
            # Confiant = en tête : au-dessus du meilleur score lexical des FAQ fang,
            # sinon un recouvrement grossier sur une autre FAQ garderait la main.
            best_native = max((sc for d, sc in scored if d.content_fang.strip()), default=0.0)
            fused_score = max(1.0 + 2.0 * hit.fused, best_native + 0.3)
            for i, (d, sc) in enumerate(scored):
                if d is doc:
                    scored[i] = (d, max(sc, fused_score))
                    break
            else:
                scored.append((doc, fused_score))

    # Si aucun doc boosté mais intents trouvés : ramener les meilleurs docs de ces intents.
    if not scored and top_intents:
        for doc in DOCS:
            if (
                doc.intent in top_intents
                and doc.layer in ("faq", "knowledge", "procedure", "pricing")
                and in_scope(doc, language)
            ):
                scored.append((doc, 0.35 + intent_scores.get(doc.intent, 0)))

    # En fang : trier d'abord les docs avec content_fang validé.
    if language == "fang":
        scored.sort(
            key=lambda x: (1 if x[0].content_fang.strip() else 0, x[1]),
            reverse=True,
        )
    else:
        scored.sort(key=lambda x: x[1], reverse=True)

    # Diversité : 1 doc / doc_id, max 2 pricing, mélanger les couches.
    out: list[tuple[Doc, float]] = []
    seen_ids: set[str] = set()
    seen_title_prefix: set[str] = set()
    layer_counts: dict[str, int] = {}
    wants_tariff = bool(_tokens(query) & TARIFF_HINTS) or any(
        h in _normalize(query) for h in ("frais", "tarif", "combien", "cout", "coût")
    )
    for doc, score in scored:
        did = doc.doc_id or f"{doc.layer}:{_normalize(doc.title)[:60]}"
        if did in seen_ids:
            continue
        # Évite doublons de titres quasi identiques (FAQ tranches, pages KB).
        prefix = _normalize(doc.title)[:48]
        if prefix in seen_title_prefix:
            continue
        lc = layer_counts.get(doc.layer, 0)
        if doc.layer == "pricing" and lc >= 2:
            continue
        if doc.layer == "faq" and lc >= (1 if wants_tariff else 3):
            continue
        if doc.layer == "knowledge" and lc >= 2:
            continue
        if doc.layer == "anomaly" and lc >= 1:
            continue
        # Fang : éviter de saturer le top-k avec du CSV sans traduction validée.
        if language == "fang" and not doc.content_fang.strip() and doc.layer != "seed":
            if sum(1 for d, _ in out if d.content_fang.strip()) == 0 and len(out) >= max(1, limit - 1):
                continue
        seen_ids.add(did)
        seen_title_prefix.add(prefix)
        layer_counts[doc.layer] = lc + 1
        out.append((doc, score))
        if len(out) >= limit:
            break
    return out


def answer(query: str, language: str = "fr") -> tuple[str, list[dict]]:
    hits = search(query, language=language, limit=4)
    if language == "fang":
        from app import poc_metrics

        poc_metrics.record_fang_turn(validated=any(d.content_fang.strip() for d, _ in hits))
    sources = [
        {
            "title": d.title,
            "source_type": d.source_type,
            "source_url": d.source_url,
            "score": round(s, 3),
            "layer": d.layer,
            "intent": d.intent,
            "category": d.category,
        }
        for d, s in hits
    ]
    if not hits:
        if language == "en":
            return (
                "I couldn't find precise information. Please rephrase, or dial 222 "
                "from a Moov mobile, or +241 11 79 22 00.",
                sources,
            )
        if language == "fang":
            from app.language import frame_reply

            return (
                frame_reply(
                    "Je n'ai pas trouvé d'information précise. "
                    "Reformulez, ou composez le 222 depuis un mobile Moov.",
                    "fang",
                ),
                sources,
            )
        return (
            "Je n'ai pas trouvé d'information précise. Reformulez, ou composez le 222 "
            "depuis un mobile Moov, ou +241 11 79 22 00.",
            sources,
        )
    best = hits[0][0]
    text = clean_fallback_text(doc_text(best, language))
    if language == "fang" and not best.content_fang.strip():
        from app.language import frame_reply

        text = frame_reply(clean_fallback_text(best.content), "fang")
    elif language != "fang" and len(hits) > 1 and len(text) < 260:
        # Fiche courte : compléter avec la suivante si elle porte sur le même sujet.
        second_doc, second_score = hits[1]
        if second_score >= 0.7 * hits[0][1] and second_doc.intent == best.intent:
            extra = clean_fallback_text(doc_text(second_doc, language))
            if extra and extra not in text:
                text = f"{text} {extra}"
    # Sans LLM, dire de quoi parle la fiche : une grille tarifaire seule
    # (« Frais : 1 000 FCFA ») ne dit pas à quelle opération elle s'applique.
    title = (best.title or "").strip().rstrip("?").strip()
    if language != "fang" and title and best.layer in {"pricing", "knowledge", "procedure", "faq"}:
        if title.lower() not in text.lower():
            text = f"Concernant « {title} » : {text}"
    return text.strip(), sources


_SECURITY_BOILERPLATE = re.compile(
    r"(?is)\s*S[ée]curit[ée]\s*:\s*Never request.*?(secure Moov Money flow\.|$)"
)


def clean_fallback_text(text: str) -> str:
    """Corps d'une fiche servi tel quel au client : sans le rappel de sécurité
    anglais destiné au modèle, ni doubles espaces."""
    out = _SECURITY_BOILERPLATE.sub("", text or "")
    return re.sub(r"\s{2,}", " ", out).strip()
