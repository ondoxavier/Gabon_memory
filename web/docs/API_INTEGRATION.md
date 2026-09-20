# Architecture d’intégration Web et mobile

## Sécurité et sessions

- OTP à six chiffres, haché par HMAC, expirant après cinq minutes et bloqué après cinq essais ;
- session Web en cookie `HttpOnly`, `Secure` en production, `SameSite=Strict` ;
- API mobile avec `X-Client-Type: mobile` lors de l’authentification puis `Authorization: Bearer <accessToken>` ; les jetons ne sont jamais exposés au JavaScript Web ;
- jeton d’accès 15 minutes, jeton de renouvellement rotatif 30 jours, révocation à la déconnexion ;
- PostgreSQL via Prisma pour les utilisateurs, passkeys, challenges, KYC, tickets, transactions, notifications et audit ;
- confirmation WebAuthn séparée, valable deux minutes et liée au type, au destinataire/référence et au montant exacts.

Routes : `POST /api/auth/otp`, `POST /api/auth/refresh`, `POST /api/auth/logout` et les quatre routes `/api/webauthn/*`.

## Chatbase API v2

Le navigateur appelle `POST /api/chat`; la clé Chatbase reste côté serveur. Le proxy conserve `conversationId`, associe un identifiant serveur et n’autorise que `getBalance`, `getTransactions`, `getCustomerProfile`, `createSupportTicket` et `getSupportTicket`. Les actions de compte sont refusées pour une conversation anonyme.

```env
CHATBASE_API_KEY=
CHATBASE_AGENT_ID=
```

Ces cinq noms doivent être créés comme Custom Actions dans Chatbase.

## Moov Money

- `GET /api/moov-money/balance`
- `GET /api/moov-money/transactions`
- `GET /api/moov-money/transactions/{reference}` (statut d’une opération)
- `GET /api/moov-money/subscriber` (statut du compte mobile et KYC)
- `POST /api/moov-money/transactions`
- `POST /api/moov-money/airtime`
- `POST /api/moov-money/bills`
- `POST /api/moov-money/cash-out`

Le domaine est écrit dans `lib/server/moov-money.ts` ; l’implémentation `live` s’appuie sur le client de l’API marchand Moov Money (`lib/server/moov-merchant/`, contrat SOAP « UssdPush » porté depuis le SDK PHP de référence, huit opérations : push, push en attente, statut de transaction, transfert Flooz, solde, statut mobile et KYC, cash-in, airtime). Le détail du contrat et des codes de statut figure dans [`docs/MOOV_MONEY_MERCHANT_API.md`](../../docs/MOOV_MONEY_MERCHANT_API.md).

Correspondance en mode live :

| Opération du socle | Appels API marchand | Remarque |
| --- | --- | --- |
| Solde | `getBalance` + `getMobileAccountStatus` | l’état du PIN n’est pas exposé par l’opérateur |
| Historique | aucun | l’API marchand n’a pas d’historique ; la liste provient des opérations passées par le socle et des webhooks |
| Transfert | `Push` (débit du client, PIN saisi sur son téléphone) puis `transferFlooz` | un push en attente est enregistré `PROCESSING`, la remise attend la confirmation ; une remise refusée après débit confirmé est enregistrée `FAILED` et journalisée pour rapprochement |
| Crédit téléphonique | `Push` puis `airtimetrans` | idem |
| Facture | `Push` avec facturier et référence en `externaldata1` / `externaldata2` | le reversement au facturier relève du back-office marchand |
| Retrait en agence | aucun | hors contrat marchand : réponse 501, orientation vers l’agent et `*555#` |
| Dépôt (`creditCustomer`) | `cashintrans` | service interne (remboursement, geste commercial), sans route publique |
| Statut | `getTransactionStatus` | code 94 traduit en 404 |

Chaque mutation exige une clé d’idempotence (transmise comme `referenceid` marchand) et un jeton de confirmation forte ; le PIN et la biométrie brute ne transitent jamais par le socle. Les codes de statut opérateur sont restitués en 422 pour un refus métier (solde insuffisant, plafond, destinataire non inscrit) et en 502 pour une panne.

Variables : `MOOV_MONEY_API_URL`, `MOOV_MONEY_USERNAME`, `MOOV_MONEY_PASSWORD` ; optionnelles `MOOV_MONEY_ENV`, `MOOV_MONEY_ENCRYPTION_KEY`, `MOOV_MONEY_TIMEOUT_SECONDS`, `MOOV_MONEY_MSISDN_PREFIX`.

`POST /api/webhooks/moov-money` vérifie la signature HMAC SHA-256, refuse les statuts inconnus, ignore les événements déjà traités et alimente transactions, notifications et audit.

## Assistance, diagnostic et KYC

- `POST /api/diagnostics` pour PIN bloqué, SIM, transfert en attente et solde incohérent ;
- `GET|POST /api/tickets` ;
- `POST /api/ocr` pour OCR français/anglais, extraction et empreinte SHA-256 ;
- `POST /api/uploads` pour le stockage privé compatible S3 avec chiffrement serveur ;
- `POST /api/kyc`

Le texte OCR, le score, les champs extraits, les hachages et les clés de stockage sont rattachés au dossier KYC. Les documents ne sont jamais placés dans un bucket public.

## Profil, sécurité et pilotage

- `GET|PATCH /api/profile` pour le profil et les langues FR/EN/Fang/Myene ;
- `GET|DELETE /api/security/devices` pour lister ou révoquer les passkeys sans pouvoir supprimer la dernière ;
- `GET /api/financial-insights` pour agréger les dépenses réelles des 30 derniers jours ;
- `GET /api/offers` pour les offres CRM ;
- `GET /api/admin/metrics`, protégé par `x-admin-api-key`, pour les volumes de comptes, transactions, tickets et KYC.

## Ce qui dépend encore des fournisseurs

Le code applicatif est prêt, mais aucune équipe ne peut inventer les contrats privés ou les secrets de production. Pour exécuter de vraies opérations, il faut fournir :

- URL, identifiants marchands et environnement de test Moov Money Gabon (le contrat SOAP est déjà implémenté ; la validation du parcours en deux temps reste due) ;
- identifiants Chatbase et configuration des cinq Client Actions ;
- fournisseur SMS, CRM/ticketing/KYC et leurs contrats ;
- PostgreSQL, bucket S3 privé et secrets WebAuthn correspondant au domaine HTTPS.

## Obligatoire avant production

1. Aligner et tester les adaptateurs contre les environnements sandbox des fournisseurs.
2. Remplacer la limitation mémoire par Redis/API Gateway pour plusieurs instances.
3. Placer l’application derrière WAF, TLS, gestionnaire de secrets et supervision centralisée.
4. Réaliser tests de charge à 5 000 sessions, pentest, DPIA et validation COBAC/RGPD avant production.
