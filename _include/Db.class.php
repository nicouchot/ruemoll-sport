<?php

declare(strict_types=1);

/**
 * Connexion PDO unique à la base de l'application.
 */
final class Db
{
    private static ?PDO $pdo = null;
    private static ?int $envoiMax = null;

    public static function estConfiguree(): bool
    {
        return is_file(self::cheminConfig());
    }

    public static function pdo(): PDO
    {
        if (self::$pdo === null) {
            if (!self::estConfiguree()) {
                throw new RuntimeException('Configuration absente : config/config.php');
            }
            $config = require self::cheminConfig();
            self::$pdo = new PDO($config['db']['dsn'], $config['db']['user'], $config['db']['password'], [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES => false,
            ]);
        }

        return self::$pdo;
    }

    /** Taille maximale d'un envoi vers MariaDB, ou null si elle n'est pas connue. */
    public static function tailleMaxEnvoi(): ?int
    {
        if (self::pdo()->getAttribute(PDO::ATTR_DRIVER_NAME) !== 'mysql') {
            return null;
        }

        if (self::$envoiMax === null) {
            $requete = self::pdo()->prepare('SELECT @@max_allowed_packet');
            $requete->execute();
            self::$envoiMax = (int) $requete->fetchColumn();
        }

        return self::$envoiMax;
    }

    private static function cheminConfig(): string
    {
        return RACINE_PROJET . '/config/config.php';
    }
}
