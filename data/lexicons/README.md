# Lexiques Moov Money — français → Fang ntumu / Yipunu Ngounié

Premier corpus **métier** et **conversationnel** pour l’atelier de traduction, le finetuning TTS et l’enregistrement STT.

Ces fichiers sont une **source documentaire**. Ils ne sont **pas** branchés dans Ayem (RAG, Live, NLU) tant qu’un linguiste n’a pas validé les colonnes natives.

## Fichiers

| Fichier | Rôle |
|---|---|
| [`lexicon_metier.csv`](lexicon_metier.csv) / [`.json`](lexicon_metier.json) | Lemmes Moov Money (intents I001–I042) |
| [`lexicon_conversationnel.csv`](lexicon_conversationnel.csv) / [`.json`](lexicon_conversationnel.json) | Tours de parole FR |
| [`faq_correspondant.csv`](faq_correspondant.csv) / [`.json`](faq_correspondant.json) | 40 FAQ FR + Fang ntumu + Yipunu, liées aux intents / lemmes |
| [`faq_candidates_moovmoney.csv`](faq_candidates_moovmoney.csv) / [`.json`](faq_candidates_moovmoney.json) | 16 candidats FR extraits des pages moovmoney.ga régénérées (tarifs, plafonds, Banking, GIMACPAY, PayXpress) ; statut `candidate`, colonnes fang vides, **non chargés** par Ayem tant qu'ils ne sont pas traduits puis fusionnés dans `faq_correspondant` |
| [`keep_fr.json`](keep_fr.json) | Marques, USSD, unités, noms propres **dits en français** même en fang / yipunu |
| [`fang_alphabet_phonetique.md`](fang_alphabet_phonetique.md) / [`.json`](fang_alphabet_phonetique.json) | Alphabet fang et correspondances graphie → phonétique pratique, dérivés du lexique Kemelang par `scripts/fang_alphabet_from_lexique.py` ; aide au remplissage de `pron_fang_practical`, hors Ayem |
| [`REFERENCE_KEMELANG_FANG.md`](REFERENCE_KEMELANG_FANG.md) | Note sur le dictionnaire Fang de Kemelang (Galley 1964) : alphabet observé, recoupements, statut de la copie déposée dans `data/cabine/lot1/fang/` (licence à obtenir avant exploitation) |

CSV = édition linguiste (Excel). JSON = même contenu pour scripts TTS / STT.

Régénérer le JSON depuis le CSV (après édition linguiste) :

```bash
python3 scripts/lexicons_csv_to_json.py
```

Recréer CSV + JSON depuis le script d’auteur (écrase les fichiers) :

```bash
python3 scripts/build_vernacular_lexicons.py
```

## Dialectes de référence

| Langue | Variété | Code colonne |
|---|---|---|
| Fang | **Ntumu** (Estuaire / Woleu-Ntem) | `fang_ntumu` |
| Punu | **Yipunu Ngounié** | `punu_ngounie` |

Orthographe fang déjà vue dans le POC (`api/knowledge/fang_poc.json`, `content_fang` du seed) : ne pas « corriger » une forme `validated` sans linguiste.

## Statuts

| `status` | Signification |
|---|---|
| `keep_fr` | On prononce le français (marque, USSD, chiffre, e-mail). Colonnes natives = forme FR. |
| `validated` | Forme native du phrasebook / `fang_poc` / seed. |
| `draft` | Proposition Fang ntumu / Yipunu Ngounié + prononciation — **à valider par un linguiste**. Pas branché dans Ayem. |

Les `draft` s’appuient sur le fang déjà vu dans le POC (kobo, koumou, lôme mwan, yiane, louai…) et, pour le yipunu, sur *Parlons Yipunu* (Mabik-ma-Kombil) : mbolu, diboti, mbongu, u tinde, u fute, u vose, u nèngile, u wamuse, ni rondi, nési, mwa burangue, malembe, samba, kanguali. Les termes métier sans équivalent documenté restent des **emprunts français** dans une phrase native (code-switching réel au Gabon).

## Règles orales (registre POC)

Aligné sur `fang_poc.json` : salutations et clôtures natives ; **chiffres, codes USSD, e-mails et marques restent en français**.

- Jamais de **valeur** PIN, PUK, OTP ou biométrie dans une phrase à enregistrer. On dit « code PIN », pas un code.
- USSD à l’oral : « étoile cinq cinq cinq dièse » (`*555#`), y compris dans un tour fang / yipunu.
- Ayem : « A-yème ».
- Tarifs : les phrases d’exemple **ne citent pas** un barème (la grille officielle est dans les CSV Moov Money). On dit « les frais de retrait », pas un pourcentage inventé.

## Prononciation

