---
name: moov-knowledge
description: >-
  Maintains the Moov Money knowledge base: FAQ seed JSON, scrape of the official
  site moovmoney.ga, hierarchical RAG over data/ Moov Money CSVs, and sync commands.
  Use when updating FAQ answers, syncing website content, or improving retrieval.
---

# Base de connaissances Moov

## Sources (produit FastAPI)

| Couche | Chemin |
|--------|--------|
| Seed | `api/knowledge/seed_faq.json` |
| Scrape | `api/knowledge/scraped.json` (site officiel `moovmoney.ga`, `MOOV_SITE_URL`) |
| Corpus hiérarchique | `data/moov_money_chatbot_dataset_complete_2026-07-21/*.csv` |

## Retrieval hiérarchique (`api/app/knowledge.py`)

1. **Intent** — `moov_money_intents_*.csv` (utterances)
2. **Filtrage** — docs du même intent / catégorie
3. **Ranking multi-couches** — FAQ → knowledge → pricing → procedure → support (+ seed/scraped)

CSVs exploités : FAQ, knowledge, procedures (agrégées), pricing, support, anomalies (prudence tarif).

## Commandes

```bash
# Stats corpus
curl -s http://127.0.0.1:8020/api/knowledge/stats

# Sync site → scraped.json + reload
curl -X POST http://127.0.0.1:8020/api/knowledge/sync

# Test retrieve
curl -s http://127.0.0.1:8020/api/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"frais de retrait Moov Money","language":"fr","includeAudio":false}'
```

## POC Django (référence)

- Seed : `poc-flutter-django/backend/knowledge/seed_faq.json`
- `manage.py seed_knowledge` / `--sync-web`

## FAQ linguiste (`data/lexicons copy/`)

Les FAQ `ok` (+ draft avec `answer_fang_ntumu`) sont dans le RAG canned. **STT/TTS n’ajoutent pas de connaissance métier** — voir `data/cabine/` pour la voix native.

## Règles de contenu

- Toujours FR + `content_en` quand c’est de l’info usager (seed)
- Ne pas inventer tarifs — corpus pricing + anomalies en garde-fou
- Citer sources officielles : `moovmoney.ga` d'abord (site Moov Money), `moov-africa.ga` pour l'opérateur, 222
