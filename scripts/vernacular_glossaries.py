"""Gloses Fang ntumu / Yipunu Ngounié (lot draft) + prononciation.

Fang : patterns du POC (`fang_poc`, seed `content_fang`, phrasebook).
Yipunu : phrasebook projet + lexique *Parlons Yipunu* (Mabik-ma-Kombil) :
Mbolu, diboti, mbongu, u tinde, u fute, u vose, u nèngile, u wamuse, u jabe,
u labe, u gulu, ni rondi, nési, mwa burangue, samba, kanguali, malembe.

Les formes `draft` ne sont PAS branchées dans Ayem — validation linguiste requise.
Marques / USSD / chiffres restent en français (keep_fr).
"""

from __future__ import annotations

import re

# lemma_fr → fang, punu, pf, pp, ex_fang, ex_punu
# pf/pp = césure type FR pour la cabine.

GLOSS: dict[str, dict[str, str]] = {}


def _g(
    lemma: str,
    fang: str,
    punu: str,
    pf: str,
    pp: str,
    ex_fang: str = "",
    ex_punu: str = "",
) -> None:
    GLOSS[lemma] = {
        "fang": fang,
        "punu": punu,
        "pf": pf,
        "pp": pp,
        "ex_fang": ex_fang,
        "ex_punu": ex_punu,
    }


# --- Conversation (natif autant que possible) ---
_g("bonsoir", "Mbolo", "Yi ni mogi", "m-bo-lo", "yi ni mo-ghi",
   "Mbolo.", "Yi ni mogi.")
_g("salut", "Mbolo", "Mbolu", "m-bo-lo", "m-bo-lou",
   "Mbolo.", "Mbolu.")
_g("comment allez-vous", "Ye wa ve mbia?", "Mwa burangue?",
   "yé wa vé m-bia", "mwa bou-ran-gué",
   "Ye wa ve mbia?", "Mwa burangue?")
_g("ça va", "Ma ve mbia", "Yi ni ji burange",
   "ma vé m-bia", "yi ni ji bou-ran-gé",
   "Ma ve mbia.", "Yi ni ji burange.")
_g("s'il vous plaît", "O ve mvôh", "Pégi malembe",
   "o vé m-voh", "pé-ghi ma-lèm-bé",
   "O ve mvôh.", "Pégi malembe.")
_g("oui", "E", "Yi", "é", "yi", "E.", "Yi.")
_g("non", "Ee", "Nési", "é-é", "né-si", "Ee.", "Nési.")
_g("d'accord", "E, ma yem", "Yi, ni jabe",
   "é ma yèm", "yi ni ja-bé",
   "E, ma yem.", "Yi, ni jabe.")
_g("attendez", "O siili", "Malembe",
   "o si-i-li", "ma-lèm-bé",
   "O siili.", "Malembe.")
_g("un instant", "Nge nlem", "Mwa pésu",
   "ngé n-lèm", "mwa pé-sou",
   "Nge nlem.", "Mwa pésu.")
_g("répétez", "O kobo nge fe", "Wu vose susu",
   "o ko-bo ngé fé", "wou vo-sé sou-sou",
   "O kobo nge fe.", "Wu vose susu.")
_g("plus lentement", "O kobo nge nlem", "Malembe",
   "o ko-bo ngé n-lèm", "ma-lèm-bé",
   "O kobo nge nlem.", "Malembe.")
_g("plus fort", "O kobo nge abui", "Wu vose pwèle",
   "o ko-bo ngé a-bwi", "wou vo-sé pwè-lé",
   "O kobo nge abui.", "Wu vose pwèle.")
_g("je n'ai pas compris", "Ma se yem abo", "Ngé ni jabe",
   "ma sé yèm a-bo", "n-gé ni ja-bé",
   "Ma se yem abo.", "Ngé ni jabe.")
_g("ce n'est pas ça", "E se abo", "Nési, ngé yine yi",
   "é sé a-bo", "né-si n-gé yi-né yi",
   "E se abo.", "Nési, ngé yine yi.")
_g("oui c'est ça", "E, e ne abo", "Yi, yine yi",
   "é é né a-bo", "yi yi-né yi",
   "E, e ne abo.", "Yi, yine yi.")
_g("c'est tout", "E ne dzam otsu", "Yine yotsu",
   "é né dzam o-tsu", "yi-né yo-tsu",
   "E ne dzam otsu.", "Yine yotsu.")
_g("j'ai une autre question", "Ma bele misili affe", "Ni ne yi vonde susu",
   "ma bé-lé mi-si-li a-ffé", "ni né yi von-dé sou-sou",
   "Ma bele misili affe.", "Ni ne yi vonde susu.")
_g("qui es-tu", "O ne za?", "A gune ni?",
   "o né za", "a gou-né ni",
   "O ne za?", "A gune ni?")
_g("c'est qui Ayem", "Ayem e ne za?", "Ayem a gune ni?",
   "A-yème é né za", "A-yème a gou-né ni",
   "Ayem e ne za?", "Ayem a gune ni?")
_g("comment tu t'appelles", "Dzin dsô e ne za?", "Dina dyaku ani?",
   "dzin dso é né za", "di-na dya-kou a-ni",
   "Dzin dsô e ne za?", "Dina dyaku ani?")
_g("que peux-tu faire", "O ne yiane dzam ve?", "Yi wi vagi?",
   "o né yia-né dzam vé", "yi wi va-ghi",
   "O ne yiane dzam ve?", "Yi wi vagi?")
_g("au revoir", "O ke mbia", "Kanguali",
   "o ké m-bia", "kan-gou-a-li",
   "O ke mbia.", "Kanguali.")
_g("à bientôt", "Nge nlem fe", "Kanguali, mwa pésu",
   "ngé n-lèm fé", "kan-gou-a-li mwa pé-sou",
   "Nge nlem fe.", "Kanguali, mwa pésu.")
_g("bonne journée", "Ngon e ve mbia", "Nyangu yi boti",
   "n-gon é vé m-bia", "nyan-gou yi bo-ti",
   "Ngon e ve mbia.", "Nyangu yi boti.")
_g("excusez-moi", "Ma sili ndôh", "Pégi diboti",
   "ma si-li n-doh", "pé-ghi di-bo-ti",
   "Ma sili ndôh.", "Pégi diboti.")
_g("je voudrais de l'aide", "Ma koumou ve mvôh", "Ni rondi u wamuse",
   "ma kou-mou vé m-voh", "ni ron-di ou wa-mou-sé",
   "Ma koumou ve mvôh.", "Ni rondi u wamuse.")
_g("pouvez-vous m'aider", "O ne ve me mvôh?", "Wu ne wamuse nge?",
   "o né vé mé m-voh", "wou né wa-mou-sé ngé",
   "O ne ve me mvôh?", "Wu ne wamuse nge?")
_g("je confirme", "Ma yem, ma ve", "Yi, ni singe",
   "ma yèm ma vé", "yi ni sin-ghé",
   "Ma yem, ma ve.", "Yi, ni singe.")
_g("j'annule", "Ma se ve", "Nési, ni gé singe",
   "ma sé vé", "né-si ni ghé sin-ghé",
   "Ma se ve.", "Nési, ni gé singe.")
_g("je souhaite", "Ma nsua", "Ni rondi",
   "ma n-sou-a", "ni ron-di",
   "Ma nsua.", "Ni rondi.")
_g("pouvez-vous", "O ne…?", "Wu ne…?",
   "o né", "wou né",
   "O ne yalan?", "Wu ne wamuse?")
_g("comment", "Nge ve?", "Tsié?",
   "ngé vé", "tsi-é",
   "Nge ve?", "Tsié?")
_g("pourquoi", "Abo ve?", "Adi?",
   "a-bo vé", "a-di",
   "Abo ve?", "Adi?")
_g("combien", "Abele ve?", "Kwé?",
   "a-bé-lé vé", "kwé",
   "Abele ve?", "Kwé?")
_g("où", "Vé?", "Avé?",
   "vé", "a-vé",
   "Vé?", "Avé?")
_g("quand", "Nge ve?", "Avo?",
   "ngé vé", "a-vo",
   "Nge ve?", "Avo?")
_g("qu'est-ce que c'est", "E ne za?", "Yine yi?",
   "é né za", "yi-né yi",
   "E ne za?", "Yine yi?")
_g("comment ça marche", "E ne nge ve?", "Tsié yine yi?",
   "é né ngé vé", "tsi-é yi-né yi",
   "E ne nge ve?", "Tsié yine yi?")
_g("c'est bon", "E ne mbia", "Yine yi boti",
   "é né m-bia", "yi-né yi bo-ti",
   "E ne mbia.", "Yine yi boti.")
_g("ce n'est pas bon", "E se mbia", "Nési, ngé yi boti",
   "é sé m-bia", "né-si n-gé yi bo-ti",
   "E se mbia.", "Nési, ngé yi boti.")
_g("encore", "Nge fe", "Susu",
   "ngé fé", "sou-sou",
   "Nge fe.", "Susu.")
_g("recommencez", "O tôle nge osu", "Wu vose susu",
   "o tô-lé ngé o-sou", "wou vo-sé sou-sou",
   "O tôle nge osu.", "Wu vose susu.")
_g("arrêtez", "O si", "Kanguali",
   "o si", "kan-gou-a-li",
   "O si.", "Kanguali.")
_g("continuez", "O ke nge", "Wu vose susu",
   "o ké ngé", "wou vo-sé sou-sou",
   "O ke nge.", "Wu vose susu.")
_g("écoutez", "O yôh", "Wu gulu",
   "o yoh", "wou gou-lou",
   "O yôh.", "Wu gulu.")
_g("expliquez-moi", "O yalan me", "Wu vonde nge",
   "o ya-lan mé", "wou von-dé ngé",
   "O yalan me.", "Wu vonde nge.")
