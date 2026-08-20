# Couverture réelle du CDC-MM-BOT-2026-03

Ce tableau décrit ce qui est effectivement accessible dans l’interface. La présence
d’un adaptateur ou d’un écran sous `ComingSoonBarrier` ne vaut pas mise en production.

| Exigence | État vérifiable | Limite actuelle |
| --- | --- | --- |
| Assistant texte RAG | POC fonctionnel | Corpus métier à valider humainement |
| Voix par tour | POC fonctionnel si STT/TTS configurés | Dépend de fournisseurs externes |
| Gemini Live | POC authentifié, activation explicite | `auto` reste en mode tour en production |
| Mémoire multi-tour | Implémentée | Redis requis pour plusieurs instances |
| Sources de réponse | Affichées dans l’assistant | Certaines entrées n’ont pas d’URL |
| FAQ 200+ | Corpus chargé | Volume différent d’une validation de qualité |
| FR | Fonctionnel | Évaluation métier requise |
| EN | Partiel | Corpus anglais incomplet |
| Fang | POC corpus validé (texte + Live) + script démo Obone | STT/TTS dédiés, hors corpus → FR ; taxi hors périmètre |
| Parcours Obone (data / famille / escalade) | FAQ urgence + CTA `*555*4#` + escalade enrichie + KPI POC | Transfert réel et taxi = hors POC |
| Diagnostic / tickets | Écran Assistance ouvert, réclamations persistées | Aucune escalade vers le système d’agents Moov de production |
| Paiements / airtime / factures | Écran Paiements ouvert en mode démonstration | Aucun mouvement d’argent réel : attend `MOOV_MONEY_API_URL` + clé |
| KYC / OCR / passkeys | Écrans Identité et Sécurité ouverts, OCR local réel | Validation de dossier simulée : attend `KYC_API_URL` |
| Notifications / Offres / Profil | Écrans ouverts, flux et catalogue persistés | Catalogue issu du jeu de démonstration : attend `CRM_API_URL` |
| Administration / KPI | Écran Administration branché sur `/api/admin/metrics` | Télémétrie conversationnelle encore partielle |
| NLU précision/rappel/F1 | Évaluation retrieval disponible | Jeu de test généré, non validé humainement |

## Socle livré et accès attendus

Les neuf modules sont écrits une seule fois contre un contrat de domaine, avec deux implémentations derrière : `sandbox` (simulation persistante en PostgreSQL, activée aujourd’hui) et `live` (API Moov Gabon). La bascule est une variable d’environnement, sans réécriture — voir la matrice dans [`docs/DEPLOY_FULLSTACK.md`](../../docs/DEPLOY_FULLSTACK.md).

| Module | Ce qui est livré | Accès Moov attendu pour passer en réel |
| --- | --- | --- |
| Accueil | Solde, opérations, analyse des dépenses, notifications non lues | `MOOV_MONEY_API_URL` + `MOOV_MONEY_API_KEY` |
| Paiements | Transfert, crédit, facture avec clé d’idempotence, confirmation forte, débit et reçu | idem, plus la documentation des codes d’erreur opérateur |
| Assistance | Réclamations persistées, timeline, diagnostics, escalade assistant vers le même référentiel | `TICKETING_API_URL` (+ clé) et l’accord d’escalade vers les agents Moov |
| Identité | Cycle DRAFT → OCR → revue → décision, OCR local réel, pièces stockées | `KYC_API_URL` (+ clé) |
| Sécurité | Score calculé sur signaux réels, passkeys, révocation d’appareil, journal | Aucun — fonctionne déjà en réel |
| Notifications | Flux alimenté par les événements de domaine, marquage lu | `NOTIFICATIONS_API_URL` si Moov impose son canal push |
| Offres | Catalogue et personnalisation par segment, souscription | `CRM_API_URL` (+ clé) et le catalogue tarifaire officiel |
| Profil | Nom, langue, canal préféré propagé à l’assistant | `CRM_API_URL` pour l’écriture côté SI Moov |
| Administration | Métriques, files tickets et KYC, journal d’audit, accès par rôle | Aucun — périmètre interne |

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
