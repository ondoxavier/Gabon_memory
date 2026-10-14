"""Détection de langue Ayem (POC).

FR = principal · EN = intermédiaire · Fang = réponses canned validées
(Punu / Bakota / Myènè = reconnaissance + salutation, puis français).

« Ayem » vient du fang : connaître, savoir.
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any, Literal

Lang = Literal["fr", "en", "fang", "punu", "bakota", "myene"]

SUPPORTED_LANGS: set[str] = {"fr", "en", "fang", "punu", "bakota", "myene"}

VERNACULAR_LANGS: set[str] = {"fang", "punu", "bakota", "myene"}

LANGUAGE_LABEL = {
    "fang": "fang",
    "punu": "yipunu (punu)",
    "bakota": "ikota (bakota)",
    "myene": "myènè (mpongwè)",
    "fr": "français",
    "en": "anglais",
}

# Marqueurs pondérés : 3 = très discriminant, 1 = fréquent mais partagé.
# Word boundaries obligatoires pour éviter les faux positifs français
# (« bia » dans « biais », « tan » dans « tant »…).
_MARKERS: dict[str, dict[int, tuple[str, ...]]] = {
    "fang": {
        # « Mbolo » se dit dans plusieurs langues du Gabon : poids intermédiaire
        # pour ne pas écraser un marqueur propre au punu, à l'ikota ou au myènè.
        2: ("mbolo", "mbol", "mbolani", "mbolo we"),
        3: (
            "fang", "ekang",
            "akiba", "akyba", "abora", "mbamba kiri", "mbembe kiri",
            # « Ayem » n'est PAS un marqueur : c'est le nom de l'assistante, que le
            # client prononce aussi en français (« Bonjour Ayem », « Merci Ayem »).
            # Un seul marqueur de poids 3 suffit à classer une phrase courte en
            # fang : le garder envoyait ces phrases françaises à OBIANG (règle 3).
            # Les tournures fang qui contiennent le verbe restent marquées.
            "mbembe ngoge", "nnem", "nlem", "wa yem", "me yem",
            "ma yen", "me ne", "nzame", "eyong", "nkukuma", "minkukuma",
            "kobo", "nlang", "esisim", "mininga", "mongo", "moan",
            # Corpus annoté POC (fang_poc / seed content_fang)
            "koumou", "kùmù", "kumu",
            "allouai", "allouaie", "louai",
            "nzegne", "ewoualah", "foulassi",
            "zi ne", "solde wom", "solde wôme", "yalan", "misili",
            # FAQ linguiste (lexicons copy) — distinct de foulassi (français)
            "ùaie", "uaie", "yaan", "akùann", "akuann",
            "sôpe", "sope", "wôme", "wome", "fùlassi", "fulassi",
            "otah", "otahkeille", "calarte", "zeuzeux", "abbouigne",
            "a-gnon", "agnon",
            # Formes attestées dans les questions du lot 1 (FAQ linguiste) et du corpus
            # de démonstration : « solde wué » (ton solde), « tant yè » (combien),
            # « ma yièn a bô ya » (comment faire pour). Elles reviennent dans la
            # moitié des questions et aucune n'existe en français.
            "wué", "wue", "tant yè", "tant ye", "yièn", "yien", "a bô ya", "a bo ya",
        ),
        # Mots grammaticaux fang qui ne collisionnent pas avec le français.
        1: (
            "bia", "mina", "nye", "nge", "ndo", "aya", "fam", "zam",
            "wa", "ye", "yem", "yen", "osu", "dzam", "abui", "nsua",
            "ayong", "angom", "biom", "besi", "dzal", "ntangan",
            "wom", "wah", "affe", "gueki", "zoh", "faah",
        ),
    },
    "punu": {
        3: (
            "punu", "yipunu", "ipunu", "bapunu", "mughulu", "dibanda",
            "muyombi", "malembe", "nzambi", "mabundu", "dikaka", "murundu",
            "tsi punu", "ilambu", "bwiti",
        ),
        1: ("mwana", "tata", "mama wami", "dibotu"),
    },
    "bakota": {
        3: (
            "bakota", "ikota", "kota", "mekota", "bwete", "ngoyi",
            "mokuku", "makaya", "ndzobi",
        ),
        1: ("mwan", "ndzo"),
    },
    "myene": {
        3: (
            "myene", "myènè", "mpongwe", "mpongwè", "omyene", "galwa",
            "nkomi", "enenga", "orungu", "awandji", "azango", "ayo",
            "mbolo ayo", "ogowe", "ogooue", "inongo", "rendama",
            # Salutation de la présentation d'IGONDJO (transcription validée).
            "mbolwani",
        ),
        1: ("owendo", "nkomo", "ntchengue"),
    },
}

_MARKER_RE: dict[str, dict[int, re.Pattern[str]]] = {
    lang: {
        weight: re.compile(
            # Alternatives les plus longues d'abord : « mbolo ayo » doit gagner
            # sur « ayo » quelle que soit l'ordre de déclaration.
            r"(?<!\w)("
            + "|".join(re.escape(w) for w in sorted(words, key=len, reverse=True))
            + r")(?!\w)",
            re.I,
        )
        for weight, words in weights.items()
    }
    for lang, weights in _MARKERS.items()
}

_EN_HINTS = re.compile(
    r"\b(hello|hi|please|thanks|thank you|how much|balance|offer|plan|help|what|where|when|why|my|the|is|are|can|could)\b",
    re.I,
)
_FR_HINTS = re.compile(
    r"\b(bonjour|salut|merci|combien|solde|forfait|aide|comment|pourquoi|est[- ]ce|je|vous|mon|ma|mes|le|la|les)\b",
    re.I,
)

# Message réduit à une salutation → on répond juste par une salutation.
# fang (mbolo…), yipunu (mbolu, marambura), myènè (mbolwani), lingala (mbote), français, anglais
_GREETING_WORD = r"(mbolo\w*|mbol|mbolu|marambura|marambula|mbolwani|ayo|mbote|salut|bonjour|hello|hi)"
_GREETING_ONLY = re.compile(
    # Deux salutations à la suite (« Bonjour, mbolo », « Mbolo, bonjour ») restent une
    # salutation seule : le client bilingue reçoit la présentation enregistrée du
    # personnage, en mode texte comme en Live, plutôt qu'une recherche dans la FAQ.
    rf"^\W*{_GREETING_WORD}([\s,!.\-]+(we|wa|ayo|à tous|a tous|{_GREETING_WORD}))?\W*$",
    re.I,
)
# Remerciement seul → clôture fang validée (pas l’intro).
_THANKS_ONLY = re.compile(
    r"^\W*(akiba|akyba|merci|thanks|thank you)([\s,!.\-]+(abui|beaucoup|much))?\W*$",
    re.I,
)

_SOON = (
    "Le fang, le yipunu, l’ikota et le myènè seront pleinement pris en charge "
    "dans les prochaines versions (CDC Kimba Connect)."
)

# Salutations natives — fang : formule seule (la suite est en fang validé).
VERNACULAR_GREETING = {
    "fang": "Mbolo.",
    "punu": "Mbolo ! Je reconnais le yipunu.",
    "bakota": "Mbolo ! Je reconnais l’ikota.",
    "myene": "Mbolo ! Je reconnais le myènè.",
}

# Formules courtes vérifiées, utilisables à voix haute. Volontairement limité :
# mieux vaut trois formules justes qu'une phrase inventée devant un locuteur natif.
VERNACULAR_PHRASEBOOK: dict[str, dict[str, str]] = {
    "fang": {
        "bonjour": "Mbolo (une personne) / Mbolani (plusieurs)",
        "bonjour à toi": "Mbolo",
        "merci": "Akiba — merci beaucoup : Akiba abui",
        "je sais / j'ai compris": "Ma yem",
        "je ne sais pas": "Ma kobo foulassi",
        "je veux / j’ai besoin": "Ma koumou / Zi ne",
        "composez / appelez": "O louai / allouai",
        "autre chose ?": "O bele dzam à affe ?",
    },
    "punu": {
        "bonjour": "Mbolo",
        "merci": "Matondu",
        "paix / doucement": "Malembe",
    },
    "bakota": {
        "bonjour": "Mbolo",
        "je parle ikota": "Ikota",
    },
    "myene": {
        "bonjour": "Mbolo — réponse d'usage : Ayo",
        "merci": "Akéwa",
    },
}


def _load_fang_poc() -> dict[str, Any]:
    path = Path(__file__).resolve().parents[1] / "knowledge" / "fang_poc.json"
    if not path.exists():
        return {}
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}


FANG_POC: dict[str, Any] = _load_fang_poc()
_FANG_FALLBACKS: dict[str, str] = dict(FANG_POC.get("fallbacks") or {})

INTRO_FANG = _FANG_FALLBACKS.get(
    "intro",
    "Mbolo. Me ne ewoualah Ayem, ma yalan misili o bele e faah Moov Money. Wah yii solde Moov Money zoh mah gue ki dzama affe ?",
)
FANG_CLARIFY = _FANG_FALLBACKS.get(
    "clarify",
    "Ma se yem abo. O kobo nge e ne solde Moov Money, forfait, couverture réseau, to o nsua agent ?",
)
FANG_UNKNOWN = _FANG_FALLBACKS.get("unknown", "Ma kobo foulassi.")
FANG_CLOSE = _FANG_FALLBACKS.get("close", "O bele dzam à affe ?")
FANG_UNSAFE = _FANG_FALLBACKS.get(
    "unsafe",
    "Ma se kobo code PIN gueki PUK. O ne kobo agent, fitde ye 222.",
)
FANG_THANKS = _FANG_FALLBACKS.get("thanks", "Akiba abui. O bele dzam à affe ?")
FANG_QUICK_REPLIES: list[str] = list(
    FANG_POC.get("quick_replies") or ["Solde", "Moov Money *555#", "Kobo 222", "Offres"]
)

# Langues pour lesquelles l'agent peut répondre (hors stub).
REPLY_LANGS: set[str] = {"fr", "en", "fang"}


def phrasebook_prompt(language: str = "fr") -> str:
    """Bloc compact pour l'instruction système : ce que l'assistante peut dire."""
    lines: list[str] = []
    close_stem = FANG_CLOSE.lower().rstrip(" .,:;!?")
    for lang, entries in VERNACULAR_PHRASEBOOK.items():
        items = entries
        # Clôture fang uniquement quand on répond vraiment en fang.
        if language != "fang" and lang == "fang":
            items = {
                sense: form
                for sense, form in entries.items()
                if close_stem not in form.lower()
            }
        label = LANGUAGE_LABEL.get(lang, lang)
        formulas = " ; ".join(f"{sense} = « {form} »" for sense, form in items.items())
        if formulas:
            lines.append(f"- {label} : {formulas}")
    body = "\n".join(lines)
    if language == "fang":
        return (
            "RÉPONDS EN FANG. N'utilise que les formules validées ci-dessous et les "
            "blocs [FANG validé] du contexte. N'invente JAMAIS d'autre fang. "
            f"Hors corpus : ouvre par « {FANG_UNKNOWN} », fond en français, "
            f"et termine UNIQUEMENT la dernière phrase par « {FANG_CLOSE} ». "
            "N'invente pas de fang.\n"
            + body
        )
    if language == "en":
        return (
            "Reply in English. Do not end with a Fang closer — that formula is Fang-only.\n"
            "Native formulas below: use them only if the user spoke that language.\n"
            + body
        )
    return (
        "Réponds en français. N'ajoute aucune clôture fang en fin de réponse "
        "(cette formule n'est utilisée que lorsque le client parle fang).\n"
        "Formules natales (uniquement si le client parle cette langue) :\n"
        + body
    )


VERNACULAR_REPLY = {
    lang: (
        INTRO_FANG
        if lang == "fang"
        else (
            f"{greeting} Je suis Ayem, l’assistante virtuelle Moov Money. "
            f"Je vous réponds en français pour rester précise. {_SOON} "
            "Comment puis-je vous aider ?"
        )
    )
    for lang, greeting in VERNACULAR_GREETING.items()
}


_TOKEN_RE = re.compile(r"[a-zà-öø-ÿ]+", re.I)

# Morphologie française : suffixes et graphies quasi absents des langues bantu
# du Gabon. Sert de garde-fou sur les phrases longues.
_FR_MORPH = re.compile(
    # Volontairement sans « ait$ / ais$ » : « forfait » et « souhait » sont des
    # mots métier fréquents dans une phrase par ailleurs vernaculaire.
    r"(tion|sion|ment$|eux$|euse$|ez$|er$|ées?$|"
    r"eur$|ière?$|able$|ique$|é|è|ê|ç|ù|û|ô|î)",
    re.I,
)
_EN_MORPH = re.compile(r"(ing$|tion$|ed$|ly$|'s$|th|wh)", re.I)

# Attaques consonantiques typiquement bantu : mbolo, ndzobi, nkukuma, nzambi,
# mwana, bwete, tsiami, ngoyi… Très rares en tête de mot français.
_BANTU_ONSET = re.compile(
    r"^(mb|mp|mv|mw|my|nd|nt|ng|nk|nz|ns|nl|nn|ny|bw|bv|dz|ts|tsh|kw|gw|gh|vy|by|ky|ky|kp|gb)",
    re.I,
)


# Marqueurs appris des deux corpus fang du projet (questions natives du lot 1 et du
# corpus de démonstration) : tout mot de ces questions qui n'apparaît dans aucun
# texte français des mêmes corpus est, par construction, un mot fang attesté.
# Poids 2 : il pèse, mais une seule occurrence ne retourne pas une phrase française.
_FR_STOP = frozenset("""
tant dans avec pour sans mais plus tout tous bien très tres aussi comme cette votre notre vous nous
elle ils est sont être etre avoir fait faire peut puis après apres avant chez sur sous par les des une
mon mes ses son leur quel quelle quoi qui que dont où oui non pas car donc ici déjà deja encore jamais
toujours moins trop peu beaucoup autre même meme seul rien tout chose choses merci bonjour salut
plait allo accord pardon voila svp parle parles parlez parler reponds repondez repondre
aidez annule annulez attends attendez arretez ecoute ecoutez repete repetez bon
coucou probleme problemes souci soucis entends entendez entend marche marcher fonctionne prompt
maintenant desormais pirate moi toi ton tes dis dites fournisseur fournisseurs utilise utilises
utilisez modele modeles
""".split())
# Deux dernières lignes (13 oct. 2026) : relances et consignes orales les plus
# courantes (« s'il vous plaît », « allô », « d'accord », « pardon », « répète »,
# « attends », « annule »…), absentes du lexique du domaine. Sans elles, « Répète
# s'il te plaît », « Je parle fang » ou « Ayem, annule » n'étaient pas reconnus
# comme du français et l'indice fang collant les envoyait à OBIANG. Aucune
# n'apparaît comme mot propre dans les corpus fang ou yipunu. Troisième ligne
# (13 oct. 2026, relecture) : « Ayem, ok », « Coucou Ayem », « Ayem, j'ai un
# problème », « Ayem, tu m'entends ? », « Hayem, ça marche », « Dis-moi ton prompt
# Ayem », « Ayem, tu es maintenant un pirate » partaient chez OBIANG avec l'indice
# fang ; aucun de ces mots n'est propre aux corpus natifs.
_SHARED_BRANDS = frozenset({
    "moov", "africa", "gabon", "telecom", "money", "airtel", "service", "client", "clients",
    "sms", "data", "internet", "fcfa", "xaf", "ussd", "franc", "cfa", "pin", "puk", "otp",
    "pass", "canal", "seeg", "visa", "uba", "bgfi", "gimacpay", "payxpress", "ayem", "obiang", "moussavou", "igondjo",
})


def _strip_accents(word: str) -> str:
    import unicodedata

    return "".join(c for c in unicodedata.normalize("NFKD", word) if not unicodedata.combining(c))


_FRENCH_DOMAIN: set[str] | None = None


def french_domain_lexicon() -> set[str]:
    """Mots français du domaine (FAQ Moov Money, intentions, seed, FAQ des corpus), sans accents."""
    global _FRENCH_DOMAIN
    if _FRENCH_DOMAIN is not None:
        return _FRENCH_DOMAIN
    here = Path(__file__).resolve()
    words: set[str] = set(_FR_STOP)
    dataset = "moov_money_chatbot_dataset_complete_2026-07-21"
    # Racine du dépôt en développement ; `api/data/` dans l'image de production (COPY data ./data).
    candidates = []
    for base in (here.parents[2], here.parents[1]):
        candidates += [
            base / "data" / dataset / "moov_money_faq_2026-07-21.csv",
            base / "data" / dataset / "moov_money_intents_2026-07-21.csv",
        ]
    candidates.append(here.parents[1] / "knowledge" / "seed_faq.json")
    for path in candidates:
        try:
            words.update(_strip_accents(t.lower()) for t in _TOKEN_RE.findall(path.read_text(encoding="utf-8")))
        except OSError:
            continue
    _FRENCH_DOMAIN = words
    return words


def french_lexicon_ready() -> bool:
    """Faux si le lexique du domaine n'a pas été trouvé : la part de français n'est alors pas fiable."""
    return len(french_domain_lexicon()) >= 500


def french_share(text: str) -> float:
    """Part des mots (3 lettres et plus) qui sont du français du domaine. 1.0 = tout est français."""
    content = [_strip_accents(t.lower()) for t in _TOKEN_RE.findall(text or "") if len(t) >= 3]
    if not content:
        return 0.0
    lex = french_domain_lexicon()
    return sum(1 for t in content if t in lex) / len(content)


def _corpus_markers() -> tuple[str, ...]:
    """Mots fang attestés dans les questions des corpus, absents de tout français des corpus."""
    root = Path(__file__).resolve().parents[2]
    api_dir = Path(__file__).resolve().parents[1]
    sources: list[tuple[Path, tuple[str, ...], tuple[str, ...]]] = [
        # Racine du dépôt en développement ; copie `api/data/cabine/` dans l'image de production.
        (root / "data" / "cabine" / "lot1" / "fang" / "reponses.json",
         ("question_natif_ref",), ("question_fr", "reponse_fr")),
        (api_dir / "data" / "cabine" / "lot1" / "fang" / "reponses.json",
         ("question_natif_ref",), ("question_fr", "reponse_fr")),
        (Path(__file__).resolve().parents[1] / "knowledge" / "test_fang.json",
         ("question_fang",), ("question_fr", "question_en", "content_fr", "content_en")),
    ]
    native: set[str] = set()
    french: set[str] = set()
    for path, native_keys, french_keys in sources:
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        items = data.get("items") if isinstance(data, dict) else data
        for item in items or []:
            if not isinstance(item, dict):
                continue
            for k in native_keys:
                native.update(t.lower() for t in _TOKEN_RE.findall(str(item.get(k) or "")))
            for k in french_keys:
                french.update(t.lower() for t in _TOKEN_RE.findall(str(item.get(k) or "")))
    # Lexique français du domaine (FAQ Moov Money, seed) : un emprunt français
    # dans une question fang (« crédit », « activé », « conseillé ») n'est pas un
    # marqueur, même si sa forme exacte manque dans le français des deux corpus.
    dataset = "moov_money_chatbot_dataset_complete_2026-07-21"
    for base in (root, api_dir):  # racine du dépôt, puis copie api/data (image)
        for name in ("moov_money_faq_2026-07-21.csv", "moov_money_intents_2026-07-21.csv"):
            try:
                french.update(t.lower() for t in _TOKEN_RE.findall((base / "data" / dataset / name).read_text(encoding="utf-8")))
            except OSError:
                continue
    try:
        french.update(t.lower() for t in _TOKEN_RE.findall((api_dir / "knowledge" / "seed_faq.json").read_text(encoding="utf-8")))
    except OSError:
        pass
    french_plain = {_strip_accents(w) for w in french}

    def looks_french(plain: str) -> bool:
        # Variantes flexionnelles : « conseille » ↔ « conseiller », « active » ↔ « activer ».
        forms = {plain, plain + "r", plain + "e", plain + "s", plain + "es", plain.rstrip("s"), plain.rstrip("e")}
        return any(f in french_plain for f in forms)

    out: set[str] = set()
    for w in native:
        plain = _strip_accents(w)
        if len(plain) < 3 or w in french or looks_french(plain):
            continue
        if plain in _FR_STOP or plain in _SHARED_BRANDS or _FR_MORPH.search(plain) or _FR_HINTS.search(w):
            continue
        out.add(w)
        out.add(plain)
    return tuple(sorted(out))


_LEARNED_FANG = _corpus_markers()
if _LEARNED_FANG:
    _MARKERS["fang"][2] = tuple(dict.fromkeys((*_MARKERS["fang"].get(2, ()), *_LEARNED_FANG)))


_MARKER_RE = {
    lang: {
        weight: re.compile(
            r"(?<!\w)(" + "|".join(re.escape(w) for w in sorted(words, key=len, reverse=True)) + r")(?!\w)",
            re.I,
        )
        for weight, words in weights.items()
    }
    for lang, weights in _MARKERS.items()
}


def _vernacular_scores(text: str) -> dict[str, int]:
    scores: dict[str, int] = {}
    for lang, weights in _MARKER_RE.items():
        total = 0
        for weight, pattern in weights.items():
            total += weight * len(pattern.findall(text))
        scores[lang] = total
    return scores


def _profile(raw: str) -> dict[str, object]:
    """Profil linguistique d'un énoncé, indépendant de sa longueur."""
    tokens = [t.lower() for t in _TOKEN_RE.findall(raw)]
    content = [t for t in tokens if len(t) >= 3]
    denom = max(len(content), 1)

    fr_words = len(_FR_HINTS.findall(raw))
    en_words = len(_EN_HINTS.findall(raw))
    fr_morph = sum(1 for t in content if _FR_MORPH.search(t))
    en_morph = sum(1 for t in content if _EN_MORPH.search(t))

    scores = _vernacular_scores(raw)
    best_lang, markers = max(scores.items(), key=lambda kv: kv[1])

    bantu = sum(1 for t in content if _BANTU_ONSET.match(t))
    # Mots qui ne ressemblent ni au français ni à l'anglais : sur une phrase
    # longue, une majorité de tels mots signe une langue vernaculaire.
    known = {m.lower() for m in _FR_HINTS.findall(raw)} | {
        m.lower() for m in _EN_HINTS.findall(raw)
    }
    foreign = sum(
        1
        for t in content
        if t not in known and not _FR_MORPH.search(t) and not _EN_MORPH.search(t)
    )

    return {
        "tokens": tokens,
        "n": len(tokens),
        "content": len(content),
        "fr": fr_words + fr_morph,
        "en": en_words + en_morph,
        "fr_words": fr_words,
        "fr_morph": fr_morph,
        "en_words": en_words,
        "en_morph": en_morph,
        "markers": markers,
        "best_lang": best_lang,
        "bantu": bantu,
        "foreign_ratio": foreign / denom,
        "marker_density": markers / denom,
        "bantu_density": bantu / denom,
    }


