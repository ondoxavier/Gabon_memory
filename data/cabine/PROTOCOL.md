# Protocole d’enregistrement — Fang ntumu (Moov Money)

## Matériel

- WAV PCM, **16 kHz**, **mono**, 16-bit (`s16le`)
- Un énoncé = un fichier = `audio_id` du manifeste
- Au moins **2 locuteurs** clients, mixte hommes / femmes ; sources déposées sous `wav/speaker_a/` (questions) et `wav/reppnse_a/` (réponses d’Ayem)
- Cabine calme, micro à 15–20 cm, pas de musique de fond

## Lecture

1. Ouvrir `manifest.csv`, filtrer `language=fang` (session ntumu) ou `language=fr`.
2. Lire **exactement** la colonne `transcript`.
3. `keep_fr=true` : prononcer en **français** même pendant la session fang (marques, USSD, e-mail).
4. USSD : « étoile cinq cinq cinq dièse » pour `*555#`.
5. Ayem : « A-yème ». Moov : « Mouve ».
6. Dire « code PIN », « PUK », « OTP » — **jamais** une valeur chiffrée.

## Interdit

- Synthèse Gemini / ElevenLabs FR comme « maître » pour le STT fang
- Enregistrer deux phrases dans un même WAV
- Inventer un tarif ou un code secret

## Après la cabine

1. `python3 scripts/voice_fang/validate_wavs.py --split gold`
2. Clone TTS **sur ces WAV** (voix Ayem), hors POC
3. Adapter Whisper sur **vrai audio + transcripts** ; l’audio TTS cloné n’est qu’une **augmentation**
4. Poser les checkpoints via `ELEVENLABS_FANG_VOICE_ID` / `FANG_STT_MODEL` (voir `api/.env.example`)
