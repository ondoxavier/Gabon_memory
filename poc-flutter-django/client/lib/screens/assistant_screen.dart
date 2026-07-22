import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:moov_assist/theme/moov_fonts.dart';
import 'package:provider/provider.dart';
import 'package:moov_assist/state/assistant_controller.dart';
import 'package:moov_assist/theme/moov_theme.dart';
import 'package:moov_assist/widgets/ambient_backdrop.dart';
import 'package:moov_assist/widgets/assistant_orb.dart';
import 'package:moov_assist/widgets/chat_bubble.dart';
import 'package:moov_assist/widgets/glass_panel.dart';
import 'package:moov_assist/widgets/moov_logo.dart';

class AssistantScreen extends StatefulWidget {
  const AssistantScreen({super.key});

  @override
  State<AssistantScreen> createState() => _AssistantScreenState();
}

class _AssistantScreenState extends State<AssistantScreen>
    with SingleTickerProviderStateMixin {
  final _textCtrl = TextEditingController();
  final _scrollCtrl = ScrollController();
  late final AnimationController _enter;
  AssistantController? _assistant;
  int _lastHistoryLen = 0;

  @override
  void initState() {
    super.initState();
    SystemChrome.setSystemUIOverlayStyle(
      const SystemUiOverlayStyle(
        statusBarColor: Colors.transparent,
        statusBarIconBrightness: Brightness.dark,
      ),
    );
    _enter = AnimationController(vsync: this, duration: MoovMotion.slow)
      ..forward();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final c = context.read<AssistantController>();
      _assistant = c;
      c.addListener(_onAssistantChanged);
      c.bootstrap();
    });
  }

  void _onAssistantChanged() {
    final c = _assistant;
    if (c == null || !mounted) return;
    if (c.textMode && c.history.length != _lastHistoryLen) {
      _lastHistoryLen = c.history.length;
      _scrollToEnd();
    }
  }

  @override
  void dispose() {
    _assistant?.removeListener(_onAssistantChanged);
    _textCtrl.dispose();
    _scrollCtrl.dispose();
    _enter.dispose();
    super.dispose();
  }

  void _scrollToEnd() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!_scrollCtrl.hasClients) return;
      _scrollCtrl.animateTo(
        _scrollCtrl.position.maxScrollExtent,
        duration: MoovMotion.fast,
        curve: MoovMotion.enter,
      );
    });
  }

  Future<void> _send() async {
    final text = _textCtrl.text;
    _textCtrl.clear();
    await context.read<AssistantController>().sendText(text);
    _scrollToEnd();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.watch<AssistantController>();
    final fade = CurvedAnimation(parent: _enter, curve: MoovMotion.enter);
    final keyboardOpen = MediaQuery.viewInsetsOf(context).bottom > 0;
    final bottomInset = MediaQuery.paddingOf(context).bottom;

    return Scaffold(
      // Le Scaffold gère déjà le clavier — ne pas re-ajouter viewInsets
      // sinon → "BOTTOM OVERFLOWED BY … PIXELS".
      resizeToAvoidBottomInset: true,
      body: AmbientBackdrop(
        variant: AmbientVariant.assistant,
        child: SafeArea(
          bottom: false,
          child: FadeTransition(
            opacity: fade,
            child: Column(
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
                  child: _TopBar(controller: c),
                ),
                Padding(
                  padding: const EdgeInsets.only(top: 8, bottom: 4),
                  child: _StatusPill(
                    online: c.backendOnline,
                    label: c.backendOnline
                        ? (c.textMode
                            ? 'Connecté · mode texte'
                            : c.liveActive
                                ? 'Live · Moov Assist'
                                : c.voiceMode == 'live'
                                    ? 'Connecté · voix Live'
                                    : 'Connecté · voix generative')
                        : 'Backend hors ligne',
                    subtitle: c.backendOnline ? null : c.apiBaseUrl,
                    onRetry: c.backendOnline ? null : () => c.bootstrap(),
                  ),
                ),
                Expanded(
                  child: AnimatedSwitcher(
                    duration: MoovMotion.base,
                    switchInCurve: MoovMotion.enter,
                    switchOutCurve: MoovMotion.exit,
                    child: c.textMode
                        ? _TextChatPane(
                            key: const ValueKey('text-pane'),
                            controller: c,
                            scrollCtrl: _scrollCtrl,
                          )
                        : _VoicePane(
                            key: const ValueKey('voice-pane'),
                            controller: c,
                          ),
                  ),
                ),
                if (c.textMode)
                  _TextComposer(
                    controller: _textCtrl,
                    language: c.language,
                    busy: c.busy,
                    onSend: _send,
                    // Safe area bas seulement si clavier fermé
                    bottomPad: keyboardOpen ? 8 : 8 + bottomInset,
                  )
                else
                  SizedBox(height: bottomInset + 12),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Mode texte : conversation plein écran adaptée téléphone / clavier.
class _TextChatPane extends StatelessWidget {
  const _TextChatPane({
    super.key,
    required this.controller,
    required this.scrollCtrl,
  });

  final AssistantController controller;
  final ScrollController scrollCtrl;

  @override
  Widget build(BuildContext context) {
    final c = controller;
    if (c.history.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 32),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const MoovLogo(height: 44),
              const SizedBox(height: 18),
              Text(
                c.language == 'en'
                    ? 'Write to Moov Assist'
                    : 'Écrivez à Moov Assist',
                textAlign: TextAlign.center,
                style: MoovFonts.outfit(
                  fontSize: 20,
                  fontWeight: FontWeight.w700,
                  color: MoovColors.navy,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                c.language == 'en'
                    ? 'Text-to-text mode — no voice playback.'
                    : 'Mode texte — réponses écrites, sans lecture vocale.',
                textAlign: TextAlign.center,
                style: MoovFonts.outfit(
                  fontSize: 14,
                  height: 1.4,
                  color: MoovColors.navy.withValues(alpha: 0.65),
                ),
              ),
            ],
          ),
        ),
      );
    }

    return ListView.builder(
      controller: scrollCtrl,
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
      itemCount: c.history.length + (c.busy ? 1 : 0),
      itemBuilder: (context, index) {
        if (c.busy && index == c.history.length) {
          return const Padding(
            padding: EdgeInsets.only(bottom: 8, top: 4),
            child: Align(
              alignment: Alignment.centerLeft,
              child: GlassChip(
                tone: GlassTone.light,
                child: Text('…'),
              ),
            ),
          );
        }
        final turn = c.history[index];
        return Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: ChatBubble(
            text: turn.text,
            isUser: turn.role == 'user',
            expand: true,
          ),
        );
      },
    );
  }
}

