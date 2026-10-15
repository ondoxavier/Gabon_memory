"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Headphones,
  History,
  Keyboard,
  Languages,
  LayoutGrid,
  Mic,
  MoreHorizontal,
  Send,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  UserCog,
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
import {
  facilitatorTicketMessage,
  spokenOperationConfirmation,
  spokenTicketConfirmation,
  ticketReference,
} from "../lib/escalate-copy";
import { contextualSuggestions } from "../lib/chat-suggestions";
import { DEFAULT_ESCALATE_MOTIVE, buildEscalateBody } from "../lib/assist-escalate";
import PersonaAvatar from "./PersonaAvatar";
import { PersonaFaces, PersonaPeers } from "./PersonaStage";
import { toUserNotice } from "../lib/user-notice";
import { asPersona, personaForLanguage, personaName, resolvePersona, type Persona, type StageId } from "../lib/personas";
import type { DisplayLanguage as StageDisplay } from "../lib/assist-tiles";

/** Visage touché → langue d'affichage (et présentation) correspondante. */
const STAGE_DISPLAY: Record<StageId, StageDisplay> = { ayem: "fr", obiang: "fang", moussavou: "punu", igondjo: "myene" };
import {
  AYEM_FALLBACK_CLIPS,
  AYEM_WELCOME_FR,
  browserMaySpeak,
  speakFrenchAsAyem,
} from "../lib/browser-voice";
import { LIVE_AUTH_ERROR, fetchLiveToken } from "../lib/live-token";
import UssdPinModal, { type PendingMoneyAction } from "./UssdPinModal";
import {
  PRESENTATION_PROMPTS,
  chipsFor,
  nativeLangAttr,
  nextQuickReplies,
  tilesFor,
  type DisplayLanguage,
  type TileView,
} from "../lib/assist-tiles";
import {
  normalizeRole,
  readDisplayLanguage,
  readViewMode,
  roleAllowsSimple,
  roleBadge,
  writeDisplayLanguage,
  writeViewMode,
  type Role,
  type ViewMode,
} from "../lib/display-preferences";
import { nextSpokenHint, type SpokenHint } from "../lib/spoken-language";
import { isRecordedAudio } from "../lib/recorded-audio";
import { EndOfSpeechDetector, rmsLevel } from "../lib/end-of-speech";
import { earconDurationMs, playEarcon, unlockAudio } from "../lib/earcons";
import { micApiAvailable, micProblem, recognitionMicProblem, type MicProblem } from "../lib/mic-permission";
import { STATUS, idleStatus, micStatus, speakingStatus } from "../lib/assist-status";
import SimpleTiles from "./assist/SimpleTiles";
import { greeting } from "../lib/assist-greeting";
import MicHelp from "./assist/MicHelp";
import { onMenuKeyDown, useDialogFocus } from "./assist/useDialogFocus";
import {
  AYEM_LAUNCH_HINTS,
  BALANCE_PROMPT,
  audioStartsWithoutTap,
  readAyemLaunch,
  sharedPrompt,
  takeSharedPayload,
  type AyemLaunch,
} from "../lib/ayem-launch";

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
  /** Personnage qui a porté la réponse (OBIANG en fang, MOUSSAVOU en yipunu, IGONDJO en myènè). */
  persona?: Persona | null;
  /** Langue d'un texte natif (« fan », « puu », « mye ») pour les lecteurs d'écran. */
  lang?: string;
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

