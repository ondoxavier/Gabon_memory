import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:audioplayers/audioplayers.dart';

/// Lecture WAV / PCM (réponses audio génératives) — file interruptible pour Live.
class AudioPlayerService {
  AudioPlayer? _player;
  bool _ready = false;
  Future<void> _queue = Future<void>.value();
  int _generation = 0;
  final BytesBuilder _pcmBuffer = BytesBuilder(copy: false);
  int _pcmSampleRate = 24000;
  Timer? _pcmFlushTimer;
  void Function(double level)? _levelCb;

  Future<AudioPlayer> _ensurePlayer() async {
    if (_player != null && _ready) return _player!;
    final player = _player ?? AudioPlayer();
    _player = player;
    try {
      // playAndRecord = micro + haut-parleur simultanés (conversation Live).
      await AudioPlayer.global.setAudioContext(
        AudioContext(
          iOS: AudioContextIOS(
            category: AVAudioSessionCategory.playAndRecord,
            options: const {
              AVAudioSessionOptions.defaultToSpeaker,
              AVAudioSessionOptions.allowBluetooth,
              AVAudioSessionOptions.mixWithOthers,
            },
          ),
          android: const AudioContextAndroid(
            isSpeakerphoneOn: true,
            stayAwake: true,
            contentType: AndroidContentType.speech,
            usageType: AndroidUsageType.assistanceSonification,
            audioFocus: AndroidAudioFocus.gainTransientMayDuck,
          ),
        ),
      );
      await player.setReleaseMode(ReleaseMode.stop);
      await player.setVolume(1.0);
      _ready = true;
    } catch (_) {
      _ready = true;
    }
    return player;
  }

  /// Coupe immédiatement la lecture et vide la file (barge-in).
  Future<void> interrupt() async {
    _generation++;
    _pcmFlushTimer?.cancel();
    _pcmFlushTimer = null;
    _pcmBuffer.clear();
    _queue = Future<void>.value();
    _levelCb?.call(0);
    try {
      await _player?.stop();
    } catch (_) {}
  }

  Future<void> playWavBytes(
    Uint8List bytes, {
    void Function(double level)? onLevel,
  }) {
    if (bytes.isEmpty) return Future<void>.value();
    final gen = _generation;
    _levelCb = onLevel;
    _queue = _queue.then((_) async {
      if (gen != _generation) return;
      await _playOnce(bytes, onLevel: onLevel, generation: gen);
    });
    return _queue;
  }

  Future<void> _playOnce(
    Uint8List bytes, {
    void Function(double level)? onLevel,
    required int generation,
  }) async {
    if (generation != _generation) return;
    final player = await _ensurePlayer();
    if (generation != _generation) return;
    await player.stop();

    var tick = 0;
    final timer = Timer.periodic(const Duration(milliseconds: 70), (_) {
      if (generation != _generation) return;
      tick++;
      final wave = (0.4 + 0.5 * ((tick % 8) / 8)).clamp(0.2, 1.0);
      onLevel?.call(wave.toDouble());
    });

    final done = Completer<void>();
    late final StreamSubscription sub;
    sub = player.onPlayerComplete.listen((_) {
      if (!done.isCompleted) done.complete();
    });

    try {
      if (generation != _generation) return;
      await player.play(BytesSource(bytes, mimeType: 'audio/wav'));
      await done.future.timeout(
        Duration(milliseconds: (bytes.length / 48).clamp(800, 45000).toInt()),
        onTimeout: () {},
      );
    } catch (_) {
      rethrow;
    } finally {
      await sub.cancel();
      timer.cancel();
      if (generation == _generation) onLevel?.call(0);
    }
  }

  Future<void> playBase64Wav(
    String b64, {
    void Function(double level)? onLevel,
  }) async {
    if (b64.isEmpty) return;
    await playWavBytes(base64Decode(b64), onLevel: onLevel);
  }

  /// Agrège les petits chunks PCM Live (~80 ms) pour une lecture plus fluide.
  Future<void> playPcm16le(
    Uint8List pcm, {
    int sampleRate = 24000,
    void Function(double level)? onLevel,
  }) async {
    if (pcm.isEmpty) return;
    _pcmSampleRate = sampleRate;
    _levelCb = onLevel;
    _pcmBuffer.add(pcm);

    final minBytes = (sampleRate * 2 * 0.08).round(); // ~80 ms
    if (_pcmBuffer.length >= minBytes) {
      _pcmFlushTimer?.cancel();
      await _flushPcm(onLevel: onLevel);
      return;
    }

    _pcmFlushTimer?.cancel();
    _pcmFlushTimer = Timer(const Duration(milliseconds: 45), () {
      unawaited(_flushPcm(onLevel: onLevel));
    });
  }

  Future<void> _flushPcm({void Function(double level)? onLevel}) async {
    if (_pcmBuffer.isEmpty) return;
    final pcm = Uint8List.fromList(_pcmBuffer.takeBytes());
    final wav = _pcmToWav(pcm, sampleRate: _pcmSampleRate);
    await playWavBytes(wav, onLevel: onLevel);
  }

  Future<void> stop() async {
    await interrupt();
  }

  void dispose() {
    _pcmFlushTimer?.cancel();
    _player?.dispose();
    _player = null;
  }

  Uint8List _pcmToWav(Uint8List pcm, {required int sampleRate}) {
    const channels = 1;
    const bitsPerSample = 16;
    final byteRate = sampleRate * channels * bitsPerSample ~/ 8;
    final blockAlign = channels * bitsPerSample ~/ 8;
    final dataLen = pcm.length;
    final buffer = BytesBuilder();

    void writeString(String s) => buffer.add(utf8.encode(s));
    void writeUint32(int v) {
      buffer.add([v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >> 24) & 0xff]);
    }

    void writeUint16(int v) {
      buffer.add([v & 0xff, (v >> 8) & 0xff]);
    }

    writeString('RIFF');
    writeUint32(36 + dataLen);
    writeString('WAVE');
    writeString('fmt ');
    writeUint32(16);
    writeUint16(1);
    writeUint16(channels);
    writeUint32(sampleRate);
    writeUint32(byteRate);
    writeUint16(blockAlign);
    writeUint16(bitsPerSample);
    writeString('data');
    writeUint32(dataLen);
    buffer.add(pcm);
    return buffer.toBytes();
  }
}
