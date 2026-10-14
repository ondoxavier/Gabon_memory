import { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { api } from "../../../lib/api";
import { formatDate } from "../../../lib/format";
import { colors } from "../../../theme";

type Notification = { id: string; title: string; body: string; severity: string; readAt: string | null; createdAt: string };

/** Notifications : la liste, tout marquer comme lu. */
export default function Notifications() {
  const router = useRouter();
  const [items, setItems] = useState<Notification[]>([]);
  const [unread, setUnread] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const res = await api.get<{ items: Notification[]; unread: number }>("/api/notifications");
    if (res.ok) {
      setItems(res.data.items ?? []);
      setUnread(res.data.unread ?? 0);
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const readAll = async () => {
    const res = await api.patch<{ unread: number }>("/api/notifications", {});
    if (res.ok) await load();
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.head}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Retour" hitSlop={10}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>Notifications</Text>
        {unread > 0 ? (
          <Pressable onPress={() => void readAll()} accessibilityRole="button" hitSlop={8}>
            <Text style={styles.link}>Tout lire</Text>
          </Pressable>
        ) : null}
      </View>
      <ScrollView
        contentContainerStyle={styles.page}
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
        {loaded && items.length === 0 ? <Text style={styles.muted}>Aucune notification.</Text> : null}
        {items.map((n) => (
          <View key={n.id} style={styles.row}>
            {!n.readAt ? <View style={styles.dot} accessibilityLabel="Non lue" /> : <View style={styles.dotSpace} />}
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.rowTitle, !n.readAt && { fontWeight: "800" }]}>{n.title}</Text>
              <Text style={styles.body}>{n.body}</Text>
              <Text style={styles.muted}>{formatDate(n.createdAt)}</Text>
            </View>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.white },
  head: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 20, paddingVertical: 12 },
  title: { flex: 1, fontSize: 20, fontWeight: "900", color: colors.navy },
  link: { color: colors.orangeStrong, fontWeight: "700" },
  page: { paddingHorizontal: 24, paddingBottom: 24, gap: 4 },
  row: { flexDirection: "row", gap: 12, paddingVertical: 14 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.orange, marginTop: 6 },
  dotSpace: { width: 10 },
  rowTitle: { color: colors.text, fontWeight: "700", fontSize: 15 },
  body: { color: colors.text, fontSize: 14, lineHeight: 20 },
  muted: { color: colors.muted, fontSize: 12 },
});