_g("j'ai un problème", "Ma bele souci", "Ni ne yi susu yi gé boti",
   "ma bé-lé sou-si", "ni né yi sou-sou yi ghé bo-ti",
   "Ma bele souci.", "Ni ne yi susu yi gé boti.")
_g("ça ne marche pas", "E se ke", "Ngé yine yi",
   "é sé ké", "n-gé yi-né yi",
   "E se ke.", "Ngé yine yi.")
_g("réessayez", "O ke nge fe", "Wu vose susu",
   "o ké ngé fé", "wou vo-sé sou-sou",
   "O ke nge fe.", "Wu vose susu.")
_g("plus tard", "Nge nlem", "Ô nzime",
   "ngé n-lèm", "o n-zi-mé",
   "Nge nlem.", "Ô nzime.")
_g("maintenant", "Nge eni", "Na nangu",
   "ngé é-ni", "na nan-gou",
   "Nge eni.", "Na nangu.")
_g("aujourd'hui", "Ngon eni", "Na muni",
   "n-gon é-ni", "na mou-ni",
   "Ngon eni.", "Na muni.")
_g("pas encore", "E se nge", "Nési mwa pésu",
   "é sé ngé", "né-si mwa pé-sou",
   "E se nge.", "Nési mwa pésu.")
_g("déjà", "E ne nge", "Yi na nangu",
   "é né ngé", "yi na nan-gou",
   "E ne nge.", "Yi na nangu.")
_g("peut-être", "Nge to", "Mwa pésu",
   "ngé to", "mwa pé-sou",
   "Nge to.", "Mwa pésu.")
_g("je ne suis pas sûr", "Ma se yem nge mbia", "Ngé ni jabe mfwimbe",
   "ma sé yèm ngé m-bia", "n-gé ni ja-bé m-fwim-bé",
   "Ma se yem nge mbia.", "Ngé ni jabe mfwimbe.")
_g("c'est clair", "Ma yem", "Yi ni jabe",
   "ma yèm", "yi ni ja-bé",
   "Ma yem.", "Yi ni jabe.")
_g("d'accord merci", "E, akiba", "Yi, matondu",
   "é a-ki-ba", "yi ma-ton-dou",
   "E, akiba.", "Yi, matondu.")
_g("non merci", "Ee, akiba", "Nési, diboti",
   "é-é a-ki-ba", "né-si di-bo-ti",
   "Ee, akiba.", "Nési, diboti.")
_g("oui s'il vous plaît", "E, o ve mvôh", "Yi, pégi",
   "é o vé m-voh", "yi pé-ghi",
   "E, o ve mvôh.", "Yi, pégi.")
_g("c'est tout merci", "E ne otsu, akiba", "Yine yotsu, diboti",
   "é né o-tsu a-ki-ba", "yi-né yo-tsu di-bo-ti",
   "E ne otsu, akiba.", "Yine yotsu, diboti.")
_g("allô", "Mbolo", "Mbolu",
   "m-bo-lo", "m-bo-lou",
   "Mbolo, o yôh me?", "Mbolu, wu gulu nge?")
_g("je vous écoute", "Ma yôh wa", "Ni gulu ndé",
   "ma yoh wa", "ni gou-lou n-dé",
   "Ma yôh wa.", "Ni gulu ndé.")
_g("de rien", "E se dzam", "Ménu ngane",
   "é sé dzam", "mé-nou n-ga-né",
   "E se dzam.", "Ménu ngane.")
_g("je suis désolé", "Ma sili ndôh", "Ni ne diboti",
   "ma si-li n-doh", "ni né di-bo-ti",
   "Ma sili ndôh.", "Ni ne diboti.")
_g("ce n'est pas grave", "E se souci", "Ménu ngane",
   "é sé sou-si", "mé-nou n-ga-né",
   "E se souci.", "Ménu ngane.")
_g("parlez en fang", "O kobo fang", "Wu vose fang",
   "o ko-bo fang", "wou vo-sé fang",
   "O kobo fang.", "Wu vose fang.")
_g("parlez en yipunu", "O kobo yipunu", "Wu vose yipunu",
   "o ko-bo yi-pou-nou", "wou vo-sé yi-pou-nou",
   "O kobo yipunu.", "Wu vose yipunu.")
_g("parlez en français", "O kobo foulassi", "Wu vose foulassi",
   "o ko-bo fou-la-ssi", "wou vo-sé fou-la-ssi",
   "O kobo foulassi.", "Wu vose foulassi.")
_g("je parle fang", "Ma kobo fang", "Ni vosi fang",
   "ma ko-bo fang", "ni vo-si fang",
   "Ma kobo fang.", "Ni vosi fang.")
_g("je parle punu", "Ma kobo yipunu", "Ni vosi yipunu",
   "ma ko-bo yi-pou-nou", "ni vo-si yi-pou-nou",
   "Ma kobo yipunu.", "Ni vosi yipunu.")
_g("je ne parle pas bien français", "Ma se kobo foulassi nge mbia",
   "Ngé ni vosi foulassi pwèle",
   "ma sé ko-bo fou-la-ssi ngé m-bia", "n-gé ni vo-si fou-la-ssi pwè-lé",
   "Ma se kobo foulassi nge mbia.", "Ngé ni vosi foulassi pwèle.")
_g("pour moi", "A me", "Nge",
   "a mé", "ngé",
   "A me.", "Nge.")
_g("pour quelqu'un d'autre", "A mote affe", "Na mutu susu",
   "a mo-té a-ffé", "na mou-tou sou-sou",
   "A mote affe.", "Na mutu susu.")
_g("ma mère", "Nya wom", "Mame wami",
   "nya wom", "ma-mé wa-mi",
   "Nya wom.", "Mame wami.")
_g("mon père", "Esa wom", "Tate wami",
   "é-sa wom", "ta-té wa-mi",
   "Esa wom.", "Tate wami.")
_g("mes parents", "Bot bera wom", "Tate na mame",
   "bot bé-ra wom", "ta-té na ma-mé",
   "Bot bera wom.", "Tate na mame.")
_g("on arrête là", "Bi si eni", "Kanguali na nangu",
   "bi si é-ni", "kan-gou-a-li na nan-gou",
   "Bi si eni.", "Kanguali na nangu.")
_g("vous m'entendez", "O yôh me?", "Wu gulu nge?",
   "o yoh mé", "wou gou-lou ngé",
   "O yôh me?", "Wu gulu nge?")
_g("c'est trop rapide", "O kobo nge abui", "Wu vose pwèle",
   "o ko-bo ngé a-bwi", "wou vo-sé pwè-lé",
   "O kobo nge abui.", "Wu vose pwèle.")
_g("bienvenue", "Mbolo, o so mbia", "Samba",
   "m-bo-lo o so m-bia", "sam-ba",
   "Mbolo, o so mbia.", "Samba.")
_g("avec plaisir", "Ma ve nge mbia", "Yi, ni boti",
   "ma vé ngé m-bia", "yi ni bo-ti",
   "Ma ve nge mbia.", "Yi, ni boti.")
_g("je vous remercie", "Akiba abui", "Diboti di néni",
   "a-ki-ba a-bwi", "di-bo-ti di né-ni",
   "Akiba abui.", "Diboti di néni.")
_g("à tout à l'heure", "Nge nlem fe", "Kanguali mwa pésu",
   "ngé n-lèm fé", "kan-gou-a-li mwa pé-sou",
   "Nge nlem fe.", "Kanguali mwa pésu.")
_g("très bien", "Mbia abui", "Yi boti pwèle",
   "m-bia a-bwi", "yi bo-ti pwè-lé",
   "Mbia abui.", "Yi boti pwèle.")
_g("je n'entends rien", "Ma se yôh dzam", "Ngé ni gulu",
   "ma sé yoh dzam", "n-gé ni gou-lou",
   "Ma se yôh dzam.", "Ngé ni gulu.")
_g("comment puis-je vous aider", "Ma ne ve wa mvôh nge ve?",
   "Tsié ni wamuse ndé?",
   "ma né vé wa m-voh ngé vé", "tsi-é ni wa-mou-sé n-dé",
   "Ma ne ve wa mvôh nge ve?", "Tsié ni wamuse ndé?")
_g("un conseiller va vous aider", "Conseiller a ne ve wa mvôh",
   "Mutu conseiller a wamuse ndé",
   "con-sei-lleur a né vé wa m-voh", "mou-tou con-sei-lleur a wa-mou-sé n-dé",
   "Conseiller a ne ve wa mvôh.", "Mutu conseiller a wamuse ndé.")

# Compléter les validated dont l’autre langue est vide
_g("bonjour (plusieurs)", "Mbolani", "Du ma rambuge",
   "m-bo-la-ni", "dou ma ram-bou-ghé",
   "Mbolani.", "Du ma rambuge.")
_g("merci beaucoup", "Akiba abui", "Diboti di néni",
   "a-ki-ba a-bwi", "di-bo-ti di né-ni",
   "Akiba abui.", "Diboti di néni.")
_g("j'ai compris", "Ma yem", "Yi ni jabe",
   "ma yèm", "yi ni ja-bé",
   "Ma yem.", "Yi ni jabe.")
_g("je ne sais pas", "Ma kobo foulassi", "Ngé ni jabe",
   "ma ko-bo fou-la-ssi", "n-gé ni ja-bé",
   "Ma kobo foulassi.", "Ngé ni jabe.")
_g("je veux", "Ma koumou", "Ni rondi",
   "ma kou-mou", "ni ron-di",
   "Ma koumou.", "Ni rondi.")
_g("j'ai besoin", "Zi ne", "Ni ne",
   "zi né", "ni né",
   "Zi ne mvôh.", "Ni ne u wamuse.")
