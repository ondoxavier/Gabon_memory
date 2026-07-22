import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:moov_assist/screens/welcome_screen.dart';
import 'package:moov_assist/state/assistant_controller.dart';
import 'package:moov_assist/theme/moov_theme.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  FlutterError.onError = (details) {
    FlutterError.presentError(details);
  };
  SystemChrome.setSystemUIOverlayStyle(
    const SystemUiOverlayStyle(
      statusBarColor: Colors.transparent,
      statusBarIconBrightness: Brightness.light,
    ),
  );
  runApp(const MoovAssistApp());
}

class MoovAssistApp extends StatelessWidget {
  const MoovAssistApp({super.key});

  @override
  Widget build(BuildContext context) {
    return ChangeNotifierProvider(
      create: (_) => AssistantController(),
      child: MaterialApp(
        title: 'Moov Assist',
        debugShowCheckedModeBanner: false,
        theme: MoovTheme.light(),
        home: const WelcomeScreen(),
      ),
    );
  }
}
