-- À exécuter une fois dans phpMyAdmin avec un compte administrateur.
-- Remplacer A_REMPLACER par un mot de passe long, sans enregistrer ce fichier avec le mot de passe.
CREATE DATABASE IF NOT EXISTS ruemoll_sport CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'ruemoll_sport'@'localhost' IDENTIFIED BY 'A_REMPLACER';
-- L'application ne manipule que les données : la structure se modifie avec un compte administrateur.
GRANT SELECT, INSERT, UPDATE, DELETE ON ruemoll_sport.* TO 'ruemoll_sport'@'localhost';