_g("autre chose ?", "O bele dzam à affe ?", "Yi susu?",
   "o bé-lé dzam a a-ffé", "yi sou-sou",
   "O bele dzam à affe ?", "Yi susu?")
_g("je ne comprends pas", "Ma se yem abo", "Ngé ni jabe",
   "ma sé yèm a-bo", "n-gé ni ja-bé",
   "Ma se yem abo.", "Ngé ni jabe.")
_g("clôture remerciement", "Akiba abui. O bele dzam à affe ?",
   "Diboti di néni. Yi susu?",
   "a-ki-ba a-bwi. o bé-lé dzam a a-ffé", "di-bo-ti di né-ni. yi sou-sou",
   "Akiba abui. O bele dzam à affe ?", "Diboti di néni. Yi susu?")
_g("je suis Ayem", "Ma ne Ayem", "Ni ne Ayem",
   "ma né A-yème", "ni né A-yème",
   "Ma ne Ayem.", "Ni ne Ayem.")
_g(
    "présentation Ayem",
    "Mbolo. Me ne ewoualah Ayem, ma yalan misili o bele e faah Gabon Telecom — Moov Africa. Wah yii solde Moov Money zoh mah gue ki dzama affe ?",
    "Mbolu. Ni ne Ayem, ni wamuse batu ba Gabon Telecom — Moov Africa. Yi wi rondi solde Moov Money, to yi susu?",
    "m-bo-lo. mé né é-wou-a-lah A-yème",
    "m-bo-lou. ni né A-yème, ni wa-mou-sé ba-tou",
    "Mbolo. Me ne ewoualah Ayem.",
    "Mbolu. Ni ne Ayem, ni wamuse batu.",
)
_g(
    "consigne PIN",
    "Ma se kobo code PIN gueki PUK. O ne kobo agent, fitde ye 222.",
    "Ngé ni vosi code PIN to PUK. Wu nèngile agent, to 222.",
    "ma sé ko-bo code pin ghé-ki puk",
    "n-gé ni vo-si code pin to puk. wou nèn-ghi-lé a-jent to deux deux deux",
    "Ma se kobo code PIN ai bote.",
    "Ngé ni vosi code PIN. Wu nèngile 222.",
)
_g("doucement", "O kobo nge nlem", "Malembe",
   "o ko-bo ngé n-lèm", "ma-lèm-bé",
   "O kobo nge nlem.", "Malembe.")
_g("bonjour", "Mbolo", "Mbolo", "m-bo-lo", "m-bo-lo", "Mbolo.", "Mbolo.")
_g("merci", "Akiba", "Matondu", "a-ki-ba", "ma-ton-dou", "Akiba.", "Matondu.")

# --- Métier : verbes natifs + emprunts FR (registre POC) ---
_g("compte Moov Money", "compte Moov Money", "compte Moov Money",
   "compte mouv mo-ni", "compte mouv mo-ni",
   "Ma koumou compte Moov Money.", "Ni rondi compte Moov Money.")
_g("ouvrir un compte", "O tôle compte", "U tôle compte",
   "o tô-lé compte", "ou tô-lé compte",
   "Nge ve o tôle compte Moov Money?", "Tsié wu tôle compte Moov Money?")
_g("activer un compte", "O ve compte nge e ne actif", "U singe compte",
   "o vé compte ngé é né ac-tif", "ou sin-ghé compte",
   "Nge ve o ve compte nge actif?", "Tsié wu singe compte?")
_g("compte actif", "compte actif", "compte actif",
   "compte ac-tif", "compte ac-tif",
   "Compte e ne actif?", "Compte yi actif?")
_g("SIM identifiée", "SIM identifiée", "SIM identifiée",
   "sim i-den-ti-fi-ée", "sim i-den-ti-fi-ée",
   "O bele SIM identifiée.", "Wu ne SIM identifiée.")
_g("pièce d'identité", "pièce d'identité", "pièce d'identité",
   "piè-ce di-den-ti-té", "piè-ce di-den-ti-té",
   "O bele pièce d'identité.", "Wu ne pièce d'identité.")
_g("devenir client", "O ne client Moov Money", "Wu ne client Moov Money",
   "o né cli-ent", "wou né cli-ent",
   "Ma koumou ne client.", "Ni rondi ne client.")
_g("en ligne", "ai internet", "va internet",
   "ai in-ter-net", "va in-ter-net",
   "O ne tôle compte ai internet?", "Wu tôle compte va internet?")
_g("en agence", "ai agence", "ô agence",
   "ai a-gence", "o a-gence",
   "O ne ke ai agence.", "Wu wendi ô agence.")
_g("mot de passe temporaire", "mot de passe temporaire", "mot de passe temporaire",
   "mot de passe tem-po-rai-re", "mot de passe tem-po-rai-re",
   "Ma kusi mot de passe temporaire.", "Ni ne mot de passe temporaire.")
_g("changer le code PIN", "O ve code PIN nge affe", "Wu vège code PIN susu",
   "o vé code pin ngé a-ffé", "wou vè-ghé code pin sou-sou",
   "Nge ve o ve code PIN nge affe?", "Tsié wu vège code PIN susu?")
_g("PIN oublié", "PIN oublié", "PIN oublié",
   "pin ou-bli-é", "pin ou-bli-é",
   "Ma se yem code PIN. Ma louai 222.", "Ngé ni jabe code PIN. Ni nèngile 222.")
_g("compte bloqué", "compte bloqué", "compte bloqué",
   "compte blo-qué", "compte blo-qué",
   "Compte wom e ne bloqué. Ma louai 222.", "Compte wami yi bloqué. Ni nèngile 222.")
_g("SIM bloquée", "SIM bloquée", "SIM bloquée",
   "sim blo-quée", "sim blo-quée",
   "SIM wom e ne bloquée.", "SIM wami yi bloquée.")
_g("code secret", "code secret", "code secret",
   "code se-cret", "code se-cret",
   "O se kobo code secret ai bote.", "U ya vose code secret.")
_g("solde", "solde", "solde",
   "sol-de", "sol-de",
   "Ye wa yem e solde wom?", "Yi ni ne solde wami?")
_g("consulter le solde", "O yen solde", "U labe solde",
   "o yèn sol-de", "ou la-bé sol-de",
   "Ma koumou yen solde.", "Ni rondi u labe solde.")
_g("historique", "historique", "historique",
   "i-sto-rique", "i-sto-rique",
   "Ma koumou yen historique.", "Ni rondi u labe historique.")
_g("transaction", "transaction", "transaction",
   "tran-sac-tion", "tran-sac-tion",
   "Transaction e se ke.", "Transaction ngé yine yi.")
_g("confirmation", "confirmation", "confirmation",
   "con-fir-ma-tion", "con-fir-ma-tion",
   "O yen récapitulatif, o ve confirmation.", "Wu labe récapitulatif, wu singe.")
_g("récapitulatif", "récapitulatif", "récapitulatif",
   "ré-ca-pi-tu-la-tif", "ré-ca-pi-tu-la-tif",
   "O yen récapitulatif.", "Wu labe récapitulatif.")
_g("valider", "O ve", "U singe",
   "o vé", "ou sin-ghé",
   "O ve opération.", "Wu singe opération.")
_g("annuler", "O se ve", "U gé singe",
   "o sé vé", "ou ghé sin-ghé",
   "Ma se ve transfert.", "Nési, ni gé singe transfert.")
_g("menu", "menu", "menu",
   "me-nu", "me-nu",
   "O tôle menu Moov Money.", "Wu tôle menu Moov Money.")
_g("transfert", "transfert", "transfert",
   "trans-fert", "trans-fert",
   "Ma koumou transfert.", "Ni rondi transfert.")
_g("transfert national", "transfert national", "transfert national",
   "trans-fert na-sio-nal", "trans-fert na-sio-nal",
   "Nge ve o lôme mwan ai Gabon?", "Tsié wu tinde mbongu ô Gabon?")
_g("envoyer de l'argent", "lôme mwan", "u tinde mbongu",
   "lô-mé mwan", "ou tin-dé m-bon-gou",
   "Ma koumou lôme mwan.", "Ni tindi mbongu.")
_g("bénéficiaire", "mote a kusi", "mutu a kusi",
   "mo-té a kou-si", "mou-tou a kou-si",
   "O ve numéro ya mote a kusi.", "Wu vège numéro na mutu a kusi.")
_g("numéro de téléphone", "numéro", "numéro",
   "nu-mé-ro", "nu-mé-ro",
   "O ve numéro.", "Wu vège numéro.")
_g("se tromper de numéro", "numéro e se mbia", "numéro ngé yi boti",
   "nu-mé-ro é sé m-bia", "nu-mé-ro n-gé yi bo-ti",
   "Ma ve numéro e se mbia.", "Ni vège numéro ngé yi boti.")
_g("annuler un transfert", "O se ve transfert", "U gé singe transfert",
   "o sé vé trans-fert", "ou ghé sin-ghé trans-fert",
   "Nge ve o se ve transfert?", "Tsié wu gé singe transfert?")
_g("transfert CEMAC", "transfert CEMAC", "transfert CEMAC",
   "trans-fert cé-mac", "trans-fert cé-mac",
   "Ma koumou transfert CEMAC.", "Ni rondi transfert CEMAC.")
_g("transfert international", "transfert international", "transfert international",
   "trans-fert in-ter-na-sio-nal", "trans-fert in-ter-na-sio-nal",
   "Nge ve o lôme mwan ai étranger?", "Tsié wu tinde mbongu ô étranger?")
_g("Cameroun", "Cameroun", "Cameroun",
   "ca-me-roun", "ca-me-roun",
   "Ma lôme mwan ai Cameroun.", "Ni tindi mbongu ô Cameroun.")
