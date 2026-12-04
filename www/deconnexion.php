<?php

declare(strict_types=1);

require __DIR__ . '/../_include/bootstrap.php';

Web::demarrer();
if (Web::envoi()) {
    Csrf::exiger();
    Auth::deconnecter();
}
Web::rediriger('connexion.php');
