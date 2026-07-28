---
name: moov-knowledge
description: >-
  Maintains Moov Africa Gabon Telecom knowledge base: FAQ seed JSON, scrape of
  moov-africa.ga, hierarchical RAG over data/ Moov Money CSVs, and sync commands.
  Use when updating FAQ answers, syncing website content, or improving retrieval.
---

# Base de connaissances Moov

## Sources (produit FastAPI)

| Couche | Chemin |
|--------|--------|
| Seed | `api/knowledge/seed_faq.json` |
| Scrape | `api/knowledge/scraped.json` |
| Corpus hiérarchique | `data/moov_money_chatbot_dataset_complete_2026-07-21/*.csv` |

## Retrieval hiérarchique (`api/app/knowledge.py`)

Pipeline agent (`api/app/agent_graph.py`) :

1. **Web search** — `api/app/web_search.py` (Tavily ou DuckDuckGo, domaines Moov)
2. **RAG local** — intent → couches FAQ / knowledge / pricing / procedure / support
3. **Confront** — choisit `web_only` / `rag_only` / `hybrid` (tarifs → RAG)
4. Draft → critique (contrôle) → reformulation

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

## Règles de contenu

- Toujours FR + `content_en` quand c’est de l’info usager (seed)
- Ne pas inventer tarifs — corpus pricing + anomalies en garde-fou
- Citer sources officielles (`moovmoney.ga`, `moov-africa.ga`, 222)
