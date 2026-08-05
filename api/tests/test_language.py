"""Détection de langue : phrases courtes ET longues, sans faux positifs FR/EN."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.language import detect_language, is_greeting_only  # noqa: E402

# Énoncés courts (1–3 mots) : le marqueur ou l'attaque bantu décide.
SHORT_VERNACULAR = [
    ("Mbolo", "fang"),
    ("Mbolo we", "fang"),
    ("Akiba", "fang"),
    ("Akiba abui", "fang"),
    ("Nsua osu", "fang"),
    ("Ma yem", "fang"),
    ("Yipunu", "punu"),
    ("Ikota", "bakota"),
    ("Mbolo ayo", "myene"),
]

# Phrases longues entièrement ou majoritairement vernaculaires, y compris
# lorsque le dictionnaire ne couvre pas tous les mots.
LONG_VERNACULAR = [
    ("Mbolo, ye wa yem forfait internet ?", "fang"),
    ("Ma so ai osu, bia dzam e ne abui", "fang"),
    ("Mbolo, nge wa yem, ma kobo fang, akiba", "fang"),
    ("Mbolo we, ma yem nge o so dzal, akiba abui", "fang"),
    ("Mbolo, muyombi, malembe mughulu dibanda", "punu"),
    ("Mbolo ayo, mpongwe orungu inongo rendama", "myene"),
    ("Mbolo, bakota ikota bwete ndzobi makaya", "bakota"),
]

# Aucun de ces énoncés ne doit basculer en vernaculaire.
FRENCH = [
    "Bonjour",
    "Merci beaucoup",
    "Bonjour, je veux mon solde",
    "Comment consulter mon solde Moov Money ?",
    "Je fais des biais tant pis",
    "Ndong paye ma facture demain",
    "Je veux voir mes forfaits internet et mes offres",
    "Quel est le prix du pass Heures Liberté ?",
    "Mon téléphone ne capte plus le réseau depuis hier soir",
    "Je souhaite parler à un conseiller pour une réclamation",
    # Toponymes et noms gabonais à attaque bantu, dans une phrase française.
    "Je vais à Ntoum demain matin",
    "Le réseau ne marche pas à Nzeng-Ayong",
    "Mon crédit Moov Money ne passe pas depuis ce matin",
    "Ndjolé et Mvengué sont mal couverts",
]

# Salutation natale glissée dans une phrase française : on assume le fang, afin
# de saluer le client dans sa langue avant de répondre en français.
MIXED_ACCEPTED_AS_FANG = [
    "Mbolo, ye wa yem mon solde ?",
    "Akiba, ma yem, ye wa ke nsua ?",
]

ENGLISH = [
    "Hello, how much is the internet plan?",
    "I want to check my balance please",
    "Can you help me with my Moov Money account?",
]


def test_short_vernacular():
    for text, expected in SHORT_VERNACULAR:
        assert detect_language(text) == expected, (text, detect_language(text))


def test_long_vernacular():
    for text, expected in LONG_VERNACULAR:
        assert detect_language(text) == expected, (text, detect_language(text))


def test_french_never_vernacular():
    for text in FRENCH:
        assert detect_language(text) == "fr", (text, detect_language(text))


def test_english_detected():
    for text in ENGLISH:
        assert detect_language(text) == "en", (text, detect_language(text))


def test_mixed_greeting_kept_vernacular():
    for text in MIXED_ACCEPTED_AS_FANG:
        assert detect_language(text) == "fang", (text, detect_language(text))


def test_greeting_only():
    assert is_greeting_only("Mbolo")
    assert is_greeting_only("Mbolo we")
    assert not is_greeting_only("Mbolo, ye wa yem forfait internet ?")


if __name__ == "__main__":
    from app.language import explain_language

    failures = 0
    cases = SHORT_VERNACULAR + LONG_VERNACULAR + [(t, "fang") for t in MIXED_ACCEPTED_AS_FANG]
    for text, expected in cases:
        got = detect_language(text)
        flag = "ok " if got == expected else "KO "
        failures += got != expected
        print(f"{flag}{got:7} (attendu {expected:7}) | {text}")
    for text in FRENCH:
        got = detect_language(text)
        flag = "ok " if got == "fr" else "KO "
        failures += got != "fr"
        print(f"{flag}{got:7} (attendu fr     ) | {text}")
        if got != "fr":
            print("     ", explain_language(text))
    for text in ENGLISH:
        got = detect_language(text)
        flag = "ok " if got == "en" else "KO "
        failures += got != "en"
        print(f"{flag}{got:7} (attendu en     ) | {text}")
    print("échecs:", failures)
