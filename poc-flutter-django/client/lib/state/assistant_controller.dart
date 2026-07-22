import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:moov_assist/services/api_service.dart';
import 'package:moov_assist/services/audio_player_service.dart';
import 'package:moov_assist/services/live_voice_service.dart';
import 'package:moov_assist/services/voice_service.dart';
import 'package:moov_assist/widgets/assistant_orb.dart';

class ChatTurn {
  ChatTurn({required this.role, required this.text, required this.mode});

  final String role; // user | assistant
  final String text;
  final String mode; // voice | text | live
}

class AssistantController extends ChangeNotifier {
  AssistantController({
    ApiService? api,
    VoiceService? voice,
    AudioPlayerService? audioPlayer,
  })  : _api = api ?? ApiService(),
        _voice = voice ?? VoiceService(),
        _audio = audioPlayer ?? AudioPlayerService();

  final ApiService _api;
  final VoiceService _voice;
  final AudioPlayerService _audio;
  LiveVoiceService? _live;

  OrbState orbState = OrbState.idle;
  double audioLevel = 0;
  String language = 'fr';
  String? sessionId;
  bool textMode = false;
  bool backendOnline = false;
  bool busy = false;
  bool liveActive = false;
  String voiceMode = 'turn'; // live | turn
  String statusLabel = 'Touchez la bulle pour parler';
  String get apiBaseUrl => _api.baseUrl;
  final List<ChatTurn> history = [];
  final StringBuffer _liveUserPartial = StringBuffer();
  final StringBuffer _liveAssistantPartial = StringBuffer();

  Future<void> bootstrap() async {
    // Live bidirectionnel par défaut si le backend l’annonce.
    // Forcer le mode tour : --dart-define=FORCE_TURN_VOICE=true
    const forceTurn = bool.fromEnvironment(
      'FORCE_TURN_VOICE',
      defaultValue: false,
    );
    const enableLive = bool.fromEnvironment(
      'ENABLE_LIVE_VOICE',
      defaultValue: true,
    );
    try {
      await _voice.init();
      await _voice.setLanguage(language);
    } catch (_) {
      // STT/TTS on-device peut échouer au 1er lancement macOS — l'UI reste utilisable.
    }
    try {
      await _audio.stop(); // initialise le contexte audio sans jouer
    } catch (_) {}
    try {
      final health = await _api.healthInfo();
      backendOnline = health.online;
      voiceMode = !forceTurn &&
              enableLive &&
              health.voiceMode == 'live'
          ? 'live'
          : 'turn';
    } catch (_) {
      backendOnline = false;
      voiceMode = 'turn';
    }
    statusLabel = _idleLabel();
    notifyListeners();

    // Conversation instantanée : ouvrir la session Live dès l’écran assistant.
    if (voiceMode == 'live' && !textMode && !liveActive) {
      await startLive();
    }
  }

  String _idleLabel() {
    if (language == 'en') {
      return liveActive
          ? 'Live conversation — tap to stop'
          : (voiceMode == 'live'
              ? 'Tap for live voice'
              : 'Tap the orb to speak');
    }
    return liveActive
        ? 'Conversation Live — touchez pour arrêter'
        : (voiceMode == 'live'
            ? 'Touchez pour la voix Live'
            : 'Touchez la bulle pour parler');
  }

  void setLanguage(String code) {
    language = code;
    _voice.setLanguage(code);
    if (code == 'fan' || code == 'mye') {
      statusLabel = language == 'en'
          ? 'Fang / Myene coming soon — using French'
          : 'Fang / Myene bientôt — réponses en français';
    }
    notifyListeners();
  }

  Future<void> toggleTextMode() async {
    textMode = !textMode;
    if (textMode) {
      // Sortie propre du mode vocal → texte.
      if (liveActive) await stopLive();
      await _audio.stop();
      await _voice.stopSpeaking();
      busy = false;
      orbState = OrbState.idle;
      audioLevel = 0;
      statusLabel =
          language == 'en' ? 'Type your question' : 'Écrivez votre question';
    } else {
      statusLabel = _idleLabel();
    }
    notifyListeners();
  }

  Future<void> onOrbTap() async {
    if (textMode) return;
    final micOk = await _voice.ensureMicPermission();
    if (!micOk) {
      statusLabel = language == 'en'
          ? 'Allow microphone in System Settings → Privacy'
          : 'Autorisez le micro : Réglages → Confidentialité → Microphone';
      notifyListeners();
      return;
    }
    if (voiceMode == 'live') {
      if (liveActive) {
        await stopLive();
      } else {
        await startLive();
      }
      return;
    }
    // 2ᵉ tap pendant l’écoute → envoi manuel immédiat.
    if (busy && _voice.isRecording) {
      await submitListening();
      return;
    }
    if (busy) return;
    await listenAndAskTurn();
  }

