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
| Fang / Myene | Non implémenté | Collecte et modèles linguistiques nécessaires |
| Diagnostic / tickets | Adaptateurs présents | Écrans encore bloqués |
| Paiements / airtime / factures | Adaptateurs présents | Écrans bloqués, API opérateur requise |
| KYC / OCR / passkeys | Adaptateurs présents | Écrans bloqués, intégrations requises |
| Administration / KPI | Partiel | Pas encore de télémétrie conversationnelle complète |
| NLU précision/rappel/F1 | Évaluation retrieval disponible | Jeu de test généré, non validé humainement |

## Règles de production

- Aucun mock sensible n’est accepté lorsque `NODE_ENV=production`.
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
