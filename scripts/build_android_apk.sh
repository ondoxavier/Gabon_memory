#!/usr/bin/env bash
# Construit l'APK Android de Moov Assist (React Native / Expo, dossier mobile/)
# et le dépose dans web/public/download/ : le site le sert tel quel.
#
# Signature : clé de publication conservée hors dépôt (mobile/credentials/,
# ignoré par git). Elle est créée au premier passage puis réutilisée : sans
# elle, une nouvelle version ne s'installe plus par-dessus l'ancienne.
# Variables facultatives : MOOV_ANDROID_KEYSTORE, MOOV_ANDROID_KEYSTORE_PASSWORD,
# MOOV_ANDROID_KEY_ALIAS, MOOV_ANDROID_KEY_PASSWORD, EXPO_PUBLIC_WEB_URL,
# EXPO_PUBLIC_API_URL.
#
# MOOV_LOCAL_TEST=1 : APK d'essai contre le web (:3000) et l'API (:8020) locaux,
# joints par `adb reverse` ; déposé dans mobile/build-local/, jamais publié.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APP="$ROOT/mobile"
OUT_DIR="$ROOT/web/public/download"
CREDS="$APP/credentials"

export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
if [[ -z "${JAVA_HOME:-}" && -d "/Applications/Android Studio.app/Contents/jbr/Contents/Home" ]]; then
  # Le JDK d'Android Studio (21) : Gradle refuse les JDK trop récents.
  export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
fi
export PATH="$JAVA_HOME/bin:$PATH"

ARCHS="arm64-v8a,armeabi-v7a"
if [[ "${MOOV_LOCAL_TEST:-}" == "1" ]]; then
  export EXPO_PUBLIC_WEB_URL="${EXPO_PUBLIC_WEB_URL:-http://localhost:3000}"
  export EXPO_PUBLIC_API_URL="${EXPO_PUBLIC_API_URL:-http://localhost:8020}"
  ARCHS="arm64-v8a"
  OUT_DIR="$APP/build-local"
fi

cd "$APP"
[[ -d node_modules ]] || npm ci

# --- Clé de signature ---------------------------------------------------------
KEYSTORE="${MOOV_ANDROID_KEYSTORE:-$CREDS/moov-assist-release.jks}"
PROPS="$CREDS/keystore.properties"
if [[ -z "${MOOV_ANDROID_KEYSTORE_PASSWORD:-}" ]]; then
  if [[ ! -f "$PROPS" ]]; then
    mkdir -p "$CREDS"
    PASS="$(openssl rand -hex 24)"
    printf 'storePassword=%s\nkeyAlias=moov-assist\nkeyPassword=%s\n' "$PASS" "$PASS" > "$PROPS"
    chmod 600 "$PROPS"
  fi
  MOOV_ANDROID_KEYSTORE_PASSWORD="$(sed -n 's/^storePassword=//p' "$PROPS")"
  MOOV_ANDROID_KEY_ALIAS="$(sed -n 's/^keyAlias=//p' "$PROPS")"
  MOOV_ANDROID_KEY_PASSWORD="$(sed -n 's/^keyPassword=//p' "$PROPS")"
fi
MOOV_ANDROID_KEY_ALIAS="${MOOV_ANDROID_KEY_ALIAS:-moov-assist}"
MOOV_ANDROID_KEY_PASSWORD="${MOOV_ANDROID_KEY_PASSWORD:-$MOOV_ANDROID_KEYSTORE_PASSWORD}"
if [[ ! -f "$KEYSTORE" ]]; then
  mkdir -p "$(dirname "$KEYSTORE")"
  keytool -genkeypair -noprompt -storetype PKCS12 -keystore "$KEYSTORE" \
    -alias "$MOOV_ANDROID_KEY_ALIAS" -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$MOOV_ANDROID_KEYSTORE_PASSWORD" -keypass "$MOOV_ANDROID_KEY_PASSWORD" \
    -dname "CN=Moov Assist, OU=Demonstration, C=GA"
  echo "Clé de signature créée : $KEYSTORE (à sauvegarder, hors dépôt)."
fi

# --- Projet natif généré puis APK ---------------------------------------------
npx expo prebuild --platform android --clean --no-install
cd android
# Téléchargement léger : code réduit par R8, ressources inutilisées retirées,
# bibliothèques natives compressées dans l'APK (ARM 64 et 32 bits, téléphones d'entrée de gamme compris).
./gradlew assembleRelease --no-daemon \
  -PreactNativeArchitectures="$ARCHS" \
  -Pandroid.enableMinifyInReleaseBuilds=true \
  -Pandroid.enableShrinkResourcesInReleaseBuilds=true \
  -Pexpo.useLegacyPackaging=true \
  -Pandroid.injected.signing.store.file="$KEYSTORE" \
  -Pandroid.injected.signing.store.password="$MOOV_ANDROID_KEYSTORE_PASSWORD" \
  -Pandroid.injected.signing.key.alias="$MOOV_ANDROID_KEY_ALIAS" \
  -Pandroid.injected.signing.key.password="$MOOV_ANDROID_KEY_PASSWORD"

APK="$APP/android/app/build/outputs/apk/release/app-release.apk"
"$ANDROID_HOME/build-tools/$(ls "$ANDROID_HOME/build-tools" | sort -V | tail -1)/apksigner" verify "$APK"

# --- Dépôt pour le site --------------------------------------------------------
mkdir -p "$OUT_DIR"
if [[ "${MOOV_LOCAL_TEST:-}" == "1" ]]; then
  cp "$APK" "$OUT_DIR/moov-assist-local.apk"
  echo "APK d'essai local : $OUT_DIR/moov-assist-local.apk (web $EXPO_PUBLIC_WEB_URL, API $EXPO_PUBLIC_API_URL)"
  exit 0
fi
cp "$APK" "$OUT_DIR/moov-assist.apk"
VERSION="$(node -p "require('$APP/app.json').expo.version")"
VERSION_CODE="$(node -p "require('$APP/app.json').expo.android.versionCode")"
SIZE="$(stat -f%z "$OUT_DIR/moov-assist.apk" 2>/dev/null || stat -c%s "$OUT_DIR/moov-assist.apk")"
SHA="$(shasum -a 256 "$OUT_DIR/moov-assist.apk" | cut -d' ' -f1)"
cat > "$OUT_DIR/moov-assist.json" <<JSON
{
  "version": "$VERSION",
  "versionCode": $VERSION_CODE,
  "file": "/download/moov-assist.apk",
  "bytes": $SIZE,
  "sha256": "$SHA",
  "builtAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
}
JSON
echo "APK prêt : $OUT_DIR/moov-assist.apk ($((SIZE / 1048576)) Mo, version $VERSION)"
