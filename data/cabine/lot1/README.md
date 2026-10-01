# Lot 1 — suivi cabine fang ntumu / yipunu Ngounié (Ayem)

Un dossier par langue, trois tables par dossier, une clé commune `faq_id` (FQ-001… de `data/lexicons/faq_correspondant.csv`, FQ-041 à FQ-048 créés pour le lot 1).

```text
lot1/
├── fang/   reponses (28)   questions (2 prises par question et par locuteur)   locuteurs
└── punu/   reponses (10)   questions (2 prises par question et par locuteur)   locuteurs
```

Chaque table existe en `.csv` et en `.json`. Tout est pré-rempli : il ne reste qu'à renseigner le texte natif, les transcriptions, les dates, les liens audio et les consentements.

## Périmètre : Moov Money, Télécom, assistant

L'assistant exploite les données **Moov Money**. Chaque ligne porte une colonne `perimetre` :

| `perimetre` | Contenu | Dans le lot ? |
|---|---|---|
| `moov_money` | compte, transfert, dépôt, retrait, plafonds, factures payées via Moov Money (SEEG, Canal+), sécurité PIN, réclamation, support, agence | oui |
| `telecom` | produit Moov Télécom : crédit, pass data, pass voix, Heures Liberté, même achetés via Moov Money (FQ-010, FQ-011, FQ-012, FQ-015, FQ-038) | non, priorité 3 ; les prises déjà enregistrées sont conservées mais aucune grille n'est générée |
| `assistant` | dialogue avec Ayem : salutations, langue, identité, reformulation | oui |

Le partage est fixé dans `scripts/lot1_build.py` (`PERIMETRE`) ; le contrôle refuse toute autre valeur.

| Table | Filière | Une ligne = |
|---|---|---|
| `reponses` | A — voix d’Ayem | une réponse (`faq_id`) |
| `questions` | B — voix des clients | un enregistrement de question (locuteur × variante × condition) |
| `locuteurs` | commun | un locuteur (pseudonyme, jamais de nom) |

**CSV = source, éditée par l’équipe (Excel).** JSON = même contenu pour les scripts et Ayem, régénéré, jamais édité à la main.

```bash
python3 scripts/lot1_build.py                    # complète les CSV (fusion : rien d'existant n'est écrasé) ; --locuteurs f01,f02 pour prévoir d'autres voix
python3 scripts/lot1_import_json.py --langue fang   # seulement si une équipe a saisi dans le JSON : reprise + normalisation vers le CSV
python3 scripts/lot1_convert_audio.py --langue fang # sources m4a/mp3 → WAV 16 kHz mono : questions sous wav/clients_fang/, réponses sous wav/ayem_fang/
python3 scripts/lot1_csv_to_json.py --check      # CSV → JSON + contrôle des statuts et du périmètre
python3 scripts/voice_fang/measure_recognition.py --langue fang [--stt]   # question audio → FAQ → réponse audio ?
python3 scripts/lot1_synth_reponses.py --langue fang [--all] [--dry-run]  # réponses manquantes, voix clonée
```

Ordre : import (si besoin) → build → convert → check. Les audios ne sont pas versionnés (`data/cabine/wav/.gitignore`) ; `lien_audio` pointe vers le fichier source, `wav_relpath` vers la version cabine dérivée.

## Conventions

