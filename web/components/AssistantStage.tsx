"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Headphones,
  History,
  Keyboard,
  Languages,
  Mic,
  MoreHorizontal,
  Radio,
  Send,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from "lucide-react";
import { LiveVoiceSession } from "../lib/live-voice";
import { appendLiveTranscript } from "../lib/live-transcript";
import { api, formatXaf, newIdempotencyKey } from "../lib/api-client";
import {
  looksLikeCapabilityRefusal,
  looksLikeHandoff,
  repairSpokenText,
} from "../lib/speech-repair";
import { facilitatorTicketMessage, ticketReference } from "../lib/escalate-copy";
import { contextualSuggestions } from "../lib/chat-suggestions";
import PersonaAvatar from "./PersonaAvatar";
import { PersonaFaces, PersonaPeers } from "./PersonaStage";
import { toUserNotice } from "../lib/user-notice";
import { asPersona, personaForLanguage, personaName, resolvePersona, type Persona } from "../lib/personas";
import { AYEM_FALLBACK_CLIPS, browserMaySpeak, pickAyemVoice } from "../lib/browser-voice";
import { LIVE_AUTH_ERROR, fetchLiveToken } from "../lib/live-token";
import UssdPinModal, { type PendingMoneyAction } from "./UssdPinModal";

type ChatCard = {
  type?: string;
  id?: string;
  title?: string;
  text?: string;
  meta?: string;
  price?: string;
  color?: string;
};

type ChatSource = {
  title?: string;
  source_type?: string;
  source_url?: string;
  layer?: string;
  score?: number;
};

type Msg = {
  role: "user" | "assistant";
  text: string;
  mode?: "live" | "voice" | "text";
  cards?: ChatCard[];
  sources?: ChatSource[];
  quickReplies?: string[];
  escalate?: boolean;
  escalateReason?: string;
  /** Personnage qui a porté la réponse (OBIANG en fang, MOUSSAVOU en yipunu). */
  persona?: Persona | null;
};

type HistoryItem = {
  id: string;
  title: string;
  updatedAt: number;
  preview: string;
  messageCount: number;
};

function asPendingMoney(raw: unknown): PendingMoneyAction | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const type = String(row.type || "");
  if (!["transfer", "cash_out", "airtime", "bill"].includes(type)) return null;
  const amount = Number(row.amount);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return {
    type: type as PendingMoneyAction["type"],
    amount,
    currency: typeof row.currency === "string" ? row.currency : "XAF",
    label: String(row.label || "Opération Moov Money"),
    ussdMenu: typeof row.ussdMenu === "string" ? row.ussdMenu : "*555#",
    recipient: typeof row.recipient === "string" ? row.recipient : undefined,
    recipientName: typeof row.recipientName === "string" ? row.recipientName : undefined,
    agencyId: typeof row.agencyId === "string" ? row.agencyId : undefined,
    agencyName: typeof row.agencyName === "string" ? row.agencyName : undefined,
    provider: typeof row.provider === "string" ? row.provider : undefined,
    reference: typeof row.reference === "string" ? row.reference : undefined,
    product: typeof row.product === "string" ? row.product : undefined,
  };
}

function asPendingEscalate(raw: unknown): { auto: boolean; reason: string; summary: string } | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  if (row.kind !== "escalate") return null;
  return {
    auto: row.auto !== false,
    reason: typeof row.reason === "string" ? row.reason : "Demande d’un conseiller",
    summary: typeof row.summary === "string" ? row.summary : "",
  };
}

function moneyContext(action: PendingMoneyAction) {
  if (action.type === "cash_out") {
    return { type: "cash_out" as const, amount: action.amount, agencyId: action.agencyId || "" };
  }
  if (action.type === "bill") {
    return {
      type: "bill" as const,
      amount: action.amount,
      provider: action.provider || "SEEG",
      reference: action.reference || `DEMO-${action.amount}`,
    };
  }
  if (action.type === "airtime") {
    return { type: "airtime" as const, amount: action.amount, recipient: action.recipient || "" };
  }
  return { type: "transfer" as const, amount: action.amount, recipient: action.recipient || "" };
}

/** Langues que le moteur de transcription sait viser explicitement. */
const SPOKEN_LANGS = new Set(["fr", "en", "fang"]);

/** Langues natales reconnues — libellés affichés au client. */
const VERNACULAR_LABELS: Record<string, string> = {
  fang: "fang",
  punu: "yipunu (punu)",
  bakota: "ikota (bakota)",
  myene: "myènè (mpongwè)",
};

const SUGGESTIONS = [
  "Mon solde",
  "Envoyer de l’argent",
  "Retrait Moov Money",
  "Mes transactions",
  "Parler à un agent",
  "Statut de ma réclamation",
];

const SUGGESTIONS_FANG = [
  "Mbolo",
  "Ma nsua solde",
  "Ma nsua Moov Money *555#",
  "Ma koumou mwan",
  "Ma nsua agent",
];

const SILENCE_MS = 3000;

const TICKET_STATUS_FR: Record<string, string> = {
  OPEN: "ouverte",
  IN_PROGRESS: "en cours de traitement",
  WAITING_CUSTOMER: "en attente de votre réponse",
  RESOLVED: "résolue",
  CLOSED: "clôturée",
};

type Props = {
  notify: (s: string) => void;
  /** Personnage qui porte la réponse courante (OBIANG, MOUSSAVOU) ou null pour Ayem. */
  onPersona?: (persona: Persona | null) => void;
};

type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: {
    results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }>;
  }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
};

type VoiceMode = "live" | "turn";

