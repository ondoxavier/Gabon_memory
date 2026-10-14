import { useCallback, useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { api } from "../../../lib/api";
import { formatDate } from "../../../lib/format";
import { TICKET_STATUS_LABELS, ticketTitle, type Ticket } from "../../../lib/tickets";
import { colors, radius } from "../../../theme";

/** Une demande : son état, les échanges avec le service client, la réponse. */
export default function Demande() {
  const router = useRouter();
  const { reference } = useLocalSearchParams<{ reference: string }>();
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [error, setError] = useState("");
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const scroll = useRef<ScrollView>(null);

  const load = useCallback(async () => {
    const res = await api.get<Ticket>(`/api/tickets/${encodeURIComponent(String(reference || ""))}`);
    if (res.ok) setTicket(res.data);
    else setError(res.error);
  }, [reference]);

  useEffect(() => {
    void load();
  }, [load]);

  const send = async () => {
    const body = reply.trim();
    if (body.length < 2 || !ticket) return;
    setSending(true);
    const res = await api.post<Ticket>(`/api/tickets/${encodeURIComponent(ticket.reference)}/messages`, { body });
    setSending(false);
    if (!res.ok) return setError(res.error);
    setReply("");
    setTicket(res.data);
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <View style={styles.head}>
          <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Retour" hitSlop={10}>
            <Ionicons name="arrow-back" size={24} color={colors.text} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={styles.title} numberOfLines={1}>
              {ticket ? ticketTitle(ticket) : "Demande"}
            </Text>
            {ticket ? (
              <Text style={styles.muted}>
                {TICKET_STATUS_LABELS[ticket.status] || ticket.status} · {ticket.reference}
              </Text>
            ) : null}
          </View>
        </View>

        <ScrollView ref={scroll} contentContainerStyle={styles.thread} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {ticket ? (
            <View style={[styles.bubble, styles.mine]}>
              <Text style={styles.mineText}>{ticket.description}</Text>
            </View>
          ) : null}
          {ticket?.messages.map((m) => (
            <View key={m.id} style={[styles.bubble, m.mine ? styles.mine : styles.theirs]}>
              {!m.mine ? <Text style={styles.author}>{m.authorName}</Text> : null}
              <Text style={m.mine ? styles.mineText : styles.theirsText}>{m.body}</Text>
              <Text style={[styles.time, m.mine && { color: "#FFE3CC" }]}>{formatDate(m.createdAt)}</Text>
            </View>
          ))}
        </ScrollView>

        {ticket && ticket.status !== "CLOSED" ? (
          <View style={styles.composer}>
            <TextInput
              style={styles.input}
              value={reply}
              onChangeText={setReply}
              placeholder="Répondre"
              placeholderTextColor={colors.muted}
              multiline
              accessibilityLabel="Votre réponse"
            />
            <Pressable
              onPress={() => void send()}
              disabled={sending || reply.trim().length < 2}
              style={[styles.send, (sending || reply.trim().length < 2) && { opacity: 0.4 }]}
              accessibilityRole="button"
              accessibilityLabel="Envoyer"
            >
              <Ionicons name="arrow-up" size={22} color={colors.white} />
            </Pressable>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.white },
  head: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 20, paddingVertical: 12 },
  title: { fontSize: 18, fontWeight: "800", color: colors.navy },
  muted: { color: colors.muted, fontSize: 13 },
  error: { color: colors.danger, fontWeight: "700", textAlign: "center" },
  thread: { padding: 16, gap: 10 },
  bubble: { maxWidth: "85%", borderRadius: radius.lg, paddingHorizontal: 14, paddingVertical: 10, gap: 4 },
  mine: { alignSelf: "flex-end", backgroundColor: colors.orangeStrong },
  theirs: { alignSelf: "flex-start", backgroundColor: colors.surface },
  mineText: { color: colors.white, fontSize: 15, lineHeight: 21 },
  theirsText: { color: colors.text, fontSize: 15, lineHeight: 21 },
  author: { fontSize: 11, fontWeight: "800", color: colors.blue },
  time: { fontSize: 11, color: colors.muted },
  composer: { flexDirection: "row", alignItems: "flex-end", gap: 10, padding: 12 },
  input: { flex: 1, minHeight: 48, maxHeight: 120, borderRadius: radius.lg, paddingHorizontal: 16, paddingTop: 12, backgroundColor: colors.surface, color: colors.text, fontSize: 15 },
  send: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.blue, alignItems: "center", justifyContent: "center" },
});
