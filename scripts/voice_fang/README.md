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

La chaîne fang, texte ou voix : **corpus de démonstration** reconnu phonétiquement (`api/app/fang_demo.py`, audios versionnés `api/data/ayem_voix/`) → **détection automatique de la langue** → **lot 1** : choix direct de la FAQ par le modèle audio (`api/app/audio_faq.py`) ou recherche phonétique + BM25 (`api/app/fang_search.py`), réponse enregistrée jouée telle quelle (`api/app/canned_audio.py`). Un personnage porte chaque réponse native (`api/app/personas.py`). `prepare_whisper_jsonl.py` et `adapt_whisper.py` restent disponibles mais ne sont pas poursuivis.

## Lot 1 (cabine réponses / questions)

Suivi dans `data/cabine/lot1/` (`lot1_build.py`, `lot1_convert_audio.py`, `lot1_csv_to_json.py --check`, `measure_recognition.py`, `lot1_synth_reponses.py`, `lot1_decoupage.py`). La synthèse passe par Gemini (ElevenLabs retiré de la chaîne faute de crédits ; `clone_voice_elevenlabs.py` reste un outil optionnel, consentement écrit obligatoire). `validate_wavs.py` et `clone_tts.py` suivent le manifeste (`speaker_a`, `speaker_b`).

CDC Kimba Connect : STT/TTS Fang complets = suite **si le POC est retenu**. Le RAG FAQ ne dépend pas de cette voix.
