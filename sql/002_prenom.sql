-- Sépare le prénom du nom. À exécuter avec un compte administrateur sur la base ruemoll_sport.
ALTER TABLE users ADD COLUMN IF NOT EXISTS prenom VARCHAR(120) NOT NULL DEFAULT '' AFTER email;
