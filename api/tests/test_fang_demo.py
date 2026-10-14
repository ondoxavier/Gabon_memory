"""Démo fang : chaque question fang de `test_fang.json` répond en fang, mot pour mot.

La voix clonée ne sait prononcer que les `content_fang` du corpus : toute
paraphrase casse la démo. Ces tests verrouillent donc l'égalité stricte, et
pas seulement « une réponse en fang ».

Deux tests portent sur l'état du corpus lui-même (traductions manquantes,
questions fang en double) : ils restent rouges tant que le corpus n'est pas
complet, et c'est leur rôle — ils disent ce qu'il reste à faire traduire.
"""

from __future__ import annotations

import base64
import json
import re
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import fang_demo  # noqa: E402
from app.assistant import compose_chat  # noqa: E402

CASES: list[dict] = json.loads(fang_demo.FIXTURE.read_text(encoding="utf-8"))
# Fiches fang seulement : le corpus yipunu (MOUSSAVOU) a ses propres tests dans test_personas.py.
ROUTABLE = [e for e in fang_demo.reload_fang_demo() if e.language == "fang"]


def _label(case: dict) -> str:
    return case.get("faq_id") or case.get("title") or "?"


def _chat(text: str, *, include_audio: bool = False):
    return compose_chat(
        text,
        conversation_id=None,
        user_id=None,
        language_hint="auto",
        include_audio=include_audio,
    )


def _chat_with_audio(text: str):
    return _chat(text, include_audio=True)


# --- État du corpus -------------------------------------------------------

def test_no_missing_fang_translations():
    missing = [
        f"{_label(c)} — {'question' if not (c.get('question_fang') or '').strip() else ''}"
        f"{'+' if not (c.get('question_fang') or '').strip() and not (c.get('content_fang') or '').strip() else ''}"
        f"{'réponse' if not (c.get('content_fang') or '').strip() else ''}"
        for c in CASES
        if not (c.get("question_fang") or "").strip()
        or not (c.get("content_fang") or "").strip()
    ]
    assert not missing, "fiches à traduire en fang : " + "; ".join(missing)


def test_no_duplicate_fang_questions():
    assert not fang_demo.ambiguous(), (
        "fiches écartées du routage : " + "; ".join(fang_demo.ambiguous())
    )


# --- Routage --------------------------------------------------------------

@pytest.mark.parametrize("entry", ROUTABLE, ids=[e.title for e in ROUTABLE])
def test_vernacular_question_answers_in_its_own_language(entry: fang_demo.FangEntry):
    """Chaque fiche répond dans SA langue : le corpus est désormais multilingue."""
    out = _chat(entry.question)
    assert out.message == entry.answer
    assert out.spoken == entry.answer
    assert out.language == entry.language
    assert out.detectedLanguage == entry.language
    assert out.engine == "fang-demo-canned"


@pytest.mark.parametrize("entry", ROUTABLE, ids=[e.title for e in ROUTABLE])
def test_transcription_noise_still_matches(entry: fang_demo.FangEntry):
    """Le STT rend le fang sans accents ni ponctuation : ça doit tenir."""
    noisy = (
        entry.question.replace("è", "e")
        .replace("é", "e")
        .replace("ô", "o")
        .replace("'", " ")
        .replace("?", "")
        .upper()
    )
    assert fang_demo.match(noisy) == entry.answer


@pytest.mark.parametrize("case", CASES, ids=[_label(c) for c in CASES])
def test_translated_questions_stay_out_of_the_canned_path(case: dict):
    """Poser la même question en fr/en ne doit pas renvoyer le fang figé."""
    for key in ("question_fr", "question_en"):
        question = (case.get(key) or "").strip()
        if question:
            assert fang_demo.match(question) is None, f"{key}: {question}"


def test_unknown_fang_falls_through():
    assert fang_demo.match("Mbolo") is None
    assert fang_demo.match("") is None


# --- Prises de cabine -----------------------------------------------------

RECORDED = [e for e in ROUTABLE if fang_demo.recorded_wav(e) is not None]


