import 'package:flutter/material.dart';

/// Logo officiel Moov Africa (wordmark + swoosh).
class MoovLogo extends StatelessWidget {
  const MoovLogo({
    super.key,
    this.height = 36,
    this.brightness = Brightness.light,
  });

  final double height;
  final Brightness brightness;

  static const assetPath = 'assets/brand/moov_africa_logo.png';

  @override
  Widget build(BuildContext context) {
    final logo = Image.asset(
      assetPath,
      height: height,
      fit: BoxFit.contain,
      filterQuality: FilterQuality.high,
    );

    if (brightness == Brightness.dark) {
      // Sur fond sombre : halo blanc léger pour lisibilité du wordmark bleu.
      return Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        decoration: BoxDecoration(
          color: Colors.white.withValues(alpha: 0.92),
          borderRadius: BorderRadius.circular(12),
        ),
        child: logo,
      );
    }

    return logo;
  }
}
