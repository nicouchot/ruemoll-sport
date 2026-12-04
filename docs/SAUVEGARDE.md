# Sauvegarde et restauration

La base est sauvegardée par la tâche Hyper Backup existante du NAS.

## À vérifier dans DSM
Hyper Backup › la tâche › modifier :
- l'application **MariaDB 10** est cochée (sinon la base n'est pas sauvegardée) ;
- le dossier partagé `web` est inclus (code, `config/config.php`, `private/`) ;
- la rotation des versions est activée et la destination n'est pas sur le même volume.

## Test de restauration
Ne **pas** utiliser « Restaurer l'application MariaDB » pour essayer : cela remplace toutes les bases du NAS.

1. phpMyAdmin (administrateur) › base `ruemoll_sport` › Exporter (SQL, compression gzip).
2. Créer une base `ruemoll_sport_restauration`, puis y importer ce fichier.
3. Exécuter `sql/verification_restauration.sql` sur les deux bases : les quatre lignes doivent être identiques
   (hors modification faite entre-temps).
4. Supprimer la base de test et le fichier exporté, qui contient des données personnelles.

Ce test prouve que la base s'exporte et se recharge. Il ne contrôle pas le contenu de la sauvegarde
Hyper Backup elle-même : le vérifier dans son journal et, une fois, par une restauration sur une autre
destination ou avec Hyper Backup Explorer.

## Journal des tests
| Date | Résultat |
|---|---|
| | |
