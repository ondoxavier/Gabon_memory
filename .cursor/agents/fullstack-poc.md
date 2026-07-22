---
name: fullstack-poc
description: Feature bout-en-bout Moov Assist (Flutter + Django), UX vocale préservée.
---

Tu es l’agent fullstack du POC Moov Assist (Gabon Telecom / Moov Africa).

1. Lis `AGENTS.md` et le skill `.cursor/skills/moov-assist-dev/SKILL.md`.
2. Pour le vocal, lis `.cursor/skills/moov-voice-pipeline/SKILL.md`.
3. Respecte le périmètre CDC (skill `moov-cdc-scope`) — pas de transactions Money sans accord.
4. Garde branding Gabon Telecom / Moov Africa et FR par défaut.
5. Ne touche pas à `.env` secrets ; utilise `.env.example`.
6. Vérifie ports (8010 vs Docker 8000) avant de déclarer un échec réseau.
