# Installation

## Prérequis
PHP 8.4 avec `pdo_mysql`, MariaDB 10.11, racine web pointée sur `www/`.

## Base de données
1. Dans phpMyAdmin (compte administrateur), onglet SQL : exécuter `sql/000_creation_base.exemple.sql`
   après avoir remplacé `A_REMPLACER` par un mot de passe long. Ne pas enregistrer le fichier avec ce mot de passe.
2. Sélectionner la base `ruemoll_sport`, puis importer `sql/001_schema.sql`, `sql/002_prenom.sql`, `sql/003_donnees_compressees.sql` et
   `sql/004_modele_relationnel.sql`. Sur une base existante, l'exporter avant d'ajouter un schéma.

## Configuration
1. Copier `config/config.sample.php` en `config/config.php` (ignoré par Git).
2. Y renseigner le mot de passe.

## Premier compte
1. Créer `config/installation.cle` contenant une longue chaîne aléatoire (`openssl rand -hex 24`).
2. Ouvrir `/installation.php`, saisir cette clé puis les informations de l'administrateur.
3. La page disparaît dès qu'un compte existe ; supprimer ensuite le fichier de clé s'il subsiste.

Les autres comptes sont créés par l'administrateur (`/utilisateurs.php`).

## Contrôles de développement
`sh tools/verifier.sh` demande PHP et `tools/phpstan.phar` (hors Git), à télécharger depuis les versions
officielles : https://github.com/phpstan/phpstan/releases. Sécurité : `docs/SECURITE.md` ; sauvegarde :
`docs/SAUVEGARDE.md`.

## Vérification
`/api/sante.php` doit répondre `{"base":"ok","modele":"présent"}` (`absent` : `sql/004` non exécuté). Autres réponses : `non configurée` (pas de `config.php`),
`schéma incomplet` (tables manquantes), `erreur` (connexion impossible, détail dans le journal PHP).
