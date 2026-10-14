# Moov Assist — Agents

## Structure monorepo

| Projet | Stack | Rôle |
|--------|-------|------|
| `web/` | Next.js (template GabonT) | UI produit — Live bidirectionnel + texte |
| `api/` | FastAPI + LangGraph | `/ws/live` Gemini Live · tour Whisper→ReAct→TTS |
| `api/app/telephony*.py` | LiveKit Agents (worker séparé) | Appels vocaux SIP → Ayem, voir `scripts/run_telephony_agent.sh` |
| `mobile/` | React Native (Expo) | Application client Android (iOS plus tard) : accueil, connexion, Live ; APK par `scripts/build_android_apk.sh` → `web/public/download/` |
| `poc-flutter-django/` | Flutter + Django | POC vocal de référence (ne pas mélanger) |

## Documentation

- Architecture assistant (réutilisable) : [`docs/ARCHITECTURE_ASSISTANT.md`](docs/ARCHITECTURE_ASSISTANT.md)

## Règles

- Ne **pas** servir le frontend React depuis FastAPI — deux services séparés.
- Branding Moov Money : logo officiel `web/public/brand/moov_money_logo.png` (source moovmoney.ga), orange + bleu ; ne pas utiliser le logo Gabon Telecom.
- Pages non branchées → `ComingSoonBarrier`.
- Auth démo : mot de passe d’accès (`DEMO_ACCESS_PASSWORD`) + OTP (jamais affiché dans l’UI) + numéros sandbox.
- Skills : `.cursor/skills/moov-assist-dev`, `moov-cdc-scope`, etc. (à relire après déplacement des chemins).

## Règles voix (non négociables)

Validées par Christian Beyeme le 8 octobre 2026. Elles valent pour les trois modes (texte, tour vocal Whisper, Live Gemini), en `teste` comme en production.

1. **OBIANG répond en fang avec un fichier audio.** Corpus de démonstration (`api/data/ayem_voix/`) ou lot 1 (`api/data/cabine/wav/ayem_fang/`). Jamais de synthèse à la volée quand le fichier existe ; une valeur recollée (solde) inconnue ou imprononçable devient un court silence, la valeur reste écrite.
2. **MOUSSAVOU répond en yipunu** (personnage et avatar), avec son fichier dès qu'il existe.
3. **AYEM répond strictement en français** dès que la phrase est du français littéral, quel que soit l'indice de langue envoyé par le client (même juste après un tour en fang). Un indice « fr » ne fait jamais taire OBIANG. Source unique : `api/app/language_rules.py` (`is_literal_french`, `resolve_language`).
4. **AYEM a toujours une voix de femme d'Afrique centrale.** Ordre : voix conçue Gemini « Ayem Gabon », clone ElevenLabs gabonais, voix préconstruite féminine guidée (`AYEM_VOICE_FR`). Toute voix masculine configurée est refusée (`FEMALE_PREBUILT_VOICES`). Repli du navigateur : voix française féminine uniquement (`web/lib/browser-voice.ts`), jamais pour une réponse fang ou yipunu.
5. **Les fichiers servis vivent sous `api/`** (l'image Railway ne contient que ce dossier), en WAV PCM mono lisible ; après toute nouvelle prise, relancer `scripts/lot1_bundle_api.py`.

Contrôles automatiques :

- `api/tests/test_voice_rules.py` (hors ligne, CI à chaque push : job « API et règles voix ») ;
- `api/scripts/check_voice_rules.py --api <url>` sur l'API déployée (CI sur `teste` et après chaque déploiement ; secrets `ASSISTANT_API_KEY` et `SESSION_SECRET`).

Toute modification de la chaîne voix ou toute fusion doit laisser ces deux contrôles au vert.

Quotas des tests : le trafic des contrôles est marqué « test » (en-tête `X-Moov-Usage: test` avec la clé service, jeton Live `usage: test`). L'API le compte à part (espace super administrateur, « Consommation du jour »), le sert depuis un cache de 24 h et le plafonne par jour (`VOICE_TEST_DAILY_BUDGET`, réglable à chaud). Plafond atteint : le contrôle sort avec le code 3, « non vérifié », sans jamais entamer le quota des clients.

## Ayem hors de l'application

Validé par Christian Beyeme le 15 octobre 2026 (lots 1 et 2 en priorité, mot d'éveil important, déverrouillage au moment de confirmer, PWA au maximum de ce que le navigateur permet).

- **Android** (`mobile/modules/ayem-express`, module Expo local) : fenêtre Ayem transparente par-dessus l'écran en cours (`ExpressActivity`, composant JavaScript « express », `mobile/src/express/`), ouverte par la tuile des réglages rapides, le widget, les raccourcis de l'icône, l'appui long quand Ayem est l'assistant numérique (intention `ASSIST`) et le mot d'éveil « Ok Ayem » (lot 3, expérimental : service au premier plan, modèle personnel de trois prononciations, détection sur le téléphone, rien n'est envoyé avant le mot). Réglages : Compte → Ayem partout.
- **Parcours** : écoute d'une phrase (fin de parole sur le téléphone), tour vocal `/api/voice` (JSON base64 accepté), réponse d'Ayem, récapitulatif et code *555#, reçu ; un signal et une phrase enregistrée d'Ayem à chaque étape (`mobile/assets/express`, `web/public/audio/express`, produits par `scripts/build_express_clips.py`, jamais de synthèse locale). Écran verrouillé : déverrouillage demandé seulement avant le code.
- **PWA** : raccourcis de l'icône (`/assistant?ayem=ecoute|envoyer|retrait|solde`), partage vers Moov Assist (texte, numéro, code marchand, fiche de contact) gardé dans le cache de l'appareil par le service worker (`/partage-ayem`). Le navigateur n'autorise ni écoute en arrière-plan ni fenêtre par-dessus une autre application.
- Tests : `mobile/tests/express.test.ts`, `web/tests/ayem-launch.test.ts`, mot d'éveil sur la JVM (`cd mobile/android && ./gradlew :ayem-express:testDebugUnitTest`, après `expo prebuild`).

## Passage en production

`teste` → `main` uniquement après le **contrôle qualité** (workflow QA, `scripts/qa_gate.py`) : API et web en ligne, APK servi intègre, règles voix, réactivité du Live (premier son sous 4 s). Il tourne après chaque Deploy réussi et sur chaque pull request vers `main` ; le rendre obligatoire dans la protection de `main`. L'API Railway est unique : un déploiement `teste` la met aussi à jour pour la production.