_g("pays", "si", "yari",
   "si", "ya-ri",
   "O ve si.", "Wu vège yari.")
_g("opérateur", "opérateur", "opérateur",
   "o-pé-ra-teur", "o-pé-ra-teur",
   "O ve opérateur.", "Wu vège opérateur.")
_g("recevoir de l'argent", "O kusi mwan", "U kusi mbongu",
   "o kou-si mwan", "ou kou-si m-bon-gou",
   "Nge ve o kusi mwan ai étranger?", "Tsié wu kusi mbongu ô étranger?")
_g("remittance", "remittance", "remittance",
   "re-mit-tance", "re-mit-tance",
   "Ma koumou remittance.", "Ni rondi remittance.")
_g("partenaire", "partenaire", "partenaire",
   "par-te-nai-re", "par-te-nai-re",
   "Be partenaire be ne za?", "Batu partenaires bani?")
_g("étranger", "étranger", "étranger",
   "é-tran-ger", "é-tran-ger",
   "Mwan e so ai étranger.", "Mbongu yi so ô étranger.")
_g("dépôt", "dépôt", "dépôt",
   "dé-pô", "dé-pô",
   "Vé o ne dépôt?", "Avé wu ne dépôt?")
_g("déposer", "O ve mwan ai agent", "U sunzile mbongu ô agent",
   "o vé mwan ai a-jent", "ou soun-zi-lé m-bon-gou o a-jent",
   "Ma koumou ve mwan ai agent.", "Ni rondi u sunzile mbongu ô agent.")
_g("agent", "agent", "agent",
   "a-jent", "a-jent",
   "Ma ke ai agent.", "Ni wendi ô agent.")
_g("code agent", "code agent", "code agent",
   "code a-jent", "code a-jent",
   "O ve code agent.", "Wu vège code agent.")
_g("retrait", "retrait", "retrait",
   "re-trait", "re-trait",
   "Ma koumou retrait.", "Ni rondi retrait.")
_g("retirer", "O kusi mwan", "U bonge mbongu",
   "o kou-si mwan", "ou bon-ghé m-bon-gou",
   "Ma koumou kusi mwan.", "Ni rondi u bonge mbongu.")
_g("retrait d'espèces", "retrait d'espèces", "retrait d'espèces",
   "re-trait d'es-pè-ces", "re-trait d'es-pè-ces",
   "Nge ve retrait d'espèces?", "Tsié retrait d'espèces?")
_g("frais", "frais", "frais",
   "frais", "frais",
   "Frais ya retrait e ne ve?", "Frais ya retrait kwé?")
_g("tarif", "tarif", "tarif",
   "ta-rif", "ta-rif",
   "Tarif ya transfert e ne ve?", "Tarif ya transfert kwé?")
_g("grille tarifaire", "grille tarifaire", "grille tarifaire",
   "grille ta-ri-fai-re", "grille ta-ri-fai-re",
   "O yen grille tarifaire ai moovmoney.ga.", "Wu labe grille tarifaire va moovmoney.ga.")
_g("gratuit", "e se kobo mwan", "ngé u fute",
   "é sé ko-bo mwan", "n-gé ou fou-té",
   "Dépôt e se kobo mwan?", "Dépôt ngé u fute?")
_g("pourcentage", "pourcentage", "pourcentage",
   "pour-cen-ta-ge", "pour-cen-ta-ge",
   "Frais e ne pourcentage.", "Frais yine pourcentage.")
_g("tranche", "tranche", "tranche",
   "tran-che", "tran-che",
   "Frais e ke nge tranche.", "Frais yi ke na tranche.")
_g("forfait tarifaire", "forfait tarifaire", "forfait tarifaire",
   "for-fait ta-ri-fai-re", "for-fait ta-ri-fai-re",
   "E ne forfait tarifaire.", "Yine forfait tarifaire.")
_g("recharge", "recharge", "recharge",
   "re-char-ge", "re-char-ge",
   "Ma koumou recharge.", "Ni rondi recharge.")
_g("crédit téléphonique", "crédit", "crédit",
   "cré-dit", "cré-dit",
   "Ma sôme crédit.", "Ni fute crédit.")
_g("acheter du crédit", "sôme crédit", "u fute crédit",
   "sô-mé cré-dit", "ou fou-té cré-dit",
   "Ma koumou sôme crédit.", "Ni rondi u fute crédit.")
_g("recharger un tiers", "sôme crédit a mote affe", "u fute crédit na mutu susu",
   "sô-mé cré-dit a mo-té a-ffé", "ou fou-té cré-dit na mou-tou sou-sou",
   "Ma sôme crédit a nya wom.", "Ni fute crédit na mame wami.")
_g("forfait", "forfait", "forfait",
   "for-fait", "for-fait",
   "Ma koumou forfait.", "Ni rondi forfait.")
_g("pass data", "Pass Data", "Pass Data",
   "pass da-ta", "pass da-ta",
   "Ma koumou Pass Data.", "Ni rondi Pass Data.")
_g("pass voix", "pass voix", "pass voix",
   "pass voix", "pass voix",
   "Ma koumou pass voix.", "Ni rondi pass voix.")
_g("internet", "internet", "internet",
   "in-ter-net", "in-ter-net",
   "Ma koumou internet.", "Ni rondi internet.")
_g("soi-même", "a me", "nge",
   "a mé", "ngé",
   "Recharge e ne a me.", "Recharge yine nge.")
_g("tiers", "mote affe", "mutu susu",
   "mo-té a-ffé", "mou-tou sou-sou",
   "E ne a mote affe.", "Yine na mutu susu.")
_g("facture", "facture", "facture",
   "fac-ture", "fac-ture",
   "Ma koumou yiane facture.", "Ni rondi u fute facture.")
_g("payer une facture", "yiane facture", "u fute facture",
   "yia-né fac-ture", "ou fou-té fac-ture",
   "Ma yiane facture SEEG.", "Ni fute facture SEEG.")
_g("unités EDAN", "unités EDAN", "unités EDAN",
   "u-ni-tés é-dan", "u-ni-tés é-dan",
   "Ma koumou unités EDAN.", "Ni rondi unités EDAN.")
_g("compteur", "compteur", "compteur",
   "comp-teur", "comp-teur",
   "Compteur e ne enregistré?", "Compteur yi enregistré?")
_g("référence", "référence", "référence",
   "ré-fé-rence", "ré-fé-rence",
   "O ve référence.", "Wu vège référence.")
_g("matricule", "matricule", "matricule",
   "ma-tri-cule", "ma-tri-cule",
   "Matricule e ne za?", "Matricule yine yi?")
_g("fibre", "fibre", "fibre",
   "fi-bre", "fi-bre",
   "Ma yiane fibre.", "Ni fute fibre.")
_g("numéro fixe", "numéro fixe", "numéro fixe",
   "nu-mé-ro fixe", "nu-mé-ro fixe",
   "O ve numéro fixe.", "Wu vège numéro fixe.")
_g("réabonnement", "réabonnement", "réabonnement",
   "ré-a-bon-ne-ment", "ré-a-bon-ne-ment",
   "Ma koumou réabonnement Canal+.", "Ni rondi réabonnement Canal+.")
_g("carte d'abonné", "carte d'abonné", "carte d'abonné",
   "carte da-bo-né", "carte da-bo-né",
   "O yen numéro ya carte.", "Wu labe numéro ya carte.")
_g("frais de dossier", "frais de dossier", "frais de dossier",
   "frais de dos-sier", "frais de dos-sier",
   "Ma yiane frais de dossier Campus France.", "Ni fute frais de dossier Campus France.")
_g("numéro de dossier", "numéro de dossier", "numéro de dossier",
   "nu-mé-ro de dos-sier", "nu-mé-ro de dos-sier",
   "O ve numéro de dossier.", "Wu vège numéro de dossier.")
_g("paiement", "paiement", "paiement",
   "pai-e-ment", "pai-e-ment",
   "Ma koumou paiement.", "Ni rondi paiement.")
_g("paiement en ligne", "paiement ai internet", "paiement va internet",
   "pai-e-ment ai in-ter-net", "pai-e-ment va in-ter-net",
   "Nge ve paiement ai internet?", "Tsié paiement va internet?")
_g("payer un marchand", "yiane marchand", "u fute marchand",
   "yia-né mar-chand", "ou fou-té mar-chand",
   "Ma yiane marchand.", "Ni fute marchand.")
_g("code marchand", "code marchand", "code marchand",
   "code mar-chand", "code mar-chand",
   "O ve code marchand.", "Wu vège code marchand.")
_g("paiement refusé", "paiement refusé", "paiement refusé",
   "pai-e-ment re-fu-sé", "pai-e-ment re-fu-sé",
   "Paiement wom e ne refusé.", "Paiement wami yi refusé.")
_g("solde insuffisant", "solde e se abele", "solde ngé pwèle",
   "sol-de é sé a-bé-lé", "sol-de n-gé pwè-lé",
   "Solde e se abele.", "Solde ngé pwèle.")
_g("site marchand", "site marchand", "site marchand",
   "site mar-chand", "site mar-chand",
   "Site marchand e ne partenaire.", "Site marchand yine partenaire.")
_g("demande de confirmation", "demande de confirmation", "demande de confirmation",
   "de-mande de con-fir-ma-tion", "de-mande de con-fir-ma-tion",
   "O kusi demande de confirmation.", "Wu kusi demande de confirmation.")
_g("relier un compte", "O ve compte UBA nge Moov Money", "U singe compte UBA na Moov Money",
   "o vé compte U B A ngé mouv mo-ni", "ou sin-ghé compte U B A na mouv mo-ni",
   "Ma koumou ve compte UBA.", "Ni rondi u singe compte UBA.")
