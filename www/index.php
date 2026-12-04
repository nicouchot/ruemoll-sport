<?php

// Accueil : sert l'interface après passage en HTTPS (Nginx servirait un fichier .html aussi en HTTP).
// Pas de fichier index.html dans www/ : il serait servi à la place de cette page.

declare(strict_types=1);

require __DIR__ . '/../_include/bootstrap.php';

Web::imposerHttps();
header('Content-Type: text/html; charset=utf-8');
header("Content-Security-Policy: frame-ancestors 'none'");
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');
header('Cache-Control: no-cache');
readfile(__DIR__ . '/interface.html');
