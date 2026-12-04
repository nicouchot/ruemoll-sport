<?php

// Lecture des données de l'utilisateur connecté, pour l'interface.
// Sans paramètre : identité et liste des saisons. ?saison=AAAA ou ?document=allures|itineraires : le JSON.

declare(strict_types=1);

require __DIR__ . '/../../_include/bootstrap.php';

Web::demarrer();
header('Content-Type: application/json; charset=utf-8');

$repondre = static function (int $code, string $json): never {
    http_response_code($code);
    ob_start('ob_gzhandler');
    echo $json;
    exit;
};

$utilisateur = Auth::utilisateur();
if ($utilisateur === null) {
    $repondre(401, '{"erreur":"non connecté"}');
}
$uid = (int) $utilisateur['id'];
$jeton = Csrf::jeton();
// Libère la session : l'interface peut charger plusieurs saisons en parallèle.
session_write_close();

$saison = $_GET['saison'] ?? null;
$document = $_GET['document'] ?? null;
if ($saison !== null) {
    $donnees = is_string($saison) && ctype_digit($saison) ? Archives::saisonCourante($uid, (int) $saison) : null;
    $repondre($donnees === null ? 404 : 200, $donnees ?? '{"erreur":"saison absente"}');
}
if ($document !== null) {
    $donnees = $document === 'allures' || $document === 'itineraires' ? Archives::documentCourant($uid, $document) : null;
    $repondre($donnees === null ? 404 : 200, $donnees ?? '{"erreur":"document absent"}');
}

$repondre(200, json_encode([
    'id' => $uid,
    'prenom' => (string) ($utilisateur['prenom'] ?? ''),
    'nom' => (string) $utilisateur['nom'],
    'admin' => $utilisateur['role'] === 'admin',
    'csrf' => $jeton,
    'saisons' => array_map(
        static fn (array $s): array => ['annee' => (int) $s['annee'], 'libelle' => (string) $s['libelle']],
        Archives::saisons($uid)
    ),
], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE));
