# Voix Fang ntumu — Moov Assist

Chaîne **texte gold → WAV locuteurs → clone TTS → adaptation Whisper**.  
Ne pas inverser. Un TTS français qui lit le manifeste n’est **pas** un jeu STT.

```text
JSON transcripts  →  cabine WAV 16 kHz  →  clone TTS Ayem
                         │                      │
                         └──── STT Whisper ←────┘  (synth = augmentation seulement)
                                      ↓
                         texte fang → RAG canned (déjà en place)
```

## Commandes

```bash
# 1. Manifeste (déjà généré dans data/cabine/)
python3 scripts/export_cabine_manifest.py

# 2. Après la cabine (≥2 locuteurs)
python3 scripts/voice_fang/validate_wavs.py --split gold

# 3. Clone TTS — refuse sans WAV ; le training GPU est hors POC
python3 scripts/voice_fang/clone_tts.py

# 4. JSONL Whisper (réel obligatoire)
python3 scripts/voice_fang/prepare_whisper_jsonl.py --split gold
# option : --synth-dir data/cabine/synth   (après le clone, jamais seul)
python3 scripts/voice_fang/adapt_whisper.py

# 5. Brancher (api/.env) — ne pas committer
# ELEVENLABS_FANG_VOICE_ID=...
# FANG_STT_MODEL=...
# FANG_STT_URL=   # si checkpoint self-hosted OpenAI-compatible
```

`--synth-only` est un garde-fou : il **refuse** toujours.

## Décision du 1er octobre 2026 : pas d'adaptation STT au fang

La chaîne fang est question audio → **choix direct de la FAQ par le modèle audio** (`api/app/audio_faq.py`), repli STT générique (amorce fang) → recherche phonétique + BM25 (`api/app/fang_search.py`) → **réponse audio enregistrée** (`api/app/canned_audio.py`). `prepare_whisper_jsonl.py` et `adapt_whisper.py` restent disponibles mais ne sont pas poursuivis.

## Lot 1 (cabine réponses / questions)

```bash
python3 scripts/voice_fang/measure_recognition.py --langue fang [--stt]           # mesure question → FAQ → audio
python3 scripts/voice_fang/clone_voice_elevenlabs.py --consent-ref <ref> [--dry-run]  # clone de la voix cabine
python3 scripts/lot1_synth_reponses.py --langue fang                               # réponses manquantes, voix clonée
```

`validate_wavs.py` et `clone_tts.py` suivent le manifeste (`speaker_a`, `reppnse_a`) et ignorent les dossiers du lot 1 (`ayem_*`, `clients_*`, `synth_*`).

CDC Kimba Connect : STT/TTS Fang complets = suite **si le POC est retenu**. Le RAG FAQ ne dépend pas de cette voix.
