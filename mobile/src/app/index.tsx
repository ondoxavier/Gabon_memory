import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import PersonaAvatar from "../components/PersonaAvatar";
import { Button, Card, DemoBadge, MoovLogo } from "../components/ui";
import { useSession } from "../lib/session";
import { colors, radius } from "../theme";

/** Parcours et repères repris de la page d'accueil web (`web/components/WelcomeScreen.tsx`). */
const JOURNEY = [
  { n: "01", title: "Parlez", text: "Exprimez-vous librement." },
  { n: "02", title: "Comprenez", text: "Le système analyse et comprend." },
  { n: "03", title: "Agissez", text: "Réalisez vos opérations sans effort." },
  { n: "04", title: "Suivez", text: "Gardez un œil sur vos services." },
] as const;

const FEATURES = [
  { icon: "chatbubbles-outline", title: "À la voix ou par écrit", text: "Parlez ou écrivez, comme vous préférez." },
  { icon: "people-outline", title: "Quatre visages", text: "Ayem en français, OBIANG en fang, MOUSSAVOU en yipunu, IGONDJO en myènè." },
  { icon: "keypad-outline", title: "Code PIN protégé", text: "Jamais demandé dans la conversation." },
  { icon: "headset-outline", title: "Conseiller sur demande", text: "Ayem ouvre un dossier, un conseiller vous recontacte." },
] as const;

const TRUST = [
  { icon: "key-outline", text: "Confirmation par *555#" },
  { icon: "language-outline", text: "Accueil en français, fang, yipunu et myènè" },
  { icon: "headset-outline", text: "Conseiller sur demande" },
] as const;

