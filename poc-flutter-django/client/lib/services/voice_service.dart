import 'dart:async';
import 'dart:io';

import 'package:flutter_tts/flutter_tts.dart';
import 'package:moov_assist/services/mic_permission.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:record/record.dart';
import 'package:speech_to_text/speech_to_text.dart';

typedef LevelCallback = void Function(double level);

/// Paramètres VAD — silence → envoi, seuil → ignore bruit ambiant.
class VadConfig {
  const VadConfig({
    this.speechThreshold = 0.22,
    this.silenceDuration = const Duration(seconds: 3),
    this.minSpeech = const Duration(milliseconds: 350),
    this.noSpeechTimeout = const Duration(seconds: 7),
    this.maxDuration = const Duration(seconds: 15),
  });

  /// Niveau normalisé (0..1) au-dessus duquel on considère de la parole.
  final double speechThreshold;

  /// Silence continu après parole → auto-soumission.
  final Duration silenceDuration;

  /// Durée mini de parole avant qu’un silence puisse clôturer.
  final Duration minSpeech;

  /// Si aucune parole détectée, abandon (évite d’envoyer du bruit).
  final Duration noSpeechTimeout;

  /// Plafond de sécurité.
  final Duration maxDuration;
}

/// STT/TTS on-device (fallback) + enregistrement clip pour voice turn.
class VoiceService {
  final SpeechToText _stt = SpeechToText();
  final FlutterTts _tts = FlutterTts();
  final AudioRecorder _recorder = AudioRecorder();

  bool _sttReady = false;
  bool get isListening => _stt.isListening;
  bool get isRecording => _recording;
  /// true si le dernier arrêt vient d’un tap / bouton (pas du VAD silence).
  bool get stoppedManually => _manualStop;
  bool _recording = false;
  bool _manualStop = false;

  Future<void> init() async {
    // Ne pas toucher au micro / STT au boot — sinon crash TCC Apple.
    try {
      await _tts.setSpeechRate(0.48);
      await _tts.setVolume(1.0);
      await _tts.setPitch(1.0);
    } catch (_) {
      // TTS indisponible : le mode Live / texte reste possible.
    }
  }

  Future<bool> ensureMicPermission() => MicPermission.ensure();

  Future<void> _ensureStt() async {
    if (_sttReady) return;
    final ok = await ensureMicPermission();
    if (!ok) return;
    try {
      _sttReady = await _stt.initialize(
        onError: (e) {},
        onStatus: (_) {},
      );
    } catch (_) {
      _sttReady = false;
    }
  }

  Future<void> setLanguage(String code) async {
    final locale = switch (code) {
      'en' => 'en-US',
      'fan' || 'mye' => 'fr-FR',
      _ => 'fr-FR',
    };
    await _tts.setLanguage(locale);
  }

  Future<String?> listenOnce({
    required String language,
    LevelCallback? onLevel,
    Duration timeout = const Duration(seconds: 12),
  }) async {
    await _ensureStt();
    if (!_sttReady) return null;

    final localeId = language == 'en' ? 'en_US' : 'fr_FR';
    final completer = Completer<String?>();
    var last = '';

    await _stt.listen(
      onResult: (result) {
        last = result.recognizedWords;
        if (result.finalResult && !completer.isCompleted) {
          completer.complete(last.trim().isEmpty ? null : last.trim());
        }
      },
      onSoundLevelChange: (level) {
        final n = ((level + 2) / 12).clamp(0.0, 1.0);
        onLevel?.call(n);
      },
      listenOptions: SpeechListenOptions(
        localeId: localeId,
        listenMode: ListenMode.confirmation,
        partialResults: true,
        cancelOnError: true,
      ),
    );

    final result = await completer.future.timeout(
      timeout,
      onTimeout: () async {
        await _stt.stop();
        return last.trim().isEmpty ? null : last.trim();
      },
    );
    await _stt.stop();
    onLevel?.call(0);
    return result;
  }

  /// Enregistre un clip WAV (pour `/api/voice/turn/`) — durée fixe.
  Future<({List<int> bytes, String filename})?> recordClip({
    Duration maxDuration = const Duration(seconds: 12),
    LevelCallback? onLevel,
  }) async {
    return recordWithVad(
      onLevel: onLevel,
      config: VadConfig(
        maxDuration: maxDuration,
        silenceDuration: const Duration(milliseconds: 900),
        noSpeechTimeout: maxDuration,
      ),
    );
  }

  Future<({List<int> bytes, String filename})?> recordUntilStopped({
    LevelCallback? onLevel,
    VadConfig config = const VadConfig(),
  }) async {
    return recordWithVad(onLevel: onLevel, config: config);
  }

