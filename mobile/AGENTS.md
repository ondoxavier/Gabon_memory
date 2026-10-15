# Moov Assist mobile (React Native / Expo)

Application client Android (iOS plus tard) : page d'accueil, connexion, espace client (Ayem en Live et par écrit, compte).

## Règles

- Expo SDK 57 : lire la documentation de la version (`https://docs.expo.dev/versions/v57.0.0/`, index `https://docs.expo.dev/llms.txt`) avant toute API Expo ou React Native. Ajouter un paquet avec `npx expo install`.
- `android/` et `ios/` sont générés (`npx expo prebuild`) et ignorés par git : configurer par `app.json` et les plugins, jamais à la main.
- Aucun secret dans l'application : elle passe par les routes `/api/*` du web avec le jeton de session (`x-client-type: mobile`), puis par `/ws/live` avec un jeton Live.
- Règles voix du dépôt (AGENTS.md racine) : l'audio vient toujours de l'API ; aucune synthèse vocale locale (`tests/voice-rules.test.ts`).
- `src/lib/shared/` est une copie de `web/lib/` : la garder identique (testé).
- `patches/` : correctif de `react-native-audio-api` (micro en mode communication vocale) ; à reporter à chaque montée de version de ce paquet.
- `modules/ayem-express/` : module natif local (Kotlin) de la fenêtre Ayem hors de l'application (tuile, widget, raccourcis, assistant du téléphone, mot d'éveil). Point d'entrée `index.ts` : composant « main » (expo-router) et « express » (`src/express/`). Le micro est partagé (`src/lib/mic.ts`) : la fenêtre coupe le Live de l'application.
- Phrases de la fenêtre : `scripts/build_express_clips.py` (voix d'Ayem, jamais de synthèse locale) régénère `assets/express/` et `src/express/sources.ts`.

## Commandes

```bash
npm test             # tests hors appareil
npx tsc --noEmit     # types
npm run apk          # APK signé → web/public/download/
cd android && ./gradlew :ayem-express:testDebugUnitTest   # mot d'éveil (après prebuild)
```
