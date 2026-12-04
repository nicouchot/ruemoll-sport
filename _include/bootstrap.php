<?php

// Amorçage commun à tous les points d'entrée PHP.

declare(strict_types=1);

const RACINE_PROJET = __DIR__ . '/..';

date_default_timezone_set('Europe/Paris');

spl_autoload_register(static function (string $classe): void {
    $fichier = __DIR__ . '/' . $classe . '.class.php';
    if (is_file($fichier)) {
        require $fichier;
    }
});
