"""Prononciation du fang ntumu pour la voix.

Les lexiques du linguiste (`data/lexicons*/lexicon_*.json`) portent pour chaque
lemme une forme fang et une respellisation pratique (`pron_fang_practical`).
Ce module les met au service de la voix :

- `core_guide` / `pronunciation_guide` : guide syllabique injecté dans les
  consignes du modèle Live, qui lit sinon le fang avec une phonologie française ;
- `spoken_form` : forme parlée envoyée au TTS (ElevenLabs), le texte affiché
  restant la graphie d'origine ;
- `stt_prompt` : amorce Whisper construite depuis le lexique Moov Money.

Les marques, codes USSD et chiffres (`keep_fr.json`) restent en français.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from app.knowledge import _lexicon_dirs

_MIN_FORM_LEN = 3
_MIN_STT_LETTERS = 4
_TRAILING_PUNCT = " .?!,;:…"
_STATUS_ORDER = {"validated": 0, "ok": 1, "draft": 2}
_ALLOWED_STATUS = set(_STATUS_ORDER)
_CONVERSATIONAL_CORE = {"greet", "close", "thanks", "confirm", "decline", "repair", "identity", "polite"}
_STT_MAX_CHARS = 600


@dataclass(frozen=True)
class Entry:
    id: str
    lemma_fr: str
    fang: str
    pron: str
    status: str
    keep_fr: bool
    category: str
    source: str  # "conversationnel" | "metier"
    example: str = ""  # énoncé usager (`example_fang_ntumu`), orthographe alignée sur la FAQ


def _first_file(name: str) -> Path | None:
    for folder in _lexicon_dirs():
        path = folder / name
        if path.is_file():
            return path
    return None


def _rows(name: str) -> list[dict]:
    path = _first_file(name)
    if not path:
        return []
    try:
        rows = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return []
    return [r for r in rows if isinstance(r, dict)] if isinstance(rows, list) else []


def _truthy(value: object) -> bool:
    return str(value or "").strip().lower() in {"1", "true", "yes", "oui"}


def _letters(value: str) -> str:
    return re.sub(r"[^a-zà-ÿ]", "", (value or "").lower())


@lru_cache(maxsize=1)
def entries() -> tuple[Entry, ...]:
    out: list[Entry] = []
    for source, name in (("conversationnel", "lexicon_conversationnel.json"), ("metier", "lexicon_metier.json")):
        for row in _rows(name):
            fang = " ".join(str(row.get("fang_ntumu") or "").split()).rstrip(_TRAILING_PUNCT)
            pron = " ".join(str(row.get("pron_fang_practical") or "").split()).rstrip(_TRAILING_PUNCT)
            status = str(row.get("status") or "").strip().lower()
            if not fang or not pron or status not in _ALLOWED_STATUS and status != "keep_fr":
                continue
            out.append(
                Entry(
                    id=str(row.get("id") or "").strip(),
                    lemma_fr=str(row.get("lemma_fr") or "").strip(),
                    fang=fang,
                    pron=pron,
                    status=status,
                    keep_fr=_truthy(row.get("keep_fr_in_speech")) or status == "keep_fr",
                    category=str(row.get("category") or "").strip(),
                    source=source,
                    example=" ".join(str(row.get("example_fang_ntumu") or "").split()).rstrip(_TRAILING_PUNCT),
                )
            )
    # Plus long d'abord : « Akiba abui » avant « Akiba ».
    out.sort(key=lambda e: (-len(e.fang), _STATUS_ORDER.get(e.status, 9)))
    return tuple(out)


@lru_cache(maxsize=1)
def keep_fr_rules() -> dict:
    path = _first_file("keep_fr.json")
    if not path:
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    return data if isinstance(data, dict) else {}


def _informative(entry: Entry) -> bool:
    """La respellisation apporte-t-elle autre chose qu'un découpage syllabique ?"""
    return _letters(entry.pron) != _letters(entry.fang)


def _speakable(entry: Entry) -> bool:
    return (
        not entry.keep_fr
        and entry.status in _ALLOWED_STATUS
        and len(entry.fang) >= _MIN_FORM_LEN
        and "gabon telecom" not in entry.fang.lower()
        and _informative(entry)
    )


def _pattern(form: str) -> re.Pattern[str]:
    # Frontières « lettre / non-lettre » : \b ne connaît pas les voyelles accentuées.
    return re.compile(rf"(?<![a-zà-ÿ]){re.escape(form)}(?![a-zà-ÿ])", re.IGNORECASE)


def _match_case(original: str, replacement: str) -> str:
    if original[:1].isupper() and replacement:
        return replacement[0].upper() + replacement[1:]
    return replacement


def spoken_form(text: str) -> str:
    """Forme parlée d'un texte fang : formes validées remplacées par leur respellisation.

    Ne touche ni aux marques ni aux codes (`keep_fr`), ni aux formes dont la
    respellisation n'est qu'un découpage syllabique du même mot.
    """
    out = text or ""
    if not out.strip():
        return out
    for entry in entries():
        if not _speakable(entry):
            continue
        pattern = _pattern(entry.fang)
        if not pattern.search(out):
            continue
        out = pattern.sub(lambda m, e=entry: _match_case(m.group(0), e.pron), out)
    return out


def _found_in(text: str) -> list[Entry]:
    found: list[Entry] = []
    lowered = (text or "").lower()
    for entry in entries():
        if entry.keep_fr or len(entry.fang) < _MIN_FORM_LEN:
            continue
        if entry.fang.lower() in lowered and _pattern(entry.fang).search(text):
            found.append(entry)
    found.sort(key=lambda e: (_STATUS_ORDER.get(e.status, 9), 0 if _informative(e) else 1, -len(e.fang)))
    return found


