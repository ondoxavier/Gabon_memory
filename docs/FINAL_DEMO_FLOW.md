# Parcours de démonstration finale — Moov Assist

Durée cible : **10 à 12 minutes**. Chaque étape précise l'écran, l'action à
réaliser devant le jury, le résultat attendu, la source réelle de la donnée,
son statut (**RÉEL / SANDBOX / NON CONNECTÉ**), un plan de repli si le service
est indisponible, et une phrase à dire au jury.

## Identifiants de démonstration

- Comptes sandbox : `06123456` (Jean Direl), `06123457` (Christian BEYEME), `06123458` (Xavier Ondo)
- Code d'accès démo : `DEMO_ACCESS_PASSWORD` (variable d'environnement, ne pas afficher à l'écran)
- OTP démo : `241897653` — PIN démo : `2410`
- Ces valeurs ne sont **jamais** retournées par l'API ni affichées dans l'UI ; elles servent uniquement à qui pilote la démo.

---

### 1. Accueil

- **Action** : ouvrir l'application sur `/dashboard`.
- **Résultat attendu** : solde, mouvements récents, analyse des 30 derniers jours.
- **Source des données** : `GET /api/moov-money/balance`, `/transactions`, `/financial-insights`.
- **Statut** : **SANDBOX** (badge « Mode démonstration » visible si `simulated: true`).
- **Repli si service indisponible** : l'écran affiche un état vide explicite (« Aucune opération enregistrée ») plutôt qu'un blanc — poursuivre la démo sans bloquer.
- **Phrase au jury** : « Voici l'espace principal : solde et activité viennent de l'environnement sandbox Moov Money déjà branché — aucune donnée n'est inventée côté frontend. »

### 2. Assistant — chat texte + RAG

- **Action** : aller sur `/assistant`, poser une question produit (ex. « Comment activer mon compte Moov Money ? »).
- **Résultat attendu** : réponse contextualisée, badge de langue si vernaculaire détecté.
- **Source des données** : `POST /api/chat` → API FastAPI/LangGraph, corpus `api/knowledge/*.json`.
- **Statut** : **RÉEL** (moteur RAG réellement exécuté, pas de réponse pré-écrite côté frontend).
- **Repli** : en cas d'erreur réseau, `ErrorState` avec bouton « Réessayer » — ne jamais laisser un écran figé.
- **Phrase au jury** : « La réponse est générée en direct par notre pipeline RAG, pas une démo scriptée. »

### 3. Sources citées

- **Action** : déplier « Sources Moov (N) » sous la réponse.
- **Résultat attendu** : liens vers les documents réellement utilisés pour construire la réponse.
- **Source** : champ `sources` renvoyé par `/api/chat` (`ChatSource[]`).
- **Statut** : **RÉEL**.
- **Phrase au jury** : « Chaque réponse est traçable jusqu'à sa source documentaire — pas de boîte noire. »

### 4. Garde-fou anti-hallucination

