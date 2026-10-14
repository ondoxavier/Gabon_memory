import { useCallback, useEffect, useState } from "react";
import { AppState, PermissionsAndroid, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import {
  canPinWidget,
  canRequestTile,
  enrollWakeWord,
  expressAvailable,
  isDefaultAssistant,
  openAssistantSettings,
  openExpress,
  openOverlaySettings,
  requestAddTile,
  requestPinWidget,
  resetWakeWord,
  startWakeWord,
  stopWakeWord,
  wakeWordStatus,
  type WakeWordStatus,
} from "../../../../modules/ayem-express";
import { Button } from "../../../components/ui";
import { playCues } from "../../../express/cues";
import { ensureMicPermission } from "../../../lib/live-voice";
import { colors, radius } from "../../../theme";

const REQUIRED_SAMPLES = 3;

const ENROLL_ERRORS: Record<string, string> = {
  silence: "Je n’ai rien entendu. Rapprochez le téléphone et réessayez.",
  trop_court: "Trop court : dites « Ok Ayem » distinctement.",
  trop_long: "Trop long : dites seulement « Ok Ayem ».",
  micro: "Le micro n’est pas disponible.",
};

type Row = { icon: keyof typeof Ionicons.glyphMap; title: string; detail: string; action?: { label: string; run: () => void }; done?: boolean };

/**
 * Ayem partout : ouvrir Ayem sans entrer dans l'application (tuile, widget,
 * raccourcis, appui long du téléphone, mot d'éveil « Ok Ayem »).
 */
export default function AyemPartout() {
  const router = useRouter();
  const [assistant, setAssistant] = useState(false);
  const [wake, setWake] = useState<WakeWordStatus>(wakeWordStatus());
  const [notice, setNotice] = useState("");
  const [enrolling, setEnrolling] = useState(false);

  const refresh = useCallback(() => {
    setAssistant(isDefaultAssistant());
    setWake(wakeWordStatus());
  }, []);

  // Retour des réglages du téléphone : l'état est relu.
  useEffect(() => {
    refresh();
    const sub = AppState.addEventListener("change", (s) => s === "active" && refresh());
    return () => sub.remove();
  }, [refresh]);

  if (!expressAvailable) {
    return (
      <SafeAreaView style={styles.safe}>
        <Text style={styles.muted}>Disponible dans l’application Android.</Text>
      </SafeAreaView>
    );
  }

  const rows: Row[] = [
    {
      icon: "apps-outline",
      title: "Tuile des réglages rapides",
      detail: "Glissez depuis le haut de l’écran, touchez Ayem.",
      action: canRequestTile()
        ? {
            label: "Ajouter",
            run: async () => {
              const result = await requestAddTile();
              setNotice(result === "added" || result === "already" ? "Tuile Ayem ajoutée." : result === "refused" ? "" : "Ajoutez la tuile depuis le crayon des réglages rapides.");
            },
          }
        : undefined,
    },
    {
      icon: "grid-outline",
      title: "Widget de l’écran d’accueil",
      detail: "« Parler à Ayem » en un geste.",
      action: canPinWidget() ? { label: "Ajouter", run: () => void requestPinWidget() } : undefined,
    },
    {
      icon: "radio-button-on-outline",
      title: "Assistant du téléphone",
      detail: assistant
        ? "Appui long sur le bouton d’alimentation ou d’accueil : Ayem s’ouvre."
        : "Applications par défaut → Assistant numérique → Moov Assist.",
      done: assistant,
      action: { label: assistant ? "Réglages" : "Choisir Ayem", run: openAssistantSettings },
    },
    {
      icon: "apps",
      title: "Raccourcis de l’icône",
      detail: "Appui long sur Moov Assist : Parler, Envoyer, Retrait, Mon solde.",
    },
  ];

  const enroll = async () => {
    setNotice("");
    if (!(await ensureMicPermission().catch(() => false))) return setNotice("Autorisez le micro pour enregistrer votre voix.");
    setEnrolling(true);
    await playCues(["debut"]);
    const result = await enrollWakeWord();
    setEnrolling(false);
    refresh();
    if (!result.ok) return setNotice(ENROLL_ERRORS[result.reason || "silence"] || ENROLL_ERRORS.silence);
    setNotice(result.samples >= REQUIRED_SAMPLES ? "Votre « Ok Ayem » est prêt." : `Enregistré (${result.samples}/${REQUIRED_SAMPLES}). Encore une fois.`);
  };

  const toggleWake = async () => {
    setNotice("");
    if (wake.running) {
      stopWakeWord();
      return refresh();
    }
    if (Platform.OS === "android" && Number(Platform.Version) >= 33) {
      await PermissionsAndroid.request("android.permission.POST_NOTIFICATIONS").catch(() => undefined);
    }
    const started = await startWakeWord();
    setTimeout(refresh, 600);
    if (!started) setNotice("L’écoute n’a pas pu démarrer : vérifiez le micro.");
  };

  const ready = wake.samples >= REQUIRED_SAMPLES;

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.head}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Retour" hitSlop={10}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>Ayem partout</Text>
      </View>
      <ScrollView contentContainerStyle={styles.page}>
        <Button label="Essayer maintenant" icon="mic" onPress={() => openExpress("talk")} />

        {rows.map((row) => (
          <View key={row.title} style={styles.row}>
            <Ionicons name={row.icon} size={24} color={colors.navy} />
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>
                {row.title}
                {row.done ? <Text style={styles.on}> · activé</Text> : null}
              </Text>
              <Text style={styles.muted}>{row.detail}</Text>
            </View>
            {row.action ? (
              <Pressable onPress={row.action.run} style={styles.chip} accessibilityRole="button" accessibilityLabel={`${row.action.label} : ${row.title}`}>
                <Text style={styles.chipText}>{row.action.label}</Text>
              </Pressable>
            ) : null}
          </View>
        ))}

        <View style={styles.wake}>
          <Text style={styles.rowTitle}>
            « Ok Ayem »<Text style={styles.beta}> · expérimental</Text>
          </Text>
          <Text style={styles.muted}>
            Votre voix, reconnue sur le téléphone. Aucun son ne part avant « Ok Ayem ». Le micro reste allumé : la batterie s’use davantage.
          </Text>

          {!ready ? (
            <Button
              label={enrolling ? "Dites « Ok Ayem »…" : `Enregistrer ma voix (${wake.samples}/${REQUIRED_SAMPLES})`}
              icon="mic-outline"
              variant="secondary"
              loading={enrolling}
              onPress={() => void enroll()}
            />
          ) : (
            <>
              <Button
                label={wake.running ? "Arrêter l’écoute" : "Activer l’écoute"}
                icon={wake.running ? "stop-circle-outline" : "ear-outline"}
                variant={wake.running ? "secondary" : "primary"}
                onPress={() => void toggleWake()}
              />
              {!wake.canShowFromBackground ? (
                <Pressable onPress={openOverlaySettings} accessibilityRole="button" style={styles.inline}>
                  <Text style={styles.link}>Ouvrir Ayem directement par-dessus les autres applications</Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => {
                  resetWakeWord();
                  refresh();
                  setNotice("");
                }}
                accessibilityRole="button"
                style={styles.inline}
              >
                <Text style={styles.link}>Effacer ma voix</Text>
              </Pressable>
            </>
          )}
        </View>

        {notice ? (
          <Text style={styles.notice} accessibilityLiveRegion="polite">
            {notice}
          </Text>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.white },
  head: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 20, paddingVertical: 12 },
  title: { flex: 1, fontSize: 20, fontWeight: "900", color: colors.navy },
  page: { padding: 20, gap: 6, paddingBottom: 40 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 14 },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { color: colors.text, fontWeight: "800", fontSize: 15 },
  on: { color: colors.success, fontWeight: "800" },
  beta: { color: colors.orangeStrong, fontWeight: "700" },
  muted: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.pill, backgroundColor: colors.orangeSoft },
  chipText: { color: colors.orangeStrong, fontWeight: "800" },
  wake: { gap: 10, marginTop: 10, padding: 16, borderRadius: radius.lg, backgroundColor: colors.surface },
  inline: { paddingVertical: 4 },
  link: { color: colors.blue, fontWeight: "700" },
  notice: { color: colors.navy, fontWeight: "700", textAlign: "center", marginTop: 10 },
});
