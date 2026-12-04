<?php

// Vérifie le modèle relationnel sur une base SQLite jetable : migration, reconstitution à l'identique, fusion.
// « php tests/carnet.php » : exemple fictif, puis données locales de private/data-app si elles existent.

declare(strict_types=1);

$dossier = sys_get_temp_dir() . '/carnet-modele-' . bin2hex(random_bytes(6));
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

/** Traduit le schéma MariaDB en SQLite, pour que les tests suivent le fichier SQL. */
function schemaSqlite(string $sql): string
{
    $sql = (string) preg_replace('/^--.*$|^SET .*$/m', '', $sql);
    $sql = (string) preg_replace('/^\s*(KEY|CONSTRAINT) .*$/m', '', $sql);
    $sql = (string) preg_replace('/INT UNSIGNED\s+NOT NULL AUTO_INCREMENT PRIMARY KEY/', 'INTEGER PRIMARY KEY', $sql);
    $sql = (string) preg_replace('/UNIQUE KEY \w+ /', 'UNIQUE ', $sql);
    $sql = (string) preg_replace('/ENUM\([^)]*\)|CHARACTER SET \w+ COLLATE \w+|ON UPDATE CURRENT_TIMESTAMP|UNSIGNED/', '', $sql);
    $sql = (string) preg_replace('/ENGINE = InnoDB/', '', $sql);

    return (string) preg_replace('/,(\s*)\)\s*;/', '$1);', $sql);
}
Db::pdo()->exec('CREATE TABLE saisons (id INTEGER PRIMARY KEY, user_id INT, annee INT, libelle TEXT, donnees BLOB,
    updated_at TEXT, UNIQUE (user_id, annee))');
Db::pdo()->exec('CREATE TABLE documents (user_id INT, type TEXT, donnees BLOB, updated_at TEXT, UNIQUE (user_id, type))');
Db::pdo()->exec(schemaSqlite((string) file_get_contents(__DIR__ . '/../sql/004_modele_relationnel.sql')));

$total = 0;
$echecs = 0;
$refuse = static function (callable $action): bool {
    try {
        $action();
    } catch (InvalidArgumentException) {
        return true;
    }

    return false;
};
$verifier = static function (string $nom, bool $vrai) use (&$total, &$echecs): void {
    $total++;
    if (!$vrai) {
        $echecs++;
        echo "ÉCHEC : $nom\n";
    }
};

$compte = static function (string $table, int $uid): int {
    $r = Db::pdo()->prepare("SELECT COUNT(*) FROM $table WHERE user_id = ?");
    $r->execute([$uid]);

    return (int) $r->fetchColumn();
};

// Exemple fictif
$archive = (string) json_encode([
    'meta' => ['periode' => ['debut' => '2030-01-01', 'fin' => '2030-12-31']],
    'parametres' => ['reference' => ['vma_kmh' => 15.0], 'zones_allure' => []],
    'catalogue' => ['familles' => []],
    'phases' => [['id' => 'prepa_a', 'nom' => 'Prépa A', 'debut' => '2030-01-01', 'fin' => '2030-03-01']],
    'objectifs' => ['competitions_2030' => [['id' => 'c1', 'date' => '2030-03-01', 'nom' => 'Course fictive']],
        'objectifs_suivants_nolio' => []],
    'calendrier' => ['semaines' => [], 'evenements' => [
        ['id' => 'p1', 'type' => 'seance_prevue', 'date' => '2030-01-02', 'titre' => 'Footing', 'source' => 'feuille',
            'realise_id' => 'r1', 'prevu' => ['duree_s' => 3600, 'structure' => []], 'vide' => new stdClass()],
        ['id' => 'r1', 'type' => 'seance_realisee', 'date' => '2030-01-02', 'prevu_id' => 'p1', 'nolio_id' => 5,
            'realise' => ['duree_s' => 3500.4, 'distance_km' => 10.0], 'ressentis' => ['rpe' => 4]],
        ['id' => 'm1', 'type' => 'metriques_quotidiennes', 'date' => '2030-01-03', 'metriques' => ['Poids' => 70.5]],
    ]],
], JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION);
$allures = '{"description":"x","periodes":[{"id":"prepa_a","nom":"Allures A","debut":"2029-12-01","fin":"2030-03-05",'
    . '"vma_kmh":15.5,"am_temps":"3:40:00"}],"actuel":{"id":"actuel"}}';

Carnet::importerSaison(1, 2030, 'Saison 2030', $archive);
Carnet::importerAllures(1, $allures);
$verifier('saison reconstituée', Carnet::identiques((string) Carnet::saison(1, 2030), $archive));
$verifier('allures reconstituées', Carnet::identiques((string) Carnet::allures(1), $allures));
$verifier('cloisonnement', Carnet::saison(2, 2030) === null && Carnet::allures(2) === null);
$premiere = static function (string $sql): array {
    $requete = Db::pdo()->prepare($sql);
    $requete->execute();

    return (array) $requete->fetch();
};
$periode = $premiere('SELECT * FROM periodes');
$verifier('période réunie', $periode['nom'] === 'Allures A' && $periode['debut'] === '2030-01-01' && (float) $periode['vma_kmh'] === 15.5);
$verifier('métrique extraite', $compte('metriques', 1) === 1);