_g("transfert vers Moov Money", "lôme mwan ai Moov Money", "u tinde mbongu ô Moov Money",
   "lô-mé mwan ai mouv mo-ni", "ou tin-dé m-bon-gou o mouv mo-ni",
   "Ma lôme mwan ai Moov Money ai UBA.", "Ni tindi mbongu ô Moov Money na UBA.")
_g("transfert vers UBA", "lôme mwan ai UBA", "u tinde mbongu ô UBA",
   "lô-mé mwan ai U B A", "ou tin-dé m-bon-gou o U B A",
   "Ma lôme mwan ai UBA.", "Ni tindi mbongu ô UBA.")
_g("solde UBA", "solde UBA", "solde UBA",
   "sol-de U B A", "sol-de U B A",
   "Solde UBA e ne ve?", "Solde UBA kwé?")
_g("carte Visa Moov Money", "carte Visa Moov Money", "carte Visa Moov Money",
   "carte vi-za mouv mo-ni", "carte vi-za mouv mo-ni",
   "Carte Visa e ne nge ve?", "Tsié carte Visa?")
_g("recharger la carte", "O ve mwan ai carte Visa", "U vège mbongu ô carte Visa",
   "o vé mwan ai carte vi-za", "ou vè-ghé m-bon-gou o carte vi-za",
   "Ma ve mwan ai carte Visa.", "Ni vège mbongu ô carte Visa.")
_g("retrait sans carte", "retrait sans carte ai BGFI", "retrait sans carte ô BGFI",
   "re-trait sans carte ai B G F I", "re-trait sans carte o B G F I",
   "Ma koumou retrait sans carte ai BGFI.", "Ni rondi retrait sans carte ô BGFI.")
_g("marchand", "marchand", "marchand",
   "mar-chand", "mar-chand",
   "Ma koumou ne marchand.", "Ni rondi ne marchand.")
_g("devenir marchand", "O ne marchand", "Wu ne marchand",
   "o né mar-chand", "wou né mar-chand",
   "Nge ve o ne marchand?", "Tsié wu ne marchand?")
_g("intégrer Moov Money", "O ve Moov Money ai site", "U singe Moov Money va site",
   "o vé mouv mo-ni ai site", "ou sin-ghé mouv mo-ni va site",
   "Ma koumou ve Moov Money ai site.", "Ni rondi u singe Moov Money va site.")
_g("revendeur", "revendeur", "revendeur",
   "re-ven-deur", "re-ven-deur",
   "Nge ve o ne revendeur?", "Tsié wu ne revendeur?")
_g("approvisionnement", "approvisionnement", "approvisionnement",
   "ap-pro-vi-sion-ne-ment", "ap-pro-vi-sion-ne-ment",
   "Nge ve UV ai BGFI?", "Tsié UV ô BGFI?")
_g("point de vente", "sôpe / revendeur", "ndagu ya revendeur",
   "sô-pé", "n-da-gou ya re-ven-deur",
   "Revendeur e ne vé nge vouale?", "Revendeur avé nge vouale?")
_g("boutique", "sôpe", "ndagu",
   "sô-pé", "n-da-gou",
   "Ma ke ai sôpe.", "Ni wendi ô ndagu.")
_g("agence commerciale", "agence", "agence",
   "a-gence", "a-gence",
   "Agence e ne vé ai Libreville?", "Agence avé ô Libreville?")
_g("Libreville", "Libreville", "Libreville",
   "li-bre-ville", "li-bre-ville",
   "Ma so Libreville.", "Ni so Libreville.")
_g("bordereau de versement", "bordereau de versement", "bordereau de versement",
   "bor-de-reau de ver-se-ment", "bor-de-reau de ver-se-ment",
   "O ve bordereau de versement.", "Wu vège bordereau de versement.")
_g("plafond", "plafond", "plafond",
   "pla-fond", "pla-fond",
   "Plafond ya compte e ne ve?", "Plafond ya compte kwé?")
_g("montant", "montant", "montant",
   "mon-tant", "mon-tant",
   "O ve montant.", "Wu vège montant.")
_g("montant maximal", "montant maximal", "montant maximal",
   "mon-tant ma-xi-mal", "mon-tant ma-xi-mal",
   "Montant maximal e ne ve?", "Montant maximal kwé?")
_g("saisir", "O ve", "U vège",
   "o vé", "ou vè-ghé",
   "O ve montant.", "Wu vège montant.")
_g("sélectionner", "O ve", "U vège",
   "o vé", "ou vè-ghé",
   "O ve pass.", "Wu vège pass.")
_g("ouvrir le menu", "O tôle menu", "U tôle menu",
   "o tô-lé me-nu", "ou tô-lé me-nu",
   "O tôle menu Moov Money.", "Wu tôle menu Moov Money.")
_g("application", "application", "application",
   "ap-pli-ca-tion", "ap-pli-ca-tion",
   "O tôle application Moov Money.", "Wu tôle application Moov Money.")
_g("téléphone Moov", "nkôh ntangane Moov", "téléphone Moov",
   "n-koh n-tan-ga-né mouv", "té-lé-phone mouv",
   "O louai e nkôh ntangane Moov.", "Wu nèngile va téléphone Moov.")
_g("conseiller", "conseiller", "conseiller",
   "con-sei-lleur", "con-sei-lleur",
   "Ma koumou kobo conseiller.", "Ni rondi u vose conseiller.")
_g("service client", "service client", "service client",
   "ser-vice cli-ent", "ser-vice cli-ent",
   "O louai service client 222.", "Wu nèngile service client 222.")
_g("ticket", "ticket", "ticket",
   "ti-cket", "ti-cket",
   "Bi tôle ticket.", "Tu tôle ticket.")
_g("réclamation", "réclamation", "réclamation",
   "ré-cla-ma-tion", "ré-cla-ma-tion",
   "Ma koumou réclamation.", "Ni rondi réclamation.")
_g("escalade", "escalade", "escalade",
   "es-ca-lade", "es-ca-lade",
   "Bi ve escalade a conseiller.", "Tu vège escalade na conseiller.")
_g("parler à un agent", "kobo agent", "u vose agent",
   "ko-bo a-jent", "ou vo-sé a-jent",
   "Ma koumou kobo agent.", "Ni rondi u vose agent.")
_g("assistance", "mvôh", "u wamuse",
   "m-voh", "ou wa-mou-sé",
   "Ma koumou mvôh.", "Ni rondi u wamuse.")
_g("composez", "O louai", "Wu nèngile",
   "o lou-aï", "wou nèn-ghi-lé",
   "O louai deux deux deux.", "Wu nèngile deux deux deux.")
_g("appelez", "allouai", "u nèngile",
   "a-lou-aï", "ou nèn-ghi-lé",
   "Allouai service client.", "Wu nèngile service client.")


def practical_to_ipa(practical: str) -> str:
    """Approximation IPA depuis la césure practical (draft).

    Pas de nasales FR (an/on) : elles déforment le yipunu (ma-ton-dou ≠ tɔ̃).
    """
    if not (practical or "").strip():
        return ""
    s = practical.strip().lower()
    reps = [
        ("wou", "wu"),
        ("ghi", "ɡi"),
        ("ghé", "ɡe"),
        ("gué", "ɡe"),
        ("gui", "ɡi"),
        ("ngé", "ŋe"),
        ("n-gé", "ŋe"),
        ("gn", "ɲ"),
        ("ch", "ʃ"),
        ("ou", "u"),
        ("aï", "aj"),
        ("è", "ɛ"),
        ("é", "e"),
        ("ê", "ɛ"),
        ("ë", "ə"),
        ("à", "a"),
        ("â", "a"),
        ("ù", "u"),
        ("û", "u"),
        ("ô", "o"),
        ("î", "i"),
        ("ç", "s"),
    ]
    for a, b in reps:
        s = s.replace(a, b)
    s = s.replace("-", ".")
    s = re.sub(r"\s+", " ", s)
    return s


def apply_glossary(rows: list[dict[str, str]]) -> None:
    """Remplit fang/punu/pron/exemples vides. Ne touche pas aux formes déjà validées."""
    for r in rows:
        g = GLOSS.get(r.get("lemma_fr") or "")
        if not g:
            continue
        filled = False
        if not (r.get("fang_ntumu") or "").strip() and g["fang"]:
            r["fang_ntumu"] = g["fang"]
            r["pron_fang_practical"] = g["pf"]
            filled = True
        elif not (r.get("pron_fang_practical") or "").strip() and r.get("fang_ntumu"):
            r["pron_fang_practical"] = g["pf"]
        if not (r.get("punu_ngounie") or "").strip() and g["punu"]:
            r["punu_ngounie"] = g["punu"]
            r["pron_punu_practical"] = g["pp"]
            filled = True
        elif not (r.get("pron_punu_practical") or "").strip() and r.get("punu_ngounie"):
            r["pron_punu_practical"] = g["pp"]
        if g.get("ex_fang"):
            r["example_fang_ntumu"] = g["ex_fang"]
        if g.get("ex_punu"):
            r["example_punu_ngounie"] = g["ex_punu"]
        if r.get("status") == "to_translate" and filled:
            r["status"] = "draft"
        if r.get("status") == "validated" and filled:
            # L’autre langue vient d’être proposée : on le note sans rétrograder le fang validé.
            r["source"] = (r.get("source") or "") + "|draft_other_lang"

    for r in rows:
        r["pron_fang_ipa"] = practical_to_ipa(r.get("pron_fang_practical") or "")
        r["pron_punu_ipa"] = practical_to_ipa(r.get("pron_punu_practical") or "")
        if r.get("keep_fr_in_speech") == "true":
            r["example_fang_ntumu"] = r.get("example_fang_ntumu") or r.get("example_fr") or ""
            r["example_punu_ngounie"] = r.get("example_punu_ngounie") or r.get("example_fr") or ""


