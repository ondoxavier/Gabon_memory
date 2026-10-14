"""Q/R fang figées, pilotées par `knowledge/test_fang.json`.

Aucun moteur de synthèse ne prononce correctement le fang : la seule voix
juste est celle des prises de cabine. On ne laisse donc pas le LLM paraphraser
les `content_fang` — le texte servi doit être exactement celui qui a été
enregistré — et on ne passe pas non plus par `detect_language()` (peu fiable
sur un tour fang court). Le routage vit ici plutôt qu'en dur dans `assistant.py` : ajouter une
fiche au JSON suffit à l'ajouter à la démo, sans toucher au code.

Deux corpus fang coexistent volontairement — ne pas « réconcilier » :

- `data/cabine/lot1/fang/reponses.csv` est la campagne de cabine, 28 fiches,
  qui suit son cours et fait foi à terme ;
- ce fichier-ci, 10 fiches, est le corpus de démonstration. Ses traductions
  diffèrent de celles du lot 1 sur les mêmes `faq_id`, et c'est **lui** que les
  prises de `data/cabine/wav/` disent réellement : les WAV ont été enregistrés
  sur ces textes. Aligner ce fichier sur le lot 1 désaccorderait le texte et
  l'audio, et la reconnaissance cesserait de fonctionner.

Décision prise le 30/09/2026, le temps que l'équipe tranche quelle traduction
valide. Voir `recorded_wav()` pour le lien texte → fichier.

Reconnaissance, en deux passes :

1. Chaque fiche donne la même question en fr, en et fang. Les mots présents
   dans la version fang mais absents de *tout* le français et l'anglais du
   corpus sont, par construction, du fang — candidats clés. Le lexique est
   mis en commun sur l'ensemble des fiches, pas fiche par fiche : sinon le
   « à » de « parler à un conseiller » passerait pour du fang dans les fiches
   dont la question française ne contient pas ce mot. La même question posée
   en français ou en anglais ne peut donc pas déclencher la réponse figée :
   elle repart dans le pipeline normal (RAG + LLM).
2. Un mot fang commun à plusieurs fiches ne distingue rien : « Ma yièn a bô ya »
   (« comment faire pour ») ouvre la moitié du corpus. Seules les clés propres à
   une seule fiche sont conservées. Une fiche qui n'en garde aucune est écartée
   du routage plutôt que de détourner les tours d'une autre — `ambiguous()` la
   signale.
3. La comparaison se fait sur une forme **phonétique sans espaces**, pas sur les
   lettres. Les équivalences restent volontairement peu nombreuses : mesurées
   contre 60 vraies questions fang d'autres fiches, des règles plus larges
   (prénasale effacée, finale muette, doublons à la jonction des mots) gagnaient
   une fiche au rappel mais détournaient « Gué makùmù, a-gnon mwann… » — le coût
   d'un retrait — vers la réponse du service clients. Un point de rappel ne vaut
   pas une réponse fausse servie sans le dire. Whisper transcrit le fang avec une orthographe française qui ne
   colle jamais exactement au corpus, et surtout il coupe les mots ailleurs :
   « macoumou » devient « ma kùmù », « asougou » devient « a sougou ». Comparer
   des jetons ne peut donc pas marcher. On réduit tout à un alphabet commun
   (ou/w → u, c/qu → k, y → i, doublons écrasés, h muet) puis on cherche la
   clé comme sous-chaîne de l'énoncé, frontières de mots ignorées.
"""

from __future__ import annotations

import json
import os
import re
import unicodedata
from dataclasses import dataclass
from pathlib import Path

FIXTURE = Path(__file__).resolve().parents[1] / "knowledge" / "test_fang.json"
# Un corpus de démonstration par langue natale. Même mécanique de reconnaissance :
# les mots absents de tout le français / anglais du corpus sont, par construction,
# de la langue natale. Le fang reste `FIXTURE` pour les scripts existants.
FIXTURES: dict[str, Path] = {
    "fang": FIXTURE,
    "punu": Path(__file__).resolve().parents[1] / "knowledge" / "test_punu.json",
    "myene": Path(__file__).resolve().parents[1] / "knowledge" / "test_myene.json",
}

# Prises de cabine : quand une fiche a son WAV enregistré, Ayem le joue tel
# quel plutôt que de le faire resynthétiser — c’est la règle du PROTOCOL.md,
# et aucun TTS ne prononce correctement le fang de toute façon.
#
# L'emplacement dépend du déploiement, d'où la recherche : à la racine du dépôt
# en développement, sous `api/data/` dans l'image Docker (dont le contexte de
# build est `api/`, avec WORKDIR /app). `CABINE_WAV_DIR` tranche pour un volume
# monté ou un dossier synchronisé, les prises n'étant pas versionnées.
_WAV_CANDIDATES = (
    Path(__file__).resolve().parents[1] / "data" / "cabine" / "wav",
    Path(__file__).resolve().parents[2] / "data" / "cabine" / "wav",
)

