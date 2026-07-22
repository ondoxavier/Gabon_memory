import 'package:flutter/material.dart';
import 'package:moov_assist/theme/moov_fonts.dart';
import 'package:moov_assist/theme/moov_theme.dart';
import 'package:moov_assist/widgets/glass_panel.dart';

/// Bulle de conversation glass — user (orange) / assistant (navy mist).
class ChatBubble extends StatelessWidget {
  const ChatBubble({
    super.key,
    required this.text,
    required this.isUser,
    this.expand = false,
  });

  final String text;
  final bool isUser;
  /// Mode chat texte : texte complet, pas de troncature.
  final bool expand;

  @override
  Widget build(BuildContext context) {
    final maxW = MediaQuery.sizeOf(context).width * (expand ? 0.88 : 0.82);

    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: MoovMotion.base,
      curve: MoovMotion.enter,
      builder: (context, value, child) {
        return Opacity(
          opacity: value,
          child: Transform.translate(
            offset: Offset(0, 10 * (1 - value)),
            child: child,
          ),
        );
      },
      child: Align(
        alignment: isUser ? Alignment.centerRight : Alignment.centerLeft,
        child: ConstrainedBox(
          constraints: BoxConstraints(maxWidth: maxW),
          child: GlassPanel(
            tone: isUser ? GlassTone.accent : GlassTone.light,
            blur: MoovGlass.blurLight,
            borderRadius: BorderRadius.only(
              topLeft: const Radius.circular(MoovGlass.radiusMd),
              topRight: const Radius.circular(MoovGlass.radiusMd),
              bottomLeft: Radius.circular(isUser ? MoovGlass.radiusMd : 6),
              bottomRight: Radius.circular(isUser ? 6 : MoovGlass.radiusMd),
            ),
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
            child: Text(
              text,
              maxLines: expand ? null : (isUser ? 4 : 6),
              overflow: expand ? TextOverflow.visible : TextOverflow.ellipsis,
              style: MoovFonts.outfit(
                fontSize: 14,
                height: 1.4,
                color: isUser ? MoovColors.orangeDeep : MoovColors.navy,
                fontWeight: isUser ? FontWeight.w600 : FontWeight.w400,
              ),
            ),
          ),
        ),
      ),
    );
  }
}