/// Mode vocal : orb centré + aperçu historique compact.
class _VoicePane extends StatelessWidget {
  const _VoicePane({super.key, required this.controller});

  final AssistantController controller;

  @override
  Widget build(BuildContext context) {
    final c = controller;
    return LayoutBuilder(
      builder: (context, constraints) {
        final hasHistory = c.history.isNotEmpty;
        final listening =
            c.orbState == OrbState.listening && !c.textMode && c.busy;
        final orbSize = (constraints.maxWidth * (listening ? 0.38 : 0.42))
            .clamp(96.0, 200.0)
            .toDouble();

        return Column(
          children: [
            Expanded(
              flex: hasHistory ? 3 : 1,
              child: FittedBox(
                fit: BoxFit.scaleDown,
                child: ConstrainedBox(
                  constraints: BoxConstraints(maxWidth: constraints.maxWidth),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      AssistantOrb(
                        state: c.orbState,
                        level: c.audioLevel,
                        size: orbSize,
                        onTap: c.onOrbTap,
                      ),
                      const SizedBox(height: 12),
                      AnimatedSwitcher(
                        duration: MoovMotion.fast,
                        child: GlassChip(
                          key: ValueKey(c.statusLabel),
                          tone: GlassTone.light,
                          padding: const EdgeInsets.symmetric(
                            horizontal: 16,
                            vertical: 8,
                          ),
                          child: Text(
                            c.statusLabel,
                            textAlign: TextAlign.center,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: MoovFonts.outfit(
                              fontSize: 15,
                              fontWeight: FontWeight.w500,
                              color: MoovColors.navy.withValues(alpha: 0.85),
                            ),
                          ),
                        ),
                      ),
                      if (listening) ...[
                        const SizedBox(height: 14),
                        FilledButton.icon(
                          onPressed: c.submitListening,
                          icon: const Icon(Icons.send_rounded, size: 18),
                          label: Text(
                            c.language == 'en' ? 'Send' : 'Envoyer',
                            style: MoovFonts.outfit(
                              fontWeight: FontWeight.w600,
                              fontSize: 15,
                            ),
                          ),
                          style: FilledButton.styleFrom(
                            backgroundColor: MoovColors.orange,
                            foregroundColor: Colors.white,
                            padding: const EdgeInsets.symmetric(
                              horizontal: 22,
                              vertical: 12,
                            ),
                            shape: RoundedRectangleBorder(
                              borderRadius:
                                  BorderRadius.circular(MoovGlass.radiusMd),
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            ),
            if (hasHistory)
              Expanded(
                flex: 2,
                child: ListView.builder(
                  padding: const EdgeInsets.symmetric(horizontal: 20),
                  reverse: true,
                  itemCount: c.history.length.clamp(0, 6),
                  itemBuilder: (context, index) {
                    final turn = c.history[c.history.length - 1 - index];
                    return Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: ChatBubble(
                        text: turn.text,
                        isUser: turn.role == 'user',
                      ),
                    );
                  },
                ),
              ),
          ],
        );
      },
    );
  }
}

class _TopBar extends StatelessWidget {
  const _TopBar({required this.controller});

  final AssistantController controller;

  @override
  Widget build(BuildContext context) {
    final c = controller;
    return GlassPanel(
      tone: GlassTone.light,
      blur: MoovGlass.blurMedium,
      borderRadius: BorderRadius.circular(MoovGlass.radiusLg),
      padding: const EdgeInsets.fromLTRB(12, 10, 10, 10),
      child: Row(
        children: [
          const MoovLogo(height: 34),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Moov Assist',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: MoovFonts.outfit(
                    fontSize: 17,
                    fontWeight: FontWeight.w700,
                    color: MoovColors.navy,
                  ),
                ),
                Text(
                  c.textMode ? 'Mode texte' : 'Gabon Telecom · Moov Africa',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: MoovFonts.outfit(
                    fontSize: 11,
                    fontWeight: FontWeight.w500,
                    color: MoovColors.orangeDeep,
                    letterSpacing: 0.2,
                  ),
                ),
              ],
            ),
          ),
          _LangChip(
            selected: c.language,
            onChanged: c.setLanguage,
          ),
          const SizedBox(width: 6),
          _ModeToggle(
            textMode: c.textMode,
            onToggle: () => c.toggleTextMode(),
          ),
        ],
      ),
    );
  }
}

