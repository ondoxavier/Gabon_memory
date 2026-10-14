import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { Redirect, Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, MoovLogo } from "../../components/ui";
import { useSession } from "../../lib/session";
import { colors } from "../../theme";

/**
 * Espace client. Les espaces conseiller et administrateur restent sur le web :
 * un compte conseiller connecté ici est invité à s'y rendre.
 */
export default function ClientLayout() {
  const { status, user, logout } = useSession();

  if (status === "loading") {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.orangeStrong} size="large" />
      </View>
    );
  }
  if (status === "signedOut") return <Redirect href="/connexion" />;

  if (user?.role === "AGENT") {
    return (
      <SafeAreaView style={[styles.center, { padding: 24, gap: 16 }]}>
        <MoovLogo height={56} />
        <Text style={styles.title}>Espace client uniquement</Text>
        <Text style={styles.body}>
          Cette application ouvre l’espace client. L’espace conseiller reste accessible depuis le site web Moov Assist.
        </Text>
        <Button label="Se déconnecter" variant="secondary" onPress={() => void logout()} />
      </SafeAreaView>
    );
  }

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.orangeStrong,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: { fontWeight: "700", fontSize: 12 },
      }}
    >
      <Tabs.Screen
        name="assistant"
        options={{ title: "Ayem", tabBarIcon: ({ color, size }) => <Ionicons name="mic" color={color} size={size} /> }}
      />
      <Tabs.Screen
        name="payer"
        options={{ title: "Payer", tabBarIcon: ({ color, size }) => <Ionicons name="swap-horizontal" color={color} size={size} /> }}
      />
      <Tabs.Screen
        name="aide"
        options={{ title: "Aide", tabBarIcon: ({ color, size }) => <Ionicons name="chatbubbles" color={color} size={size} /> }}
      />
      <Tabs.Screen
        name="compte"
        options={{ title: "Compte", tabBarIcon: ({ color, size }) => <Ionicons name="wallet" color={color} size={size} /> }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.white },
  title: { fontSize: 22, fontWeight: "900", color: colors.navy, textAlign: "center" },
  body: { color: colors.muted, fontSize: 15, lineHeight: 22, textAlign: "center" },
});
