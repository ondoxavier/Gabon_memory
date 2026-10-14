# Moov Assist mobile (React Native / Expo)

Application client Android (iOS plus tard) : page d'accueil, connexion, espace client (Ayem en Live et par écrit, compte).

## Règles

- Expo SDK 57 : lire la documentation de la version (`https://docs.expo.dev/versions/v57.0.0/`, index `https://docs.expo.dev/llms.txt`) avant toute API Expo ou React Native. Ajouter un paquet avec `npx expo install`.
- `android/` et `ios/` sont générés (`npx expo prebuild`) et ignorés par git : configurer par `app.json` et les plugins, jamais à la main.
- Aucun secret dans l'application : elle passe par les routes `/api/*` du web avec le jeton de session (`x-client-type: mobile`), puis par `/ws/live` avec un jeton Live.
- Règles voix du dépôt (AGENTS.md racine) : l'audio vient toujours de l'API ; aucune synthèse vocale locale (`tests/voice-rules.test.ts`).
- `src/lib/shared/` est une copie de `web/lib/` : la garder identique (testé).
- `patches/` : correctif de `react-native-audio-api` (micro en mode communication vocale) ; à reporter à chaque montée de version de ce paquet.

## Commandes

```bash
npm test             # tests hors appareil
npx tsc --noEmit     # types
npm run apk          # APK signé → web/public/download/
```
