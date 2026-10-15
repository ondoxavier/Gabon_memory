import { useCallback, useEffect, useRef, useState } from "react";
import { Animated, AppState, Easing, KeyboardAvoidingView, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import {
  closeExpress,
  getLaunch,
  isLocked,
  onLaunch,
  openApp,
  requestUnlock,
  takeWakeAudio,
} from "../../modules/ayem-express";
import PersonaAvatar from "../components/PersonaAvatar";
import { PinConfirm } from "../components/PinSheet";
import { formatXaf } from "../lib/format";
import { ensureMicPermission } from "../lib/live-voice";
import { OPERATION_LABELS, operationFromPending, recap, type Operation } from "../lib/operations";
import { pcm16Base64ToFloat } from "../lib/pcm";
import { AYEM, resolvePersona, type Persona } from "../lib/personas";
import { playReplyAudio, stopReplyAudio } from "../lib/reply-audio";
import { useSession } from "../lib/session";
import { colors, radius } from "../theme";
import { PhraseCapture } from "./capture";
import { playCues, preloadCues, stopCues } from "./cues";
import {
  BALANCE_PROMPT,
  OPERATION_STEPS,
  PATIENCE_MS,
  autoCloseMs,
  cuesFor,
  hintFor,
  leadAnswer,
  parseLaunch,
  progressIndex,
  statusLabel,
  type Cue,
  type CueContext,
  type Launch,
  type Step,
} from "./flow";
import { textTurn, voiceTurn, type ExpressReply } from "./turn";

/**
 * Fenêtre Ayem, ouverte par-dessus l'écran en cours (tuile, widget, raccourci,
 * appui long, mot d'éveil) : une phrase, la réponse d'Ayem, et pour une opération
 * le récapitulatif puis le code *555#. Un signal, une phrase enregistrée d'Ayem et
 * une animation à chaque étape ; le déverrouillage n'est demandé qu'au moment de
 * confirmer (décision du 15 oct. 2026).
 */
export default function ExpressSheet() {
  const { status, refreshUser } = useSession();
  const [step, setStepState] = useState<Step>("starting");
  const [launch, setLaunch] = useState<Launch>(() => parseLaunch(getLaunch()));
  const [said, setSaid] = useState("");
  const [reply, setReply] = useState("");
  const [persona, setPersona] = useState<Persona>(AYEM);
  const [operation, setOperation] = useState<Operation | null>(null);
  const [typing, setTyping] = useState(false);
  const [input, setInput] = useState("");

  const stepRef = useRef<Step>("starting");
  const capture = useRef(new PhraseCapture()).current;
  const conversationId = useRef<string | undefined>(undefined);
  const listenedOnce = useRef(false);
  const retried = useRef(false);
  /** Ayem parle (signal, phrase) : le seuil de parole est relevé contre l'écho. */
  const speaking = useRef(false);
  /** Boîte système en cours (déverrouillage, micro) : ce n'est pas une sortie de la fenêtre. */
  const systemDialog = useRef(false);
  const flow = useRef(0);
  const level = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  const slide = useRef(new Animated.Value(1)).current;

  const setStep = useCallback((next: Step) => {
    stepRef.current = next;
    setStepState(next);
  }, []);

  const say = useCallback(async (cues: Cue[]) => {
    if (!cues.length) return;
    speaking.current = true;
    try {
      await playCues(cues);
    } finally {
      speaking.current = false;
    }
  }, []);

  const enter = useCallback(
    (next: Step, ctx: CueContext = {}) => {
      setStep(next);
      return say(cuesFor(next, ctx));
    },
    [say, setStep],
  );

  const stopAll = useCallback(() => {
    flow.current += 1;
    capture.cancel();
    stopCues();
    stopReplyAudio();
  }, [capture]);

  const close = useCallback(() => {
    stopAll();
    Animated.timing(slide, { toValue: 1, duration: 180, useNativeDriver: true }).start(() => closeExpress());
  }, [slide, stopAll]);

  /** Réponse d'Ayem : sa voix (ou le fichier du personnage), puis la suite du parcours. */
  const handleReply = useCallback(
    async (run: number, res: Awaited<ReturnType<typeof voiceTurn>>, fromVoice: boolean) => {
      if (run !== flow.current) return;
      if (!res.ok) {
        setReply(res.error);
        await enter("idle");
        if (res.status === 0 || res.status >= 500) await say(["reseau"]);
        return;
      }
      const data: ExpressReply = res.data;
      conversationId.current = data.conversationId || conversationId.current;
      if (fromVoice && !(data.transcript || "").trim()) {
        // Rien de compréhensible : Ayem le dit et réécoute une fois.
        setStep("idle");
        await say(["repeter"]);
        if (run !== flow.current) return;
        if (!retried.current) {
          retried.current = true;
          void listenRef.current();
        }
        return;
      }
      if (fromVoice) setSaid((data.transcript || "").trim());
      setReply(data.message);
      const by = resolvePersona(data.persona, data.detectedLanguage || data.language);
      const op = operationFromPending(data.pendingAction);
      setOperation(op);
      const locked = Boolean(op) && isLocked();
      setStep(op && !locked ? "pin" : "answering");

      setPersona(by);
      speaking.current = true;
      await new Promise<void>((resolve) => {
        if (!data.audio_base64) return resolve();
        void playReplyAudio(data.audio_base64, resolve).then((playing) => {
          if (!playing) resolve();
        });
      });
      speaking.current = false;
      setPersona(AYEM);
      if (run !== flow.current) return;

      if (!op) {
        setStep("idle");
        return;
      }
      if (locked) {
        await enter("unlocking");
        if (run !== flow.current) return;
        systemDialog.current = true;
        const unlocked = await requestUnlock();
        systemDialog.current = false;
        if (run !== flow.current) return;
        if (!unlocked) return; // reste sur « Déverrouillez pour confirmer », avec son bouton
        await enter("pin", { afterUnlock: true });
      }
    },
    [enter, say, setStep],
  );

  const listen = useCallback(async () => {
    stopAll();
    const run = flow.current;
    setTyping(false);
    setSaid("");
    setReply("");
    setOperation(null);
    const first = !listenedOnce.current;
    listenedOnce.current = true;
    setStep("listening");
    // Boîte d'autorisation du micro (première fois) : elle ne ferme pas la fenêtre.
    systemDialog.current = true;
    const allowed = await ensureMicPermission().catch(() => false);
    systemDialog.current = false;
    if (run !== flow.current) return;
    if (!allowed) {
      setReply("Autorisez le micro pour parler à Ayem.");
      return enter("idle");
    }
    // Après « Ok Ayem », la personne parle déjà : la fin de sa phrase vient du mot d'éveil,
    // et Ayem ne la couvre pas de « Je vous écoute ».
    const woke = first && launch.trigger === "wakeword";
    const handoff = woke ? takeWakeAudio() : null;
    // Signal et « Je vous écoute » pendant que le micro s'ouvre : la personne peut parler aussitôt.
    void say(cuesFor("listening", { firstListen: first && !woke }));
    const result = await capture.listen({
      onLevel: (v) => level.setValue(Math.min(1, v * 9)),
      echo: () => speaking.current,
      preroll: handoff ? pcm16Base64ToFloat(handoff) : null,
    });
    level.setValue(0);
    if (run !== flow.current) return;
    if (result.status === "cancelled") return;
    if (result.status === "error") {
      setReply(result.message);
      return enter("idle");
    }
    if (result.status === "noSpeech") {
      setReply("Je n’ai rien entendu.");
      return enter("idle");
    }
    void enter("understanding");
    let patience: ReturnType<typeof setTimeout> | null = setTimeout(() => {
      patience = null;
      if (run === flow.current && stepRef.current === "understanding") void say(["verification"]);
    }, PATIENCE_MS);
    const res = await voiceTurn(result.wavBase64, conversationId.current);
    if (patience) clearTimeout(patience);
    await handleReply(run, res, true);
  }, [capture, enter, handleReply, launch.trigger, level, say, setStep, stopAll]);

  const listenRef = useRef(listen);
  listenRef.current = listen;

  const ask = useCallback(
    async (text: string) => {
      const message = text.trim();
      if (!message) return;
      stopAll();
      const run = flow.current;
      setTyping(false);
      setInput("");
      setSaid(message);
      setReply("");
      setOperation(null);
      void enter("understanding");
      const res = await textTurn(message, conversationId.current);
      await handleReply(run, res, false);
    },
    [enter, handleReply, stopAll],
  );

  const cancel = useCallback(async () => {
    const pendingOperation = operation && ["answering", "unlocking", "pin"].includes(stepRef.current);
    stopAll();
    if (!pendingOperation) return close();
    setOperation(null);
    await enter("cancelled");
  }, [close, enter, operation, stopAll]);

  // Ouverture : la fenêtre glisse depuis le bas, puis le parcours démarre selon le déclencheur.
  useEffect(() => {
    preloadCues();
    Animated.timing(slide, { toValue: 0, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [slide]);

  // Chaque déclenchement (ouverture, ou nouveau geste fenêtre ouverte) démarre le parcours une
  // fois la session connue. Après la première ouverture, la session est relue : la personne a
  // pu se connecter ou se déconnecter dans l'application entre-temps.
  const [launchSeq, setLaunchSeq] = useState(0);
  const [sessionChecked, setSessionChecked] = useState(true);
  const begun = useRef(-1);
  useEffect(() => {
    if (launchSeq === 0) return;
    let alive = true;
    void refreshUser().finally(() => alive && setSessionChecked(true));
    return () => {
      alive = false;
    };
  }, [launchSeq, refreshUser]);

  useEffect(() => {
    if (status === "loading" || !sessionChecked || begun.current === launchSeq) return;
    begun.current = launchSeq;
    if (status === "signedOut") {
      void enter("signedOut");
      return;
    }
    if (launch.intent === "balance") void ask(BALANCE_PROMPT);
    else void listen();
  }, [ask, enter, launch.intent, launchSeq, listen, sessionChecked, status]);

  useEffect(() => {
    const sub = onLaunch((raw) => {
      stopAll();
      listenedOnce.current = false;
      retried.current = false;
      setLaunch(parseLaunch(raw));
      // Même rendu que le nouveau numéro : le parcours attend la session relue.
      setSessionChecked(false);
      setLaunchSeq((n) => n + 1);
      slide.setValue(0);
    });
    return () => sub.remove();
  }, [slide, stopAll]);

  // Sortie de la fenêtre (bouton d'accueil, autre application) : tout s'arrête, la fenêtre se ferme.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background" && !systemDialog.current) close();
    });
    return () => sub.remove();
  }, [close]);

  // Fermeture automatique une fois l'échange terminé.
  useEffect(() => {
    const delay = autoCloseMs(step);
    if (delay === null || typing) return;
    const timer = setTimeout(close, delay);
    return () => clearTimeout(timer);
  }, [close, step, typing]);

  // Animation : anneau qui suit la voix à l'écoute, respiration pendant la réflexion et la réponse.
  useEffect(() => {
    if (step !== "understanding" && step !== "answering" && step !== "processing") {
      pulse.stopAnimation();
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 520, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 520, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, step]);

  useEffect(() => () => stopAll(), [stopAll]);

  const withOperation = Boolean(operation);
  const progress = progressIndex(step, withOperation);
  const ringColor =
    step === "done" ? colors.success : step === "failed" ? colors.danger : step === "understanding" || step === "processing" ? colors.blue : colors.orange;
  const ringScale = Animated.add(
    level.interpolate({ inputRange: [0, 1], outputRange: [1, 1.28] }),
    pulse.interpolate({ inputRange: [0, 1], outputRange: [0, 0.12] }),
  );
  const ringVisible = ["listening", "understanding", "answering", "processing", "done", "failed"].includes(step);
  const showPin = operation && (step === "pin" || step === "processing" || step === "done" || step === "failed");
  const hint = step === "listening" && !said ? hintFor(launch.intent) : "";

  return (
    <View style={styles.root}>
      <Pressable style={StyleSheet.absoluteFill} onPress={() => void cancel()} accessibilityLabel="Fermer Ayem" />
      <Animated.View
        style={[styles.cardWrap, { transform: [{ translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [0, 600] }) }] }]}
      >
        <KeyboardAvoidingView behavior="padding">
          <SafeAreaView edges={["bottom"]} style={styles.card}>
            <View style={styles.head}>
              <Text style={styles.brand}>Ayem · Moov Money</Text>
              <Pressable onPress={() => void cancel()} accessibilityRole="button" accessibilityLabel="Fermer" hitSlop={12}>
                <Ionicons name="close" size={26} color={colors.muted} />
              </Pressable>
            </View>

            {showPin ? null : (
              <View style={styles.stage}>
                <View style={styles.orbWrap}>
                  <Animated.View
                    style={[styles.ring, { borderColor: ringColor, opacity: ringVisible ? 0.9 : 0, transform: [{ scale: ringScale }] }]}
                  />
                  <PersonaAvatar id={persona.id} size={84} ring />
                </View>
                <Text style={styles.status} accessibilityLiveRegion="polite">
                  {statusLabel(step)}
                </Text>
              </View>
            )}

            {progress >= 0 ? (
              <View style={styles.steps} accessibilityLabel={`Étape ${progress + 1} sur ${OPERATION_STEPS.length}`}>
                {OPERATION_STEPS.map((s, i) => (
                  <View key={s.key} style={styles.stepItem}>
                    <View style={[styles.stepDot, i < progress && styles.stepPast, i === progress && styles.stepNow]} />
                    <Text style={[styles.stepText, i === progress && styles.stepTextNow]}>{s.label}</Text>
                  </View>
                ))}
              </View>
            ) : null}

            {said && !showPin ? (
              <Text style={styles.said} numberOfLines={2}>
                « {said} »
              </Text>
            ) : null}
            {hint ? <Text style={styles.hint}>{hint}</Text> : null}
            {reply && !showPin ? (
              <Text style={styles.reply} numberOfLines={5}>
                {reply}
              </Text>
            ) : null}

            {operation && (step === "answering" || step === "unlocking") ? (
              <View style={styles.recap}>
                <Text style={styles.recapTitle}>{OPERATION_LABELS[operation.type]}</Text>
                <Text style={styles.recapAmount}>{formatXaf(operation.amount)}</Text>
                {recap(operation).map((r) => (
                  <Text key={r.label} style={styles.recapLine}>
                    {r.label} : {r.value}
                  </Text>
                ))}
              </View>
            ) : null}

            {showPin && operation ? (
              <View style={styles.pin}>
                {leadAnswer(reply) && step !== "done" ? <Text style={styles.lead}>{leadAnswer(reply)}</Text> : null}
                <PinConfirm
                  operation={operation}
                  showClose={false}
                  onClose={close}
                  onProcessing={() => setStep("processing")}
                  onFailed={() => {
                    setStep("pin");
                    void say(["erreur"]);
                  }}
                  onDone={() => void enter("done", { operation: operation.type })}
                />
              </View>
            ) : null}

            {step === "unlocking" ? (
              <Pressable
                style={styles.primary}
                accessibilityRole="button"
                onPress={async () => {
                  const run = flow.current;
                  systemDialog.current = true;
                  const unlocked = await requestUnlock();
                  systemDialog.current = false;
                  if (unlocked && run === flow.current) void enter("pin", { afterUnlock: true });
                }}
              >
                <Ionicons name="lock-open-outline" size={20} color={colors.white} />
                <Text style={styles.primaryText}>Déverrouiller pour confirmer</Text>
              </Pressable>
            ) : null}

            {step === "signedOut" ? (
              <Pressable
                style={styles.primary}
                accessibilityRole="button"
                onPress={() => {
                  openApp("/connexion");
                  close();
                }}
              >
                <Text style={styles.primaryText}>Ouvrir Moov Assist</Text>
              </Pressable>
            ) : null}

            {typing ? (
              <View style={styles.typeRow}>
                <TextInput
                  style={styles.input}
                  value={input}
                  onChangeText={setInput}
                  placeholder="Écrire à Ayem"
                  placeholderTextColor={colors.muted}
                  returnKeyType="send"
                  autoFocus
                  onSubmitEditing={() => void ask(input)}
                  accessibilityLabel="Votre message"
                />
                <Pressable style={styles.send} onPress={() => void ask(input)} accessibilityRole="button" accessibilityLabel="Envoyer">
                  <Ionicons name="arrow-up" size={22} color={colors.white} />
                </Pressable>
              </View>
            ) : null}

            {!showPin && step !== "signedOut" && step !== "unlocking" && step !== "cancelled" ? (
              <View style={styles.controls}>
                <Pressable
                  onPress={() => {
                    stopAll();
                    setStep("idle");
                    setTyping((v) => !v);
                  }}
                  style={styles.side}
                  accessibilityRole="button"
                  accessibilityLabel={typing ? "Fermer le clavier" : "Écrire à Ayem"}
                  hitSlop={8}
                >
                  <Ionicons name={typing ? "chevron-down" : "keypad-outline"} size={24} color={colors.navy} />
                </Pressable>
                <Pressable
                  onPress={() => (step === "listening" ? capture.finishNow() : void listen())}
                  style={[styles.mic, step === "listening" && styles.micOn]}
                  accessibilityRole="button"
                  accessibilityLabel={step === "listening" ? "J'ai fini de parler" : "Parler à Ayem"}
                >
                  <Ionicons name={step === "listening" ? "checkmark" : "mic"} size={30} color={colors.white} />
                </Pressable>
                <Pressable
                  onPress={() => {
                    openApp();
                    close();
                  }}
                  style={styles.side}
                  accessibilityRole="button"
                  accessibilityLabel="Ouvrir l'application"
                  hitSlop={8}
                >
                  <Ionicons name="open-outline" size={24} color={colors.navy} />
                </Pressable>
              </View>
            ) : null}

            <Text style={styles.legal}>Ayem, assistante virtuelle · simulation bac à sable</Text>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end", backgroundColor: "transparent" },
  cardWrap: { width: "100%" },
  card: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: 22,
    paddingTop: 14,
    gap: 8,
  },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  brand: { color: colors.orangeStrong, fontWeight: "900", fontSize: 14, letterSpacing: 0.2 },
  stage: { alignItems: "center", gap: 8, paddingTop: 4 },
  orbWrap: { width: 112, height: 112, alignItems: "center", justifyContent: "center" },
  ring: { position: "absolute", width: 104, height: 104, borderRadius: 52, borderWidth: 4 },
  status: { fontSize: 18, fontWeight: "800", color: colors.navy, textAlign: "center" },
  steps: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 4, marginTop: 2 },
  stepItem: { alignItems: "center", gap: 4, flex: 1 },
  stepDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.line },
  stepPast: { backgroundColor: colors.orange },
  stepNow: { backgroundColor: colors.orangeStrong, transform: [{ scale: 1.3 }] },
  stepText: { fontSize: 11, color: colors.muted, fontWeight: "600" },
  stepTextNow: { color: colors.orangeStrong, fontWeight: "800" },
  said: { color: colors.muted, fontStyle: "italic", textAlign: "center", fontSize: 15 },
  hint: { color: colors.muted, textAlign: "center", fontSize: 14 },
  reply: { color: colors.text, fontSize: 16, lineHeight: 22, textAlign: "center" },
  recap: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: 14, gap: 2, alignItems: "center" },
  recapTitle: { color: colors.muted, fontWeight: "700" },
  recapAmount: { color: colors.navy, fontSize: 26, fontWeight: "900" },
  recapLine: { color: colors.text, fontSize: 15 },
  pin: { gap: 6 },
  lead: { color: colors.success, fontWeight: "800", fontSize: 16 },
  primary: {
    minHeight: 52,
    borderRadius: radius.md,
    backgroundColor: colors.orangeStrong,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 4,
  },
  primaryText: { color: colors.white, fontWeight: "800", fontSize: 16 },
  typeRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  input: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.pill,
    paddingHorizontal: 18,
    backgroundColor: colors.surface,
    color: colors.text,
    fontSize: 15,
  },
  send: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.blue, alignItems: "center", justifyContent: "center" },
  controls: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 24, paddingVertical: 6 },
  side: { width: 48, height: 48, alignItems: "center", justifyContent: "center", borderRadius: 24, backgroundColor: colors.surface },
  mic: { width: 68, height: 68, borderRadius: 34, backgroundColor: colors.orangeStrong, alignItems: "center", justifyContent: "center" },
  micOn: { backgroundColor: colors.danger },
  legal: { color: colors.muted, fontSize: 11, textAlign: "center", paddingBottom: 8 },
});
