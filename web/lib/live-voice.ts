/** Client navigateur → FastAPI `/ws/live` (PCM bidirectionnel Gemini Live). */

import { handoffReference } from "./escalate-copy";

export type LiveTranscriptRole = "user" | "assistant";

export type LiveVoiceHandlers = {
  onReady?: (info: { model?: string }) => void;
  onLevel?: (level: number) => void;
  onTranscript?: (role: LiveTranscriptRole, text: string) => void;
  /** Langue natale reconnue dans la parole du client (fang, punu, bakota, myene). */
  onLanguage?: (lang: string, label: string) => void;
  /** Personnage qui porte la réponse en langue natale (OBIANG, MOUSSAVOU, IGONDJO) ; null = Ayem. */
  onPersona?: (persona: Record<string, unknown> | null) => void;
  onTurnComplete?: () => void;
  onSpeaking?: (speaking: boolean) => void;
  onInterrupted?: () => void;
  onError?: (message: string) => void;
  /** Information non bloquante (ex. repli de voix). */
  onNotice?: (message: string) => void;
  onDebug?: (message: string) => void;
  /** Socket fermée alors que la session devait rester ouverte (UI ≠ réalité). */
  onDisconnected?: (reason: string) => void;
  /** Proposition d’opération Money (confirmation PIN côté client uniquement). */
  onPendingAction?: (action: Record<string, unknown> | null, message?: string) => void;
};

const DEFAULT_DEPLOYED_API = "https://api-production-c0fd.up.railway.app";
const MAX_WS_BUFFERED_BYTES = 1024 * 1024;
/**
 * Seuil plancher pour le barge-in pendant la lecture.
 * Trop bas → l'écho haut-parleur coupe Gemini après chaque réponse.
 * Trop haut → impossible d'interrompre. 0,22 laisse passer une vraie voix.
 */
const BARGE_IN_MIN_PEAK = 0.22;
/** Après la fin de lecture, silence micro court pour ne pas renvoyer la traîne. */
const POST_PLAYBACK_MUTE_MS = 280;

/** Une variable Vercel « sensible » est bakée comme `[SENSITIVE]` : à écarter. */
function usableOrigin(value?: string): string {
  const trimmed = (value || "").trim();
  return /^(https?|wss?):\/\//.test(trimmed) ? trimmed : "";
}

function moovWsOrigin(apiBase?: string): string {
  const http = (
    usableOrigin(apiBase) ||
    usableOrigin(process.env.NEXT_PUBLIC_MOOV_API_URL) ||
    usableOrigin(process.env.NEXT_PUBLIC_MOOV_WS_ORIGIN) ||
    (process.env.NODE_ENV === "production" ? DEFAULT_DEPLOYED_API : "http://127.0.0.1:8020")
  ).replace(/\/$/, "");
  if (http.startsWith("ws")) return http;
  return http.replace(/^http/, "ws");
}

function floatToPcm16Base64(input: Float32Array): string {
  const buf = new ArrayBuffer(input.length * 2);
  const view = new DataView(buf);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]!));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunk = 0x2000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, i + chunk);
    binary += String.fromCharCode.apply(null, Array.from(slice));
  }
  return btoa(binary);
}

/** Downsample linéaire vers 16 kHz (meilleure intelligibilité que le décimation naïve). */
function downsampleTo16k(input: Float32Array, inputRate: number): Float32Array {
  if (inputRate === 16000) return input;
  const ratio = inputRate / 16000;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const src = i * ratio;
    const i0 = Math.floor(src);
    const i1 = Math.min(i0 + 1, input.length - 1);
    const frac = src - i0;
    out[i] = (input[i0] ?? 0) * (1 - frac) + (input[i1] ?? 0) * frac;
  }
  return out;
}

function peakLevel(samples: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]!);
    if (a > peak) peak = a;
  }
  return Math.min(1, peak);
}

function base64ToInt16(b64: string): Int16Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2);
}

class PcmPlayer {
  private ctx: AudioContext | null = null;
  private nextTime = 0;
  private sources: AudioBufferSourceNode[] = [];
  private drainTimer: number | null = null;
  private onDrain: (() => void) | null = null;

