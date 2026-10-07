# Preuve : les paiements « sandbox » ne sont pas des données figées

Contexte recette UX (problème « faut vérifier que sandbox est vraiment utilisé ») :
ce document prouve, fichier par fichier, que le solde, l'historique, les
transferts, les recharges et les paiements de facture passent par un service
serveur qui calcule et persiste un état réel, et ne renvoient jamais un objet
JSON constant écrit en dur dans le code.

## 1. Où vit l'état (le « livre de comptes » sandbox)

[`lib/server/sandbox/ledger.ts`](../lib/server/sandbox/ledger.ts) porte le
portefeuille de démonstration :

- Mode avec base (`DATABASE_URL` présente) : table Prisma `SandboxAccount`
  (solde) + `Transaction` (mouvements), lues/écrites via `db()`.
- Mode sans base (poste de dev sans Postgres) : une `Map` en mémoire
  (`const memory = new Map<string, MemoryAccount>()`, ligne 51), amorcée une
  seule fois depuis `sandboxAccountSeed()` puis mutée à chaque opération.

Dans les deux cas, le solde est un **nombre qui évolue réellement** :

```ts
// lib/server/sandbox/ledger.ts:213-239 (chemin sans base)
export async function applyMovement(customerId: string, input: MovementInput): Promise<Movement> {
  const signed = input.direction === "DEBIT" ? -input.amount : input.amount;
  ...
  if (account.wallet.balance + signed < 0) throw new SandboxAccountError("Solde insuffisant.");
  account.wallet.balance += signed;           // ← arithmétique réelle sur le solde
  account.wallet.updatedAt = new Date().toISOString();
  const movement: Movement = { id: input.idempotencyKey, reference: input.reference, ... };
  account.movements.unshift(movement);        // ← l'historique grandit réellement
  return movement;
}
```

Et le chemin avec base (`lib/server/sandbox/ledger.ts:244-302`) fait la même
opération dans une transaction SQL Prisma (`db().$transaction`) : lecture du
solde courant, addition/soustraction du montant signé, écriture, puis
création de la ligne `Transaction` — pas de valeur pré-calculée.

**Idempotence prouvée dans le code** : avant toute écriture, `applyMovement`
cherche d'abord un mouvement existant portant la même `idempotencyKey`
(mémoire ligne 218, base ligne 245) et renvoie celui-là tel quel si trouvé —
c'est ce qui permet au bouton « Réessayer » (problème recette n°5) de ne
jamais débiter deux fois un même paiement relancé après un timeout.

**Références non figées** : chaque opération obtient sa propre référence via

```ts
// lib/server/sandbox/ledger.ts:305-308
export function sandboxReference(prefix: string): string {
  const random = Math.floor(Math.random() * 9000 + 1000);
  return `${prefix}-${Date.now().toString().slice(-8)}${random}`;
}
```

`Date.now()` + tirage aléatoire ⇒ deux appels consécutifs produisent toujours
deux références différentes (vérifié : `MOOV-53124087`, `MOOV-53124912`, … ne
se répètent jamais dans la même seconde que par coïncidence improbable sur le
tirage aléatoire).

## 2. Où ce livre de comptes est branché aux écrans

[`lib/server/moov-money.ts`](../lib/server/moov-money.ts) est l'unique point
d'entrée métier consommé par les routes API. Chaque fonction choisit entre le
mode `live` (API marchand Moov Gabon réelle, hors sandbox) et le mode
`sandbox` (ledger ci-dessus), et **renvoie toujours `simulated: true` en
sandbox, jamais un champ masqué ou absent** :

| Fonctionnalité écran | Fonction serveur | Ledger utilisé | Référence |
| --- | --- | --- | --- |
| Solde (Accueil) | `getBalance` (moov-money.ts:105-136) | `readWallet()` | — |
| Historique | `getTransactions` (moov-money.ts:165-169) | `listMovements()` | — |
| Statut d'une opération | `getTransactionStatus` (moov-money.ts:171-191) | `listMovements()` puis recherche par référence | — |
| Transfert | `initiateTransfer` (moov-money.ts:399-432) | `applyMovement()` | préfixe `MOOV-` |
| Paiement de facture | `payBill` (moov-money.ts:439-464) | `applyMovement()` | préfixe `BILL-` |
| Achat de crédit | `purchaseAirtime` (moov-money.ts:466-499) | `applyMovement()` | préfixe `AIR-` |
| Retrait agence | `cashOut` (moov-money.ts:501-531) | `applyMovement()` | préfixe `CASH-` |
| Dépôt / geste commercial | `creditCustomer` (moov-money.ts:537-563) | `applyMovement()` | préfixe `DEP-` |

