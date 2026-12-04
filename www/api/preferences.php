<?php

// Réglages de l'utilisateur connecté.
// GET : tous les réglages. POST (JSON, en-tête X-CSRF-Token) : {"cle", "valeur"} ou {"cle", "supprimer": true}.

declare(strict_types=1);

require __DIR__ . '/../../_include/bootstrap.php';

const MAX_REQUETE = 1000000;
const PROFONDEUR = 40;

Web::demarrer();
header('Content-Type: application/json; charset=utf-8');

$repondre = static function (int $code, string $json): never {
    http_response_code($code);
    ob_start('ob_gzhandler');
    echo $json;
    exit;
};
$erreur = static fn (int $code, string $message): never => $repondre(
    $code,
    json_encode(['erreur' => $message], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE)
);

$utilisateur = Auth::utilisateur();
if ($utilisateur === null) {
    $erreur(401, 'non connecté');
}
$uid = (int) $utilisateur['id'];
$methode = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($methode === 'GET') {
    session_write_close();
    $paires = [];
    foreach (Preferences::toutes($uid) as $cle => $json) {
        $paires[] = json_encode((string) $cle, JSON_THROW_ON_ERROR) . ':' . $json;
    }
    $repondre(200, '{"reglages":{' . implode(',', $paires) . '}}');
}

if ($methode !== 'POST') {
    header('Allow: GET, POST');
    $erreur(405, 'méthode refusée');
}
if (!Csrf::valide((string) ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? ''))) {
    $erreur(403, 'jeton invalide');
}
session_write_close();

$corps = (string) file_get_contents('php://input', false, null, 0, MAX_REQUETE + 1);
if (strlen($corps) > MAX_REQUETE) {
    $erreur(413, 'réglage trop volumineux');
}
// Décodage en objets : un objet vide reste « {} » et ne devient pas une liste.
$demande = json_decode($corps, false, PROFONDEUR);
if (!is_object($demande) || !is_string($demande->cle ?? null) || !Preferences::cleValide($demande->cle)) {
    $erreur(422, 'demande invalide');
}

if (($demande->supprimer ?? false) === true) {
    Preferences::supprimer($uid, $demande->cle);
    $repondre(200, '{"ok":true}');
}
if (!property_exists($demande, 'valeur')) {
    $erreur(422, 'valeur absente');
}
$json = json_encode(
    $demande->valeur,
    JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION
);

match (Preferences::enregistrer($uid, $demande->cle, $json)) {
    'ok' => $repondre(200, '{"ok":true}'),
    'trop_gros' => $erreur(413, 'réglage trop volumineux'),
    'trop_de_cles' => $erreur(422, 'trop de réglages'),
};
