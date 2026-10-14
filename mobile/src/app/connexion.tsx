import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Button, MoovLogo } from "../components/ui";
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
      if (!phone.trim() || !password.trim()) return setError("Numéro et mot de passe requis.");
      setLoading(true);
      // Espaces de début et de fin retirés : le mot de passe attendu n'en comporte jamais.
      const failure = await requestCode(phone.trim(), password.trim());
      setLoading(false);
      if (failure) return setError(failure);
      setStep(1);
      return;
    }
    if (!code.trim()) return setError("Code requis.");
    setLoading(true);
    const failure = await verifyCode(phone.trim(), password.trim(), code.replace(/\s+/g, ""));
    setLoading(false);
    if (failure) return setError(failure);
    router.replace("/assistant");
  };

  const back = () => {
    if (step === 1) {
      setStep(0);
      setCode("");
      setError("");
    } else {
      router.replace("/");
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
          <Pressable accessibilityRole="button" accessibilityLabel="Retour" onPress={back} style={styles.back} hitSlop={10}>
            <Ionicons name="arrow-back" size={24} color={colors.text} />
          </Pressable>

          <View style={styles.logo}>
            <MoovLogo height={56} />
          </View>

          <Text style={styles.h1} accessibilityRole="header">
            {step === 0 ? "Connexion" : "Code de vérification"}
          </Text>

          {step === 0 ? (
            <View style={styles.form}>
              <TextInput
                style={styles.input}
                value={phone}
                onChangeText={(v) => setPhone(v.replace(/[^\d +]/g, ""))}
                placeholder="Numéro (06 XX XX XX)"
                placeholderTextColor={colors.muted}
                keyboardType="phone-pad"
                autoComplete="tel"
                textContentType="telephoneNumber"
                accessibilityLabel="Numéro de téléphone"
              />
              <View style={styles.passwordRow}>
                <TextInput
                  style={[styles.input, styles.passwordInput]}
                  value={password}
                  onChangeText={setPassword}
                  placeholder="Mot de passe d’accès"
                  placeholderTextColor={colors.muted}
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
            </View>
          ) : (
            <View style={styles.form}>
              <TextInput
                style={[styles.input, styles.otp]}
                value={code}
                onChangeText={(v) => setCode(v.replace(/[^\d ]/g, ""))}
                placeholder="••• ••• •••"
                placeholderTextColor={colors.muted}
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

          <Button label="Continuer" onPress={() => void next()} loading={loading} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.white },
  page: { padding: 24, gap: 20 },
  back: { alignSelf: "flex-start", paddingVertical: 4 },
  logo: { alignItems: "center", marginTop: 8 },
  h1: { fontSize: 26, fontWeight: "900", color: colors.navy, textAlign: "center" },
  form: { gap: 12 },
  input: {
    minHeight: 54,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    fontSize: 17,
    color: colors.text,
    backgroundColor: colors.surface,
  },
  passwordRow: { justifyContent: "center" },
  passwordInput: { paddingRight: 52 },
  eye: { position: "absolute", right: 6, width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  otp: { letterSpacing: 6, fontSize: 22, textAlign: "center" },
  error: { color: colors.danger, fontWeight: "700", textAlign: "center" },
});
