import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:moov_assist/theme/moov_theme.dart';

enum OrbState { idle, listening, thinking, speaking }

/// Bulle Moov Assist — forme liquide morphante (pas un cercle figé).
class AssistantOrb extends StatefulWidget {
  const AssistantOrb({
    super.key,
    required this.state,
    required this.level,
    this.size = 220,
    this.onTap,
  });

  final OrbState state;
  final double level; // 0..1
  final double size;
  final VoidCallback? onTap;

  @override
  State<AssistantOrb> createState() => _AssistantOrbState();
}

class _AssistantOrbState extends State<AssistantOrb>
    with TickerProviderStateMixin {
  late final AnimationController _pulse;
  late final AnimationController _spin;
  late final AnimationController _morph;
  late final AnimationController _stateFlash;

  @override
  void initState() {
    super.initState();
    _pulse = AnimationController(vsync: this, duration: MoovMotion.breathe)
      ..repeat(reverse: true);
    _spin = AnimationController(vsync: this, duration: MoovMotion.orbit)
      ..repeat();
    _morph = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 4800),
    )..repeat();
    _stateFlash = AnimationController(
      vsync: this,
      duration: MoovMotion.base,
    )..value = 1;
  }

  @override
  void didUpdateWidget(covariant AssistantOrb oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.state != widget.state) {
      _stateFlash
        ..value = 0
        ..forward();
      _pulse.duration = switch (widget.state) {
        OrbState.listening => const Duration(milliseconds: 1400),
        OrbState.thinking => const Duration(milliseconds: 1100),
        OrbState.speaking => const Duration(milliseconds: 820),
        OrbState.idle => MoovMotion.breathe,
      };
      if (!_pulse.isAnimating) _pulse.repeat(reverse: true);
    }
  }

  @override
  void dispose() {
    _pulse.dispose();
    _spin.dispose();
    _morph.dispose();
    _stateFlash.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: widget.onTap,
      behavior: HitTestBehavior.opaque,
      child: AnimatedBuilder(
        animation: Listenable.merge([_pulse, _spin, _morph, _stateFlash]),
        builder: (context, _) {
          final breathe = 0.94 + 0.06 * _pulse.value;
          final audio = 1 + widget.level * 0.22;
          final scale = breathe * audio;
          final flash = Curves.easeOut.transform(_stateFlash.value);

          return SizedBox(
            width: widget.size,
            height: widget.size,
            child: Transform.scale(
              scale: scale,
              child: CustomPaint(
                size: Size.square(widget.size),
                painter: _BubblePainter(
                  state: widget.state,
                  level: widget.level,
                  phase: _pulse.value,
                  spin: _spin.value,
                  morph: _morph.value,
                  flash: flash,
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}

class _BubblePainter extends CustomPainter {
  _BubblePainter({
    required this.state,
    required this.level,
    required this.phase,
    required this.spin,
    required this.morph,
    required this.flash,
  });

  final OrbState state;
  final double level;
  final double phase;
  final double spin;
  final double morph;
  final double flash;

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    final radius = size.width * 0.38;
    final colors = _palette(state, level);
    final energy = _energy(state);

    // Halo flou organique (même path, pas un disque).
    final glowPath = _blobPath(
      center,
      radius * (1.28 + level * 0.18),
      phase,
      level * 0.7,
      spin * 0.6,
      morph,
      energy * 0.85,
    );
    canvas.drawPath(
      glowPath,
      Paint()
        ..shader = ui.Gradient.radial(
          center,
          radius * 1.6,
          [
            colors[0].withValues(alpha: 0.28),
            colors[1].withValues(alpha: 0.12),
            colors[1].withValues(alpha: 0),
          ],
          const [0.0, 0.45, 1.0],
        )
        ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 28),
    );

    // Bulle secondaire (méta-goutte) — donne l’aspect liquide.
    final drip = _blobPath(
      center.translate(
        radius * 0.12 * math.sin(morph * math.pi * 2),
        radius * 0.08 * math.cos(phase * math.pi * 2),
      ),
      radius * (0.42 + level * 0.08),
      phase + 0.35,
      level,
      spin * 1.4,
      morph + 0.2,
      energy * 1.2,
    );
    canvas.drawPath(
      drip,
      Paint()
        ..color = colors[2].withValues(alpha: 0.35)
        ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 16),
    );

    // Corps principal de la bulle
    final body = _blobPath(
      center,
      radius,
      phase,
      level,
      spin,
      morph,
      energy,
    );

    canvas.drawShadow(body, colors[1].withValues(alpha: 0.4), 26, true);

    final fill = Paint()
      ..shader = ui.Gradient.linear(
        center.translate(-radius * 0.7, -radius * 0.7),
        center.translate(radius * 0.85, radius * 0.9),
        [
          Color.lerp(colors[0], Colors.white, 0.15)!,
          colors[1],
          colors[2],
          colors[3],
        ],
        const [0.0, 0.35, 0.7, 1.0],
      );
    canvas.drawPath(body, fill);

    // Couche liquide interne (sweep subtil)
    canvas.save();
    canvas.clipPath(body);
    final swirl = Paint()
      ..shader = ui.Gradient.sweep(
        center,
        [
          colors[0].withValues(alpha: 0.0),
          colors[2].withValues(alpha: 0.55),
          Colors.white.withValues(alpha: 0.25),
          colors[0].withValues(alpha: 0.0),
        ],
        const [0.0, 0.35, 0.55, 1.0],
        TileMode.clamp,
        spin * math.pi * 2,
      )
      ..blendMode = BlendMode.softLight;
    canvas.drawCircle(center, radius * 1.2, swirl);

    // Speculaire verre — suit la bulle, pas un ovale détaché
    final highlight = Paint()
      ..shader = ui.Gradient.radial(
        center.translate(
          -radius * (0.28 + 0.06 * math.sin(morph * math.pi * 2)),
          -radius * (0.32 + 0.05 * math.cos(phase * math.pi * 2)),
        ),
        radius * 0.55,
        [
          Colors.white.withValues(alpha: 0.72 * flash),
          Colors.white.withValues(alpha: 0.18),
          Colors.transparent,
        ],
        const [0.0, 0.4, 1.0],
      );
    canvas.drawPath(body, highlight);

    // Reflet bas (profondeur)
    final depth = Paint()
      ..shader = ui.Gradient.radial(
        center.translate(radius * 0.2, radius * 0.35),
        radius * 0.7,
        [
          Colors.black.withValues(alpha: 0.12),
          Colors.transparent,
        ],
      );
    canvas.drawPath(body, depth);
    canvas.restore();

    // Contour fin le long du blob (pas un cercle)
    // Gradient.linear sans colorStops ⇒ exactement 2 couleurs.
    final rim = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.6
      ..shader = ui.Gradient.linear(
        center.translate(-radius, -radius),
        center.translate(radius, radius),
        [
          Colors.white.withValues(alpha: 0.55),
          Colors.white.withValues(alpha: 0.12),
        ],
      );
    canvas.drawPath(body, rim);

    // Micro-bulles / points signal
    if (state == OrbState.listening ||
        state == OrbState.thinking ||
        level > 0.15) {
      final dot = Paint()..color = Colors.white.withValues(alpha: 0.55);
      for (var i = 0; i < 4; i++) {
        final a = morph * math.pi * 2 + i * (math.pi / 2.1) + spin;
        final r = radius *
            (0.38 +
                0.18 * math.sin(phase * math.pi * 2 + i * 1.7) +
                level * 0.08);
        final s = 1.6 +
            1.8 * ((math.sin(phase * math.pi * 2 + i) + 1) / 2) +
            level * 1.2;
        canvas.drawCircle(
          Offset(center.dx + math.cos(a) * r, center.dy + math.sin(a) * r),
          s,
          dot,
        );
      }
    }
  }

  /// Path organique lissé (Cardinal-like) — bien plus « bulle » qu’un cercle.
  Path _blobPath(
    Offset center,
    double radius,
    double phase,
    double level,
    double spin,
    double morph,
    double energy,
  ) {
    const n = 64;
    final pts = <Offset>[];
    final amp = (0.1 + level * 0.16) * energy;

    for (var i = 0; i < n; i++) {
      final t = i / n * math.pi * 2;
      // Harmoniques déphasées → lobes irréguliers type goutte / méta-balle.
      final wobble = math.sin(t * 2 + morph * math.pi * 2) * amp * 0.9 +
          math.sin(t * 3 - phase * math.pi * 2 + spin) * amp * 1.15 +
          math.cos(t * 5 + morph * math.pi * 4) * amp * 0.55 +
          math.sin(t * 7 - spin * math.pi * 3) * amp * 0.28 +
          math.cos(t + phase * 3) * amp * 0.2;
      // Squash asymétrique (évite le « ballon parfait »).
      final squashX = 1 + 0.06 * math.sin(morph * math.pi * 2) * energy;
      final squashY = 1 - 0.05 * math.cos(phase * math.pi * 2) * energy;
      final r = radius * (0.92 + wobble);
      pts.add(
        Offset(
          center.dx + math.cos(t) * r * squashX,
          center.dy + math.sin(t) * r * squashY,
        ),
      );
    }

    // Courbe lisse entre points (catmull-rom approx via cubic).
    final path = Path();
    if (pts.isEmpty) return path;
    path.moveTo(pts[0].dx, pts[0].dy);
    for (var i = 0; i < n; i++) {
      final p0 = pts[(i - 1 + n) % n];
      final p1 = pts[i];
      final p2 = pts[(i + 1) % n];
      final p3 = pts[(i + 2) % n];
      final c1 = Offset(
        p1.dx + (p2.dx - p0.dx) / 6,
        p1.dy + (p2.dy - p0.dy) / 6,
      );
      final c2 = Offset(
        p2.dx - (p3.dx - p1.dx) / 6,
        p2.dy - (p3.dy - p1.dy) / 6,
      );
      path.cubicTo(c1.dx, c1.dy, c2.dx, c2.dy, p2.dx, p2.dy);
    }
    path.close();
    return path;
  }

  double _energy(OrbState state) => switch (state) {
        OrbState.speaking => 1.55,
        OrbState.listening => 1.35,
        OrbState.thinking => 1.1,
        OrbState.idle => 1.0,
      };

  List<Color> _palette(OrbState state, double level) {
    final boost = (level * 0.35).clamp(0.0, 0.35);
    return switch (state) {
      OrbState.listening => [
          Color.lerp(MoovColors.teal, Colors.white, boost)!,
          MoovColors.blue,
          MoovColors.teal,
          Color.lerp(MoovColors.amber, MoovColors.teal, 0.4)!,
        ],
      OrbState.thinking => [
          MoovColors.blue,
          Color.lerp(MoovColors.navy, MoovColors.blue, 0.5)!,
          Color.lerp(MoovColors.teal, MoovColors.blue, 0.3)!,
          MoovColors.blue,
        ],
      OrbState.speaking => [
          Color.lerp(MoovColors.orange, MoovColors.amber, boost)!,
          MoovColors.orangeDeep,
          Color.lerp(MoovColors.amber, Colors.white, boost * 0.5)!,
          MoovColors.orange,
        ],
      OrbState.idle => [
          MoovColors.orange,
          MoovColors.blue,
          MoovColors.teal,
          MoovColors.orangeDeep,
        ],
    };
  }

  @override
  bool shouldRepaint(covariant _BubblePainter oldDelegate) {
    return oldDelegate.level != level ||
        oldDelegate.phase != phase ||
        oldDelegate.spin != spin ||
        oldDelegate.morph != morph ||
        oldDelegate.state != state ||
        oldDelegate.flash != flash;
  }
}
