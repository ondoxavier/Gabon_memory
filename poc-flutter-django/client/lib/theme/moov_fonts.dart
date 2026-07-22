import 'package:flutter/material.dart';

/// Typo Moov — Outfit bundlée (pas de fetch réseau / sandbox macOS).
class MoovFonts {
  static const family = 'Outfit';

  static TextStyle outfit({
    double? fontSize,
    FontWeight? fontWeight,
    Color? color,
    double? height,
    double? letterSpacing,
  }) {
    return TextStyle(
      fontFamily: family,
      fontSize: fontSize,
      fontWeight: fontWeight,
      color: color,
      height: height,
      letterSpacing: letterSpacing,
    );
  }

  static TextTheme outfitTextTheme(TextTheme base) {
    return base.apply(fontFamily: family);
  }
}
