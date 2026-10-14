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

from app.fang_demo import _phonetic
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
où sa se ses si son ta te tes tu un une va vu y ça c d m n s t qu est es as ai été mais ok
""".split())
_FR_SHORT_PLAIN = frozenset(_strip_accents(w) for w in _FR_SHORT)
# Particules courtes communes au français et au fang (« a ne », « ma yem », « me ne »,
# « o ne », « ye wa ») : une phrase faite uniquement de celles-ci ne prouve aucune langue.
_SHARED_PARTICLES = frozenset("a ne ma me se e o ye be wa".split())
_WORD_RE = re.compile(r"[a-zà-öø-ÿ]+", re.I)

# Squelettes sonores du nom de l'assistante (même réduction que la correspondance
# phonétique) : « Ayem », « AYEM », « Hayem », « Ahyem », « Aïem » donnent « aiem »,
# « Ayème », « Ayeme » donnent « aieme ». Le nom ne dit rien de la langue parlée :
# le client l'emploie en français comme en fang.
_ASSISTANT_NAME_SOUNDS = frozenset(_phonetic(w) for w in ("Ayem", "Ayème"))
# Forme en deux mots que donne la transcription (« A yem, bonjour », « Ha-yème ») :
# « A yem » n'est pas du fang, c'est le nom découpé. « Ma yem » (fang) n'est pas visé.
_ASSISTANT_NAME_SPLIT = re.compile(r"(?i)(?<![\w'’])(?:a|ah|ha)[\s-]+y[eèé]m+e?\b")
# Noms des personnages des langues natales : comme le nom de l'assistante, ils ne
# disent rien de la langue parlée (« Je veux parler à Obiang » est du français).
_PERSONA_NAMES = frozenset({"obiang", "moussavou", "igondjo"})
# Noms des langues natales : les citer (« je parle fang, mais répondez en français »)
# n'est pas les parler. Seul le détecteur statistique les compte comme marqueurs.
_LANGUAGE_NAMES = frozenset("""
fang ekang punu yipunu ipunu bapunu kota ikota bakota mekota myene omyene mpongwe
""".split())
# Copule fang juste après le nom (« Ayem a-ne zé ? » : qui est Ayem), telle que la
# transcription l'écrit (« a ne », « anné », « a nez », « o-ne »), et « me ne »
# (FQ-035 « Ye me ne ve code PIN »). Appliquée au texte sans le nom, sans accents.
# En français, « à ne » n'existe que devant une négation (« à ne pas »).
_FANG_COPULA = re.compile(
    r"^(?:a|o)[\s-]?nn?e[sz]?\b(?![\s-]+(?:pas|plus|jamais|rien|que|qu|personne)\b)"
    r"|\bme[\s-]+ne\b"
)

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
        ("knowledge/test_myene.json", ("question_myene", "content_myene", "question_fang", "content_fang"), ("question_fr", "content_fr", "title")),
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


def _drop_words(text: str, drop) -> str:
    """`text` sans les mots pour lesquels `drop(mot)` est vrai.

    Vide seulement si un mot a été retiré et qu'il ne reste ni lettre ni chiffre :
    « 5000 » ou « ? » restent tels quels, pour ne pas devenir un « appel » en français.
    """
    dropped = False

    def keep_or_drop(m: re.Match[str]) -> str:
        nonlocal dropped
        if drop(m.group(0)):
            dropped = True
            return ""
        return m.group(0)

    kept = _WORD_RE.sub(keep_or_drop, text or "")
    if not dropped:
        return (text or "").strip()
    if not re.search(r"\w", kept):
        return ""
    # Ponctuation laissée en tête par le mot retiré (« Ayem, quel est… » → « quel est… »).
    return re.sub(r"\s{2,}", " ", kept).strip().lstrip(",;:!.?-\u2013 ").strip()


def is_assistant_name(word: str) -> bool:
    """Le mot est le nom de l'assistante, sous l'une de ses graphies (« Ayem », « Hayem », « Ayème »…)."""
    return _phonetic(word) in _ASSISTANT_NAME_SOUNDS


def without_assistant_name(text: str | None) -> str:
    """Le message sans le nom de l'assistante, ni ses graphies proches.

    « Bonjour Ayem », « Ayem, quel est mon solde ? », « Merci Ayem », « A yem,
    bonjour » se jugent sur ce qui reste : le nom vient du fang mais le client
    l'emploie dans toutes les langues, il ne prouve donc aucune langue. Chaîne
    vide : le client n'a dit que le nom.
    """
    split = _ASSISTANT_NAME_SPLIT.sub(" Ayem ", text or "")
    return _drop_words(split, is_assistant_name)


def _without_names(text: str | None) -> str:
    """Le message sans le nom de l'assistante ni ceux des personnages (OBIANG, MOUSSAVOU, IGONDJO)."""
    core = without_assistant_name(text)
    return _drop_words(core, lambda w: _strip_accents(w.lower()) in _PERSONA_NAMES) if core else ""


def _native_signal(core: str) -> bool:
    """Le texte (sans les noms) porte-t-il lui-même un signal natif : un mot propre au
    fang ou au yipunu, la copule fang, une question native qui lui ressemble, ou le
    verdict du détecteur ?"""
    if not core:
        return False
    if native_words(core) or _has_fang_copula(core):
        return True
    if native_match(core) is not None:
        return True
    return detect_language(core, preferred="fr") in VERNACULAR_LANGS


def _without_language_names(text: str) -> str:
    return _drop_words(text, lambda w: _strip_accents(w.lower()) in _LANGUAGE_NAMES)


