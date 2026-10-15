import { useCallback, useEffect, useRef, useState } from "react";
import { Animated, AppState, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect } from "expo-router";
import PersonaAvatar from "../../components/PersonaAvatar";
import PinSheet from "../../components/PinSheet";
import { api } from "../../lib/api";
import { LiveVoiceSession, ensureMicPermission } from "../../lib/live-voice";
import { pickContact } from "../../lib/contacts";
import { formatXaf } from "../../lib/format";
import { operationFromPending, type Operation } from "../../lib/operations";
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
  pendingAction?: Record<string, unknown> | null;
  persona?: unknown;
};

type LiveState = "idle" | "connecting" | "listening" | "speaking";


let nextId = 0;
const newId = () => `m${Date.now()}-${nextId++}`;

/**
 * Espace Ayem, sobre : un visage, une ligne d'état, la conversation, le micro.
 * Le visage affiché est celui qui parle ; dès qu'un personnage a fini, Ayem
 * reprend sa place (le serveur n'annonce pas toujours ce retour).
 */
export default function Assistant() {
  const { user } = useSession();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [live, setLive] = useState<LiveState>("idle");
  const [persona, setPersona] = useState<Persona>(AYEM);
  const [caption, setCaption] = useState("");
  /** Opération proposée par Ayem, à confirmer par le code *555#. */
  const [pending, setPending] = useState<Operation | null>(null);

  const session = useRef<LiveVoiceSession | null>(null);
  const conversationId = useRef<string | undefined>(undefined);
  const userPartial = useRef("");
  const assistantPartial = useRef("");
  const livePersona = useRef<Persona>(AYEM);
  /** Vrai pendant la demande d'accès au micro : la boîte de dialogue n'est pas une sortie de l'application. */
  const askingMic = useRef(false);
  const scroll = useRef<ScrollView>(null);
  const level = useRef(new Animated.Value(0)).current;

  const push = useCallback((message: Omit<Message, "id">) => {
    setMessages((old) => [...old, { ...message, id: newId() }]);
  }, []);

  /** Opération proposée : le pavé *555# s'ouvre ; une proposition non exécutable reste un message. */
  const propose = useCallback(
    (raw: unknown, message?: string) => {
      const op = operationFromPending(raw);
      if (op) setPending(op);
      else if (message?.trim()) push({ role: "notice", text: message.trim() });
    },
    [push],
  );

  const stopLive = useCallback(async () => {
    const current = session.current;
    session.current = null;
    await current?.stop();
    level.setValue(0);
    livePersona.current = AYEM;
    setLive("idle");
    setCaption("");
    setPersona(AYEM);
  }, [level]);

  const startLive = useCallback(async () => {
    stopReplyAudio();
    setLive("connecting");
    askingMic.current = true;
    const allowed = await ensureMicPermission().catch(() => false);
    askingMic.current = false;
    if (!allowed) {
      setLive("idle");
      push({ role: "notice", text: "Autorisez le micro pour parler à Ayem." });
      return;
    }
    const s = new LiveVoiceSession();
    session.current = s;
    userPartial.current = "";
    assistantPartial.current = "";
    livePersona.current = AYEM;
    setPersona(AYEM);
    try {
      await s.start("fr", {
        onReady: () => setLive("listening"),
        onLevel: (value) => level.setValue(Math.min(1, value * 2.5)),
        onSpeaking: (speaking) => setLive(speaking ? "speaking" : "listening"),
        onInterrupted: () => setLive("listening"),
        onTranscript: (role, text) => {
          if (role === "user") {
            userPartial.current = appendLiveTranscript(userPartial.current, text);
            setCaption(userPartial.current.trim().slice(-120));
          } else {
            assistantPartial.current = appendLiveTranscript(assistantPartial.current, text);
            setCaption(assistantPartial.current.trim().slice(-120));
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
        onPendingAction: (action, message) => propose(action, message),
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
          // Fin du tour : Ayem reprend la place, même sans annonce du serveur.
          setPersona(AYEM);
          setLive("listening");
        },
        onNotice: (message) => push({ role: "notice", text: message }),
        onDisconnected: (reason) => {
          void stopLive();
          push({ role: "notice", text: reason || "Conversation vocale interrompue." });
        },
        onError: (message) => push({ role: "notice", text: message }),
      });
    } catch (err) {
      if (session.current === s) session.current = null;
      setLive("idle");
      setPersona(AYEM);
      push({ role: "notice", text: err instanceof Error ? err.message : "La conversation vocale n’a pas pu démarrer." });
    }
  }, [level, propose, push, stopLive]);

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
      if (state !== "active" && !askingMic.current) {
        stopReplyAudio();
        void stopLive();
      }
    });
    return () => sub.remove();
  }, [stopLive]);

  const send = async (raw: string, options: { echo?: boolean } = {}) => {
    const text = raw.trim();
    if (!text || sending) return;
    setInput("");
    if (options.echo !== false) push({ role: "user", text });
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
    if (reply.pendingAction) propose(reply.pendingAction);
    // Le visage suit la voix : le personnage pendant sa réponse audio, puis Ayem.
    if (reply.audio_base64) {
      setPersona(by);
      const playing = await playReplyAudio(reply.audio_base64, () => setPersona(AYEM));
      if (!playing) setPersona(AYEM);
    } else {
      setPersona(AYEM);
    }
  };

  /** Visage touché : le personnage se présente dans sa langue (présentation enregistrée). */
  const present = (p: Persona) => {
    if (p.greeting) void send(p.greeting, { echo: false });
  };

  const first = (user?.displayName || "").split(/\s+/)[0] || "";
  const status =
    live === "connecting" ? "Connexion…" : live === "listening" ? "Je vous écoute" : live === "speaking" ? "Parle" : sending ? "Réfléchit…" : "";
  const ringScale = level.interpolate({ inputRange: [0, 1], outputRange: [1, 1.22] });
  const others = STAGE.filter((p) => p.id !== persona.id);

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <View style={styles.stage}>
          <View style={styles.orbWrap}>
            <Animated.View style={[styles.orbRing, { transform: [{ scale: ringScale }], opacity: live === "idle" ? 0 : 0.9 }]} />
            <PersonaAvatar id={persona.id} size={104} ring />
          </View>
          <Text style={styles.name} accessibilityLiveRegion="polite">
            {persona.name}
            {status ? <Text style={styles.status}> · {status}</Text> : null}
          </Text>
          {caption ? (
            <Text style={styles.caption} numberOfLines={2}>
              {caption}
            </Text>
          ) : null}
          <View style={styles.faces}>
            {others.map((p) => (
              <Pressable
                key={p.id}
                onPress={() => present(p)}
                disabled={!p.greeting || sending}
                accessibilityRole="button"
                accessibilityLabel={p.greeting ? `${p.name}, ${p.label}` : p.name}
                hitSlop={6}
              >
                <PersonaAvatar id={p.id} size={40} />
              </Pressable>
            ))}
          </View>
        </View>

        <ScrollView
          ref={scroll}
          style={styles.thread}
          contentContainerStyle={styles.threadContent}
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
          keyboardShouldPersistTaps="handled"
        >
          {messages.length === 0 ? <Text style={styles.hello}>{first ? `Bonjour ${first}` : "Bonjour"}</Text> : null}
          {messages.map((m) =>
            m.role === "notice" ? (
              <Text key={m.id} style={styles.notice}>
                {m.text}
              </Text>
            ) : m.role === "user" ? (
              <View key={m.id} style={[styles.bubble, styles.userBubble]}>
                <Text style={styles.userText}>{m.text}</Text>
              </View>
            ) : (
              <View key={m.id} style={styles.assistantRow}>
                <PersonaAvatar id={m.persona?.id || "ayem"} size={28} />
                <View style={[styles.bubble, styles.assistantBubble]}>
                  <Text style={styles.assistantText}>{m.text}</Text>
                </View>
              </View>
            ),
          )}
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
          <Pressable
            onPress={async () => {
              // Contact du téléphone : son numéro rejoint la phrase (« Envoie 5000 au 06… (Paul) »).
              const picked = await pickContact().catch(() => null);
              if (!picked) return;
              if ("error" in picked) return push({ role: "notice", text: picked.error });
              setInput((v) => `${v.trim() ? `${v.trim()} ` : "Envoie "}au ${picked.phone} (${picked.name})`.trim());
            }}
            style={styles.contact}
            accessibilityRole="button"
            accessibilityLabel="Choisir un contact"
            hitSlop={6}
          >
            <Ionicons name="people-outline" size={24} color={colors.navy} />
          </Pressable>
          <TextInput
            style={styles.input}
            value={input}
            onChangeText={setInput}
            placeholder="Écrire à Ayem"
            placeholderTextColor={colors.muted}
            returnKeyType="send"
            onSubmitEditing={() => void send(input)}
            accessibilityLabel="Votre message"
          />
          {input.trim() ? (
            <Pressable
              onPress={() => void send(input)}
              style={[styles.send, sending && { opacity: 0.4 }]}
              disabled={sending}
              accessibilityRole="button"
              accessibilityLabel="Envoyer"
            >
              <Ionicons name="arrow-up" size={22} color={colors.white} />
            </Pressable>
          ) : null}
        </View>
      </KeyboardAvoidingView>

      <PinSheet
        operation={pending}
        onClose={() => setPending(null)}
        onDone={(receipt) => push({ role: "notice", text: `Opération confirmée : ${formatXaf(receipt.amount)}, référence ${receipt.reference}.` })}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.white },
  stage: { alignItems: "center", paddingTop: 16, paddingBottom: 12, gap: 6 },
  orbWrap: { width: 128, height: 128, alignItems: "center", justifyContent: "center" },
  orbRing: { position: "absolute", width: 124, height: 124, borderRadius: 62, borderWidth: 4, borderColor: colors.orange },
  name: { fontSize: 17, fontWeight: "800", color: colors.navy },
  status: { fontWeight: "600", color: colors.orangeStrong },
  caption: { color: colors.muted, paddingHorizontal: 28, textAlign: "center" },
  faces: { flexDirection: "row", gap: 14, marginTop: 4 },
  thread: { flex: 1 },
  threadContent: { paddingHorizontal: 16, paddingVertical: 12, gap: 10 },
  hello: { fontSize: 22, fontWeight: "800", color: colors.navy, textAlign: "center", marginTop: 24 },
  bubble: { maxWidth: "82%", borderRadius: radius.lg, paddingHorizontal: 14, paddingVertical: 10 },
  userBubble: { alignSelf: "flex-end", backgroundColor: colors.orangeStrong },
  userText: { color: colors.white, fontSize: 15, lineHeight: 21 },
  assistantRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  assistantBubble: { backgroundColor: colors.surface },
  assistantText: { color: colors.text, fontSize: 15, lineHeight: 21 },
  notice: { color: colors.muted, fontSize: 13, textAlign: "center", paddingHorizontal: 12 },
  composer: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12 },
  mic: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.orangeStrong, alignItems: "center", justifyContent: "center" },
  micOn: { backgroundColor: colors.danger },
  contact: { width: 40, height: 48, alignItems: "center", justifyContent: "center" },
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
});
