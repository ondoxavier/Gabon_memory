import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:moov_assist/theme/moov_theme.dart';

/// Atmosphère animée Moov — blobs orange / teal / navy pour ancrer le glass.
class AmbientBackdrop extends StatefulWidget {
  const AmbientBackdrop({
    super.key,
    required this.variant,
    this.child,
  });

  final AmbientVariant variant;
  final Widget? child;

  @override
  State<AmbientBackdrop> createState() => _AmbientBackdropState();
}

enum AmbientVariant { welcome, assistant }

class _AmbientBackdropState extends State<AmbientBackdrop>
    with SingleTickerProviderStateMixin {
  late final AnimationController _drift;

  @override
  void initState() {
    super.initState();
    _drift = AnimationController(
      vsync: this,
      duration: const Duration(seconds: 18),
    )..repeat();
  }

  @override
  void dispose() {
    _drift.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final colors = widget.variant == AmbientVariant.welcome
        ? MoovColors.welcomeGradient
        : MoovColors.assistantGradient;

    return AnimatedBuilder(
      animation: _drift,
      builder: (context, _) {
        final t = _drift.value * math.pi * 2;
        return Stack(
          fit: StackFit.expand,
          children: [
            DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                  colors: colors,
                  stops: widget.variant == AmbientVariant.welcome
                      ? const [0, 0.32, 0.7, 1]
                      : const [0, 0.45, 1],
                ),
              ),
            ),
            ..._blobs(t),
            if (widget.child != null) widget.child!,
          ],
        );
      },
    );
  }

  List<Widget> _blobs(double t) {
    if (widget.variant == AmbientVariant.welcome) {
      return [
        _blob(
          alignment: Alignment(
            -0.85 + 0.08 * math.sin(t),
            -0.75 + 0.06 * math.cos(t * 0.8),
          ),
          size: 280,
          color: MoovColors.orange.withValues(alpha: 0.22),
        ),
        _blob(
          alignment: Alignment(
            0.9 + 0.05 * math.cos(t * 0.7),
            0.55 + 0.08 * math.sin(t * 0.9),
          ),
          size: 240,
          color: MoovColors.teal.withValues(alpha: 0.14),
        ),
        _blob(
          alignment: Alignment(
            -0.2 + 0.1 * math.sin(t * 0.5),
            0.85,
          ),
          size: 200,
          color: MoovColors.blue.withValues(alpha: 0.18),
        ),
      ];
    }

    return [
      _blob(
        alignment: Alignment(
          -0.7 + 0.06 * math.sin(t),
          -0.55 + 0.04 * math.cos(t),
        ),
        size: 220,
        color: MoovColors.orange.withValues(alpha: 0.12),
      ),
      _blob(
        alignment: Alignment(
          0.75 + 0.05 * math.cos(t * 0.8),
          -0.2 + 0.06 * math.sin(t * 0.6),
        ),
        size: 200,
        color: MoovColors.teal.withValues(alpha: 0.1),
      ),
      _blob(
        alignment: Alignment(
          0.1 + 0.08 * math.sin(t * 0.4),
          0.9,
        ),
        size: 260,
        color: MoovColors.blue.withValues(alpha: 0.1),
      ),
    ];
  }

  Widget _blob({
    required Alignment alignment,
    required double size,
    required Color color,
  }) {
    return Align(
      alignment: alignment,
      child: IgnorePointer(
        child: Container(
          width: size,
          height: size,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            gradient: RadialGradient(
              colors: [color, color.withValues(alpha: 0)],
            ),
          ),
        ),
      ),
    );
  }
}