class _StatusPill extends StatelessWidget {
  const _StatusPill({
    required this.online,
    required this.label,
    this.subtitle,
    this.onRetry,
  });

  final bool online;
  final String label;
  final String? subtitle;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    return GlassChip(
      tone: GlassTone.light,
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          AnimatedContainer(
            duration: MoovMotion.fast,
            width: 8,
            height: 8,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: online ? MoovColors.online : MoovColors.offline,
              boxShadow: [
                BoxShadow(
                  color: (online ? MoovColors.online : MoovColors.offline)
                      .withValues(alpha: 0.45),
                  blurRadius: 6,
                ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          Flexible(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  label,
                  style: MoovFonts.outfit(
                    fontSize: 12,
                    color: MoovColors.navy.withValues(alpha: 0.7),
                  ),
                ),
                if (subtitle != null && subtitle!.isNotEmpty)
                  Text(
                    subtitle!,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: MoovFonts.outfit(
                      fontSize: 10,
                      color: MoovColors.navy.withValues(alpha: 0.45),
                    ),
                  ),
              ],
            ),
          ),
          if (onRetry != null) ...[
            const SizedBox(width: 6),
            InkWell(
              onTap: onRetry,
              borderRadius: BorderRadius.circular(10),
              child: const Padding(
                padding: EdgeInsets.all(4),
                child: Icon(Icons.refresh_rounded, size: 16, color: MoovColors.navy),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _ModeToggle extends StatelessWidget {
  const _ModeToggle({required this.textMode, required this.onToggle});

  final bool textMode;
  final VoidCallback onToggle;

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: textMode ? 'Passer en mode vocal' : 'Passer en mode texte',
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          onTap: onToggle,
          borderRadius: BorderRadius.circular(14),
          child: AnimatedContainer(
            duration: MoovMotion.fast,
            curve: MoovMotion.enter,
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(14),
              color: textMode
                  ? MoovColors.orange.withValues(alpha: 0.16)
                  : MoovColors.navy.withValues(alpha: 0.06),
              border: Border.all(
                color: textMode
                    ? MoovColors.orange.withValues(alpha: 0.35)
                    : MoovColors.navy.withValues(alpha: 0.08),
              ),
            ),
            child: AnimatedSwitcher(
              duration: MoovMotion.instant,
              child: Icon(
                textMode ? Icons.keyboard_alt_outlined : Icons.mic_none_rounded,
                key: ValueKey(textMode),
                color: textMode ? MoovColors.orangeDeep : MoovColors.navy,
                size: 22,
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _TextComposer extends StatelessWidget {
  const _TextComposer({
    required this.controller,
    required this.language,
    required this.busy,
    required this.onSend,
    this.bottomPad = 8,
  });

  final TextEditingController controller;
  final String language;
  final bool busy;
  final Future<void> Function() onSend;
  final double bottomPad;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.fromLTRB(12, 4, 12, bottomPad),
      child: GlassPanel(
        tone: GlassTone.light,
        blur: MoovGlass.blurMedium,
        borderRadius: BorderRadius.circular(MoovGlass.radiusLg),
        padding: const EdgeInsets.fromLTRB(6, 6, 6, 6),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Expanded(
              child: TextField(
                controller: controller,
                minLines: 1,
                maxLines: 5,
                textInputAction: TextInputAction.send,
                onSubmitted: (_) {
                  if (!busy) onSend();
                },
                style: MoovFonts.outfit(
                  fontSize: 15,
                  color: MoovColors.navy,
                ),
                decoration: InputDecoration(
                  hintText: language == 'en'
                      ? 'Message Moov Assist…'
                      : 'Message à Moov Assist…',
                  hintStyle: MoovFonts.outfit(
                    color: MoovColors.navy.withValues(alpha: 0.4),
                  ),
                  filled: false,
                  border: InputBorder.none,
                  contentPadding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 12,
                  ),
                ),
              ),
            ),
            const SizedBox(width: 4),
            FilledButton(
              onPressed: busy ? null : onSend,
              style: FilledButton.styleFrom(
                shape: const CircleBorder(),
                padding: const EdgeInsets.all(14),
                backgroundColor: MoovColors.orange,
              ),
              child: busy
                  ? const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        color: Colors.white,
                      ),
                    )
                  : const Icon(Icons.send_rounded, size: 20),
            ),
          ],
        ),
      ),
    );
  }
}

class _LangChip extends StatelessWidget {
  const _LangChip({required this.selected, required this.onChanged});

  final String selected;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    return PopupMenuButton<String>(
      initialValue: selected,
      onSelected: onChanged,
      tooltip: 'Langue',
      itemBuilder: (context) => const [
        PopupMenuItem(value: 'fr', child: Text('Français')),
        PopupMenuItem(value: 'en', child: Text('English')),
        PopupMenuItem(value: 'fan', child: Text('Fang (bientôt)')),
        PopupMenuItem(value: 'mye', child: Text('Myene (bientôt)')),
      ],
      child: GlassChip(
        tone: GlassTone.light,
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        child: Text(
          selected.toUpperCase(),
          style: MoovFonts.outfit(
            fontWeight: FontWeight.w700,
            color: MoovColors.navy,
            fontSize: 13,
          ),
        ),
      ),
    );
  }
}
