#!/usr/bin/env bash
# Régénère la voix de lecture d'Ayem depuis les prises humaines de cabine.
#
# Ayem est une assistante ; la prise du lot 1 est une voix d'homme à ~107 Hz.
# On remonte la hauteur sans toucher aux originaux. Réglage retenu à l'oreille
# après comparaison de sept variantes : un décalage simple, formants décalés
# avec la hauteur, sans égalisation ni normalisation — les chaînes plus
# élaborées sonnaient plus nettes mais abîmaient les consonnes fang.
#
# Les fichiers produits ne doivent JAMAIS servir à entraîner quoi que ce soit :
# PROTOCOL.md exige de l'audio humain. D'où le dossier séparé — et sous api/,
# pour que le Dockerfile les embarque (COPY data ./data).
#
# ATTENTION — ce script ÉCRASE la destination. Deux fichiers y ont été refaits
# à la main en 44,1 kHz, hors de cette chaîne :
#
#   fq_fang_031_a.wav        obiang_presentation.wav
#
# Les prises de cabine dont on part étant en 16 kHz, une régénération les
# ramènerait à cette fréquence et ferait perdre les versions retenues. Les
# sauvegarder avant, ou exclure ces deux noms.
set -euo pipefail

SRC="${1:-data/cabine/wav}"
DST="${2:-api/data/ayem_voix}"
PITCH="${AYEM_VOICE_PITCH:-1.40}"
FFMPEG="${FFMPEG:-ffmpeg}"

if [ ! -d "$SRC" ]; then
  echo "source absente : $SRC" >&2
  exit 1
fi

n=0
for speaker in "$SRC"/*/; do
  [ -d "$speaker" ] || continue
  nom="$(basename "$speaker")"
  mkdir -p "$DST/$nom"
  for wav in "$speaker"*.wav; do
    [ -f "$wav" ] || continue
    "$FFMPEG" -loglevel error -y -i "$wav" \
      -af "rubberband=pitch=$PITCH:formant=shifted:pitchq=quality:transients=smooth" \
      -ar 16000 -ac 1 -c:a pcm_s16le "$DST/$nom/$(basename "$wav")"
    n=$((n + 1))
  done
done
echo "$n fichier(s) retouché(s) · hauteur x$PITCH · $SRC -> $DST"
