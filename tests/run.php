<?php

// Tests des classes PHP sur une base SQLite jetable : « php tests/run.php ».
// Les classes sont copiées dans un dossier temporaire avec leur propre configuration :
// ni config/config.php ni la base de production ne sont touchés.

declare(strict_types=1);

$dossier = sys_get_temp_dir() . '/carnet-tests-' . bin2hex(random_bytes(6));
mkdir($dossier . '/_include', 0700, true);
mkdir($dossier . '/config', 0700);
foreach ((array) glob(__DIR__ . '/../_include/*.php') as $fichier) {
    copy((string) $fichier, $dossier . '/_include/' . basename((string) $fichier));
}
file_put_contents($dossier . '/config/config.php', "<?php return ['db' => ['dsn' => 'sqlite::memory:', 'user' => null, 'password' => null]];");
register_shutdown_function(static function () use ($dossier): void {
    foreach ((array) glob($dossier . '/*/*') as $fichier) {
        unlink((string) $fichier);
    }
    rmdir($dossier . '/_include');
    rmdir($dossier . '/config');
    rmdir($dossier);
});
require $dossier . '/_include/bootstrap.php';

$schema = [
    'CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT UNIQUE, nom TEXT, prenom TEXT, password_hash TEXT,
        role TEXT, actif INTEGER DEFAULT 1, last_login_at TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP)',
    'CREATE TABLE saisons (id INTEGER PRIMARY KEY, user_id INT, annee INT, libelle TEXT, donnees BLOB,
        updated_at TEXT, UNIQUE (user_id, annee))',
    'CREATE TABLE documents (user_id INT, type TEXT, donnees BLOB, updated_at TEXT, UNIQUE (user_id, type))',
    'CREATE TABLE preferences (user_id INT, cle TEXT, valeur TEXT, updated_at TEXT, UNIQUE (user_id, cle))',
    'CREATE TABLE login_attempts (id INTEGER PRIMARY KEY, ip TEXT, email TEXT, reussie INT, tentee_le TEXT)',
];
foreach ($schema as $sql) {
    Db::pdo()->exec($sql);
}

$total = 0;
$echecs = 0;
$verifier = static function (string $nom, bool $vrai) use (&$total, &$echecs): void {
    $total++;
    if (!$vrai) {
        $echecs++;
        echo "ÉCHEC : $nom\n";
    }
};
$refuse = static function (callable $action): bool {
    try {
        $action();
    } catch (InvalidArgumentException) {
        return true;
    }

    return false;
};

// Comptes
$secret = bin2hex(random_bytes(12));
Utilisateurs::creer(' Un@Example.test ', 'Un', 'Test', $secret, 'admin');
Utilisateurs::creer('deux@example.test', 'Deux', 'Test', $secret);
$verifier('adresse normalisée', Utilisateurs::parEmail('un@example.test') !== null);
$verifier('deux comptes', Utilisateurs::compter() === 2);
$verifier('doublon refusé', $refuse(static fn () => Utilisateurs::creer('un@example.test', 'A', 'B', $secret)));
$verifier('mot de passe court refusé', $refuse(static fn () => Utilisateurs::creer('x@example.test', 'A', 'B', 'court')));
$verifier('mot de passe non enregistré en clair', (Utilisateurs::parId(1)['password_hash'] ?? $secret) !== $secret);

// Limitation des essais de connexion
$_SERVER['REMOTE_ADDR'] = '192.0.2.1';
$resultats = [];
for ($i = 0; $i < 6; $i++) {
    $resultats[] = Auth::connecter('deux@example.test', 'mauvais mot de passe');
}
$verifier('refus puis blocage', $resultats === ['refuse', 'refuse', 'refuse', 'refuse', 'refuse', 'bloque']);

// Import
$archive = json_encode([
    'meta' => ['periode' => ['debut' => '2030-01-01', 'fin' => '2030-12-31']],
    'calendrier' => ['evenements' => []],
    'catalogue' => ['familles' => []],
    'parametres' => [],
], JSON_THROW_ON_ERROR);
$fichier = Import::analyser("\xEF\xBB\xBF" . $archive);
$verifier('archive reconnue', $fichier['type'] === 'saison' && $fichier['annee'] === 2030);
$verifier('JSON illisible refusé', $refuse(static fn () => Import::analyser('{')));
$verifier('format inconnu refusé', $refuse(static fn () => Import::analyser('{"autre":1}')));
$profond = str_repeat('[', 40) . str_repeat(']', 40);
$verifier('imbrication excessive refusée', $refuse(static fn () => Import::analyser($profond)));

// Archives et cloisonnement entre comptes
$verifier('ajout', Archives::enregistrer(1, $fichier, false) === 'ajouté');
$verifier('conservation sans remplacement', Archives::enregistrer(1, $fichier, false) === 'conservé');
$verifier('remplacement', Archives::enregistrer(1, $fichier, true) === 'remplacé');
$verifier('relecture identique', Archives::saison(1, 2030) === $archive);
$verifier('saison invisible pour un autre compte', Archives::saison(2, 2030) === null && Archives::saisons(2) === []);
Archives::supprimerSaison(2, 2030);
$verifier('suppression impossible par un autre compte', Archives::saison(1, 2030) !== null);

// Sans le schéma relationnel, tout continue sur les archives.
$verifier('schéma relationnel absent', !Carnet::disponible() && !Carnet::estActif(1));

// Réglages
$verifier('clé acceptée', Preferences::cleValide('nolio_objectifs') && Preferences::cleValide('nolio_fam_edit:abc'));
$verifier('clés refusées', !Preferences::cleValide('autre') && !Preferences::cleValide("nolio_a\n") && !Preferences::cleValide('nolio_a b'));
$verifier('enregistrement', Preferences::enregistrer(1, 'nolio_saison', '2030') === 'ok');
$verifier('réglage trop gros refusé', Preferences::enregistrer(1, 'nolio_gros', str_repeat('1', 900001)) === 'trop_gros');
$verifier('réglages cloisonnés', Preferences::toutes(2) === []);
Preferences::supprimer(2, 'nolio_saison');
$verifier('suppression de réglage cloisonnée', Preferences::toutes(1) === ['nolio_saison' => '2030']);

// Moteur d'allures
$moteur = new Allures(['reference' => ['vma_kmh' => 15], 'zones_allure' => [['id' => 'Z1', 'pct_vma' => [60, 60]],
    ['id' => 'Z3', 'pct_vma' => [80, 80]]]]);
$verifier('durées et allures', Allures::secondes('1:02:03') === 3723 && Allures::allure(12) === '5:00'
    && Allures::allure(null) === '–' && Allures::secondes('a:b') === null);
$table = new Allures($moteur->parametres() + ['table_rpe' => Allures::TABLE_RPE]);
$verifier('RPE d\'après la table', $table->vitesseCible(['rpe' => 5]) === 12.0 && $table->vitesseCible(['rpe' => 1]) === 9.0);
$verifier('RPE sans table : formule actuelle', $moteur->vitesseCible(['rpe' => 6]) === 12);

// Jeton et échappement
$_SESSION = [];
$verifier('jeton CSRF', Csrf::valide(Csrf::jeton()) && !Csrf::valide('faux'));
$verifier('échappement HTML', Web::e('<a href="x">\'') === '&lt;a href=&quot;x&quot;&gt;&#039;');

echo $total - $echecs, " / $total vérifications réussies\n";
exit($echecs === 0 ? 0 : 1);
