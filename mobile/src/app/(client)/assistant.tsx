import { useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  AppState,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect } from "expo-router";
import PersonaAvatar from "../../components/PersonaAvatar";
import { api } from "../../lib/api";
import { LiveVoiceSession } from "../../lib/live-voice";
import { AYEM, STAGE, asPersona, personaForLanguage, resolvePersona, type Persona } from "../../lib/personas";
import { playReplyAudio, stopReplyAudio } from "../../lib/reply-audio";
import { useSession } from "../../lib/session";
import { appendLiveTranscript } from "../../lib/shared/live-transcript";
import { repairSpokenText } from "../../lib/shared/speech-repair";
import { colors, radius } from "../../theme";

type Message = { id: string; role: "user" | "assistant" | "notice"; text: string; persona?: Persona };

type ChatReply = {
  message: string;
  conversationId?: string;
  language?: string;
  detectedLanguage?: string;
  audio_base64?: string;
  quickReplies?: string[];
  pendingAction?: Record<string, unknown> | null;
  persona?: unknown;
};

type LiveState = "idle" | "connecting" | "listening" | "hearing" | "speaking";

const FIRST_SUGGESTIONS = ["Quel est mon solde ?", "Voir mon historique", "Parler à un conseiller"];

const PENDING_NOTICE =
  "Cette opération se confirme par *555#, jamais dans la conversation. La confirmation n’est pas encore disponible dans l’application : finalisez-la depuis l’espace web.";

let nextId = 0;
const newId = () => `m${Date.now()}-${nextId++}`;

function frenchHello(hour: number) {
  return hour >= 5 && hour < 18 ? "Bonjour" : "Bonsoir";
}

