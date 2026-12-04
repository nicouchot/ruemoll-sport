-- Schéma initial. À importer dans la base ruemoll_sport avec un compte administrateur.
SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS users (
    id            INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    email         VARCHAR(190) NOT NULL,
    nom           VARCHAR(120) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role          ENUM('admin', 'user') NOT NULL DEFAULT 'user',
    actif         TINYINT(1)   NOT NULL DEFAULT 1,
    created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_login_at DATETIME     NULL,
    UNIQUE KEY uq_users_email (email)
) ENGINE = InnoDB;

-- Une archive d'entraînement par utilisateur et par saison, au format JSON de l'interface.
CREATE TABLE IF NOT EXISTS saisons (
    id         INT UNSIGNED      NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id    INT UNSIGNED      NOT NULL,
    annee      SMALLINT UNSIGNED NOT NULL,
    libelle    VARCHAR(190)      NOT NULL,
    donnees    LONGTEXT          NOT NULL CHECK (JSON_VALID(donnees)),
    updated_at DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_saisons_user_annee (user_id, annee),
    CONSTRAINT fk_saisons_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE = InnoDB;

-- Documents communs aux saisons d'un utilisateur.
CREATE TABLE IF NOT EXISTS documents (
    user_id    INT UNSIGNED                    NOT NULL,
    type       ENUM('allures', 'itineraires')  NOT NULL,
    donnees    LONGTEXT                        NOT NULL CHECK (JSON_VALID(donnees)),
    updated_at DATETIME                        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, type),
    CONSTRAINT fk_documents_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE = InnoDB;

-- Modifications aujourd'hui gardées dans le navigateur (clé / valeur JSON).
CREATE TABLE IF NOT EXISTS preferences (
    user_id    INT UNSIGNED NOT NULL,
    cle        VARCHAR(190) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    valeur     LONGTEXT     NOT NULL CHECK (JSON_VALID(valeur)),
    updated_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, cle),
    CONSTRAINT fk_preferences_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE = InnoDB;

CREATE TABLE IF NOT EXISTS login_attempts (
    id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    ip           VARCHAR(45)     NOT NULL,
    email        VARCHAR(190)    NOT NULL,
    reussie      TINYINT(1)      NOT NULL,
    tentee_le    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY ix_attempts_ip (ip, tentee_le),
    KEY ix_attempts_email (email, tentee_le)
) ENGINE = InnoDB;
