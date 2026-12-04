<?php

// Modèle : copier en config.php (hors Git) et renseigner le mot de passe de la base.

declare(strict_types=1);

return [
    'db' => [
        'dsn' => 'mysql:unix_socket=/run/mysqld/mysqld10.sock;dbname=ruemoll_sport;charset=utf8mb4',
        'user' => 'ruemoll_sport',
        'password' => '',
    ],
];
