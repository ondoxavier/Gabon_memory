# Proposition commerciale

## Moov Assist

Assistant conversationnel intelligent pour Moov Africa Gabon Telecom / Moov Money SA

**Présentée par :** Ogooué AI  
**Client :** Moov Africa Gabon Telecom / Moov Money SA  
**Référence :** PROP-OAI-MOOV-ASSIST-2026-07  
**Date :** 24 juillet 2026  
**Validité de l'offre :** 30 jours  
**Statut :** Version de travail prête à personnaliser

---

## Lettre d'accompagnement

Madame, Monsieur,

Ogooué AI vous remercie pour l'opportunité de présenter une proposition commerciale complète pour **Moov Assist**, assistant conversationnel intelligent destiné à renforcer l'expérience client Moov Money et à positionner Moov Africa Gabon Telecom comme un acteur de référence de l'IA financière en Afrique centrale.

Notre proposition répond aux objectifs exprimés dans le cahier des charges du projet Kimba Connect : réduire la pression sur le centre d'appel, offrir une assistance 24h/24, accompagner les utilisateurs dans leurs opérations Mobile Money et poser les fondations d'un canal conversationnel sécurisé, mesurable et évolutif.

Ogooué AI apporte une approche pragmatique : un premier socle opérationnel rapidement démontrable, puis une industrialisation progressive intégrant les canaux, les API Moov Money, la supervision, la sécurité et le transfert de compétences.

Nous restons disponibles pour une soutenance, une démonstration du prototype et un atelier de cadrage avec les équipes métier, IT, sécurité, conformité et expérience client.

Cordialement,  
**La Direction**  
**Ogooué AI**

---

## 1. Synthèse exécutive

Moov Assist est proposé comme un assistant IA multicanal, intégré à l'écosystème Moov Money, capable de traiter les demandes clients en langage naturel, de répondre aux questions fréquentes, d'orienter les utilisateurs, de préparer l'exécution d'opérations simples et d'escalader vers un agent humain lorsque nécessaire.

La solution proposée couvre :

- un assistant texte et vocal en français, avec extension progressive vers les langues locales ;
- un moteur RAG fondé sur les documents, FAQ, tarifs, procédures et règles Moov Money ;
- une interface web et mini-app compatible avec une intégration SuperApp ;
- un backend FastAPI séparé du frontend Next.js, conformément à l'architecture actuelle ;
- un mode vocal temps réel et un mode vocal tour par tour en fallback ;
- un tableau de bord de suivi des conversations, intentions, escalades et indicateurs qualité ;
- une trajectoire d'industrialisation vers WhatsApp Business, ticketing, CRM, analytics, transactions sécurisées et MCO.

Notre recommandation commerciale est de lancer le projet en **deux temps** :

1. **Pilote contrôlé de 12 semaines** : assistant FAQ/RAG, voix, web widget, base de supervision, corpus initial, validation métier.
2. **Industrialisation de 24 semaines** : intégrations Moov Money, mini-app, WhatsApp, ticketing, analytics, sécurité renforcée et mise en production.

---

## 2. Compréhension du besoin

Le cahier des charges identifie des enjeux opérationnels et stratégiques clairs :

- réduire fortement le volume des appels entrants, notamment sur les réclamations et demandes répétitives ;
- offrir un support client continu, accessible à tout moment ;
- répondre en français et préparer une prise en charge progressive des langues locales gabonaises ;
- permettre à terme des parcours transactionnels conversationnels : envoi d'argent, recharge, paiement de facture, consultation de solde et historique ;
- collecter des données d'usage exploitables pour améliorer les offres et l'expérience client ;
- garantir sécurité, traçabilité, confidentialité et conformité réglementaire.

La réussite du projet dépend de quatre facteurs :

- **qualité du corpus** : FAQ, tarifs, procédures, règles métier et parcours clients doivent être structurés et maintenus ;
- **maîtrise de l'IA générative** : les réponses doivent être contextualisées, contrôlées et vérifiables, sans invention de tarifs ou règles ;
- **intégration SI** : le chatbot doit s'interfacer proprement avec les API Moov Money, CRM, ticketing et canaux digitaux ;
- **gouvernance** : les métiers, la conformité, la sécurité et l'IT doivent disposer de mécanismes de validation et de supervision.

---

## 3. Présentation d'Ogooué AI