/** Expérience assistant Moov — Live bidirectionnel par défaut ; tour Whisper seulement si l’API force turn. */
export default function AssistantStage({ notify, onPersona }: Props) {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [message, setMessage] = useState("");
  const [conversationId, setConversationId] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [textMode, setTextMode] = useState(false);
  const [useWhisper, setUseWhisper] = useState(true);
  const [voiceMode, setVoiceMode] = useState<VoiceMode>("live");
  const [liveActive, setLiveActive] = useState(false);
  const [backendOnline, setBackendOnline] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [status, setStatus] = useState("Touchez la bulle pour démarrer la conversation");
  /** Langue natale reconnue (fang, yipunu, ikota, myènè) — affichée en badge. */
  const [detectedLang, setDetectedLang] = useState("");
  /** D'où vient la voix réellement entendue (prise de cabine, synthèse, repli
   *  navigateur). Information de diagnostic : elle va dans la console, pas à l'écran. */
  const noteVoiceSource = (source: string) => {
    console.info(`[voix] ${source}`);
  };
  /** Personnage de la dernière réponse en langue natale : son visage prend l'orbe. */
  const [activePersona, setActivePersona] = useState<Persona | null>(null);
  /** Miroir de `activePersona` pour les rappels Live, qui ne voient pas l'état courant. */
  const activePersonaRef = useRef<Persona | null>(null);
  const [chatMenuOpen, setChatMenuOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);
  const [feedback, setFeedback] = useState<Record<number, "up" | "down">>({});
  const [pendingEscalate, setPendingEscalate] = useState<{ reason?: string } | null>(null);
  const [pendingUssd, setPendingUssd] = useState<PendingMoneyAction | null>(null);
  const [ussdOpen, setUssdOpen] = useState(false);
  const [ussdError, setUssdError] = useState("");
  const [ussdBusy, setUssdBusy] = useState(false);
  const [quickReplies, setQuickReplies] = useState<string[]>(SUGGESTIONS);
  const chatEnd = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<Recognition | null>(null);
  const silenceTimer = useRef<number | null>(null);
  const transcriptBuf = useRef("");
  const sendingRef = useRef(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const liveRef = useRef<LiveVoiceSession | null>(null);
  const liveUserPartial = useRef("");
  const liveAssistantPartial = useRef("");
  /** Personnage annoncé par l'API pour le tour Live en cours (réponse enregistrée). */
  const livePersonaRef = useRef<Persona | null>(null);
  /** Langue parlée telle que l'API l'a reconnue, pour la prise vocale suivante.
   *  Whisper n'a qu'une amorce fang si on la lui demande : envoyer « fr » par
   *  défaut condamnait toute reconnaissance du fang au micro. */
  const spokenLangRef = useRef<"fr" | "en" | "fang">("fr");
  const rememberSpokenLang = (lang?: string) => {
    if (lang && SPOKEN_LANGS.has(lang)) {
      spokenLangRef.current = lang as "fr" | "en" | "fang";
    }
  };
  const textModeRef = useRef(false);
  const apiBaseRef = useRef<string | undefined>(undefined);
  /** Jeton Live (scope assistant:live) fourni par /api/assistant/status. */
  const liveTokenRef = useRef<string>("");
  const liveStartingRef = useRef(false);
  /** Une seule reprise automatique après un refus d'accès du Live (jeton neuf). */
  const liveAuthRetryRef = useRef(false);
  const startLiveRef = useRef<(() => Promise<void>) | null>(null);
  const liveUserIdRef = useRef("");
  /** Solde du socle au moment du statut, transmis au Live. */
  const liveBalanceRef = useRef<number | undefined>(undefined);
  /** true seulement si le health FastAPI impose le mode tour. */
  const forceTurnRef = useRef(false);
  const ticketSigRef = useRef<string | null>(null);
  /** Dernier message utilisateur envoyé, pour détecter l'intention et calculer des suggestions contextuelles. */
  const lastUserTextRef = useRef("");
  const escalateInFlight = useRef(false);
  const skipAssistantRefusalRef = useRef(false);
  const requestAgentRef = useRef<(reason?: string, opts?: { replaceLastAssistant?: boolean; summary?: string }) => Promise<void>>(
    async () => undefined,
  );

  useEffect(() => {
    textModeRef.current = textMode;
  }, [textMode]);

  // Le personnage remonte à l'app (barre d'en-tête) et retombe sur Ayem quand la scène se ferme.
  useEffect(() => {
    activePersonaRef.current = activePersona;
    onPersona?.(activePersona);
    return () => onPersona?.(null);
  }, [activePersona, onPersona]);

  useEffect(() => {
    let cancelled = false;
    const pollTickets = async () => {
      const result = await api.get<{
        items?: Array<{
          reference: string;
          status: string;
          updatedAt: string;
          summary?: string | null;
        }>;
      }>("/api/tickets");
      if (cancelled || !result.ok) return;
      const items = result.data.items || [];
      const sig = items.map((ticket) => `${ticket.reference}:${ticket.status}:${ticket.updatedAt}`).join("|");
      const previous = ticketSigRef.current;
      ticketSigRef.current = sig;
      if (previous === null || previous === sig) return;
      const previousStatus = new Map(
        previous
          .split("|")
          .filter(Boolean)
          .map((row) => {
            const [reference, status] = row.split(":");
            return [reference, status];
          }),
      );
      for (const ticket of items) {
        const oldStatus = previousStatus.get(ticket.reference);
        if (!oldStatus || oldStatus === ticket.status) continue;
        const label = TICKET_STATUS_FR[ticket.status] || ticket.status;
        const text = `Votre réclamation ${ticket.reference} est maintenant ${label}.`;
        notify(text);
        setMessages((current) => [...current, { role: "assistant", text }]);
      }
    };
    void pollTickets();
    const timer = window.setInterval(pollTickets, 20_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [notify]);

  useEffect(() => {
    chatEnd.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, loading, textMode, status]);

  const clearSilence = () => {
    if (silenceTimer.current) {
      window.clearTimeout(silenceTimer.current);
      silenceTimer.current = null;
    }
  };

  const stopAudio = () => {
    window.speechSynthesis?.cancel();
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = "";
      audioRef.current = null;
    }
    setSpeaking(false);
  };

  const stopRecording = () => {
    try {
      mediaRecorderRef.current?.state === "recording" && mediaRecorderRef.current.stop();
    } catch {
      /* ignore */
    }
    mediaRecorderRef.current = null;
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
  };

  const stopLive = useCallback(async () => {
    await liveRef.current?.stop();
    liveRef.current = null;
    setLiveActive(false);
    setListening(false);
    setSpeaking(false);
    setMicLevel(0);
  }, []);

  // Si la socket meurt sans callback, l'UI ne doit pas rester « Live actif ».
  useEffect(() => {
    if (!liveActive) return;
    const id = window.setInterval(() => {
      const session = liveRef.current;
      if (session && !session.isActive) {
        void session.stop().catch(() => undefined);
        liveRef.current = null;
        setLiveActive(false);
        setListening(false);
        setSpeaking(false);
        setMicLevel(0);
        setStatus("Live interrompu — touchez la bulle pour reprendre");
      }
    }, 1500);
    return () => window.clearInterval(id);
  }, [liveActive]);

  const startLive = useCallback(async () => {
    if (textModeRef.current || liveStartingRef.current) return;
    if (liveRef.current?.isActive) return;
    liveStartingRef.current = true;
    // Jeton neuf à chaque démarrage : celui de l'ouverture de la page expire en 5 min,
    // et la session web (24 h) est renouvelée si besoin.
    const fresh = await fetchLiveToken();
    if (fresh.token) {
      liveTokenRef.current = fresh.token;
      if (fresh.userId) liveUserIdRef.current = fresh.userId;
    } else if (fresh.reason === "session") {
      liveStartingRef.current = false;
      notify("Votre session a expiré : reconnectez-vous pour utiliser l'assistant vocal.");
      setStatus("Session expirée — reconnectez-vous");
      return;
    }
    const previous = liveRef.current;
    if (previous) {
      await previous.stop();
      if (liveRef.current === previous) liveRef.current = null;
    }
    const session = new LiveVoiceSession(
      apiBaseRef.current,
      liveTokenRef.current || undefined,
      liveUserIdRef.current || undefined,
      liveBalanceRef.current,
    );
    liveRef.current = session;
    setLiveActive(true);
    setListening(true);
    setVoiceMode("live");
    setStatus("Connexion…");
    liveUserPartial.current = "";
    liveAssistantPartial.current = "";

    try {
      await session.start("fr", {
        onReady: () => {
          liveAuthRetryRef.current = false;
          setBackendOnline(true);
          setStatus("Je vous écoute, parlez librement");
          setListening(true);
        },
        onLevel: (level: number) => {
          setMicLevel(level);
          // Feedback léger tant qu’aucune transcription n’est arrivée.
          if (
            level > 0.02 &&
            !liveUserPartial.current &&
            !liveAssistantPartial.current
          ) {
            setStatus("Je vous entends…");
          }
        },
        onSpeaking: (isSpeaking: boolean) => {
          setSpeaking(isSpeaking);
          if (isSpeaking) {
            setStatus("Je parle… (parlez pour m’interrompre)");
          } else if (!textModeRef.current) {
            setStatus("Live — j’écoute…");
            setListening(true);
          }
        },
        onInterrupted: () => {
          setSpeaking(false);
          setListening(true);
          setStatus("Live — j’écoute…");
        },
        onTranscript: (role: "user" | "assistant", text: string) => {
          if (!text.trim()) return;
          if (role === "user") {
            liveUserPartial.current = appendLiveTranscript(liveUserPartial.current, text);
            setStatus(`Vous : ${liveUserPartial.current.trim().slice(0, 80)}`);
          } else {
            liveAssistantPartial.current = appendLiveTranscript(
              liveAssistantPartial.current,
              text,
            );
            setStatus(`${personaName(activePersonaRef.current)} : ${liveAssistantPartial.current.trim().slice(0, 80)}`);
          }
        },
        onLanguage: (lang: string, label: string) => {
          // Le visage suit la langue reconnue : OBIANG en fang, MOUSSAVOU en yipunu,
          // Ayem dès que le client repasse au français ou à l'anglais.
          const persona = personaForLanguage(lang);
          livePersonaRef.current = persona;
          setActivePersona(persona);
          setDetectedLang(VERNACULAR_LABELS[lang] ? label : "");
          rememberSpokenLang(lang);
        },
        onPersona: (raw) => {
          // Réponse enregistrée servie par l'API pendant le Live : le personnage prend l'orbe
          // et signera la bulle du tour ; null quand Ayem reprend en français.
          const persona = asPersona(raw);
          livePersonaRef.current = persona;
          setActivePersona(persona);
          if (!persona) setDetectedLang("");
        },
        onNotice: (msg: string) => {
          notify(msg);
        },
        onPendingAction: (raw, message) => {
          const pending = asPendingMoney(raw);
          if (pending) {
            setPendingUssd(pending);
            setUssdOpen(true);
            setUssdError("");
            return;
          }
          const handoff = asPendingEscalate(raw);
          if (handoff?.auto) {
            // Attendre turn_complete (fin lecture) pour éviter une 2ᵉ voix mid-drain.
            skipAssistantRefusalRef.current = true;
            return;
          }
          if (message?.trim()) {
            setMessages((old) => [...old, { role: "assistant", text: message.trim(), mode: "live" }]);
          }
        },
        onTurnComplete: () => {
          const user = repairSpokenText(liveUserPartial.current.trim());
          const assistant = liveAssistantPartial.current.trim();
          liveUserPartial.current = "";
          liveAssistantPartial.current = "";
          const takeCharge = looksLikeHandoff(user) || skipAssistantRefusalRef.current;
          const hideRefusal = takeCharge && looksLikeCapabilityRefusal(assistant);
          const persona = livePersonaRef.current;
          livePersonaRef.current = null;
          setMessages((old) => {
            const next = [...old];
            if (user) next.push({ role: "user", text: user, mode: "live" });
            if (assistant && !hideRefusal) next.push({ role: "assistant", text: assistant, mode: "live", persona });
            return next;
          });
          if (takeCharge) {
            skipAssistantRefusalRef.current = false;
            void requestAgentRef.current(
              looksLikeHandoff(user)
                ? "Le client demande qu’Ayem prenne en charge et ouvre un dossier."
                : "Demande de prise en charge Ayem",
              {
                replaceLastAssistant: true,
                summary: user,
              },
            );
          } else {
            skipAssistantRefusalRef.current = false;
          }
          setListening(true);
          setStatus("Live — continuez, je vous écoute");
        },
        onDisconnected: (reason: string) => {
          void stopLive();
          setStatus("Live interrompu — touchez la bulle pour reprendre");
          notify(reason || "Connexion Live interrompue");
        },
        onError: (msg: string) => {
          // Refus d'accès : la reprise avec un jeton neuf est gérée à l'échec du démarrage.
          if (LIVE_AUTH_ERROR.test(msg)) return;
          if (/retouchez la bulle|session live termin/i.test(msg)) {
            void stopLive();
            setStatus("Live interrompu — touchez la bulle pour reprendre");
            notify(msg);
            return;
          }
          notify(msg);
          void (async () => {
            await stopLive();
            // Fallback produit : mode tour (voix femme Gemini Aoede).
            setVoiceMode("turn");
            setStatus("Touchez la bulle pour parler");
          })();
        },
        onDebug: (msg: string) => {
          if (typeof console !== "undefined") console.debug("[Moov Live]", msg);
        },
      });
      // Garde-fou : si la session meurt sans passer par onDisconnected
      // (race stop/close), resynchroniser l'UI.
      if (!session.isActive && liveRef.current === session) {
        liveRef.current = null;
        setLiveActive(false);
        setListening(false);
        setSpeaking(false);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Live indisponible";
      const name = error instanceof DOMException ? error.name : "";
      await session.stop();
      liveRef.current = null;
      setLiveActive(false);
      setListening(false);
      // Jeton refusé (expiré, absent, non reconnu) : une reprise avec un jeton neuf
      // plutôt que de renvoyer le client en mode tour jusqu'au rechargement de la page.
      if (LIVE_AUTH_ERROR.test(msg) && !liveAuthRetryRef.current) {
        liveAuthRetryRef.current = true;
        liveStartingRef.current = false;
        setStatus("Reconnexion du Live…");
        try {
          await startLiveRef.current?.();
        } finally {
          liveAuthRetryRef.current = false;
        }
        return;
      }
      notify(msg);
      // Micro / geste utilisateur : rester en Live, demander un tap.
      if (name === "NotAllowedError" || /permission|micro|NotAllowed/i.test(msg)) {
        setVoiceMode("live");
        setStatus("Touchez la bulle pour autoriser le micro");
        return;
      }
      setVoiceMode("turn");
      setStatus("Touchez la bulle pour parler");
    } finally {
      liveStartingRef.current = false;
    }
  }, [notify, stopLive]);
  startLiveRef.current = startLive;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/assistant/status", {
          cache: "no-store",
          credentials: "include",
        });
        const data = (await res.json()) as {
          online?: boolean;
          voice_mode?: string;
          api_url?: string;
          live_token?: string;
          userId?: string;
          balance?: number;
        };
        if (cancelled) return;
        if (data.api_url) apiBaseRef.current = data.api_url.replace(/\/$/, "");
        if (data.live_token) liveTokenRef.current = data.live_token;
        if (data.userId) liveUserIdRef.current = data.userId;
        liveBalanceRef.current = typeof data.balance === "number" ? data.balance : undefined;
        setBackendOnline(Boolean(data.online));
        // Live par défaut dès que l’API est joignable ; turn seulement si forcé.
        const forcedTurn = data.online === true && data.voice_mode === "turn";
        forceTurnRef.current = forcedTurn;
        const mode: VoiceMode = forcedTurn ? "turn" : "live";
        setVoiceMode(mode);
        // Ne pas auto-démarrer : sans geste utilisateur, AudioContext reste
        // suspendu → aucun audio n’est envoyé (symptôme « je parle, rien »).
        setStatus(
          mode === "live"
            ? "Touchez la bulle pour démarrer la conversation"
            : "Touchez la bulle pour parler",
        );
      } catch {
        if (!cancelled) {
          setBackendOnline(false);
          forceTurnRef.current = false;
          setVoiceMode("live");
          setStatus("Connexion en cours, un instant…");
        }
      }
    })();
    return () => {
      cancelled = true;
      void liveRef.current?.stop();
      liveRef.current = null;
      if (silenceTimer.current) window.clearTimeout(silenceTimer.current);
      recognitionRef.current?.stop();
      stopRecording();
      stopAudio();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const playServerAudio = (
    b64: string,
    mime: string,
    fallbackText: string,
    ttsEngine?: string,
    mayUseBrowser = true,
  ) => {
    // Règle voix : une réponse d'OBIANG ou de MOUSSAVOU n'est jamais lue par une
    // voix française du navigateur ; sans fichier audio, le texte reste affiché.
    const fallback = (reason: string) => {
      if (!mayUseBrowser) {
        // Jamais muet : Ayem signale (en français) que la réponse native est à l'écran.
        noteVoiceSource(`${reason} — réponse native affichée, Ayem le signale`);
        playClip(AYEM_FALLBACK_CLIPS.screen);
        return;
      }
      noteVoiceSource(`voix du navigateur — ${reason}`);
      speakBrowser(fallbackText);
    };
    if (!b64) {
      fallback("l’API n’a renvoyé aucun son");
      return;
    }
    // Prises humaines : cabine du corpus de démonstration (`*cabine-wav`) et lot 1
    // (`fang-recorded`, avec ou sans valeur recollée). Tout le reste est synthétisé.
    const recorded = /cabine-wav|fang-recorded|fang-synth/.test(ttsEngine || "");
    noteVoiceSource(
      recorded
        ? `prise de cabine (voix enregistrée${ttsEngine?.includes("+valeur") ? ", valeur recollée" : ""})`
        : `voix de synthèse (${ttsEngine || "inconnue"})`,
    );
    stopAudio();
    const url = `data:${mime || "audio/wav"};base64,${b64}`;
    const audio = new Audio(url);
    audioRef.current = audio;
    audio.onplay = () => {
      setSpeaking(true);
      setStatus("Je parle… (touchez pour arrêter)");
    };
    audio.onended = () => {
      setSpeaking(false);
      audioRef.current = null;
      setStatus(textMode ? "Écrivez votre question" : "Touchez la bulle pour parler");
    };
    audio.onerror = () => {
      audioRef.current = null;
      fallback("le son de l’API n’a pas pu être lu");
    };
    void audio.play().catch(() => {
      fallback("lecture refusée par le navigateur");
    });
  };

  // Phrase enregistrée par la voix d'Ayem : le tout dernier recours, jamais de silence.
  const playClip = (url: string) => {
    stopAudio();
    const audio = new Audio(url);
    audioRef.current = audio;
    audio.onplay = () => setSpeaking(true);
    audio.onended = () => {
      setSpeaking(false);
      audioRef.current = null;
      setStatus(textMode ? "Écrivez votre question" : "Touchez la bulle pour parler");
    };
    void audio.play().catch(() => setSpeaking(false));
  };

  const speakBrowser = (text: string) => {
    if (typeof window === "undefined" || !window.speechSynthesis) {
      playClip(AYEM_FALLBACK_CLIPS.screen);
      return;
    }
    stopAudio();
    // Ayem a toujours une voix de femme : sans voix féminine, sa phrase enregistrée.
    const picked = pickAyemVoice(window.speechSynthesis.getVoices());
    if (!picked) {
      noteVoiceSource("aucune voix féminine dans ce navigateur — Ayem signale la réponse à l'écran");
      playClip(AYEM_FALLBACK_CLIPS.screen);
      return;
    }
    const u = new SpeechSynthesisUtterance(text);
    u.voice = picked.voice;
    u.lang = picked.voice.lang || "fr-FR";
    u.pitch = picked.pitch;
    u.rate = 1.02;
    u.onstart = () => {
      setSpeaking(true);
      setStatus("Je parle… (touchez pour arrêter)");
    };
    u.onend = () => {
      setSpeaking(false);
      setStatus(textMode ? "Écrivez votre question" : "Touchez la bulle pour parler");
    };
    window.speechSynthesis.speak(u);
  };

  const applyReply = (payload: {
    message?: string;
    spoken?: string;
    conversationId?: string;
    audio_base64?: string;
    audio_mime?: string;
    cards?: ChatCard[];
    sources?: ChatSource[];
    quickReplies?: string[];
    escalate?: boolean;
    escalateReason?: string;
    escalateAuto?: boolean;
    detectedLanguage?: string;
    tts_engine?: string;
    pendingAction?: PendingMoneyAction | null;
    persona?: unknown;
  }) => {
    if (payload.conversationId) setConversationId(payload.conversationId);
    const vern = VERNACULAR_LABELS[payload.detectedLanguage || ""];
    // Le badge suit la réponse courante : il disparaît quand on repasse au français.
    setDetectedLang(vern || "");
    const persona = resolvePersona(payload.persona, payload.detectedLanguage);
    setActivePersona(persona);
    rememberSpokenLang(payload.detectedLanguage);
    const reply = (payload.message || "").trim();
    const spoken = (payload.spoken || reply).trim();
    // Priorité à l'intention détectée côté client (garantit des suggestions qui
    // varient réellement avec la conversation) ; à défaut, on garde celles du backend.
    const detected = contextualSuggestions(lastUserTextRef.current, reply);
    if (detected.length) setQuickReplies(detected);
    else if (payload.quickReplies?.length) setQuickReplies(payload.quickReplies);
    if (payload.escalateAuto) {
      setPendingEscalate(null);
    } else if (payload.escalate) {
      setPendingEscalate({ reason: payload.escalateReason });
    }
    const pending = asPendingMoney(payload.pendingAction);
    if (pending) {
      setPendingUssd(pending);
      setUssdOpen(true);
      setUssdError("");
    }
    setMessages((old) => [
      ...old,
      {
        role: "assistant",
        text: reply,
        mode: textMode ? "text" : "voice",
        cards: payload.cards || [],
        sources: payload.sources || [],
        quickReplies: payload.quickReplies || [],
        escalate: Boolean(payload.escalate) && !payload.escalateAuto,
        escalateReason: payload.escalateReason,
        persona,
      },
    ]);
    if (payload.escalateAuto) {
      void requestAgentRef.current(payload.escalateReason, { replaceLastAssistant: true, summary: reply });
    }
    const liveStillOn = Boolean(liveRef.current?.isActive);
    if (!textMode && !liveStillOn) {
      playServerAudio(
        payload.audio_base64 || "",
        payload.audio_mime || "",
        spoken,
        payload.tts_engine,
        browserMaySpeak(payload.detectedLanguage, Boolean(persona)),
      );
    } else if (textMode) {
      setStatus("Écrivez votre question");
    } else {
      setStatus("Live — continuez, je vous écoute");
    }
  };

  const loadHistory = async () => {
    try {
      const res = await fetch("/api/conversations", { credentials: "include", cache: "no-store" });
      const data = await res.json();
      if (res.ok) setHistoryItems(data.items || []);
    } catch {
      /* ignore */
    }
  };

  const openHistoryConversation = async (id: string) => {
    try {
      const res = await fetch(`/api/conversations?id=${encodeURIComponent(id)}`, {
        credentials: "include",
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Impossible d’ouvrir l’historique");
      setConversationId(id);
      setMessages(
        (data.messages || []).map((m: { role: string; text: string }) => ({
          role: m.role === "user" ? "user" : "assistant",
          text: m.text,
          mode: "text" as const,
        })),
      );
      setHistoryOpen(false);
      setTextMode(true);
      setStatus("Historique chargé — mode texte");
      notify("Conversation restaurée.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Historique indisponible");
    }
  };

  const requestAgent = async (reason?: string, opts?: { replaceLastAssistant?: boolean; summary?: string }) => {
    if (escalateInFlight.current) return;
    escalateInFlight.current = true;
    const recent = messages.slice(-8);
    const transcript = recent
      .map((m) => `${m.role === "user" ? "Client" : "Ayem"}: ${m.text.replace(/\n/g, " ").slice(0, 200)}`)
      .join(" | ");
    const summary = [reason || pendingEscalate?.reason || "Demande conseiller", opts?.summary, transcript]
      .filter(Boolean)
      .join(" || Contexte: ")
      .slice(0, 1200);
    try {
      const res = await fetch("/api/escalate", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId,
          reason: reason || pendingEscalate?.reason || "Demande conseiller",
          summary,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Escalade impossible");
      setPendingEscalate(null);
      const reference = ticketReference(data);
      const confirmation = facilitatorTicketMessage(reference);
      setMessages((old) => {
        const next = [...old];
        const last = next[next.length - 1];
        const shouldReplace =
          Boolean(opts?.replaceLastAssistant && last?.role === "assistant") ||
          Boolean(last?.role === "assistant" && looksLikeCapabilityRefusal(last.text));
        if (shouldReplace && last) {
          next[next.length - 1] = { ...last, text: confirmation, escalate: false };
          return next;
        }
        return [...next, { role: "assistant", text: confirmation, mode: textMode ? "text" : "live" }];
      });
      notify(`Dossier ${reference} ouvert — un conseiller prend le relais.`);
      if (liveActive && liveRef.current?.isActive) {
        liveRef.current.sendText(
          `[SYSTÈME] Dossier ${reference} ouvert. Confirme en une phrase chaleureuse que TU t’en occupes, ` +
            `donne la référence ${reference}, un conseiller Moov Money rappelle. ` +
            `N’affirme pas que tu ne peux pas. Ne dis pas d’appeler le 222.`,
        );
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : "Escalade impossible");
    } finally {
      escalateInFlight.current = false;
    }
  };
  requestAgentRef.current = requestAgent;

  const send = async (promptRaw?: string) => {
    const prompt = (promptRaw ?? message).trim();
    if (!prompt || loading || sendingRef.current) return;

    if (/^(confirmer|confirm)\s*\*555#?$/i.test(prompt) && pendingUssd) {
      setUssdOpen(true);
      setMessage("");
      return;
    }
    if (/^annuler$/i.test(prompt) && pendingUssd) {
      setPendingUssd(null);
      setUssdOpen(false);
      setUssdError("");
      setMessage("");
      setMessages((old) => [...old, { role: "user", text: prompt }, { role: "assistant", text: "Opération annulée. Rien n’a été débité." }]);
      return;
    }

    if (liveActive && liveRef.current?.isActive && !textMode) {
      setMessages((old) => [...old, { role: "user", text: prompt, mode: "live" }]);
      setMessage("");
      liveRef.current.sendText(prompt);
      setStatus("Live — message envoyé…");
      return;
    }

    sendingRef.current = true;
    clearSilence();
    recognitionRef.current?.stop();
    setListening(false);
    transcriptBuf.current = "";
    stopAudio();
    setMessages((old) => [...old, { role: "user", text: prompt, mode: "text" }]);
    setMessage("");
    setLoading(true);
    setStatus("Je contrôle la réponse…");
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: prompt,
          conversationId,
          language: "auto",
          userId: liveUserIdRef.current || undefined,
          includeAudio: !textMode && !liveRef.current?.isActive,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Service indisponible.");
      lastUserTextRef.current = prompt;
      applyReply(payload);
    } catch (error) {
      console.info("[assistant] échec de la réponse :", error);
      const err = toUserNotice(error);
      setMessages((old) => [...old, { role: "assistant", text: err }]);
      setStatus(textMode ? "Écrivez votre question" : "Touchez la bulle pour parler");
    } finally {
      setLoading(false);
      sendingRef.current = false;
    }
  };

  const confirmUssd = async (pin: string) => {
    if (!pendingUssd || ussdBusy) return;
    setUssdBusy(true);
    setUssdError("");
    try {
      const operation = moneyContext(pendingUssd);
      const issued = await api.post<{ confirmationToken: string }>("/api/payments/confirmation", {
        operation,
        pin,
      });
      if (!issued.ok) throw new Error(issued.error);
      const confirmationToken = issued.data.confirmationToken;
      const idempotencyKey = newIdempotencyKey();
      let result;
      if (pendingUssd.type === "cash_out") {
        result = await api.post<{ reference: string; amount: number; simulated?: boolean }>(
          "/api/moov-money/cash-out",
          {
            agencyId: pendingUssd.agencyId,
            agencyName: pendingUssd.agencyName,
            amount: pendingUssd.amount,
            confirmationToken,
            idempotencyKey,
          },
        );
      } else if (pendingUssd.type === "bill") {
        result = await api.post<{ reference: string; amount: number; simulated?: boolean }>(
          "/api/moov-money/bills",
          {
            provider: pendingUssd.provider,
            reference: pendingUssd.reference || `DEMO-${pendingUssd.amount}`,
            amount: pendingUssd.amount,
            confirmationToken,
            idempotencyKey,
          },
        );
      } else if (pendingUssd.type === "airtime") {
        result = await api.post<{ reference: string; amount: number; simulated?: boolean }>(
          "/api/moov-money/airtime",
          {
            recipient: pendingUssd.recipient,
            amount: pendingUssd.amount,
            confirmationToken,
            idempotencyKey,
          },
        );
      } else {
        result = await api.post<{ reference: string; amount: number; simulated?: boolean }>(
          "/api/moov-money/transactions",
          {
            recipient: pendingUssd.recipient,
            amount: pendingUssd.amount,
            confirmationToken,
            idempotencyKey,
            channel: "chat",
          },
        );
      }
      if (!result.ok) throw new Error(result.error);
      const receipt = `Opération confirmée (simulation) : ${pendingUssd.label} — ${formatXaf(result.data.amount)}. Réf. ${result.data.reference}.`;
      setMessages((old) => [...old, { role: "assistant", text: receipt, mode: textMode ? "text" : "live" }]);
      setPendingUssd(null);
      setUssdOpen(false);
      notify("Opération simulée confirmée.");
    } catch (cause) {
      setUssdError(cause instanceof Error ? cause.message : "Validation impossible.");
    } finally {
      setUssdBusy(false);
    }
  };

  const sendVoiceBlob = async (blob: Blob) => {
    if (loading || sendingRef.current) return;
    sendingRef.current = true;
    stopAudio();
    setLoading(true);
    setStatus("Je réfléchis…");
    setMessages((old) => [...old, { role: "user", text: "🎤 Message vocal…", mode: "voice" }]);
    try {
      const form = new FormData();
      form.append("file", blob, "audio.webm");
      form.append("language", spokenLangRef.current);
      if (conversationId) form.append("conversationId", conversationId);
      form.append("includeAudio", "true");
      const response = await fetch("/api/voice", { method: "POST", body: form });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Voice indisponible.");
      if (payload.transcript) {
        setMessages((old) => {
          const copy = [...old];
          const last = copy.length - 1;
          if (last >= 0 && copy[last].role === "user") {
            copy[last] = { role: "user", text: payload.transcript, mode: "voice" };
          }
          return copy;
        });
      }
      lastUserTextRef.current = payload.transcript || lastUserTextRef.current;
      applyReply(payload);
    } catch (error) {
      console.info("[voix] échec du tour vocal :", error);
      const err = toUserNotice(error);
      setMessages((old) => [...old, { role: "assistant", text: err }]);
      setStatus("Touchez la bulle pour parler");
      notify(err);
      if (!textMode) playClip(AYEM_FALLBACK_CLIPS.repeat);  // jamais un échec muet
    } finally {
      setLoading(false);
      sendingRef.current = false;
    }
  };

  const flushVoice = () => {
    const t = transcriptBuf.current.trim();
    transcriptBuf.current = "";
    clearSilence();
    recognitionRef.current?.stop();
    setListening(false);
    if (t) void send(t);
    else {
      setStatus("Je n’ai pas saisi. Retouchez la bulle.");
      notify("Aucune parole détectée.");
    }
  };

  const armSilence = () => {
    clearSilence();
    silenceTimer.current = window.setTimeout(() => {
      if (transcriptBuf.current.trim()) flushVoice();
    }, SILENCE_MS);
  };

  const startWhisperRec = async () => {
    if (loading || speaking) return;
    stopAudio();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      chunksRef.current = [];
      const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : "audio/webm";
      const recorder = new MediaRecorder(stream, { mimeType: mime });
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mime });
        chunksRef.current = [];
        mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        setListening(false);
        if (blob.size > 800) void sendVoiceBlob(blob);
        else {
          setStatus("Trop court. Retouchez la bulle.");
          notify("Enregistrement trop court.");
        }
      };
      recorder.start();
      setListening(true);
      setStatus("Je vous écoute… touchez la bulle pour envoyer");
    } catch {
      notify("Micro inaccessible. Nous utilisons la reconnaissance vocale de votre navigateur.");
      setUseWhisper(false);
      startBrowserVoice();
    }
  };

  const stopWhisperRec = () => {
    clearSilence();
    if (mediaRecorderRef.current?.state === "recording") {
      mediaRecorderRef.current.stop();
    } else {
      setListening(false);
      stopRecording();
    }
  };

  const startBrowserVoice = () => {
    if (loading || speaking) return;
    const BrowserRecognition =
      (window as typeof window & { SpeechRecognition?: new () => Recognition }).SpeechRecognition ||
      (window as typeof window & { webkitSpeechRecognition?: new () => Recognition }).webkitSpeechRecognition;
    if (!BrowserRecognition) {
      notify("Reconnaissance vocale indisponible — passez en mode texte.");
      setTextMode(true);
      setStatus("Écrivez votre question");
      return;
    }
    stopAudio();
    transcriptBuf.current = "";
    const recognition = new BrowserRecognition();
    recognitionRef.current = recognition;
    recognition.lang = "fr-FR";
    recognition.interimResults = true;
    recognition.continuous = true;
    recognition.onresult = (event) => {
      let finalChunk = "";
      let interim = "";
      for (let i = 0; i < event.results.length; i++) {
        const row = event.results[i];
        const piece = row?.[0]?.transcript || "";
        if (row.isFinal) finalChunk += piece;
        else interim += piece;
      }
      if (finalChunk.trim()) {
        transcriptBuf.current = `${transcriptBuf.current} ${finalChunk}`.trim();
      }
      if (transcriptBuf.current || interim) {
        setStatus(
          interim
            ? `J’écoute… « ${interim.trim()} »`
            : "J’écoute… pause 3 s ou Envoyer",
        );
        armSilence();
      }
    };
    recognition.onerror = () => {
      setListening(false);
      clearSilence();
      setStatus("Je n’ai pas saisi. Retouchez la bulle.");
      notify("Dictée non reconnue.");
    };
    recognition.onend = () => {
      setListening(false);
      clearSilence();
    };
    setListening(true);
    setStatus("J’écoute… pause 3 s ou Envoyer");
    recognition.start();
  };

  const startVoice = () => {
    if (useWhisper) void startWhisperRec();
    else startBrowserVoice();
  };

  const onOrbTap = () => {
    if (textMode) {
      setTextMode(false);
      if (voiceMode === "live") {
        void startLive();
      } else {
        setStatus("Touchez la bulle pour parler");
      }
      return;
    }

    if (voiceMode === "live") {
      if (liveActive) {
        void stopLive().then(() => {
          setStatus("Live arrêté — touchez pour reprendre");
        });
      } else {
        void startLive();
      }
      return;
    }

    if (listening) {
      if (useWhisper) stopWhisperRec();
      else flushVoice();
      return;
    }
    if (speaking) {
      stopAudio();
      setStatus("Audio arrêté · touchez pour parler");
      return;
    }
    startVoice();
  };

  const orbState = listening
    ? "listening"
    : loading
      ? "thinking"
      : speaking
        ? "speaking"
        : "idle";

  const chatStart = textMode ? 0 : Math.max(0, messages.length - 8);
  const visibleMessages = messages.slice(chatStart);
  const lastAssistantIdx = (() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i]?.role === "assistant") return i;
    }
    return -1;
  })();

  const clearChat = () => {
    setMessages([]);
    setConversationId(undefined);
    setFeedback({});
    setPendingEscalate(null);
    setQuickReplies(SUGGESTIONS);
    setChatMenuOpen(false);
    notify("Conversation effacée.");
  };

  const sendFeedback = (index: number, value: "up" | "down") => {
    setFeedback((prev) => ({ ...prev, [index]: value }));
    notify(value === "up" ? "Merci pour votre retour positif." : "Merci — nous améliorerons cette réponse.");
  };

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const syncKb = () => {
      // Espace masqué par le clavier / barre iOS (ne pas ajouter le footer ici).
      const inset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      document.documentElement.style.setProperty("--assist-kb", `${inset}px`);
    };
    syncKb();
    vv.addEventListener("resize", syncKb);
    vv.addEventListener("scroll", syncKb);
    return () => {
      vv.removeEventListener("resize", syncKb);
      vv.removeEventListener("scroll", syncKb);
      document.documentElement.style.removeProperty("--assist-kb");
    };
  }, []);

  useEffect(() => {
    if (!textMode) return;
    const t = window.setTimeout(() => {
      const el = composerRef.current;
      if (!el) return;
      el.focus({ preventScroll: true });
    }, 80);
    return () => window.clearTimeout(t);
  }, [textMode]);

  useEffect(() => {
    const el = composerRef.current;
    if (!el || !textMode) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(180, Math.max(44, el.scrollHeight))}px`;
  }, [message, textMode]);

  useEffect(() => {
    if (!textMode) {
      document.documentElement.style.removeProperty("--assist-dock-h");
      return;
    }
    const dock = dockRef.current;
    if (!dock) return;
    const sync = () => {
      document.documentElement.style.setProperty("--assist-dock-h", `${Math.ceil(dock.getBoundingClientRect().height)}px`);
    };
    sync();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null;
    ro?.observe(dock);
    return () => {
      ro?.disconnect();
      document.documentElement.style.removeProperty("--assist-dock-h");
    };
  }, [textMode, message]);

  return (
    <div
      className={`assist-stage ${textMode ? "assist-stage--text" : "assist-stage--live"}${liveActive ? " assist-stage--active" : ""}`}
    >
      <div className="assist-hero">
        <div className="assist-hero-core">
          <div
            className="assist-orb-wrap"
            /* Niveau audio réel → intensité de l'anneau et hauteur des barres. */
            style={{ ["--assist-level" as string]: liveActive || listening ? micLevel.toFixed(3) : "0" }}
          >
            <span className="assist-orb-halo" aria-hidden />
            <PersonaPeers active={activePersona} />
            <span className="assist-orb-ring" aria-hidden />
            <button
              type="button"
              className={`assist-orb moov-orb ${orbState}`}
              onClick={onOrbTap}
              aria-label={
                voiceMode === "live"
                  ? liveActive
                    ? "Arrêter la conversation Live"
                    : "Démarrer la conversation Live"
                  : speaking
                    ? "Arrêter l’audio"
                    : listening
                      ? "Envoyer la dictée"
                      : `Parler à ${personaName(activePersona)}`
              }
            >
              <PersonaFaces active={activePersona} size={210} />
              <span className="assist-orb-veil" aria-hidden />
              <span className="assist-eq" aria-hidden>
                <i />
                <i />
                <i />
                <i />
                <i />
              </span>
            </button>
            <span className="assist-orb-wave" aria-hidden />
            <span className="assist-orb-wave assist-orb-wave--late" aria-hidden />
          </div>

          <div className="assist-hero-copy">
            <p className="ahyeme-brand">
              <span className="ahyeme-name" key={activePersona?.id || "ayem"}>{personaName(activePersona)}</span>
              <span className="ahyeme-tag">
                {activePersona ? `Vous répond en ${activePersona.label} · Moov Money` : "Assistante virtuelle · Moov Money"}
              </span>
            </p>
            <p className="assist-status" key={status}>
              {status}
            </p>
            {/* Le personnage dit déjà la langue ; le badge ne reste que pour les
                langues reconnues sans personnage (ikota, myènè). */}
            {detectedLang && !activePersona && (
              <p className="assist-lang-badge" key={detectedLang}>
                <Languages size={13} aria-hidden /> {detectedLang} reconnu · réponse en français
              </p>
            )}
            {liveActive && (
              <p className="assist-sub">
                <Radio size={14} style={{ display: "inline", verticalAlign: "-2px" }} /> Live · micro{" "}
                {Math.round(micLevel * 100)} %
              </p>
            )}
            {liveActive && (
              <div className="assist-level" aria-hidden>
                <div style={{ width: `${Math.min(100, Math.round(micLevel * 100))}%` }} />
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="assist-toolbar" role="toolbar" aria-label="Mode de saisie">
        <div className="assist-mode-switch" role="group" aria-label="Vocal ou texte">
          <button
            type="button"
            className={!textMode ? "active" : ""}
            onClick={() => {
              setTextMode(false);
              setChatMenuOpen(false);
              if (voiceMode === "live" && !liveActive) void startLive();
              else
                setStatus(
                  liveActive
                    ? "Live — parlez librement"
                    : voiceMode === "live"
                      ? "Touchez la bulle pour démarrer la conversation"
                      : "Mode tour — touchez la bulle pour parler",
                );
            }}
          >
            <Mic size={16} /> Vocal
          </button>
          <button
            type="button"
            className={textMode ? "active" : ""}
            onClick={() => {
              recognitionRef.current?.stop();
              stopRecording();
              clearSilence();
              setListening(false);
              void stopLive();
              setTextMode(true);
              setStatus("Écrivez votre question");
            }}
          >
            <Keyboard size={16} /> Texte
          </button>
        </div>
        <button
          type="button"
          className={`assist-tool-btn ${chatMenuOpen ? "active" : ""}`}
          onClick={() => setChatMenuOpen((v) => !v)}
          aria-expanded={chatMenuOpen}
          aria-label="Options du chat"
        >
          <MoreHorizontal size={16} />
        </button>
        {(speaking || liveActive) && (
          <button
            type="button"
            className="assist-tool-btn active"
            onClick={() => {
              if (liveActive) void stopLive().then(() => setStatus("Live arrêté"));
              else stopAudio();
            }}
            aria-label="Stop"
          >
            <Square size={14} fill="currentColor" />
          </button>
        )}
      </div>

      {chatMenuOpen && (
        <div className="assist-chat-menu" role="menu">
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setChatMenuOpen(false);
              setHistoryOpen(true);
              void loadHistory();
            }}
          >
            <History size={16} /> Historique des conversations
          </button>
          <button type="button" role="menuitem" onClick={clearChat}>
            <Trash2 size={16} /> Effacer la conversation
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setChatMenuOpen(false);
              void requestAgent("Demande manuelle");
            }}
          >
            <Headphones size={16} /> Parler à un agent
          </button>
        </div>
      )}

      {historyOpen && (
        <div className="assist-history" role="dialog" aria-label="Historique">
          <div className="assist-history-head">
            <strong>Historique</strong>
            <button type="button" onClick={() => setHistoryOpen(false)} aria-label="Fermer">
              <X size={16} />
            </button>
          </div>
          {historyItems.length === 0 ? (
            <p className="assist-history-empty">Aucune conversation enregistrée pour ce compte.</p>
          ) : (
            <ul>
              {historyItems.map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => void openHistoryConversation(item.id)}>
                    <b>{item.title}</b>
                    <small>{item.preview || `${item.messageCount} messages`}</small>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {pendingEscalate && (
        <div className="assist-escalate">
          <p>
            Un conseiller peut prendre le relais
            {pendingEscalate.reason ? ` (${pendingEscalate.reason})` : ""}.
          </p>
          <div className="assist-escalate-actions">
            <button type="button" className="primary" onClick={() => void requestAgent()}>
              <Headphones size={16} /> Parler à un agent
            </button>
            <button type="button" className="secondary" onClick={() => setPendingEscalate(null)}>
              Continuer avec Ayem
            </button>
          </div>
        </div>
      )}

      {ussdOpen && pendingUssd && (
        <UssdPinModal
          action={pendingUssd}
          submitting={ussdBusy}
          error={ussdError}
          onCancel={() => {
            setUssdOpen(false);
            setUssdError("");
          }}
          onConfirm={(pin) => void confirmUssd(pin)}
        />
      )}

      {listening && voiceMode === "turn" && (
        <button
          type="button"
          className="assist-send"
          onClick={() => (useWhisper ? stopWhisperRec() : flushVoice())}
        >
          <Send size={16} /> Envoyer
        </button>
      )}

      <div className="assist-chat" aria-live="polite">
        {messages.length === 0 && (
          <div className="assist-row assistant">
            <PersonaAvatar persona={activePersona} size={30} className="assist-row-avatar" />
            <div className="ai-bubble">
              Bonjour. Je suis Ayem, l’assistante Moov Money.
              Je vous aide sur votre identité et Moov Money : solde, envois, retraits
              et factures (démo). Confirmation uniquement via *555#, jamais de code PIN ici.
              Je vous réponds en français ou en anglais ; OBIANG prend le relais en fang
              et MOUSSAVOU en yipunu.
            </div>
          </div>
        )}
        {visibleMessages.map((m, offset) => {
          const absoluteIndex = chatStart + offset;
          return (
            <div key={`${m.role}-${absoluteIndex}`} className={`assist-row ${m.role}`}>
              {m.role === "assistant" && <PersonaAvatar persona={m.persona} size={30} className="assist-row-avatar" />}
              <div className={m.role === "user" ? "user-bubble" : "ai-bubble"}>
              <p className="assist-bubble-text">{m.text}</p>
              {!!m.cards?.length && (
                <div className={`assist-cards ${m.cards.some((c) => c.type === "offer") ? "carousel" : ""}`}>
                  {m.cards.map((card, ci) => (
                      <article key={`${card.id || card.title}-${ci}`} className={`assist-card color-${card.color || "orange"}`}>
                      <h4>{card.title}</h4>
                      <p>{card.text}</p>
                      {(card.price || card.meta) && <small>{card.price || card.meta}</small>}
                      {card.type === "money" && pendingUssd && (
                        <button type="button" className="assist-escalate-inline" onClick={() => setUssdOpen(true)}>
                          Confirmer *555#
                        </button>
                      )}
                    </article>
                  ))}
                </div>
              )}
              {m.escalate && (
                <button type="button" className="assist-escalate-inline" onClick={() => void requestAgent(m.escalateReason)}>
                  <Headphones size={14} /> Parler à un agent
                </button>
              )}
              {!!m.sources?.length && (
                <details className="assist-sources">
                  <summary>Sources Moov ({m.sources.length})</summary>
                  <ul>
                    {m.sources.slice(0, 5).map((s, si) => (
                      <li key={`${s.title || "src"}-${si}`}>
                        {s.source_url ? (
                          <a href={s.source_url} target="_blank" rel="noreferrer">
                            {s.title || s.source_url}
                          </a>
                        ) : (
                          <span>{s.title || "Documentation Moov"}</span>
                        )}
                        {(s.layer || s.source_type) && (
                          <small> · {s.layer || s.source_type}</small>
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {m.role === "assistant" && absoluteIndex === lastAssistantIdx && (
                <div className="assist-feedback" role="group" aria-label="Votre avis">
                  <button
                    type="button"
                    className={feedback[absoluteIndex] === "up" ? "on" : ""}
                    aria-label="Réponse utile"
                    onClick={() => sendFeedback(absoluteIndex, "up")}
                  >
                    <ThumbsUp size={14} />
                  </button>
                  <button
                    type="button"
                    className={feedback[absoluteIndex] === "down" ? "on" : ""}
                    aria-label="Réponse à améliorer"
                    onClick={() => sendFeedback(absoluteIndex, "down")}
                  >
                    <ThumbsDown size={14} />
                  </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
        {loading && (
          <div className="assist-row assistant">
            <PersonaAvatar persona={activePersona} size={30} className="assist-row-avatar" />
            <div className="ai-bubble typing">
              <i />
              <i />
              <i />
              <span>{personaName(activePersona)} réfléchit…</span>
            </div>
          </div>
        )}
        <div ref={chatEnd} />
      </div>

      <div className="assist-dock" ref={dockRef}>
        <div className="suggestions">
          {(messages.length === 0
            ? [...SUGGESTIONS_FANG, ...SUGGESTIONS.filter((s) => !SUGGESTIONS_FANG.includes(s))]
            : detectedLang === "fang" && !quickReplies.length
              ? SUGGESTIONS_FANG
              : quickReplies.length
                ? quickReplies
                : SUGGESTIONS
          ).map((x) => (
            <button key={x} type="button" onClick={() => void send(x)}>
              {x}
            </button>
          ))}
        </div>

        {textMode && (
          <div className="composer assist-composer">
            <textarea
              ref={composerRef}
              aria-label="Votre message"
              rows={1}
              value={message}
              inputMode="text"
              enterKeyHint="send"
              autoComplete="off"
              autoCorrect="on"
              spellCheck
              onChange={(e) => setMessage(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
              placeholder={`Écrivez à ${personaName(activePersona)}…`}
            />
            <button type="button" aria-label="Envoyer" disabled={loading || !message.trim()} onClick={() => void send()}>
              <Send size={18} />
            </button>
          </div>
        )}
      </div>

      <p className="assist-cdc">POC Kimba Connect · CDC-MM-BOT-2026-03</p>
    </div>
  );
}
