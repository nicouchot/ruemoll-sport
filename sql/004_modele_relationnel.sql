-- Modèle relationnel (phase 1). À exécuter dans ruemoll_sport avec un compte administrateur,
-- après avoir exporté la base. Uniquement des créations : les tables existantes ne sont pas modifiées,
-- les archives de la table « saisons » restent la copie de secours. Description : docs/MODELE.md.
--
-- Colonnes « donnees » : élément importé, en JSON compressé (gzip). Un réimport les met à jour.
-- Colonnes « ajustements » : modifications de l'utilisateur, jamais touchées par un import.
SET NAMES utf8mb4;

-- Ce qui n'est pas dans le calendrier d'une saison : informations, paramètres, coachs, catalogue, semaines.
CREATE TABLE IF NOT EXISTS saison_contextes (
    user_id    INT UNSIGNED      NOT NULL,
    annee      SMALLINT UNSIGNED NOT NULL,
    libelle    VARCHAR(190)      NOT NULL,
    donnees    LONGBLOB          NOT NULL,
    updated_at DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, annee),
    CONSTRAINT fk_contextes_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE = InnoDB;

-- Configuration d'allure du coureur : zones communes Z1 à Z7, zones FC, allures spécifiques,
-- table RPE vers zone et références actuelles.
CREATE TABLE IF NOT EXISTS config_allures (
    user_id     INT UNSIGNED NOT NULL PRIMARY KEY,
    donnees     LONGBLOB     NOT NULL,
    ajustements LONGBLOB     NULL,
    updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_config_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE = InnoDB;

-- Périodes de préparation : phase d'une saison et période d'allures partagent le même identifiant.
CREATE TABLE IF NOT EXISTS periodes (
    id          INT UNSIGNED      NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id     INT UNSIGNED      NOT NULL,
    ref         VARCHAR(120)      CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    nom         VARCHAR(190)      NOT NULL,
    debut       DATE              NULL,
    fin         DATE              NULL,
    vma_kmh     DECIMAL(4, 2)     NULL,
    fc_max_bpm  SMALLINT UNSIGNED NULL,
    am_temps    VARCHAR(12)       NULL,
    saison_phase SMALLINT UNSIGNED NULL,
    phase       LONGBLOB          NULL,
    allures     LONGBLOB          NULL,
    ajustements LONGBLOB          NULL,
    ordre       INT UNSIGNED      NOT NULL DEFAULT 0,
    ordre_phase INT UNSIGNED      NOT NULL DEFAULT 0,
    UNIQUE KEY uq_periodes_ref (user_id, ref),
    KEY ix_periodes_dates (user_id, debut, fin),
    CONSTRAINT fk_periodes_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE = InnoDB;

-- Bibliothèque : un modèle et ses versions. Une version n'est jamais modifiée.
CREATE TABLE IF NOT EXISTS modeles (
    id         INT UNSIGNED  NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id    INT UNSIGNED  NOT NULL,
    ref        VARCHAR(120)  CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
    nom        VARCHAR(190)  NOT NULL,
    categorie  VARCHAR(120)  NULL,
    sport      VARCHAR(60)   NULL,
    visibilite ENUM('personnel', 'partage') NOT NULL DEFAULT 'personnel',
    etat       ENUM('brouillon', 'valide')  NOT NULL DEFAULT 'brouillon',
    origine    VARCHAR(20)   NOT NULL DEFAULT 'saisie',
    created_at DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_modeles_ref (user_id, ref),
    CONSTRAINT fk_modeles_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE = InnoDB;

CREATE TABLE IF NOT EXISTS modele_versions (
    id         INT UNSIGNED      NOT NULL AUTO_INCREMENT PRIMARY KEY,
    modele_id  INT UNSIGNED      NOT NULL,
    numero     SMALLINT UNSIGNED NOT NULL,
    donnees    LONGBLOB          NOT NULL,
    created_at DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_versions_numero (modele_id, numero),
    CONSTRAINT fk_versions_modele FOREIGN KEY (modele_id) REFERENCES modeles (id) ON DELETE CASCADE
) ENGINE = InnoDB;

-- Séances et compétitions prévues.
CREATE TABLE IF NOT EXISTS seances_planifiees (
    id                INT UNSIGNED      NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id           INT UNSIGNED      NOT NULL,
    ref               VARCHAR(80)       CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    saison            SMALLINT UNSIGNED NOT NULL,
    nature            ENUM('seance', 'competition') NOT NULL DEFAULT 'seance',
    date_seance       DATE              NOT NULL,
    titre             VARCHAR(255)      NOT NULL DEFAULT '',
    sport             VARCHAR(60)       NULL,
    origine           VARCHAR(20)       NOT NULL,
    realisee_ref      VARCHAR(80)       CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
    modele_version_id INT UNSIGNED      NULL,
    periode_ref       VARCHAR(120)      CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
    periode_choisie   TINYINT(1)        NOT NULL DEFAULT 0,
    duree_s           INT UNSIGNED      NULL,
    distance_km       DECIMAL(7, 3)     NULL,
    denivele_m        INT UNSIGNED      NULL,
    estimation        VARCHAR(20)       NULL,
    ajustee           TINYINT(1)        NOT NULL DEFAULT 0,
    a_recalculer      TINYINT(1)        NOT NULL DEFAULT 0,
    envoyee_le        DATETIME          NULL,
    references_copie  LONGBLOB          NULL,
    donnees           LONGBLOB          NOT NULL,
    ajustements       LONGBLOB          NULL,
    ordre             INT UNSIGNED      NOT NULL DEFAULT 0,
    updated_at        DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_planifiees_ref (user_id, ref),
    KEY ix_planifiees_date (user_id, date_seance),
    KEY ix_planifiees_saison (user_id, saison, ordre),
    CONSTRAINT fk_planifiees_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT fk_planifiees_version FOREIGN KEY (modele_version_id) REFERENCES modele_versions (id) ON DELETE SET NULL
) ENGINE = InnoDB;

-- Séances et compétitions réalisées.
CREATE TABLE IF NOT EXISTS seances_realisees (
    id            INT UNSIGNED      NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id       INT UNSIGNED      NOT NULL,
    ref           VARCHAR(80)       CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    saison        SMALLINT UNSIGNED NOT NULL,
    nature        ENUM('seance', 'competition') NOT NULL DEFAULT 'seance',
    date_seance   DATE              NOT NULL,
    heure         VARCHAR(8)        NULL,
    titre         VARCHAR(255)      NOT NULL DEFAULT '',
    sport         VARCHAR(60)       NULL,
    origine       VARCHAR(20)       NOT NULL,
    planifiee_ref VARCHAR(80)       CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
    duree_s       INT UNSIGNED      NULL,
    distance_km   DECIMAL(7, 3)     NULL,
    denivele_m    INT UNSIGNED      NULL,
    fc_moy        SMALLINT UNSIGNED NULL,
    rpe           DECIMAL(3, 1)     NULL,
    donnees       LONGBLOB          NOT NULL,
    ajustements   LONGBLOB          NULL,
    ordre         INT UNSIGNED      NOT NULL DEFAULT 0,
    updated_at    DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_realisees_ref (user_id, ref),
    KEY ix_realisees_date (user_id, date_seance),
    KEY ix_realisees_saison (user_id, saison, ordre),
    CONSTRAINT fk_realisees_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE = InnoDB;

-- Autres éléments du calendrier : notes, questionnaires, métriques du jour.
CREATE TABLE IF NOT EXISTS evenements (
    id          INT UNSIGNED      NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id     INT UNSIGNED      NOT NULL,
    ref         VARCHAR(80)       CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    saison      SMALLINT UNSIGNED NOT NULL,
    type        VARCHAR(40)       NOT NULL,
    date_evt    DATE              NOT NULL,
    origine     VARCHAR(20)       NOT NULL,
    donnees     LONGBLOB          NOT NULL,
    ajustements LONGBLOB          NULL,
    ordre       INT UNSIGNED      NOT NULL DEFAULT 0,
    UNIQUE KEY uq_evenements_ref (user_id, ref),
    KEY ix_evenements_saison (user_id, saison, ordre),
    CONSTRAINT fk_evenements_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE = InnoDB;

-- Objectifs et compétitions de la liste « Objectifs ».
CREATE TABLE IF NOT EXISTS objectifs (
    id            INT UNSIGNED      NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id       INT UNSIGNED      NOT NULL,
    ref           VARCHAR(190)      CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    liste         VARCHAR(40)       NOT NULL,
    saison        SMALLINT UNSIGNED NOT NULL,
    date_objectif DATE              NULL,
    nom           VARCHAR(255)      NOT NULL,
    origine       VARCHAR(20)       NOT NULL,
    donnees       LONGBLOB          NOT NULL,
    ajustements   LONGBLOB          NULL,
    ordre         INT UNSIGNED      NOT NULL DEFAULT 0,
    UNIQUE KEY uq_objectifs_ref (user_id, saison, ref),
    CONSTRAINT fk_objectifs_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE = InnoDB;

-- Métriques quotidiennes extraites du calendrier, pour la vue de charge.
CREATE TABLE IF NOT EXISTS metriques (
    user_id   INT UNSIGNED NOT NULL,
    date_jour DATE         NOT NULL,
    nom       VARCHAR(80)  NOT NULL,
    valeur    VARCHAR(80)  NOT NULL,
    origine   VARCHAR(20)  NOT NULL,
    PRIMARY KEY (user_id, date_jour, nom),
    CONSTRAINT fk_metriques_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE = InnoDB;