Ogooué AI est un cabinet IA & Data basé entre Libreville et Paris, spécialisé dans la conception, l'intégration et le maintien en condition opérationnelle de solutions d'intelligence artificielle appliquées aux organisations privées, publiques et institutionnelles.

Nos domaines d'intervention :

- RAG et chatbots d'entreprise ;
- IA générative et agents IA ;
- automatisation de processus ;
- data engineering, analytics et tableaux de bord ;
- intégration SI, API et plateformes métier ;
- MLOps, observabilité, déploiement et maintenance ;
- formation et transfert de compétences.

Notre positionnement est simple : transformer les cas d'usage IA en systèmes utiles, mesurables, sécurisés et maintenables.

---

## 4. Solution proposée

### 4.1 Vision fonctionnelle

Moov Assist sera conçu comme un assistant client intelligent capable de :

- répondre aux questions fréquentes Moov Money ;
- expliquer les frais, plafonds, conditions et procédures à partir d'une base documentaire validée ;
- diagnostiquer les problèmes courants : solde, PIN, transaction échouée, compte bloqué, erreur de bénéficiaire ;
- créer ou préparer une réclamation avec résumé structuré ;
- orienter vers un agent humain lorsque la confiance de réponse est insuffisante ;
- guider l'utilisateur dans les parcours d'inscription, KYC, sécurité et bonnes pratiques ;
- préparer les parcours transactionnels, sous réserve des validations API, sécurité et conformité ;
- produire des indicateurs exploitables pour les équipes métier et relation client.

### 4.2 Canaux cibles

Le déploiement est prévu par étapes :

- interface web de démonstration et de test ;
- widget web pour site Moov Money ;
- mini-app intégrable à la SuperApp Huawei ;
- WhatsApp Business API en canal secondaire ;
- SMS intelligent en option pour utilisateurs sans smartphone ;
- console interne pour supervision, analyse et reprise humaine.

### 4.3 Modes d'interaction

- conversation texte libre ;
- boutons de réponse rapide ;
- cartes et listes d'actions ;
- voix en français ;
- historique conversationnel ;
- escalade vers conseiller humain avec résumé du contexte.

### 4.4 Langues

Le socle initial privilégie le français, langue principale du support. Les langues locales sont intégrées selon une approche progressive :

- collecte de corpus et expressions fréquentes ;
- validation métier et linguistique ;
- tests de compréhension ;
- extension par domaines : FAQ, support, sécurité, onboarding ;
- amélioration continue sur conversations réelles annotées.

---

## 5. Architecture cible

L'architecture proposée respecte le principe de séparation des services :

- **Frontend Next.js** : expérience utilisateur, authentification démo, widget, mini-app, client vocal ;
- **API FastAPI** : endpoints chat, voix, WebSocket live, orchestration IA ;
- **RAG métier** : corpus Moov Money structuré, recherche hiérarchique, réponses sourcées ;
- **Agent IA contrôlé** : récupération d'information, génération, critique, reformulation ;
- **Voix** : mode live bidirectionnel et fallback speech-to-text / réponse / text-to-speech ;
- **Intégrations** : API Moov Money, CRM, ticketing, analytics, authentification ;
- **Observabilité** : logs, métriques, qualité de réponse, escalades, monitoring ;
- **Sécurité** : secrets hors code, chiffrement transport, journalisation, minimisation des données.

Principes de conception :

- ne pas servir le frontend React depuis FastAPI ;
- ne pas inventer de tarifs, plafonds ou règles métier non présents dans le corpus validé ;
- conserver une option d'escalade humaine ;
- ne jamais stocker les codes PIN ou données biométriques ;
- séparer les environnements développement, recette et production ;
- documenter les API, prompts, corpus et procédures d'exploitation.

---

## 6. Périmètre fonctionnel

### Lot 0 - Cadrage et conception détaillée

Objectifs :

- confirmer le périmètre métier prioritaire ;
- cartographier les parcours clients ;
- prioriser les intentions ;
- définir l'architecture d'intégration ;
- valider les exigences sécurité, conformité et exploitation.

Livrables :

- dossier de cadrage ;
- cartographie des intentions ;
- backlog priorisé ;
- architecture fonctionnelle et technique ;
- matrice des risques ;
- planning détaillé de réalisation.

### Lot 1 - Assistant FAQ/RAG et socle conversationnel

Objectifs :

