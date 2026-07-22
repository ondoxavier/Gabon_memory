import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:moov_assist/screens/assistant_screen.dart';
import 'package:moov_assist/theme/moov_fonts.dart';
import 'package:moov_assist/theme/moov_theme.dart';
import 'package:moov_assist/widgets/ambient_backdrop.dart';
import 'package:moov_assist/widgets/assistant_orb.dart';
import 'package:moov_assist/widgets/glass_panel.dart';
import 'package:moov_assist/widgets/moov_logo.dart';

/// Première page : présente Moov Assist sous la marque Gabon Telecom / Moov Africa.
class WelcomeScreen extends StatefulWidget {
  const WelcomeScreen({super.key});

  @override
  State<WelcomeScreen> createState() => _WelcomeScreenState();
}

class _WelcomeScreenState extends State<WelcomeScreen>
    with TickerProviderStateMixin {
  late final AnimationController _intro;
  late final AnimationController _ctaPulse;

  late final Animation<double> _brandFade;
  late final Animation<double> _orbFade;
  late final Animation<Offset> _orbSlide;
  late final Animation<double> _copyFade;
  late final Animation<Offset> _copySlide;
  late final Animation<double> _ctaFade;

  @override
  void initState() {
    super.initState();
    SystemChrome.setSystemUIOverlayStyle(
      const SystemUiOverlayStyle(
        statusBarColor: Colors.transparent,
        statusBarIconBrightness: Brightness.light,
      ),
    );

    _intro = AnimationController(vsync: this, duration: MoovMotion.reveal)
      ..forward();
    _ctaPulse = AnimationController(vsync: this, duration: MoovMotion.breathe)
      ..repeat(reverse: true);

    _brandFade = CurvedAnimation(
      parent: _intro,
      curve: const Interval(0.0, 0.35, curve: MoovMotion.enter),
    );
    _orbFade = CurvedAnimation(
      parent: _intro,
      curve: const Interval(0.15, 0.55, curve: MoovMotion.enter),
    );
    _orbSlide = Tween<Offset>(
      begin: const Offset(0, 0.06),
      end: Offset.zero,
    ).animate(_orbFade);
    _copyFade = CurvedAnimation(
      parent: _intro,
      curve: const Interval(0.35, 0.75, curve: MoovMotion.enter),
    );
    _copySlide = Tween<Offset>(
      begin: const Offset(0, 0.08),
      end: Offset.zero,
    ).animate(_copyFade);
    _ctaFade = CurvedAnimation(
      parent: _intro,
      curve: const Interval(0.55, 1.0, curve: MoovMotion.enter),
    );
  }

  @override
  void dispose() {
    _intro.dispose();
    _ctaPulse.dispose();
    super.dispose();
  }

  void _enter() {
    Navigator.of(context).pushReplacement(
      PageRouteBuilder(
        transitionDuration: MoovMotion.route,
        reverseTransitionDuration: MoovMotion.base,
        pageBuilder: (_, animation, secondary) {
          final fade = CurvedAnimation(
            parent: animation,
            curve: MoovMotion.enter,
          );
          final scale = Tween<double>(begin: 0.96, end: 1).animate(fade);
          return FadeTransition(
            opacity: fade,
            child: ScaleTransition(
              scale: scale,
              child: const AssistantScreen(),
            ),
          );
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: AmbientBackdrop(
        variant: AmbientVariant.welcome,
        child: SafeArea(
          child: LayoutBuilder(
            builder: (context, constraints) {
              final orbSize =
                  (constraints.maxHeight * 0.28).clamp(140.0, 220.0);
              return SingleChildScrollView(
                padding:
                    const EdgeInsets.symmetric(horizontal: 28, vertical: 20),
                child: ConstrainedBox(
                  constraints:
                      BoxConstraints(minHeight: constraints.maxHeight - 40),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      FadeTransition(
                        opacity: _brandFade,
                        child: _BrandHeader(),
                      ),
                      const SizedBox(height: 20),
                      SlideTransition(
                        position: _orbSlide,
                        child: FadeTransition(
                          opacity: _orbFade,
                          child: Center(
                            child: AssistantOrb(
                              state: OrbState.idle,
                              level: 0.22,
                              size: orbSize,
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(height: 20),
                      SlideTransition(
                        position: _copySlide,
                        child: FadeTransition(
                          opacity: _copyFade,
                          child: const _HeroCopy(),
                        ),
                      ),
                      const SizedBox(height: 28),
                      FadeTransition(
                        opacity: _ctaFade,
                        child: _CtaBlock(
                          pulse: _ctaPulse,
                          onEnter: _enter,
                        ),
                      ),
                    ],
                  ),
                ),
              );
            },
          ),
        ),
      ),
    );
  }
}

class _BrandHeader extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Text(
          'GABON TELECOM',
          textAlign: TextAlign.center,
          style: MoovFonts.outfit(
            fontSize: 12,
            letterSpacing: 3.6,
            fontWeight: FontWeight.w500,
            color: Colors.white.withValues(alpha: 0.72),
          ),
        ),
        const SizedBox(height: 12),
        const MoovLogo(height: 56, brightness: Brightness.dark),
      ],
    );
  }
}

