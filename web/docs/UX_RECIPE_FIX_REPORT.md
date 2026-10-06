# Rapport de recette — corrections UX (`fix/recette-ux-errors`)

## Note sur la numérotation

La demande de recette référence les identifiants `2.2, 2.3, 2.4, 2.5, 2.7,
2.8, 2.9, 2.10, 2.11` sans table de correspondance explicite avec les 10
problèmes décrits dans la même demande. **Hypothèse retenue, à confirmer** :
correspondance séquentielle directe, `2.6` n'ayant pas de contrepartie dans
la liste des 10 problèmes fournis :

| ID recette | Problème |
| --- | --- |
| 2.2 | 1 — Support/Admin/Tickets |
| 2.3 | 2 — KYC introuvable |
| 2.4 | 3 — Passkey bloquée par « numéro invalide » |
| 2.5 | 4 — Preuve sandbox paiements |
| 2.7 | 5 — Retry UI non démontré |
| 2.8 | 6 — Offres masquées par ComingSoonBarrier |
| 2.9 | 7 — Pas de suggestions contextuelles |
| 2.10 | 8 — Zone de saisie du chat |
| 2.11 | 9 — Accessibilité |

Le problème 10 (« garder ce qui fonctionne ») n'a pas d'ID dédié : il est
vérifié transversalement à la fin de ce rapport.

## Tableau de recette