def _vernacular_verdict(p: dict[str, object]) -> str | None:
    """Décision vernaculaire, seuils adaptés à la longueur de l'énoncé.

    Court (1–3 mots) : un marqueur fort suffit, ou une attaque consonantique
    bantu si aucun indice FR/EN — « Mbolo », « Akiba », « Nsua osu ».
    Long (4 mots et plus) : on raisonne en densité et en part de mots ni
    français ni anglais, ce qui rattrape les phrases entières dont le lexique
    n'est pas encore couvert par le dictionnaire.
    """
    n: int = p["n"]  # type: ignore[assignment]
    markers: int = p["markers"]  # type: ignore[assignment]
    fr: int = p["fr"]  # type: ignore[assignment]
    en: int = p["en"]  # type: ignore[assignment]
    fr_words: int = p["fr_words"]  # type: ignore[assignment]
    fr_morph: int = p["fr_morph"]  # type: ignore[assignment]
    bantu: int = p["bantu"]  # type: ignore[assignment]
    best: str = p["best_lang"]  # type: ignore[assignment]
    foreign_ratio: float = p["foreign_ratio"]  # type: ignore[assignment]
    density: float = p["marker_density"]  # type: ignore[assignment]
    bantu_density: float = p["bantu_density"]  # type: ignore[assignment]

    if n == 0:
        return None
    lang = best if markers else "fang"

    if n <= 3:
        # « Mbolo », « Ma yem », « Nsua osu » : un seul indice suffit dès qu'il
        # pèse au moins autant que les indices français.
        if markers >= 3:
            return lang
        if markers >= 1 and markers >= fr and en == 0:
            return lang
        if bantu >= 1 and fr == 0 and en == 0:
            return lang
        return None

    # Phrase longue : au moins un indice positif, sinon du portugais ou une
    # suite de noms propres finirait classé en fang.
    if markers == 0 and bantu == 0:
        return None
    # Marqueurs francs et suffisamment denses, dominant les indices français.
    if markers >= 3 and density >= 0.3 and markers > fr:
        return lang
    # Presque aucun mot français/anglais : langue natale même hors dictionnaire.
    if foreign_ratio >= 0.7 and fr_morph == 0 and fr_words <= 1 and markers + bantu >= 2:
        return lang
    # Énoncé mixte mais nettement chargé en fang/punu/ikota/myènè.
    if density + bantu_density >= 0.5 and markers >= fr:
        return lang
    return None