# Voix de lecture : versions retouchées des prises, servies au client. Elles
# vivent HORS de `data/cabine/wav/` à dessein — `PROTOCOL.md` interdit la
# synthèse comme source, et c'est ce dossier-là que `validate_wavs.py` et le
# futur affinage Whisper moissonnent. Mélanger les deux contaminerait le jeu
# d'entraînement avec de l'audio transformé, sans trace.
_VOICE_CANDIDATES = (
    Path(__file__).resolve().parents[1] / "data" / "ayem_voix",
    Path(__file__).resolve().parents[2] / "data" / "ayem_voix",
)


def _first_dir(override: str, candidates: tuple[Path, ...]) -> Path | None:
    """Chemin explicite s'il est valide, sinon la première disposition connue.

    Un chemin explicite mais faux renvoie None plutôt que de retomber sur une
    autre disposition : mieux vaut l'absence franche qu'un repli invisible.
    """
    chosen = (override or "").strip()
    if chosen:
        path = Path(chosen)
        return path if path.is_dir() else None
    for candidate in candidates:
        if candidate.is_dir():
            return candidate
    return None


def wav_root() -> Path | None:
    """Dossier des prises humaines, ou None si aucune disposition ne répond."""
    return _first_dir(os.getenv("CABINE_WAV_DIR") or "", _WAV_CANDIDATES)


def voice_root() -> Path | None:
    """Dossier de la voix de lecture retouchée, s'il existe."""
    return _first_dir(os.getenv("AYEM_VOICE_DIR") or "", _VOICE_CANDIDATES)


def cabine_status() -> dict:
    """État des prises, pour /health.

    Un déploiement sans audio répondait jusqu'ici en synthèse sans rien dire :
    cette clé rend la panne lisible depuis l'extérieur.
    """
    def decrire(root: Path | None) -> dict:
        if root is None:
            return {"root": "", "wav": 0, "speakers": []}
        return {
            "root": str(root),
            "wav": sum(1 for _ in root.glob("*/*.wav")),
            "speakers": sorted(d.name for d in root.iterdir() if d.is_dir()),
        }

    return {**decrire(wav_root()), "voix_lecture": decrire(voice_root())}

# Longueur phonétique minimale d'une clé utilisable seule. En dessous, une
# coïncidence dans un énoncé français devient probable.
_MIN_CHUNK = 4

# Une clé formée de deux mots consécutifs peut être un peu plus courte : la
# séquence elle-même porte l'information.
_MIN_PAIR = 5

# Preuve exigée, en lettres phonétiques reconnues — plafonnée à ce que la fiche
# possède réellement. Calibré sur les transcriptions Whisper réelles.
#
# Un seuil fixe ne marche pas : trop bas, une clé courte trouvée par hasard dans
# un énoncé sans rapport détourne le tour (« ieme » de FQ-042 se retrouve dans
# « Ye me ne sôme crédit ») ; trop haut, les fiches pauvres deviennent
# inatteignables — la question de FQ-002 est presque entièrement composée
# d'emprunts français et ne pèse que 5 lettres propres.
#
# D'où le plafonnement : une fiche riche doit produire 8 lettres de preuve, une
# fiche pauvre tout ce qu'elle a. Mesuré : 10/10 en texte, 8/10 en voix, aucune
# fuite française et aucune fiche du corpus amont détournée.
_MIN_SCORE = 8

# Noms de marque et mots partagés qui peuvent n'apparaître que du côté fang
# d'une fiche (si la version française tourne la question autrement) sans être
# pour autant du fang : les exclure évite qu'un tour français les déclenche.
_SHARED = frozenset({
    "moov", "africa", "gabon", "telecom", "money", "airtel",
    "service", "client", "clients", "sms", "data", "internet",
    "fcfa", "xaf", "ussd",
    # Salutations et remerciements fang : ils ouvrent n'importe quel tour et
    # ne désignent donc aucune fiche. Sans cette exclusion, une fiche dont la
    # seule clé serait « mbolo » répondrait à toute salutation — c'est arrivé
    # en montant la présentation d'Obiang.
    "mbolo", "mbolani", "mbole", "akiba", "akyba", "ayo", "mbote",
    # Salutation yipunu : « Marambura » ouvre un tour comme « Mbolo » en fang.
    # Sans cette exclusion, saluer en punu appellerait Moussavou.
    "marambura", "marambula", "rambura", "rambuga",
    # Yipunu : mêmes raisons (phrasebook validé, ouvrent n'importe quel tour).
    "mbolu", "matondu", "diboti", "malembe",
    # Salutation myènè : « Mbolwani » ouvre un tour comme « Marambura » en yipunu.
    # Sans cette exclusion, saluer en myènè appellerait Igondjo.
    "mbolwani",
})


