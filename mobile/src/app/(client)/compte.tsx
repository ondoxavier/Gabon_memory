import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { Button, Card, DemoBadge } from "../../components/ui";
import { api } from "../../lib/api";
import { formatDate, formatXaf } from "../../lib/format";
import { useSession } from "../../lib/session";
import { colors, radius } from "../../theme";

type Balance = { available: number; currency: string; updatedAt: string; simulated?: boolean };
type Movement = { id: string; label: string; amount: number; direction: "DEBIT" | "CREDIT"; createdAt: string };
type Insights = { monthlySpend: number; projectedSavings: number; score: number; simulated: boolean };

/** Tableau de bord client, mêmes routes que `web/components/modules/HomeModule.tsx`. */
export default function Compte() {
  const router = useRouter();
  const { user, logout } = useSession();
  const [balance, setBalance] = useState<Balance>();
  const [movements, setMovements] = useState<Movement[]>([]);
  const [insights, setInsights] = useState<Insights>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const [b, m, i] = await Promise.all([
      api.get<Balance>("/api/moov-money/balance"),
      api.get<{ items: Movement[] }>("/api/moov-money/transactions"),
      api.get<Insights>("/api/financial-insights"),
    ]);
    if (b.ok) setBalance(b.data);
    if (m.ok) setMovements(m.data.items ?? []);
    if (i.ok) setInsights(i.data);
    setError(b.ok ? "" : b.error);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const first = (user?.displayName || "").split(/\s+/)[0] || "";

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView
        contentContainerStyle={styles.page}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.orangeStrong} />}
      >
        <Text style={styles.eyebrow}>{first ? `Bonjour ${first}` : "Bonjour"}</Text>
        <Text style={styles.h1} accessibilityRole="header">
          Mon compte
        </Text>
        {(balance?.simulated || insights?.simulated) && <DemoBadge />}

        <LinearGradient colors={[colors.navy, colors.navyDeep]} style={styles.balance}>
          <Text style={styles.balanceLabel}>Solde Moov Money</Text>
          {loading ? (
            <ActivityIndicator color={colors.white} style={{ alignSelf: "flex-start", marginVertical: 8 }} />
          ) : (
            <Text style={styles.balanceValue}>{balance ? formatXaf(balance.available) : "Indisponible"}</Text>
          )}
          {balance?.updatedAt ? <Text style={styles.balanceMeta}>Mis à jour le {formatDate(balance.updatedAt)}</Text> : null}
          <Button label="Demander à Ayem" icon="mic" onPress={() => router.navigate("/assistant")} style={{ marginTop: 10 }} />
        </LinearGradient>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <Card>
          <Text style={styles.h3}>Activité récente</Text>
          {loading ? null : movements.length === 0 ? (
            <Text style={styles.muted}>Aucune opération enregistrée sur votre portefeuille.</Text>
          ) : (
            movements.slice(0, 8).map((mv, index) => (
              <View key={mv.id} style={[styles.row, index > 0 && styles.rowBorder]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.rowLabel}>{mv.label}</Text>
                  <Text style={styles.muted}>{formatDate(mv.createdAt)}</Text>
                </View>
                <Text style={[styles.amount, mv.direction === "CREDIT" && { color: colors.success }]}>
                  {mv.direction === "CREDIT" ? "+" : "−"}
                  {formatXaf(mv.amount)}
                </Text>
              </View>
            ))
          )}
        </Card>

        <Card style={{ gap: 6 }}>
          <Text style={styles.kicker}>Analyse des 30 derniers jours</Text>
          <Text style={styles.h3}>{insights ? `${formatXaf(insights.monthlySpend)} dépensés` : "Analyse indisponible"}</Text>
          <Text style={styles.muted}>
            {insights
              ? `Épargne projetée : ${formatXaf(insights.projectedSavings)} · score de gestion ${insights.score}/100.`
              : "L’analyse apparaîtra dès vos premières opérations."}
          </Text>
        </Card>

        <Card style={{ gap: 4 }}>
          <Text style={styles.h3}>Profil</Text>
          <Text style={styles.rowLabel}>{user?.displayName}</Text>
          {user?.phone ? <Text style={styles.muted}>{user.phone}</Text> : null}
          <Button label="Se déconnecter" variant="secondary" icon="log-out-outline" onPress={() => void logout()} style={{ marginTop: 12 }} />
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  page: { padding: 20, gap: 16, paddingBottom: 32 },
  eyebrow: { color: colors.orangeStrong, fontWeight: "800", textTransform: "uppercase", fontSize: 12, letterSpacing: 0.6 },
  h1: { fontSize: 28, fontWeight: "900", color: colors.navy },
  balance: { borderRadius: radius.xl, padding: 22, gap: 4 },
  balanceLabel: { color: "#FFB27A", fontWeight: "800", textTransform: "uppercase", fontSize: 12, letterSpacing: 0.6 },
  balanceValue: { color: colors.white, fontSize: 34, fontWeight: "900" },
  balanceMeta: { color: "#C9D4E0", fontSize: 13 },
  error: { color: colors.danger, fontWeight: "700" },
  h3: { fontSize: 17, fontWeight: "800", color: colors.text, marginBottom: 6 },
  kicker: { color: colors.blue, fontWeight: "800", fontSize: 12, textTransform: "uppercase" },
  muted: { color: colors.muted, fontSize: 13 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  rowBorder: { borderTopWidth: 1, borderTopColor: colors.line },
  rowLabel: { color: colors.text, fontWeight: "700", fontSize: 15 },
  amount: { color: colors.text, fontWeight: "800" },
});