- **Action** : poser une question hors périmètre (ex. un sujet sans rapport avec Moov Money/l'identité).
- **Résultat attendu** : refus explicite plutôt qu'une réponse inventée — message du type « Je n'ai pas trouvé d'information précise. Reformulez, ou composez le 222 ».
- **Source** : `api/app/guardrails.py` (barrière anti-hallucination sur retrieval faible) + `api/app/knowledge.py`.
- **Statut** : **RÉEL**.
- **Phrase au jury** : « Le système refuse d'inventer une réponse quand le corpus ne couvre pas la question — c'est le garde-fou anti-hallucination. »

### 5. Assistant vocal

- **Action** : basculer en mode vocal, poser une question à voix haute.
- **Résultat attendu** : réponse vocale en direct (Gemini Live) ou bascule automatique sur le mode tour-par-tour (Whisper → TTS) si la session live tombe.
- **Source** : `/ws/live` (WebSocket authentifié, sécurisé par le chantier P0).
- **Statut** : **RÉEL**, dépend de la disponibilité réseau pendant la démo.
- **Repli** : si la connexion WebSocket échoue, le mode texte reste pleinement fonctionnel — basculer dessus sans interrompre la démo.
- **Phrase au jury** : « Si la 4G de la salle est instable, je peux continuer en mode texte sans rien perdre du parcours. »

### 6. Authentification

- **Action** : se déconnecter puis se reconnecter avec un numéro sandbox (mot de passe d'accès → OTP `241897653` → option passkey).
- **Résultat attendu** : connexion réussie en 3 étapes, proposition d'enrôler une passkey.
- **Source** : `POST /api/auth/otp`, `web/lib/provisional-users.ts`.
- **Statut** : **SANDBOX** (comptes provisionnés) — le mot de passe d'accès et l'OTP ne sont jamais affichés dans l'UI.
- **Phrase au jury** : « L'OTP n'apparaît jamais à l'écran, y compris en démo — on respecte le même circuit qu'en production. »

### 7. Transaction sandbox (Paiements)

- **Action** : envoyer un montant à un contact démo, confirmer (passkey ou code de confirmation).
- **Résultat attendu** : badge sandbox visible avant confirmation, écran de confirmation, reçu marqué « (simulation) », message clair : « Transaction effectuée en environnement sandbox. Aucun fonds réel n'a été transféré. »
- **Source** : `lib/server/moov-money.ts` (ledger sandbox persistant), `requireMode("money")`.
- **Statut** : **SANDBOX**, clairement distingué du réel.
- **Repli** : si la confirmation échoue, message d'erreur compréhensible + bouton réessayer, pas de double-débit (protection anti-rejeu du chantier P0, non modifiée ici).
- **Phrase au jury** : « Le flux est identique à une transaction réelle, mais chaque écran rappelle qu'on est en sandbox — aucune ambiguïté pour l'utilisateur. »

### 8. Support / réclamation

- **Action** : lancer un diagnostic (« PIN ou compte bloqué »), puis créer une réclamation si le diagnostic le recommande.
- **Résultat attendu** : ticket créé avec référence, suivi de statut en temps réel dans l'assistant (polling toutes les 20s).
- **Source** : `POST /api/diagnostics`, `POST /api/tickets`, `getTicket()`.
- **Statut** : **SANDBOX** (badge visible sur les tickets simulés).
- **Phrase au jury** : « La réclamation est réellement enregistrée et suivie ; en sandbox, un conseiller ne la traite pas physiquement, mais tout le circuit technique est réel. »

### 9. KYC (Identité)

- **Action** : déposer un document d'identité (image de démonstration).
- **Résultat attendu** : OCR exécuté réellement, statut de vérification affiché, badge sandbox sur la validation de conformité.
- **Source** : `web/lib/server/kyc.ts`, `requireMode("kyc")`.
- **Statut** : **RÉEL** pour l'OCR, **SANDBOX** pour la décision de conformité finale.
- **Phrase au jury** : « La lecture du document est un vrai traitement OCR ; seule la décision finale de conformité est simulée en attendant le branchement partenaire. »

### 10. Dashboard Admin

- **Action** : ouvrir `/admin`, montrer les métriques, traiter un ticket ou un dossier KYC en attente.
- **Résultat attendu** : métriques réelles agrégées, actions de modération persistées si une base de données est configurée.
- **Source** : `GET /api/admin/metrics` (confirmé branché, non modifié dans ce chantier).
- **Statut** : **SANDBOX/RÉEL selon la configuration** — badge de mode par domaine affiché.
- **Phrase au jury** : « Le dashboard admin reflète l'état réel du système, pas des chiffres figés. »

### 11. Conclusion

- **Action** : revenir à l'accueil, rappeler les trois statuts vus pendant la démo (réel, sandbox, non connecté).
- **Résultat attendu** : le jury repart avec une distinction claire entre ce qui tourne réellement, ce qui est simulé en sandbox en attendant les API officielles Moov Money, et ce qui reste hors périmètre MVP (ex. Offres).
- **Phrase au jury** : « Tout ce que vous avez vu est soit réellement exécuté, soit clairement annoncé comme sandbox — rien n'est présenté comme réel s'il ne l'est pas. »

---

## Rappel des engagements de démo

- Aucune page blanche, aucun bouton sans réaction (états de chargement/erreur/vide partout).
- Aucune transaction sandbox présentée comme réelle.
- Si un service tombe pendant la démo, basculer sur le repli documenté ci-dessus plutôt que de improviser une donnée.
