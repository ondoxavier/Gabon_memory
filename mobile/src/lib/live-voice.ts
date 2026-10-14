/**
 * Client natif du Live : application → FastAPI `/ws/live` (PCM bidirectionnel),
 * même protocole que `web/lib/live-voice.ts`. Le micro part en PCM 16 kHz par
 * trames de 100 ms ; l'audio d'Ayem (ou du personnage qui répond) est joué tel
 * que l'API l'envoie, sans aucune synthèse locale (règles voix 1 à 4).
 */

import { AudioContext, AudioManager, AudioRecorder, type AudioBufferQueueSourceNode } from "react-native-audio-api";
import { api } from "./api";
import { API_URL, liveSocketUrl } from "./config";
import { EchoGate } from "./echo-gate";
import { MIC_RATE, floatToPcm16Base64, pcm16Base64ToFloat, peakLevel, rateFromMime, resampleLinear } from "./pcm";

export type LiveTranscriptRole = "user" | "assistant";

export type LiveHandlers = {
  onReady?: () => void;
  onLevel?: (level: number) => void;
  onTranscript?: (role: LiveTranscriptRole, text: string) => void;
  /** Langue natale reconnue (fang, punu, myene…). */
  onLanguage?: (lang: string, label: string) => void;
  /** Personnage qui porte la réponse ; null = Ayem. */
  onPersona?: (persona: Record<string, unknown> | null) => void;
  onTurnComplete?: () => void;
  onSpeaking?: (speaking: boolean) => void;
  onInterrupted?: () => void;
  onNotice?: (message: string) => void;
  onError?: (message: string) => void;
  /** Socket fermée alors que la session devait rester ouverte. */
  onDisconnected?: (reason: string) => void;
  /** Opération Money proposée (confirmation hors conversation). */
  onPendingAction?: (action: Record<string, unknown> | null, message?: string) => void;
};

const MAX_WS_BUFFERED_BYTES = 1024 * 1024;
const READY_TIMEOUT_MS = 15_000;

/** Journal de diagnostic (logcat, étiquette ReactNativeJS) : étapes et compteurs, jamais de jeton ni de contenu. */
function log(message: string) {
  console.log(`[Moov Live] ${message}`);
}

export type LiveTokenResult = { token: string; userId?: string; reason?: "session" | "unavailable" };

/**
 * Autorisation du micro, à demander avant `start` : la boîte de dialogue d'Android
 * fait passer l'application en arrière-plan, ce que l'écran traite comme une sortie.
 */
export async function ensureMicPermission(): Promise<boolean> {
  const current = await AudioManager.checkRecordingPermissions();
  if (current === "Granted") return true;
  const asked = await AudioManager.requestRecordingPermissions();
  log(`autorisation micro : ${asked}`);
  return asked === "Granted";
}

/** Jeton Live neuf (5 min), demandé au web juste avant chaque démarrage. */
export async function fetchLiveToken(): Promise<LiveTokenResult> {
  const res = await api.get<{ live_token?: string; userId?: string }>("/api/assistant/live-token");
  if (!res.ok) return { token: "", reason: res.status === 401 ? "session" : "unavailable" };
  return res.data.live_token ? { token: res.data.live_token, userId: res.data.userId } : { token: "", reason: "unavailable" };
}

/** File de lecture PCM : un contexte au débit de l'API, une source qui reste ouverte entre les morceaux. */
class PcmPlayer {
  private ctx: AudioContext | null = null;
  private queue: AudioBufferQueueSourceNode | null = null;
  private rate = 0;
  private pending = 0;
  private onDrain: (() => void) | null = null;

  setDrainHandler(handler: (() => void) | null) {
    this.onDrain = handler;
  }

  isPlaying(): boolean {
    return this.pending > 0;
  }

  play(samples: Float32Array<ArrayBuffer>, rate: number) {
    if (!samples.length) return;
    if (!this.ctx || this.rate !== rate) {
      this.teardown();
      this.ctx = new AudioContext({ sampleRate: rate });
      this.rate = rate;
    }
    const ctx = this.ctx;
    if (ctx.state === "suspended") void ctx.resume();
    if (!this.queue) {
      const queue = ctx.createBufferQueueSource();
      queue.connect(ctx.destination);
      queue.onBufferEnded = (event) => {
        this.pending = event.isLastBufferInQueue ? 0 : Math.max(0, this.pending - 1);
        if (this.pending === 0) this.onDrain?.();
      };
      // Position explicite : la valeur par défaut de la bibliothèque (-1) est refusée par sa propre vérification.
      queue.start(0, 0);
      this.queue = queue;
    }
    const buffer = ctx.createBuffer(1, samples.length, rate);
    buffer.copyToChannel(samples, 0);
    this.queue.enqueueBuffer(buffer);
    this.pending += 1;
  }