- construire le socle chatbot ;
- intégrer le corpus initial ;
- produire des réponses sourcées ;
- mettre en place les garde-fous contre hallucination ;
- préparer le mode texte et le mode vocal.

Livrables :

- backend conversationnel ;
- base documentaire structurée ;
- moteur RAG ;
- scénarios de test ;
- interface web de validation ;
- documentation d'administration du corpus.

### Lot 2 - Expérience utilisateur web, mini-app et voix

Objectifs :

- finaliser l'interface Moov Assist ;
- intégrer le branding Moov Africa : orange et bleu ;
- activer les interactions texte, boutons et voix ;
- préparer l'intégration mini-app.

Livrables :

- frontend Next.js ;
- client vocal navigateur ;
- parcours utilisateur clés ;
- écrans d'authentification et assistant ;
- composants prêts pour intégration mini-app.

### Lot 3 - Escalade, ticketing et supervision

Objectifs :

- détecter les limites de réponse ;
- créer un résumé de conversation ;
- préparer l'escalade vers conseiller humain ;
- fournir des métriques exploitables.

Livrables :

- règles d'escalade ;
- format de ticket ;
- connecteur ticketing ou API intermédiaire ;
- dashboard de supervision ;
- exports conversationnels anonymisés.

### Lot 4 - Intégrations Moov Money et transactions conversationnelles

Objectifs :

- connecter l'assistant aux API Moov Money validées ;
- permettre la consultation ou préparation d'opérations ;
- sécuriser les confirmations sensibles ;
- tracer les demandes transactionnelles.

Parcours cibles :

- consultation de solde ;
- historique de transactions ;
- achat de crédit ;
- préparation d'envoi d'argent ;
- paiement de facture ;
- suivi de réclamation ;
- notifications proactives.

Livrables :

- connecteurs API ;
- contrats d'intégration ;
- gestion des erreurs ;
- confirmations sécurisées ;
- journalisation métier ;
- tests d'intégration.

### Lot 5 - Langues locales, optimisation IA et corpus

Objectifs :

- enrichir le corpus ;
- annoter les intentions ;
- évaluer la compréhension ;
- améliorer les réponses sur les cas fréquents.

Livrables :

- dataset d'intentions ;
- exemples annotés ;
- protocole d'évaluation ;
- rapport de performance ;
- recommandations d'amélioration.

### Lot 6 - Sécurité, recette, déploiement et formation

Objectifs :

- préparer la mise en production ;
- valider sécurité, performance et conformité ;
- former les équipes Moov ;
- organiser l'exploitation.

Livrables :

- dossier de mise en production ;
- plan de tests ;
- rapport de recette ;
- documentation technique ;
- guide d'exploitation ;
- formation administrateurs et métiers ;
- plan MCO.

---

## 7. Planning prévisionnel

| Phase | Durée | Jalons |
|---|---:|---|
| Cadrage et architecture détaillée | 3 semaines | Périmètre, backlog, architecture validés |
| Corpus, intentions et design conversationnel | 4 semaines | Corpus initial et taxonomie prêts |
| Développement assistant FAQ/RAG | 6 semaines | Assistant texte opérationnel |
| Voix, interface et mini-app | 4 semaines | Expérience utilisateur validée |
| Escalade, supervision et analytics | 3 semaines | Dashboard et règles d'escalade prêts |
| Intégrations API Moov Money | 5 semaines | Parcours connectés en recette |
| Bêta test contrôlé | 3 semaines | Tests avec utilisateurs pilotes |
| Optimisation, sécurité et go-live | 2 semaines | Mise en production |

Durée totale estimée pour l'industrialisation complète : **24 à 30 semaines**, selon disponibilité des API, environnements, validations sécurité et interlocuteurs métiers.

Une version pilote peut être livrée en **12 semaines** sur le périmètre FAQ/RAG, voix, web widget et supervision initiale.

---

## 8. Gouvernance projet

### Instances proposées

| Instance | Fréquence | Objectif |
|---|---:|---|
| Comité projet | Hebdomadaire | Suivi planning, risques, décisions opérationnelles |
| Comité métier | Toutes les 2 semaines | Validation parcours, réponses, corpus et escalades |
| Comité sécurité / conformité | Selon jalons | Validation architecture, données, logs et transactions |
| Comité de pilotage | Mensuel | Arbitrages, budget, priorités et go-live |

### Rôles clés côté client

