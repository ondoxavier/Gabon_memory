import 'package:flutter/material.dart';
import 'package:moov_assist/theme/moov_fonts.dart';

/// Identité visuelle Moov Africa Gabon — logo officiel (orange + bleu royal).
class MoovColors {
  static const orange = Color(0xFFFF6A00);
  static const orangeDeep = Color(0xFFE85D04);
  static const amber = Color(0xFFFFB703);
  static const teal = Color(0xFF00C2A8);
  /// Bleu wordmark logo Moov Africa.
  static const blue = Color(0xFF0057B8);
  static const brandBlue = Color(0xFF0057B8);
  static const navy = Color(0xFF0B1F33);
  static const navySoft = Color(0xFF132A42);
  static const mist = Color(0xFFE8F1F8);
  static const ink = Color(0xFF0F1720);
  static const online = Color(0xFF22C55E);
  static const offline = Color(0xFFF59E0B);

  /// Fond welcome — soirée équatoriale Libreville + lueur orange Moov.
  static const welcomeGradient = [
    Color(0xFF061018),
    Color(0xFF0B1F33),
    Color(0xFF12324A),
    Color(0xFF1A3A2C),
  ];

  /// Fond assistant — brume claire + haleine teal/orange.
  static const assistantGradient = [
    Color(0xFFF5F9FC),
    Color(0xFFE8F1F8),
    Color(0xFFDCEAF4),
  ];
}

/// Tokens glassmorphisme Moov — flou, fills, bords, rayons.
class MoovGlass {
  static const blurLight = 14.0;
  static const blurMedium = 22.0;
  static const blurHeavy = 32.0;

  static const radiusSm = 14.0;
  static const radiusMd = 20.0;
  static const radiusLg = 28.0;
  static const radiusPill = 999.0;

  static Color fillDark([double a = 0.14]) =>
      Colors.white.withValues(alpha: a);
  static Color fillLight([double a = 0.55]) =>
      Colors.white.withValues(alpha: a);
  static Color fillNavy([double a = 0.22]) =>
      MoovColors.navy.withValues(alpha: a);

  static Color borderDark([double a = 0.22]) =>
      Colors.white.withValues(alpha: a);
  static Color borderLight([double a = 0.55]) =>
      Colors.white.withValues(alpha: a);
  static Color borderOrange([double a = 0.35]) =>
      MoovColors.orange.withValues(alpha: a);

  static List<BoxShadow> glowOrange({double intensity = 0.28}) => [
        BoxShadow(
          color: MoovColors.orange.withValues(alpha: intensity),
          blurRadius: 28,
          spreadRadius: -4,
          offset: const Offset(0, 10),
        ),
      ];

  static List<BoxShadow> softLift = [
    BoxShadow(
      color: MoovColors.navy.withValues(alpha: 0.08),
      blurRadius: 24,
      offset: const Offset(0, 12),
    ),
  ];
}

/// Courbes & durées partagées — thinking design (hiérarchie, pas de bruit).
class MoovMotion {
  static const Duration instant = Duration(milliseconds: 120);
  static const Duration fast = Duration(milliseconds: 220);
  static const Duration base = Duration(milliseconds: 380);
  static const Duration slow = Duration(milliseconds: 620);
  static const Duration reveal = Duration(milliseconds: 900);
  static const Duration route = Duration(milliseconds: 720);
  static const Duration breathe = Duration(milliseconds: 2400);
  static const Duration orbit = Duration(seconds: 14);

  static const Curve enter = Curves.easeOutCubic;
  static const Curve exit = Curves.easeInCubic;
  static const Curve softSpring = Curves.easeOutBack;
  static const Curve settle = Curves.easeInOutCubic;
}

class MoovTheme {
  static ThemeData light() {
    final base = ThemeData(
      useMaterial3: true,
      brightness: Brightness.light,
      fontFamily: MoovFonts.family,
      colorScheme: ColorScheme.fromSeed(
        seedColor: MoovColors.orange,
        primary: MoovColors.orange,
        secondary: MoovColors.blue,
        tertiary: MoovColors.teal,
        surface: MoovColors.mist,
        brightness: Brightness.light,
      ),
    );

    return base.copyWith(
      scaffoldBackgroundColor: MoovColors.mist,
      textTheme: MoovFonts.outfitTextTheme(base.textTheme).apply(
        bodyColor: MoovColors.ink,
        displayColor: MoovColors.ink,
      ),
      appBarTheme: AppBarTheme(
        backgroundColor: Colors.transparent,
        elevation: 0,
        scrolledUnderElevation: 0,
        foregroundColor: MoovColors.ink,
        titleTextStyle: MoovFonts.outfit(
          fontSize: 18,
          fontWeight: FontWeight.w600,
          color: MoovColors.ink,
        ),
      ),
      splashFactory: InkSparkle.splashFactory,
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: MoovColors.orange,
          foregroundColor: Colors.white,
          elevation: 0,
          padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 16),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(MoovGlass.radiusMd),
          ),
          textStyle: MoovFonts.outfit(fontWeight: FontWeight.w600, fontSize: 16),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: MoovColors.navy,
          side: const BorderSide(color: MoovColors.navy, width: 1.2),
          padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 14),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(MoovGlass.radiusMd),
          ),
        ),
      ),
      popupMenuTheme: PopupMenuThemeData(
        color: Colors.white.withValues(alpha: 0.92),
        elevation: 8,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(MoovGlass.radiusMd),
          side: BorderSide(color: MoovColors.navy.withValues(alpha: 0.08)),
        ),
        textStyle: MoovFonts.outfit(
          fontSize: 14,
          fontWeight: FontWeight.w500,
          color: MoovColors.navy,
        ),
      ),
      pageTransitionsTheme: const PageTransitionsTheme(
        builders: {
          TargetPlatform.android: FadeUpwardsPageTransitionsBuilder(),
          TargetPlatform.iOS: CupertinoPageTransitionsBuilder(),
          TargetPlatform.macOS: FadeUpwardsPageTransitionsBuilder(),
        },
      ),
    );
  }
}