def _reads_as_french(text: str) -> bool:
    """Les mots de `text` sont du français.

    Avec des mots de trois lettres et plus : part de français du domaine. Sans eux
    (« tu es là ? ») : tous les mots courts sont français et au moins un n'est pas
    une particule partagée avec le fang, sinon « a ne », « me ne » passeraient.
    """
    words = [_strip_accents(w.lower()) for w in _WORD_RE.findall(text or "")]
    if not words:
        return False
    if any(len(w) >= 3 for w in words):
        return french_share(text) >= LITERAL_FRENCH_SHARE
    return all(w in _FR_SHORT_PLAIN for w in words) and any(w not in _SHARED_PARTICLES for w in words)


def _has_fang_copula(core: str) -> bool:
    return bool(_FANG_COPULA.search(_strip_accents((core or "").lower())))


def _resemblance_holds_without_name(text: str) -> bool:
    """Une ressemblance phonétique avec une question native vaut-elle sans le nom ?

    Deux questions du lot 1 contiennent le nom (FQ-033 « Ayem a-ne zé ? », FQ-035
    « … akal Ayem ? ») et FQ-033 est très courte : en phonétique, « Ayem » suivi de
    n'importe quel mot court lui ressemble (mesuré le 13 oct. 2026 : « Ayem,
    arrête » 0,78, « Ayem, ça ne marche pas » 0,64, « Ayem, allô » 0,62, au-dessus
    du seuil de 0,6). Quand le message contient le nom, la ressemblance ne compte
    que si le reste porte lui-même un signal natif : un mot propre au fang ou au
    yipunu, la copule fang, ou une ressemblance du reste seul.
    """
    raw = (text or "").strip()
    core = _without_names(raw)
    if core == raw:
        return True
    return bool(core) and bool(native_words(core) or _has_fang_copula(core) or native_match(core))


def native_phonetic_match(text: str):
    """Question native reconnue en phonétique (`phonetic_match.match`), à condition
    que la ressemblance ne tienne pas au seul nom de l'assistante.

    À employer partout où une correspondance phonétique décide de la langue de
    réponse (tour vocal, Live) : « Ayem, annule » ne doit pas servir FQ-033.
    """
    from app import phonetic_match

    pm = phonetic_match.match(text)
    if pm is None or not _resemblance_holds_without_name(text):
        return None
    return pm


def is_literal_french(text: str) -> bool:
    """Phrase en français littéral : AYEM répond en français, quel que soit l'indice.

    Tous les mots sont français (ou des marques), la part de français du domaine
    est élevée, le détecteur ne voit pas de langue natale et aucune question
    native connue ne lui ressemble. Le nom de l'assistante et les noms de langue
    (« je parle fang ») ne comptent pas ; le nom seul (« Ayem ? ») est un appel,
    reçu en français. Les questions fang qui contiennent le nom restent protégées
    par leurs mots propres (« zé », « akal ») et par la copule (« a-ne », « me ne »).
    """
    raw = (text or "").strip()
    if not raw or not french_lexicon_ready():
        return False
    if not without_assistant_name(raw):
        return True
    core = _without_names(raw)
    if not core:
        # « Obiang », « Moussavou » ou « Igondjo » seul : l'appel du personnage, pas du français.
        return False
    # « Fang » seul n'est pas du français : le nom de langue n'est retiré que s'il reste autre chose.
    plain = _without_language_names(core) or core
    if core != raw and not _native_signal(plain):
        # Le message nomme l'assistante ou un personnage et rien d'autre n'y est
        # natif (« Ayem, ok », « Coucou Ayem », « Je veux parler à Obiang ») : c'est
        # du français, même avec des mots courts absents du lexique du domaine.
        return True
    if not _reads_as_french(plain):
        return False
    # Un seul mot propre au fang ou au yipunu (« zé », « a-ne », « yè ») suffit.
    if native_words(core):
        return False
    if _has_fang_copula(core):
        return False
    if detect_language(plain, preferred="fr") in VERNACULAR_LANGS:
        return False
    return native_match(raw) is None or not _resemblance_holds_without_name(raw)


def resolve_language(text: str, hint: str, detected: str) -> str:
    """Langue retenue pour répondre, à partir de la détection et de l'indice du client.

    Ordre : français littéral → « fr » (AYEM) ; fiche du corpus de démonstration ;
    langue natale vue par le détecteur ; question native reconnue en phonétique
    (OBIANG même si le client annonce « fr ») ; enfin l'indice du client, qui ne
    tranche que l'ambigu.

    Tout appel qui décide de la langue de réponse passe par ici (texte, tour
    vocal, Live, téléphonie) : `detect_language` seul n'est qu'un indice.
    """
    from app import fang_demo

    hint = (hint or "").strip().lower()
    if is_literal_french(text):
        return "fr"
    entry = fang_demo.match_entry(text)
    if entry is not None:
        return entry.language
    # Le détecteur appelé avec l'indice en langue préférée peut ne faire que le
    # renvoyer (« Marambura » juste après un tour fang revenait « fang ») : ce
    # n'est pas un verdict, une question native reconnue tranche avant lui.
    echo = detected == hint and detect_language(text, preferred="fr") not in VERNACULAR_LANGS
    if detected in VERNACULAR_LANGS and not echo:
        return detected
    pm = native_phonetic_match(text)
    if pm is not None:
        return pm.language
    if hint in VERNACULAR_LANGS or hint in ("fr", "en"):
        return hint
    return detected
