#!/usr/bin/env bash
# Extraits de test du mot d'éveil (voix de synthèse de macOS, 16 kHz mono 16 bits).
# Usage : bash make_fixtures.sh   (macOS ; les fichiers produits sont versionnés)
set -euo pipefail
cd "$(dirname "$0")/resources/wake"
VOICE="Flo (Français (France))"
OTHER="Jacques"
make() { # nom voix débit texte
  say -v "$2" -r "$3" -o /tmp/ayem_fixture.aiff "$4"
  afconvert -f WAVE -d LEI16@16000 -c 1 /tmp/ayem_fixture.aiff "$1.wav"
}
make enroll_1 "$VOICE" 160 "Ok Ayem"
make enroll_2 "$VOICE" 185 "Ok Ayem"
make enroll_3 "$VOICE" 210 "Ok Ayem"
make positive_slow "$VOICE" 150 "Ok Ayem"
make positive_fast "$VOICE" 200 "Ok Ayem"
make positive_command "$VOICE" 180 "Ok Ayem, envoie cinq mille francs à maman"
make negative_bonjour "$VOICE" 180 "Bonjour Moov Money"
make negative_solde "$VOICE" 180 "Quel est mon solde ?"
make negative_google "$VOICE" 180 "Ok Google"
make negative_meteo "$VOICE" 180 "Il fait très beau aujourd'hui"
make negative_demain "$VOICE" 180 "D'accord, à demain"
make negative_maman "$VOICE" 180 "Envoie cinq mille francs à maman"
make other_speaker "$OTHER" 180 "Ok Ayem"
rm -f /tmp/ayem_fixture.aiff
ls -la