- sponsor métier ;
- responsable expérience client ;
- référent Moov Money ;
- référent IT / API ;
- référent sécurité ;
- référent conformité ;
- référent centre d'appel ou ticketing.

### Rôles clés côté Ogooué AI

- directeur de projet ;
- architecte IA / data ;
- ingénieur backend ;
- ingénieur frontend ;
- spécialiste RAG / NLP ;
- consultant intégration SI ;
- consultant sécurité et exploitation ;
- formateur.

---

## 9. Sécurité, conformité et éthique IA

Ogooué AI propose une approche de sécurité par conception :

- chiffrement TLS pour les communications ;
- gestion des secrets via variables d'environnement et coffre-fort cible ;
- séparation stricte des environnements ;
- minimisation des données personnelles traitées ;
- anonymisation ou pseudonymisation des exports d'analyse ;
- contrôle des accès à la console d'administration ;
- journalisation des actions sensibles ;
- absence de stockage des PIN, mots de passe ou données biométriques ;
- option d'escalade humaine permanente ;
- mécanisme de réponse honnête en cas d'incertitude ;
- validation métier des réponses sensibles ;
- documentation des limites de l'assistant.

Les fonctionnalités transactionnelles seront conditionnées à la validation des équipes sécurité, conformité et juridique de Moov Money, notamment pour les exigences COBAC, les règles d'authentification forte et les responsabilités en cas d'erreur utilisateur.

---

## 10. Indicateurs de réussite

Les KPIs proposés sont alignés sur le cahier des charges :

| Indicateur | Cible pilote | Cible M+6 |
|---|---:|---:|
| Taux de résolution sans agent humain | 50 % | > 75 % |
| Réduction des appels entrants sur motifs traités | 15 % | > 35 % |
| Temps de réponse moyen | < 3 s | < 2 s |
| Satisfaction utilisateur | > 75 % | > 80 % |
| Précision intentionnelle sur périmètre validé | > 85 % | > 92 % |
| Disponibilité service | 99,5 % | 99,9 % |
| Utilisateurs actifs mensuels | Base pilote validée avec Moov | > 20 000 |

Ces objectifs seront affinés pendant le cadrage selon le périmètre réellement ouvert au pilote et les canaux activés.

---

## 11. Offre financière

Les montants ci-dessous sont exprimés en **FCFA HT**. Ils constituent une base commerciale à confirmer après atelier de cadrage, audit des API disponibles, validation des canaux et niveau d'exigence sécurité.

### Option A - Pilote contrôlé 12 semaines

| Poste | Montant HT |
|---|---:|
| Cadrage, architecture et backlog | 4 500 000 |
| Corpus initial, FAQ, intents et RAG | 7 500 000 |
| Backend assistant texte + orchestration IA | 8 500 000 |
| Interface web / widget + branding Moov | 6 500 000 |
| Voix française + fallback vocal | 4 500 000 |
| Supervision initiale, tests et documentation | 5 000 000 |
| Formation et transfert de compétences | 2 500 000 |
| **Total Option A** | **39 000 000** |

### Option B - Industrialisation complète recommandée

| Lot | Description | Montant HT |
|---|---|---:|
| Lot 0 | Cadrage et conception détaillée | 4 500 000 |
| Lot 1 | Assistant FAQ/RAG et socle conversationnel | 18 500 000 |
| Lot 2 | Interface web, mini-app et voix | 14 000 000 |
| Lot 3 | Escalade, ticketing et supervision | 11 500 000 |
| Lot 4 | Intégrations Moov Money et transactions conversationnelles | 22 000 000 |
| Lot 5 | Langues locales, optimisation IA et corpus | 8 500 000 |
| Lot 6 | Sécurité, recette, déploiement et formation | 7 500 000 |
| **Total Option B** |  | **86 500 000** |

### Maintenance et amélioration continue

| Service | Montant HT |
|---|---:|
| MCO standard : supervision, correctifs, petites évolutions, support mensuel | 2 950 000 / mois |
| Forfait annuel MCO standard | 35 400 000 |
| Extension SLA renforcé, astreinte ou exploitation 24/7 | Sur devis |

### Options complémentaires

| Option | Montant HT indicatif |
|---|---:|
| Intégration WhatsApp Business API | 8 000 000 |
| Canal SMS intelligent | 6 500 000 |
| KYC assisté avec OCR documentaire | 12 000 000 |
| Analytics avancé et segmentation commerciale | 9 500 000 |
| Audit sécurité tiers et remédiations | Sur devis |
| Hébergement cloud managé | Selon fournisseur et volumétrie |

