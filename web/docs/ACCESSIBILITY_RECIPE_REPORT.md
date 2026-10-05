# Audit d'accessibilité — recette UX (`fix/recette-ux-errors`)

## Méthode et limite assumée

Cet audit porte **uniquement sur les écrans modifiés pendant cette tâche** :
`SupportModule` (retrouver/actualiser une réclamation), `IdentityModule`
(action KYC toujours visible), `PaymentsModule` (erreurs réessayables),
`StateViews.ErrorState` (composant partagé par les trois), et le composeur de
`AssistantStage`. Ce n'est **pas** un audit de l'application entière.

**Important — ce qui a été vérifié et ce qui ne l'a pas été** : cet audit a
été fait par lecture du code (structure DOM, attributs ARIA, gestion du
clavier, tokens de couleur) — pas d'exécution dans un vrai lecteur d'écran
(NVDA/VoiceOver/TalkBack), qui n'est pas disponible dans cet environnement.
Les points « vérifiés par lecture de code » ci-dessous doivent encore être
confirmés par un passage manuel réel (voir la checklist en fin de document) ;
aucun n'est marqué PASS au sens où l'entend `docs/UX_RECIPE_FIX_REPORT.md`.

## Constats et corrections apportées

| # | Écran / composant | Constat | Gravité | Action |
| --- | --- | --- | --- | --- |
| A1 | `StateViews.ErrorState` | Le bouton « Réessayer dans N s » portait `aria-live="polite"` alors que son texte change chaque seconde (décompte) : un lecteur d'écran l'aurait réannoncé toutes les secondes tant que l'utilisateur reste sur l'écran — désagrément sonore, pas seulement gênant en navigation. | **Bloquant** (ce composant est réutilisé par Support/Identité/Paiements) | **Corrigé** : `aria-live` retiré du bouton (`components/StateViews.tsx`). Le libellé reste correct dès que le bouton est atteint/focalisé ou relu ; il n'est simplement plus poussé de façon intrusive chaque seconde. |
| A2 | `PaymentsModule`, message « Le montant dépasse votre solde disponible » | Erreur de validation affichée en texte simple, sans être annoncée si l'utilisateur ne regarde pas l'écran au moment où elle apparaît (ex. saisie au clavier avec focus resté dans le champ montant). | Modéré | **Corrigé** : `role="alert"` ajouté (`components/modules/PaymentsModule.tsx`) pour un rendu identique à `ErrorState`. |
| A3 | `SupportModule`, formulaire « Retrouver une réclamation » et bouton « Actualiser » | Champ et bouton déjà pourvus d'un `aria-label` explicite et cohérent avec leur libellé visible (SC 2.5.3 Label in Name respecté). `ErrorState` (résultat de recherche) hérite du correctif A1. | — | Vérifié par lecture de code, aucune correction nécessaire. |
| A4 | `IdentityModule`, bouton d'action KYC (`kycActionLabel`) | Bouton texte simple (pas d'icône seule), toujours visible quel que soit le statut — corrige le point recette n°2 et reste accessible par nature (pas de changement de structure DOM, juste du texte dynamique). | — | Vérifié par lecture de code, aucune correction nécessaire. |
| A5 | Composeur `AssistantStage` (`assist-composer`) | Textarea déjà `aria-label="Votre message"`, bouton d'envoi déjà `aria-label="Envoyer"`, zone de conversation déjà `aria-live="polite"` (annonce des nouvelles réponses). La refonte visuelle (identité Moov, `docs`/Problème 8) n'a touché ni les attributs ARIA ni l'ordre du DOM. | — | Vérifié par lecture de code, aucune correction nécessaire — changements de cette tâche limités au CSS et à la hauteur maximale du textarea. |
| A6 | Icônes décoratives (`lucide-react`) sans `aria-hidden` dans `SupportModule`/`PaymentsModule`/`IdentityModule` (ex. `<Search />`, `<ShieldCheck />`, `<CreditCard />`) | Pattern déjà présent dans tout le reste de l'application avant cette tâche — un balayage complet sortirait du périmètre « écrans modifiés dans cette tâche » et représenterait une modification large non demandée. | Mineur, non bloquant | **Non corrigé volontairement** — documenté ici comme piste de suivi, pas traité pour respecter la consigne « pas de refonte générale ». |
| A7 | Changement de vue dans `SupportModule` (accueil → réclamation → détail → liste) | Le focus clavier n'est pas déplacé vers le titre de la nouvelle vue lors du changement (`setView(...)`) : un utilisateur clavier/lecteur d'écran ne reçoit pas de signal explicite que le contenu a changé, au-delà de la lecture normale du DOM. | Mineur, non bloquant (le contenu reste atteignable en `Tab` depuis le début du nouveau panneau) | **Non corrigé** — gestion de focus programматique sur 4 vues représente un changement de comportement plus large que les corrections ponctuelles demandées ; documenté pour un futur lot. |

## Vérifié par lecture de code (Tab / Shift+Tab / Entrée / Échap)

- Tous les contrôles ajoutés ou modifiés cette session (`input`, `select`,
  `textarea`, `button`) sont des éléments natifs focalisables par `Tab` —
  aucun `div`/`span` cliquable sans sémantique n'a été introduit.
- Aucun piège de focus (`tabindex` positif, gestionnaire qui intercepte
  `Tab`) n'a été ajouté.
- Le composeur gère `Enter` (envoi) et `Shift+Enter` (retour à la ligne) en
  ne bloquant que la combinaison sans `shiftKey` (`e.preventDefault()`
  conditionnel) — le comportement natif du `textarea` pour `Shift+Enter`
  n'est jamais intercepté.
- `Échap` n'a pas de rôle particulier à jouer dans les formulaires ajoutés
  (pas de popover/dialog introduit par cette tâche ; le dialog d'historique
  préexistant n'a pas été touché).
- Le focus visible global (`button:focus-visible, input:focus-visible,
  textarea:focus-visible { outline: 2px solid var(--green) }`,
  `app/globals.css`) s'applique sans modification à tous les nouveaux
  contrôles : ils héritent du contour visible au clavier.

## Contraste

Les nouveaux éléments (bordure/dégradé du composeur, bouton « Actualiser »,
messages `ErrorState`) réutilisent les tokens de couleur existants
(`--text`, `--muted`, `--accent`, `--panel`) déjà validés ailleurs dans
l'application ; aucune nouvelle couleur de texte n'a été introduite. Le
contraste réel à l'écran (notamment en thème sombre) doit être confirmé
visuellement — voir checklist ci-dessous.

## Checklist de vérification manuelle (à faire par l'utilisateur)

- [ ] Parcourir Support → « Retrouver une réclamation » au clavier seul
      (Tab jusqu'au champ, saisir une référence, Entrée) et confirmer que le
      résultat ou l'erreur est bien annoncé par le lecteur d'écran.
- [ ] Déclencher une erreur réessayable (ex. couper le réseau puis
      confirmer un paiement) et confirmer qu'avec NVDA/VoiceOver actif, le
      décompte n'est **plus** réannoncé chaque seconde (correctif A1).
  - [ ] Saisir un montant supérieur au solde dans Paiements et confirmer que
      le message d'erreur est bien annoncé (correctif A2).
- [ ] Vérifier au clavier (Tab/Shift+Tab) que l'ordre de focus dans chacun
      des 3 modules suit l'ordre visuel.
- [ ] Vérifier en thème sombre et clair que le texte du composeur et des
      messages d'erreur reste lisible (contraste).
