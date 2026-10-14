import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Button, DemoBadge, MoovLogo } from "../components/ui";
import { useSession } from "../lib/session";
import { colors, radius } from "../theme";

/**
 * Connexion de démonstration, identique au web : mot de passe d'accès et numéro,
 * puis code de vérification. Le code n'est jamais affiché par l'application.
 */
export default function Connexion() {
  const router = useRouter();
  const { requestCode, verifyCode } = useSession();
  const [step, setStep] = useState<0 | 1>(0);
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const next = async () => {
    setError("");
    if (step === 0) {
      if (!phone.trim() || !password.trim()) return setError("Renseignez votre numéro et le mot de passe d’accès.");
      setLoading(true);
      // Espaces de début et de fin retirés : le mot de passe attendu n'en comporte jamais.
      const failure = await requestCode(phone.trim(), password.trim());
      setLoading(false);
      if (failure) return setError(failure);
      setStep(1);
      return;
    }
    if (!code.trim()) return setError("Saisissez le code de vérification.");
    setLoading(true);
    const failure = await verifyCode(phone.trim(), password.trim(), code.replace(/\s+/g, ""));
    setLoading(false);
    if (failure) return setError(failure);
    router.replace("/assistant");
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
          <Pressable accessibilityRole="link" onPress={() => router.replace("/")} style={styles.back}>
            <Ionicons name="arrow-back" size={18} color={colors.text} />
            <Text style={styles.backText}>Accueil</Text>
          </Pressable>

          <View style={styles.logo}>
            <MoovLogo height={64} />
          </View>

          <View style={styles.steps}>
            {["Accès", "Vérification"].map((label, i) => (
              <View key={label} style={styles.stepItem}>
                <View style={[styles.stepBar, i <= step && styles.stepBarOn]} />
                <Text style={[styles.stepLabel, i <= step && styles.stepLabelOn]}>{label}</Text>
              </View>
            ))}
          </View>

          {step === 0 ? (
            <View style={styles.form}>
              <Text style={styles.h1} accessibilityRole="header">
                Connexion
              </Text>
              <DemoBadge />
              <Text style={styles.label}>Numéro de téléphone</Text>
              <TextInput
                style={styles.input}
                value={phone}
                onChangeText={(v) => setPhone(v.replace(/[^\d +]/g, ""))}
                placeholder="06 XX XX XX"
                keyboardType="phone-pad"
                autoComplete="tel"
                textContentType="telephoneNumber"
                accessibilityLabel="Numéro de téléphone"
              />
              <Text style={styles.hint}>Format local : 06 XX XX XX</Text>
              <Text style={styles.label}>Mot de passe d’accès</Text>
              <View style={styles.passwordRow}>
                <TextInput
                  style={[styles.input, styles.passwordInput]}
                  value={password}
                  onChangeText={setPassword}
                  placeholder="••••••••"
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="current-password"
                  accessibilityLabel="Mot de passe d’accès"
                />
                <Pressable
                  onPress={() => setShowPassword((v) => !v)}
                  style={styles.eye}
                  accessibilityRole="button"
                  accessibilityLabel={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                >
                  <Ionicons name={showPassword ? "eye-off-outline" : "eye-outline"} size={22} color={colors.muted} />
                </Pressable>
              </View>
              <Text style={styles.hint}>Communiqué avec votre accès à l’environnement de démonstration.</Text>
            </View>
          ) : (
            <View style={styles.form}>
              <Text style={styles.h1} accessibilityRole="header">
                Confirmez votre numéro
              </Text>
              <Text style={styles.body}>Saisissez le code de vérification associé à votre accès.</Text>
              <Text style={styles.label}>Code de vérification</Text>
              <TextInput
                style={[styles.input, styles.otp]}
                value={code}
                onChangeText={(v) => setCode(v.replace(/[^\d ]/g, ""))}
                placeholder="••• ••• •••"
                keyboardType="number-pad"
                maxLength={11}
                autoComplete="one-time-code"
                textContentType="oneTimeCode"
                accessibilityLabel="Code de vérification"
              />
            </View>
          )}

          {error ? (
            <Text style={styles.error} accessibilityLiveRegion="polite" accessibilityRole="alert">
              {error}
            </Text>
          ) : null}

          <View style={styles.actions}>
            <Button label={loading ? "Vérification…" : "Continuer"} icon="chevron-forward" onPress={() => void next()} loading={loading} />
            {step === 1 ? (
              <Button
                label="Retour"
                variant="secondary"
                onPress={() => {
                  setStep(0);
                  setCode("");
                  setError("");
                }}
              />
            ) : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.white },
  page: { padding: 20, gap: 20 },
  back: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", paddingVertical: 6 },
  backText: { color: colors.text, fontWeight: "700" },
  logo: { alignItems: "center" },
  steps: { flexDirection: "row", gap: 10 },
  stepItem: { flex: 1, gap: 6 },
  stepBar: { height: 4, borderRadius: 4, backgroundColor: colors.line },
  stepBarOn: { backgroundColor: colors.orange },
  stepLabel: { color: colors.muted, fontSize: 12, fontWeight: "700" },
  stepLabelOn: { color: colors.orangeStrong },
  form: { gap: 8 },
  h1: { fontSize: 26, fontWeight: "900", color: colors.navy, marginBottom: 4 },
  body: { color: colors.muted, fontSize: 15, lineHeight: 22 },
  label: { marginTop: 10, fontWeight: "800", color: colors.text },
  input: {
    minHeight: 52,
    borderWidth: 1.5,
    borderColor: colors.line,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    fontSize: 17,
    color: colors.text,
    backgroundColor: colors.surface,
  },
  passwordRow: { justifyContent: "center" },
  passwordInput: { paddingRight: 52 },
  eye: { position: "absolute", right: 6, width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  otp: { letterSpacing: 6, fontSize: 22, textAlign: "center" },
  hint: { color: colors.muted, fontSize: 12 },
  error: { color: colors.danger, fontWeight: "700", backgroundColor: "#FDECEA", padding: 12, borderRadius: radius.sm },
  actions: { gap: 10 },
});