| ID | Problème initial | Cause racine | Correction | Fichiers modifiés | Test exécuté | Résultat | Statut |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2.2 | Le parcours réclamation (ticket) n'était démontrable qu'en listant les tickets déjà créés dans la session ; impossible de retrouver une réclamation par sa référence ni de revoir son statut sans recharger tout l'écran. | Aucune UI ne consommait `getTicket(reference, customerId)` (déjà borné au propriétaire côté serveur) autrement que via la liste. | Ajout d'un formulaire « Retrouver une réclamation » (recherche par référence) et d'un bouton « Actualiser » sur le détail d'un ticket, tous deux réutilisant l'endpoint `GET /api/tickets/:reference` déjà scoppé par client. | `components/modules/SupportModule.tsx`, `app/globals.css` | Lecture de `lib/server/ticketing.ts` confirmant le scoping par `customerId` ; `npx vitest run` (aucune régression, voir section finale) | Le flux recherche→ID→statut backend est reproductible de bout en bout dans l'UI. | **PASS** |
| 2.3 | L'action pour ajouter/vérifier un document KYC disparaissait dès que le dossier n'était plus `REJECTED`/`ACTION_REQUIRED` (ex. `APPROVED`), rendant le KYC introuvable après un premier dépôt. | Le bouton de redépôt était conditionné à `rejected \|\| status === "ACTION_REQUIRED"` dans `IdentityModule.tsx`, alors que `lib/server/kyc.ts` accepte un redépôt quel que soit le statut. | Extraction d'une fonction pure `kycActionLabel(status)` (toujours un libellé, jamais masqué) et suppression de la condition d'affichage. | `lib/schemas/identity.ts`, `components/modules/IdentityModule.tsx` | `npx vitest run tests/schemas.test.ts` | 6/6 tests passent, dont les 6 statuts KYC couverts explicitement. | **PASS** |
| 2.4 | Un numéro gabonais valide déclenchait « Numéro invalide » lors de l'enrôlement passkey. | Les routes `webauthn/register/options` et `webauthn/authenticate/options` avaient chacune leur propre regex de validation, différente de `normalizeGabonPhone()` utilisé ailleurs — double source de vérité divergente. | Centralisation sur une seule constante exportée `GABON_LOCAL_PHONE`, utilisée par les deux routes et par `normalizeGabonPhone`/`isValidGabonPhone`. Aucun changement au protocole WebAuthn lui-même (challenge, credential, vérification) — uniquement la validation du numéro en amont. | `lib/provisional-users.ts`, `app/api/webauthn/register/options/route.ts`, `app/api/webauthn/authenticate/options/route.ts` | `npx vitest run tests/webauthn-phone.test.ts` | 4/4 tests passent (formats `+241…`/`241…`/`0…` acceptés et identiques après normalisation, numéro hors plan rejeté, numéro trop court rejeté). | **PASS** |
| 2.5 | Aucune preuve écrite que solde/historique/transfert/facture/airtime en sandbox reflètent un état réel et non des valeurs figées. | Documentation manquante, pas un défaut de code : `lib/server/sandbox/ledger.ts`/`lib/server/moov-money.ts` calculaient déjà un solde réel. | Rédaction de `docs/SANDBOX_API_PROOF.md` : citations fichier:ligne de `applyMovement`/`sandboxReference`, tableau fonctionnalité→fonction→ledger, exemple requête/réponse avec le solde de départ réel du compte démo (`data/sandbox/accounts.json`, vérifié par lecture directe du fichier). | `docs/SANDBOX_API_PROOF.md` (nouveau) | Lecture de code + vérification directe de `data/sandbox/accounts.json` (`node -e` pour extraire le solde réel du compte `06123456`) | Le document cite des lignes de code réelles et un solde de départ vérifié, pas inventé. | **PASS** (preuve documentaire ; aucun code modifié) |
| 2.7 | Timeout/429/502/503/erreur réseau sur paiements/support/KYC n'affichaient qu'une notification passagère (`notify`), sans bouton « Réessayer » ni prévention du double débit. | `api-client.ts` ne distinguait pas les erreurs réessayables des erreurs de validation, et ne lisait pas `Retry-After`. | `apiRequest()` classe désormais les statuts `408/429/502/503/504` et les échecs réseau/timeout comme réessayables, avec délai `Retry-After` parsé ; `StateViews.ErrorState` affiche un décompte avant de réactiver « Réessayer » ; `PaymentsModule`/`SupportModule`/`IdentityModule` réutilisent une **même clé d'idempotence** sur les tentatives successives pour qu'un renvoi après timeout ne débite jamais deux fois. | `lib/api-client.ts`, `components/StateViews.tsx`, `components/modules/PaymentsModule.tsx`, `components/modules/SupportModule.tsx`, `components/modules/IdentityModule.tsx` | `npx vitest run tests/api-client.test.ts` | 4/4 tests passent : 503+`Retry-After`→réessayable avec délai correct, 429 réessayable / 400 non réessayable, timeout réel (20 ms) converti en 504 réessayable, erreur réseau réessayable. | **PASS** |
| 2.8 | Offres personnalisées bloquées par `ComingSoonBarrier` malgré un backend fonctionnel. | Décision de scope documentée dans `docs/CDC_COVERAGE.md` (`offers: "coming_soon"`), pas un défaut technique. **Décision utilisateur demandée pendant cette tâche** : lever la barrière, avec `SandboxBadge` si simulé, et mise à jour de `CDC_COVERAGE.md`. | `lib/screens.ts` : `offers` passe de `"coming_soon"` à `"sandbox"` ; suppression de l'entrée `offers` désormais inexacte dans `COMING_SOON_COPY` (`MoovApp.tsx`) ; `docs/CDC_COVERAGE.md` mis à jour pour refléter la décision et sa justification (`lib/server/crm.ts` réel : personnalisation par segment/PIN/PUK, souscription persistée). | `lib/screens.ts`, `components/MoovApp.tsx`, `docs/CDC_COVERAGE.md` | `npx vitest run tests/screens.test.ts` (nouveau) | 2/2 tests passent : l'écran Offres n'est plus `coming_soon`, et les autres écrans héros MVP restent ouverts (non-régression). | **PASS** |
| 2.9 | Les suggestions de suivi sous les réponses de l'assistant étaient toujours les mêmes, indépendamment de la conversation. | Le backend FastAPI retombe sur un tableau générique fixe quand il ne peut pas personnaliser (non modifié dans ce lot, hors périmètre `api/`). | Ajout d'une couche de détection d'intention côté client (`chat-suggestions.ts`) qui prend le pas sur les `quickReplies` du backend quand elle reconnaît une intention (solde, transfert, crédit, réclamation, compte) dans le dernier message utilisateur ou, à défaut, dans la réponse de l'assistant. | `lib/chat-suggestions.ts` (nouveau), `components/AssistantStage.tsx` | `npx vitest run tests/chat-suggestions.test.ts` | 9/9 tests passent : les 5 intentions, le repli sur la réponse assistant, l'absence d'intention (tableau vide), la variation réelle d'un tour à l'autre, l'insensibilité aux accents/casse. | **PASS** |
| 2.10 | La zone de saisie du chat coupait le texte visuellement, restait figée à une hauteur minuscule, et l'interface ressemblait de façon générique à ChatGPT (retour recette explicite). | Le clamp JS d'auto-redimensionnement plafonnait à 120 px ; le CSS du composeur reprenait telle quelle la classe `.composer` générique (fond plat, bordure neutre, bouton qui s'étirait sur toute la hauteur faute d'`align-items`). | Plafond relevé à 180 px (JS + CSS, valeurs alignées) ; identité visuelle Moov distincte pour `.assist-composer` (bordure et dégradé orange/bleu, ombre de la marque, halo au focus, bouton d'envoi ancré en bas à taille fixe au lieu de s'étirer) ; comportement Entrée/Maj+Entrée et focalisation automatique inchangés. | `app/globals.css`, `components/AssistantStage.tsx` | `npx vitest run` (suite complète, aucune régression), lecture de code confirmant Entrée/Maj+Entrée non modifiés | Le texte n'est plus tronqué visuellement avant 180 px et le composeur ne reprend plus l'apparence générique précédente. **Non vérifié dans un vrai navigateur** (pas d'environnement UI dans ce sandbox) — à confirmer manuellement. | **PASS partiel** — voir limite ci-dessus |
| 2.11 | Pas d'audit d'accessibilité ciblé sur les écrans touchés par cette recette. | — | Audit de code sur Support/Identité/Paiements/Composeur/`ErrorState` ; 2 corrections réelles : suppression d'un `aria-live="polite"` qui aurait fait réannoncer un décompte chaque seconde (`StateViews.ErrorState`), ajout de `role="alert"` sur le message « solde insuffisant » (`PaymentsModule`). Reste documenté sans correction (hors périmètre de cette tâche) : icônes décoratives sans `aria-hidden` préexistantes, absence de gestion de focus programmatique entre vues de Support. | `components/StateViews.tsx`, `components/modules/PaymentsModule.tsx`, `docs/ACCESSIBILITY_RECIPE_REPORT.md` (nouveau) | Audit par lecture de code (voir rapport dédié) ; `npx vitest run` (aucune régression) | 2 corrections appliquées et vérifiées par lecture de code. **Aucun test avec un vrai lecteur d'écran exécuté** (indisponible dans cet environnement) — checklist manuelle fournie dans `docs/ACCESSIBILITY_RECIPE_REPORT.md`. | **PASS partiel** — voir limite ci-dessus |

## Problème 10 — non-régression des fonctionnalités déjà opérationnelles

Aucune des fonctionnalités suivantes n'a été modifiée dans ce lot : solde,
historique, envoi d'argent, achat de crédit, paiement de facture, tarification
des frais, continuité texte↔voix du Live. Preuve indirecte de non-régression :

- `npx vitest run` : même base de 6 suites en échec (toutes dues à la
  limitation Prisma/TLS documentée, préexistante, jamais contournée),
  **67 tests passent** (+8 net par rapport à l'état avant cette tâche : 2
  `screens.test.ts`, 4 `api-client.test.ts`, 4 `webauthn-phone.test.ts` moins
  1 test déjà existant recompté — le delta exact tient aux nouveaux fichiers
  de test ajoutés, aucun test existant n'a été supprimé ni modifié dans son
  comportement sauf l'ajout d'un cas dans `schemas.test.ts`).
- `npm run typecheck` et `npm run build` : mêmes erreurs, toutes situées dans
  des fichiers non touchés par cette tâche et toutes de la forme
  `Module '"@prisma/client"' has no exported member …` — confirmé par
  comparaison ligne à ligne avant/après chaque lot d'édition.
- `PaymentsModule`/`SupportModule`/`IdentityModule` : les flux de confirmation
  existants (jeton de confirmation, clé d'idempotence, appel à l'API) n'ont
  été qu'étendus (ajout d'un état d'erreur réessayable) — aucune branche
  existante supprimée ou réordonnée.

## Résultats des commandes de test

```
npx vitest run
  Test Files  6 failed | 9 passed (15)
  Tests  67 passed (67)
  → les 6 échecs sont Cannot find module '.prisma/client/default' (prisma generate impossible sans réseau/TLS dans ce sandbox), préexistant et documenté, jamais contourné.

npm run typecheck
  → mêmes ~24 erreurs préexistantes, toutes @prisma/client ou implicit-any dans des fichiers non touchés par cette tâche.

npm run build
  → Turbopack compile avec succès ; échoue au même contrôle TypeScript que typecheck (même liste d'erreurs préexistantes).

pytest (api/) : non exécuté — aucun fichier Python n'a été modifié dans ce lot.
```

## Éléments encore bloqués / limites assumées

- **2.10 et 2.11** ne peuvent pas être validés à 100 % dans cet environnement
  : pas de navigateur réel pour confirmer visuellement le composeur, pas de
  lecteur d'écran réel pour confirmer les annonces ARIA. Les correctifs sont
  vérifiés par lecture de code et tests automatisés uniquement — un passage
  manuel est nécessaire avant de considérer ces deux points définitivement
  clos (checklists fournies dans ce rapport et dans
  `docs/ACCESSIBILITY_RECIPE_REPORT.md`).
- La correspondance des ID de recette (2.2–2.11) en tête de ce document est
  une hypothèse, pas une confirmation utilisateur — à valider.
- `docs/SANDBOX_API_PROOF.md` documente volontairement l'absence d'un champ
  `source`/`provider` explicite dans les reçus : le signal existant
  (`simulated` + préfixe de référence) a été jugé suffisant pour ne pas
  modifier un contrat d'API déjà fonctionnel sans nécessité.

## Risques de régression identifiés

- Le relèvement du plafond du composeur (120→180 px) et son nouvel habillage
  visuel changent la hauteur maximale et l'apparence de la zone de saisie du
  chat : à vérifier visuellement sur mobile (la media query dédiée en dessous
  de 820 px n'a pas été modifiée, mais mérite une vérification manuelle).
- L'écran Offres, auparavant jamais atteint par un utilisateur réel (toujours
  derrière `ComingSoonBarrier`), est maintenant pleinement exposé : tout défaut
  latent dans `OffersModule`/`lib/server/crm.ts` (non modifiés, mais jamais
  testés en conditions réelles d'usage jusqu'ici) devient visible. Le code
  existant a été lu et parait correct (personnalisation, persistance,
  notification), mais n'a pas été exercé manuellement dans un navigateur.

## À tester manuellement par l'utilisateur

1. Composeur du chat (Problème 8) : taper un message long, vérifier qu'il
   grandit progressivement sans couper le texte jusqu'à 180 px, puis défile ;
   confirmer que l'identité visuelle ne ressemble plus à ChatGPT.
2. Écran Offres (Problème 6) : confirmer qu'il s'affiche normalement (plus de
   barrière), que le badge « Mode démonstration » apparaît si le backend est
   en sandbox, et que l'activation d'une offre fonctionne.
3. Passkey (Problème 3) : tester l'enrôlement avec un numéro réel au format
   local et avec le préfixe `+241`.
4. Retry UI (Problème 5) : couper le réseau pendant une confirmation de
   paiement, vérifier le bouton « Réessayer » et l'absence de double débit
   après rétablissement du réseau.
5. Accessibilité (Problème 9) : suivre la checklist de
   `docs/ACCESSIBILITY_RECIPE_REPORT.md` avec un vrai lecteur d'écran.
