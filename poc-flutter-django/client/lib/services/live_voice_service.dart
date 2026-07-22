import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:moov_assist/services/mic_permission.dart';
import 'package:record/record.dart';
import 'package:web_socket_channel/web_socket_channel.dart';

typedef LiveTranscriptCallback = void Function(String role, String text);
typedef LiveLevelCallback = void Function(double level);
typedef LiveAudioCallback = void Function(Uint8List pcm, int sampleRate);

/// Session Gemini Live via proxy backend `/ws/live` (audio bidirectionnel).
class LiveVoiceService {
  LiveVoiceService({required this.wsBaseUrl});

  /// ex: ws://127.0.0.1:8010
  final String wsBaseUrl;

  final AudioRecorder _recorder = AudioRecorder();
  WebSocketChannel? _channel;
  StreamSubscription? _wsSub;
  StreamSubscription? _micSub;
  bool _active = false;
  bool _assistantSpeaking = false;

  bool get isActive => _active;

  Future<void> start({
    required String language,
    required LiveAudioCallback onAudio,
    LiveTranscriptCallback? onTranscript,
    LiveLevelCallback? onLevel,
    void Function(String message)? onError,
    void Function()? onReady,
    void Function()? onTurnComplete,
    void Function()? onInterrupted,
  }) async {
    await stop();
    final uri = Uri.parse('$wsBaseUrl/ws/live?language=$language');
    final channel = WebSocketChannel.connect(uri);
    _channel = channel;
    _active = true;
    _assistantSpeaking = false;

    final ready = Completer<void>();
    _wsSub = channel.stream.listen(
      (event) {
        if (event is! String) return;
        Map<String, dynamic> msg;
        try {
          msg = jsonDecode(event) as Map<String, dynamic>;
        } catch (_) {
          return;
        }
        final type = msg['type'] as String? ?? '';
        if (type == 'ready' || type == 'setup_complete') {
          if (!ready.isCompleted) ready.complete();
          onReady?.call();
          return;
        }
        if (type == 'audio') {
          final b64 = msg['data'] as String? ?? '';
          if (b64.isEmpty) return;
          final pcm = base64Decode(b64);
          var rate = 24000;
          final mime = msg['mime'] as String? ?? '';
          final m = RegExp(r'rate=(\d+)').firstMatch(mime);
          if (m != null) rate = int.tryParse(m.group(1)!) ?? 24000;
          _assistantSpeaking = true;
          // Ne pas await : sinon barge-in / interrupted restent bloqués.
          onAudio(Uint8List.fromList(pcm), rate);
          return;
        }
        if (type == 'interrupted') {
          _assistantSpeaking = false;
          onInterrupted?.call();
          return;
        }
        if (type == 'transcript') {
          onTranscript?.call(
            msg['role'] as String? ?? 'assistant',
            msg['text'] as String? ?? '',
          );
          return;
        }
        if (type == 'turn_complete') {
          _assistantSpeaking = false;
          onTurnComplete?.call();
          return;
        }
        if (type == 'error') {
          onError?.call(msg['message'] as String? ?? 'Live error');
        }
      },
      onError: (e) => onError?.call('$e'),
      onDone: () {
        _active = false;
      },
    );

    channel.sink.add(jsonEncode({'type': 'start', 'language': language}));

    try {
      await ready.future.timeout(const Duration(seconds: 12));
    } catch (_) {
      onError?.call('Connexion Live timeout');
      await stop();
      return;
    }

    final hasPerm = await MicPermission.ensure();
    if (!hasPerm) {
      onError?.call('Micro non autorisé — activez-le dans Confidentialité');
      await stop();
      return;
    }

    final stream = await _recorder.startStream(
      const RecordConfig(
        encoder: AudioEncoder.pcm16bits,
        sampleRate: 16000,
        numChannels: 1,
        autoGain: true,
        echoCancel: true,
        noiseSuppress: true,
      ),
    );

    // Seuil plus haut pendant que l’assistant parle → moins d’écho / auto-trigger.
    const gateIdle = 0.055;
    const gateSpeaking = 0.14;
    _micSub = stream.listen((chunk) {
      if (!_active || _channel == null) return;
      var peak = 0.0;
      if (chunk.isNotEmpty) {
        var peakI = 0;
        for (var i = 0; i + 1 < chunk.length; i += 2) {
          final sample = chunk[i] | (chunk[i + 1] << 8);
          final signed = sample > 32767 ? sample - 65536 : sample;
          final a = signed.abs();
          if (a > peakI) peakI = a;
        }
        peak = (peakI / 32768).clamp(0.0, 1.0);
      }
      final gate = _assistantSpeaking ? gateSpeaking : gateIdle;
      onLevel?.call(peak >= gate ? peak : peak * 0.15);

      // Toujours envoyer si au-dessus du seuil (nécessaire pour barge-in Gemini).
      if (peak < gate) return;

      _channel!.sink.add(
        jsonEncode({
          'type': 'audio',
          'mime': 'audio/pcm;rate=16000',
          'data': base64Encode(chunk),
        }),
      );
    });
  }

  Future<void> sendText(String text) async {
    _channel?.sink.add(jsonEncode({'type': 'text', 'text': text}));
  }

  Future<void> stop() async {
    _active = false;
    _assistantSpeaking = false;
    await _micSub?.cancel();
    _micSub = null;
    if (await _recorder.isRecording()) {
      await _recorder.stop();
    }
    try {
      _channel?.sink.add(jsonEncode({'type': 'end'}));
    } catch (_) {}
    await _wsSub?.cancel();
    _wsSub = null;
    await _channel?.sink.close();
    _channel = null;
  }

  void dispose() {
    stop();
    _recorder.dispose();
  }
}