@pytest.mark.parametrize("entry", RECORDED, ids=[e.audio_id for e in RECORDED])
def test_recorded_answer_is_served_verbatim(entry: fang_demo.FangEntry):
    """Le WAV de cabine part tel quel : aucun TTS ne relit le fang."""
    wav = fang_demo.recorded_wav(entry)
    out = _chat_with_audio(entry.question)
    assert out.engine == "fang-cabine-wav"
    assert out.audio_mime == "audio/wav"
    assert out.tts_engine == "cabine-wav"
    assert base64.b64decode(out.audio_base64) == wav.read_bytes()


@pytest.mark.parametrize("entry", RECORDED, ids=[e.audio_id for e in RECORDED])
def test_audio_id_matches_the_cabine_convention(entry: fang_demo.FangEntry):
    """Le manifeste indexe les réponses en « fq_fang_<nnn>_a ».

    Trois chiffres pour une fiche du manifeste, deux pour un identifiant
    provisoire (« TF-02 ») : la longueur seule empêche la collision.

    Une fiche peut aussi nommer son audio explicitement — la présentation d'un
    personnage n'est pas une réponse de FAQ et ne dérive d'aucun `faq_id`. Ces
    identifiants échappent à la convention, mais doivent rester des noms de
    fichier sûrs : c'est un nom servi tel quel dans un chemin.
    """
    if entry.audio_id.startswith("fq_fang_"):
        assert re.fullmatch(r"fq_fang_\d{2,3}_a", entry.audio_id), entry.audio_id
    else:
        assert re.fullmatch(r"[a-z0-9_]{3,48}", entry.audio_id), entry.audio_id


def test_no_audio_when_the_caller_does_not_want_it():
    entry = RECORDED[0]
    out = _chat(entry.question)
    assert out.audio_base64 == ""
    assert out.message == entry.answer


def test_entry_without_a_recording_falls_back_to_synthesis():
    """Les fiches sans faq_id n'ont pas de prise : elles ne doivent pas mentir."""
    for entry in ROUTABLE:
        if fang_demo.recorded_wav(entry) is None:
            out = _chat_with_audio(entry.question)
            assert out.engine == "fang-demo-canned"
            assert out.tts_engine != "cabine-wav"


# --- Reconnaissance phonétique --------------------------------------------

# Écarts réellement produits par Whisper sur les prises de cabine : le corpus
# écrit à gauche, le STT transcrit à droite. La reconnaissance doit les tenir
# pour un même son, sinon la voix ne marche pas.
ECARTS_STT = [
    ("macoumou", "ma kùmù"),
    ("activé", "aktivé"),
    ("wiè", "wye"),
    ("conseillé", "conseiller"),
    ("asougou", "a sougou"),
    ("sanla", "san là"),
    ("ngue macoumou", "nge ma kùmù"),
]


@pytest.mark.parametrize("corpus,entendu", ECARTS_STT, ids=[a for a, _ in ECARTS_STT])
def test_phonetics_absorb_real_stt_variation(corpus: str, entendu: str):
    a = "".join(fang_demo._phonetic(t) for t in corpus.split())
    b = "".join(fang_demo._phonetic(t) for t in entendu.split())
    assert a in b or b in a, f"{corpus} -> {a} ; {entendu} -> {b}"


# Vraies transcriptions Whisper des questions fang, dites puis réentendues.
# Huit fiches sur dix passent. Les deux autres sont listées plus bas telles
# quelles : on ne maquille pas un échec en le retirant du jeu.
VOIX_RECONNUES = {
    "TF-02": "Mi bele beza be forfait eur liberté.",
    "FQ-031": "Ma yem abo yenge ma kùmù a kobo, yâ service client, mouv Africa Gabon.",
    "FQ-037": "Ma kùmù a koboya, conseiller.",
    "FQ-002": "Ma yen abo yè, N'me wye kont, Mouve monie.",
    "FQ-003": "Ma yen abo yè, Nge mbolo aktivé, Eh kont wôme yè a san là, Eh mode de passe wôme",
    "FQ-030": "Eh conte wôme a sougouvé.",
    "FQ-042": "Me ndaga a yen et transaction, Ma yeme ki.",
    "FQ-043": "Më di mé yà téléphone wôme, Nge ki SIM card wôme, Ma yen abo yà ne më kala é c",
    "FQ-044": "Eh transfert wôme gœ qui retrait wôme a dzi qui alôte, Ma yen aboya.",
}