- `audio_id` réponse : `fq_{langue}_{nnn}` → `wav/ayem_{langue}/fq_{langue}_{nnn}.wav`
- `question_id` : `fq_{langue}_{nnn}_{speaker_id}_q{variante}` (ex. `fq_fang_036_f01_q1`) → `wav/clients_{langue}/{speaker_id}/{question_id}.wav`
- Plan de prise (questions) : pour chaque question et chaque locuteur, **q1** lue (`consigne_natif` = question native des FAQ, en fang), **q2** spontanée (sa propre formulation) ; `consigne_fr` rappelle la question d'origine, `consigne_natif` est **la question**, jamais la réponse ; `transcript` reçoit ce qui a réellement été dit
- Une question apparaît donc autant de fois qu'il y a de prises prévues : ce n'est pas un doublon. Un doublon, c'est deux lignes qui pointent vers le même audio
- Locuteurs clients : `f01`… (fang), `p01`… (punu), à étendre avec `--locuteurs` ; un locuteur entier va dans un seul `jeu`, et un jeu `test` reste indispensable pour mesurer ; voix d'Ayem : `ayem_fang_01`, `ayem_punu_01`
- Variables : un texte de réponse contenant `{solde}` ou `{adresse}` s'enregistre **avec une pause nette à la place de la valeur** ; la colonne `decoupage` note la plage de cette pause en secondes (`solde=0.95-1.30`, posée avec `scripts/lot1_decoupage.py`) ; à la lecture, Ayem retire la plage, prononce la valeur du moment (montants en français, en toutes lettres) et recolle les deux morceaux
- `lien_audio` : URL du fichier dans l’espace partagé, tant que le WAV n’est pas déposé dans `wav/`
- `reperes_lexique` (réponses) : lemmes du lexique liés à la FAQ avec leur forme native et son statut ; ce sont des **brouillons** d’aide au traducteur, pas un texte à lire
- `question_natif_ref` (fang) : formulation native de la question dans les FAQ alignées, pour la consigne de la filière B
- `jeu` (questions) : `exemple` sert à amorcer la reconnaissance, `test` reste à l’écart et sert uniquement à mesurer ; un même locuteur n’apparaît que dans un seul jeu
- Audio : WAV PCM 16 kHz mono 16 bit, un énoncé par fichier (`scripts/voice_fang/validate_wavs.py`)
- Marques, codes USSD, chiffres, e-mails : dits en français (`data/lexicons/keep_fr.json`)
- Jamais une valeur de PIN, PUK ou OTP dans un texte ni un audio
- Consentement écrit par locuteur avant captation (`consentement_ref` = référence du formulaire, conservé hors dépôt)

## Statuts

`statut_texte` : `a_rediger` → `a_traduire` → `draft` → `ok` → `validated`  
`statut_audio` : `a_enregistrer` → `enregistre` → `controle` → `valide` → `branche`  
`statut_transcript` (questions) : `brut` → `relu` → `valide`

Le texte natif d’une réponse doit être `ok` ou `validated` **avant** l’enregistrement ; `lot1_csv_to_json.py --check` refuse un audio avancé sur un texte non validé.

Une réponse enregistrée sur un texte encore `draft` est convertie en WAV mais reste `a_enregistrer`, avec la note « audio converti, texte natif non validé » ; le statut avance à `controle` au prochain `lot1_convert_audio.py` une fois le texte passé `ok`.

## Lecture des réponses enregistrées par Ayem

`api/app/canned_audio.py` lit `reponses.json` : quand le RAG renvoie une réponse « fang-canned » dont la FAQ possède un WAV sous `wav/ayem_fang/`, l'API renvoie ce WAV (moteur `fang-recorded`, ou `fang-synth` pour une synthèse) au lieu du TTS. Par défaut tout WAV présent est lu ; `FANG_RECORDED_STRICT=1` exige texte `ok`/`validated` et audio `controle` ou plus. Une note « ne pas jouer » exclut une ligne (FQ-036 : l'audio énonce un solde fixe que la FAQ ne cite pas). Les WAV ne sont pas versionnés : la lecture n'existe que là où `data/cabine/wav/` est présent.

## Réponses à variables

`app.canned_audio.render(faq_id, {"solde": "12 500"})` : plage `decoupage` retirée du WAV, valeur prononcée par la voix d'Ayem (clone ElevenLabs en PCM, sinon Gemini) avec 60 ms de jointure de chaque côté, texte affiché rendu avec la valeur. Les valeurs viennent du compte (`assistant.canned_values` : `{solde}`) ; sans valeur ou sans découpage, retour au TTS classique.

```bash
python3 scripts/lot1_decoupage.py --langue fang --faq FQ-036 --profile        # enveloppe + pauses
python3 scripts/lot1_decoupage.py --langue fang --faq FQ-036 --auto-pause --write
python3 scripts/lot1_decoupage.py --langue fang --faq FQ-036 --preview 12500   # bip à la place de la valeur
```

