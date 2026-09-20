# API marchand Moov Money : contrat de référence

Document interne. Il consigne la connaissance de l’API marchand Moov Money telle qu’elle
ressort du SDK PHP communautaire [`v1p3r75/moov-money-api-php-sdk`](https://github.com/v1p3r75/moov-money-api-php-sdk)
(licence MIT, auteur Fortunatus Kidjé), et la manière dont ce socle l’exploite.
Il ne remplace pas la documentation contractuelle que Moov Money SA remettra pour le Gabon.

Implémentation : `web/lib/server/moov-merchant/` (client), `web/lib/server/moov-money.ts` (domaine),
tests `web/tests/moov-merchant.test.ts` et `web/tests/moov-money-live.test.ts`.

## 1. Transport et authentification

| Élément | Valeur |
| --- | --- |
| Protocole | SOAP 1.1 sur HTTPS, `POST` sur l’URL du service, en-tête `Content-Type: application/soap+xml; charset=utf-8` |
| Espace de noms des opérations | `http://api.merchant.tlc.com/` (préfixe `api:` en requête, `ns2:` en réponse) |
| URL sandbox documentée par le SDK (Moov Bénin) | `https://testapimarchand2.moov-africa.bj:2010/com.tlc.merchant.api/UssdPush?wsdl` |
| URL production documentée par le SDK (Moov Bénin) | `https://apimarchand.moov-africa.bj/com.tlc.merchant.api/UssdPush?wsdl` |
| Jeton | `base64( AES-256-CBC( "0:<username>:<password>", clé, IV nul ) )`, transmis dans `<token>` de chaque requête |
| Clé AES par défaut du SDK | `tlc12345tlc12345tlc12345tlc12345` (32 caractères), à ne remplacer que sur consigne de Moov |
| Délai par défaut | 60 secondes |

Pour Moov Gabon, l’URL est à recevoir de Moov Money SA et à poser dans `MOOV_MONEY_API_URL` ;
les URL du Bénin ne servent que de référence.

Vecteur de test du jeton (repris des tests du SDK) : `username` / `password` avec la clé par défaut
donne `hnTyz1stTsRO8PxwCssFHwwUakVCzRFeJ4Ms/F9cem0=`.

## 2. Opérations

Toutes les réponses contiennent au moins `status` (entier) ; `0` est le succès, `100` l’attente.

| Opération SOAP | Méthode du client | Paramètres | Retour | Usage |
| --- | --- | --- | --- | --- |
| `Push` | `pushTransaction` | `msisdn`, `message`, `amount`, `externaldata1`, `externaldata2`, `fee` | `status`, `description`, `referenceid`, `transid` | Demande de paiement affichée sur le téléphone du client, qui la valide avec son PIN |
| `PushWithPending` | `pushWithPendingTransaction` | identiques | identiques ; en attente : `status=100` sans `referenceid` | Même demande, laissée en attente jusqu’à confirmation par code USSD |
| `getTransactionStatus` | `getTransactionStatus` | `request/transid` | `status`, `description`, `referenceid` | Suivi d’une opération |
| `transferFlooz` | `transferFlooz` | `request/destination`, `amount`, `referenceid`, `walletid` (défaut `0`), `extendeddata` | `transactionid`, `status`, `message`, `referenceid`, `senderkeycost`, `senderbonus`, `senderbalancebefore`, `senderbalanceafter` | Transfert du compte marchand vers un compte autorisé |
| `getBalance` | `getBalance` | `request/msisdn` | `balance`, `message`, `status` | Solde du portefeuille principal d’un abonné |
| `getMobileAccountStatus` | `getMobileStatus` | `request/msisdn` | `accounttype`, `allowedtransfer`, `city`, `dateofbirth`, `firstname`, `lastname`, `secondname`, `msisdn`, `region`, `street`, `subscriberstatus`, `message`, `status` | Statut du compte et informations KYC |
| `cashintrans` | `cashIn` | `request/amount`, `destination`, `referenceid`, `remarks` | `message`, `referenceid`, `status`, `transid` | Dépôt du compte marchand vers un abonné |
| `airtimetrans` | `airTime` | identiques | identiques | Rechargement de crédit téléphonique d’un abonné depuis le compte marchand |

Le nom de l’élément qui porte les champs varie selon l’opération (`return`, `result`, `response`) ;
le lecteur du socle prend le premier enfant de l’élément `…Response`.

Une erreur technique arrive sous la forme d’un `soap:Fault` (`faultcode`, `faultstring`), en général
avec un code HTTP 400 ou plus. Le client la restitue en `MoovMerchantError` (502 ou code HTTP d’origine).

## 3. Codes de statut

Source : table `status.php` du SDK. Le libellé d’origine est conservé ; la colonne « usager » est la
formulation affichée par le socle.

| Code | Libellé d’origine | Libellé usager | Traitement |
| --- | --- | --- | --- |
| 0 | Transaction Completed | Transaction effectuée. | succès |
| 1 | Not allowed on the method transaction | Méthode de transaction non autorisée. | 422 |
| 2 | Not allowed on the transaction | Transaction non autorisée. | 422 |
| 3 | Number is not valid | Numéro invalide. | 422 |
| 4 | The user does not have permission to perform this action | Le compte n’est pas habilité à effectuer cette opération. | 422 |
| 6 | Destination is not allowed to receive a transfer | Le destinataire ne peut pas recevoir de transfert. | 422 |
| 7 | Destination is locked | Le compte du destinataire est verrouillé. | 422 |
| 8 | Your balance is insufficient to complete this transaction. Please fund your account. | Solde insuffisant pour cette opération. | 422 |
| 9 | Destination is inactive | Le compte du destinataire est inactif. | 422 |
| 10 | Funds is insufficient | Fonds insuffisants. | 422 |
| 11 | Cannot send on the above amount | Montant supérieur au maximum autorisé. | 422 |
| 12 | Cannot send on the below amount | Montant inférieur au minimum autorisé. | 422 |
| 13 | Already reached the maximum amount per day | Plafond journalier de montant atteint. | 422 |
| 14 | Already reached the maximum amount per month | Plafond mensuel de montant atteint. | 422 |
| 15 | Already reached the maximum daily transactions | Nombre maximal de transactions journalières atteint. | 422 |
| 16 | Already reached the maximum monthly transactions | Nombre maximal de transactions mensuelles atteint. | 422 |
| 17 | Destination cannot receive on the below amount | Le destinataire ne peut pas recevoir un montant aussi faible. | 422 |
| 18 | Destination cannot receive; reached the maximum balance | Le destinataire a atteint son solde maximal. | 422 |
| 19 | Sender reached the maximum daily transaction | L’émetteur a atteint son maximum de transactions journalières. | 422 |
| 20 | Sender reached the maximum monthly transaction | L’émetteur a atteint son maximum de transactions mensuelles. | 422 |
| 91 | Parameters not complete | Paramètres incomplets. | 422 |
| 92 | Exception on USSD PUSH Timeout in USSD PUSH/ Cancel in USSD PUSH | Demande USSD expirée ou annulée par le client. | 422 |
| 94 | Transaction does not exist | Transaction introuvable. | 404 sur le statut, 422 ailleurs |
| 95 | Transaction failed due to error | Transaction échouée à la suite d’une erreur. | 422 |
| 98 | Invalid Credentials | Identifiants marchands invalides. | 502 |
| 99 | Interface Internal error/Database connection error | Erreur interne de l’interface opérateur. | 502 |
| 100 | In pending state | Transaction en attente de confirmation. | attente |
| -1 | Interface Internal error/Database connection error | Erreur interne de l’interface opérateur. | 502 |
| 555 | Not Registered: Destination Subscriber is not registered on Moov Money | Le destinataire n’est pas inscrit à Moov Money. | 422 |

## 4. Exploitation par le socle

L’API marchand ne connaît que des opérations entre le compte marchand et un abonné. Une opération
demandée par un client de l’assistant se décompose donc :

1. **Débit du client** par `Push` : Moov affiche la demande sur son téléphone et il la valide avec
   son PIN. C’est la confirmation forte réelle ; le PIN ne transite jamais par l’assistant ni par le
   socle, conformément au cahier des charges.
2. **Remise au bénéficiaire** depuis le compte marchand : `transferFlooz` pour un transfert,
   `airtimetrans` pour un crédit téléphonique. Le règlement d’une facture s’arrête au débit (le
   reversement au facturier relève du back-office marchand).

États enregistrés dans la table `Transaction` du socle :

| Situation | Statut | Suite |
| --- | --- | --- |
| Débit et remise confirmés | `COMPLETED` | notification au client |
| Débit en attente (`status=100`) | `PROCESSING` | suivi par `getTransactionStatus` ou webhook ; la remise n’est pas déclenchée automatiquement |
| Débit confirmé, remise refusée | `FAILED` | événement d’audit `transaction.reconciliation_required` ; rapprochement manuel |

Le retrait en agence n’existe pas dans ce contrat : en mode live, la route répond 501 et oriente vers
l’agent et `*555#`.

Le MSISDN est formé en préfixant le numéro local de l’indicatif `MOOV_MONEY_MSISDN_PREFIX` (241 par
défaut), suivant la convention du jeu de données (`+24106123456`). La clé d’idempotence du socle est
transmise comme `referenceid` marchand.

## 5. Points à confirmer avec Moov Money SA

- URL, identifiants et environnement de test propres au Gabon ; clé AES en vigueur.
- Validité du parcours en deux temps (push puis remise) pour un assistant agissant au nom du client,
  et longueur maximale acceptée pour `referenceid`, `message`, `externaldata1`, `externaldata2`.
- Déclenchement de la remise après confirmation tardive d’un push en attente (webhook ou scrutation).
- Encodage déclaré : le SDK annonce `utf-16` dans le prologue tout en envoyant de l’UTF-8 ; le socle
  déclare `utf-8`.