class _HeroCopy extends StatelessWidget {
  const _HeroCopy();

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Text(
          'Moov Assist',
          textAlign: TextAlign.center,
          style: MoovFonts.outfit(
            fontSize: 42,
            height: 1.05,
            fontWeight: FontWeight.w700,
            color: Colors.white,
            letterSpacing: -0.5,
          ),
        ),
        const SizedBox(height: 12),
        Text(
          'Assistant conversationnel de Gabon Telecom — Moov Africa.\n'
          'Vocal par défaut, texte en option. Support client 24/7.',
          textAlign: TextAlign.center,
          style: MoovFonts.outfit(
            fontSize: 15,
            height: 1.45,
            color: Colors.white.withValues(alpha: 0.82),
          ),
        ),
        const SizedBox(height: 16),
        GlassChip(
          tone: GlassTone.dark,
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
          child: Text(
            'POC Kimba Connect · CDC-MM-BOT-2026-03',
            style: MoovFonts.outfit(
              fontSize: 11.5,
              letterSpacing: 0.3,
              color: Colors.white.withValues(alpha: 0.55),
            ),
          ),
        ),
      ],
    );
  }
}

class _CtaBlock extends StatelessWidget {
  const _CtaBlock({required this.pulse, required this.onEnter});

  final AnimationController pulse;
  final VoidCallback onEnter;

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        AnimatedBuilder(
          animation: pulse,
          builder: (context, child) {
            final lift = 1 + pulse.value * 0.018;
            final glow = 0.22 + pulse.value * 0.12;
            return Transform.scale(
              scale: lift,
              child: Container(
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(MoovGlass.radiusMd),
                  boxShadow: MoovGlass.glowOrange(intensity: glow),
                ),
                child: child,
              ),
            );
          },
          child: FilledButton(
            onPressed: onEnter,
            style: FilledButton.styleFrom(
              minimumSize: const Size(double.infinity, 54),
              backgroundColor: MoovColors.orange,
              foregroundColor: Colors.white,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(MoovGlass.radiusMd),
                side: BorderSide(
                  color: Colors.white.withValues(alpha: 0.28),
                ),
              ),
            ),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(Icons.graphic_eq_rounded, size: 22),
                const SizedBox(width: 10),
                Text(
                  'Parler à Moov Assist',
                  style: MoovFonts.outfit(
                    fontWeight: FontWeight.w600,
                    fontSize: 16,
                    color: Colors.white,
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 14),
        Text(
          'FR · EN · Fang & Myene bientôt',
          style: MoovFonts.outfit(
            fontSize: 13,
            color: Colors.white.withValues(alpha: 0.55),
          ),
        ),
        const SizedBox(height: 10),
        Text(
          'Si ce POC est retenu, la suite CDC sera livrée '
          '(transactions Moov Money, escalade agent, mini-app Huawei).',
          textAlign: TextAlign.center,
          style: MoovFonts.outfit(
            fontSize: 11.5,
            height: 1.35,
            color: Colors.white.withValues(alpha: 0.38),
          ),
        ),
      ],
    );
  }
}