## Choix direct de la FAQ par le modèle audio

`api/app/audio_faq.py` : dans le tour vocal fang (`/api/voice/turn`, mode `turn`), l'audio est envoyé au modèle avec la liste des questions du corpus (formes natives + question française) ; il renvoie l'identifiant de la FAQ, une confiance et ce qu'il a entendu. Au-dessus de `AUDIO_FAQ_MIN_CONFIDENCE` (0,6), la chaîne rejoue la question native de référence dans `compose_chat`, qui sert la réponse validée et le WAV cabine ; sinon, repli transcription → recherche. `FANG_AUDIO_FAQ=0` désactive. Mesure : `measure_recognition.py --audio-faq`.

## Mesure de la chaîne vocale

`scripts/voice_fang/measure_recognition.py` rejoue chaque prise de `questions.csv` : texte dit → détection de langue → FAQ retrouvée → réponse audio disponible, et écrit `mesure_reconnaissance.csv`. Options : `--stt` (le WAV passe par le STT configuré, clé dans `.env`), `--noise` (transcripts perturbés façon STT, à défaut de clé), `--no-phonetic` (recouvrement lexical seul, mesure « avant »), `--index-takes 0` (prises cabine hors index, mesure honnête).

Recherche fang : `api/app/fang_search.py` classe les FAQ linguiste sur trois canaux BM25 (mots, clé phonétique à la française, trigrammes phonétiques) fusionnés par RRF ; un résultat n'est servi en canned que s'il est en tête avec une preuve lexicale (deux mots forts, ou un mot long hors mots faibles). Les prises du jeu `exemple` entrent dans l'index ; le jeu `test` reste à l'écart.

Mesure du 1er octobre 2026, bonne FAQ en premier sur 16 prises :

| Mode | Lexical seul | Fusion, prises hors index | Fusion, prises dans l'index |
|---|---|---|---|
| transcripts exacts | 15 | 15 | 16 |
| transcripts perturbés | 14 | 15 | 16 |

La détection automatique de langue reste à 9 prises sur 16 ; la sélection du fang dans l'interface la contourne.

## Réponses synthétisées et voix alignée

Une seule voix pour le Live, les réponses synthétisées et les prises humaines : le clone de la voix cabine (`scripts/voice_fang/clone_voice_elevenlabs.py`, consentement écrit du locuteur obligatoire), posé dans `ELEVENLABS_FANG_VOICE_ID`. `scripts/lot1_synth_reponses.py` produit ensuite les réponses manquantes avec cette voix (`speaker_id` = `tts_clone`, note « synthèse … ; pas pour le STT »). Sans voix native, le script refuse ; `--allow-fr-voice` force une voix FR générique pour une démonstration seulement. Les fichiers de synthèse ne servent jamais à entraîner le STT.

## Lexique de référence

`fang/lexique_fang_1182_phonetique_traduction_fr.csv` : copie de travail du dictionnaire Fang de Kemelang (Galley 1964), fang → français, hors ntumu. Consultation ponctuelle pour la relecture ; pas de chargement par les scripts ni par Ayem. Provenance et conditions d'usage : [`data/lexicons/REFERENCE_KEMELANG_FANG.md`](../../lexicons/REFERENCE_KEMELANG_FANG.md) ; alphabet et correspondances graphie → phonétique : `python3 scripts/fang_alphabet_from_lexique.py` → [`data/lexicons/fang_alphabet_phonetique.md`](../../lexicons/fang_alphabet_phonetique.md).

## Yipunu : les dix questions du lot

Toutes Moov Money, réponse française déjà écrite, un cas sécurité : FQ-036 solde, FQ-004 envoyer de l’argent, FQ-008 coût d’un retrait, FQ-007 dépôt, FQ-006 mauvais numéro, FQ-005 montant maximal d’un transfert, FQ-003 activer le compte et changer le mot de passe temporaire, FQ-002 ouvrir un compte, FQ-037 parler à un conseiller, FQ-035 ne jamais donner son PIN. Salutations et remerciements yipunu (« Mbolo », « Matondu ») sont déjà dans le phrasebook d’Ayem et n’ont pas besoin de FAQ.
