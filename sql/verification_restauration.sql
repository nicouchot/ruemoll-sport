-- Contrôle d'une restauration (docs/SAUVEGARDE.md) : exécuter sur la base d'origine puis sur la base
-- restaurée, dans phpMyAdmin, et comparer les deux résultats. Lecture seule.
SELECT 'users' AS table_controlee, COUNT(*) AS lignes, COALESCE(SUM(CRC32(CONCAT_WS('|', id, email, password_hash))), 0) AS empreinte FROM users
UNION ALL
SELECT 'saisons', COUNT(*), COALESCE(SUM(CRC32(CONCAT(user_id, '|', annee, '|', LENGTH(donnees), '|', CRC32(donnees)))), 0) FROM saisons
UNION ALL
SELECT 'documents', COUNT(*), COALESCE(SUM(CRC32(CONCAT(user_id, '|', type, '|', LENGTH(donnees), '|', CRC32(donnees)))), 0) FROM documents
UNION ALL
SELECT 'preferences', COUNT(*), COALESCE(SUM(CRC32(CONCAT(user_id, '|', cle, '|', CRC32(valeur)))), 0) FROM preferences;
