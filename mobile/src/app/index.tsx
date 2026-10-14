import { StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import PersonaAvatar from "../components/PersonaAvatar";
import { Button, MoovLogo } from "../components/ui";
import { useSession } from "../lib/session";
import { colors } from "../theme";

/** Accueil sobre : logo, les quatre visages, une promesse, un bouton. */
export default function Landing() {
  const router = useRouter();
  const { status } = useSession();
  const enter = () => router.push(status === "signedIn" ? "/assistant" : "/connexion");

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.top}>
        <MoovLogo height={44} />
      </View>

      <View style={styles.center}>
        <View style={styles.faces} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <PersonaAvatar id="obiang" size={52} />
          <PersonaAvatar id="ayem" size={120} ring />
          <PersonaAvatar id="moussavou" size={52} />
        </View>
        <Text style={styles.title} accessibilityRole="header">
          Parlez à Ayem.
        </Text>
        <Text style={styles.lead}>Votre compte Moov Money, à la voix. En français, fang, yipunu ou myènè.</Text>
      </View>

      <View style={styles.bottom}>
        <Button label="Commencer" onPress={enter} />
        <Text style={styles.foot}>Service de démonstration</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.white, paddingHorizontal: 24 },
  top: { alignItems: "center", paddingTop: 12 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16 },
  faces: { flexDirection: "row", alignItems: "center", gap: 14, marginBottom: 8 },
  title: { fontSize: 34, fontWeight: "900", color: colors.navy, textAlign: "center" },
  lead: { fontSize: 17, lineHeight: 24, color: colors.muted, textAlign: "center", maxWidth: 320 },
  bottom: { gap: 12, paddingBottom: 16 },
  foot: { color: colors.muted, fontSize: 12, textAlign: "center" },
});