def pronunciation_guide(text: str, limit: int = 8) -> str:
    """« Mbolo = m-bo-lo ; Ma yem = ma yèm » pour les formes présentes dans `text`."""
    pairs: list[str] = []
    seen: set[str] = set()
    for entry in _found_in(text):
        key = entry.fang.lower()
        if key in seen:
            continue
        seen.add(key)
        pairs.append(f"{entry.fang} = {entry.pron}")
        if len(pairs) >= limit:
            break
    return " ; ".join(pairs)


def _brand_pairs(forms: tuple[str, ...]) -> list[str]:
    pairs: list[str] = []
    for item in keep_fr_rules().get("brands") or []:
        form = str(item.get("form") or "").strip()
        pron = str(item.get("pron_practical") or "").strip()
        if form in forms and pron:
            pairs.append(f"{form} = {pron}")
    return pairs


@lru_cache(maxsize=1)
def core_guide(limit: int = 10) -> str:
    """Formules validées les plus fréquentes + marques, pour la consigne système Live."""
    pairs: list[str] = []
    seen: set[str] = set()
    for entry in sorted(entries(), key=lambda e: (_STATUS_ORDER.get(e.status, 9), len(e.fang))):
        if entry.status != "validated" or entry.source != "conversationnel":
            continue
        if entry.category and entry.category not in _CONVERSATIONAL_CORE:
            continue
        if len(entry.fang) > 30 or ". " in entry.fang or entry.fang.lower() in seen:
            continue
        seen.add(entry.fang.lower())
        pairs.append(f"{entry.fang} = {entry.pron}")
        if len(pairs) >= limit:
            break
    pairs.extend(_brand_pairs(("Moov Money", "Ayem", "Moov Assist")))
    return " ; ".join(pairs)


# Catégories métier Moov Money, par priorité pour l'amorce Whisper (cœur MVP d'abord).
_STT_METIER_CATEGORIES = {
    "Transfert": 0, "Retrait": 0, "Dépôt": 0, "Compte": 0, "Paiement": 1, "Tarifs": 1,
    "Plafonds": 1, "Sécurité": 1, "Support": 2, "Factures": 2, "Banking": 3,
    "International": 3, "Institutionnel": 3,
}


def _stt_rank(entry: Entry) -> tuple[int, int, int]:
    """Validé conversationnel, puis lexique métier Moov Money, puis le reste du draft."""
    if entry.status == "validated" and entry.source == "conversationnel":
        tier = 0
    elif entry.source == "metier" and entry.category in _STT_METIER_CATEGORIES:
        tier = 1
    elif entry.source == "metier":
        tier = 2
    else:
        tier = 3
    return (tier, _STATUS_ORDER.get(entry.status, 9), len(entry.fang))


@lru_cache(maxsize=1)
def stt_prompt() -> str:
    """Amorce Whisper fang : marques Moov Money, USSD, puis formes fang du lexique."""
    terms: list[str] = []
    seen: set[str] = set()

    def add(term: str) -> bool:
        clean = " ".join((term or "").split())
        if not clean or clean.lower() in seen:
            return True
        if len(", ".join(terms + [clean])) + 1 > _STT_MAX_CHARS:
            return False
        seen.add(clean.lower())
        terms.append(clean)
        return True

    for form in ("Moov Money", "Moov Africa", "Ayem", "Moov Assist", "PayXpress", "GIMACPAY", "Moov Money Online"):
        add(form)
    for item in keep_fr_rules().get("ussd_and_contacts") or []:
        form = str(item.get("form") or "")
        note = str(item.get("note") or "").lower()
        # Codes du périmètre Moov Money et service client ; pas les codes forfaits télécom.
        if (form.startswith("*555") or form == "222") and "heures liberté" not in note:
            add(form)
    add("FCFA")
    add("code PIN")
    ranked = sorted(
        (e for e in entries() if not e.keep_fr and e.status in _ALLOWED_STATUS and e.category != "Télécom"),
        key=_stt_rank,
    )

    def usable(form: str, entry: Entry) -> bool:
        if not form or "gabon telecom" in form.lower() or len(form) > 40:
            return False
        # Une virgule ou une seconde phrase casserait la liste ; un lemme identique
        # au français ou trop court n'apporte rien à la reconnaissance.
        if "," in form or ". " in form or "…" in form:
            return False
        return form.lower() != entry.lemma_fr.lower() and len(_letters(form)) >= _MIN_STT_LETTERS

    # 1. Formules conversationnelles validées (Mbolo, Akiba, Ma kobo foulassi…).
    for entry in ranked:
        if _stt_rank(entry)[0] == 0 and usable(entry.fang, entry) and not add(entry.fang):
            break
    # 2. Énoncés usagers du lexique métier Moov Money (« Ma kùmù lôme mwaan ») :
    #    ce que les clients disent, dans l'orthographe alignée sur la FAQ.
    examples = sorted(
        (e for e in ranked if _stt_rank(e)[0] == 1 and usable(e.example, e)),
        key=lambda e: (_STT_METIER_CATEGORIES.get(e.category, 9), len(e.example)),
    )
    for entry in examples:
        if not add(entry.example):
            break
    # 3. Formes restantes du lexique.
    for entry in ranked:
        if usable(entry.fang, entry) and not add(entry.fang):
            break
    return ", ".join(terms) + "."


def reset_cache() -> None:
    entries.cache_clear()
    keep_fr_rules.cache_clear()
    core_guide.cache_clear()
    stt_prompt.cache_clear()
