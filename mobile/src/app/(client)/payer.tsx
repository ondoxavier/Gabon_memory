import { useState } from "react";
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import PinSheet from "../../components/PinSheet";
import { pickContact } from "../../lib/contacts";
import { Button } from "../../components/ui";
import { BILL_PROVIDERS, isGabonPhone, normalizePhone, parseAmount, type Operation } from "../../lib/operations";
import { colors, radius } from "../../theme";

type Kind = "transfer" | "airtime" | "bill";

const CHOICES: { kind: Kind; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { kind: "transfer", label: "Envoyer", icon: "paper-plane-outline" },
  { kind: "airtime", label: "Crédit", icon: "phone-portrait-outline" },
  { kind: "bill", label: "Facture", icon: "receipt-outline" },
];

/** Opérations sobres : un choix, un formulaire court, la confirmation *555#. */
export default function Payer() {
  const [kind, setKind] = useState<Kind>("transfer");
  const [phone, setPhone] = useState("");
  /** Nom du contact choisi dans le répertoire du téléphone, affiché dans le récapitulatif. */
  const [contactName, setContactName] = useState("");
  const [provider, setProvider] = useState<string>(BILL_PROVIDERS[0]);
  const [reference, setReference] = useState("");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  const [operation, setOperation] = useState<Operation | null>(null);

  const reset = () => {
    setPhone("");
    setContactName("");
    setReference("");
    setAmount("");
    setError("");
  };

  const next = () => {
    setError("");
    const value = parseAmount(amount);
    if (!value) return setError("Montant invalide.");
    if (kind === "bill") {
      if (reference.trim().length < 4) return setError("Référence de facture trop courte.");
      return setOperation({ type: "bill", amount: value, provider, reference: reference.trim() });
    }
    if (!isGabonPhone(phone)) return setError("Numéro gabonais invalide.");
    setOperation({ type: kind, amount: value, recipient: normalizePhone(phone), recipientName: contactName || undefined });
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
          <View style={styles.choices}>
            {CHOICES.map((c) => (
              <Pressable
                key={c.kind}
                onPress={() => {
                  setKind(c.kind);
                  setError("");
                }}
                style={[styles.choice, kind === c.kind && styles.choiceOn]}
                accessibilityRole="tab"
                accessibilityState={{ selected: kind === c.kind }}
              >
                <Ionicons name={c.icon} size={24} color={kind === c.kind ? colors.white : colors.navy} />
                <Text style={[styles.choiceText, kind === c.kind && { color: colors.white }]}>{c.label}</Text>
              </Pressable>
            ))}
          </View>

          {kind === "bill" ? (
            <>
              <View style={styles.providers}>
                {BILL_PROVIDERS.map((p) => (
                  <Pressable
                    key={p}
                    onPress={() => setProvider(p)}
                    style={[styles.chip, provider === p && styles.chipOn]}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: provider === p }}
                  >
                    <Text style={[styles.chipText, provider === p && { color: colors.white }]}>{p}</Text>
                  </Pressable>
                ))}
              </View>
              <TextInput
                style={styles.input}
                value={reference}
                onChangeText={setReference}
                placeholder="Référence de la facture"
                placeholderTextColor={colors.muted}
                autoCapitalize="characters"
                accessibilityLabel="Référence de la facture"
              />
            </>
          ) : (
            <View style={styles.phoneRow}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                value={contactName ? `${contactName} · ${phone}` : phone}
                onChangeText={(v) => {
                  setContactName("");
                  setPhone(v.replace(/[^\d +]/g, ""));
                }}
                placeholder={kind === "airtime" ? "Numéro à recharger" : "Numéro du bénéficiaire"}
                placeholderTextColor={colors.muted}
                keyboardType="phone-pad"
                accessibilityLabel="Numéro"
              />
              <Pressable
                style={styles.contactBtn}
                accessibilityRole="button"
                accessibilityLabel="Choisir dans mes contacts"
                onPress={async () => {
                  const picked = await pickContact().catch(() => ({ error: "Contacts indisponibles sur cet appareil." }));
                  if (!picked) return;
                  if ("error" in picked) return setError(picked.error);
                  setError("");
                  setPhone(picked.phone);
                  setContactName(picked.name);
                }}
              >
                <Ionicons name="people-outline" size={24} color={colors.navy} />
              </Pressable>
            </View>
          )}

          <TextInput
            style={[styles.input, styles.amount]}
            value={amount}
            onChangeText={(v) => setAmount(v.replace(/[^\d ]/g, ""))}
            placeholder="Montant (FCFA)"
            placeholderTextColor={colors.muted}
            keyboardType="number-pad"
            accessibilityLabel="Montant en francs CFA"
          />

          {error ? (
            <Text style={styles.error} accessibilityRole="alert">
              {error}
            </Text>
          ) : null}
          <Button label="Continuer" onPress={next} />
        </ScrollView>
      </KeyboardAvoidingView>

      <PinSheet
        operation={operation}
        onClose={() => setOperation(null)}
        onDone={reset}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.white },
  page: { padding: 24, gap: 14 },
  choices: { flexDirection: "row", gap: 10, marginBottom: 6 },
  choice: { flex: 1, alignItems: "center", gap: 6, paddingVertical: 16, borderRadius: radius.lg, backgroundColor: colors.surface },
  choiceOn: { backgroundColor: colors.navy },
  choiceText: { fontWeight: "800", color: colors.navy },
  providers: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: radius.pill, backgroundColor: colors.surface },
  chipOn: { backgroundColor: colors.orangeStrong },
  chipText: { fontWeight: "700", color: colors.text },
  phoneRow: { flexDirection: "row", gap: 10, alignItems: "center" },
  contactBtn: { width: 54, height: 54, borderRadius: radius.md, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
  input: { minHeight: 54, borderRadius: radius.md, paddingHorizontal: 16, fontSize: 17, color: colors.text, backgroundColor: colors.surface },
  amount: { fontSize: 22, fontWeight: "800" },
  error: { color: colors.danger, fontWeight: "700", textAlign: "center" },
});