def _normalize(text: str) -> str:
    text = unicodedata.normalize("NFKD", text or "")
    return "".join(c for c in text if not unicodedata.combining(c)).lower()


def _tokens(text: str) -> list[str]:
    return re.findall(r"[a-z0-9]+", _normalize(text))


def _phonetic(word: str) -> str:
    """Réduit un mot à un squelette sonore commun au corpus et au STT.

    Les équivalences viennent des écarts réellement observés entre les textes
    du corpus et ce que Whisper produit : « activé »/« aktivé »,
    « wiè »/« wye », « kobo »/« koubo », « conseillé »/« conseiller ».
    """
    t = _normalize(word)
    t = re.sub(r"[^a-z0-9]", "", t)
    t = t.replace("qu", "k").replace("ph", "f").replace("ch", "s").replace("dz", "z")
    # « gu » devant e/i ne note qu'un g dur en français : le corpus écrit
    # « ngue macoumou », Whisper entend « nge ma kùmù ». Même son, deux graphies.
    t = re.sub(r"gu(?=[ei])", "g", t)
    t = re.sub(r"c(?=[ei])", "s", t)
    t = t.replace("c", "k")
    t = t.replace("ou", "u").replace("w", "u").replace("y", "i")
    t = t.replace("h", "")
    return re.sub(r"(.)\1+", r"\1", t)


def _nasal(form: str) -> str:
    """Écrase les nasales françaises sur un seul symbole.

    « an », « am », « en », « em », « ang » notent le même son, « in » et « im »
    un autre. Whisper transcrit le nom « Obiang » en « O bien » : même son, deux
    graphies, et sans cette équivalence le déclencheur d'Obiang rate à la voix.

    Appliquée comme *seconde* forme et non comme règle de base : seule, elle
    casse FQ-031, dont la clé « ngue macoumou » devient « iNgemakumu » quand le
    STT coupe « yenge ma kùmù ». Comparer les deux formes garde les deux.
    """
    form = re.sub(r"(a|e)n[gq]?(?![aeiou])", "N", form)
    form = re.sub(r"(a|e)m(?![aeiou])", "N", form)
    form = re.sub(r"i[nm](?![aeiou])", "N", form)
    return re.sub(r"(.)+", r"", form)


def _phonetic_line(text: str) -> str:
    """Énoncé entier en phonétique, espaces retirés.

    Sans espaces, parce que le STT ne coupe pas les mots au même endroit que le
    corpus : c'est précisément ce que la comparaison doit ignorer.
    """
    return "".join(_phonetic(t) for t in _tokens(text))


@dataclass(frozen=True)
class FangEntry:
    """Une fiche du corpus, réduite à ce qui sert à la reconnaître."""

    title: str
    question: str
    answer: str
    chunks: frozenset[str]
    audio_id: str = ""  # « fq_fang_031_a » ; vide si la fiche n'a pas de faq_id
    language: str = "fang"  # langue natale de la fiche (fang, punu…)


def _foreign_lexicon(cases: list[dict]) -> frozenset[str]:
    """Tous les mots fr/en du corpus : ce qui est là-dedans n'est pas du fang."""
    words: set[str] = set(_SHARED)
    for case in cases:
        for key in ("question_fr", "question_en"):
            words.update(_tokens(case.get(key) or ""))
    return frozenset(words)


def _foreign_sounds(foreign: frozenset[str]) -> frozenset[str]:
    """Le lexique français / anglais, réduit à ses squelettes sonores."""
    return frozenset(p for w in foreign if len(p := _phonetic(w)) >= 3)


def _sounds_french(chunk: str, foreign_sounds: frozenset[str]) -> bool:
    """La clé se confond-elle avec un mot français ou anglais ?

    Les questions fang du corpus contiennent des emprunts — « activé »,
    « conseillé », « transaction ». En phonétique ils rejoignent « activer »,
    « conseiller » : ils ne distinguent plus rien et feraient répondre en fang
    à un francophone. On les écarte, quitte à rendre une fiche non routable —
    ne pas répondre vaut mieux que répondre à côté.
    """
    for sound in foreign_sounds:
        short, long = (chunk, sound) if len(chunk) <= len(sound) else (sound, chunk)
        if len(long) - len(short) <= 2 and short in long:
            return True
    return False


