import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:moov_assist/main.dart';

void main() {
  testWidgets('App démarre sur l’écran d’accueil', (tester) async {
    await tester.pumpWidget(const MoovAssistApp());
    await tester.pump();
    expect(find.textContaining('Moov Assist'), findsWidgets);
    expect(find.textContaining('GABON TELECOM'), findsOneWidget);
    expect(find.byType(Image), findsWidgets);
  });
}