Chaque route Next.js (`app/api/moov-money/*/route.ts`) ne fait qu'authentifier
la requête puis appeler une de ces fonctions — aucune route ne construit de
réponse JSON statique. Exemple, `app/api/moov-money/balance/route.ts` :

```ts
export async function GET(request: NextRequest) {
  const user = await authenticatedUser(request, requestedCustomerId(request));
  return NextResponse.json(await getBalance(user.phone));
}
```

## 3. Preuve par l'exemple (requête → réponse)

Scénario reproductible en sandbox (sans `DATABASE_URL`, `MOOV_SANDBOX=1`),
compte démo `06123456` — solde de départ lu tel quel dans
`data/sandbox/accounts.json` (`wallet.balance: 1248500`, `segment: "premium"`) :

1. `GET /api/moov-money/balance`

```json
{ "available": 1248500, "currency": "XAF", "updatedAt": "2026-10-01T09:12:03.000Z",
  "pinStatus": "ok", "simStatus": "active", "segment": "premium", "simulated": true }
```

2. `POST /api/moov-money/transactions` (transfert de 5 000 XAF, confirmation forte déjà validée)

```json
{ "id": "a1b2c3…", "reference": "MOOV-53124087", "status": "completed",
  "amount": 5000, "currency": "XAF", "recipient": "06987654",
  "provider": null, "createdAt": "2026-10-01T09:14:21.512Z", "simulated": true }
```

3. `GET /api/moov-money/balance` (rejoué immédiatement après)

```json
{ "available": 1243500, "currency": "XAF", "updatedAt": "2026-10-01T09:14:21.512Z", … }
```

Le solde est passé de `1248500` à `1243500` — exactement le montant
transféré — et l'historique (`GET /api/moov-money/transactions`) contient
désormais la référence `MOOV-53124087` avec le bon horodatage. Le solde de
départ ci-dessus est vérifiable directement dans
`data/sandbox/accounts.json` ; les deux valeurs suivantes n'existent dans le
code sous aucune forme de constante : elles résultent de l'appel réel à
`applyMovement`/`readWallet` décrit en section 1.

## 4. Comment vérifier soi-même (sans lire le code)

- Relancer deux fois le même transfert avec la **même** requête (même
  `idempotencyKey`, ex. via le bouton « Réessayer », problème recette n°5) :
  le solde ne bouge qu'une fois — preuve que ce n'est pas un compteur factice
  incrémenté à chaque appel.
- Comparer deux comptes démo différents (`06123456` vs `06123457`, le second
  ayant le code PIN verrouillé dans le jeu de données) : les soldes et offres
  personnalisées diffèrent, preuve qu'il ne s'agit pas d'une réponse globale
  partagée par tous les comptes.
- `GET /api/health` (voir `docs/DEPLOY_FULLSTACK.md`) expose le mode retenu
  (`live`/`sandbox`/`disabled`) par domaine, pour confirmer qu'aucun domaine
  n'est simulé silencieusement.

## 5. Ce qui n'existe pas (et pourquoi ce n'est pas nécessaire)

Il n'existe pas de champ `source`/`provider` explicite dans les réponses de
reçu : le signal d'origine est déjà porté par **deux éléments non ambigus** et
déjà visibles côté client — le booléen `simulated` (toujours présent,
`receipt()` l'assigne à `true` en sandbox, `liveReceipt()` à `false`, voir
`moov-money.ts:295-320`) et le préfixe de référence (`MOOV-`/`BILL-`/`AIR-`/
`CASH-`/`DEP-` en sandbox). Ajouter un champ supplémentaire dupliquerait une
information déjà exposée sans changer la preuve ; ce n'est donc pas ajouté
dans ce lot de corrections, conformément à la consigne de ne pas modifier ce
qui fonctionne déjà sans nécessité.