// Fusion : un réimport met à jour sans toucher aux ajustements ni aux créations, et ne duplique rien.
Db::pdo()->exec("UPDATE seances_planifiees SET ajustements = 'x', ajustee = 1 WHERE ref = 'p1'");
Db::pdo()->exec("INSERT INTO seances_planifiees (user_id, ref, saison, date_seance, origine, donnees)
    VALUES (1, 'app-1', 2030, '2030-02-01', 'saisie', '{\"id\":\"app-1\"}')");
$nouvelle = str_replace('"Footing"', '"Footing modifié"', $archive);
Carnet::importerSaison(1, 2030, 'Saison 2030', $nouvelle);
$p1 = $premiere("SELECT titre, ajustements, ajustee FROM seances_planifiees WHERE ref = 'p1'");
$verifier('import mis à jour', $p1['titre'] === 'Footing modifié');
$verifier('ajustements conservés', $p1['ajustements'] === 'x' && (int) $p1['ajustee'] === 1);
$verifier('création conservée', $compte('seances_planifiees', 1) === 2);
$verifier('aucun doublon', $compte('seances_realisees', 1) === 1 && $compte('objectifs', 1) === 1 && $compte('periodes', 1) === 1);

// Un élément illisible annule tout l'import.
$casse = str_replace('"id":"m1",', '', $archive);
try {
    Carnet::importerSaison(3, 2030, 'x', $casse);
} catch (InvalidArgumentException) {
}
$verifier('import annulé en entier', $compte('seances_planifiees', 3) === 0);

// Bascule : migration vérifiée, lecture et écritures suivies par les nouvelles tables.
$fichier = Import::analyser($archive);
Archives::enregistrer(5, $fichier, false);
Archives::enregistrer(5, Import::analyser($allures), false);
$verifier('tables disponibles', Carnet::disponible() && !Carnet::estActif(5));
$verifier('avant migration : lecture de l\'archive', Archives::saisonCourante(5, 2030) === $archive);
$nombres = Carnet::migrer(5);
$verifier('migration', Carnet::estActif(5) && $nombres['seances_planifiees'] === 1);
$verifier('lecture migrée identique', Carnet::identiques((string) Archives::saisonCourante(5, 2030), $archive)
    && Carnet::identiques((string) Archives::documentCourant(5, 'allures'), $allures));
$verifier('seconde migration refusée', $refuse(static fn () => Carnet::migrer(5)));
Archives::enregistrer(5, Import::analyser($nouvelle), true);
$verifier('réimport reporté', str_contains((string) Archives::saisonCourante(5, 2030), 'Footing modifié'));
Archives::renommer(5, 2030, 'Autre nom');
Archives::enregistrer(5, Import::analyser($nouvelle), true);
$verifier('libellé conservé', $premiere('SELECT libelle FROM saison_contextes WHERE user_id = 5')['libelle'] === 'Autre nom');
Archives::supprimerSaison(5, 2030);
$restes = Carnet::compter(5);
$verifier('suppression complète', !Carnet::estActif(5) && $restes['seances_planifiees'] + $restes['seances_realisees']
    + $restes['evenements'] + $restes['objectifs'] + $restes['metriques'] === 0 && $restes['periodes'] === 1);
Archives::enregistrer(5, $fichier, false);
$verifier('nouvelle migration après suppression', Carnet::migrer(5)['seances_planifiees'] === 1);

// Données locales : migration de toutes les saisons puis comparaison avec les fichiers d'origine.
$donnees = __DIR__ . '/../private/data-app';
$fichiers = (array) glob($donnees . '/nolio_*_archive.json');
if ($fichiers !== []) {
    $fichiers[] = $donnees . '/allures.json';
    foreach ($fichiers as $f) {
        Archives::enregistrer(9, Import::analyser((string) file_get_contents((string) $f)), false);
    }
    $nombres = Carnet::migrer(9);
    foreach ($fichiers as $f) {
        $origine = (string) file_get_contents((string) $f);
        $analyse = Import::analyser($origine);
        $rendu = $analyse['type'] === 'saison' ? Carnet::saison(9, (int) $analyse['annee']) : Carnet::allures(9);
        $verifier('reconstitution de ' . basename((string) $f), Carnet::identiques((string) $rendu, $analyse['json']));
    }
    echo 'Lignes migrées : ', json_encode($nombres), "\n";
}

echo $total - $echecs, " / $total vérifications réussies (modèle)\n";
exit($echecs === 0 ? 0 : 1);
