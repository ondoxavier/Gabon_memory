# Lot 1 — suivi cabine fang ntumu / yipunu Ngounié (Ayem)

Un dossier par langue, trois tables par dossier, une clé commune `faq_id` (FQ-001… de `data/lexicons/faq_correspondant.csv`, FQ-041 à FQ-048 créés pour le lot 1).

```text
lot1/
├── fang/   reponses (28)   questions (336 prises prévues)   locuteurs (1 voix Ayem + 4 clients)
└── punu/   reponses (10)   questions (120 prises prévues)   locuteurs (1 voix Ayem + 4 clients)
```

Chaque table existe en `.csv` et en `.json`. Tout est pré-rempli : il ne reste qu'à renseigner le texte natif, les transcriptions, les dates, les liens audio et les consentements.

| Table | Filière | Une ligne = |
|---|---|---|
| `reponses` | A — voix d’Ayem | une réponse (`faq_id`) |
| `questions` | B — voix des clients | un enregistrement de question (locuteur × variante × condition) |
| `locuteurs` | commun | un locuteur (pseudonyme, jamais de nom) |

**CSV = source, éditée par l’équipe (Excel).** JSON = même contenu pour les scripts et Ayem, régénéré, jamais édité à la main.

```bash
python3 scripts/lot1_build.py            # (re)crée reponses.csv depuis les FAQ ; ne touche pas questions/locuteurs existants
python3 scripts/lot1_csv_to_json.py --check   # CSV → JSON + contrôle des statuts
```

## Conventions

- `audio_id` réponse : `fq_{langue}_{nnn}` → `wav/ayem_{langue}/fq_{langue}_{nnn}.wav`
- `question_id` : `fq_{langue}_{nnn}_q_{speaker_id}_v{variante}` → `wav/clients_{langue}/{speaker_id}/{question_id}.wav`
- Plan de prise (questions) : pour chaque question et chaque locuteur, **v1** lue en cabine (`consigne_natif` = question native des FAQ, en fang), **v2** spontanée en cabine, **v3** spontanée au téléphone ; `consigne_fr` rappelle la question d'origine, `transcript` reçoit ce qui a réellement été dit
- Locuteurs clients : `f01`–`f04` (fang), `p01`–`p04` (punu) ; le 4e est réservé au jeu `test`, les trois autres au jeu `exemple` ; voix d'Ayem : `ayem_fang_01`, `ayem_punu_01`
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

Usage quotidien, réponse française déjà écrite, un cas sécurité : FQ-036 solde, FQ-004 envoyer de l’argent, FQ-008 coût d’un retrait, FQ-007 dépôt, FQ-006 mauvais numéro, FQ-010 recharger un tiers, FQ-012 Pass Data, FQ-002 ouvrir un compte, FQ-037 parler à un conseiller, FQ-035 ne jamais donner son PIN. Salutations et remerciements yipunu (« Mbolo », « Matondu ») sont déjà dans le phrasebook d’Ayem et n’ont pas besoin de FAQ.