# Celle qui résiste, et pourquoi. FQ-041 : « ane nferane » devient
# « an ne ferran » — la prénasale se rattache au mot précédent et la finale
# tombe. Les règles qui la rattraperaient détournent de vraies questions
# d'autres fiches ; voir la note de `_phonetic`. Le test constate l'échec :
# le jour où il passe, c'est un progrès à acter, pas une régression.
VOIX_NON_RECONNUES = {
    "FQ-041": "Et code code PIN, wôme an ne ferran, Ma yena boya.",
}


@pytest.mark.parametrize("faq_id,entendu", sorted(VOIX_NON_RECONNUES.items()))
def test_known_spoken_failures_are_tracked(faq_id: str, entendu: str):
    entry = fang_demo.match_entry(entendu)
    want = f"fq_fang_{faq_id.split('-')[-1].lower()}_a"
    assert entry is None or entry.audio_id != want, (
        f"{faq_id} est maintenant reconnu — déplacer la ligne dans VOIX_RECONNUES"
    )


@pytest.mark.parametrize("faq_id,entendu", sorted(VOIX_RECONNUES.items()))
def test_spoken_question_reaches_its_fiche(faq_id: str, entendu: str):
    entry = fang_demo.match_entry(entendu)
    assert entry is not None, f"{faq_id} non reconnu : {entendu}"
    assert entry.audio_id == f"fq_fang_{faq_id.split('-')[-1].lower()}_a"


# Tours français qui doivent rester au pipeline normal. Les questions fang du
# corpus contiennent des emprunts (« conseillé », « activé ») : sans garde-fou,
# un francophone s'entendrait répondre en fang.
TOURS_FRANCAIS = [
    "Quel est le plafond de mon compte ?",
    "Je veux parler à un conseiller",
    "Bonjour, je voudrais activer mon compte",
    "Comment faire pour ouvrir un compte Moov Money ?",
    "Mon code PIN est bloqué",
    "What is my account limit?",
]


@pytest.mark.parametrize("question", TOURS_FRANCAIS)
def test_french_never_triggers_a_fang_answer(question: str):
    assert fang_demo.match_entry(question) is None, question


# Questions fang d'autres fiches du corpus amont (`lot1`), absentes de notre
# corpus de démo : elles appartiennent au chemin `fang-canned` et ne doivent
# pas être détournées.
FANG_HORS_CORPUS = [
    "Ye me ne sôme crédit, akal mote fe?",
    "Eh solde wôme a ne tant yè?",
    "Si fe, GIMACPAY,  a-lote?",
    "Ye me ne yaan SEEG, ya Moov Money?",
    "Ba lôme mwaan, e si Gabon yè?",
    "Ayem, o-ne zà?",
]


@pytest.mark.parametrize("question", FANG_HORS_CORPUS)
def test_other_fang_fiches_are_left_alone(question: str):
    assert fang_demo.match_entry(question) is None, question


# --- Emplacement des prises ------------------------------------------------

def test_wav_root_follows_the_override(tmp_path, monkeypatch):
    """`CABINE_WAV_DIR` permet un volume monté : les prises ne sont pas versionnées."""
    speaker = tmp_path / "speaker_x"
    speaker.mkdir()
    (speaker / "fq_fang_999_a.wav").write_bytes(b"RIFF")
    monkeypatch.setenv("CABINE_WAV_DIR", str(tmp_path))
    assert fang_demo.wav_root() == tmp_path
    assert fang_demo.cabine_status()["wav"] == 1


