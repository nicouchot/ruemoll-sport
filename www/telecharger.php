<?php

// Restitue un fichier de l'utilisateur connecté, tel qu'il a été importé.

declare(strict_types=1);

require __DIR__ . '/../_include/bootstrap.php';

Web::demarrer();
$utilisateur = Auth::exiger();
$uid = (int) $utilisateur['id'];

$saison = $_GET['saison'] ?? null;
$document = $_GET['document'] ?? null;
if (is_string($saison) && ctype_digit($saison)) {
    $donnees = Archives::saison($uid, (int) $saison);
    $nom = 'nolio_' . (int) $saison . '_archive.json';
} elseif ($document === 'allures' || $document === 'itineraires') {
    $donnees = Archives::document($uid, $document);
    $nom = $document . '.json';
} else {
    $donnees = null;
    $nom = '';
}
if ($donnees === null) {
    Web::introuvable();
}

header('Content-Type: application/json; charset=utf-8');
header('Content-Disposition: attachment; filename="' . $nom . '"');
echo $donnees;