def _build(
    case: dict,
    foreign: frozenset[str],
    foreign_sounds: frozenset[str],
    language: str = "fang",
) -> FangEntry | None:
    language = (case.get("_language") or "fang").strip().lower()
    question = (case.get(f"question_{language}") or case.get("question_fang") or "").strip()
    answer = (case.get(f"content_{language}") or case.get("content_fang") or "").strip()
    if not question or not answer:
        return None

    tokens = _tokens(question)
    fang_only = {t for t in tokens if t not in foreign}

    chunks = {
        p
        for t in fang_only
        if len(p := _phonetic(t)) >= _MIN_CHUNK and not _sounds_french(p, foreign_sounds)
    }
    for a, b in zip(tokens, tokens[1:]):
        if a in fang_only and b in fang_only:
            pair = _phonetic(a) + _phonetic(b)
            if len(pair) >= _MIN_PAIR and not _sounds_french(pair, foreign_sounds):
                chunks.add(pair)
    chunks = frozenset(chunks)
    if not chunks:
        # Question fang qui ne se distingue pas de sa traduction : aucune clé
        # sûre, on la laisse au pipeline normal plutôt que de risquer de
        # détourner un tour français.
        return None

    # Une fiche peut nommer son audio explicitement. C'est nécessaire pour ce
    # qui n'est pas une réponse de FAQ — la présentation d'un personnage, par
    # exemple — dont l'identifiant ne se déduit d'aucun `faq_id`.
    faq_id = (case.get("faq_id") or "").strip()
    audio_id = (case.get("audio_id") or "").strip()
    if not audio_id and faq_id:
        audio_id = f"fq_{language}_{faq_id.split('-')[-1]}_a"

    return FangEntry(
        title=(case.get("title") or "").strip(),
        question=question,
        answer=answer,
        chunks=chunks,
        audio_id=audio_id,
        language=language,
    )


_entries_cache: tuple[FangEntry, ...] | None = None
_ambiguous_cache: tuple[str, ...] = ()
_foreign_cache: frozenset[str] = frozenset()


def _drop_shared_keys(built: list[FangEntry]) -> tuple[list[FangEntry], list[str]]:
    """Ne garde que les clés propres à une fiche ; renvoie les fiches écartées."""
    seen_question: dict[str, str] = {}
    unique: list[FangEntry] = []
    dropped: list[str] = []
    for entry in built:
        signature = " ".join(_tokens(entry.question))
        if signature in seen_question:
            # Deux fiches, la même question fang : la seconde est inatteignable.
            dropped.append(f"{entry.title} (question identique à « {seen_question[signature]} »)")
            continue
        seen_question[signature] = entry.title
        unique.append(entry)

    counts: dict[str, int] = {}
    for entry in unique:
        for chunk in entry.chunks:
            counts[chunk] = counts.get(chunk, 0) + 1

    kept: list[FangEntry] = []
    for entry in unique:
        chunks = frozenset(c for c in entry.chunks if counts[c] == 1)
        if not chunks:
            dropped.append(f"{entry.title} (aucun mot fang propre à cette fiche)")
            continue
        kept.append(
            FangEntry(
                title=entry.title,
                question=entry.question,
                answer=entry.answer,
                chunks=chunks,
                audio_id=entry.audio_id,
                language=entry.language,
            )
        )
    return kept, dropped


def reload_fang_demo() -> tuple[FangEntry, ...]:
    """Relit le corpus depuis le disque (appelé par les tests et les scripts)."""
    global _entries_cache, _ambiguous_cache, _foreign_cache
    cases: list[dict] = []
    for language, path in FIXTURES.items():  # lu à l'appel : les tests substituent un corpus
        try:
            loaded = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            loaded = []
        for c in loaded:
            if isinstance(c, dict):
                cases.append({**c, "_language": language})
    # Chaque fiche porte sa langue (fang, punu…) : le lexique étranger et le filtre de
    # distinctivité restent calculés sur l'ensemble des langues.
    par_langue = [(c, c["_language"]) for c in cases]
    foreign = _foreign_lexicon(cases)
    _foreign_cache = foreign
    sounds = _foreign_sounds(foreign)
    built = [
        e
        for e in (_build(c, foreign, sounds, langue) for c, langue in par_langue)
        if e is not None
    ]
    kept, dropped = _drop_shared_keys(built)
    _entries_cache = tuple(kept)
    _ambiguous_cache = tuple(dropped)
    return _entries_cache