def test_wav_root_is_none_when_the_override_is_wrong(tmp_path, monkeypatch):
    """Un chemin faux ne doit pas retomber en silence sur une autre disposition."""
    monkeypatch.setenv("CABINE_WAV_DIR", str(tmp_path / "absent"))
    monkeypatch.setenv("AYEM_VOICE_DIR", str(tmp_path / "absent"))
    assert fang_demo.wav_root() is None
    etat = fang_demo.cabine_status()
    assert (etat["root"], etat["wav"], etat["speakers"]) == ("", 0, [])
    assert etat["voix_lecture"] == {"root": "", "wav": 0, "speakers": []}


def test_both_layouts_are_searched():
    """Racine du dépôt en développement, `api/data/` dans l'image Docker.

    Le conteneur construit depuis `api/` avec WORKDIR /app : sans le premier
    candidat, la lecture échouait en silence une fois déployée.
    """
    noms = [str(c) for c in fang_demo._WAV_CANDIDATES]
    assert len(noms) == 2
    assert any(n.replace("\\", "/").endswith("api/data/cabine/wav") for n in noms), noms
    assert all(n.replace("\\", "/").endswith("data/cabine/wav") for n in noms), noms


def test_health_reports_whether_recordings_were_found():
    """Un déploiement sans audio doit se voir de l'extérieur."""
    from fastapi.testclient import TestClient

    from app.main import app

    payload = TestClient(app).get("/api/health").json()
    assert "cabine" in payload
    assert set(payload["cabine"]) == {"root", "wav", "speakers", "voix_lecture"}


# --- Non-ingérence dans le corpus amont ------------------------------------

def _questions_amont() -> list[tuple[str, str]]:
    """Questions fang des fiches du lot 1 qui ne sont pas dans notre corpus."""
    path = Path(__file__).resolve().parents[1] / "data" / "lexicons" / "faq_correspondant.json"
    nos = {c.get("faq_id") for c in CASES}
    out: list[tuple[str, str]] = []
    for fiche in json.loads(path.read_text(encoding="utf-8")):
        if fiche.get("faq_id") in nos:
            continue
        brut = fiche.get("question_fang_ntumu") or []
        for q in brut if isinstance(brut, list) else [brut]:
            if (q or "").strip():
                out.append((fiche["faq_id"], q.strip()))
    return out


AMONT = _questions_amont()


def test_upstream_corpus_is_not_hijacked():
    """Aucune des 60 questions fang des autres fiches ne doit être détournée.

    C'est ce jeu qui a tranché le réglage : des équivalences phonétiques plus
    larges gagnaient une fiche au rappel mais envoyaient « Gué makùmù, a-gnon
    mwann… » — le coût d'un retrait — vers la réponse du service clients.
    """
    assert AMONT, "corpus amont introuvable : le test ne protège plus rien"
    vols = [
        f"{fid} « {q[:52]} » -> {e.audio_id}"
        for fid, q in AMONT
        if (e := fang_demo.match_entry(q))
    ]
    assert not vols, "\n".join(vols)


def test_upstream_french_is_not_hijacked():
    path = Path(__file__).resolve().parents[1] / "data" / "lexicons" / "faq_correspondant.json"
    nos = {c.get("faq_id") for c in CASES}
    fuites = [
        f"{f['faq_id']} « {f['question_fr'][:52]} »"
        for f in json.loads(path.read_text(encoding="utf-8"))
        if f.get("faq_id") not in nos
        and (f.get("question_fr") or "").strip()
        and fang_demo.match_entry(f["question_fr"])
    ]
    assert not fuites, "\n".join(fuites)


# --- Voix de lecture retouchée ---------------------------------------------

def test_playback_voice_wins_over_the_human_take(tmp_path, monkeypatch):
    """La voix retouchée est servie au client ; l'original reste la référence."""
    humain = tmp_path / "cabine" / "speaker_a"
    retouche = tmp_path / "voix" / "speaker_a"
    humain.mkdir(parents=True)
    retouche.mkdir(parents=True)
    (humain / "fq_fang_999_a.wav").write_bytes(b"HUMAIN")
    (retouche / "fq_fang_999_a.wav").write_bytes(b"RETOUCHE")

    monkeypatch.setenv("CABINE_WAV_DIR", str(tmp_path / "cabine"))
    monkeypatch.setenv("AYEM_VOICE_DIR", str(tmp_path / "voix"))
    entry = fang_demo.FangEntry(
        title="t", question="q", answer="a", chunks=frozenset({"xxxx"}),
        audio_id="fq_fang_999_a",
    )
    assert fang_demo.recorded_wav(entry).read_bytes() == b"RETOUCHE"