  /// Envoi manuel (bulle ou bouton) pendant l’enregistrement VAD.
  Future<void> submitListening() async {
    if (!_voice.isRecording) return;
    statusLabel = language == 'en' ? 'Sending…' : 'Envoi…';
    notifyListeners();
    await _voice.stopRecording();
  }

  Future<void> startLive() async {
    if (busy || liveActive) return;
    busy = true;
    liveActive = true;
    orbState = OrbState.listening;
    statusLabel = language == 'en' ? 'Live — listening…' : 'Live — j’écoute…';
    notifyListeners();

    _live ??= LiveVoiceService(wsBaseUrl: _api.wsOrigin);

    try {
      await _live!.start(
        language: language == 'en' ? 'en' : 'fr',
        onReady: () {
          backendOnline = true;
          statusLabel = language == 'en' ? 'Live connected' : 'Live connecté';
          notifyListeners();
        },
        onLevel: (l) {
          audioLevel = l;
          if (orbState != OrbState.speaking) {
            orbState = OrbState.listening;
          }
          notifyListeners();
        },
        onTranscript: (role, text) {
          if (text.trim().isEmpty) return;
          if (role == 'user') {
            _liveUserPartial.write(text);
          } else {
            _liveAssistantPartial.write(text);
          }
        },
        onTurnComplete: () {
          final user = _liveUserPartial.toString().trim();
          final assistant = _liveAssistantPartial.toString().trim();
          _liveUserPartial.clear();
          _liveAssistantPartial.clear();
          if (user.isNotEmpty) {
            history.add(ChatTurn(role: 'user', text: user, mode: 'live'));
          }
          if (assistant.isNotEmpty) {
            history.add(
              ChatTurn(role: 'assistant', text: assistant, mode: 'live'),
            );
          }
          orbState = OrbState.listening;
          statusLabel = _idleLabel();
          notifyListeners();
        },
        onAudio: (pcm, rate) {
          orbState = OrbState.speaking;
          statusLabel = language == 'en' ? 'Speaking…' : 'Je parle…';
          notifyListeners();
          unawaited(() async {
            try {
              await _audio.playPcm16le(
                pcm,
                sampleRate: rate,
                onLevel: (l) {
                  audioLevel = l;
                  notifyListeners();
                },
              );
            } catch (_) {}
          }());
        },
        onInterrupted: () {
          unawaited(_audio.interrupt());
          orbState = OrbState.listening;
          statusLabel = language == 'en'
              ? 'Live — listening…'
              : 'Live — j’écoute…';
          notifyListeners();
        },
        onError: (msg) {
          statusLabel = msg;
          backendOnline = false;
          liveActive = false;
          voiceMode = 'turn';
          orbState = OrbState.idle;
          notifyListeners();
        },
      );
    } catch (_) {
      liveActive = false;
      statusLabel = language == 'en'
          ? 'Live unavailable — switching to turn mode'
          : 'Live indisponible — mode tour vocal';
      voiceMode = 'turn';
      orbState = OrbState.idle;
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  Future<void> stopLive() async {
    await _audio.interrupt();
    await _live?.stop();
    liveActive = false;
    orbState = OrbState.idle;
    audioLevel = 0;
    statusLabel = _idleLabel();
    notifyListeners();
  }

  Future<void> listenAndAskTurn() async {
    if (busy) return;
    busy = true;
    orbState = OrbState.listening;
    statusLabel = language == 'en'
        ? 'Listening… pause or tap to send'
        : 'J’écoute… pause ou touchez pour envoyer';
    audioLevel = 0.15;
    notifyListeners();

    try {
      // VAD auto (3 s de silence) + arrêt manuel (2ᵉ tap bulle / bouton Envoyer).
      final clip = await _voice.recordWithVad(
        config: const VadConfig(
          speechThreshold: 0.22,
          silenceDuration: Duration(seconds: 3),
          minSpeech: Duration(milliseconds: 350),
          noSpeechTimeout: Duration(seconds: 7),
          maxDuration: Duration(seconds: 20),
        ),
        onLevel: (l) {
          audioLevel = l;
          notifyListeners();
        },
      );
      if (clip == null || clip.bytes.isEmpty) {
        // Fallback STT on-device si le clip VAD est vide.
        statusLabel = language == 'en'
            ? 'Trying on-device recognition…'
            : 'Reconnaissance locale…';
        notifyListeners();
        final transcript = await _voice.listenOnce(
          language: language == 'en' ? 'en' : 'fr',
          onLevel: (l) {
            audioLevel = l;
            notifyListeners();
          },
        );
        if (transcript == null || transcript.isEmpty) {
          statusLabel = language == 'en'
              ? 'I didn’t catch that. Speak closer / louder.'
              : 'Je n’ai pas saisi. Parlez plus près / plus fort.';
          orbState = OrbState.idle;
          return;
        }
        await _send(transcript, inputMode: 'voice');
        return;
      }

      orbState = OrbState.thinking;
      statusLabel = language == 'en' ? 'Thinking…' : 'Je réfléchis…';
      notifyListeners();

      final res = await _api.voiceTurn(
        audioBytes: clip.bytes,
        filename: clip.filename,
        sessionId: sessionId,
        language: language,
      );
      sessionId = res.sessionId;
      backendOnline = true;
      await _handleVoiceResponse(res);
    } catch (_) {
      statusLabel = language == 'en'
          ? 'Voice unavailable. Try text mode.'
          : 'Voix indisponible. Passez en mode texte.';
      orbState = OrbState.idle;
    } finally {
      busy = false;
      audioLevel = 0;
      notifyListeners();
    }
  }

  Future<void> _handleVoiceResponse(ChatResponse res) async {
    if (res.transcript.isNotEmpty) {
      history.add(ChatTurn(role: 'user', text: res.transcript, mode: 'voice'));
    }

    var reply = res.reply.trim();
    if (reply.isEmpty) {
      reply = language == 'en'
          ? 'I didn’t catch that. Please try again, or switch to text mode.'
          : 'Je n’ai pas saisi. Réessayez, ou passez en mode texte.';
    }
    history.add(ChatTurn(role: 'assistant', text: reply, mode: 'voice'));

    orbState = OrbState.speaking;
    statusLabel = language == 'en' ? 'Speaking…' : 'Je parle…';
    notifyListeners();

    await _speakReply(reply, res.language, res.audioBase64);

    orbState = OrbState.idle;
    statusLabel = res.error == 'empty_transcript'
        ? (language == 'en'
            ? 'Speak closer, then pause or tap Send'
            : 'Parlez plus près, puis pause ou Envoyer')
        : _idleLabel();
  }

  Future<void> _speakReply(
    String reply,
    String lang,
    String audioBase64,
  ) async {
    if (audioBase64.isNotEmpty) {
      try {
        await _audio.playBase64Wav(
          audioBase64,
          onLevel: (l) {
            audioLevel = l;
            notifyListeners();
          },
        );
        return;
      } catch (_) {
        // fallback TTS OS ci-dessous
      }
    }
    if (reply.isEmpty) return;
    try {
      await _voice.speak(
        reply,
        language: lang,
        onLevel: (l) {
          audioLevel = l;
          notifyListeners();
        },
      );
    } catch (_) {}
  }

  Future<void> sendText(String text) async {
    if (busy || text.trim().isEmpty) return;
    if (liveActive) {
      await _live?.sendText(text.trim());
      history.add(ChatTurn(role: 'user', text: text.trim(), mode: 'live'));
      notifyListeners();
      return;
    }
    busy = true;
    notifyListeners();
    try {
      await _send(text.trim(), inputMode: 'text');
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  Future<void> _send(String text, {required String inputMode}) async {
    final isText = inputMode == 'text' || textMode;
    history.add(ChatTurn(role: 'user', text: text, mode: inputMode));
    orbState = OrbState.thinking;
    statusLabel = language == 'en' ? 'Thinking…' : 'Je réfléchis…';
    audioLevel = isText ? 0 : 0.15;
    notifyListeners();

    try {
      final res = await _api.chat(
        message: text,
        sessionId: sessionId,
        language: language,
        inputMode: isText ? 'text' : inputMode,
        // Mode écrit = text-to-text pur (pas d’appel TTS).
        withAudio: !isText,
      );
      sessionId = res.sessionId;
      history.add(
        ChatTurn(
          role: 'assistant',
          text: res.reply,
          mode: isText ? 'text' : 'voice',
        ),
      );
      backendOnline = true;

      if (isText) {
        orbState = OrbState.idle;
        statusLabel =
            language == 'en' ? 'Type your question' : 'Écrivez votre question';
        notifyListeners();
        return;
      }

      orbState = OrbState.speaking;
      statusLabel = language == 'en' ? 'Speaking…' : 'Je parle…';
      notifyListeners();

      await _speakReply(res.reply, res.language, res.audioBase64);

      orbState = OrbState.idle;
      statusLabel = _idleLabel();
    } catch (_) {
      backendOnline = false;
      final url = _api.baseUrl;
      final fallback = language == 'en'
          ? 'Can’t reach Moov Assist at $url. Put iPhone + Mac on the same Wi‑Fi (not cellular), keep uvicorn on 0.0.0.0:8010, then rebuild with --dart-define=API_BASE_URL=http://MAC_LAN_IP:8010/api'
          : 'Impossible de joindre Moov Assist ($url). Mettez iPhone + Mac sur le même Wi‑Fi (pas la 5G seule), uvicorn sur 0.0.0.0:8010, puis relancez avec --dart-define=API_BASE_URL=http://IP_DU_MAC:8010/api';
      history.add(ChatTurn(role: 'assistant', text: fallback, mode: 'text'));
      orbState = OrbState.idle;
      statusLabel = language == 'en' ? 'Server offline' : 'Serveur hors ligne';
    }
  }

  @override
  void dispose() {
    _live?.dispose();
    _audio.dispose();
    _voice.dispose();
    super.dispose();
  }
}
