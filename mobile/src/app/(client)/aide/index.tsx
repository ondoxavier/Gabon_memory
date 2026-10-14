import { useCallback, useState } from "react";
import { KeyboardAvoidingView, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { Button } from "../../../components/ui";
import { api } from "../../../lib/api";
import { formatDate } from "../../../lib/format";
import {
  TICKET_CATEGORIES,
  TICKET_CATEGORY_LABELS,
  TICKET_STATUS_LABELS,
  ticketTitle,
  type Ticket,
  type TicketCategory,
} from "../../../lib/tickets";
import { colors, radius } from "../../../theme";

/** Aide, sobre : une demande au service client, la liste de ses demandes. */
export default function Aide() {
  const router = useRouter();
  const [items, setItems] = useState<Ticket[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [writing, setWriting] = useState(false);
  const [category, setCategory] = useState<TicketCategory>("transfert");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const res = await api.get<{ items: Ticket[] }>("/api/tickets");
    if (res.ok) setItems(res.data.items ?? []);
    setLoaded(true);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const submit = async () => {
    const text = description.trim();
    if (text.length < 15) return setError("Décrivez votre demande en quelques mots (15 caractères au moins).");
    setError("");
    setSending(true);
    const res = await api.post<Ticket>("/api/tickets", { category, description: text, summary: text.slice(0, 120), channel: "app" });
    setSending(false);
    if (!res.ok) return setError(res.error);
    setDescription("");
    setWriting(false);
    router.push(`/aide/${encodeURIComponent(res.data.reference)}`);
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView
          contentContainerStyle={styles.page}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={async () => {
                setRefreshing(true);
                await load();
                setRefreshing(false);
              }}
            />
          }
        >
          {writing ? (
            <View style={styles.form}>
              <View style={styles.chips}>
                {TICKET_CATEGORIES.map((c) => (
                  <Pressable
                    key={c}
                    onPress={() => setCategory(c)}
                    style={[styles.chip, category === c && styles.chipOn]}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: category === c }}
                  >
                    <Text style={[styles.chipText, category === c && { color: colors.white }]}>{TICKET_CATEGORY_LABELS[c]}</Text>
                  </Pressable>
                ))}
              </View>
              <TextInput
                style={[styles.input, styles.multiline]}
                value={description}
                onChangeText={setDescription}
                placeholder="Votre demande"
                placeholderTextColor={colors.muted}
                multiline
                maxLength={2000}
                accessibilityLabel="Votre demande"
              />
              {error ? (
                <Text style={styles.error} accessibilityRole="alert">
                  {error}
                </Text>
              ) : null}
              <Button label="Envoyer" onPress={() => void submit()} loading={sending} />
              <Button label="Annuler" variant="ghost" onPress={() => setWriting(false)} />
            </View>
          ) : (
            <Button label="Nouvelle demande" icon="add" onPress={() => setWriting(true)} />
          )}

          {loaded && items.length === 0 && !writing ? <Text style={styles.muted}>Aucune demande.</Text> : null}
          {items.map((t) => (
            <Pressable
              key={t.id}
              style={styles.row}
              onPress={() => router.push(`/aide/${encodeURIComponent(t.reference)}`)}
              accessibilityRole="button"
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.rowTitle} numberOfLines={1}>
                  {ticketTitle(t)}
                </Text>
                <Text style={styles.muted}>
                  {TICKET_STATUS_LABELS[t.status] || t.status} · {formatDate(t.updatedAt)}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={colors.muted} />
            </Pressable>
          ))}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.white },
  page: { padding: 24, gap: 12 },
  form: { gap: 12 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: radius.pill, backgroundColor: colors.surface },
  chipOn: { backgroundColor: colors.orangeStrong },
  chipText: { fontWeight: "700", color: colors.text },
  input: { minHeight: 54, borderRadius: radius.md, paddingHorizontal: 16, fontSize: 16, color: colors.text, backgroundColor: colors.surface },
  multiline: { minHeight: 120, paddingTop: 14, textAlignVertical: "top" },
  error: { color: colors.danger, fontWeight: "700", textAlign: "center" },
  muted: { color: colors.muted, fontSize: 13 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14 },
  rowTitle: { color: colors.text, fontWeight: "700", fontSize: 15 },
});
