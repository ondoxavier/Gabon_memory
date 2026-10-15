/**
 * Point d'entrée : l'application (expo-router, composant « main ») et la fenêtre
 * Ayem hors de l'application (composant « express », activité Android dédiée).
 */
import "expo-router/entry";
import { AppRegistry } from "react-native";
import ExpressRoot from "./src/express/ExpressRoot";

AppRegistry.registerComponent("express", () => ExpressRoot);