def test_human_take_is_served_when_the_retouch_is_missing(tmp_path, monkeypatch):
    """Une fiche que la retouche ne couvre pas doit rester audible."""
    humain = tmp_path / "cabine" / "speaker_a"
    humain.mkdir(parents=True)
    (humain / "fq_fang_998_a.wav").write_bytes(b"HUMAIN")
    (tmp_path / "voix" / "speaker_a").mkdir(parents=True)

    monkeypatch.setenv("CABINE_WAV_DIR", str(tmp_path / "cabine"))
    monkeypatch.setenv("AYEM_VOICE_DIR", str(tmp_path / "voix"))
    entry = fang_demo.FangEntry(
        title="t", question="q", answer="a", chunks=frozenset({"xxxx"}),
        audio_id="fq_fang_998_a",
    )
    assert fang_demo.recorded_wav(entry).read_bytes() == b"HUMAIN"


def test_the_retouch_never_lands_in_the_training_tree():
    """`PROTOCOL.md` : pas de synthèse comme source. Les deux racines diffèrent."""
    voix, cabine = fang_demo.voice_root(), fang_demo.wav_root()
    if voix is None or cabine is None:
        pytest.skip("une des deux racines est absente ici")
    assert voix != cabine
    assert "cabine" not in voix.parts, voix


def test_health_reports_both_voices():
    from fastapi.testclient import TestClient

    from app.main import app

    cabine = TestClient(app).get("/api/health").json()["cabine"]
    assert "voix_lecture" in cabine
    assert set(cabine["voix_lecture"]) == {"root", "wav", "speakers"}


def test_a_fiche_can_name_its_own_audio(tmp_path, monkeypatch):
    """Un actif nommé — présentation de personnage — n'a pas de faq_id."""
    fixture = tmp_path / "corpus.json"
    fixture.write_text(json.dumps([{
        "audio_id": "obiang_presentation",
        "title": "Présentation d'Obiang",
        # Le nom est LA clé du déclencheur : le répéter côté fr/en le ferait
        # filtrer comme mot étranger, et il ne resterait que la salutation.
        "question_fr": "Qui est le personnage qui parle fang ?",
        "question_en": "Who is the character speaking Fang?",
        "question_fang": "Mbolo Obiang",
        "content_fr": "Obiang se présente.",
        "content_fang": "Mbolo, Obiang.",
    }], ensure_ascii=False), encoding="utf-8")
    monkeypatch.setattr(fang_demo, "FIXTURE", fixture)
    monkeypatch.setattr(fang_demo, "FIXTURES", {"fang": fixture})
    entries = fang_demo.reload_fang_demo()
    try:
        assert len(entries) == 1
        assert entries[0].audio_id == "obiang_presentation"
        # Le déclencheur porte sur le nom, pas sur la salutation : « Mbolo »
        # seul ne doit pas suffire, sinon toute salutation fang l'appellerait.
        assert fang_demo.match_entry("Mbolo Obiang") is entries[0]
        assert fang_demo.match_entry("Mbolo") is None
    finally:
        monkeypatch.undo()
        fang_demo.reload_fang_demo()


# --- Obiang, personnage secondaire -----------------------------------------

OBIANG = "obiang_presentation"


def _obiang() -> fang_demo.FangEntry:
    for entry in fang_demo.reload_fang_demo():
        if entry.audio_id == OBIANG:
            return entry
    pytest.skip("la fiche Obiang n'est pas dans le corpus")


@pytest.mark.parametrize(
    "dit", ["Mbolo Obiang", "mbolo obiang", "Obiang", "Mbolo Obiang !", "obiang ?"]
)
def test_naming_obiang_triggers_his_presentation(dit: str):
    entry = fang_demo.match_entry(dit)
    assert entry is not None, dit
    assert entry.audio_id == OBIANG, dit


