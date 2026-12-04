<?php

// État du socle, sans aucun détail technique : les erreurs vont dans le journal PHP.

declare(strict_types=1);

require __DIR__ . '/../../_include/bootstrap.php';

const TABLES_ATTENDUES = ['users', 'saisons', 'documents', 'preferences', 'login_attempts'];

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

try {
    if (!Db::estConfiguree()) {
        $base = 'non configurée';
    } else {
        $presentes = Db::pdo()->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
        $complet = array_diff(TABLES_ATTENDUES, $presentes) === []
            && Db::pdo()->query("SHOW COLUMNS FROM users LIKE 'prenom'")->fetch() !== false
            && (Db::pdo()->query("SHOW COLUMNS FROM saisons LIKE 'donnees'")->fetch()['Type'] ?? '') === 'longblob';
        $base = $complet ? 'ok' : 'schéma incomplet';
    }
} catch (Throwable $e) {
    error_log('sante.php : ' . $e->getMessage());
    $base = 'erreur';
}

http_response_code($base === 'ok' ? 200 : 503);
echo json_encode(['base' => $base], JSON_UNESCAPED_UNICODE);
