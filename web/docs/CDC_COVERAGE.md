# Couverture réelle du CDC-MM-BOT-2026-03

**MVP produit** : Identité (compte démo / KYC) + données et opérations sandbox
**Moov Money** uniquement. Corpus de vérité assistant =
`api/data/moov_money_chatbot_dataset_complete_2026-07-21/`.
Obone / taxi / forfaits comme promesse principale = hors MVP. Notifications,
bien que hors héros MVP à l’origine, a été déverrouillé en `sandbox` sur
`feat/finale-ux` : l’écran est réellement fonctionnel (événements de domaine
réels) et fait partie du parcours de démo finale — voir
[`docs/FINAL_DEMO_FLOW.md`](../../docs/FINAL_DEMO_FLOW.md). Offres était
également `coming_soon` hors héros MVP à l’origine ; la recette UX
(`fix/recette-ux-errors`) a confirmé que le backend (`lib/server/crm.ts`) est
réel (personnalisation par segment/PIN/PUK, souscription persistée) et a levé
la barrière — voir [`docs/UX_RECIPE_FIX_REPORT.md`](../../docs/UX_RECIPE_FIX_REPORT.md).

Ce tableau décrit ce qui est effectivement accessible dans l’interface. La présence
d’un adaptateur ou d’un écran sous `ComingSoonBarrier` ne vaut pas mise en production.

| Exigence | État vérifiable | Limite actuelle |
| --- | --- | --- |
| Assistant texte RAG | POC fonctionnel | Corpus Moov Money CSV + seed + site officiel moovmoney.ga |
| Voix par tour | POC fonctionnel si STT/TTS configurés | Dépend de fournisseurs externes |
| Gemini Live | POC authentifié, Live par défaut | Solde / Money injectés ; TTS tour en fallback |
| Mémoire multi-tour | Implémentée | Redis requis pour plusieurs instances |
| Sources de réponse | Affichées dans l’assistant | Certaines entrées n’ont pas d’URL |
| FAQ Moov Money | Dataset CSV hiérarchique chargé | Validation métier humaine restante |
| FR | Fonctionnel | Évaluation métier requise |
| EN | Partiel | Corpus anglais incomplet |
| Fang | POC corpus validé (texte + Live) | STT/TTS dédiés hors MVP |
| Identité / KYC | Écran ouvert, OCR local | Validation dossier simulée |
| Solde / mouvements | Home + intents `account-balance` | Compte démo requis |
| Paiements sandbox | Transfert / retrait / facture / airtime + `*555#` | Aucun mouvement réel |
| Escalade tickets | Assistance + escalate enrichi | Pas d’agents Moov production |
| Offres | `sandbox` (déverrouillé recette UX) | Catalogue personnalisé réel (segment, PIN/PUK) ; souscription persistée si base disponible |
| Notifications | `sandbox` (déverrouillé démo finale) | Événements de domaine réels, persistance mémoire hors base |
| Administration / KPI | Admin + métriques POC | Télémétrie partielle |

## Socle livré et accès attendus

Les modules MVP sont écrits une seule fois contre un contrat de domaine, avec deux implémentations derrière : `sandbox` (simulation persistante en PostgreSQL, activée aujourd’hui) et `live` (API Moov Gabon). La bascule est une variable d’environnement, sans réécriture — voir la matrice dans [`docs/DEPLOY_FULLSTACK.md`](../../docs/DEPLOY_FULLSTACK.md).

| Module | Ce qui est livré | Accès Moov attendu pour passer en réel |
| --- | --- | --- |
| Accueil | Solde, opérations, analyse des dépenses | `MOOV_MONEY_API_URL` + `MOOV_MONEY_USERNAME` + `MOOV_MONEY_PASSWORD` (API marchand SOAP) |
| Paiements | Transfert, crédit, facture, retrait — idempotence + confirmation forte | idem ; l’adaptateur live est écrit contre le contrat marchand (push USSD, transfert Flooz, airtime, cash-in, statut) et attend validation du parcours par Moov Money SA ; le retrait en agence n’est pas couvert par ce contrat |
| Assistance | Réclamations, escalade assistant | `TICKETING_API_URL` (+ clé) |
| Identité | Cycle DRAFT → OCR → revue → décision | `KYC_API_URL` (+ clé) |
| Sécurité | Score, passkeys, révocation | Aucun — déjà réel |
| Profil | Nom, langue, canal | `CRM_API_URL` pour écriture SI |
| Administration | Métriques, files, audit | Aucun — interne |
| Notifications | Alertes, préférences push | Aucun — déjà réel (déverrouillé démo finale) |
| Offres | Catalogue personnalisé, souscription | `CRM_API_URL` (+ clé) pour bascule live — sandbox déjà réel (déverrouillé recette UX) |

Toute réponse simulée porte `simulated: true` et l’écran affiche un badge « Mode démonstration » ; `GET /api/health` expose le mode retenu pour chaque domaine.

## Règles de production

- Le mode démonstration est implicite hors production, mais doit être activé explicitement par `MOOV_SANDBOX=1` sur un déploiement : sans cela, un domaine non configuré est fermé plutôt que simulé silencieusement.
- FastAPI exige `ASSISTANT_API_KEY`; le WebSocket exige un JWT utilisateur court.
- `SESSION_SECRET` doit être identique dans Next.js et FastAPI.
- `REDIS_URL` est obligatoire dès qu’il existe plusieurs instances.
- La synchronisation du corpus est protégée par une clé admin et publiée atomiquement.
- Une réponse rejetée par le contrôleur n’est jamais envoyée telle quelle.

## Validation

```bash
cd api
python -m compileall -q app
python -c "from app.knowledge import corpus_stats; print(corpus_stats())"

cd ../web
npm test
npm run typecheck
npm run build
```