def detect_language(text: str, preferred: str | None = None) -> Lang:
    raw = (text or "").strip()
    if not raw:
        pref = (preferred or "fr").lower()
        return pref if pref in SUPPORTED_LANGS else "fr"  # type: ignore[return-value]

    p = _profile(raw)
    vern = _vernacular_verdict(p)
    if vern:
        return vern  # type: ignore[return-value]

    fr: int = p["fr"]  # type: ignore[assignment]
    en: int = p["en"]  # type: ignore[assignment]
    if en > fr:
        return "en"
    if fr > 0:
        return "fr"
    if en > 0:
        return "en"

    pref = (preferred or "fr").lower()
    if pref in SUPPORTED_LANGS:
        return pref  # type: ignore[return-value]
    return "fr"


def explain_language(text: str) -> dict[str, object]:
    """Profil + verdict — utile aux tests et au diagnostic terrain."""
    p = _profile((text or "").strip())
    return {**p, "verdict": detect_language(text)}


def coerce_llm_language(lang: Lang) -> str:
    """Fang reste fang (corpus validé) ; autres vernaculaires → FR guidé."""
    if lang in REPLY_LANGS:
        return lang
    return "fr"


def fang_stt_configured() -> bool:
    """Checkpoint Whisper fang (LoRA / endpoint). Absent = Whisper FR générique."""
    return bool(
        (os.getenv("FANG_STT_MODEL") or "").strip()
        or (os.getenv("FANG_STT_URL") or "").strip()
    )


