---
name: moov-cdc-scope
description: >-
  Aligns Moov Assist work with the Kimba Connect CDC (CDC-MM-BOT-2026-03): what
  is in the POC vs deferred if retained. Use when prioritizing features,
  estimating scope, writing product copy, or deciding whether to implement
  Moov Money transactions, escalation, or vernacular languages.
---

# Alignement cahier des charges

Référence : `cdc-assistant-moov.pdf` — Moov Money SA, programme Kimba Connect.

## MVP actuel (livrer / renforcer)

- **Identité** : login démo OTP + module KYC sandbox
- **Moov Money** : solde, historique, FAQ/knowledge CSV
  (`api/data/moov_money_chatbot_dataset_complete_2026-07-21/`), opérations sandbox
  (transfert / retrait / facture / airtime) avec confirmation `*555#` — jamais de PIN en chat
- Assistant vocal (Live) + texte optionnel, FR + EN ; Fang = corpus POC
- Escalade ticket si souci Money / demande conseiller
- Branding Gabon Telecom / Moov Africa

## Hors héros MVP (ne pas mettre en avant)

- Catalogue Offres / Notifications (écrans `coming_soon`)
- Storytelling Obone / mobilité / taxi
- Forfaits telecom comme promesse principale (orienter `*222#` ou agent)

## Suite si POC retenu (ne pas implémenter sans accord)

1. Corpus NLU 200+ intents + vector store
2. Transactions Moov Money réelles (PIN/biométrie, conformité) : l'adaptateur live existe (`web/lib/server/moov-merchant/`, contrat marchand SOAP, `MOOV_MONEY_API_URL` + identifiants), mais son activation reste soumise à l'accord de Moov Money SA
3. Escalade agent Huawei / ticketing production
4. STT/TTS Fang & Myene complets
5. Canaux Huawei mini-app, WhatsApp, widget web
6. Dashboard monitoring / CSAT

## Règle de décision

Si une demande utilisateur tombe hors MVP Identité + Moov Money :

1. Le dire clairement
2. Orienter vers `*222#` / agent ou stub « bientôt »
3. Demander validation avant élargissement du périmètre