---

## 12. Modalités de paiement

Proposition de cadencement :

- 40 % à la commande ;
- 30 % à la livraison de la version de recette ;
- 20 % après validation des tests utilisateurs ;
- 10 % à la mise en production ou remise finale des livrables.

Pour le pilote, un paiement en trois échéances peut être appliqué :

- 50 % à la commande ;
- 30 % à mi-parcours ;
- 20 % à la livraison finale du pilote.

---

## 13. Hypothèses et prérequis

La proposition repose sur les hypothèses suivantes :

- Moov met à disposition les documents, FAQ, tarifs, procédures, scripts centre d'appel et règles métier nécessaires ;
- les accès aux API Moov Money sont disponibles en environnement de test ;
- les équipes sécurité, conformité et IT sont mobilisées aux jalons de validation ;
- les canaux externes, notamment WhatsApp Business, disposent des comptes, validations Meta et contrats opérateurs requis ;
- les parcours transactionnels sensibles sont soumis à authentification forte côté Moov ;
- les hébergements, licences cloud, coûts LLM/STT/TTS et frais de messagerie peuvent être pris en charge directement par Moov ou refacturés selon accord.

Hors périmètre sauf mention expresse :

- acquisition ou coût récurrent des licences tierces ;
- certification réglementaire externe ;
- exploitation 24/7 avec astreinte ;
- intégration à des systèmes non documentés ou sans API ;
- production d'un corpus complet en langues locales sans collecte et validation linguistique dédiée.

---

## 14. Livrables finaux

À l'issue du projet, Ogooué AI remettra :

- code source applicatif sur dépôt validé ;
- documentation d'architecture ;
- documentation API ;
- guide d'exploitation ;
- guide d'administration du corpus ;
- matrice d'intentions ;
- jeux de tests fonctionnels ;
- rapport de recette ;
- tableau de bord de pilotage ;
- support de formation ;
- plan MCO et amélioration continue.

---

## 15. Risques et mesures de maîtrise

| Risque | Impact | Mesure proposée |
|---|---|---|
| Corpus incomplet ou non validé | Réponses imprécises | Atelier métier, validation documentaire, versioning du corpus |
| Retard d'accès aux API | Décalage intégrations | Mocks API, contrats OpenAPI, environnement de recette dédié |
| Complexité conformité transactionnelle | Retard sur transactions | Découpage en consultation, préparation, puis exécution sécurisée |
| Faible qualité en langues locales | Expérience dégradée | Démarrage français, collecte progressive, validation linguistique |
| Charge élevée en production | Performance insuffisante | tests de charge, monitoring, architecture scalable |
| Hallucinations IA | Risque réputationnel | RAG strict, critique de réponse, seuil de confiance, escalade humaine |

---

## 16. Prochaine étape proposée

Ogooué AI recommande d'organiser un atelier de cadrage de 2 à 3 heures avec les parties prenantes Moov pour :

- valider les cas d'usage prioritaires ;
- confirmer les canaux du pilote ;
- identifier les API disponibles ;
- préciser les contraintes sécurité et conformité ;
- choisir entre l'Option A pilote et l'Option B industrialisation ;
- arrêter le calendrier contractuel.

---

## 17. Conclusion

Moov Assist peut devenir un levier concret d'amélioration de l'expérience client, de réduction des coûts de support et de différenciation commerciale pour Moov Money.

Ogooué AI propose une trajectoire maîtrisée : livrer vite un assistant utile, tester avec des utilisateurs réels, mesurer les résultats, puis industrialiser les intégrations critiques dans un cadre sécurisé et gouverné.

Nous sommes prêts à accompagner Moov Africa Gabon Telecom et Moov Money SA de bout en bout : cadrage, conception, développement, intégration, déploiement, formation et maintenance.

---

## Sources et documents de référence

- Cahier des charges fourni : **Projet Kimba Connect - Chatbot IA : Moov Assist**, référence CDC-MM-BOT-2026-03, juin 2026.
- Proposition commerciale Ogooué AI fournie : **Proposition_Commerciale_OGOOUE_AI_Version_Finale.docx**.
- Documentation projet locale : **docs/ARCHITECTURE_ASSISTANT.md**.
- Site public Ogooué AI : https://ogooueia.com/contact?solution=rpa-admin.