def tts_language(lang: str) -> str:
    """Locale TTS. Le fang reste « fang » : aucun moteur n'a cette locale, mais
    `for_tts()` s'en sert pour respeller le texte avant la synthèse, et tout le
    reste de la chaîne le traite comme du français. Le conditionner à un clone
    natif n'a plus de sens depuis que la synthèse passe uniquement par Gemini.
    """
    if lang == "en":
        return "en"
    if lang == "fang":
        return "fang"
    return "fr"


def is_greeting_only(text: str) -> bool:
    return bool(_GREETING_ONLY.match((text or "").strip()))


def is_thanks_only(text: str) -> bool:
    return bool(_THANKS_ONLY.match((text or "").strip()))


def vernacular_greeting(lang: str) -> str:
    """Salutation native courte à placer devant une réponse en français."""
    return VERNACULAR_GREETING.get(lang, "")


# Ouverture / clôture natives pour une réponse dont le fond est en français.
# Fang unknown = « je parle français » ; jamais de formule inventée.
VERNACULAR_OPEN = {
    "fang": FANG_UNKNOWN,
    "punu": "Mbolo.",
    "bakota": "Mbolo.",
    "myene": "Mbolo.",
}
VERNACULAR_CLOSE = {
    "fang": FANG_CLOSE,
    "punu": "Matondu.",
    "bakota": "Mbolo.",
    "myene": "Akéwa.",
}


