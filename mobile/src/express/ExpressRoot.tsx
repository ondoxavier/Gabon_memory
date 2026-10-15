import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { SessionProvider } from "../lib/session";
import ExpressSheet from "./ExpressSheet";

/**
 * Racine de la fenêtre Ayem (composant « express »), affichée par l'activité
 * transparente d'Android au-dessus de l'écran en cours. Même moteur JavaScript et
 * même session que l'application : aucune nouvelle connexion n'est demandée.
 */
export default function ExpressRoot() {
  return (
    <SafeAreaProvider style={{ backgroundColor: "transparent" }}>
      <SessionProvider>
        <StatusBar style="light" />
        <ExpressSheet />
      </SessionProvider>
    </SafeAreaProvider>
  );
}