  /// Enregistre jusqu’à :
  /// - silence prolongé après parole (soumission auto),
  /// - tap manuel (`stopRecording`),
  /// - timeout sans parole / durée max.
  ///
  /// Les niveaux sous [VadConfig.speechThreshold] sont traités comme bruit
  /// (n’ouvrent pas / ne prolongent pas le tour).
  Future<({List<int> bytes, String filename})?> recordWithVad({
    LevelCallback? onLevel,
    VadConfig config = const VadConfig(),
  }) async {
    if (!await ensureMicPermission()) return null;

    final dir = await getTemporaryDirectory();
    final path = p.join(
      dir.path,
      'moov_clip_${DateTime.now().millisecondsSinceEpoch}.wav',
    );
    await _recorder.start(
      const RecordConfig(
        encoder: AudioEncoder.wav,
        sampleRate: 16000,
        numChannels: 1,
        autoGain: true,
        echoCancel: true,
        noiseSuppress: true,
      ),
      path: path,
    );
    _recording = true;
    _manualStop = false;

    final startedAt = DateTime.now();
    DateTime? lastSpeechAt;
    var speechMs = 0;
    var sawSpeech = false;

    while (_recording && !_manualStop) {
      await Future<void>.delayed(const Duration(milliseconds: 80));
      final now = DateTime.now();
      final elapsed = now.difference(startedAt);

      if (elapsed >= config.maxDuration) break;

      double level = 0;
      try {
        final a = await _recorder.getAmplitude();
        // current ~ -160..0 dBFS → 0..1
        level = ((a.current + 55) / 55).clamp(0.0, 1.0);
      } catch (_) {}

      final isSpeech = level >= config.speechThreshold;
      // UI : bruit sous seuil quasi invisible.
      onLevel?.call(isSpeech ? level : level * 0.12);

      if (isSpeech) {
        sawSpeech = true;
        lastSpeechAt = now;
        speechMs += 80;
      } else if (sawSpeech &&
          speechMs >= config.minSpeech.inMilliseconds &&
          lastSpeechAt != null &&
          now.difference(lastSpeechAt) >= config.silenceDuration) {
        // Silence après parole → soumission auto.
        break;
      } else if (!sawSpeech && elapsed >= config.noSpeechTimeout) {
        // Rien d’assez fort → abandon (évite d’envoyer du bruit).
        break;
      }
    }

    final wasManual = _manualStop;
    _recording = false;
    String? stopped;
    if (await _recorder.isRecording()) {
      stopped = await _recorder.stop();
    }
    onLevel?.call(0);

    final filePath = stopped ?? path;
    final file = File(filePath);
    if (!await file.exists()) return null;
    final bytes = await file.readAsBytes();
    if (bytes.isEmpty) return null;

    // Auto-VAD : exiger une parole minimale (évite les clips bruit).
    // Arrêt manuel (tap bulle / bouton) : on envoie dès qu’il y a un peu d’audio.
    final minBytes = wasManual ? 3200 : 8000; // ~0.1 s vs ~0.25 s @16k mono 16-bit
    if (!wasManual &&
        (!sawSpeech || speechMs < config.minSpeech.inMilliseconds)) {
      try {
        if (await file.exists()) await file.delete();
      } catch (_) {}
      return null;
    }
    if (bytes.length < minBytes) {
      try {
        if (await file.exists()) await file.delete();
      } catch (_) {}
      return null;
    }

    return (bytes: bytes, filename: p.basename(filePath));
  }

  /// Arrêt manuel → soumission immédiate (bulle ou bouton Envoyer).
  Future<void> stopRecording() async {
    _manualStop = true;
    _recording = false;
  }

  Future<void> stopListening() async {
    if (_stt.isListening) await _stt.stop();
  }

  Future<void> speak(
    String text, {
    required String language,
    LevelCallback? onLevel,
  }) async {
    await setLanguage(language);
    await stopSpeaking();

    var tick = 0;
    final timer = Timer.periodic(const Duration(milliseconds: 80), (_) {
      tick++;
      final wave = (0.45 + 0.45 * ((tick % 10) / 10) + (tick.isEven ? 0.1 : 0))
          .clamp(0.2, 1.0);
      onLevel?.call(wave.toDouble());
    });

    final done = Completer<void>();
    _tts.setCompletionHandler(() {
      if (!done.isCompleted) done.complete();
    });
    await _tts.speak(text);
    await done.future.timeout(
      Duration(milliseconds: (text.length * 70).clamp(1500, 20000)),
      onTimeout: () {},
    );
    timer.cancel();
    onLevel?.call(0);
  }

  Future<void> stopSpeaking() async {
    await _tts.stop();
  }

  void dispose() {
    _stt.stop();
    _tts.stop();
    _recorder.dispose();
  }
}
