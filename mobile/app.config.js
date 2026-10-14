// app.json reste la configuration de référence. MOOV_LOCAL_TEST=1 produit une
// construction d'essai contre le web et l'API locaux (http://localhost, relayés
// par `adb reverse`) : le trafic en clair n'y est autorisé que dans ce cas,
// jamais dans l'APK publié.
const { withAndroidManifest } = require("expo/config-plugins");

function withLocalCleartext(config) {
  return withAndroidManifest(config, (mod) => {
    const application = mod.modResults.manifest.application?.[0];
    if (application) application.$["android:usesCleartextTraffic"] = "true";
    return mod;
  });
}

module.exports = ({ config }) => (process.env.MOOV_LOCAL_TEST === "1" ? withLocalCleartext(config) : config);
