import 'dart:convert';

import 'package:http/http.dart' as http;

class ChatResponse {
  ChatResponse({
    required this.sessionId,
    required this.language,
    required this.reply,
    required this.sources,
    required this.inputMode,
    this.vernacularNote,
    this.estimatedDurationMs = 2000,
    this.audioBase64 = '',
    this.audioMime = '',
    this.ttsEngine = '',
    this.llmProvider = '',
    this.engine = '',
    this.transcript = '',
    this.error = '',
  });

  final String sessionId;
  final String language;
  final String reply;
  final List<Map<String, dynamic>> sources;
  final String inputMode;
  final String? vernacularNote;
  final int estimatedDurationMs;
  final String audioBase64;
  final String audioMime;
  final String ttsEngine;
  final String llmProvider;
  final String engine;
  final String transcript;
  final String error;

  factory ChatResponse.fromJson(Map<String, dynamic> json) {
    return ChatResponse(
      sessionId: json['session_id'] as String? ?? '',
      language: json['language'] as String? ?? 'fr',
      reply: json['reply'] as String? ?? '',
      sources: ((json['sources'] as List?) ?? [])
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .toList(),
      inputMode: json['input_mode'] as String? ?? 'voice',
      vernacularNote: json['vernacular_note'] as String?,
      audioBase64: json['audio_base64'] as String? ?? '',
      audioMime: json['audio_mime'] as String? ?? '',
      ttsEngine: json['tts_engine'] as String? ?? '',
      llmProvider: json['llm_provider'] as String? ?? '',
      engine: json['engine'] as String? ?? '',
      transcript: json['transcript'] as String? ?? '',
      error: json['error'] as String? ?? '',
    );
  }
}

class HealthInfo {
  HealthInfo({
    required this.online,
    this.voiceMode = 'turn',
    this.llmProviders = const [],
  });

  final bool online;
  final String voiceMode;
  final List<String> llmProviders;
}

class ApiService {
  ApiService({String? baseUrl})
      : baseUrl = baseUrl ??
            const String.fromEnvironment(
              'API_BASE_URL',
              // 8010 par défaut : le 8000 est souvent pris par Docker
              defaultValue: 'http://127.0.0.1:8010/api',
            );

  final String baseUrl;

  String get origin {
    final uri = Uri.parse(baseUrl);
    final port = uri.hasPort ? ':${uri.port}' : '';
    return '${uri.scheme}://${uri.host}$port';
  }

  String get wsOrigin {
    final uri = Uri.parse(origin);
    final scheme = uri.scheme == 'https' ? 'wss' : 'ws';
    final port = uri.hasPort ? ':${uri.port}' : '';
    return '$scheme://${uri.host}$port';
  }

  Future<HealthInfo> healthInfo() async {
    try {
      final res = await http.get(Uri.parse('$baseUrl/health/')).timeout(
            const Duration(seconds: 4),
          );
      if (res.statusCode != 200) {
        return HealthInfo(online: false);
      }
      final body = jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
      return HealthInfo(
        online: true,
        voiceMode: body['voice_mode'] as String? ?? 'turn',
        llmProviders: ((body['llm_providers'] as List?) ?? [])
            .map((e) => '$e')
            .toList(),
      );
    } catch (_) {
      return HealthInfo(online: false);
    }
  }

  Future<bool> health() async => (await healthInfo()).online;

  Future<ChatResponse> chat({
    required String message,
    String? sessionId,
    String language = 'fr',
    String inputMode = 'voice',
    bool withAudio = true,
  }) async {
    final res = await http
        .post(
          Uri.parse('$baseUrl/chat/'),
          headers: {'Content-Type': 'application/json'},
          body: jsonEncode({
            'message': message,
            'session_id': sessionId,
            'language': language,
            'input_mode': inputMode,
          }),
        )
        .timeout(const Duration(seconds: 45));

    if (res.statusCode >= 400) {
      throw Exception('Erreur API chat (${res.statusCode})');
    }

    var chat = ChatResponse.fromJson(
      jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>,
    );

    // Mode texte : réponse écrite uniquement (pas de TTS).
    if (!withAudio || inputMode == 'text') {
      return chat;
    }

    // TTS génératif (Gemini natif) — pas le moteur OS basique
    try {
      final tts = await http
          .post(
            Uri.parse('$baseUrl/tts/'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'text': chat.reply,
              'language': chat.language,
              'return_audio': true,
            }),
          )
          .timeout(const Duration(seconds: 60));
      if (tts.statusCode == 200) {
        final body = jsonDecode(utf8.decode(tts.bodyBytes)) as Map<String, dynamic>;
        chat = ChatResponse(
          sessionId: chat.sessionId,
          language: chat.language,
          reply: chat.reply,
          sources: chat.sources,
          inputMode: chat.inputMode,
          vernacularNote: chat.vernacularNote,
          estimatedDurationMs: body['estimated_duration_ms'] as int? ?? 2000,
          audioBase64: body['audio_base64'] as String? ?? '',
          audioMime: body['audio_mime'] as String? ?? '',
          ttsEngine: body['engine'] as String? ?? '',
          llmProvider: chat.llmProvider,
          engine: chat.engine,
          transcript: chat.transcript,
        );
      }
    } catch (_) {}

    return chat;
  }

  Future<ChatResponse> voiceTurn({
    required List<int> audioBytes,
    required String filename,
    String? sessionId,
    String language = 'fr',
  }) async {
    final req = http.MultipartRequest('POST', Uri.parse('$baseUrl/voice/turn/'));
    req.fields['language'] = language;
    if (sessionId != null && sessionId.isNotEmpty) {
      req.fields['session_id'] = sessionId;
    }
    req.files.add(
      http.MultipartFile.fromBytes('audio', audioBytes, filename: filename),
    );
    final streamed = await req.send().timeout(const Duration(seconds: 90));
    final res = await http.Response.fromStream(streamed);
    if (res.statusCode >= 400) {
      throw Exception('Erreur voice turn (${res.statusCode})');
    }
    return ChatResponse.fromJson(
      jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>,
    );
  }
}
