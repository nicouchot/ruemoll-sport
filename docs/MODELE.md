# Modèle de données (phase 1)

Schéma : `sql/004_modele_relationnel.sql`. Objets et règles de la bibliothèque : `BIBLIOTHEQUE.md`.

## Bascule progressive
1. Les nouvelles tables sont créées à côté des anciennes (aucune table existante n'est modifiée).
2. La migration recopie les archives dans ces tables ; elles deviennent la référence.
3. L'API reconstruit le format JSON actuel : les écrans ne changent pas.
4. Les archives (`saisons`, `documents`) sont gardées comme copie de secours jusqu'à la nouvelle interface (phase 3).

Les modifications faites à l'écran restent dans `preferences` tant que l'API d'écriture correspondante
n'existe pas ; elles rejoignent ensuite la colonne `ajustements` ou la table concernée.

## Mise en service
1. Exporter la base, puis exécuter `sql/004_modele_relationnel.sql` dans phpMyAdmin.
2. Dans « Mes données », « Migrer mes données » (une fois par compte). Tout est annulé si la reconstitution
   diffère des archives.

Avant la migration, ou sans les tables, le site lit les archives. Après, l'API lit les nouvelles tables ;
« Télécharger » restitue toujours le dernier fichier importé. Supprimer une saison la retire aussi des tables.

## Tables

| Table | Contenu | Identifiant d'import |
|---|---|---|
| `saison_contextes` | par saison : informations, paramètres, coachs, catalogue, semaines | année |
| `config_allures` | zones Z1 à Z7, zones FC, allures spécifiques, table RPE → zone, références actuelles | un par coureur |
| `periodes` | période de préparation : phase d'une saison et période d'allures réunies | identifiant de la phase |
| `modeles`, `modele_versions` | bibliothèque ; une version n'est jamais modifiée | identifiant de variante du catalogue |
| `seances_planifiees` | séances et compétitions prévues | identifiant de l'événement |
| `seances_realisees` | séances et compétitions réalisées, mesures principales en colonnes | identifiant de l'événement |
| `evenements` | notes, questionnaires, métriques du jour | identifiant de l'événement |
| `objectifs` | listes d'objectifs des saisons | saison et identifiant (ou date et nom) |
| `metriques` | une ligne par jour et par métrique | date et nom |

Les séances prévue et réalisée sont liées par leurs identifiants d'import (`realisee_ref`, `planifiee_ref`) :
le lien survit à un réimport.

## Import et fusion
- Un élément importé est reconnu par son identifiant et mis à jour (`donnees`).
- Ses ajustements (`ajustements`) et les éléments créés dans l'application ne sont jamais modifiés ni supprimés.
- Un élément absent du nouveau fichier est conservé.
- Chaque ligne garde son `origine` (nolio, strava, feuille, saisie…), les conditions d'usage différant selon la source.

## Données volumineuses
MariaDB limite chaque envoi à 1 Mo sur le NAS : les colonnes `donnees` sont en JSON compressé (gzip) et chaque
élément est enregistré séparément.

## Calcul des allures
- Période appliquée à une séance : celle qui contient sa date, avec choix manuel possible
  (`periode_choisie`) ; hors période, les références actuelles.
- Table RPE → zone par défaut : 1-2 = Z1, 3-4 = Z2, 5-6 = Z3, 7 = Z4, 8 = Z5, 9 = Z6, 10 = Z7, réglable.
- La séance planifiée garde une copie des références utilisées (`references_copie`).
