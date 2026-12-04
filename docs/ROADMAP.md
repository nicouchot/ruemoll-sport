# Feuille de route

## Objectif
Gérer individuellement (sans coach pour le moment) une planification d'entraînement en course à pied et trail :
import initial (fichiers Nolio, Strava ou Garmin, puis API), bibliothèque de séances (personnelle, partagée,
création à la volée), planification à la semaine ou au mois avec la charge du coureur, propositions assistées par
une IA générative, envoi sur Garmin, lien entre modèle, séance planifiée et séance réalisée. En annexe :
sauvegarde et synchronisation (Strava, Garmin, Google Drive) et enrichissement des séances réalisées.

La conception de la bibliothèque de séances est détaillée dans [BIBLIOTHEQUE.md](BIBLIOTHEQUE.md).

## Contraintes à respecter
- **Strava** : sa politique API (1er juin 2026) interdit l'usage des données par une IA, limite le cache à 7 jours
  et demande un abonnement. Rien de central ne repose sur cette API. L'import de l'archive téléchargée par
  l'utilisateur est à étudier, conditions à vérifier. L'origine de chaque donnée est tracée.
- **Garmin** : accès à l'API soumis à approbation, éligibilité d'un particulier à confirmer. Repli : import de
  fichiers FIT et export de séance à copier sur la montre (à tester).
- **Nolio** : API en OAuth 2 (lecture et écriture des séances et compétitions). Viser la v2 ; la v1 ferme le
  30 juin 2027.
- **Santé et IA** : consentement, données minimales et pseudonymisées, plafond de coût, garde-fous de
  progression, chaque proposition validée par le coureur.

## Méthode
- Les choix d'ergonomie délicats sont soumis avant d'être développés.
- L'interface de planification commence par une étape de maquettage, validée avant tout développement.

## Phases

| Phase | Version | Contenu | Terminée quand |
|---|---|---|---|
| 0. Socle | 0.6 | Protection contre l'injection de script, en-têtes, sauvegarde et restauration de la base, environnement de test, tests, PHPStan | Une restauration a réussi |
| 1. Données et API | 0.7 | Modèle relationnel (modèle et versions, séance planifiée, réalisée, objectifs, périodes, métriques, origine) ; 7 zones communes et réglages par coureur ; moteur de calcul des allures en PHP ; conversion du catalogue en brouillons ; migration ; API PHP | L'interface actuelle fonctionne sur les nouvelles tables et le moteur donne les mêmes résultats que l'actuel |
| 2. Imports par fichier | 0.8 | FIT d'abord, puis exports Nolio et Garmin (tours, RPE, dénivelé) ; doublons ; rapprochement prévu / réalisé | Un nouveau compte s'initialise seul |
| 3a. Nouvelle interface et bibliothèque | 0.9 | Application monopage ; revue et validation des modèles convertis ; création et édition ; estimation du RPE d'après l'historique | La bibliothèque est validée et utilisable |
| 3b. Planification | 1.0 | Maquettage de l'interface et validation de l'ergonomie avant développement ; semaine et mois, ajout depuis le calendrier, ajustement d'une séance, allures figées et recalcul proposé, versions de modèle, charge ; reprise des écrans restants | Une préparation complète se planifie sans Nolio |
| 4. Partage | 1.1 | Catalogue commun de modèles en cibles relatives | Un second coureur réutilise une séance à ses allures |
| 5. API externes | 1.2 | Nolio, puis Garmin si accepté (cibles selon le modèle) ; jetons chiffrés, tâches planifiées | Synchronisation sans doublon |
| 6. Assistance IA | 1.3 | Création de modèle aidée, au format de la bibliothèque ; propositions selon charge, sommeil et objectif | Chaque proposition est expliquée et validée |
| 7. Annexes | au fil de l'eau | Sauvegarde Drive et Garmin, nouvelles métriques, pente en trail, sports autres que la course | |

L'environnement de test est différé : le développement se poursuit en production. La phase 1 modifiant la base,
un export vérifié précède chaque migration.

La demande d'accès Garmin et la création d'une application Nolio sont à lancer dès la phase 0.
Une revue de sécurité précède chaque mise en ligne, avec contrôle du cloisonnement entre comptes dès la phase 1.

## Avancement de la phase 1
Fait (0.7.0 à 0.7.2) : schéma relationnel, moteur d'allures en PHP vérifié contre l'interface, migration et
fusion, API lisant les nouvelles tables, migration depuis « Mes données », le tout vérifié sur base de test.
Reste : exécution du schéma et migration en production, écriture des réglages d'allure par coureur, estimation
du RPE d'après l'historique, conversion du catalogue en brouillons.

## À décider
- Framework de l'application monopage (proposition : Vue 3 avec Vite, API PHP sans framework ; Node sur le poste
  de développement, le NAS ne servant que les fichiers construits). Avant la phase 3a.
- Formule de charge, y compris pour les séances planifiées. Avant la phase 3b.
- Droits de publication et de modification du catalogue partagé. Avant la phase 4.
- Fournisseur d'IA et données transmises. Avant la phase 6.
