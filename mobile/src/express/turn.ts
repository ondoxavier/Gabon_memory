import { api, type ApiResult } from "../lib/api";

/** Réponse d'Ayem à un tour (voix ou texte), telle que la renvoie le web (`browserReply`). */
export type ExpressReply = {
  message: string;
  spoken?: string;
  transcript?: string;
  conversationId?: string;
  language?: string;
  detectedLanguage?: string;
  audio_base64?: string;
  pendingAction?: Record<string, unknown> | null;
  persona?: unknown;
};

/** Phrase dite : même tour vocal que le site (Whisper, Ayem, voix ou fichier enregistré). */
export function voiceTurn(wavBase64: string, conversationId?: string): Promise<ApiResult<ExpressReply>> {
  return api.post<ExpressReply>(
    "/api/voice",
    { audio_base64: wavBase64, audio_mime: "audio/wav", language: "fr", includeAudio: true, ...(conversationId ? { conversationId } : {}) },
    45_000,
  );
}

/** Phrase écrite (clavier de la fenêtre, raccourci « Mon solde »). */
export function textTurn(message: string, conversationId?: string): Promise<ApiResult<ExpressReply>> {
  return api.post<ExpressReply>("/api/chat", { message, conversationId, language: "auto", includeAudio: true }, 45_000);
}