  /** Coupe la lecture en cours (interruption par la personne). */
  interrupt() {
    this.queue?.clearBuffers();
    this.pending = 0;
  }

  private teardown() {
    this.interrupt();
    try {
      this.queue?.stop();
      this.queue?.disconnect();
    } catch {
      /* déjà arrêtée */
    }
    this.queue = null;
    const ctx = this.ctx;
    this.ctx = null;
    this.rate = 0;
    if (ctx) void ctx.close().catch(() => undefined);
  }

  dispose() {
    this.onDrain = null;
    this.teardown();
  }
}

let sharedRecorder: AudioRecorder | null = null;
/** Une seule instance de l'enregistreur pour toute l'application (recommandation de la bibliothèque). */
function recorder(): AudioRecorder {
  if (!sharedRecorder) sharedRecorder = new AudioRecorder();
  return sharedRecorder;
}

export class LiveVoiceSession {
  private ws: WebSocket | null = null;
  private player = new PcmPlayer();
  private gate = new EchoGate();
  private active = false;
  private assistantSpeaking = false;
  private pendingTurnComplete = false;
  private generation = 0;
  private framesSent = 0;
  private chunksReceived = 0;

  get isActive() {
    return this.active && this.ws?.readyState === WebSocket.OPEN;
  }

  async start(language: "fr" | "fang", handlers: LiveHandlers = {}) {
    const before = this.generation;
    await this.stop();
    if (this.generation !== before + 1) return;
    const gen = ++this.generation;
    this.active = true;
    this.assistantSpeaking = false;
    this.pendingTurnComplete = false;
    this.framesSent = 0;
    this.chunksReceived = 0;
    this.gate.reset();

    const permission = await AudioManager.checkRecordingPermissions();
    if (permission !== "Granted") {
      this.active = false;
      throw new Error("Autorisez l’accès au micro pour parler à Ayem.");
    }
    AudioManager.setAudioSessionOptions({
      iosCategory: "playAndRecord",
      iosMode: "voiceChat",
      iosOptions: ["defaultToSpeaker", "allowBluetoothHFP"],
    });
    await AudioManager.setAudioSessionActivity(true).catch(() => undefined);

    const live = await fetchLiveToken();
    if (gen !== this.generation) return;
    log(live.token ? "jeton Live obtenu" : `jeton Live refusé (${live.reason})`);
    if (!live.token) {
      this.active = false;
      throw new Error(
        live.reason === "session"
          ? "Votre session a expiré : reconnectez-vous pour parler à Ayem."
          : "La conversation vocale est momentanément indisponible.",
      );
    }

    const ws = new WebSocket(liveSocketUrl(API_URL, language, live.token));
    this.ws = ws;

    const finishSpeaking = () => {
      if (gen !== this.generation) return;
      this.assistantSpeaking = false;
      this.gate.playbackEnded(Date.now());
      handlers.onSpeaking?.(false);
      if (this.pendingTurnComplete) {
        this.pendingTurnComplete = false;
        handlers.onTurnComplete?.();
      }
    };
    this.player.setDrainHandler(finishSpeaking);

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(
        () => (gen !== this.generation ? settleOk() : settleErr(new Error("La connexion vocale ne répond pas. Réessayez."))),
        READY_TIMEOUT_MS,
      );
      function settleOk() {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      }
      function settleErr(err: Error) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      }

