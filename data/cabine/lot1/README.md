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
python3 scripts/lot1_bundle_api.py               # copie réponses.json + wav/ayem_* sous api/data/cabine/ (image de production)
python3 scripts/voice_fang/measure_recognition.py --langue fang [--stt]   # prises de questions.csv → FAQ → audio ?
python3 scripts/lot1_synth_reponses.py --langue fang [--dry-run]          # réponses manquantes en synthèse (jamais pour le STT)
python3 scripts/lot1_decoupage.py --langue fang --faq FQ-036 --profile    # plage d'une variable dans un WAV
```

Ordre : import (si besoin) → build → convert → check → bundle. Depuis le 7 octobre 2026, les audios du lot 1 sont versionnés (`data/cabine/wav/.gitignore` : réponses `ayem_*`, prises `clients_*`, sources m4a) ; seules les synthèses et aperçus restent hors git. `lien_audio` pointe vers le fichier source, `wav_relpath` vers la version cabine dérivée. L'API de production lit la copie `api/data/cabine/` faite par `lot1_bundle_api.py`.

## Conventions

- `audio_id` réponse : `fq_{langue}_{nnn}` → `wav/ayem_{langue}/fq_{langue}_{nnn}.wav`
- `question_id` : `fq_{langue}_{nnn}_{speaker_id}_q{variante}` (ex. `fq_fang_036_f01_q1`) → `wav/clients_{langue}/{speaker_id}/{question_id}.wav`
- Plan de prise (questions) : pour chaque question et chaque locuteur, **q1** lue (`consigne_natif` = question native des FAQ, en fang), **q2** spontanée (sa propre formulation) ; `consigne_fr` rappelle la question d'origine, `consigne_natif` est **la question**, jamais la réponse ; `transcript` reçoit ce qui a réellement été dit
- Une question apparaît donc autant de fois qu'il y a de prises prévues : ce n'est pas un doublon. Un doublon, c'est deux lignes qui pointent vers le même audio
- Locuteurs clients : `f01`… (fang), `p01`… (punu), à étendre avec `--locuteurs` ; un locuteur entier va dans un seul `jeu`, et un jeu `test` reste indispensable pour mesurer ; voix d'Ayem : `ayem_fang_01`, `ayem_punu_01`
- Variables : un texte de réponse contenant `{solde}` ou `{adresse}` s'enregistre **avec une pause nette à la place de la valeur** ; la colonne `decoupage` note la plage de cette pause en secondes (`solde=0.95-1.30`, posée avec `scripts/lot1_decoupage.py`) ; à la lecture, Ayem retire la plage, prononce la valeur du moment et recolle les deux morceaux (`api/app/canned_audio.py`)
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

## Chaîne standard : les deux corpus coexistent (depuis le 7 octobre 2026)

Deux corpus fang, une seule chaîne, même approche des deux côtés : **le texte validé d'abord, l'audio humain joué tel quel, jamais de synthèse comme source**.

| | Corpus de démonstration | Lot 1 (cette campagne) |
|---|---|---|
| Fiches | 10 + présentation d'OBIANG (`api/knowledge/test_fang.json`) | 28 fang, 10 yipunu (`fang/reponses.csv`, `punu/reponses.csv`) |
| Audio | versionné, `api/data/ayem_voix/` (voix retouchée) | non versionné, `data/cabine/wav/ayem_fang/` |
| Reconnaissance | phonétique sans espaces sur les clés propres à chaque fiche (`api/app/fang_demo.py`) | recherche phonétique + BM25 fusionnés (`api/app/fang_search.py`), choix direct de FAQ par le modèle audio (`api/app/audio_faq.py`) |
| Lecture | WAV joué mot pour mot (`fang-cabine-wav`) | WAV joué, variables `{solde}` recollées (`api/app/canned_audio.py`, `fang-recorded`) |

Ordre de résolution d'un tour, texte ou voix (`api/app/assistant.py`) :

1. **Corpus de démonstration** : si une fiche est reconnue, sa réponse est servie mot pour mot avec son audio. Les traductions de ce corpus diffèrent du lot 1 sur les mêmes `faq_id` et ce sont elles que les audios disent : on ne les réaligne pas.
2. **Détection automatique de la langue** (`api/app/language.py`), sans indice du client ; le détecteur apprend les mots fang attestés dans les questions des deux corpus (`_corpus_markers`). Au micro, la transcription (Whisper, ou Gemini à défaut de clé) et le choix direct de FAQ par le modèle audio partent en parallèle (`api/app/routers/voice.py`) : la FAQ choisie est servie si la transcription échoue ou ressemble à une langue native (`_looks_vernacular`), jamais sur un tour français ; sans aucun moteur, l'API répond 503 avec un message clair au lieu d'un 502 muet.
   Quand le modèle audio n'est pas disponible (quota), la **correspondance phonétique** (`api/app/phonetic_match.py`) relie la transcription Whisper aux questions natives connues (FAQ linguiste, transcriptions des prises, corpus de démonstration) par similarité de squelettes sonores, sans service externe : 8 prises sur 8 retrouvées le 7 octobre 2026, en moins d'une seconde ; un énoncé plus proche d'une question française que d'une forme native reste français. Chaque prise transcrite dans `questions.csv` enrichit cette correspondance.
3. **Lot 1** : en fang, la FAQ linguiste retrouvée sert son texte natif (`fang-canned`) et, si la ligne a un WAV sous `wav/ayem_fang/`, cet audio (`fang-recorded`, valeurs recollées). Sinon synthèse.
4. **Yipunu, ikota, myènè** : salutation native puis français cadré, tant que le corpus n'est pas traduit.

En **mode Live** (défaut), la même chaîne s'applique : l'API découpe les phrases du micro, les reconnaît (modèle audio, puis Whisper libre, puis LLM de rotation) et sert elle-même la réponse enregistrée en coupant celle de Gemini, qui ne sait pas prononcer le fang (`api/app/live_canned.py`). Le mode tour Whisper reste le secours quand le Live ne répond pas.

Une fiche du lot 1 validée, texte et audio, remplace l'entrée correspondante du corpus de démonstration : le lot 1 fait foi à terme.

## Personnages : OBIANG et MOUSSAVOU

Ayem reste l'assistante. Quand elle répond dans une langue du Gabon, un personnage porte la réponse (`api/app/personas.py`) : **OBIANG** pour le fang, **MOUSSAVOU** pour le yipunu. La réponse de l'API annonce `persona` (identifiant, nom, langue, avatar) et l'interface affiche son visage dans l'orbe et sur la bulle (`web/public/avatars/`, `web/components/PersonaAvatar.tsx`). « Mbolo Obiang » et « Mbolu Moussavou » déclenchent leur présentation (`api/knowledge/test_fang.json`, `api/knowledge/test_punu.json`). La présentation yipunu est pour l'instant une salutation validée suivie de français : le texte yipunu et son audio sont attendus de l'équipe punu, rien n'est inventé. `/api/health/` liste les personnages et dit si leur présentation a un audio.

## Choix direct de la FAQ par le modèle audio

`api/app/audio_faq.py` : dans le tour vocal fang (`/api/voice/turn`, mode `turn`), l'audio est envoyé au modèle avec la liste des questions du corpus (formes natives + question française) ; il renvoie l'identifiant de la FAQ, une confiance et ce qu'il a entendu. Au-dessus de `AUDIO_FAQ_MIN_CONFIDENCE` (0,6), la chaîne rejoue la question native de référence dans `compose_chat`, qui sert la réponse validée et le WAV cabine ; sinon, repli transcription → recherche. `FANG_AUDIO_FAQ=0` désactive.

## Mesure de la chaîne vocale

Mesure réalisée le 1er octobre 2026 sur les 16 prises de `questions.csv` avec `scripts/voice_fang/measure_recognition.py`. Le corpus de démonstration a sa propre mesure dans `api/tests/test_fang_demo.py` : 9 questions sur 10 reconnues à la voix, la 10e (FQ-041, code PIN) seulement au clavier.

Recherche fang : `api/app/fang_search.py` classe les FAQ linguiste sur trois canaux BM25 (mots, clé phonétique à la française, trigrammes phonétiques) fusionnés par RRF ; un résultat n'est servi en canned que s'il est en tête avec une preuve lexicale (deux mots forts, ou un mot long hors mots faibles). Les prises du jeu `exemple` entrent dans l'index ; le jeu `test` reste à l'écart.

Mesure du 1er octobre 2026, bonne FAQ en premier sur 16 prises :

| Mode | Lexical seul | Fusion, prises hors index | Fusion, prises dans l'index |
|---|---|---|---|
| transcripts exacts | 15 | 15 | 16 |
| transcripts perturbés | 14 | 15 | 16 |

La détection automatique de langue reste à 9 prises sur 16 ; la sélection du fang dans l'interface la contourne.

## Voix d'Ayem servie à la démonstration

ElevenLabs est retiré de la chaîne (plus de crédits). La voix de lecture est une prise humaine du corpus de démonstration, retouchée localement sans toucher aux originaux (`scripts/ayem_voix_retouche.sh`, hauteur remontée pour un rendu proche d'une voix féminine), avec le consentement du locuteur qui prête sa propre voix. Les fichiers retouchés vivent sous `api/data/ayem_voix/`, embarqués dans l'image Docker ; ils ne servent jamais à entraîner quoi que ce soit.

## Lexique de référence

`fang/lexique_fang_1182_phonetique_traduction_fr.csv` : copie de travail du dictionnaire Fang de Kemelang (Galley 1964), fang → français, hors ntumu. Consultation ponctuelle pour la relecture ; pas de chargement par les scripts ni par Ayem. Provenance et conditions d'usage : [`data/lexicons/REFERENCE_KEMELANG_FANG.md`](../../lexicons/REFERENCE_KEMELANG_FANG.md) ; alphabet et correspondances graphie → phonétique : `python3 scripts/fang_alphabet_from_lexique.py` → [`data/lexicons/fang_alphabet_phonetique.md`](../../lexicons/fang_alphabet_phonetique.md).

## Yipunu : les dix questions du lot

Toutes Moov Money, réponse française déjà écrite, un cas sécurité : FQ-036 solde, FQ-004 envoyer de l’argent, FQ-008 coût d’un retrait, FQ-007 dépôt, FQ-006 mauvais numéro, FQ-005 montant maximal d’un transfert, FQ-003 activer le compte et changer le mot de passe temporaire, FQ-002 ouvrir un compte, FQ-037 parler à un conseiller, FQ-035 ne jamais donner son PIN. Salutations et remerciements yipunu (« Mbolo », « Matondu ») sont déjà dans le phrasebook d’Ayem et n’ont pas besoin de FAQ.
