import 'dart:ui';

import 'package:flutter/material.dart';
import 'package:moov_assist/theme/moov_theme.dart';

enum GlassTone { dark, light, accent }

/// Panneau glassmorphisme Moov — flou + fill translucide + bord lumineux.
class GlassPanel extends StatelessWidget {
  const GlassPanel({
    super.key,
    required this.child,
    this.tone = GlassTone.light,
    this.blur = MoovGlass.blurMedium,
    this.borderRadius,
    this.padding,
    this.width,
    this.height,
    this.glow = false,
    this.onTap,
  });

  final Widget child;
  final GlassTone tone;
  final double blur;
  final BorderRadius? borderRadius;
  final EdgeInsetsGeometry? padding;
  final double? width;
  final double? height;
  final bool glow;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final radius =
        borderRadius ?? BorderRadius.circular(MoovGlass.radiusMd);

    final fill = switch (tone) {
      GlassTone.dark => MoovGlass.fillDark(0.12),
      GlassTone.light => MoovGlass.fillLight(0.52),
      GlassTone.accent => MoovColors.orange.withValues(alpha: 0.18),
    };

    final border = switch (tone) {
      GlassTone.dark => MoovGlass.borderDark(0.2),
      GlassTone.light => Colors.white.withValues(alpha: 0.65),
      GlassTone.accent => MoovGlass.borderOrange(0.45),
    };

    final shadows = glow
        ? MoovGlass.glowOrange()
        : (tone == GlassTone.light ? MoovGlass.softLift : const <BoxShadow>[]);

    // Ombre hors ClipRRect pour éviter artefacts / overflow paint.
    final content = Container(
      width: width,
      height: height,
      decoration: BoxDecoration(
        borderRadius: radius,
        boxShadow: shadows,
      ),
      child: ClipRRect(
        borderRadius: radius,
        child: BackdropFilter(
          filter: ImageFilter.blur(sigmaX: blur, sigmaY: blur),
          child: AnimatedContainer(
            duration: MoovMotion.fast,
            curve: MoovMotion.enter,
            padding: padding,
            decoration: BoxDecoration(
              borderRadius: radius,
              color: fill,
              border: Border.all(color: border, width: 1),
              gradient: LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: [
                  Colors.white.withValues(
                    alpha: tone == GlassTone.dark ? 0.16 : 0.42,
                  ),
                  fill,
                ],
              ),
            ),
            child: child,
          ),
        ),
      ),
    );

    if (onTap == null) return content;

    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: onTap,
        borderRadius: radius,
        splashColor: MoovColors.orange.withValues(alpha: 0.12),
        highlightColor: MoovColors.orange.withValues(alpha: 0.06),
        child: content,
      ),
    );
  }
}

/// Pastille / chip glass pour status & langue.
class GlassChip extends StatelessWidget {
  const GlassChip({
    super.key,
    required this.child,
    this.tone = GlassTone.light,
    this.padding =
        const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
    this.onTap,
  });

  final Widget child;
  final GlassTone tone;
  final EdgeInsetsGeometry padding;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return GlassPanel(
      tone: tone,
      blur: MoovGlass.blurLight,
      borderRadius: BorderRadius.circular(MoovGlass.radiusSm),
      padding: padding,
      onTap: onTap,
      child: child,
    );
  }
}