def entries() -> tuple[FangEntry, ...]:
    if _entries_cache is None:
        return reload_fang_demo()
    return _entries_cache


def ambiguous() -> tuple[str, ...]:
    """Fiches écartées du routage, avec la raison — à corriger dans le corpus."""
    if _entries_cache is None:
        reload_fang_demo()
    return _ambiguous_cache


def trigger_terms() -> tuple[str, ...]:
    """Noms propres des déclencheurs, pour l'amorce du moteur de transcription.

    Whisper n'écrit un nom correctement que s'il l'a vu passer : sans « Obiang »
    dans l'amorce, il transcrit « O bien » ou « au bien », et le déclencheur du
    personnage rate à la voix. Les termes sont tirés du corpus plutôt qu'écrits
    en dur, pour qu'une fiche ajoutée soit annoncée au moteur sans y penser.

    Retenu : les mots capitalisés ailleurs qu'en tête de question, d'au moins
    trois lettres, hors marques déjà connues de l'amorce.
    """
    vus: dict[str, None] = {}
    for entry in entries():
        mots = entry.question.split()
        # Une question courte est un déclencheur : la donner entière apprend au
        # moteur la suite de sons, pas seulement le mot. Sans « Mbolo Obiang »,
        # Whisper écrit « Mbolo OBIA » — il tronque le nom qu'il ne connaît
        # qu'isolé.
        if 2 <= len(mots) <= 3 and len(entry.question) <= 32:
            vus.setdefault(entry.question.strip(" ?!."), None)
        for mot in mots[1:]:
            nu = re.sub(r"[^\w'-]", "", mot)
            if len(nu) >= 3 and nu[:1].isupper() and nu.lower() not in _SHARED:
                vus.setdefault(nu, None)
    return tuple(vus)


def match_entry(text: str) -> FangEntry | None:
    """Fiche du corpus reconnue dans `text`, ou None si aucune ne ressort."""
    tokens = _tokens(text)
    if not tokens:
        return None

    # Garde-fou. Les questions fang du corpus contiennent des emprunts français
    # (« conseillé », « activé », « compte ») : phonétiquement, « conseiller »
    # les rejoint. Sans ce contrôle, « Je veux parler à un conseiller » servirait
    # une réponse fang à un francophone. Un énoncé dont *aucun* mot n'échappe au
    # lexique français / anglais du corpus n'est pas du fang, quoi qu'il touche.
    if _foreign_cache and all(t in _foreign_cache for t in tokens):
        return None

    line = _phonetic_line(text)
    if not line:
        return None
    line_nasal = _nasal(line)

    best_score = 0
    best: FangEntry | None = None
    for entry in entries():
        # Une clé longue reconnue pèse plus qu'une clé courte : une coïncidence
        # de quatre lettres arrive, une de dix n'arrive pas. Une clé compte dès
        # qu'elle se retrouve sous l'une des deux formes.
        score = sum(
            len(c) for c in entry.chunks
            if c in line or _nasal(c) in line_nasal
        )
        required = min(_MIN_SCORE, sum(len(c) for c in entry.chunks))
        if score >= required and score > best_score:
            best_score = score
            best = entry
    return best


def match(text: str) -> str | None:
    """Réponse fang figée correspondant à `text`, ou None si aucune fiche."""
    entry = match_entry(text)
    return entry.answer if entry else None


def recorded_wav(entry: FangEntry) -> Path | None:
    """WAV à jouer pour cette fiche, s'il existe.

    Deux dossiers, dans cet ordre : la voix de lecture retouchée
    (`voice_root()`), puis les prises humaines de cabine (`wav_root()`). La
    retouche existe parce qu'Ayem est une assistante et que la prise d'origine
    est une voix d'homme ; l'original reste servi pour toute fiche que la
    retouche ne couvre pas.

    Sous chaque racine les fichiers vivent dans `<locuteur>/`. Le protocole ne
    retient qu'une voix pour les réponses : on prend le premier locuteur par
    ordre alphabétique, sauf si `CABINE_SPEAKER` en désigne un.
    """
    if not entry.audio_id:
        return None
    preferred = (os.getenv("CABINE_SPEAKER") or "").strip()
    for root in (voice_root(), wav_root()):
        if root is None:
            continue
        speakers = sorted(d for d in root.iterdir() if d.is_dir())
        if preferred:
            speakers.sort(key=lambda d: (d.name != preferred, d.name))
        for speaker in speakers:
            wav = speaker / f"{entry.audio_id}.wav"
            if wav.is_file():
                return wav
    return None
