import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:record/record.dart';

/// Demande explicite micro (+ speech) pour que TCC Apple affiche la popup.
class MicPermission {
  static Future<bool> ensure() async {
    // iOS / Android : permission_handler (macros Podfile PERMISSION_MICROPHONE=1)
    if (!kIsWeb && (Platform.isIOS || Platform.isAndroid)) {
      try {
        var mic = await Permission.microphone.status;
        if (mic.isDenied || mic.isRestricted) {
          mic = await Permission.microphone.request();
        }
        if (mic.isPermanentlyDenied) {
          await openAppSettings();
          return false;
        }
        try {
          var speech = await Permission.speech.status;
          if (speech.isDenied) {
            await Permission.speech.request();
          }
        } catch (_) {}
        if (mic.isGranted) return true;
      } catch (_) {
        // continue vers record
      }
    }

    // macOS / desktop : entitlement audio-input + record déclenche TCC
    final recorder = AudioRecorder();
    try {
      return await recorder.hasPermission();
    } finally {
      await recorder.dispose();
    }
  }
}
