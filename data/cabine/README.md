# Cabine Fang ntumu — Moov Assist

Manifeste texte pour enregistrer les WAV du lot 1 (TTS clone + adaptation STT). **Aucun audio n’est généré ici.** Un TTS français qui « lit » du fang n’est **pas** une source d’entraînement.

## Fichiers

| Fichier | Rôle |
|---|---|
| [`manifest.csv`](manifest.csv) | Une ligne = un énoncé à enregistrer |
| [`manifest.json`](manifest.json) | Même contenu + métadonnées |
| [`PROTOCOL.md`](PROTOCOL.md) | Consignes locuteur / ingénieur son |
| [`wav/speaker_a/`](wav/speaker_a/) [`wav/reppnse_a/`](wav/reppnse_a/) | Déposer `{audio_id}.wav` |

Régénérer le manifeste :

```bash
python3 scripts/export_cabine_manifest.py
```

Valider les WAV (16 kHz, mono, 16-bit, un fichier par ligne) :

```bash
python3 scripts/voice_fang/validate_wavs.py
```

`split=gold` : FAQ `ok` / `validated`, phrasebook, `keep_fr`.  
`split=draft` : lemmes alignés, à enregistrer après relecture si possible. L’entraînement STT/TTS **ne doit utiliser que `gold`** tant que le linguiste n’a pas validé le draft.

Yipunu : hors de ce lot.

## Noms de fichiers

Remplacer `{speaker}` par `speaker_a` (questions) ou `reppnse_a` (réponses d’Ayem) :

`wav/speaker_a/mm_fang_077.wav` ← transcript `example_fang_ntumu` de MM-077.

## Lot 1 — suivi d’équipe

Fichiers de suivi (réponses, questions, locuteurs) et conventions : [`lot1/README.md`](lot1/README.md).
