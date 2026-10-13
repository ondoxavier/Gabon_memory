# Ayem Living — prototype isolé

## Direction artistique

Le socle disponible ne contenait aucune maquette du concept précédemment approuvé. Cette interprétation suit les indications fournies : organique, chaleureuse, premium et lisible. Les couleurs et la marque typographique restent à comparer aux fichiers officiels Moov Africa et aux maquettes Ayem Living avant production.

- Forêt `#174a37` : actions principales et solde Moov Money.
- Sauge `#eaf1e6` : présence d’Ayem et surfaces contextuelles.
- Ivoire `#f8f9f6` : fond, espace et respiration.
- Orange `#ed792b`, bleu `#0073b7` : accents Moov proposés.
- Manrope : titres et chiffres. DM Sans : interface et texte.
- Grille d’espacement de 4 px, rayons 10–23 px. Navigation mobile en bas, menu secondaire en panneau.
- Animation de respiration 7 s, états contextuels spécifiques. Respect de prefers-reduced-motion et mode connexion légère.

## Architecture

- `lib/demo-model.ts` : données fictives, types, détection déterministe des quatre intentions, transition pure du moteur.
- `lib/use-demo.ts` : cache SWR partagé, exclusivement en mémoire de l’onglet. Pas de base de données, localStorage, cookie, identifiant réel ou API externe métier.
- `components/ayem-app.tsx` : coquille, navigation par rôle, Dynamic Intent Canvas, onboarding et sept scènes Executive Demo.
- `components/ayem-orb.tsx` : présence CSS, huit états accessibles par libellé.
- `components/client-dashboard.tsx` : accueil, comptes, historique et comparaison des forfaits.
- `components/service-flows.tsx` : formulaire → vérification → confirmation → reçu, souscription, voix simulée, diagnostic.
- `components/workspace-views.tsx` : conseiller, administration, notifications, dépenses, préférences et design system navigable.
- `components/demo-dialog.tsx` : primitive Base UI Dialog pour focus, clavier, fermeture et inertie de l’arrière-plan.

## Simulation et permissions

Client : services, profil, préférences, suivi de ses demandes et notifications. Conseiller : dossiers, prise en charge, réponse et résolution. Administrateur : supervision, transactions fictives, paramètres et réinitialisation. Le sélecteur de rôle est un outil de démonstration, **pas une authentification**. Rien dans ce prototype n’est approprié pour protéger de vraies données.

Les opérations sont validées par une transition partagée : montant entier positif, plafond 500 000 FCFA, solde suffisant, référence d’opération idempotente. Les transferts incluent 1 % de frais fictifs, minimum 100 FCFA. Les dépenses agrègent les débits avec frais. Les activations créditent le volume Internet et débitent le portefeuille. Le reçu téléchargé est du texte, explicitement sans valeur financière.

Les résolutions de dossier mettent à jour les tickets et ajoutent une notification client. Le consentement au partage de contexte détermine la visibilité du diagnostic dans l’espace conseiller. La réinitialisation nécessite une confirmation ; recharger la page efface également toute la simulation. Les espaces partagent les données dans un même onglet, pas entre appareils.

## Voix et langues

La voix n’active aucun microphone. Un scénario choisi déroule écoute, compréhension, transcription puis confirmation avant d’ouvrir le service. La réponse est textuelle ; aucune synthèse vocale réelle n’est appelée. Le français constitue la version complète. L’anglais est un aperçu de l’accueil et de la navigation, pas une traduction intégrale. Fang / OBIANG et Yipunu / MOUSSAVOU exposent des scénarios français de substitution clairement étiquetés : traduction, voix et validation linguistique restent à réaliser avec des locuteurs compétents.

## Parcours de démonstration

1. Découverte de l’accueil et de la présence Ayem.
2. Voix simulée : lancer l’écoute et confirmer la transcription.
3. Comparaison puis activation d’un forfait et mise à jour des données.
4. Solde, transfert à un contact fictif, confirmation, reçu et historique.
5. Diagnostic en trois vérifications, puis création du dossier.
6. Conseiller : ouvrir le dossier, répondre, confirmer la résolution et notifier.
7. Administration : indicateurs calculés sur la session et transactions.

Les scènes ne passent pas automatiquement : le présentateur contrôle le rythme. Si la scène conseiller est ouverte sans ticket actif, elle crée un dossier de démonstration explicite afin de rester visitable en navigation libre. Les métriques affichées proviennent du jeu fictif ; aucune mesure d’efficacité réelle de l’IA n’est prétendue.

## Limites avant production

Le prototype ne doit pas être branché directement sur des services financiers. Il faudra une authentification serveur, autorisation serveur par ressource, stockage persistant, contrôles réglementaires KYC, intégrations opérateur, observabilité, traitement des erreurs réseau réelles et validation de marque et des traductions. L’état KYC actuel ne fait que simuler un résultat et n’examine aucun document. Aucune application existante ni aucun service de production n’a été modifié ou déployé.

## Vérification

Le fichier `tests/demo-model.test.ts` couvre détection d’intentions, analyse de montants, transfert, idempotence, frais, rejet de solde insuffisant et montants invalides, recharge, souscription, création/prise en charge/résolution de ticket, notification, consentement et réinitialisation. Compléter par les parcours navigateur sur desktop et mobile.
