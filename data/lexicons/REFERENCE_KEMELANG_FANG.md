# Référence externe : dictionnaire Fang de Kemelang

Source consultée le 30 septembre 2026 : <https://kemelang.com/vocabulary/fang/> et <https://kemelang.com/fang/>.

## Ce que contient la ressource

| Élément | Constat |
|---|---|
| Volume | 1182 entrées fang → français, paginées en 8 pages, une fiche par mot (`/fang/<mot>/`) |
| Origine déclarée | *Dictionnaire Fang-Français*, Samuel Galley, 1964 (page <https://kemelang.com/sources/>) |
| Variété | Fang générique, non spécifique au ntumu ; le site liste les dialectes ntumu, okak, mveny (mvai), nzaman, mekaa (meke, make), atsi (betsi) |
| Contenu d'une fiche | Lemme, prononciation pratique entre crochets, pluriel éventuel, catégorie grammaticale, gloses françaises, équivalents dans d'autres langues africaines |
| Expressions usuelles | 5 seulement (`ma gnôre wa`, `ma zing wa`, `mbôlô`, `mesôm`, `Mônga a byale ényi mbokh.`) |
| Éditeur | Kama Digital, Cyrille Ngassam Nkwenga, Hambourg ; contact@kemelang.com |

## Conditions d'usage : pas d'aspiration automatisée

Le fichier <https://kemelang.com/robots.txt> indique que l'aspiration automatisée des données Kemelang est strictement restreinte et invite à écrire à contact@kemelang.com pour tout accès aux jeux de données ou à l'API, à des fins commerciales ou de recherche. La page « Dataset » du site est réservée aux comptes connectés.

Conséquences pour Moov Assist :

- l'équipe a déposé le 1er octobre 2026 une copie de la liste (1182 lignes, colonnes `fang`, `phonetique`, `traduction_fr`) dans [`data/cabine/lot1/fang/lexique_fang_1182_phonetique_traduction_fr.csv`](../cabine/lot1/fang/lexique_fang_1182_phonetique_traduction_fr.csv) ; ce fichier reste une **source documentaire de travail**, il n'est chargé par aucun script ni par Ayem ;
- avant toute exploitation au-delà de la consultation interne (finetuning, RAG, diffusion), obtenir l'accord écrit de l'éditeur sur la licence via contact@kemelang.com ;
- le dictionnaire de Galley (1964) est une œuvre protégée ; une reprise massive exigerait aussi de vérifier les droits sur l'ouvrage source.

État de la copie déposée : 50 gloses tronquées par la page de liste (terminées par « … »), 42 lignes sans phonétique, aucun doublon ; sens fang → français uniquement.

## Alphabet et graphie observés (Galley, tel que rendu par Kemelang)

Index alphabétique affiché par le site : **a b d e é f k l m n ñ ô p s t v w y z**.

Signes et digraphes relevés dans les entrées, avec la prononciation pratique que le site leur associe :

| Graphie | Exemple relevé | Prononciation affichée | Remarque |
|---|---|---|---|
| ñ | abañ | [abang] | nasale vélaire, notée `ng` à l'oral |
| ô | mbôlô | [mbolo] | le site prononce simplement `o` |
| è | abè | [abè] | e ouvert |
| é | abaghé | [abaghe] | e fermé |
| î | abî | [abî] | i marqué (valeur exacte à confirmer par le linguiste) |
| kh | abakh | [abakh] | consonne finale, parfois réduite à `k` ([abangak] pour abañgakh) |
| gh | abagha | [abagha] | fricative, conservée telle quelle à l'oral |
| ẑ | abîn-a-nẑe | [abin:a:nze] | rare, prononcé `z` |
| ts, dz, ny, nz, mb, nd, mv, kw, by, vy | abeñy ntsap, byalé, vyè, kwé | | groupes consonantiques usuels |

Le site indique en outre qu'au Gabon le fang s'écrit selon l'alphabet scientifique des langues du Gabon, l'orthographe des langues du Gabon ou l'alphabet des idiomes gabonais, et qu'au Cameroun il suit l'alphabet général des langues camerounaises. La graphie Galley est donc une convention historique, pas la norme gabonaise actuelle.

## Rapprochement avec le lexique du projet

Le projet utilise une graphie pratique validée par la linguiste pour le fang ntumu (`fang_ntumu`, `pron_fang_practical`). Quelques recoupements ponctuels effectués par consultation de fiches individuelles :

| Forme projet (validated) | Fiche Kemelang | Sens Kemelang |
|---|---|---|
| Mbolo | mbôlô [mbolo], pl. mbôle | bonjour |
| Ma yem | yem [yem] | savoir (verbe) |
| nlem (« O kobo nge nlem ») | nlem | cœur, immobile |
| abui (« Akiba abui ») | abî | beaucoup |
| Akiba, kobo, dzam | absents du dictionnaire | |

Lecture : la graphie du projet est une simplification orale cohérente de la graphie Galley (ô → o, î → ui/i). Les formes `validated` ne doivent pas être « corrigées » vers la graphie Galley sans la linguiste (règle déjà posée dans [README.md](README.md)).

## Pertinence pour Moov Assist

- **Alphabet** : utile comme référence documentée pour la colonne `pron_fang_practical` et pour expliquer les variantes graphiques rencontrées dans les transcriptions cabine.
- **Traduction français → fang** : peu exploitable en l'état. Le dictionnaire est fang → français, sans phrases, hors ntumu, et couvre le vocabulaire général (faune, corps, agriculture), pas le vocabulaire de service (solde, retrait, transfert, agent).
- **Priorité** : la validation linguiste des 116 lemmes métier et 89 tours conversationnels en `draft` reste la voie principale. Kemelang peut servir de contrôle ponctuel, fiche par fiche, pendant cette validation.

## Prochaine étape proposée

Écrire à contact@kemelang.com pour demander l'accès au jeu de données Fang et ses conditions de licence, en précisant l'usage (assistant vocal Moov Money, variété ntumu). Ce courrier engage la société : projet à valider avant envoi.