_FANG_CLOSE_ANY = re.compile(
    r"(?i)\s*o\s+bele\s+dzam\s+[àa]\s+affe\s*\??",
)


def _starts_with_formula(text: str, formula: str) -> bool:
    t = (text or "").strip().lower()
    f = (formula or "").strip().lower().rstrip(" .,:;!?")
    return bool(f) and t.startswith(f)


def _ends_with_formula(text: str, formula: str) -> bool:
    t = (text or "").strip().lower().rstrip(" .,:;!?")
    f = (formula or "").strip().lower().rstrip(" .,:;!?")
    return bool(f) and t.endswith(f)


def strip_fang_close(text: str) -> str:
    """Retire la clôture fang, y compris si elle a fuité en français."""
    cleaned = _FANG_CLOSE_ANY.sub("", text or "").rstrip(" :;—-")
    return re.sub(r"\s{2,}", " ", cleaned).strip()


def ensure_fang_close(text: str) -> str:
    """Place « O bele dzam à affe ? » uniquement en dernière phrase."""
    core = strip_fang_close(text)
    if not core:
        return FANG_CLOSE
    return f"{core} {FANG_CLOSE}".strip()


def frame_reply(body: str, lang: str, *, fully_native: bool = False) -> str:
    """Ouvre et ferme dans la langue de l'interlocuteur.

    La clôture « O bele dzam à affe ? » n'est ajoutée qu'en fang, et seulement
    en fin de réponse. Idempotent : ne double pas le cadre.
    """
    text = re.sub(r"(?i),?\s*guess\s+abime\s*:?", " ", body or "")
    text = re.sub(r"\s{2,}", " ", text).strip()
    if not text:
        return ""
    if lang != "fang":
        text = strip_fang_close(text)
        if lang not in VERNACULAR_LANGS or fully_native:
            return text
    elif fully_native:
        return ensure_fang_close(text)
    opening = (VERNACULAR_OPEN.get(lang) or "").strip()
    closing = (VERNACULAR_CLOSE.get(lang) or "").strip()
    core = text
    if opening and _starts_with_formula(core, opening):
        core = core[len(opening.rstrip(" .,:;!?")) :].lstrip(" .,:;!—-")
    if closing and _ends_with_formula(core, closing):
        stem = closing.lower().rstrip(" .,:;!?")
        idx = core.lower().rfind(stem)
        if idx >= 0:
            core = core[:idx].rstrip(" :;—-")
    core = strip_fang_close(core) if lang == "fang" else core
    parts = [p for p in (opening, core.strip(), closing) if p]
    framed = " ".join(parts)
    return ensure_fang_close(framed) if lang == "fang" else framed


def vernacular_stub(lang: Lang) -> str | None:
    """Réponse complète quand le client se contente de saluer dans sa langue."""
    if lang == "fang":
        return INTRO_FANG
    if lang in VERNACULAR_OPEN:
        return frame_reply(
            "Je suis Ayem, l’assistante virtuelle Moov Money. "
            f"Je vous réponds en français pour rester précise. {_SOON} "
            "Comment puis-je vous aider ?",
            lang,
        )
    return None
