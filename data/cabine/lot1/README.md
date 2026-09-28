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
python3 scripts/lot1_convert_audio.py --langue fang # sources m4a/mp3 → WAV 16 kHz mono sous data/cabine/wav/clients_fang/
python3 scripts/lot1_csv_to_json.py --check      # CSV → JSON + contrôle des statuts et du périmètre
```

Ordre : import (si besoin) → build → convert → check. Les audios ne sont pas versionnés (`data/cabine/wav/.gitignore`) ; `lien_audio` pointe vers le fichier source, `wav_relpath` vers la version cabine dérivée.

## Conventions

- `audio_id` réponse : `fq_{langue}_{nnn}` → `wav/ayem_{langue}/fq_{langue}_{nnn}.wav`
- `question_id` : `fq_{langue}_{nnn}_{speaker_id}_q{variante}` (ex. `fq_fang_036_f01_q1`) → `wav/clients_{langue}/{speaker_id}/{question_id}.wav`
- Plan de prise (questions) : pour chaque question et chaque locuteur, **q1** lue (`consigne_natif` = question native des FAQ, en fang), **q2** spontanée (sa propre formulation) ; `consigne_fr` rappelle la question d'origine, `consigne_natif` est **la question**, jamais la réponse ; `transcript` reçoit ce qui a réellement été dit
- Une question apparaît donc autant de fois qu'il y a de prises prévues : ce n'est pas un doublon. Un doublon, c'est deux lignes qui pointent vers le même audio
- Locuteurs clients : `f01`… (fang), `p01`… (punu), à étendre avec `--locuteurs` ; un locuteur entier va dans un seul `jeu`, et un jeu `test` reste indispensable pour mesurer ; voix d'Ayem : `ayem_fang_01`, `ayem_punu_01`
- Variables : un texte de réponse contenant `{solde}` ou `{adresse}` ne peut pas être enregistré tel quel ; enregistrer la phrase fixe et laisser la valeur à la synthèse, ou reformuler sans variable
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

## Yipunu : les dix questions du lot

Toutes Moov Money, réponse française déjà écrite, un cas sécurité : FQ-036 solde, FQ-004 envoyer de l’argent, FQ-008 coût d’un retrait, FQ-007 dépôt, FQ-006 mauvais numéro, FQ-005 montant maximal d’un transfert, FQ-003 activer le compte et changer le mot de passe temporaire, FQ-002 ouvrir un compte, FQ-037 parler à un conseiller, FQ-035 ne jamais donner son PIN. Salutations et remerciements yipunu (« Mbolo », « Matondu ») sont déjà dans le phrasebook d’Ayem et n’ont pas besoin de FAQ.
