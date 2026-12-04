# ruemoll-sport

« Carnet d'entraînement » : archive et suivi de saisons d'entraînement, servi sur `sport.ruemoll.com`.

## Structure

| Dossier | Contenu |
|---|---|
| `www/` | Racine web : accueil (`index.php`) et interface (`interface.html`), pages de comptes et `api/` ; aucune donnée |
| `_include/` | Classes PHP |
| `config/` | Configuration locale (`config.php`, hors Git) et son modèle |
| `sql/` | Création de la base et schéma |
| `private/` | Fichiers non publiés, hors Git (données, extractions brutes) |
| `tools/` | Lanceur local pour Mac, contrôles (`verifier.sh`) |
| `tests/` | Tests des classes PHP, du modèle relationnel, du moteur d'allures et du nettoyage des données |
| `docs/` | Documentation d'usage de l'interface (`LISEZMOI.txt`) |

La feuille de route est dans `docs/ROADMAP.md`, la conception de la bibliothèque de séances dans
`docs/BIBLIOTHEQUE.md`, le modèle de données dans `docs/MODELE.md`. L'installation est décrite dans `docs/INSTALL.md`. La version courante est dans `VERSION`, l'historique dans `CHANGELOG.md`.

## Pile technique

- Interface HTML/JavaScript sans dépendance, alimentée par la base après connexion.
- PHP 8.4 sans framework (classes dans `_include/`), MariaDB 10.11, Nginx sur un NAS Synology
  (service Web Station `sport-ruemoll-prod`). `www/.user.ini` fixe le fuseau horaire.

## Comptes

`/connexion.php`, `/compte.php` et, pour les administrateurs, `/utilisateurs.php`. Pas d'inscription libre.
Chacun gère son plan ; il n'y a pas de rôle coach. `/donnees.php` importe les archives de saison,
allures et itinéraires ; un import direct depuis Nolio reste à étudier.

## Interface

Bandeau commun (`assets/bandeau.css` et `.js`) à `interface.html` et aux pages PHP ; la liste des écrans est
reprise dans `Web::ECRANS` pour l'accès rapide depuis les pages de comptes. Les zones et allures spécifiques
sont communes à toutes les saisons ; les références (VMA, FC max, objectif marathon) dépendent de la période
de préparation. Saisons (années civiles) et périodes se gèrent dans « Paramètres » ; les saisies sont
enregistrées à part des archives importées et priment sur elles.

## Objectifs

Liste unique de toutes les saisons : compétitions des archives, objectifs suivants de Nolio et objectifs créés
dans l'application (avec leur résultat), enregistrés par compte à part des archives.

## Réglages et saisies

Sur le site, ils sont enregistrés par compte (table `preferences`, `/api/preferences.php`). Les modifications
non confirmées restent en attente dans le navigateur et sont renvoyées ensuite. Entre deux appareils,
la dernière écriture d'un réglage l'emporte.

## Données

Les données d'entraînement et de santé sont en base et ne sont pas versionnées. Elles s'importent par
« Mes données ». En ouverture locale sans serveur PHP, l'interface demande de choisir une archive
(ou charge les fichiers décrits dans `docs/LISEZMOI.txt` s'ils sont posés à côté d'`interface.html`).