FAQ_FIELDS = [
    "faq_id",
    "source_faq_id",
    "intent_ids",
    "lexicon_ids",
    "category",
    "question_fr",
    "answer_fr",
    "question_fang_ntumu",
    "answer_fang_ntumu",
    "question_punu_ngounie",
    "answer_punu_ngounie",
    "pron_fang_practical",
    "pron_fang_ipa",
    "pron_punu_practical",
    "pron_punu_ipa",
    "status",
    "source_url",
    "audio_id",
]


def _faq(
    qid: str,
    src: str,
    intents: str,
    lex: str,
    cat: str,
    qfr: str,
    afr: str,
    qfang: str,
    afang: str,
    qpunu: str,
    apunu: str,
    pf: str,
    pp: str,
    url: str,
    status: str = "draft",
) -> dict[str, str]:
    return {
        "faq_id": qid,
        "source_faq_id": src,
        "intent_ids": intents,
        "lexicon_ids": lex,
        "category": cat,
        "question_fr": qfr,
        "answer_fr": afr,
        "question_fang_ntumu": qfang,
        "answer_fang_ntumu": afang,
        "question_punu_ngounie": qpunu,
        "answer_punu_ngounie": apunu,
        "pron_fang_practical": pf,
        "pron_fang_ipa": practical_to_ipa(pf),
        "pron_punu_practical": pp,
        "pron_punu_ipa": practical_to_ipa(pp),
        "status": status,
        "source_url": url,
        "audio_id": "",
    }


