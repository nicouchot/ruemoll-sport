<?php

declare(strict_types=1);

require __DIR__ . '/../_include/bootstrap.php';

Web::demarrer();
if (Auth::utilisateur() !== null) {
    Web::rediriger('./');
}

$message = '';
$email = '';
if (Web::envoi()) {
    Csrf::exiger();
    $email = Web::champ('email');
    $resultat = Auth::connecter($email, Web::champ('mot_de_passe'));
    if ($resultat === 'ok') {
        Web::rediriger('./');
    }
    $message = $resultat === 'bloque'
        ? 'Trop d\'essais : réessayer dans un quart d\'heure.'
        : 'Adresse ou mot de passe incorrect.';
    http_response_code($resultat === 'bloque' ? 429 : 401);
}

Web::page('Connexion', '<form method="post" class="card">' . Csrf::champCache()
    . '<label>Adresse e-mail<input type="email" name="email" required autocomplete="username" value="' . Web::e($email) . '"></label>'
    . '<label>Mot de passe<input type="password" name="mot_de_passe" required autocomplete="current-password"></label>'
    . '<button class="btn primary">Se connecter</button></form>', null, $message, true);