| Colonne | Public | Remplissage |
|---|---|---|
| `pron_*_practical` | Locuteur en cabine | Rempli pour tout le lot (`keep_fr`, `validated`, `draft`) |
| `pron_*_ipa` | TTS / linguiste | Rempli par conversion automatique de la césure — **à corriger** avant finetuning |

Césure `practical` : traits d’union entre syllabes. L’IPA est une conversion automatique, pas une transcription de terrain.

## Schéma des lexiques

| Colonne | Rôle |
|---|---|
| `id` | `MM-001` (métier) ou `CV-001` (conversationnel) |
| `lemma_fr` | Forme canonique française |
| `variants_fr` | Variantes orales séparées par `\|` |
| `pos` | `noun` / `verb` / `collocation` / `phrase` / `brand` / `ussd` / `numeral` |
| `category` | Catégorie intent **ou** acte de dialogue |
| `intent_ids` | `I001\|I008` — vide pour le conversationnel |
| `definition_fr` | Glose courte, sans tarif inventé |
| `example_fr` | Phrase à voix haute FR (cabine STT / prompt TTS) |
| `example_fang_ntumu` / `example_punu_ngounie` | Même intention en fang / yipunu (cabine après validation) |
| `keep_fr_in_speech` | `true` / `false` |
| `fang_ntumu` / `punu_ngounie` | Lemme traduit (emprunt FR si `keep_fr` ou terme technique) |
| `pron_*_practical` | Césure type FR pour le locuteur (`m-bo-lo`, `u tin-dé`) |
| `pron_*_ipa` | IPA **approximatif** dérivé de la césure (draft). Le linguiste le corrige avant finetuning TTS. |
| `status` | `validated` \| `draft` \| `keep_fr` |
| `source` | `intents` / `faq` / `procedures` / `seed` / `phrasebook` / `nlu` / `fang_poc` |
| `audio_id` | Racine d’enregistrement, voir ci-dessous |

## Enregistrement STT (plus tard)

Aucun WAV dans ce dépôt pour l’instant. Les colonnes `example_fr` + `audio_id` **sont** le manifeste.

| Règle | Valeur |
|---|---|
| Format | WAV PCM, **16 kHz**, mono, 16-bit |
| Découpage | **Un énoncé par fichier** |
| Nom FR | `{audio_id}.wav` — ex. `mm_fr_001.wav`, `cv_fr_001.wav` |
| Nom fang / yipunu (après traduction) | `mm_fang_001.wav`, `mm_punu_001.wav` (même numéro que `MM-001`) |
| Transcript | Texte de `example_fr`, puis `example` natif une fois traduit |
| Locuteurs | Au moins **2 par langue**, mixte hommes / femmes |
| Code-switching | Les items `keep_fr` s’enregistrent **en français** même dans une session fang / yipunu |

Les FAQ [`faq_correspondant.csv`](faq_correspondant.csv) ont `audio_id` `fq_fr_001`… (mêmes suffixes `_fang` / `_punu` après validation). Elles **ne sont pas** chargées dans le RAG Ayem.

Après l’atelier : corriger les `draft`, figer l’IPA, puis enregistrer.

## FAQ correspondantes

40 questions alignées sur les intents I001–I042 et le seed (solde, *555#, 222, PIN, Heures Liberté, salutations). Réponses métier : grille publique / seed — **pas de tarif inventé**. Statut `validated` seulement si la formulation fang vient déjà du POC.

## Sources FR

- `data/moov_money_chatbot_dataset_complete_2026-07-21/moov_money_intents_*.csv` (42 intents)
- FAQ / procédures / knowledge du même jeu — **lemmes**, pas les marchands Online
- `api/app/nlu.py` (acte `conversational`)
- Formules déjà validées : `api/app/language.py` (`VERNACULAR_PHRASEBOOK`), `api/knowledge/fang_poc.json`, `api/knowledge/seed_faq.json` (`content_fang`)
- Yipunu draft : *Parlons Yipunu* (Mabik-ma-Kombil) + phrasebook projet (`Matondu`, `Malembe`)

## Hors lot 1

- Liste des marchands Moov Money Online
- Myènè / ikota
- Branchement runtime Ayem
- Fine-tuning Whisper / TTS
- Remplacer un `validated` sans linguiste

## Prononciation dans la voix (branché)

Les colonnes `pron_fang_practical` alimentent désormais `api/app/fang_pronunciation.py` :

- guide syllabique dans la consigne du Live (formules `validated` + marques) et ligne `[Prononciation]` sous chaque bloc `[FANG validé]` ;
- forme parlée envoyée au TTS ElevenLabs (`for_tts`) : seules les formes dont la respellisation diffère réellement de la graphie sont remplacées, jamais les items `keep_fr` ;
- amorce Whisper fang construite depuis marques, USSD et formes fang (hors catégorie Télécom).

Une respellisation corrigée dans le CSV est donc entendue après régénération du JSON.
