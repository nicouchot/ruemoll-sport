# Journal des modifications

## [0.7.3] - 2026-12-04

### Modifié
- Feuille de route : maquettage et validation de l'ergonomie avant l'interface de planification ; les choix
  d'ergonomie délicats sont soumis avant développement. Documentation seule.

## [0.7.2] - 2026-12-04

### Ajouté
- « Mes données » : bouton « Migrer mes données » une fois `sql/004` exécuté. La migration est annulée si une
  saison ou les allures ne se reconstituent pas à l'identique.
- `/api/sante.php` indique si les nouvelles tables sont présentes (`modele`).

### Modifié
- Une fois les données migrées, l'API les lit depuis les nouvelles tables ; imports, renommages et suppressions
  de saison y sont reportés dans la même transaction que la copie d'origine.

## [0.7.1] - 2026-12-04

### Sécurité
- L'accueil est servi par `index.php`, qui redirige HTTP vers HTTPS (301) et envoie HSTS ; auparavant le
  fichier statique répondait aussi en clair.

### Modifié
- `www/index.html` devient `www/interface.html` : l'adresse `/index.html` n'existe plus, et l'ouverture locale
  se fait sur `interface.html`.

## [0.7.0] - 2026-12-04

Début de la phase 1. Aucun changement visible : l'interface lit toujours les archives.

### Ajouté
- Modèle relationnel (`sql/004_modele_relationnel.sql`, `docs/MODELE.md`) : contextes de saison, configuration
  d'allure, périodes, modèles et versions, séances planifiées et réalisées, autres événements, objectifs, métriques.
- `Carnet` : migration des archives vers ces tables, fusion à chaque réimport sans toucher aux ajustements,
  reconstitution du JSON attendu par l'interface.
- `Allures` : moteur de calcul en PHP, comparé à celui de l'interface ; table RPE vers zone par défaut.
- Contrôles : `tests/carnet.php` et `tests/moteur.php`, ajoutés à `tools/verifier.sh`.

### Modifié
- Décisions de la phase 1 consignées dans `docs/BIBLIOTHEQUE.md` et `docs/ROADMAP.md`.

## [0.6.0] - 2026-12-04

### Sécurité
- Politique de contenu stricte sur l'interface ; le code passe de `index.html` à `assets/app.js`.
- Nettoyage de toute donnée lue (archives, imports, réglages) : balises, adresses, couleurs, identifiants.
- Infobulles affichées en texte ; plus aucun code dans les attributs ni de lien `javascript:`.
- Redirection en HTTPS et refus d'affichage dans un cadre pour l'interface.

### Ajouté
- Tests (`tests/`), analyse PHPStan niveau 8 (`phpstan.neon`) et contrôle unique `tools/verifier.sh`.
- Documentation `docs/SECURITE.md` et `docs/SAUVEGARDE.md`, requête `sql/verification_restauration.sql`.

### Modifié
- Corrections demandées par l'analyse : lecture des requêtes, compte disparu en cours de session.
- L'ouverture locale demande de garder le dossier `assets` à côté d'`index.html`.

## [0.5.1] - 2026-12-04

### Ajouté
- Documentation seule : feuille de route (`docs/ROADMAP.md`) et conception de la bibliothèque de séances
  (`docs/BIBLIOTHEQUE.md`).

## [0.5.0] - 2026-12-04

### Modifié
- Le titre du bandeau ramène au Tableau de bord de la saison la plus récente déjà commencée.
- « Objectifs » devient une liste unique, toutes saisons, l'objectif le plus récent en haut, présentée comme le
  catalogue : tableau par saison repliable, détail au clic, choix « Toutes les saisons » ou une saison, texte,
  sport, statut, priorité et distance. Les « objectifs suivants » de Nolio à venir y sont intégrés.
- Le menu « Allures affichées » passe dans « Zones et allures spécifiques » et recalcule les zones, allures et
  l'aperçu avec la période choisie. Ses périodes se lisent « Saison - Période », la plus récente en haut.

### Ajouté
- Bouton « Aujourd'hui » dans le Calendrier.
- Création, modification et suppression d'objectifs, avec saisie du résultat à partir de la date de la course ;
  ils apparaissent dans le calendrier et les volumes (réglage `nolio_objectifs`).
- Export JSON de la liste des objectifs.

## [0.4.0] - 2026-12-04

### Modifié
- « Paramètres » s'ouvre sur une section « Saisons et préparations » : une carte par saison, la plus récente
  en haut, avec ses dates et ses périodes de préparation, les plus récentes en haut, en colonnes alignées.
- Les phases de saison et les périodes d'allures sont réunies en une seule « période de préparation »
  (nom, objectif, dates, objectif marathon, VMA, FC max, couleur). Quand leurs dates différaient, celles de
  la phase sont retenues : des séances peuvent donc sortir d'une préparation ou en changer.
- La colonne « Allure marathon » devient « Objectif marathon ».
- La ligne « Actuel » disparaît : les allures actuelles sont celles de la période la plus récente commencée.
- « Hors phase » devient « Hors préparation ».

### Ajouté
- Création d'une saison (année civile) et modification des dates de chaque saison ; les séances restées hors
  dates sont conservées et comptées.
- Création, modification, suppression et rétablissement des périodes. Les chevauchements sont refusés ;
  les trous sont permis. Un changement de dates annonce le nombre de séances qui changent de période.
- Date de fin facultative : la période sans fin affiche « aujourd'hui » ; en créer une nouvelle la termine la veille.
- Réglages `nolio_saisons` et `nolio_periodes_retirees`. Les saisies sont conservées lors d'un réimport d'archive.