      ws.onopen = () => {
        if (gen !== this.generation) return;
        log("socket ouverte");
        ws.send(JSON.stringify({ type: "start", language, userId: live.userId || "", balance: "" }));
      };
      ws.onmessage = (ev) => {
        if (gen !== this.generation) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
        } catch {
          return;
        }
        const type = String(msg.type || "");
        const text = (key: string) => (typeof msg[key] === "string" ? (msg[key] as string) : "");
        switch (type) {
          case "ready":
            log(`prêt (${text("model") || "modèle non précisé"})`);
            handlers.onReady?.();
            settleOk();
            return;
          case "audio":
            if (!text("data")) return;
            this.chunksReceived += 1;
            if (this.chunksReceived === 1 || this.chunksReceived % 50 === 0) log(`audio reçu ×${this.chunksReceived}`);
            this.assistantSpeaking = true;
            this.pendingTurnComplete = false;
            handlers.onSpeaking?.(true);
            try {
              this.player.play(pcm16Base64ToFloat(text("data")), rateFromMime(msg.mime));
            } catch (err) {
              log(`lecture impossible : ${err instanceof Error ? err.message : String(err)}`);
            }
            return;
          case "interrupted": {
            this.player.interrupt();
            const hadPending = this.pendingTurnComplete;
            finishSpeaking();
            if (!hadPending) handlers.onInterrupted?.();
            return;
          }
          case "transcript":
            if (text("text")) handlers.onTranscript?.(msg.role === "user" ? "user" : "assistant", text("text"));
            return;
          case "notice":
            if (text("message")) handlers.onNotice?.(text("message"));
            return;
          case "language":
            if (text("lang")) handlers.onLanguage?.(text("lang"), text("label") || text("lang"));
            return;
          case "persona":
            handlers.onPersona?.(msg.persona && typeof msg.persona === "object" ? (msg.persona as Record<string, unknown>) : null);
            return;
          case "pending_action":
            handlers.onPendingAction?.(
              msg.pendingAction && typeof msg.pendingAction === "object" ? (msg.pendingAction as Record<string, unknown>) : null,
              text("message"),
            );
            return;
          case "turn_complete":
            // Le serveur a fini, mais la file locale peut encore parler : la fin du
            // tour n'est annoncée qu'après la vraie fin de lecture.
            if (this.player.isPlaying()) {
              this.pendingTurnComplete = true;
            } else {
              finishSpeaking();
              handlers.onTurnComplete?.();
            }
            return;
          case "session_ended":
            this.active = false;
            this.assistantSpeaking = false;
            this.pendingTurnComplete = false;
            this.player.interrupt();
            handlers.onDisconnected?.(text("message") || "Conversation vocale terminée : touchez le micro pour reprendre.");
            return;
          case "error": {
            const message = text("message") || "Erreur de la conversation vocale.";
            log(`erreur serveur : ${message}`);
            handlers.onError?.(message);
            settleErr(new Error(message));
            return;
          }
        }
      };
      ws.onerror = (ev) => {
        if (gen !== this.generation) return settleOk();
        log(`erreur socket : ${(ev as { message?: string }).message || "inconnue"}`);
        settleErr(new Error("Connexion vocale impossible. Vérifiez votre réseau."));
      };
      ws.onclose = (ev) => {
        if (gen !== this.generation) return settleOk();
        log(`socket fermée (code ${ev.code}${ev.reason ? `, ${ev.reason}` : ""})`);
        const wasActive = this.active;
        this.active = false;
        if (!settled) return settleErr(new Error("Connexion vocale fermée avant d’être prête."));
        if (wasActive) handlers.onDisconnected?.(ev.reason || `Conversation vocale interrompue (code ${ev.code}).`);
      };
    }).catch(async (err) => {
      await this.stop();
      throw err;
    });
    if (gen !== this.generation) return;

    const rec = recorder();
    rec.clearOnAudioReady();
    rec.onAudioReady({ sampleRate: MIC_RATE, bufferLength: MIC_RATE / 10, channelCount: 1 }, ({ buffer }) => {
      if (gen !== this.generation || !this.active) return;
      const socket = this.ws;
      if (!socket || socket.readyState !== WebSocket.OPEN) return;
      if ((socket.bufferedAmount ?? 0) > MAX_WS_BUFFERED_BYTES) return;
      const input = buffer.getChannelData(0);
      const peak = peakLevel(input);
      handlers.onLevel?.(peak);
      const playing = this.player.isPlaying() || this.assistantSpeaking;
      if (!this.gate.admit(peak, playing, Date.now())) return;
      const pcm = resampleLinear(input, buffer.sampleRate, MIC_RATE);
      this.framesSent += 1;
      if (this.framesSent === 1 || this.framesSent % 50 === 0) {
        log(`micro envoyé ×${this.framesSent} (${buffer.sampleRate} Hz, crête ${peak.toFixed(2)})`);
      }
      socket.send(JSON.stringify({ type: "audio", mime: `audio/pcm;rate=${MIC_RATE}`, data: floatToPcm16Base64(pcm) }));
    });
    const started = await rec.start();
    log(`micro : ${started.status === "error" ? `échec (${started.message})` : "démarré"}`);
    if (started.status === "error") {
      await this.stop();
      throw new Error("Le micro n’a pas pu démarrer. Réessayez.");
    }
  }

  /** Saisie écrite pendant le Live : l'API la traite comme une parole ordinaire. */
  sendText(text: string): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify({ type: "text", text }));
    return true;
  }

  async stop() {
    this.generation += 1;
    this.active = false;
    this.assistantSpeaking = false;
    this.pendingTurnComplete = false;
    const ws = this.ws;
    this.ws = null;
    try {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "end" }));
      ws?.close();
    } catch {
      /* déjà fermée */
    }
    const rec = sharedRecorder;
    if (rec) {
      rec.clearOnAudioReady();
      if (rec.isRecording() || rec.isPaused()) await rec.stop().catch(() => undefined);
    }
    this.player.dispose();
    this.player = new PcmPlayer();
    await AudioManager.setAudioSessionActivity(false).catch(() => undefined);
  }
}