export default function Assistant() {
  const { user } = useSession();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [live, setLive] = useState<LiveState>("idle");
  const [persona, setPersona] = useState<Persona>(AYEM);
  const [caption, setCaption] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>(FIRST_SUGGESTIONS);

  const session = useRef<LiveVoiceSession | null>(null);
  const conversationId = useRef<string | undefined>(undefined);
  const userPartial = useRef("");
  const assistantPartial = useRef("");
  const livePersona = useRef<Persona>(AYEM);
  const scroll = useRef<ScrollView>(null);
  const level = useRef(new Animated.Value(0)).current;

  const push = useCallback((message: Omit<Message, "id">) => {
    setMessages((old) => [...old, { ...message, id: newId() }]);
  }, []);

  const stopLive = useCallback(async () => {
    const current = session.current;
    session.current = null;
    await current?.stop();
    level.setValue(0);
    setLive("idle");
    setCaption("");
    setPersona(AYEM);
  }, [level]);

  const startLive = useCallback(async () => {
    stopReplyAudio();
    const s = new LiveVoiceSession();
    session.current = s;
    setLive("connecting");
    userPartial.current = "";
    assistantPartial.current = "";
    try {
      await s.start("fr", {
        onReady: () => setLive("listening"),
        onLevel: (value) => {
          level.setValue(Math.min(1, value * 2.5));
          if (value > 0.02 && !userPartial.current && !assistantPartial.current) setLive((st) => (st === "listening" ? "hearing" : st));
        },
        onSpeaking: (speaking) => setLive(speaking ? "speaking" : "listening"),
        onInterrupted: () => setLive("listening"),
        onTranscript: (role, text) => {
          if (role === "user") {
            userPartial.current = appendLiveTranscript(userPartial.current, text);
            setLive((st) => (st === "speaking" ? st : "hearing"));
            setCaption(`Vous : ${userPartial.current.trim().slice(0, 140)}`);
          } else {
            assistantPartial.current = appendLiveTranscript(assistantPartial.current, text);
            setCaption(`${livePersona.current.name} : ${assistantPartial.current.trim().slice(0, 140)}`);
          }
        },
        onLanguage: (lang) => {
          const p = personaForLanguage(lang) || AYEM;
          livePersona.current = p;
          setPersona(p);
        },
        onPersona: (raw) => {
          const p = asPersona(raw) || AYEM;
          livePersona.current = p;
          setPersona(p);
        },
        onPendingAction: (_action, message) => {
          push({ role: "notice", text: message?.trim() ? `${message.trim()}\n\n${PENDING_NOTICE}` : PENDING_NOTICE });
        },
        onTurnComplete: () => {
          const said = repairSpokenText(userPartial.current.trim());
          const answer = assistantPartial.current.trim();
          const by = livePersona.current;
          userPartial.current = "";
          assistantPartial.current = "";
          livePersona.current = AYEM;
          setCaption("");
          setMessages((old) => {
            const next = [...old];
            if (said) next.push({ id: newId(), role: "user", text: said });
            if (answer) next.push({ id: newId(), role: "assistant", text: answer, persona: by });
            return next;
          });
          setLive("listening");
        },
        onNotice: (message) => push({ role: "notice", text: message }),
        onDisconnected: (reason) => {
          void stopLive();
          push({ role: "notice", text: reason || "La conversation vocale s’est interrompue." });
        },
        onError: (message) => push({ role: "notice", text: message }),
      });
    } catch (err) {
      if (session.current === s) session.current = null;
      setLive("idle");
      push({ role: "notice", text: err instanceof Error ? err.message : "La conversation vocale n’a pas pu démarrer." });
    }
  }, [level, push, stopLive]);

  const toggleLive = () => {
    if (live === "idle") void startLive();
    else void stopLive();
  };

  // Micro coupé dès que l'écran n'est plus affiché ou que l'application passe en arrière-plan.
  useFocusEffect(
    useCallback(() => {
      return () => {
        stopReplyAudio();
        void stopLive();
      };
    }, [stopLive]),
  );
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        stopReplyAudio();
        void stopLive();
      }
    });
    return () => sub.remove();
  }, [stopLive]);

  const send = async (raw: string) => {
    const text = raw.trim();
    if (!text || sending) return;
    setInput("");
    setSuggestions([]);
    push({ role: "user", text });
    if (session.current?.isActive && session.current.sendText(text)) return;

    setSending(true);
    const res = await api.post<ChatReply>(
      "/api/chat",
      { message: text, conversationId: conversationId.current, language: "auto", includeAudio: true },
      45_000,
    );
    setSending(false);
    if (!res.ok) {
      push({ role: "notice", text: res.error });
      return;
    }
    const reply = res.data;
    conversationId.current = reply.conversationId || conversationId.current;
    const by = resolvePersona(reply.persona, reply.detectedLanguage || reply.language);
    push({ role: "assistant", text: reply.message, persona: by });
    if (reply.pendingAction) push({ role: "notice", text: PENDING_NOTICE });
    setSuggestions((reply.quickReplies || []).slice(0, 3));
    if (reply.audio_base64) {
      setPersona(by);
      const playing = await playReplyAudio(reply.audio_base64, () => setPersona(AYEM));
      if (!playing) setPersona(AYEM);
    }
  };

  const first = (user?.displayName || "").split(/\s+/)[0] || "";
  const hello = `${frenchHello(new Date().getHours())}${first ? `, ${first}` : ""}`;
  const status =
    live === "connecting"
      ? "Connexion…"
      : live === "listening"
        ? "Je vous écoute"
        : live === "hearing"
          ? "Je vous entends…"
          : live === "speaking"
            ? `${persona.name} vous répond`
            : "Touchez le micro pour parler";

  const ringScale = level.interpolate({ inputRange: [0, 1], outputRange: [1, 1.22] });
  const others = STAGE.filter((p) => p.id !== persona.id);

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <View style={styles.stage}>
          <View style={styles.stageRow}>
            <View style={styles.side}>
              {others.slice(0, 2).map((p) => (
                <PersonaAvatar key={p.id} id={p.id} size={44} dimmed />
              ))}
            </View>
            <View style={styles.orbWrap}>
              <Animated.View
                style={[styles.orbRing, { transform: [{ scale: ringScale }], opacity: live === "idle" ? 0 : 0.9 }]}
              />
              <PersonaAvatar id={persona.id} size={112} ring />
            </View>
            <View style={styles.side}>
              {others.slice(2).map((p) => (
                <PersonaAvatar key={p.id} id={p.id} size={44} dimmed />
              ))}
            </View>
          </View>
          <Text style={styles.name}>{persona.name}</Text>
          <Text style={styles.status} accessibilityLiveRegion="polite">
            {status}
          </Text>
          {caption ? (
            <Text style={styles.caption} numberOfLines={2}>
              {caption}
            </Text>
          ) : null}
        </View>

        <ScrollView
          ref={scroll}
          style={styles.thread}
          contentContainerStyle={styles.threadContent}
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
          keyboardShouldPersistTaps="handled"
        >
          {messages.length === 0 ? (
            <View style={styles.greeting}>
              <Text style={styles.hello}>{hello}</Text>
              <Text style={styles.helloSub}>Je suis Ayem. Parlez-moi en touchant le micro, ou écrivez votre question.</Text>
            </View>
          ) : null}
          {messages.map((m) =>
            m.role === "notice" ? (
              <View key={m.id} style={styles.notice}>
                <Ionicons name="information-circle-outline" size={18} color={colors.blue} />
                <Text style={styles.noticeText}>{m.text}</Text>
              </View>
            ) : m.role === "user" ? (
              <View key={m.id} style={[styles.bubble, styles.userBubble]}>
                <Text style={styles.userText}>{m.text}</Text>
              </View>
            ) : (
              <View key={m.id} style={styles.assistantRow}>
                <PersonaAvatar id={m.persona?.id || "ayem"} size={30} />
                <View style={[styles.bubble, styles.assistantBubble]}>
                  <Text style={styles.by}>{m.persona?.name || "Ayem"}</Text>
                  <Text style={styles.assistantText}>{m.text}</Text>
                </View>
              </View>
            ),
          )}
          {sending ? <Text style={styles.typing}>Ayem rédige sa réponse…</Text> : null}
          {suggestions.length > 0 ? (
            <View style={styles.chips}>
              {suggestions.map((s) => (
                <Pressable key={s} style={styles.chip} onPress={() => void send(s)} accessibilityRole="button">
                  <Text style={styles.chipText}>{s}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </ScrollView>

        <View style={styles.composer}>
          <Pressable
            onPress={toggleLive}
            style={[styles.mic, live !== "idle" && styles.micOn]}
            accessibilityRole="button"
            accessibilityLabel={live === "idle" ? "Parler à Ayem" : "Arrêter la conversation vocale"}
          >
            <Ionicons name={live === "idle" ? "mic" : "stop"} size={26} color={colors.white} />
          </Pressable>
          <TextInput
            style={styles.input}
            value={input}
            onChangeText={setInput}
            placeholder="Écrivez votre question"
            placeholderTextColor={colors.muted}
            returnKeyType="send"
            onSubmitEditing={() => void send(input)}
            accessibilityLabel="Votre question"
          />
          <Pressable
            onPress={() => void send(input)}
            style={[styles.send, (!input.trim() || sending) && { opacity: 0.4 }]}
            disabled={!input.trim() || sending}
            accessibilityRole="button"
            accessibilityLabel="Envoyer"
          >
            <Ionicons name="send" size={20} color={colors.white} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.white },
  stage: { alignItems: "center", paddingTop: 12, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: colors.line },
  stageRow: { flexDirection: "row", alignItems: "center", gap: 18 },
  side: { gap: 8, width: 44 },
  orbWrap: { width: 140, height: 140, alignItems: "center", justifyContent: "center" },
  orbRing: { position: "absolute", width: 136, height: 136, borderRadius: 68, borderWidth: 4, borderColor: colors.orange },
  name: { marginTop: 6, fontSize: 18, fontWeight: "900", color: colors.navy },
  status: { color: colors.orangeStrong, fontWeight: "700" },
  caption: { marginTop: 4, color: colors.muted, paddingHorizontal: 24, textAlign: "center" },
  thread: { flex: 1, backgroundColor: colors.surface },
  threadContent: { padding: 16, gap: 10 },
  greeting: { gap: 6, paddingVertical: 12 },
  hello: { fontSize: 24, fontWeight: "900", color: colors.navy },
  helloSub: { color: colors.muted, fontSize: 15, lineHeight: 22 },
  bubble: { maxWidth: "82%", borderRadius: radius.lg, paddingHorizontal: 14, paddingVertical: 10 },
  userBubble: { alignSelf: "flex-end", backgroundColor: colors.orangeStrong },
  userText: { color: colors.white, fontSize: 15, lineHeight: 21 },
  assistantRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  assistantBubble: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  by: { fontSize: 11, fontWeight: "800", color: colors.orangeStrong, marginBottom: 2 },
  assistantText: { color: colors.text, fontSize: 15, lineHeight: 21 },
  notice: { flexDirection: "row", gap: 8, backgroundColor: colors.blueSoft, borderRadius: radius.md, padding: 12 },
  noticeText: { flex: 1, color: colors.text, fontSize: 13, lineHeight: 19 },
  typing: { color: colors.muted, fontStyle: "italic" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  chip: { borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 9 },
  chipText: { color: colors.text, fontWeight: "600" },
  composer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    backgroundColor: colors.white,
  },
  mic: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.orangeStrong, alignItems: "center", justifyContent: "center" },
  micOn: { backgroundColor: colors.danger },
  input: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.pill,
    paddingHorizontal: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    color: colors.text,
    fontSize: 15,
  },
  send: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.blue, alignItems: "center", justifyContent: "center" },
});