  private ensureCtx(sampleRate: number): AudioContext {
    if (!this.ctx || this.ctx.state === "closed") {
      this.ctx = new AudioContext({ sampleRate });
      this.nextTime = 0;
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  /** Vrai tant que de l'audio assistante reste programmé (+ marge de traîne). */
  isPlaying(tailSeconds = 0.12): boolean {
    if (!this.ctx) return false;
    return this.nextTime > this.ctx.currentTime - tailSeconds;
  }

  /** Appelé une fois quand la file de lecture est vide. */
  setDrainHandler(handler: (() => void) | null) {
    this.onDrain = handler;
  }

  private scheduleDrainWatch() {
    if (this.drainTimer != null) window.clearTimeout(this.drainTimer);
    if (!this.ctx) return;
    const waitMs = Math.max(40, (this.nextTime - this.ctx.currentTime) * 1000 + 80);
    this.drainTimer = window.setTimeout(() => {
      this.drainTimer = null;
      if (!this.isPlaying(0)) this.onDrain?.();
      else this.scheduleDrainWatch();
    }, waitMs);
  }

  play(pcm: Int16Array, sampleRate: number) {
    if (!pcm.length) return;
    const ctx = this.ensureCtx(sampleRate);
    const f32 = new Float32Array(pcm.length);
    for (let i = 0; i < pcm.length; i++) {
      f32[i] = (pcm[i] ?? 0) / 32768;
    }
    const buffer = ctx.createBuffer(1, f32.length, sampleRate);
    buffer.copyToChannel(f32, 0);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);
    const start = Math.max(ctx.currentTime + 0.02, this.nextTime);
    src.start(start);
    this.nextTime = start + buffer.duration;
    this.sources.push(src);
    src.onended = () => {
      this.sources = this.sources.filter((s) => s !== src);
    };
    this.scheduleDrainWatch();
  }

  interrupt() {
    if (this.drainTimer != null) {
      window.clearTimeout(this.drainTimer);
      this.drainTimer = null;
    }
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        /* ignore */
      }
    }
    this.sources = [];
    if (this.ctx) this.nextTime = this.ctx.currentTime;
  }

  async dispose() {
    this.onDrain = null;
    this.interrupt();
    if (this.ctx) {
      try {
        await this.ctx.close();
      } catch {
        /* ignore */
      }
      this.ctx = null;
    }
  }
}

export class LiveVoiceSession {
  private ws: WebSocket | null = null;
  private micCtx: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private stream: MediaStream | null = null;
  private player = new PcmPlayer();
  private active = false;
  private assistantSpeaking = false;
  private pendingTurnComplete = false;
  private muteUntil = 0;
  private chunksSent = 0;
  private generation = 0;
  /** Plancher de bruit estimé hors lecture (ne jamais apprendre depuis l'écho). */
  private noiseFloor = 0.01;
  private echoFramesSkipped = 0;
  private readonly apiBase?: string;
  private readonly accessToken?: string;
  private readonly userId?: string;
  /** Solde connu du socle, transmis à l'API au démarrage (réponses enregistrées à variable). */
  private readonly balance?: number;

  constructor(apiBase?: string, accessToken?: string, userId?: string, balance?: number) {
    this.apiBase = apiBase?.replace(/\/$/, "") || undefined;
    this.accessToken = accessToken || undefined;
    this.userId = userId || undefined;
    this.balance = typeof balance === "number" ? balance : undefined;
  }

  get isActive() {
    return this.active && this.ws?.readyState === WebSocket.OPEN;
  }

  get audioChunksSent() {
    return this.chunksSent;
  }