export default function Landing() {
  const router = useRouter();
  const { status } = useSession();
  const enter = () => router.push(status === "signedIn" ? "/assistant" : "/connexion");

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.page}>
        <View style={styles.nav}>
          <MoovLogo height={40} />
          <View style={styles.livePill}>
            <View style={styles.liveDot} />
            <Text style={styles.livePillText}>Service de démonstration</Text>
          </View>
        </View>

        <View style={styles.hero}>
          <DemoBadge label="Mode démonstration sécurisé" />
          <Text style={styles.eyebrow}>Moov Money présente Ayem</Text>
          <Text style={styles.title} accessibilityRole="header">
            Tout Moov.{"\n"}
            <Text style={styles.titleAccent}>En un battement.</Text>
          </Text>
          <Text style={styles.lead}>
            Avec <Text style={styles.bold}>Ayem</Text> (« connaître » en fang), gérez votre <Text style={styles.bold}>identité</Text> et
            votre portefeuille <Text style={styles.bold}>Moov Money</Text> : solde, envois et retraits en démonstration. Confirmation
            uniquement via <Text style={styles.bold}>*555#</Text>, jamais de PIN dans le chat.
          </Text>
          <Button label="Entrer dans Moov Assist" icon="arrow-forward" onPress={enter} />
          <View style={styles.trust}>
            {TRUST.map((t) => (
              <View key={t.text} style={styles.trustRow}>
                <Ionicons name={t.icon} size={16} color={colors.orangeStrong} />
                <Text style={styles.trustText}>{t.text}</Text>
              </View>
            ))}
          </View>
        </View>

        <View style={styles.visual} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View style={[styles.orbit, { width: 260, height: 260 }]} />
          <View style={[styles.orbit, { width: 200, height: 200 }]} />
          <PersonaAvatar id="ayem" size={132} ring />
          <View style={[styles.satellite, { top: 18, left: 34 }]}>
            <PersonaAvatar id="obiang" size={54} ring />
          </View>
          <View style={[styles.satellite, { top: 30, right: 30 }]}>
            <PersonaAvatar id="moussavou" size={54} ring />
          </View>
          <View style={[styles.satellite, { bottom: 10, right: 70 }]}>
            <PersonaAvatar id="igondjo" size={48} ring />
          </View>
          <View style={styles.chip}>
            <Text style={styles.chipTitle}>Ayem</Text>
            <Text style={styles.chipText}>Assistante virtuelle · vocale</Text>
          </View>
        </View>

        <View style={styles.features}>
          {FEATURES.map((f) => (
            <Card key={f.title} style={styles.feature}>
              <Ionicons name={f.icon} size={22} color={colors.orangeStrong} />
              <Text style={styles.featureTitle}>{f.title}</Text>
              <Text style={styles.featureText}>{f.text}</Text>
            </Card>
          ))}
        </View>

        <View style={styles.journey}>
          <Text style={styles.kicker}>MVP Identité + Moov Money</Text>
          <Text style={styles.h2}>De votre compte au portefeuille.</Text>
          <Text style={styles.body}>
            Ayem (Moov Assist) vous aide sur l’identité client et les données Moov Money : solde, historiques et opérations de
            démonstration. Un seul interlocuteur, à la voix ou par écrit.
          </Text>
          <View style={styles.steps}>
            {JOURNEY.map((s) => (
              <View key={s.n} style={styles.step}>
                <Text style={styles.stepN}>{s.n}</Text>
                <Text style={styles.stepTitle}>{s.title}</Text>
                <Text style={styles.stepText}>{s.text}</Text>
              </View>
            ))}
          </View>
        </View>

        <LinearGradient colors={[colors.navy, colors.navyDeep]} style={styles.cta}>
          <Text style={styles.ctaKicker}>Prêt à vous lancer</Text>
          <Text style={styles.ctaTitle}>Le futur de Moov Money commence par votre voix.</Text>
          <Button label="Démarrer" icon="arrow-forward" onPress={enter} />
        </LinearGradient>

        <Text style={styles.foot}>POC Kimba Connect · CDC-MM-BOT-2026-03 · MVP Identité + Moov Money</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.white },
  page: { paddingHorizontal: 20, paddingBottom: 40, gap: 28 },
  nav: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 8 },
  livePill: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: colors.surface },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.success },
  livePillText: { color: colors.text, fontSize: 12, fontWeight: "700" },
  hero: { gap: 16 },
  eyebrow: { color: colors.orangeStrong, fontWeight: "800", fontSize: 13, letterSpacing: 0.6, textTransform: "uppercase" },
  title: { color: colors.navy, fontSize: 40, lineHeight: 44, fontWeight: "900" },
  titleAccent: { color: colors.orangeStrong },
  lead: { color: colors.muted, fontSize: 16, lineHeight: 24 },
  bold: { fontWeight: "800", color: colors.text },
  trust: { gap: 10, marginTop: 4 },
  trustRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  trustText: { color: colors.text, fontSize: 14, flexShrink: 1 },
  visual: { height: 300, alignItems: "center", justifyContent: "center" },
  orbit: { position: "absolute", borderRadius: 999, borderWidth: 1, borderColor: "rgba(255,106,0,0.25)" },
  satellite: { position: "absolute" },
  chip: {
    position: "absolute",
    bottom: 6,
    left: 16,
    backgroundColor: colors.white,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  chipTitle: { fontWeight: "800", color: colors.text },
  chipText: { color: colors.muted, fontSize: 12 },
  features: { gap: 12 },
  feature: { gap: 6 },
  featureTitle: { fontSize: 16, fontWeight: "800", color: colors.text },
  featureText: { color: colors.muted, lineHeight: 20 },
  journey: { gap: 12 },
  kicker: { color: colors.blue, fontWeight: "800", fontSize: 12, textTransform: "uppercase", letterSpacing: 0.6 },
  h2: { fontSize: 26, fontWeight: "900", color: colors.navy },
  body: { color: colors.muted, fontSize: 15, lineHeight: 22 },
  steps: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  step: { width: "47%", flexGrow: 1, backgroundColor: colors.surface, borderRadius: radius.md, padding: 14, gap: 4 },
  stepN: { color: colors.orangeStrong, fontWeight: "900" },
  stepTitle: { fontWeight: "800", color: colors.text, fontSize: 16 },
  stepText: { color: colors.muted, fontSize: 13 },
  cta: { borderRadius: radius.xl, padding: 22, gap: 14 },
  ctaKicker: { color: "#FFB27A", fontWeight: "800", fontSize: 13 },
  ctaTitle: { color: colors.white, fontSize: 22, fontWeight: "900", lineHeight: 28 },
  foot: { color: colors.muted, fontSize: 11, textAlign: "center" },
});