@pytest.mark.parametrize("dit", ["Mbolo", "Mbolo we", "Akiba", "Mbolo abui"])
def test_a_bare_greeting_does_not_summon_obiang(dit: str):
    """Une salutation va à Ayem. Seul le nom appelle Obiang."""
    entry = fang_demo.match_entry(dit)
    assert entry is None or entry.audio_id != OBIANG, dit


def test_obiang_answers_in_fang_with_his_own_recording():
    entry = _obiang()
    wav = fang_demo.recorded_wav(entry)
    assert wav is not None and wav.name == f"{OBIANG}.wav"
    out = _chat_with_audio(entry.question)
    assert out.engine == "fang-cabine-wav"
    assert out.message == entry.answer
    assert base64.b64decode(out.audio_base64) == wav.read_bytes()


def test_obiang_keeps_his_name_out_of_the_translated_questions():
    """Le nom est la clé : le répéter en fr/en le ferait filtrer.

    Ce test garde la trace du piège, pour qu'une relecture bien intentionnée
    ne « complète » pas les questions françaises avec le nom du personnage.
    """
    fiche = next(c for c in CASES if c.get("audio_id") == OBIANG)
    for champ in ("question_fr", "question_en"):
        assert "obiang" not in (fiche.get(champ) or "").lower(), champ
    assert "obiang" in fiche["question_fang"].lower()


def test_whisper_spelling_of_the_name_still_reaches_obiang():
    """Whisper écrit « Obiang » en « O bien » : même son, deux graphies.

    Transcription réelle de l'enregistrement de présentation. Sans équivalence
    des nasales françaises, le déclencheur d'Obiang marchait au clavier et
    ratait à la voix — c'est-à-dire là où il sert.
    """
    entendu = "Mbolo, O bien, Ma yé lana wami silim sisewa kouma yem, Amour mwane."
    entry = fang_demo.match_entry(entendu)
    assert entry is not None and entry.audio_id == OBIANG


@pytest.mark.parametrize(
    "graphie", ["obiang", "o bien", "obien", "obiam", "o biang"]
)
def test_nasal_spellings_of_the_name_converge(graphie: str):
    a = fang_demo._nasal(fang_demo._phonetic_line("obiang"))
    b = fang_demo._nasal(fang_demo._phonetic_line(graphie))
    assert a == b, f"obiang -> {a} ; {graphie} -> {b}"


# --- Moussavou, personnage yipunu ------------------------------------------

MOUSSAVOU = "moussavou_presentation"
PUNU = Path(__file__).resolve().parents[1] / "knowledge" / "test_punu.json"


def _moussavou() -> fang_demo.FangEntry:
    for entry in fang_demo.reload_fang_demo():
        if entry.audio_id == MOUSSAVOU:
            return entry
    pytest.skip("la fiche Moussavou n'est pas dans le corpus")


@pytest.mark.parametrize(
    "dit", ["Marambura Moussavou", "marambura moussavou", "Moussavou", "Moussavou ?"]
)
def test_naming_moussavou_triggers_his_presentation(dit: str):
    entry = fang_demo.match_entry(dit)
    assert entry is not None, dit
    assert entry.audio_id == MOUSSAVOU, dit


@pytest.mark.parametrize("dit", ["Marambura", "Marambura!", "Du ma rambuga"])
def test_a_bare_punu_greeting_does_not_summon_moussavou(dit: str):
    """« Marambura » ouvre un tour comme « Mbolo » : ce n'est pas un nom."""
    entry = fang_demo.match_entry(dit)
    assert entry is None or entry.audio_id != MOUSSAVOU, dit


def test_moussavou_answers_in_punu_not_in_fang():
    """La langue vient de la fiche. Afficher « fang » sur un tour punu serait faux."""
    entry = _moussavou()
    assert entry.language == "punu"
    out = _chat_with_audio(entry.question)
    assert out.language == "punu"
    assert out.detectedLanguage == "punu"
    assert out.message == entry.answer


