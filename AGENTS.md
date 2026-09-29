# Moov Assist — Agents

## Structure monorepo

| Projet | Stack | Rôle |
|--------|-------|------|
| `web/` | Next.js (template GabonT) | UI produit — Live bidirectionnel + texte |
| `api/` | FastAPI + LangGraph | `/ws/live` Gemini Live · tour Whisper→ReAct→TTS |
| `api/app/telephony*.py` | LiveKit Agents (worker séparé) | Appels vocaux SIP → Ayem, voir `scripts/run_telephony_agent.sh` |
| `poc-flutter-django/` | Flutter + Django | POC vocal de référence (ne pas mélanger) |

## Documentation

- Architecture assistant (réutilisable) : [`docs/ARCHITECTURE_ASSISTANT.md`](docs/ARCHITECTURE_ASSISTANT.md)

## Règles

- Ne **pas** servir le frontend React depuis FastAPI — deux services séparés.
- Branding Moov Money : logo officiel `web/public/brand/moov_money_logo.png` (source moovmoney.ga), orange + bleu ; ne pas utiliser le logo Gabon Telecom.
- Pages non branchées → `ComingSoonBarrier`.
- Auth démo : mot de passe d’accès (`DEMO_ACCESS_PASSWORD`) + OTP (jamais affiché dans l’UI) + numéros sandbox.
- Skills : `.cursor/skills/moov-assist-dev`, `moov-cdc-scope`, etc. (à relire après déplacement des chemins).
