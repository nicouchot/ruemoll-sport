<?php

// Création du premier administrateur. La page disparaît dès qu'un compte existe.

declare(strict_types=1);

require __DIR__ . '/../_include/bootstrap.php';

Web::demarrer();
$fichierCle = RACINE_PROJET . '/config/installation.cle';
if (!is_file($fichierCle) || Utilisateurs::compter() > 0) {
    Web::introuvable();
}

$message = '';
if (Web::envoi()) {
    Csrf::exiger();
    $cle = trim((string) file_get_contents($fichierCle));
    try {
        if ($cle === '' || !hash_equals($cle, trim(Web::champ('cle')))) {
            throw new InvalidArgumentException('Clé d\'installation incorrecte.');
        }
        if (Web::champ('mot_de_passe') !== Web::champ('confirmation')) {
            throw new InvalidArgumentException('Les deux mots de passe diffèrent.');
        }
        Utilisateurs::creer(Web::champ('email'), Web::champ('prenom'), Web::champ('nom'), Web::champ('mot_de_passe'), 'admin');
        if (is_writable(dirname($fichierCle))) {
            unlink($fichierCle);
        }
        Web::rediriger('connexion.php');
    } catch (InvalidArgumentException $e) {
        $message = $e->getMessage();
    }
}

$min = Utilisateurs::LONGUEUR_MIN;
Web::page('Premier compte administrateur', '<form method="post" class="card">' . Csrf::champCache()
    . '<label>Clé d\'installation (contenu de config/installation.cle)<input type="text" name="cle" required autocomplete="off"></label>'
    . '<div class="duo"><label>Prénom<input type="text" name="prenom" required maxlength="120" autocomplete="given-name" value="' . Web::e(Web::champ('prenom')) . '"></label>'
    . '<label>Nom<input type="text" name="nom" required maxlength="120" autocomplete="family-name" value="' . Web::e(Web::champ('nom')) . '"></label></div>'
    . '<label>Adresse e-mail<input type="email" name="email" required autocomplete="username" value="' . Web::e(Web::champ('email')) . '"></label>'
    . '<label>Mot de passe (' . $min . ' caractères au moins)<input type="password" name="mot_de_passe" required minlength="' . $min . '" autocomplete="new-password"></label>'
    . '<label>Confirmation<input type="password" name="confirmation" required autocomplete="new-password"></label>'
    . '<button class="btn primary">Créer le compte</button></form>', null, $message, true);
