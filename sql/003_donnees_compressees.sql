-- Les données sont enregistrées compressées (gzip) : MariaDB limite chaque envoi à max_allowed_packet,
-- fixé à 1 Mo sur certains NAS. Le format JSON est contrôlé par l'application avant enregistrement.
-- Les lignes déjà présentes (non compressées) restent lisibles. À exécuter avec un compte administrateur.
ALTER TABLE saisons   MODIFY donnees LONGBLOB NOT NULL;
ALTER TABLE documents MODIFY donnees LONGBLOB NOT NULL;