/** Animations réduites demandées par la personne : défilement immédiat plutôt que glissé. */
function prefersReducedMotion(): boolean {
  try {
    return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/** Langues natales reconnues : libellés affichés au client. */
const VERNACULAR_LABELS: Record<string, string> = {
  fang: "fang",
  punu: "yipunu (punu)",
  bakota: "ikota (bakota)",
  myene: "myènè (mpongwè)",
};

/** Dictée du navigateur : silence qui clôt la phrase (même délai que la fin de parole mesurée). */
const SILENCE_MS = 1800;

const TICKET_STATUS_FR: Record<string, string> = {
  OPEN: "ouverte",
  IN_PROGRESS: "en cours de traitement",
  WAITING_CUSTOMER: "en attente de votre réponse",
  RESOLVED: "résolue",
  CLOSED: "clôturée",
};

type Props = {
  notify: (s: string) => void;
  /** Personnage qui porte la réponse courante (OBIANG, MOUSSAVOU, IGONDJO) ou null pour Ayem. */
  onPersona?: (persona: Persona | null) => void;
  /** Rôle de la personne connectée (contrat C8) : client par défaut. */
  role?: Role;
  /** Nom affiché de la personne connectée, pour la saluer par son prénom. */
  userName?: string;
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
  onerror: ((event?: { error?: string }) => void) | null;
  onend: (() => void) | null;
};

type VoiceMode = "live" | "turn";

type RequestAgentOptions = {
  replaceLastAssistant?: boolean;
  /** Dernier message du client ou réponse à l'origine de la demande (contexte détaillé). */
  summary?: string;
  /** Conversation du tour en cours, quand l'état React n'est pas encore à jour. */
  conversationId?: string;
};

type SendOptions = {
  /** Langue du texte envoyé, pour la bulle de la personne (« fan », « puu »). */
  lang?: string;
  /** Faire entendre la réponse même en mode texte (présentation demandée en touchant un visage). */
  forceAudio?: boolean;
};

/** Expérience assistant Moov : Live bidirectionnel par défaut ; tour seulement si l’API force turn. */
export default function AssistantStage({ notify, onPersona, role: roleProp, userName }: Props) {
  const role = normalizeRole(roleProp);
  const canSimple = roleAllowsSimple(role);
  /** Seul un client ouvre un dossier auprès d'un conseiller (la route refuse les autres rôles). */
  const canEscalate = role === "CUSTOMER";
  const badge = roleBadge(role);

  const [messages, setMessages] = useState<Msg[]>([]);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [textMode, setTextMode] = useState(false);
  const [useWhisper, setUseWhisper] = useState(true);
  const [voiceMode, setVoiceMode] = useState<VoiceMode>("live");
  const [liveActive, setLiveActive] = useState(false);
  const [backendOnline, setBackendOnline] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [status, setStatus] = useState<string>(STATUS.idle);
  /** Transcription en cours (Live, dictée) : visible, mais hors de la région annoncée. */
  const [caption, setCaption] = useState("");
  /** Langue natale reconnue (fang, yipunu, ikota, myènè) : affichée en badge. */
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
  /** Le visage suit la voix : le personnage pendant sa réponse, puis Ayem reprend la scène
   *  (le serveur n'annonce pas toujours ce retour, notamment après une réponse enregistrée). */
  const backToAyem = useCallback(() => {
    activePersonaRef.current = null;
    setActivePersona(null);
  }, []);
  const [chatMenuOpen, setChatMenuOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);
  const [feedback, setFeedback] = useState<Record<number, "up" | "down">>({});
  const [pendingEscalate, setPendingEscalate] = useState<{ reason?: string } | null>(null);
  const [pendingUssd, setPendingUssd] = useState<PendingMoneyAction | null>(null);
  const [ussdOpen, setUssdOpen] = useState(false);
  const [ussdError, setUssdError] = useState("");
  const [ussdBusy, setUssdBusy] = useState(false);
  /** Raccourci de l'icône (PWA) : exemple affiché pendant l'écoute, et invitation à toucher
   *  quand le navigateur exige un geste avant le son. */
  const [launchHint, setLaunchHint] = useState("");
  const [tapToTalk, setTapToTalk] = useState(false);
  const pendingLaunchRef = useRef<AyemLaunch | null>(null);
  const [quickReplies, setQuickReplies] = useState<string[]>([]);
  /** Préférence d'affichage (visage choisi) : ordonne tuiles et consignes, ne décide pas de la langue de réponse. */
  const [displayLang, setDisplayLang] = useState<DisplayLanguage>("fr");
  const [displayLangStored, setDisplayLangStored] = useState<DisplayLanguage | null>(null);
  const [presenting, setPresenting] = useState<DisplayLanguage | null>(null);
  const presentingTimer = useRef<number | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>(canSimple ? "simple" : "full");
  /** Micro refusé, absent ou occupé : plus de boucle, bascule vers tuiles et texte. */
  const [micIssue, setMicIssue] = useState<MicProblem | null>(null);
  const [micHelpOpen, setMicHelpOpen] = useState(false);
  const [advisorBusy, setAdvisorBusy] = useState(false);
  /** Session web expirée : un lien de reconnexion accompagne le message. */
  const [sessionExpired, setSessionExpired] = useState(false);

  const simple = canSimple && viewMode === "simple";

  const chatEnd = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<Recognition | null>(null);
  const silenceTimer = useRef<number | null>(null);
  const transcriptBuf = useRef("");
  const sendingRef = useRef(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  /** Arrête la mesure de fin de parole du mode tour. */
  const silenceWatchStopRef = useRef<(() => void) | null>(null);
  /** Prise sans aucune parole : ne pas l'envoyer à la transcription. */
  const discardTakeRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const liveRef = useRef<LiveVoiceSession | null>(null);
  const liveUserPartial = useRef("");
  const liveAssistantPartial = useRef("");
  /** Personnage annoncé par l'API pour le tour Live en cours (réponse enregistrée). */
  const livePersonaRef = useRef<Persona | null>(null);
  /** Indice de langue de la prise vocale suivante : fang seulement après une réponse
   *  d'OBIANG, retour au français dès qu'Ayem répond (jamais collant). */
  const spokenLangRef = useRef<SpokenHint>("fr");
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
  const requestAgentRef = useRef<(reason?: string, opts?: RequestAgentOptions) => Promise<void>>(async () => undefined);
  /** Faux dès que l'écran est quitté : une réponse arrivée après ne s'affiche ni ne se fait entendre. */
  const mountedRef = useRef(true);
  /** Conversation en cours, lue de façon synchrone : l'escalade du même tour la connaît avant le rendu suivant. */
  const conversationIdRef = useRef<string | undefined>(undefined);
  /** Requêtes en cours (réponse, tour vocal), annulées quand l'écran est quitté. */
  const inflightRef = useRef<Set<AbortController>>(new Set());

  const rememberConversation = (id: string | undefined) => {
    conversationIdRef.current = id;
  };

  /** Contrôleur d'annulation d'une requête, retiré de la liste à la fin. */
  const trackRequest = () => {
    const controller = new AbortController();
    inflightRef.current.add(controller);
    return { signal: controller.signal, done: () => inflightRef.current.delete(controller) };
  };

  useEffect(() => {
    textModeRef.current = textMode;
  }, [textMode]);

  /** Quitte le mode texte tout de suite : `startLive` lit la référence, mise à jour sinon au rendu suivant. */
  const leaveTextMode = () => {
    textModeRef.current = false;
    setTextMode(false);
  };

  // Préférences propres à l'appareil, lues après le montage (le rendu serveur ne les connaît pas).
  useEffect(() => {
    const stored = readDisplayLanguage();
    setDisplayLangStored(stored);
    if (stored) setDisplayLang(stored);
    setViewMode(readViewMode(role));
  }, [role]);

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
    chatEnd.current?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "end" });
  }, [messages, loading, textMode]);

  // Menu « … » : le focus entre dans le menu à l'ouverture (navigation au clavier).
  useEffect(() => {
    if (!chatMenuOpen) return;
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [chatMenuOpen]);

  const closeMenu = (restoreFocus = true) => {
    setChatMenuOpen(false);
    if (restoreFocus) menuTriggerRef.current?.focus();
  };

  const closeHistory = () => {
    setHistoryOpen(false);
    menuTriggerRef.current?.focus();
  };
  const historyRef = useDialogFocus<HTMLDivElement>(historyOpen, closeHistory, { trap: false, restore: false });

  const clearSilence = () => {
    if (silenceTimer.current) {
      window.clearTimeout(silenceTimer.current);
      silenceTimer.current = null;
    }
  };

  const stopSilenceWatch = () => {
    silenceWatchStopRef.current?.();
    silenceWatchStopRef.current = null;
  };

  const stopAudio = () => {
    window.speechSynthesis?.cancel();
    const audio = audioRef.current;
    audioRef.current = null;
    if (audio) {
      // Gestionnaires détachés avant de vider la source : sinon l'événement « error »
      // qu'elle déclenche relancerait une voix de repli après l'arrêt demandé.
      audio.onplay = null;
      audio.onended = null;
      audio.onerror = null;
      try {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
      } catch {
        /* ignore */
      }
    }
    setSpeaking(false);
  };

  const stopRecording = () => {
    stopSilenceWatch();
    try {
      mediaRecorderRef.current?.state === "recording" && mediaRecorderRef.current.stop();
    } catch {
      /* ignore */
    }
    mediaRecorderRef.current = null;
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
  };

  /** Micro refusé ou absent : plus de nouvelle demande, place à ce qui marche sans micro. */
  const handleMicProblem = (problem: MicProblem) => {
    setMicIssue(problem);
    setMicHelpOpen(true);
    setListening(false);
    setMicLevel(0);
    setStatus(micStatus(problem));
    playEarcon("error");
  };

  const stopLive = useCallback(async () => {
    await liveRef.current?.stop();
    liveRef.current = null;
    livePersonaRef.current = null;
    setLiveActive(false);
    setListening(false);
    setSpeaking(false);
    setMicLevel(0);
    setCaption("");
    backToAyem();
  }, [backToAyem]);

  // Si la socket meurt sans callback, l'UI ne doit pas rester « conversation active ».
  useEffect(() => {
    if (!liveActive) return;
    const id = window.setInterval(() => {
      // Connexion en cours d'ouverture : la socket n'est pas encore ouverte, ce n'est pas une panne.
      if (liveStartingRef.current) return;
      const session = liveRef.current;
      if (session && !session.isActive) {
        void session.stop().catch(() => undefined);
        liveRef.current = null;
        setLiveActive(false);
        setListening(false);
        setSpeaking(false);
        setMicLevel(0);
        setCaption("");
        setStatus(STATUS.interrupted);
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
      setSessionExpired(false);
      liveTokenRef.current = fresh.token;
      if (fresh.userId) liveUserIdRef.current = fresh.userId;
    } else if (fresh.reason === "session") {
      liveStartingRef.current = false;
      notify("Votre session a expiré : reconnectez-vous pour utiliser l'assistant vocal.");
      setStatus(STATUS.sessionExpired);
      setSessionExpired(true);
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
    setStatus(STATUS.connecting);
    setCaption("");
    liveUserPartial.current = "";
    liveAssistantPartial.current = "";
    // Nouvelle session : le serveur repart d'Ayem, l'écran aussi (pas de visage resté d'avant).
    livePersonaRef.current = null;
    backToAyem();

    try {
      await session.start("fr", {
        onReady: () => {
          liveAuthRetryRef.current = false;
          setBackendOnline(true);
          setStatus(STATUS.listening);
          setListening(true);
          // Signal d'écoute joué avant l'ouverture du micro : il n'est pas renvoyé au modèle.
          playEarcon("listen");
        },
        onLevel: (level: number) => {
          setMicLevel(level);
          // Retour léger tant qu’aucune transcription n’est arrivée.
          if (level > 0.02 && !liveUserPartial.current && !liveAssistantPartial.current) {
            setStatus(STATUS.hearing);
          }
        },
        onSpeaking: (isSpeaking: boolean) => {
          setSpeaking(isSpeaking);
          if (isSpeaking) {
            setStatus(speakingStatus(activePersonaRef.current));
          } else if (!textModeRef.current) {
            setStatus(STATUS.listening);
            setListening(true);
          }
        },
        onInterrupted: () => {
          setSpeaking(false);
          setListening(true);
          setStatus(STATUS.listening);
        },
        onTranscript: (role: "user" | "assistant", text: string) => {
          if (!text.trim()) return;
          if (role === "user") {
            liveUserPartial.current = appendLiveTranscript(liveUserPartial.current, text);
            setStatus(STATUS.hearing);
            setCaption(`Vous : ${liveUserPartial.current.trim().slice(0, 120)}`);
          } else {
            liveAssistantPartial.current = appendLiveTranscript(liveAssistantPartial.current, text);
            setCaption(`${personaName(activePersonaRef.current)} : ${liveAssistantPartial.current.trim().slice(0, 120)}`);
          }
        },
        onLanguage: (lang: string, label: string) => {
          // Le visage suit la langue reconnue : OBIANG en fang, MOUSSAVOU en yipunu, IGONDJO en myènè,
          // Ayem dès que le client repasse au français ou à l'anglais.
          const persona = personaForLanguage(lang);
          livePersonaRef.current = persona;
          activePersonaRef.current = persona;
          setActivePersona(persona);
          setDetectedLang(VERNACULAR_LABELS[lang] ? label : "");
        },
        onPersona: (raw) => {
          // Réponse enregistrée servie par l'API pendant le Live : le personnage prend l'orbe
          // et signera la bulle du tour ; null quand Ayem reprend en français.
          const persona = asPersona(raw);
          livePersonaRef.current = persona;
          activePersonaRef.current = persona;
          setActivePersona(persona);
          spokenLangRef.current = nextSpokenHint({ personaId: persona?.id });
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
          setCaption("");
          const takeCharge = looksLikeHandoff(user) || skipAssistantRefusalRef.current;
          const hideRefusal = takeCharge && looksLikeCapabilityRefusal(assistant);
          const persona = livePersonaRef.current;
          livePersonaRef.current = null;
          const lang = nativeLangAttr(persona?.language);
          setMessages((old) => {
            const next = [...old];
            if (user) next.push({ role: "user", text: user, mode: "live", lang });
            if (assistant && !hideRefusal) next.push({ role: "assistant", text: assistant, mode: "live", persona, lang });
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
          // Tour terminé (lecture comprise) : Ayem reprend la scène.
          backToAyem();
          setListening(true);
          setStatus(STATUS.listening);
        },
        onDisconnected: (reason: string) => {
          void stopLive();
          setStatus(STATUS.interrupted);
          playEarcon("error");
          notify(reason || "La conversation vocale s’est interrompue.");
        },
        onError: (msg: string) => {
          // Refus d'accès : la reprise avec un jeton neuf est gérée à l'échec du démarrage.
          if (LIVE_AUTH_ERROR.test(msg)) return;
          if (/retouchez la bulle|session live termin/i.test(msg)) {
            void stopLive();
            setStatus(STATUS.interrupted);
            notify(msg);
            return;
          }
          notify(msg);
          playEarcon("error");
          void (async () => {
            await stopLive();
            // Repli produit : mode tour (voix d'Ayem).
            setVoiceMode("turn");
            setStatus(STATUS.idle);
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
      } else if (session.isActive) {
        // Le micro répond : l'aide éventuelle n'a plus lieu d'être.
        setMicIssue(null);
        setMicHelpOpen(false);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Conversation vocale indisponible.";
      // Arrêt volontaire (pause, passage au texte, écran quitté) ou session remplacée
      // pendant l'ouverture : ce n'est pas une panne, aucune bascule en mode tour.
      const superseded = liveRef.current !== session || !mountedRef.current;
      await session.stop();
      if (superseded) return;
      liveRef.current = null;
      setLiveActive(false);
      setListening(false);
      // Jeton refusé (expiré, absent, non reconnu) : une reprise avec un jeton neuf
      // plutôt que de renvoyer le client en mode tour jusqu'au rechargement de la page.
      if (LIVE_AUTH_ERROR.test(msg) && !liveAuthRetryRef.current) {
        liveAuthRetryRef.current = true;
        liveStartingRef.current = false;
        setStatus(STATUS.reconnecting);
        try {
          await startLiveRef.current?.();
        } finally {
          liveAuthRetryRef.current = false;
        }
        return;
      }
      // Micro refusé ou absent : rester en conversation vocale ne sert à rien tant que
      // l'accès n'est pas rendu ; la boucle s'arrête et la scène bascule vers tuiles et texte.
      const problem = micProblem(error);
      if (problem) {
        console.info("[voix] micro inaccessible :", msg);
        setVoiceMode("live");
        handleMicProblem(problem);
        return;
      }
      notify(msg);
      playEarcon("error");
      setVoiceMode("turn");
      setStatus(STATUS.idle);
    } finally {
      liveStartingRef.current = false;
    }
    // `handleMicProblem` ne lit que des setters stables.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backToAyem, notify, stopLive]);
  startLiveRef.current = startLive;

  // Raccourcis de l'icône et partage vers Moov Assist (PWA) : Ayem s'ouvre prête.
  useEffect(() => {
    const launch = readAyemLaunch(window.location.search);
    if (!launch) return;
    // Paramètre consommé : un rechargement ne relance pas la demande.
    const url = new URL(window.location.href);
    url.searchParams.delete("ayem");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    if (launch === "solde") {
      void send(BALANCE_PROMPT);
      return;
    }
    if (launch === "partage") {
      void takeSharedPayload().then((shared) => {
        const prompt = shared ? sharedPrompt(shared) : "";
        if (!prompt || !mountedRef.current) return;
        textModeRef.current = true;
        setTextMode(true);
        setMessage(prompt);
      });
      return;
    }
    setLaunchHint(AYEM_LAUNCH_HINTS[launch]);
    pendingLaunchRef.current = launch;
    // `send` est relu au premier rendu : la demande part avec l'état d'ouverture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // L'écoute démarre dès que l'assistante est joignable ; sans permission de son, un toucher suffit.
  useEffect(() => {
    if (!backendOnline || !pendingLaunchRef.current) return;
    pendingLaunchRef.current = null;
    void audioStartsWithoutTap().then((allowed) => {
      if (!mountedRef.current) return;
      if (!allowed) {
        setTapToTalk(true);
        setStatus(STATUS.idle);
        return;
      }
      if (forceTurnRef.current) startVoice();
      else void startLiveRef.current?.();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backendOnline]);

  // L'exemple s'efface au premier échange.
  useEffect(() => {
    if (messages.length > 0) setLaunchHint("");
  }, [messages.length]);

  useEffect(() => {
    let cancelled = false;
    mountedRef.current = true;
    const inflight = inflightRef.current;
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
        setStatus(STATUS.idle);
      } catch {
        if (!cancelled) {
          setBackendOnline(false);
          forceTurnRef.current = false;
          setVoiceMode("live");
          setStatus(STATUS.connecting);
        }
      }
    })();
    return () => {
      cancelled = true;
      mountedRef.current = false;
      // Réponses en route : abandonnées, elles ne doivent plus parler sur un autre écran.
      inflight.forEach((controller) => controller.abort());
      inflight.clear();
      void liveRef.current?.stop();
      liveRef.current = null;
      if (silenceTimer.current) window.clearTimeout(silenceTimer.current);
      recognitionRef.current?.stop();
      // La prise en cours n'est pas envoyée quand la personne quitte l'écran.
      discardTakeRef.current = true;
      stopRecording();
      stopAudio();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Phrase enregistrée par la voix d'Ayem : le tout dernier recours, jamais de silence.
  const playClip = (url: string) => {
    if (!mountedRef.current) return;
    stopAudio();
    const audio = new Audio(url);
    audioRef.current = audio;
    audio.onplay = () => {
      if (audioRef.current === audio) setSpeaking(true);
    };
    audio.onended = () => {
      if (audioRef.current !== audio) return;
      setSpeaking(false);
      audioRef.current = null;
      backToAyem();
      setStatus(idleStatus(textModeRef.current));
    };
    void audio.play().catch(() => {
      if (audioRef.current === audio) setSpeaking(false);
    });
  };

  /**
   * Phrase française d'Ayem lue par la voix féminine du navigateur (règle voix 4).
   * Sans voix féminine : sa phrase enregistrée « Ma réponse s'affiche à l'écran ».
   * Jamais pour une réponse en fang, en yipunu ou en myènè.
   */
  const speakAyemFrench = (text: string, onDone?: () => void) => {
    if (!mountedRef.current) return;
    stopAudio();
    void speakFrenchAsAyem(text, {
      onStart: () => {
        setSpeaking(true);
        setStatus(speakingStatus(null));
      },
      onEnd: () => {
        setSpeaking(false);
        setStatus(idleStatus(textModeRef.current));
        onDone?.();
      },
    }).then((spoken) => {
      if (spoken || !mountedRef.current) return;
      noteVoiceSource("aucune voix féminine dans ce navigateur : Ayem signale la réponse à l'écran");
      playClip(AYEM_FALLBACK_CLIPS.screen);
      onDone?.();
    });
  };

  const playServerAudio = (
    b64: string,
    mime: string,
    fallbackText: string,
    ttsEngine?: string,
    mayUseBrowser = true,
  ) => {
    // Écran quitté entre-temps : plus aucun son.
    if (!mountedRef.current) return;
    // Règle voix : une réponse d'OBIANG, de MOUSSAVOU ou d'IGONDJO n'est jamais lue par une
    // voix française du navigateur ; sans fichier audio, le texte reste affiché.
    const fallback = (reason: string) => {
      if (!mayUseBrowser) {
        // Jamais muet : Ayem signale (en français) que la réponse native est à l'écran.
        noteVoiceSource(`${reason} : réponse native affichée, Ayem le signale`);
        playClip(AYEM_FALLBACK_CLIPS.screen);
        return;
      }
      noteVoiceSource(`voix du navigateur (${reason})`);
      speakAyemFrench(fallbackText);
    };
    if (!b64) {
      fallback("l’API n’a renvoyé aucun son");
      return;
    }
    // Contrat C4 : « recorded » pour un fichier enregistré, « synthesis » sinon ;
    // les noms bruts de moteur restent reconnus. Diagnostic seulement : le son est toujours joué.
    const recorded = isRecordedAudio(ttsEngine);
    noteVoiceSource(recorded ? "fichier enregistré" : `voix de synthèse (${ttsEngine || "inconnue"})`);
    stopAudio();
    const url = `data:${mime || "audio/wav"};base64,${b64}`;
    const audio = new Audio(url);
    audioRef.current = audio;
    // Un seul repli par son : un vrai échec déclenche à la fois « error » et le rejet de play().
    let fellBack = false;
    const fallbackOnce = (reason: string) => {
      if (fellBack || audioRef.current !== audio) return;
      fellBack = true;
      audio.onplay = null;
      audio.onended = null;
      audio.onerror = null;
      audioRef.current = null;
      fallback(reason);
    };
    audio.onplay = () => {
      if (audioRef.current !== audio) return;
      setSpeaking(true);
      setStatus(speakingStatus(activePersonaRef.current));
    };
    audio.onended = () => {
      if (audioRef.current !== audio) return;
      setSpeaking(false);
      audioRef.current = null;
      setPresenting(null);
      backToAyem();
      setStatus(idleStatus(textModeRef.current));
    };
    audio.onerror = () => fallbackOnce("le son de l’API n’a pas pu être lu");
    void audio.play().catch(() => fallbackOnce("lecture refusée par le navigateur"));
  };

  const applyReply = (
    payload: {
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
    },
    options: { forceAudio?: boolean } = {},
  ) => {
    const inText = textModeRef.current;
    if (payload.conversationId) rememberConversation(payload.conversationId);
    const vern = VERNACULAR_LABELS[payload.detectedLanguage || ""];
    // Le badge suit la réponse courante : il disparaît au retour du français.
    setDetectedLang(vern || "");
    const persona = resolvePersona(payload.persona, payload.detectedLanguage);
    activePersonaRef.current = persona;
    setActivePersona(persona);
    spokenLangRef.current = nextSpokenHint({ personaId: persona?.id, detectedLanguage: payload.detectedLanguage });
    const reply = (payload.message || "").trim();
    const spoken = (payload.spoken || reply).trim();
    // Réponse d'OBIANG : les puces fang (questions natives à fichier) ne sont pas écrasées
    // par les suggestions contextuelles, déduites de mots français.
    setQuickReplies(
      nextQuickReplies({
        personaId: persona?.id,
        contextual: contextualSuggestions(lastUserTextRef.current, reply),
        backend: payload.quickReplies,
      }),
    );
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
    const lang = nativeLangAttr(persona?.language);
    setMessages((old) => {
      const next = [...old];
      // La question à laquelle le personnage répond était dans sa langue.
      const last = next[next.length - 1];
      if (lang && last?.role === "user" && !last.lang) next[next.length - 1] = { ...last, lang };
      next.push({
        role: "assistant",
        text: reply,
        mode: inText ? "text" : "voice",
        cards: payload.cards || [],
        sources: payload.sources || [],
        quickReplies: payload.quickReplies || [],
        escalate: Boolean(payload.escalate) && !payload.escalateAuto,
        escalateReason: payload.escalateReason,
        persona,
        lang,
      });
      return next;
    });
    if (payload.escalateAuto) {
      // Premier tour : l'identifiant vient d'arriver avec la réponse, il est passé tel quel.
      void requestAgentRef.current(payload.escalateReason, {
        replaceLastAssistant: true,
        summary: reply,
        conversationId: payload.conversationId || conversationIdRef.current,
      });
    }
    const liveStillOn = Boolean(liveRef.current?.isActive);
    if ((!inText || options.forceAudio) && !liveStillOn) {
      playEarcon("understood");
      playServerAudio(
        payload.audio_base64 || "",
        payload.audio_mime || "",
        spoken,
        payload.tts_engine,
        browserMaySpeak(payload.detectedLanguage, Boolean(persona)),
      );
    } else if (inText) {
      setStatus(STATUS.idleText);
    } else {
      setStatus(STATUS.listening);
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
      rememberConversation(id);
      setMessages(
        (data.messages || []).map((m: { role: string; text: string }) => ({
          role: m.role === "user" ? "user" : "assistant",
          text: m.text,
          mode: "text" as const,
        })),
      );
      setHistoryOpen(false);
      setTextMode(true);
      setStatus(STATUS.historyLoaded);
      notify("Conversation restaurée.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Historique indisponible");
    }
  };

  const requestAgent = async (reason?: string, opts?: RequestAgentOptions) => {
    // Conseiller et administrateur ne s'escaladent pas eux-mêmes : la route le refuse.
    if (!canEscalate || escalateInFlight.current) return;
    escalateInFlight.current = true;
    setAdvisorBusy(true);
    setStatus(STATUS.advisorOpening);
    // Motif court et lisible pour la liste de l'espace conseiller ; le contexte
    // (dernier message, échanges récents) va dans le motif détaillé.
    const body = buildEscalateBody({
      motive: reason || pendingEscalate?.reason,
      lastMessage: opts?.summary,
      recent: messages.map((m) => ({ speaker: m.role === "user" ? "Client" : personaName(m.persona), text: m.text })),
      conversationId: opts?.conversationId || conversationIdRef.current,
    });
    // Pas d'annulation au départ de l'écran : le dossier peut déjà être ouvert côté serveur.
    try {
      const res = await fetch("/api/escalate", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!mountedRef.current) return;
      if (!res.ok) throw new Error(data.error || "Escalade impossible");
      setPendingEscalate(null);
      const reference = ticketReference(data);
      const confirmation = facilitatorTicketMessage(reference);
      const inText = textModeRef.current;
      setMessages((old) => {
        const next = [...old];
        const last = next[next.length - 1];
        const shouldReplace =
          Boolean(opts?.replaceLastAssistant && last?.role === "assistant") ||
          Boolean(last?.role === "assistant" && looksLikeCapabilityRefusal(last.text));
        if (shouldReplace && last) {
          next[next.length - 1] = { ...last, text: confirmation, escalate: false, persona: null, lang: undefined };
          return next;
        }
        return [...next, { role: "assistant", text: confirmation, mode: inText ? "text" : "live" }];
      });
      notify(`Dossier ${reference} ouvert : un conseiller prend le relais.`);
      setStatus(STATUS.advisorOpened);
      // Confirmation orale. Pendant la conversation vocale continue, le navigateur
      // signale seulement l'ouverture (contrat C6) : l'API compose la phrase et Ayem
      // la prononce. Sinon, voix d'Ayem renvoyée par l'API, ou voix féminine du navigateur.
      if (liveRef.current?.isActive) {
        if (!liveRef.current.sendHandoffOpened(reference)) playEarcon("understood");
      } else if (!inText) {
        playEarcon("understood");
        const audio = typeof data.audio_base64 === "string" ? data.audio_base64 : "";
        if (audio) {
          playServerAudio(audio, typeof data.audio_mime === "string" ? data.audio_mime : "", spokenTicketConfirmation(), data.tts_engine);
        } else {
          speakAyemFrench(spokenTicketConfirmation());
        }
      }
    } catch (error) {
      if (!mountedRef.current) return;
      playEarcon("error");
      setStatus(idleStatus(textModeRef.current));
      notify(error instanceof Error ? error.message : "Escalade impossible");
    } finally {
      escalateInFlight.current = false;
      setAdvisorBusy(false);
    }
  };
  requestAgentRef.current = requestAgent;

  const askAdvisor = () => {
    unlockAudio();
    void requestAgent(DEFAULT_ESCALATE_MOTIVE);
  };

  const send = async (promptRaw?: string, options: SendOptions = {}) => {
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
      setMessages((old) => [...old, { role: "user", text: prompt, mode: "live", lang: options.lang }]);
      setMessage("");
      liveRef.current.sendText(prompt);
      setStatus(STATUS.sent);
      return;
    }

    sendingRef.current = true;
    clearSilence();
    recognitionRef.current?.stop();
    setListening(false);
    setCaption("");
    transcriptBuf.current = "";
    stopAudio();
    setMessages((old) => [...old, { role: "user", text: prompt, mode: "text", lang: options.lang }]);
    setMessage("");
    setLoading(true);
    setStatus(STATUS.thinking);
    const request = trackRequest();
    try {
      // L'acteur vient de la session côté serveur (contrat C2) : aucun identifiant envoyé d'ici.
      const response = await fetch("/api/chat", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        signal: request.signal,
        body: JSON.stringify({
          message: prompt,
          conversationId: conversationIdRef.current,
          language: "auto",
          includeAudio: (options.forceAudio || !textMode) && !liveRef.current?.isActive,
        }),
      });
      const payload = await response.json();
      // Écran quitté pendant l'attente : la réponse n'est ni affichée ni jouée.
      if (!mountedRef.current) return;
      if (!response.ok) throw new Error(payload.error || "Service indisponible.");
      lastUserTextRef.current = prompt;
      applyReply(payload, { forceAudio: options.forceAudio });
    } catch (error) {
      if (!mountedRef.current) return;
      console.info("[assistant] échec de la réponse :", error);
      const err = toUserNotice(error);
      // Un message d'erreur est dit par Ayem, en français : la scène lui revient,
      // sinon l'orbe garderait le visage du personnage du tour précédent.
      activePersonaRef.current = null;
      setActivePersona(null);
      setMessages((old) => [...old, { role: "assistant", text: err }]);
      setStatus(idleStatus(textModeRef.current));
      setPresenting(null);
      playEarcon("error");
    } finally {
      request.done();
      setLoading(false);
      sendingRef.current = false;
    }
  };

  const pickTile = (tile: TileView) => {
    unlockAudio();
    void send(tile.prompt, { lang: tile.promptLang });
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
            // Forfait data : même débit qu'une recharge, libellé « Forfait data » dans l'historique.
            product: pendingUssd.product === "pass-data" ? "pass-data" : undefined,
            recipientName: pendingUssd.recipientName || undefined,
            confirmationToken,
            idempotencyKey,
          },
        );
      } else {
        result = await api.post<{ reference: string; amount: number; simulated?: boolean }>(
          "/api/moov-money/transactions",
          {
            recipient: pendingUssd.recipient,
            recipientName: pendingUssd.recipientName || undefined,
            amount: pendingUssd.amount,
            confirmationToken,
            idempotencyKey,
            channel: "chat",
          },
        );
      }
      if (!result.ok) throw new Error(result.error);
      const amountText = formatXaf(result.data.amount);
      const receipt = `Opération confirmée (simulation) : ${pendingUssd.label}, ${amountText}. Réf. ${result.data.reference}.`;
      const inText = textModeRef.current;
      setMessages((old) => [...old, { role: "assistant", text: receipt, mode: inText ? "text" : "live" }]);
      const label = pendingUssd.label;
      setPendingUssd(null);
      setUssdOpen(false);
      notify("Opération simulée confirmée.");
      setStatus(STATUS.operationDone);
      playEarcon("understood");
      // Confirmation orale en français, sans code PIN ni référence épelée. Pendant la
      // conversation vocale continue, une voix du navigateur repartirait dans le micro :
      // le reçu reste alors écrit.
      if (!inText && !liveRef.current?.isActive) {
        speakAyemFrench(spokenOperationConfirmation(label, amountText));
      }
    } catch (cause) {
      playEarcon("error");
      setUssdError(cause instanceof Error ? cause.message : "Validation impossible.");
    } finally {
      setUssdBusy(false);
    }
  };

  const sendVoiceBlob = async (blob: Blob) => {
    if (!mountedRef.current || loading || sendingRef.current) return;
    sendingRef.current = true;
    stopAudio();
    setLoading(true);
    setStatus(STATUS.thinking);
    setMessages((old) => [...old, { role: "user", text: "Message vocal…", mode: "voice" }]);
    const request = trackRequest();
    try {
      const form = new FormData();
      form.append("file", blob, "audio.webm");
      form.append("language", spokenLangRef.current);
      if (conversationIdRef.current) form.append("conversationId", conversationIdRef.current);
      form.append("includeAudio", "true");
      const response = await fetch("/api/voice", { method: "POST", body: form, signal: request.signal });
      const payload = await response.json();
      if (!mountedRef.current) return;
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
      if (!mountedRef.current) return;
      console.info("[voix] échec du tour vocal :", error);
      const err = toUserNotice(error);
      // Un message d'erreur est dit par Ayem, en français : la scène lui revient,
      // sinon l'orbe garderait le visage du personnage du tour précédent.
      activePersonaRef.current = null;
      setActivePersona(null);
      setMessages((old) => [...old, { role: "assistant", text: err }]);
      setStatus(STATUS.idle);
      notify(err);
      playEarcon("error");
      if (!textModeRef.current) playClip(AYEM_FALLBACK_CLIPS.repeat); // jamais un échec muet
    } finally {
      request.done();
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
    setCaption("");
    if (t) void send(t);
    else {
      setStatus(STATUS.notHeard);
      notify("Aucune parole détectée.");
    }
  };

  const armSilence = () => {
    clearSilence();
    silenceTimer.current = window.setTimeout(() => {
      if (transcriptBuf.current.trim()) flushVoice();
    }, SILENCE_MS);
  };

  const stopWhisperRec = () => {
    clearSilence();
    stopSilenceWatch();
    if (mediaRecorderRef.current?.state === "recording") {
      mediaRecorderRef.current.stop();
    } else {
      setListening(false);
      stopRecording();
    }
  };

  /**
   * Fin de parole mesurée : niveau du micro toutes les 60 ms ; l'enregistrement
   * s'arrête seul après environ 1,8 s de silence suivant une vraie parole. Sans
   * analyse possible, le bouton « Envoyer » reste le moyen d'arrêter.
   */
  const startSilenceWatch = (stream: MediaStream) => {
    stopSilenceWatch();
    try {
      const Ctor =
        window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      const ctx = new Ctor();
      // Créé après l'attente du signal d'écoute, donc hors du geste : sans reprise,
      // certains navigateurs le laissent suspendu et le niveau reste à zéro.
      if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      const frame = new Float32Array(analyser.fftSize);
      const detector = new EndOfSpeechDetector();
      const timer = window.setInterval(() => {
        analyser.getFloatTimeDomainData(frame);
        const level = rmsLevel(frame);
        setMicLevel(level);
        const state = detector.push(level, performance.now());
        if (state === "speaking") setStatus(STATUS.hearing);
        if (state === "end") {
          stopWhisperRec();
        } else if (state === "no-speech") {
          discardTakeRef.current = true;
          stopWhisperRec();
        }
      }, 60);
      silenceWatchStopRef.current = () => {
        window.clearInterval(timer);
        try {
          source.disconnect();
        } catch {
          /* ignore */
        }
        void ctx.close().catch(() => undefined);
        setMicLevel(0);
      };
    } catch {
      /* analyse indisponible : le bouton Envoyer reste affiché */
    }
  };

  const startWhisperRec = async () => {
    if (loading || speaking) return;
    stopAudio();
    if (!micApiAvailable()) {
      // Navigateur sans accès programmatique au micro : dictée du navigateur.
      setUseWhisper(false);
      startBrowserVoice();
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      // Refus du micro : la dictée du navigateur demanderait le même micro. Rien de plus à tenter.
      const problem = micProblem(error);
      if (problem) {
        handleMicProblem(problem);
        return;
      }
      notify("Micro inaccessible. Nous utilisons la reconnaissance vocale de votre navigateur.");
      setUseWhisper(false);
      startBrowserVoice();
      return;
    }
    try {
      mediaStreamRef.current = stream;
      chunksRef.current = [];
      discardTakeRef.current = false;
      const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "audio/webm";
      const recorder = new MediaRecorder(stream, { mimeType: mime });
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        stopSilenceWatch();
        const blob = new Blob(chunksRef.current, { type: mime });
        chunksRef.current = [];
        mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        setListening(false);
        if (discardTakeRef.current) {
          discardTakeRef.current = false;
          if (!mountedRef.current) return;
          // Passage au texte pendant la prise : la consigne du mode texte reste affichée.
          setStatus(textModeRef.current ? STATUS.idleText : STATUS.notHeard);
          return;
        }
        if (blob.size > 800) void sendVoiceBlob(blob);
        else {
          setStatus(STATUS.tooShort);
          notify("Enregistrement trop court.");
        }
      };
      setMicIssue(null);
      setMicHelpOpen(false);
      setListening(true);
      setStatus(STATUS.listeningTurn);
      // Le signal d'écoute passe avant l'enregistrement : il n'est pas transcrit.
      playEarcon("listen");
      window.setTimeout(() => {
        if (mediaRecorderRef.current !== recorder || recorder.state !== "inactive") return;
        recorder.start();
        startSilenceWatch(stream);
      }, earconDurationMs("listen") + 40);
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
      notify("Micro inaccessible. Nous utilisons la reconnaissance vocale de votre navigateur.");
      setUseWhisper(false);
      startBrowserVoice();
    }
  };

  const startBrowserVoice = () => {
    if (loading || speaking) return;
    const BrowserRecognition =
      (window as typeof window & { SpeechRecognition?: new () => Recognition }).SpeechRecognition ||
      (window as typeof window & { webkitSpeechRecognition?: new () => Recognition }).webkitSpeechRecognition;
    if (!BrowserRecognition) {
      notify("Reconnaissance vocale indisponible : vous pouvez écrire votre question.");
      setTextMode(true);
      setStatus(STATUS.idleText);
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
        setStatus(STATUS.hearing);
        setCaption(`Vous : ${(interim || transcriptBuf.current).trim().slice(0, 120)}`);
        armSilence();
      }
    };
    recognition.onerror = (event) => {
      setListening(false);
      clearSilence();
      setCaption("");
      const problem = recognitionMicProblem(event?.error);
      if (problem) {
        handleMicProblem(problem);
        return;
      }
      setStatus(STATUS.notHeard);
      notify("Dictée non reconnue.");
    };
    recognition.onend = () => {
      setListening(false);
      clearSilence();
    };
    setListening(true);
    setStatus(STATUS.listeningTurn);
    playEarcon("listen");
    recognition.start();
  };

  const startVoice = () => {
    if (useWhisper) void startWhisperRec();
    else startBrowserVoice();
  };

  /** « Réessayer » de l'aide micro : un geste de la personne, donc une demande d'accès légitime. */
  const retryMic = () => {
    unlockAudio();
    setMicIssue(null);
    setMicHelpOpen(false);
    if (textMode) leaveTextMode();
    if (voiceMode === "live") void startLive();
    else startVoice();
  };

  const onOrbTap = () => {
    unlockAudio();
    setTapToTalk(false);
    // Micro refusé : pas de nouvelle demande à chaque toucher (la boucle d'avant),
    // mais l'aide et ce qui marche sans micro.
    if (micIssue && !listening && !liveActive) {
      if (speaking) {
        stopAudio();
        setStatus(STATUS.audioStopped);
        return;
      }
      setMicHelpOpen(true);
      setStatus(micStatus(micIssue));
      return;
    }

    if (textMode) {
      leaveTextMode();
      if (voiceMode === "live") {
        void startLive();
      } else {
        setStatus(STATUS.idle);
      }
      return;
    }

    if (voiceMode === "live") {
      if (liveActive) {
        void stopLive().then(() => {
          setStatus(STATUS.paused);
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
      setStatus(STATUS.audioStopped);
      return;
    }
    startVoice();
  };

  // ------------------------------------------------- Choix du visage et de la langue
  const chooseDisplayLanguage = (lang: DisplayLanguage) => {
    unlockAudio();
    setDisplayLang(lang);
    setDisplayLangStored(lang);
    writeDisplayLanguage(lang);
    if (loading || sendingRef.current) return; // une réponse est déjà en route : le choix suffit
    setPresenting(lang);
    // Filet : en conversation continue, la fin de lecture n'est pas signalée ici.
    if (presentingTimer.current) window.clearTimeout(presentingTimer.current);
    presentingTimer.current = window.setTimeout(() => setPresenting(null), 9000);
    if (lang === "fr") {
      // Conversation continue ouverte : une voix du navigateur repartirait dans le micro
      // et serait prise pour une parole de la personne. Le choix suffit alors.
      if (liveRef.current?.isActive) {
        setPresenting(null);
        return;
      }
      // Aucun clip d'accueil enregistré : voix féminine française du navigateur (règle 4).
      speakAyemFrench(AYEM_WELCOME_FR, () => setPresenting(null));
      return;
    }
    // OBIANG, MOUSSAVOU et IGONDJO : leur présentation ENREGISTRÉE, servie par l'API sur la
    // salutation (jamais de synthèse quand le fichier existe).
    void send(PRESENTATION_PROMPTS[lang], { lang: nativeLangAttr(lang), forceAudio: true });
  };

  /** Toucher un visage en attente : ce personnage prend la parole aussitôt (présentation
   *  enregistrée pour OBIANG, MOUSSAVOU et IGONDJO ; accueil d'Ayem en français). Le choix
   *  vaut aussi préférence d'affichage. Une seule façon de choisir : pas d'écran à part. */
  const choosePersona = (id: StageId) => {
    if (id === "ayem") {
      backToAyem();
      // Choix explicite d'Ayem : la prise suivante part avec l'indice français.
      spokenLangRef.current = "fr";
    }
    chooseDisplayLanguage(STAGE_DISPLAY[id]);
  };

  const toggleView = () => {
    const next: ViewMode = viewMode === "simple" ? "full" : "simple";
    setViewMode(next);
    writeViewMode(next);
    if (next === "simple" && textMode) {
      leaveTextMode();
      setStatus(STATUS.idle);
    }
  };

  const orbState = listening ? "listening" : loading ? "thinking" : speaking ? "speaking" : "idle";

  const orbLabel = (() => {
    const name = personaName(activePersona);
    if (micIssue && !listening && !liveActive) return "Aide pour réautoriser le micro";
    if (voiceMode === "live") return liveActive ? "Mettre la conversation en pause" : `Parler à ${name}`;
    if (speaking) return "Arrêter la lecture";
    if (listening) return "Envoyer mon message";
    return `Parler à ${name}`;
  })();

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
    backToAyem();
    spokenLangRef.current = "fr";
    setDetectedLang("");
    rememberConversation(undefined);
    setFeedback({});
    setPendingEscalate(null);
    setQuickReplies([]);
    closeMenu();
    notify("Conversation effacée.");
  };

  const sendFeedback = (index: number, value: "up" | "down") => {
    setFeedback((prev) => ({ ...prev, [index]: value }));
    // Avis noté sur cet écran seulement : aucune promesse de suite.
    notify("Merci pour votre avis.");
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

  const showComposer = textMode || Boolean(micIssue);

  useEffect(() => {
    const el = composerRef.current;
    if (!el || !showComposer) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(180, Math.max(44, el.scrollHeight))}px`;
  }, [message, showComposer]);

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

  // Tuiles : affichage simple du client, ou micro inaccessible (elles marchent sans micro).
  const showTiles = canSimple && (simple || Boolean(micIssue));
  const greet = greeting(displayLang, new Date().getHours(), userName);
  const chips = chipsFor({ hasMessages: messages.length > 0, display: displayLang, quickReplies });

  return (
    <div
      className={`assist-stage ${textMode ? "assist-stage--text" : "assist-stage--live"}${liveActive ? " assist-stage--active" : ""}${simple ? " assist-stage--simple" : ""}`}
      data-persona={activePersona?.id || "ayem"}
      data-state={orbState}
    >
      {/* Teinte d'ambiance : elle suit, en fondu lent, le personnage qui parle. */}
      <span className="assist-ambient" aria-hidden />
      {canSimple && (
        <div className="assist-controls">
          <button type="button" className="assist-control" aria-pressed={simple} onClick={toggleView} aria-label="Affichage simple">
            <LayoutGrid size={18} aria-hidden /> <span className="assist-control-label">Affichage simple</span>
          </button>
        </div>
      )}

      {canSimple && (
        /* Accueil à la gabonaise : salutation dans la langue choisie, puis le prénom. */
        <div className="assist-greeting" key={`greet-${displayLang}`}>
          {greet.native && <p className="assist-greeting-native">{greet.native} !</p>}
          <h2 className="assist-greeting-title">{greet.title}</h2>
        </div>
      )}

      <div className="assist-hero">
        <div className="assist-hero-core">
          <div
            className="assist-orb-wrap"
            /* Niveau audio réel → intensité de l'anneau et hauteur des barres. */
            style={{ ["--assist-level" as string]: liveActive || listening ? micLevel.toFixed(3) : "0" }}
          >
            <span className="assist-orb-halo" aria-hidden />
            {/* Un anneau de lumière, une seule fois, à chaque changement de voix. */}
            <span className="assist-orb-flash" key={`flash-${activePersona?.id || "ayem"}`} aria-hidden />
            <PersonaPeers active={activePersona} onSelect={choosePersona} />
            <span className="assist-orb-ring" aria-hidden />
            <button type="button" className={`assist-orb moov-orb ${orbState}`} onClick={onOrbTap} aria-label={orbLabel}>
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
            </p>
            {badge && (
              <p className="assist-role-badge">
                <UserCog size={16} aria-hidden /> {badge}
              </p>
            )}
            {/* Région annoncée : une phrase simple, jamais tronquée. */}
            {/* L'état et l'action ne font qu'un : le bouton dit ce qui se passe et ce
                qu'un toucher va faire. La région annoncée reste à part, pour les lecteurs d'écran. */}
            <button type="button" className={`assist-cta${tapToTalk ? " assist-cta--invite" : ""}`} onClick={onOrbTap} aria-label={orbLabel}>
              <span className="assist-cta-icon" aria-hidden>
                {listening || liveActive || speaking ? <Square size={14} fill="currentColor" /> : textMode ? <Keyboard size={18} /> : <Mic size={18} />}
              </span>
              <span className="assist-status-text" key={status}>{status}</span>
            </button>
            <p className="assist-visually-hidden" role="status" aria-live="polite" aria-atomic="true">
              {status}
            </p>
            {sessionExpired && (
              <p className="assist-session-expired">
                <a href="/auth?next=/assistant">Me reconnecter</a>
              </p>
            )}
            {caption ? (
              <p className="assist-caption">{caption}</p>
            ) : launchHint && (liveActive || listening || tapToTalk) ? (
              <p className="assist-caption assist-caption--hint">{launchHint}</p>
            ) : null}
            {/* Le personnage dit déjà la langue ; le badge ne reste que pour les
                langues reconnues sans personnage (ikota). */}
            {detectedLang && !activePersona && (
              <p className="assist-lang-badge" key={detectedLang}>
                <Languages size={13} aria-hidden /> {detectedLang} reconnu · réponse en français
              </p>
            )}
            {(liveActive || listening) && (
              <div className="assist-level" aria-hidden>
                <div style={{ width: `${Math.min(100, Math.round(micLevel * 100))}%` }} />
              </div>
            )}
          </div>
        </div>
      </div>

      {!simple && (
        <div className="assist-toolbar" role="toolbar" aria-label="Mode de saisie">
          <div className="assist-mode-switch" role="group" aria-label="Vocal ou texte">
            <button
              type="button"
              className={!textMode ? "active" : ""}
              aria-pressed={!textMode}
              onClick={() => {
                leaveTextMode();
                setChatMenuOpen(false);
                if (voiceMode === "live" && !liveActive && !micIssue) void startLive();
                else setStatus(micIssue ? micStatus(micIssue) : liveActive ? STATUS.listening : STATUS.idle);
              }}
            >
              <Mic size={16} aria-hidden /> Vocal
            </button>
            <button
              type="button"
              className={textMode ? "active" : ""}
              aria-pressed={textMode}
              onClick={() => {
                recognitionRef.current?.stop();
                // Passage au texte : la prise vocale en cours est abandonnée, pas envoyée.
                discardTakeRef.current = true;
                textModeRef.current = true;
                stopRecording();
                clearSilence();
                setListening(false);
                void stopLive();
                setTextMode(true);
                setStatus(STATUS.idleText);
              }}
            >
              <Keyboard size={16} aria-hidden /> Texte
            </button>
          </div>
          {canSimple && (
            <button type="button" className="assist-tool-btn assist-tool-btn--label" onClick={askAdvisor} disabled={advisorBusy}>
              <Headphones size={16} aria-hidden /> Conseiller
            </button>
          )}
          <button
            ref={menuTriggerRef}
            type="button"
            id="assist-menu-trigger"
            className={`assist-tool-btn ${chatMenuOpen ? "active" : ""}`}
            onClick={() => setChatMenuOpen((v) => !v)}
            aria-expanded={chatMenuOpen}
            aria-haspopup="menu"
            aria-controls="assist-chat-menu"
            aria-label="Options de la conversation"
          >
            <MoreHorizontal size={16} aria-hidden />
          </button>
          {(speaking || liveActive) && (
            <button
              type="button"
              className="assist-tool-btn active"
              onClick={() => {
                if (liveActive) void stopLive().then(() => setStatus(STATUS.paused));
                else stopAudio();
              }}
              aria-label="Arrêter"
            >
              <Square size={14} fill="currentColor" aria-hidden />
            </button>
          )}
        </div>
      )}

      {chatMenuOpen && !simple && (
        <div
          ref={menuRef}
          id="assist-chat-menu"
          className="assist-chat-menu"
          role="menu"
          aria-labelledby="assist-menu-trigger"
          onKeyDown={(event) => onMenuKeyDown(event, () => closeMenu())}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              closeMenu(false);
              setHistoryOpen(true);
              void loadHistory();
            }}
          >
            <History size={16} aria-hidden /> Historique des conversations
          </button>
          <button type="button" role="menuitem" onClick={clearChat}>
            <Trash2 size={16} aria-hidden /> Effacer la conversation
          </button>
          {canEscalate && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                closeMenu();
                void requestAgent(DEFAULT_ESCALATE_MOTIVE);
              }}
            >
              <Headphones size={16} aria-hidden /> Parler à un conseiller
            </button>
          )}
        </div>
      )}

      {historyOpen && (
        <div ref={historyRef} className="assist-history" role="dialog" aria-labelledby="assist-history-title">
          <div className="assist-history-head">
            <strong id="assist-history-title">Historique</strong>
            <button type="button" onClick={closeHistory} aria-label="Fermer l’historique">
              <X size={18} aria-hidden />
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

      {micIssue && micHelpOpen && (
        <MicHelp
          problem={micIssue}
          advisorBusy={advisorBusy}
          onRetry={retryMic}
          onAdvisor={canEscalate ? askAdvisor : undefined}
          onClose={() => setMicHelpOpen(false)}
        />
      )}

      {pendingEscalate && canEscalate && (
        <div className="assist-escalate">
          <p>
            Un conseiller peut prendre le relais
            {pendingEscalate.reason ? ` (${pendingEscalate.reason})` : ""}.
          </p>
          <div className="assist-escalate-actions">
            <button type="button" className="primary" onClick={() => void requestAgent()} disabled={advisorBusy}>
              <Headphones size={16} aria-hidden /> Parler à un conseiller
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
          <Send size={18} aria-hidden /> Envoyer
        </button>
      )}

      <div
        className={`assist-chat${messages.length === 0 && !loading ? " assist-chat--empty" : ""}`}
        aria-live="polite"
        aria-relevant="additions"
      >
        {visibleMessages.map((m, offset) => {
          const absoluteIndex = chatStart + offset;
          return (
            <div
              key={`${m.role}-${absoluteIndex}`}
              className={`assist-row ${m.role}`}
              data-persona={m.role === "assistant" ? m.persona?.id || "ayem" : undefined}
            >
              {m.role === "assistant" && <PersonaAvatar persona={m.persona} size={30} className="assist-row-avatar" />}
              <div className={m.role === "user" ? "user-bubble" : "ai-bubble"}>
                <p className="assist-bubble-text" lang={m.lang}>
                  {m.text}
                </p>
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
                {m.escalate && canEscalate && (
                  <button
                    type="button"
                    className="assist-escalate-inline"
                    onClick={() => void requestAgent(m.escalateReason)}
                    disabled={advisorBusy}
                  >
                    <Headphones size={14} aria-hidden /> Parler à un conseiller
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
                          {(s.layer || s.source_type) && <small> · {s.layer || s.source_type}</small>}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {m.role === "assistant" && absoluteIndex === lastAssistantIdx && !simple && (
                  <div className="assist-feedback" role="group" aria-label="Votre avis">
                    <button
                      type="button"
                      className={feedback[absoluteIndex] === "up" ? "on" : ""}
                      aria-pressed={feedback[absoluteIndex] === "up"}
                      aria-label="Réponse utile"
                      onClick={() => sendFeedback(absoluteIndex, "up")}
                    >
                      <ThumbsUp size={16} aria-hidden />
                    </button>
                    <button
                      type="button"
                      className={feedback[absoluteIndex] === "down" ? "on" : ""}
                      aria-pressed={feedback[absoluteIndex] === "down"}
                      aria-label="Réponse à améliorer"
                      onClick={() => sendFeedback(absoluteIndex, "down")}
                    >
                      <ThumbsDown size={16} aria-hidden />
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
        {loading && (
          /* Tant que la réponse n'est pas là, on ne sait pas encore qui la portera :
             Ayem, l'hôtesse, fait patienter sans nommer d'avance le personnage du
             tour précédent (une question en français après OBIANG reviendrait à Ayem). */
          <div className="assist-row assistant" data-persona="ayem">
            <PersonaAvatar persona={null} size={30} className="assist-row-avatar" />
            <div className="ai-bubble typing">
              <i />
              <i />
              <i />
              <span>Un instant…</span>
            </div>
          </div>
        )}
        <div ref={chatEnd} />
      </div>

      {canSimple && simple && (
        <button type="button" className="assist-advisor" onClick={askAdvisor} disabled={advisorBusy}>
          <Headphones size={26} aria-hidden />
          <span>{advisorBusy ? "Ouverture du dossier…" : "Parler à un conseiller"}</span>
        </button>
      )}

      {showTiles && (
        <section className="assist-help" aria-label="Je peux vous aider pour">
          <SimpleTiles tiles={tilesFor(displayLang)} disabled={loading} onPick={pickTile} />
        </section>
      )}

      <div className="assist-dock" ref={dockRef}>
        {!simple && (
          <div className="suggestions" role="group" aria-label="Suggestions">
            {/* Trois suggestions au plus : l'essentiel, pas un catalogue. */}
            {chips.slice(0, 3).map((chip, index) => (
              <button
                key={`${index}-${chip.prompt}`}
                type="button"
                lang={chip.lang}
                title={chip.label}
                style={{ ["--i" as string]: index }}
                onClick={() => {
                  unlockAudio();
                  void send(chip.prompt, { lang: chip.lang });
                }}
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}

        {showComposer && (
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
                // Entrée envoie ; Maj+Entrée va à la ligne ; pendant une composition
                // (clavier à accents, saisie prédictive), Entrée valide la composition.
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send();
                }
              }}
              placeholder={`Écrivez à ${personaName(activePersona)}…`}
            />
            <button type="button" aria-label="Envoyer" disabled={loading || !message.trim()} onClick={() => void send()}>
              <Send size={18} aria-hidden />
            </button>
          </div>
        )}
      </div>

    </div>
  );
}