def build_faq_rows() -> list[dict[str, str]]:
    """FAQ FR + fang/punu alignées sur les intents officiels (tarifs = grille publique, pas d’invention)."""
    u = "https://moovmoney.ga/"
    rows = [
        _faq("FQ-001", "seed", "I001", "MM-001|MM-051|MM-052", "Compte",
             "Qu’est-ce que Moov Money ?",
             "Moov Money est le Mobile Money de Moov Africa Gabon Telecom : envoyer de l’argent, acheter du crédit, payer des factures, activer des forfaits. Accès : *555# ou l’application. Ne partagez jamais votre code PIN.",
             "Moov Money e ne za?",
             "Moov Money e ne Mobile Money ya Moov Africa Gabon Telecom. O ne lôme mwan, o sôme crédit, o yiane factures, o some forfait. Accès : *555# to application Moov Money. O se kobo PIN ai bote.",
             "Yine yi Moov Money?",
             "Moov Money yine Mobile Money ya Moov Africa Gabon Telecom. Wu tinde mbongu, wu fute crédit, wu fute factures, wu singe forfait. *555# to application. U ya vose code PIN.",
             "mouv mo-ni é né za", "yi-né yi mouv mo-ni", u + "devenir-client/"),
        _faq("FQ-002", "Q012", "I001", "MM-052|MM-057", "Compte",
             "Comment ouvrir un compte Moov Money ?",
             "En agence, chez un revendeur agréé, ou en ligne si votre SIM Moov est identifiée à votre nom.",
             "Nge ve o tôle compte Moov Money?",
             "O ke ai agence to ai revendeur, to ai internet nge SIM Moov e ne identifiée a dzin dsô.",
             "Tsié wu tôle compte Moov Money?",
             "Wu wendi ô agence to ô revendeur, to va internet nge SIM Moov yi identifiée.",
             "ngé vé o tô-lé compte mouv mo-ni", "tsi-é wou tô-lé compte mouv mo-ni",
             u + "devenir-client/"),
        _faq("FQ-003", "Q011", "I002|I003", "MM-053|MM-061", "Sécurité",
             "Comment activer mon compte et changer le mot de passe temporaire ?",
             "Composez *555# et utilisez la fonction de changement de mot de passe. Ne communiquez jamais le code PIN à l’assistant.",
             "Nge ve o ve compte nge actif?",
             "O louai *555#. O ve mot de passe nge affe. O se kobo code PIN ai Ayem to ai bote.",
             "Tsié wu singe compte?",
             "Wu nèngile *555#. Wu vège mot de passe susu. U ya vose code PIN na Ayem.",
             "ngé vé o vé compte ngé ac-tif", "tsi-é wou sin-ghé compte",
             u + "devenir-client/"),
        _faq("FQ-004", "Q014", "I004", "MM-075|MM-077", "Transfert",
             "Comment envoyer de l’argent au Gabon ?",
             "Menu Transfert via *555# ou l’application : numéro du bénéficiaire, montant, puis confirmation avec le code PIN sur le téléphone — jamais dans le chat.",
             "Nge ve o lôme mwan ai Gabon?",
             "O tôle Transfert ai *555# to application. O ve numéro, montant. O ve confirmation na code PIN ai nkôh — o se kobo PIN ai chat.",
             "Tsié wu tinde mbongu ô Gabon?",
             "Wu tôle Transfert va *555# to application. Wu vège numéro, montant. Wu singe na code PIN va téléphone — u ya vose PIN va chat.",
             "ngé vé o lô-mé mwan ai ga-bon", "tsi-é wou tin-dé m-bon-gou o ga-bon",
             u + "services/transfert-national/"),
        _faq("FQ-005", "Q015", "I004|I040", "MM-154", "Plafonds",
             "Quel est le montant maximal d’un transfert ?",
             "La grille publique indique 1 000 000 FCFA par opération.",
             "Montant maximal ya transfert e ne ve?",
             "Grille publique e kobo 1 000 000 FCFA nge opération.",
             "Montant maximal ya transfert kwé?",
             "Grille publique e kobo 1 000 000 FCFA na opération.",
             "mon-tant ma-xi-mal ya trans-fert é né vé",
             "mon-tant ma-xi-mal ya trans-fert kwé",
             u + "services/transfert-national/"),
        _faq("FQ-006", "I006", "I006", "MM-080|MM-081", "Réclamation",
             "Je me suis trompé de numéro, puis-je annuler le transfert ?",
             "Expliquez la situation : procédure d’annulation ou escalade selon les règles publiées. Un conseiller peut prendre le relais (222).",
             "Ma ve numéro e se mbia. Ma ne se ve transfert?",
             "O yalan. Bi ne ke annulation to escalade. O louai 222 to o kobo agent.",
             "Ni vège numéro ngé yi boti. Ni gé singe transfert?",
             "Wu vonde. Tu ke annulation to escalade. Wu nèngile 222 to wu vose agent.",
             "ma vé nu-mé-ro é sé m-bia", "ni vè-ghé nu-mé-ro n-gé yi bo-ti",
             u + "grille-tarifaire-client/"),
        _faq("FQ-007", "Q016", "I007", "MM-091|MM-092", "Dépôt",
             "Le dépôt d’argent est-il payant ?",
             "Non, la grille tarifaire publique l’annonce gratuit.",
             "Dépôt e ne kobo mwan?",
             "Ee. Grille tarifaire e kobo : dépôt e se kobo mwan.",
             "Dépôt wu fute?",
             "Nési. Grille tarifaire : dépôt ngé u fute.",
             "dé-pô é né ko-bo mwan", "dé-pô wou fou-té",
             u + "services/depot/"),
        _faq("FQ-008", "Q017", "I008|I009", "MM-095|MM-098", "Retrait",
             "Combien coûte un retrait ?",
             "Selon la grille publique : 3 % jusqu’à 160 000 FCFA, puis 5 000 FCFA par tranche publiée jusqu’à 500 000 FCFA.",
             "Frais ya retrait e ne ve?",
             "Nge grille publique : 3 pourcent nge 160 000 FCFA, to 5 000 FCFA nge tranche nge 500 000 FCFA.",
             "Frais ya retrait kwé?",
             "Na grille publique : 3 pourcent nge 160 000 FCFA, to 5 000 FCFA na tranche nge 500 000 FCFA.",
             "frais ya re-trait é né vé", "frais ya re-trait kwé",
             u + "grille-tarifaire-client/"),
        _faq("FQ-009", "Q018", "I008", "MM-095|MM-154", "Retrait",
             "Quel est le retrait maximal par opération ?",
             "500 000 FCFA selon la grille publique.",
             "Retrait maximal e ne ve?",
             "500 000 FCFA nge grille publique.",
             "Retrait maximal kwé?",
             "500 000 FCFA na grille publique.",
             "re-trait ma-xi-mal é né vé", "re-trait ma-xi-mal kwé",
             u + "grille-tarifaire-client/"),
        _faq("FQ-010", "Q019", "I010|I011", "MM-105|MM-108", "Télécom",
             "Puis-je recharger un autre numéro ?",
             "Oui, le parcours permet de choisir son numéro ou celui d’un tiers.",
             "Ma ne sôme crédit a mote affe?",
             "E. O ve numéro wôh to numéro ya mote affe.",
             "Ni fute crédit na mutu susu?",
             "Yi. Wu vège numéro waku to numéro ya mutu susu.",
             "ma né sô-mé cré-dit a mo-té a-ffé", "ni fou-té cré-dit na mou-tou sou-sou",
             u + "services/recharges/"),
        _faq("FQ-011", "Q020", "I012|I013", "MM-109|MM-025", "Télécom",
             "Quel code permet d’acheter un forfait ?",
             "*555*4#, l’application MyMoov ou l’e-catalogue.",
             "Code ya sôme forfait e ne za?",
             "O louai *555*4#, to application MyMoov, to e-catalogue.",
             "Code ya u fute forfait yine yi?",
             "Wu nèngile *555*4#, to application MyMoov, to e-catalogue.",
             "code ya sô-mé for-fait é né za", "code ya ou fou-té for-fait yi-né yi",
             u + "services/achat-de-forfait/"),
        _faq("FQ-012", "seed", "I012", "MM-110", "Télécom",
             "Comment activer un Pass Data ?",
             "Composez *555*4# ou ouvrez l’application Moov Money. Vérifiez le solde. Ne partagez jamais le PIN. Aide : 222.",
             "Nge ve o sôme Pass Data?",
             "O ne sôme Pass Data : ya *555*4# e nkôh ntangane Moov, e application Moov Money. O ne yen solde. O se kobo PIN ai bote. Louai ye 222.",
             "Tsié wu singe Pass Data?",
             "Wu fute Pass Data va *555*4# to application Moov Money. Wu labe solde. U ya vose PIN. Wu nèngile 222.",
             "ngé vé o sô-mé pass da-ta", "tsi-é wou sin-ghé pass da-ta",
             "https://www.moov-africa.ga"),
        _faq("FQ-013", "Q024", "I014|I015", "MM-014|MM-015|MM-116", "Factures",
             "Puis-je payer la SEEG avec Moov Money ?",
             "Oui, via *555*6# ou l’application.",
             "Ma ne yiane SEEG na Moov Money?",
             "E. O louai *555*6# to application.",
             "Ni fute SEEG na Moov Money?",
             "Yi. Wu nèngile *555*6# to application.",
             "ma né yia-né sèg na mouv mo-ni", "ni fou-té sèg na mouv mo-ni",
             u + "services/paiement-seeg-et-edan/"),
        _faq("FQ-014", "Q025", "I014", "MM-098|MM-116", "Factures",
             "Combien coûte le paiement d’une facture SEEG ?",
             "La grille publique affiche 500 FCFA.",
             "Frais ya facture SEEG e ne ve?",
             "Grille publique e kobo 500 FCFA.",
             "Frais ya facture SEEG kwé?",
             "Grille publique e kobo 500 FCFA.",
             "frais ya fac-ture sèg é né vé", "frais ya fac-ture sèg kwé",
             u + "services/paiement-seeg-et-edan/"),
        _faq("FQ-015", "Q026", "I016", "MM-121|MM-043", "Factures",
             "Quelles factures Gabon Telecom sont prises en charge ?",
             "ADSL, DUO et Fibre.",
             "Factures Gabon Telecom be ne za?",
             "ADSL, DUO to fibre.",
             "Factures Gabon Telecom bani?",
             "ADSL, DUO to fibre.",
             "fac-tures ga-bon té-lé-com bé né za", "fac-tures ga-bon té-lé-com ba-ni",
             u + "services/facture-gabon-telecom/"),
        _faq("FQ-016", "Q027", "I017", "MM-016|MM-123", "TV",
             "Le réabonnement Canal+ est-il payant ?",
             "La grille publique indique que le service est gratuit.",
             "Réabonnement Canal+ e ne kobo mwan?",
             "Grille publique e kobo : e se kobo mwan.",
             "Réabonnement Canal+ wu fute?",
             "Grille publique : ngé u fute.",
             "ré-a-bon-ne-ment ka-nal plus é né ko-bo mwan",
             "ré-a-bon-ne-ment ka-nal plus wou fou-té",
             u + "services/canal-et-satcon/"),
        _faq("FQ-017", "Q028", "I018", "MM-017", "TV",
             "Puis-je payer SATCON ?",
             "Oui, via le menu Paiement ou l’application.",
             "Ma ne yiane SATCON?",
             "E. O tôle Paiement to application.",
             "Ni fute SATCON?",
             "Yi. Wu tôle Paiement to application.",
             "ma né yia-né sat-con", "ni fou-té sat-con",
             u + "services/canal-et-satcon/"),
        _faq("FQ-018", "Q029", "I019", "MM-018|MM-125", "Éducation",
             "Quel montant dois-je payer pour Campus France ?",
             "La page du service annonce 80 000 FCFA de frais de dossier.",
             "Montant Campus France e ne ve?",
             "Page e kobo 80 000 FCFA ya frais de dossier.",
             "Montant Campus France kwé?",
             "Page e kobo 80 000 FCFA ya frais de dossier.",
             "mon-tant cam-pus france é né vé", "mon-tant cam-pus france kwé",
             u + "services/campus-france/"),
        _faq("FQ-019", "Q001", "I020", "MM-010|MM-128", "E-commerce",
             "Qu’est-ce que Moov Money Online ?",
             "Un service pour payer sur un site marchand partenaire avec son compte Moov Money.",
             "Moov Money Online e ne za?",
             "O ne yiane ai site marchand partenaire na compte Moov Money.",
             "Yine yi Moov Money Online?",
             "Wu fute va site marchand partenaire na compte Moov Money.",
             "mouv mo-ni on-laine é né za", "yi-né yi mouv mo-ni on-laine",
             u + "moov-money-online-client/"),
        _faq("FQ-020", "Q006", "I021", "MM-131|MM-132", "Paiement",
             "Pourquoi un paiement est-il refusé ?",
             "Le site mentionne notamment un solde insuffisant et recommande de contacter le centre d’appel.",
             "Abo ve paiement e ne refusé?",
             "Solde e se abele to o louai 222.",
             "Adi paiement yi refusé?",
             "Solde ngé pwèle to wu nèngile 222.",
             "a-bo vé pai-e-ment é né re-fu-sé", "a-di pai-e-ment yi re-fu-sé",
             u + "moov-money-online-client/"),
        _faq("FQ-021", "Q008", "I022", "MM-011", "Paiement",
             "Qu’est-ce que PayXpress ?",
             "Le marchand initie la demande ; le client confirme sur son téléphone, sans composer *555#.",
             "PayXpress e ne za?",
             "Marchand a tôle demande. Client a ve confirmation ai nkôh. O se louai *555#.",
             "Yine yi PayXpress?",
             "Marchand a tôle demande. Client a singe va téléphone. Wu gé nèngile *555#.",
             "pé-ics-press é né za", "yi-né yi pé-ics-press",
             u + "payxpress-client/"),
        _faq("FQ-022", "I023", "I023", "MM-129|MM-130", "Paiement",
             "Comment payer un marchand ?",
             "Menu Paiement : saisir le code marchand et le montant, puis confirmer avec le code PIN sur le téléphone.",
             "Nge ve o yiane marchand?",
             "O tôle Paiement. O ve code marchand to montant. O ve PIN ai nkôh.",
             "Tsié wu fute marchand?",
             "Wu tôle Paiement. Wu vège code marchand to montant. Wu singe PIN va téléphone.",
             "ngé vé o yia-né mar-chand", "tsi-é wou fou-té mar-chand",
             u + "marchand/standards-et-partenaires/"),
        _faq("FQ-023", "Q032", "I024|I025", "MM-012|MM-082", "International",
             "Dans quels pays puis-je transférer via GIMACPAY ?",
             "Gabon, Cameroun, Congo, Tchad, République centrafricaine et Guinée équatoriale.",
             "Si ya GIMACPAY be ne za?",
             "Gabon, Cameroun, Congo, Tchad, République centrafricaine to Guinée équatoriale.",
             "Yari ya GIMACPAY bani?",
             "Gabon, Cameroun, Congo, Tchad, République centrafricaine to Guinée équatoriale.",
             "si ya gi-mac-pé bé né za", "ya-ri ya gi-mac-pé ba-ni",
             u + "services/transfert-international/"),
        _faq("FQ-024", "Q034", "I026|I027", "MM-087|MM-088", "International",
             "Puis-je recevoir de l’argent depuis l’étranger ?",
             "Oui, via les partenaires de rémittence listés par GIMACPAY. La réception est annoncée gratuite pour le receveur.",
             "Ma ne kusi mwan ai étranger?",
             "E. Partenaires GIMACPAY. Kusi e se kobo mwan a wa.",
             "Ni kusi mbongu ô étranger?",
             "Yi. Partenaires GIMACPAY. U kusi ngé u fute nge receveur.",
             "ma né kou-si mwan ai é-tran-ger", "ni kou-si m-bon-gou o é-tran-ger",
             u + "services/remittence-entrante/"),
        _faq("FQ-025", "Q036", "I028", "MM-019|MM-135", "Banking",
             "Puis-je relier mon compte UBA à Moov Money ?",
             "Oui, si le compte UBA et le wallet appartiennent au même particulier, avec le numéro enregistré.",
             "Ma ne ve compte UBA nge Moov Money?",
             "E, nge compte UBA to Moov Money be ne a mote mosi, numéro enregistré.",
             "Ni singe compte UBA na Moov Money?",
             "Yi, nge compte UBA to Moov Money yine na mutu mosi, numéro enregistré.",
             "ma né vé compte U B A ngé mouv mo-ni", "ni sin-ghé compte U B A na mouv mo-ni",
             u + "moov-money-uba/"),
        _faq("FQ-026", "I032", "I032|I033", "MM-021|MM-139", "Carte Visa",
             "Comment fonctionne la carte Visa Moov Money ?",
             "Elle s’appuie sur le wallet Moov Money. Pour recharger : parcours wallet vers carte, confirmation PIN sur le téléphone.",
             "Carte Visa Moov Money e ne nge ve?",
             "E ke na compte Moov Money. O ve mwan ai carte. O ve PIN ai nkôh.",
             "Tsié carte Visa Moov Money?",
             "Yi ke na compte Moov Money. Wu vège mbongu ô carte. Wu singe PIN va téléphone.",
             "carte vi-za mouv mo-ni é né ngé vé", "tsi-é carte vi-za mouv mo-ni",
             u + "carte-visa-uba-moov-money/"),
        _faq("FQ-027", "I034", "I034", "MM-020|MM-141", "Banking",
             "Puis-je retirer sans carte chez BGFI ?",
             "Oui, parcours publié Moov Money Banking ; les frais suivent la grille publique.",
             "Ma ne retrait sans carte ai BGFI?",
             "E. O ke nge parcours BGFI. Frais e ne nge grille publique.",
             "Ni bonge mbongu sans carte ô BGFI?",
             "Yi. Wu ke na parcours BGFI. Frais yine na grille publique.",
             "ma né re-trait sans carte ai B G F I", "ni bon-ghé m-bon-gou sans carte o B G F I",
             u + "moov-money-banking/"),
        _faq("FQ-028", "I035", "I035|I036", "MM-142|MM-143", "Marchand",
             "Comment devenir marchand Moov Money ?",
             "Parcours standard, Moov Money Online ou PayXpress, selon le site officiel.",
             "Nge ve o ne marchand?",
             "Parcours standard, Online to PayXpress. O yen moovmoney.ga.",
             "Tsié wu ne marchand?",
             "Parcours standard, Online to PayXpress. Wu labe moovmoney.ga.",
             "ngé vé o né mar-chand", "tsi-é wou né mar-chand",
             u + "devenir-marchand/"),
        _faq("FQ-029", "I037", "I037|I038|I039", "MM-145|MM-146", "Revendeur",
             "Comment devenir revendeur et recharger des UV ?",
             "Documents et parcours sur le site. Approvisionnement UV notamment via agence BGFI, selon la procédure publiée.",
             "Nge ve o ne revendeur?",
             "O yen documents ai site. UV o ne ke ai agence BGFI nge procédure.",
             "Tsié wu ne revendeur?",
             "Wu labe documents va site. UV wu ke ô agence BGFI na procédure.",
             "ngé vé o né re-ven-deur", "tsi-é wou né re-ven-deur",
             u + "devenir-revendeur/"),
        _faq("FQ-030", "I040", "I040", "MM-152", "Plafonds",
             "Quel est le plafond de mon compte ?",
             "Il dépend du type de compte et de la période ; répondre avec le plafond publié concerné, sans inventer.",
             "Plafond ya compte wom e ne ve?",
             "E ke nge type ya compte. O yen grille publique. Ayem a se tôle chiffre nge e se ai corpus.",
             "Plafond ya compte wami kwé?",
             "Yi ke na type ya compte. Wu labe grille publique. Ayem a gé tôle chiffre nge ngé va corpus.",
             "pla-fond ya compte wom é né vé", "pla-fond ya compte wa-mi kwé",
             u + "grille-tarifaire-client/"),
        _faq("FQ-031", "seed", "I041", "MM-030|MM-160|MM-165", "Support",
             "Comment joindre le service clients ?",
             "Composez le 222 depuis un mobile Moov, ou +241 11 79 22 00, contact@moov-africa.ga, ou « Parler à un agent ».",
             "Nge o nzegne service client?",
             "Louai ye 222 e nkôh ntangane. O ne fe kobo +241 11 79 22 00, to o lôme contact@moov-africa.ga, to o kobo « Parler à un agent ».",
             "Tsié wu nèngile service client?",
             "Wu nèngile 222 va téléphone Moov, to +241 11 79 22 00, to contact@moov-africa.ga, to « Parler à un agent ».",
             "ngé o n-zè-gné ser-vice cli-ent", "tsi-é wou nèn-ghi-lé ser-vice cli-ent",
             "https://www.moov-africa.ga", "validated"),
        _faq("FQ-032", "I042", "I042", "MM-147|MM-148|MM-150", "Localisation",
             "Où est le revendeur le plus proche ?",
             "Agence ou boutique Moov ; pour une aide locale composez le 222. La liste exhaustive des points n’est pas dans ce lot.",
             "Revendeur e ne vé nge vouale?",
             "O ke ai sôpe to agence. Nge o wa koumou, o louaih 222.",
             "Revendeur avé nge vouale?",
             "Wu wendi ô ndagu to agence. Wu nèngile 222.",
             "re-ven-deur é né vé ngé vou-a-lé", "re-ven-deur a-vé ngé vou-a-lé",
             "https://www.moov-africa.ga"),
        _faq("FQ-033", "seed", "", "MM-004|CV-012|CV-013", "identity",
             "Qui est Ayem ?",
             "Ayem (« connaître » en fang) est l’assistante vocale de Moov Assist, Gabon Telecom — Moov Africa.",
             "Ayem e ne za?",
             "Ma ne Ayem. Ayem e ayili « connaître » e fang. Ma yalan misili o bele e faah Gabon Telecom — Moov Africa.",
             "Ayem a gune ni?",
             "Ni ne Ayem. Ayem e kobo « connaître » e fang. Ni wamuse batu ba Gabon Telecom — Moov Africa.",
             "A-yème é né za", "A-yème a gou-né ni",
             "", "validated"),
        _faq("FQ-034", "seed", "", "CV-001|CV-003|CV-009", "greet",
             "Comment te saluer en fang ou en yipunu ?",
             "Fang : Mbolo (bonjour), Akiba (merci), O bele dzam à affe ? (autre chose ?). Yipunu : Mbolo, Matondu, Malembe.",
             "Nge ve mbolo e fang?",
             "Mbolo. Akiba. O bele dzam à affe ?",
             "Tsié mbolu e yipunu?",
             "Mbolu. Matondu. Malembe. Diboti di néni.",
             "ngé vé m-bo-lo é fang", "tsi-é m-bo-lou é yi-pou-nou",
             "", "validated"),
        _faq("FQ-035", "seed", "", "CV-014|MM-038", "safety",
             "Est-ce que je dois donner mon code PIN à Ayem ?",
             "Non. Jamais de PIN, PUK, OTP ou biométrie dans le chat ou à voix haute vers l’assistante. Confirmation uniquement sur le flux Moov Money.",
             "Ma ne kobo code PIN ai Ayem?",
             "Ee. Ma se kobo code PIN gueki PUK. O ne kobo agent, fitde ye 222.",
             "Ni vosi code PIN na Ayem?",
             "Nési. Ngé ni vosi code PIN to PUK. Wu nèngile agent, to 222.",
             "ma né ko-bo code pin ai A-yème", "ni vo-si code pin na A-yème",
             "", "validated"),
        _faq("FQ-036", "nlu", "", "CV-066|MM-066", "Compte",
             "Quel est mon solde Moov Money ?",
             "Ayem annonce le solde du compte démo authentifié, sans inventer de chiffre hors système.",
             "Ye wa yem e solde wom?",
             "Ma yen solde Moov Money nge compte. Ma se tôle chiffre nge e se ai système.",
             "Yi ni ne solde wami?",
             "Ni labe solde Moov Money na compte. Ni gé tôle chiffre nge ngé va système.",
             "yé wa yèm é sol-de wom", "yi ni né sol-de wa-mi",
             ""),
        _faq("FQ-037", "nlu", "I041", "CV-043|CV-104|MM-165", "Support",
             "Je veux parler à un conseiller.",
             "Dites « Parler à un agent » ou composez le 222.",
             "Ma koumou kobo conseiller.",
             "O kobo « Parler à un agent » ai écran, to o kobo 222 ai téléphone Moov.",
             "Ni rondi u vose conseiller.",
             "Wu vose « Parler à un agent », to wu nèngile 222.",
             "ma kou-mou ko-bo con-sei-lleur", "ni ron-di ou vo-sé con-sei-lleur",
             "https://www.moov-africa.ga", "validated"),
        _faq("FQ-038", "seed", "", "MM-008|MM-109", "Télécom",
             "Que sont les forfaits Heures Liberté ?",
             "Appels au Gabon, data et SMS. Activation : *222*3*1# ou Moov Money *555*4*2#. Exemples de prix : voir la page officielle, ne pas inventer d’autres tarifs.",
             "Heures Liberté be ne za?",
             "Be forfaits Heures Liberté ba ve o kobo ngoura Gabon, yafah data to SMS. Activation : *222*3*1# to Moov Money *555*4*2#.",
             "Yine yi Heures Liberté?",
             "Heures Liberté yi ve u vose ô Gabon, data to SMS. Activation : *222*3*1# to Moov Money *555*4*2#.",
             "heur li-ber-té bé né za", "yi-né yi heur li-ber-té",
             "https://www.moov-africa.ga", "validated"),
        _faq("FQ-039", "nlu", "", "CV-083|CV-084|CV-085", "language",
             "Peux-tu parler fang ou yipunu ?",
             "En fang, Ayem s’appuie sur un corpus validé. En yipunu, salutations reconnues ; le fond métier reste en français tant que le linguiste n’a pas validé ce lot draft.",
             "O ne kobo fang to yipunu?",
             "Ma kobo fang ya mouane corpus validé. Yipunu : mbolo, matondu ; dzam Moov Money ma kobo foulassi nge linguiste a se ve.",
             "Wu vosi fang to yipunu?",
             "Fang : corpus validé. Yipunu : mbolu, matondu ; bime Moov Money ni vosi foulassi nge linguiste a gé singe.",
             "o né ko-bo fang to yi-pou-nou", "wou vo-si fang to yi-pou-nou",
             ""),
        _faq("FQ-040", "Q003", "I020", "MM-054", "Compte",
             "Le compte doit-il être actif pour payer en ligne ?",
             "Oui, le compte utilisé pour le paiement doit être actif.",
             "Compte e ne actif nge paiement ai internet?",
             "E. Compte ya paiement e ne actif.",
             "Compte yi actif nge paiement va internet?",
             "Yi. Compte ya paiement yi actif.",
             "compte é né ac-tif ngé pai-e-ment", "compte yi ac-tif ngé pai-e-ment",
             u + "moov-money-online-client/"),
    ]
    for i, r in enumerate(rows, start=1):
        r["audio_id"] = f"fq_fr_{i:03d}"
        if not r["faq_id"]:
            r["faq_id"] = f"FQ-{i:03d}"
    return rows
