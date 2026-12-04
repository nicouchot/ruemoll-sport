<?php

// Compare le moteur PHP (Allures) à celui de l'interface sur les mêmes cas.
// « php tests/moteur.php » : cas fictifs du dépôt, puis données locales de private/data-app si elles existent.

declare(strict_types=1);

require __DIR__ . '/../_include/bootstrap.php';

const JSC = '/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc';

$lire = static fn (string $f): array => (array) json_decode((string) file_get_contents($f), true, 64, JSON_THROW_ON_ERROR);

/** Premier écart entre deux résultats, ou null. */
function ecart(mixed $js, mixed $php, string $chemin): ?string
{
    if ((is_int($js) || is_float($js)) && (is_int($php) || is_float($php))) {
        return abs($js - $php) <= 1e-9 * max(1, abs($js)) ? null : "$chemin : $js / $php";
    }
    if (is_array($js) && is_array($php)) {
        $cles = array_unique(array_merge(array_keys($js), array_keys($php)));
        foreach ($cles as $cle) {
            if (!array_key_exists($cle, $js) || !array_key_exists($cle, $php)) {
                return "$chemin.$cle : présent d'un seul côté";
            }
            $trouve = ecart($js[$cle], $php[$cle], "$chemin.$cle");
            if ($trouve !== null) {
                return $trouve;
            }
        }

        return null;
    }

    return $js === $php ? null : $chemin . ' : ' . json_encode($js) . ' / ' . json_encode($php);
}

/**
 * @param array<mixed> $structure
 * @return list<array{libelle: string, valeur: string, kmh: int|float|null}>
 */
function cibles(Allures $moteur, array $structure): array
{
    $sortie = [];
    foreach ($structure as $n) {
        if (($n['type'] ?? '') === 'repetition') {
            array_push($sortie, ...cibles($moteur, $n['etapes'] ?? []));
            continue;
        }
        foreach ($n['cibles'] ?? [] as $c) {
            $sortie[] = $moteur->cible($c) + ['kmh' => $moteur->vitesseCible($c)];
        }
    }

    return $sortie;
}

/** @param array<mixed> $cas */
function comparer(string $titre, array $cas): bool
{
    $fichier = (string) tempnam(sys_get_temp_dir(), 'cas');
    file_put_contents($fichier, json_encode($cas, JSON_THROW_ON_ERROR));
    $commande = implode(' ', array_map('escapeshellarg', [
        JSC, __DIR__ . '/moteur_reference.js', '--', __DIR__ . '/../www/assets/app.js', $fichier,
    ]));
    $sortie = (string) shell_exec($commande);
    unlink($fichier);
    $reference = json_decode($sortie, true);
    if (!is_array($reference)) {
        echo "$titre : référence illisible\n", substr($sortie, 0, 500), "\n";

        return false;
    }

    $i = 0;
    $differences = [];
    foreach ($cas['jeux'] as $jeu) {
        $base = Allures::completer($jeu['params']);
        foreach ($cas['periodes'] as $k => $periode) {
            $p = Allures::pourPeriode($base, $periode);
            foreach ($jeu['structures'] as $s => $structure) {
                $resultat = [];
                foreach (['feuille' => true, 'zones' => false] as $nom => $feuille) {
                    $moteur = new Allures($p, $feuille);
                    $resultat[$nom] = ['estimation' => $moteur->estimer($structure), 'cibles' => cibles($moteur, $structure)];
                }
                $actuel = new Allures($base, false);
                $reprise = $actuel->adapter($structure, new Allures($p));
                $resultat['reprise'] = $reprise + ['estimation' => $actuel->estimer($reprise['st'])];
                // Même passage par JSON que la référence.
                $resultat = json_decode((string) json_encode($resultat, JSON_THROW_ON_ERROR), true);
                $trouve = ecart($reference[$i] ?? null, $resultat, "{$jeu['nom']}, période $k, structure $s");
                if ($trouve !== null) {
                    $differences[] = $trouve;
                }
                $i++;
            }
        }
    }
    echo "$titre : $i comparaisons, ", count($differences), " écart(s)\n";
    foreach (array_slice($differences, 0, 10) as $d) {
        echo "  $d\n";
    }

    return $differences === [] && $i === count($reference) && $i > 0;
}

$conforme = comparer('Cas fictifs', $lire(__DIR__ . '/moteur_cas.json'));

$donnees = __DIR__ . '/../private/data-app';
$archives = (array) glob($donnees . '/nolio_*_archive.json');
if ($archives !== []) {
    $allures = $lire($donnees . '/allures.json');
    $cas = ['jeux' => [], 'periodes' => array_merge([null, $allures['actuel']], $allures['periodes'])];
    foreach ($archives as $archive) {
        $d = $lire((string) $archive);
        $structures = [];
        foreach ($d['catalogue']['familles'] as $famille) {
            foreach ($famille['variantes'] as $v) {
                $structures[] = $v['structure'] ?? [];
            }
        }
        foreach ($d['calendrier']['evenements'] as $e) {
            if (!empty($e['prevu']['structure'])) {
                $structures[] = $e['prevu']['structure'];
            }
        }
        $cas['jeux'][] = ['nom' => basename((string) $archive), 'params' => $d['parametres'], 'structures' => $structures];
    }
    $conforme = comparer('Données locales', $cas) && $conforme;
}

exit($conforme ? 0 : 1);
