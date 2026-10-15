import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { api } from "../../../lib/api";
import { formatDate, formatXaf } from "../../../lib/format";
import { useSession } from "../../../lib/session";
import { colors, radius } from "../../../theme";

type Balance = { available: number; updatedAt: string; simulated?: boolean };
type Movement = { id: string; label: string; amount: number; direction: "DEBIT" | "CREDIT"; createdAt: string };

/** Compte, sobre : l'identité, le solde, les notifications, les dernières opérations, la déconnexion. */
export default function Compte() {
  const router = useRouter();
  const { user, logout } = useSession();
  const [unread, setUnread] = useState(0);
  const [balance, setBalance] = useState<Balance>();
  const [movements, setMovements] = useState<Movement[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const [b, m] = await Promise.all([
      api.get<Balance>("/api/moov-money/balance"),
      api.get<{ items: Movement[] }>("/api/moov-money/transactions"),
    ]);
    if (b.ok) setBalance(b.data);
    if (m.ok) setMovements(m.data.items ?? []);
    setError(b.ok ? "" : b.error);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Nombre de notifications non lues, relu à chaque retour sur l'onglet.
  useFocusEffect(
    useCallback(() => {
      void api.get<{ unread: number }>("/api/notifications").then((res) => res.ok && setUnread(res.data.unread ?? 0));
    }, []),
  );

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView
        contentContainerStyle={styles.page}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.orangeStrong} />}
      >
        <View style={styles.who}>
          <Text style={styles.name}>{user?.displayName}</Text>
          {user?.phone ? <Text style={styles.muted}>{user.phone}</Text> : null}
        </View>

        <View style={styles.balance}>
          <Text style={styles.balanceLabel}>Solde{balance?.simulated ? " (démo)" : ""}</Text>
          {loading ? (
            <ActivityIndicator color={colors.navy} style={{ marginVertical: 10 }} />
          ) : (
            <Text style={styles.balanceValue}>{balance ? formatXaf(balance.available) : "Indisponible"}</Text>
          )}
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <Pressable style={styles.link} onPress={() => router.push("/compte/notifications")} accessibilityRole="button">
          <Ionicons name="notifications-outline" size={22} color={colors.navy} />
          <Text style={styles.linkText}>Notifications</Text>
          {unread > 0 ? <Text style={styles.badge}>{unread}</Text> : null}
          <Ionicons name="chevron-forward" size={20} color={colors.muted} />
        </Pressable>

        <Pressable style={styles.link} onPress={() => router.push("/compte/ayem-partout")} accessibilityRole="button">
          <Ionicons name="sparkles-outline" size={22} color={colors.navy} />
          <Text style={styles.linkText}>Ayem partout</Text>
          <Ionicons name="chevron-forward" size={20} color={colors.muted} />
        </Pressable>

        {!loading && movements.length === 0 ? <Text style={styles.muted}>Aucune opération.</Text> : null}
        {movements.slice(0, 6).map((mv) => (
          <View key={mv.id} style={styles.row}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.rowLabel}>{mv.label}</Text>
              <Text style={styles.muted}>{formatDate(mv.createdAt)}</Text>
            </View>
            <Text style={[styles.amount, mv.direction === "CREDIT" && { color: colors.success }]}>
              {mv.direction === "CREDIT" ? "+" : "−"}
              {formatXaf(mv.amount)}
            </Text>
          </View>
        ))}

        <Pressable onPress={() => void logout()} accessibilityRole="button" style={styles.logout} hitSlop={8}>
          <Text style={styles.logoutText}>Se déconnecter</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.white },
  page: { padding: 24, gap: 4, paddingBottom: 32 },
  who: { alignItems: "center", marginBottom: 12, gap: 2 },
  name: { fontSize: 20, fontWeight: "900", color: colors.navy },
  link: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14, marginBottom: 8 },
  linkText: { flex: 1, fontSize: 16, fontWeight: "700", color: colors.text },
  badge: { minWidth: 24, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 12, overflow: "hidden", backgroundColor: colors.orangeStrong, color: colors.white, fontWeight: "800", textAlign: "center" },
  balance: { alignItems: "center", paddingVertical: 28, marginBottom: 12, borderRadius: radius.xl, backgroundColor: colors.surface },
  balanceLabel: { color: colors.muted, fontWeight: "700" },
  balanceValue: { color: colors.navy, fontSize: 36, fontWeight: "900", marginTop: 4 },
  error: { color: colors.danger, fontWeight: "700", textAlign: "center" },
  muted: { color: colors.muted, fontSize: 13 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14 },
  rowLabel: { color: colors.text, fontWeight: "700", fontSize: 15 },
  amount: { color: colors.text, fontWeight: "800" },
  logout: { alignSelf: "center", marginTop: 28, padding: 8 },
  logoutText: { color: colors.orangeStrong, fontWeight: "700" },
});