## [0.3.0] - 2026-12-04

### Modifié
- L'application s'appelle « Carnet d'entraînement ».
- Les écrans « Objectifs & compétitions » et « Allures & paramètres » deviennent « Objectifs » et « Paramètres ».
- Bandeau en haut de toutes les pages : titre à gauche, à droite deux onglets « Entraînement » et nom de
  l'utilisateur, chacun avec son menu d'accès rapide (▾). Chaque onglet a sa navigation latérale ; les liens
  de compte et la déconnexion quittent le menu de l'interface.
- La liste des saisons quitte le menu latéral : elle est placée en haut à gauche du Tableau de bord,
  des Métriques santé et des Objectifs.
- Calendrier : la navigation par mois et par année change de saison automatiquement.
- Catalogue et Recherche : filtre « Toutes les saisons » ou une saison ; la recherche porte par défaut sur toutes.
- Paramètres : les zones et allures spécifiques sont communes à toutes les saisons ; la VMA, la FC max
  et l'allure marathon se règlent uniquement par période. Le bloc « Références » et le bouton
  « Revenir aux valeurs AAAA » disparaissent ; « Annuler mes modifications des zones » n'apparaît qu'après
  une modification. Une séance hors période garde les références de l'archive de son année.
- Sur le site, les exports d'archive complète (utiles à la seule ouverture locale) ne sont plus proposés.

### Ajouté
- `www/assets/bandeau.css` et `www/assets/bandeau.js`, communs à l'interface et aux pages de comptes.
- Réglage `nolio_zones` (remplace les réglages par saison `nolio_params_edit:*`, qui ne sont plus lus).

## [0.2.0] - 2026-12-04

### Modifié
- Sur le site, les réglages et saisies de l'interface (séances planifiées, périodes d'allures ajoutées
  ou modifiées, catégories et sports corrigés, paramètres de saison, préférences d'affichage) sont
  enregistrés dans le compte et non plus dans le navigateur : on les retrouve d'un appareil à l'autre.
- Textes de l'interface adaptés (« dans votre compte »). L'ouverture locale sans serveur est inchangée.

### Ajouté
- `www/api/preferences.php` et `_include/Preferences.class.php` (table `preferences` existante, aucune migration SQL) :
  jeton CSRF en en-tête, clés contrôlées, 900 000 octets au plus par réglage, 200 réglages par compte.
- Reprise automatique, à la première visite de chaque navigateur, de ce qui y était enregistré
  (fusion sans écraser le compte ; les valeurs d'origine restent dans le navigateur).
- File d'attente en cas de coupure ou de session expirée, avec un message à l'écran et renvoi ultérieur.

## [0.1.0] - 2026-12-04

### Modifié
- Seuls les fichiers utilisés par l'interface restent dans `www/`.
- Extractions brutes et `organisation_catalogue.json` déplacés dans `private/data-brut/`.
- `LISEZMOI.txt` déplacé dans `docs/` et mis à jour.
- `Lancer_interface.command` déplacé dans `tools/` ; il sert désormais `www/`.

### Ajouté
- `README.md`, `CHANGELOG.md`, `VERSION`, `.gitignore`.
- Profil PHP 8.4 et service Web `sport-ruemoll-prod` dans Web Station (PHP 8.4.28 vérifié à l'exécution) ;
  le portail `sport.ruemoll.com` quitte le conteneur PHP 8.5.9 `sport`.
- Certificat Let's Encrypt `sport.ruemoll.com` (échéance le 2027-03-04).
- `www/.user.ini` : fuseau horaire `Europe/Paris`.
- Socle base de données : schéma SQL, modèle de configuration, connexion PDO (`_include/`),
  contrôle `www/api/sante.php`, `docs/INSTALL.md`.
- Comptes utilisateurs : connexion, déconnexion, premier administrateur (clé `config/installation.cle`),
  gestion des comptes par l'administrateur, changement de mot de passe ; jeton CSRF, limitation des
  essais, expiration après 2 h d'inactivité, HTTPS forcé et HSTS sur les pages PHP.
- Page « Mes données » : import des archives de saison, allures et itinéraires (contrôle du format,
  remplacement sur demande), renommage, suppression, téléchargement ; données cloisonnées par compte.
- Prénom et nom séparés (`sql/002_prenom.sql`), modifiables dans « Mon compte ».
- Pages de comptes alignées sur le style de l'interface (menu latéral, cartes, thème clair/sombre).
- Correction : erreur 500 à l'import des gros fichiers (limite MariaDB de 1 Mo par envoi) ; données
  enregistrées compressées (`sql/003_donnees_compressees.sql`), refus de la base signalé à l'écran.
- Interface branchée sur la base (`api/donnees.php`) : connexion obligatoire, saisons et libellés du
  compte, accès à « Mes données », « Mon compte » et à la déconnexion depuis le menu. L'ouverture
  locale à partir de fichiers reste possible.
- Interface rendue générique : prénom du compte au lieu d'un prénom codé en dur, références
  personnelles retirées ; réglages du navigateur séparés par compte.
- Les fichiers de données quittent `www/` : plus aucune donnée d'entraînement n'est servie sans
  connexion.

### Dépôt
- Données personnelles tenues hors du dépôt : `private/`, archives, `www/saisons.js` (modèle
  `www/saisons.sample.js` ajouté) ; `docs/LISEZMOI.txt` rendu générique.