def test_moussavou_serves_his_own_recording():
    entry = _moussavou()
    wav = fang_demo.recorded_wav(entry)
    assert wav is not None and wav.name == f"{MOUSSAVOU}.wav"
    out = _chat_with_audio(entry.question)
    assert out.engine == "punu-cabine-wav"  # le moteur nomme la langue de la fiche
    assert base64.b64decode(out.audio_base64) == wav.read_bytes()


def test_the_two_characters_never_answer_for_each_other():
    """Deux langues, deux personnages : aucun croisement."""
    fang = fang_demo.match_entry("Mbolo Obiang")
    punu = fang_demo.match_entry("Marambura Moussavou")
    assert fang is not None and punu is not None
    assert fang.audio_id == OBIANG and fang.language == "fang"
    assert punu.audio_id == MOUSSAVOU and punu.language == "punu"


def test_punu_corpus_keeps_the_name_out_of_the_translated_questions():
    fiche = json.loads(PUNU.read_text(encoding="utf-8"))[0]
    for champ in ("question_fr", "question_en"):
        assert "moussavou" not in (fiche.get(champ) or "").lower(), champ
    assert "moussavou" in fiche["question_fang"].lower()


def test_every_corpus_declares_its_language():
    langues = {e.language for e in fang_demo.reload_fang_demo()}
    assert langues == {"fang", "punu", "myene"}, langues


# --- Igondjo, personnage myènè ---------------------------------------------

IGONDJO = "igondjo_presentation"
MYENE = Path(__file__).resolve().parents[1] / "knowledge" / "test_myene.json"


def _igondjo() -> fang_demo.FangEntry:
    for entry in fang_demo.reload_fang_demo():
        if entry.audio_id == IGONDJO:
            return entry
    pytest.skip("la fiche Igondjo n'est pas dans le corpus")


@pytest.mark.parametrize(
    "dit", ["Mbolwani Igondjo", "mbolwani igondjo", "Igondjo", "Igondjo ?"]
)
def test_naming_igondjo_triggers_his_presentation(dit: str):
    entry = fang_demo.match_entry(dit)
    assert entry is not None, dit
    assert entry.audio_id == IGONDJO, dit


@pytest.mark.parametrize("dit", ["Mbolwani", "Mbolwani!"])
def test_a_bare_myene_greeting_does_not_summon_igondjo_by_name(dit: str):
    """« Mbolwani » ouvre un tour comme « Marambura » : ce n'est pas un nom."""
    assert fang_demo.match_entry(dit) is None, dit


def test_igondjo_answers_in_myene_from_his_own_recording():
    entry = _igondjo()
    assert entry.language == "myene"
    wav = fang_demo.recorded_wav(entry)
    assert wav is not None and wav.name == f"{IGONDJO}.wav"
    out = _chat_with_audio(entry.question)
    assert out.language == "myene"
    assert out.detectedLanguage == "myene"
    assert out.message == entry.answer
    assert out.engine == "myene-cabine-wav"
    assert base64.b64decode(out.audio_base64) == wav.read_bytes()


def test_the_three_characters_never_answer_for_each_other():
    trios = (("Mbolo Obiang", OBIANG, "fang"), ("Marambura Moussavou", MOUSSAVOU, "punu"),
             ("Mbolwani Igondjo", IGONDJO, "myene"))
    for dit, audio_id, langue in trios:
        entry = fang_demo.match_entry(dit)
        assert entry is not None and entry.audio_id == audio_id and entry.language == langue, dit


def test_myene_corpus_keeps_the_name_out_of_the_translated_questions():
    fiche = json.loads(MYENE.read_text(encoding="utf-8"))[0]
    for champ in ("question_fr", "question_en"):
        assert "igondjo" not in (fiche.get(champ) or "").lower(), champ
    assert fiche["question_fang"] == "Mbolwani Igondjo"
    # Transcription validée par Christian Beyeme, reprise telle quelle.
    assert fiche["content_fang"] == (
        "Mbolwani miè kokonè Igondjo. Miè bia go djivira nwè ikotè sani si doudou go moov money"
    )