  async start(language: "fr" | "en" | "fang", handlers: LiveVoiceHandlers = {}) {
    const before = this.generation;
    await this.stop();
    // Arrêt ou autre démarrage demandé pendant le nettoyage : ce démarrage est abandonné.
    if (this.generation !== before + 1) return;
    const gen = ++this.generation;
    this.active = true;
    this.assistantSpeaking = false;
    this.pendingTurnComplete = false;
    this.muteUntil = 0;
    this.chunksSent = 0;
    this.noiseFloor = 0.01;
    this.echoFramesSkipped = 0;

    const params = new URLSearchParams({ language });
    if (this.accessToken) params.set("access_token", this.accessToken);
    const url = `${moovWsOrigin(this.apiBase)}/ws/live?${params.toString()}`;
    handlers.onDebug?.(`WS → ${url}`);
    const ws = new WebSocket(url);
    this.ws = ws;

    const finishSpeaking = () => {
      if (gen !== this.generation) return;
      this.assistantSpeaking = false;
      this.muteUntil = performance.now() + POST_PLAYBACK_MUTE_MS;
      this.noiseFloor = Math.min(this.noiseFloor, 0.02);
      handlers.onSpeaking?.(false);
      if (this.pendingTurnComplete) {
        this.pendingTurnComplete = false;
        handlers.onTurnComplete?.();
      }
    };

    this.player.setDrainHandler(finishSpeaking);

    const ready = new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(
        // Session arrêtée entre-temps : pas d'erreur de délai pour une connexion abandonnée.
        () => (gen !== this.generation ? resolve() : reject(new Error("Connexion Live timeout (Gemini / API)"))),
        15000,
      );
      let settled = false;
      const settleOk = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve();
      };
      const settleErr = (err: Error) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        reject(err);
      };

      ws.onopen = () => {
        if (gen !== this.generation) return;
        ws.send(JSON.stringify({ type: "start", language, userId: this.userId || "", balance: this.balance ?? "" }));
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
        if (type === "ready" || type === "setup_complete") {
          handlers.onReady?.({ model: typeof msg.model === "string" ? msg.model : undefined });
          // Ne résoudre qu'une fois (ready suffit pour démarrer le micro).
          if (type === "ready") settleOk();
          return;
        }
        if (type === "audio" && typeof msg.data === "string") {
          let rate = 24000;
          const mime = typeof msg.mime === "string" ? msg.mime : "";
          const m = /rate=(\d+)/.exec(mime);
          if (m) rate = Number(m[1]) || 24000;
          this.assistantSpeaking = true;
          this.pendingTurnComplete = false;
          handlers.onSpeaking?.(true);
          this.player.play(base64ToInt16(msg.data), rate);
          return;
        }
        if (type === "interrupted") {
          this.player.interrupt();
          const hadPending = this.pendingTurnComplete;
          finishSpeaking();
          // Si un turn_complete était en attente, finishSpeaking a déjà
          // poussé les transcriptions. Sinon, on se contente de repasser
          // en écoute sans vider le fil trop tôt.
          if (!hadPending) handlers.onInterrupted?.();
          return;
        }
        if (type === "transcript") {
          const role = msg.role === "user" ? "user" : "assistant";
          const text = typeof msg.text === "string" ? msg.text : "";
          if (text) handlers.onTranscript?.(role, text);
          return;
        }
        if (type === "notice") {
          const message = typeof msg.message === "string" ? msg.message : "";
          if (message) handlers.onNotice?.(message);
          return;
        }
        if (type === "language") {
          const lang = typeof msg.lang === "string" ? msg.lang : "";
          const label = typeof msg.label === "string" ? msg.label : lang;
          if (lang) handlers.onLanguage?.(lang, label);
          return;
        }
        if (type === "persona") {
          const persona = msg.persona;
          handlers.onPersona?.(persona && typeof persona === "object" ? (persona as Record<string, unknown>) : null);
          return;
        }
        if (type === "pending_action") {
          const pending = msg.pendingAction;
          const message = typeof msg.message === "string" ? msg.message : "";
          handlers.onPendingAction?.(
            pending && typeof pending === "object" ? (pending as Record<string, unknown>) : null,
            message,
          );
          return;
        }
        if (type === "turn_complete") {
          // Le serveur a fini, mais le tampon local peut encore parler 1–2 s.
          // On n'annonce la fin du tour qu'après la vraie fin de lecture —
          // sinon l'UI dit « j'écoute » alors qu'Ayem parle encore, et le
          // micro se rouvre sur l'écho → Gemini coupe la session.
          if (this.player.isPlaying()) {
            this.pendingTurnComplete = true;
          } else {
            finishSpeaking();
            handlers.onTurnComplete?.();
          }
          return;
        }
        if (type === "session_ended") {
          const message =
            typeof msg.message === "string"
              ? msg.message
              : "Session Live terminée — retouchez la bulle pour reprendre";
          this.active = false;
          this.assistantSpeaking = false;
          this.pendingTurnComplete = false;
          this.player.interrupt();
          handlers.onDisconnected?.(message);
          return;
        }
        if (type === "error") {
          const message = typeof msg.message === "string" ? msg.message : "Live error";
          handlers.onError?.(message);
          settleErr(new Error(message));
        }
      };
      ws.onerror = () => {
        // Session arrêtée ou remplacée entre-temps : fin silencieuse, pas une panne.
        if (gen !== this.generation) {
          settleOk();
          return;
        }
        settleErr(new Error("WebSocket Live erreur — API sur :8020 ?"));
      };
      ws.onclose = (ev) => {
        if (gen !== this.generation) {
          // Arrêt volontaire pendant l'ouverture : `start` se termine sans erreur
          // (la vérification de génération qui suit l'attente s'en charge).
          settleOk();
          return;
        }
        const wasActive = this.active;
        this.active = false;
        if (!settled) {
          settleErr(new Error("Connexion Live fermée avant prêt"));
          return;
        }
        // Fermeture inattendue après démarrage : l'UI restait « Live actif ».
        if (wasActive) {
          handlers.onDisconnected?.(
            ev.reason || `Connexion Live interrompue (code ${ev.code})`,
          );
        }
      };
    });

    try {
      await ready;
    } catch (err) {
      await this.stop();
      throw err;
    }
    if (gen !== this.generation) return;

    // Doit être appelé depuis un geste utilisateur (tap bulle) pour débloquer AudioContext.
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });
    if (gen !== this.generation) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    this.stream = stream;

    const micCtx = new AudioContext({ sampleRate: 48000 });
    this.micCtx = micCtx;
    // Critique : sans resume() après geste, aucun chunk n’est produit.
    if (micCtx.state === "suspended") {
      await micCtx.resume();
    }
    handlers.onDebug?.(
      `Micro OK · AudioContext ${micCtx.state} · ${micCtx.sampleRate} Hz`,
    );

    const source = micCtx.createMediaStreamSource(stream);
    const processor = micCtx.createScriptProcessor(4096, 1, 1);
    this.processor = processor;

    // Pendant la lecture : micro quasi-muet sauf vraie interruption.
    // Après lecture : court silence pour ne pas renvoyer la traîne du HP.
    // Hors lecture : tout part — Gemini Live fait le VAD serveur.
    processor.onaudioprocess = (event) => {
      if (gen !== this.generation) return;
      if (!this.active || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      if (this.ws.bufferedAmount > MAX_WS_BUFFERED_BYTES) {
        handlers.onDebug?.("Audio Live ralenti : file réseau saturée");
        return;
      }
      const input = event.inputBuffer.getChannelData(0);
      const peak = peakLevel(input);
      handlers.onLevel?.(peak);

      const playing = this.player.isPlaying() || this.assistantSpeaking;
      if (playing) {
        // N'apprendre le bruit ambiant QUE hors écho (pics bas).
        if (peak < 0.04) {
          this.noiseFloor = this.noiseFloor * 0.9 + peak * 0.1;
        }
        const bargeInThreshold = Math.max(BARGE_IN_MIN_PEAK, this.noiseFloor * 4);
        if (peak < bargeInThreshold) {
          this.echoFramesSkipped += 1;
          if (this.echoFramesSkipped % 80 === 0) {
            handlers.onDebug?.(
              `Écho filtré ×${this.echoFramesSkipped} (seuil ${bargeInThreshold.toFixed(3)})`,
            );
          }
          return;
        }
        handlers.onDebug?.(`Barge-in ${peak.toFixed(3)} ≥ ${bargeInThreshold.toFixed(3)}`);
      } else if (performance.now() < this.muteUntil) {
        return;
      } else {
        this.noiseFloor = this.noiseFloor * 0.95 + Math.min(peak, 0.05) * 0.05;
      }

      const pcm = downsampleTo16k(input, micCtx.sampleRate);
      if (!pcm.length) return;
      const data = floatToPcm16Base64(pcm);
      this.ws.send(
        JSON.stringify({
          type: "audio",
          mime: "audio/pcm;rate=16000",
          data,
        }),
      );
      this.chunksSent += 1;
      if (this.chunksSent === 1 || this.chunksSent % 40 === 0) {
        handlers.onDebug?.(
          `Audio envoyé ×${this.chunksSent} (niveau ${Math.round(peak * 100)} %)`,
        );
      }
    };

    const mute = micCtx.createGain();
    mute.gain.value = 0;
    source.connect(processor);
    processor.connect(mute);
    mute.connect(micCtx.destination);
  }

  /** Saisie de la personne, transmise telle quelle : l'API la traite comme une parole ordinaire. */
  sendText(text: string) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: "text", text }));
  }

  /**
   * Dossier ouvert pendant la conversation (contrat C6). Le navigateur ne
   * rédige plus de consigne « [SYSTÈME] » : il signale l'événement et sa
   * référence, l'API valide la référence et compose elle-même la confirmation
   * qu'Ayem prononce. Retourne false si rien n'a été envoyé.
   */
  sendHandoffOpened(reference: string): boolean {
    const ref = handoffReference(reference);
    if (!ref || !this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify({ type: "handoff_opened", reference: ref }));
    return true;
  }

  async stop() {
    this.generation += 1;
    this.active = false;
    this.assistantSpeaking = false;
    this.pendingTurnComplete = false;
    this.muteUntil = 0;
    try {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: "end" }));
      }
    } catch {
      /* ignore */
    }
    try {
      this.ws?.close();
    } catch {
      /* ignore */
    }
    this.ws = null;

    try {
      this.processor?.disconnect();
    } catch {
      /* ignore */
    }
    this.processor = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.micCtx) {
      try {
        await this.micCtx.close();
      } catch {
        /* ignore */
      }
      this.micCtx = null;
    }
    await this.player.dispose();
    this.player = new PcmPlayer();
  }
}

export function getLiveWsOrigin(): string {
  return moovWsOrigin();
}
