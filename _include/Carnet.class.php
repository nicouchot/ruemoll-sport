<?php

declare(strict_types=1);

/**
 * Modèle relationnel (docs/MODELE.md) : alimentation à partir des archives, avec fusion à chaque réimport,
 * et reconstitution du format JSON attendu par l'interface.
 *
 * Le JSON est lu en objets (et non en tableaux) pour que « {} » et « [] » restent distincts.
 * Un import ne touche jamais les colonnes d'ajustements ni les éléments qu'il ne contient pas.
 */
final class Carnet
{
    private const PROFONDEUR = 64;

    private const TABLES = ['saison_contextes', 'config_allures', 'periodes', 'modeles', 'modele_versions',
        'seances_planifiees', 'seances_realisees', 'evenements', 'objectifs', 'metriques'];

    /** Tables propres à un coureur, vidées avant une migration. */
    private const TABLES_COUREUR = ['saison_contextes', 'config_allures', 'periodes', 'seances_planifiees',
        'seances_realisees', 'evenements', 'objectifs', 'metriques'];

    /** Le schéma sql/004 a-t-il été exécuté ? */
    public static function disponible(): bool
    {
        try {
            foreach (self::TABLES as $table) {
                self::lignes("SELECT 1 AS n FROM $table LIMIT 1", []);
            }
        } catch (PDOException) {
            return false;
        }

        return true;
    }

    /** Les données de ce coureur sont-elles lues depuis les nouvelles tables ? */
    public static function estActif(int $userId): bool
    {
        try {
            return self::lignes('SELECT 1 AS n FROM saison_contextes WHERE user_id = ? LIMIT 1', [$userId]) !== [];
        } catch (PDOException) {
            return false;
        }
    }

    /**
     * Reprend les archives d'un coureur dans les nouvelles tables. Tout est annulé si une saison ou les
     * allures ne se reconstituent pas à l'identique.
     *
     * @return array<string, int> nombre de lignes par table
     */
    public static function migrer(int $userId): array
    {
        if (self::estActif($userId)) {
            throw new InvalidArgumentException('Les données sont déjà dans les nouvelles tables.');
        }
        $saisons = Archives::saisons($userId);
        if ($saisons === []) {
            throw new InvalidArgumentException('Aucune saison à migrer.');
        }
        usort($saisons, static fn (array $a, array $b): int => (int) $a['annee'] <=> (int) $b['annee']);
        self::transaction(static function () use ($userId, $saisons): void {
            // Restes éventuels d'une migration antérieure dont toutes les saisons ont été supprimées.
            foreach (self::TABLES_COUREUR as $table) {
                self::executer("DELETE FROM $table WHERE user_id = ?", [$userId]);
            }
            foreach ($saisons as $s) {
                $json = Archives::saison($userId, (int) $s['annee']);
                if ($json !== null) {
                    self::importerSaison($userId, (int) $s['annee'], (string) $s['libelle'], $json);
                }
            }
            $allures = Archives::document($userId, 'allures');
            if ($allures !== null) {
                self::importerAllures($userId, $allures);
            }
            // Contrôle : ce que l'interface recevra doit être identique à ce qu'elle recevait.
            foreach ($saisons as $s) {
                $annee = (int) $s['annee'];
                if (!self::identiques((string) Archives::saison($userId, $annee), (string) self::saison($userId, $annee))) {
                    throw new InvalidArgumentException(
                        "La saison $annee ne se reconstitue pas à l'identique : migration annulée."
                    );
                }
            }
            if ($allures !== null && !self::identiques($allures, (string) self::allures($userId))) {
                throw new InvalidArgumentException('Les allures ne se reconstituent pas à l\'identique : migration annulée.');
            }
        });

        return self::compter($userId);
    }

    /** @return array<string, int> nombre de lignes par table */
    public static function compter(int $userId): array
    {
        $compte = [];
        foreach (self::TABLES_COUREUR as $table) {
            $compte[$table] = (int) self::lignes("SELECT COUNT(*) AS n FROM $table WHERE user_id = ?", [$userId])[0]['n'];
        }

        return $compte;
    }

    /** Deux JSON disent-ils la même chose, à l'ordre des clés près ? */
    public static function identiques(string $a, string $b): bool
    {
        return $a !== '' && $b !== '' && self::canonique($a) === self::canonique($b);
    }

    public static function renommer(int $userId, int $annee, string $libelle): void
    {
        self::executer('UPDATE saison_contextes SET libelle = ? WHERE user_id = ? AND annee = ?', [$libelle, $userId, $annee]);
    }

    /** Suppression demandée par le coureur : tout ce qui appartient à la saison. */
    public static function supprimerSaison(int $userId, int $annee): void
    {
        self::transaction(static function () use ($userId, $annee): void {
            self::executer(
                "DELETE FROM metriques WHERE user_id = ? AND date_jour IN
                 (SELECT date_evt FROM evenements WHERE user_id = ? AND saison = ? AND type = 'metriques_quotidiennes')",
                [$userId, $userId, $annee]
            );
            foreach (['seances_planifiees', 'seances_realisees', 'evenements', 'objectifs'] as $table) {
                self::executer("DELETE FROM $table WHERE user_id = ? AND saison = ?", [$userId, $annee]);
            }
            self::executer('DELETE FROM saison_contextes WHERE user_id = ? AND annee = ?', [$userId, $annee]);
            self::executer(
                'UPDATE periodes SET phase = NULL, saison_phase = NULL WHERE user_id = ? AND saison_phase = ?',
                [$userId, $annee]
            );
            self::executer('DELETE FROM periodes WHERE user_id = ? AND phase IS NULL AND allures IS NULL', [$userId]);
        });
    }

    public static function importerSaison(int $userId, int $annee, string $libelle, string $json): void
    {
        $archive = self::lire($json);
        self::transaction(static function () use ($userId, $annee, $libelle, $archive): void {
            $calendrier = self::objet($archive, 'calendrier');
            foreach (self::liste($calendrier, 'evenements') as $ordre => $evenement) {
                self::evenement($userId, $annee, $ordre, $evenement);
            }
            if ($calendrier !== null) {
                $calendrier = clone $calendrier;
                $calendrier->evenements = [];
                $archive->calendrier = $calendrier;
            }
            if (isset($archive->phases)) {
                foreach (self::liste($archive, 'phases') as $ordre => $phase) {
                    $ref = self::texte(self::champ($phase, 'id'));
                    if ($ref !== '') {
                        self::periode($userId, $ref, 'phase', $phase, ['saison_phase' => $annee, 'ordre_phase' => $ordre]);
                    }
                }
                $archive->phases = [];
            }
            $objectifs = self::objet($archive, 'objectifs');
            if ($objectifs !== null) {
                $objectifs = clone $objectifs;
                foreach (get_object_vars($objectifs) as $liste => $elements) {
                    if (is_array($elements) && $elements !== [] && array_filter($elements, 'is_object') === $elements) {
                        self::objectifs($userId, $annee, (string) $liste, array_values($elements));
                        $objectifs->{$liste} = [];
                    }
                }
                $archive->objectifs = $objectifs;
            }
            self::enregistrer(
                'saison_contextes',
                ['user_id' => $userId, 'annee' => $annee],
                ['donnees' => self::ecrireJson($archive)],
                ['libelle' => $libelle]
            );
            $parametres = self::objet($archive, 'parametres');
            if ($parametres !== null) {
                self::zonesDeSaison($userId, $annee, $parametres);
            }
        });
    }

    public static function importerAllures(int $userId, string $json): void
    {
        $document = self::lire($json);
        self::transaction(static function () use ($userId, $document): void {
            foreach (self::liste($document, 'periodes') as $ordre => $periode) {
                $ref = self::texte(self::champ($periode, 'id'));
                if ($ref !== '') {
                    self::periode($userId, $ref, 'allures', $periode, ['ordre' => $ordre]);
                }
            }
            $document->periodes = [];
            $config = self::config($userId);
            $config->allures = $document;
            self::enregistrerConfig($userId, $config);
        });
    }

    /** Archive d'une saison reconstituée depuis les tables, ou null si elle n'y est pas. */
    public static function saison(int $userId, int $annee): ?string
    {
        $contextes = self::lignes('SELECT donnees FROM saison_contextes WHERE user_id = ? AND annee = ?', [$userId, $annee]);
        if ($contextes === []) {
            return null;
        }
        $archive = self::depuisBlob($contextes[0]['donnees']);

        $elements = [];
        foreach (['seances_planifiees', 'seances_realisees', 'evenements'] as $table) {
            $lignes = self::lignes("SELECT donnees, ordre, ref FROM $table WHERE user_id = ? AND saison = ?", [$userId, $annee]);
            foreach ($lignes as $l) {
                $elements[] = [(int) $l['ordre'], (string) $l['ref'], $l['donnees']];
            }
        }
        usort($elements, static fn (array $a, array $b): int => [$a[0], $a[1]] <=> [$b[0], $b[1]]);
        $calendrier = self::objet($archive, 'calendrier');
        if ($calendrier !== null) {
            $calendrier->evenements = array_map(static fn (array $e): stdClass => self::depuisBlob($e[2]), $elements);
        }
        if (isset($archive->phases)) {
            $archive->phases = array_map(
                static fn (array $l): stdClass => self::depuisBlob($l['phase']),
                self::lignes(
                    'SELECT phase FROM periodes WHERE user_id = ? AND saison_phase = ? AND phase IS NOT NULL
                     ORDER BY ordre_phase, ref',
                    [$userId, $annee]
                )
            );
        }
        $objectifs = self::objet($archive, 'objectifs');
        if ($objectifs !== null) {
            $listes = [];
            $lignes = self::lignes(
                'SELECT liste, donnees FROM objectifs WHERE user_id = ? AND saison = ? ORDER BY ordre, ref',
                [$userId, $annee]
            );
            foreach ($lignes as $l) {
                $listes[(string) $l['liste']][] = self::depuisBlob($l['donnees']);
            }
            foreach ($listes as $liste => $contenu) {
                $objectifs->{$liste} = $contenu;
            }
        }

        return self::ecrireJson($archive);
    }

    /** Document allures.json reconstitué depuis les tables, ou null. */
    public static function allures(int $userId): ?string
    {
        $config = self::config($userId);
        $document = self::objet($config, 'allures');
        if ($document === null) {
            return null;
        }
        $document->periodes = array_map(
            static fn (array $l): stdClass => self::depuisBlob($l['allures']),
            self::lignes('SELECT allures FROM periodes WHERE user_id = ? AND allures IS NOT NULL ORDER BY ordre, ref', [$userId])
        );

        return self::ecrireJson($document);
    }

    private static function evenement(int $userId, int $annee, int $ordre, stdClass $e): void
    {
        $ref = self::texte(self::champ($e, 'id'));
        $type = self::texte(self::champ($e, 'type'));
        $date = self::date(self::champ($e, 'date'));
        if ($ref === '' || $date === null) {
            throw new InvalidArgumentException('Élément du calendrier sans identifiant ou sans date.');
        }
        $origine = self::origine($e);
        $cles = ['user_id' => $userId, 'ref' => $ref];
        $blob = ['donnees' => self::ecrireJson($e)];
        $communes = ['saison' => $annee, 'ordre' => $ordre, 'origine' => $origine];
        $seance = [
            'date_seance' => $date,
            'nature' => str_starts_with($type, 'competition_') ? 'competition' : 'seance',
            'titre' => self::court(self::champ($e, 'titre'), 255) ?? '',
            'sport' => self::court(self::champ($e, 'sport'), 60),
        ];
        if ($type === 'seance_prevue' || $type === 'competition_prevue') {
            $prevu = self::objet($e, 'prevu');
            self::enregistrer('seances_planifiees', $cles, $blob, $communes + $seance + [
                'realisee_ref' => self::court(self::champ($e, 'realise_id'), 80),
                'duree_s' => self::entier(self::champ($prevu, 'duree_s'), 4000000),
                'distance_km' => self::decimal(self::champ($prevu, 'distance_km'), 9999),
                'denivele_m' => self::entier(self::champ($prevu, 'denivele_pos_m'), 100000),
            ]);
        } elseif ($type === 'seance_realisee' || $type === 'competition_realisee') {
            $realise = self::objet($e, 'realise');
            self::enregistrer('seances_realisees', $cles, $blob, $communes + $seance + [
                'heure' => self::court(self::champ($e, 'heure'), 8),
                'planifiee_ref' => self::court(self::champ($e, 'prevu_id'), 80),
                'duree_s' => self::entier(self::champ($realise, 'duree_s'), 4000000),
                'distance_km' => self::decimal(self::champ($realise, 'distance_km'), 9999),
                'denivele_m' => self::entier(self::champ($realise, 'denivele_pos_m'), 100000),
                'fc_moy' => self::entier(self::champ($realise, 'fc_moy'), 300),
                'rpe' => self::decimal(self::champ(self::objet($e, 'ressentis'), 'rpe'), 10),
            ]);
        } else {
            self::enregistrer('evenements', $cles, $blob, $communes + ['type' => $type, 'date_evt' => $date]);
            $metriques = $type === 'metriques_quotidiennes' ? self::objet($e, 'metriques') : null;
            foreach ($metriques === null ? [] : get_object_vars($metriques) as $nom => $valeur) {
                if (is_scalar($valeur)) {
                    self::enregistrer(
                        'metriques',
                        ['user_id' => $userId, 'date_jour' => $date, 'nom' => mb_substr((string) $nom, 0, 80)],
                        [],
                        ['valeur' => mb_substr((string) $valeur, 0, 80), 'origine' => $origine]
                    );
                }
            }
        }
    }

    /**
     * @param 'phase'|'allures' $partie
     * @param array<string, int> $rang
     */
    private static function periode(int $userId, string $ref, string $partie, stdClass $contenu, array $rang): void
    {
        $existant = self::lignes('SELECT phase, allures FROM periodes WHERE user_id = ? AND ref = ?', [$userId, $ref]);
        $parties = ['phase' => null, 'allures' => null];
        foreach (array_keys($parties) as $p) {
            if (isset($existant[0][$p])) {
                $parties[$p] = self::depuisBlob($existant[0][$p]);
            }
        }
        $parties[$partie] = $contenu;
        ['phase' => $phase, 'allures' => $allures] = $parties;
        // Même règle que l'interface : les dates de la phase l'emportent, le nom des allures aussi.
        self::enregistrer(
            'periodes',
            ['user_id' => $userId, 'ref' => $ref],
            [$partie => self::ecrireJson($contenu)],
            $rang + [
                'nom' => self::court(self::champ($allures, 'nom') ?? self::champ($phase, 'nom'), 190) ?? $ref,
                'debut' => self::date(self::champ($phase, 'debut') ?? self::champ($allures, 'debut')),
                'fin' => self::date(self::champ($phase, 'fin') ?? self::champ($allures, 'fin')),
                'vma_kmh' => self::decimal(self::champ($allures, 'vma_kmh'), 40),
                'fc_max_bpm' => self::entier(self::champ($allures, 'fc_max_bpm'), 300),
                'am_temps' => self::court(self::champ($allures, 'am_temps'), 12),
            ]
        );
    }

    /** Les zones communes sont celles de la saison la plus récente importée. */
    private static function zonesDeSaison(int $userId, int $annee, stdClass $parametres): void
    {
        $config = self::config($userId);
        if ((int) self::texte(self::champ(self::objet($config, 'zones'), 'saison')) > $annee) {
            return;
        }
        $zones = new stdClass();
        $zones->saison = $annee;
        foreach (['reference', 'zones_allure', 'zones_fc', 'allures_specifiques'] as $cle) {
            if (isset($parametres->{$cle})) {
                $zones->{$cle} = $parametres->{$cle};
            }
        }
        $config->zones = $zones;
        self::enregistrerConfig($userId, $config);
    }

    private static function config(int $userId): stdClass
    {
        $lignes = self::lignes('SELECT donnees FROM config_allures WHERE user_id = ?', [$userId]);

        return $lignes === [] ? new stdClass() : self::depuisBlob($lignes[0]['donnees']);
    }

    private static function enregistrerConfig(int $userId, stdClass $config): void
    {
        self::enregistrer('config_allures', ['user_id' => $userId], ['donnees' => self::ecrireJson($config)], []);
    }

    /** @param list<mixed> $elements */
    private static function objectifs(int $userId, int $annee, string $liste, array $elements): void
    {
        $vus = [];
        foreach ($elements as $ordre => $o) {
            if (!$o instanceof stdClass) {
                continue;
            }
            $base = self::texte(self::champ($o, 'id'))
                ?: self::texte(self::champ($o, 'date')) . '|' . self::texte(self::champ($o, 'nom'));
            $base = mb_substr($liste . ':' . $base, 0, 180);
            $vus[$base] = ($vus[$base] ?? 0) + 1;
            $ref = $vus[$base] > 1 ? $base . '#' . $vus[$base] : $base;
            self::enregistrer(
                'objectifs',
                ['user_id' => $userId, 'saison' => $annee, 'ref' => $ref],
                ['donnees' => self::ecrireJson($o)],
                [
                    'liste' => mb_substr($liste, 0, 40),
                    'ordre' => $ordre,
                    'date_objectif' => self::date(self::champ($o, 'date')),
                    'nom' => self::court(self::champ($o, 'nom'), 255) ?? '',
                    'origine' => self::origine($o),
                ]
            );
        }
    }

    /**
     * Insère ou met à jour une ligne reconnue par ses clés. Seules les colonnes fournies sont modifiées.
     * Les noms de table et de colonnes viennent uniquement du code de cette classe.
     *
     * @param array<string, int|string> $cles
     * @param array<string, string> $blobs JSON à compresser
     * @param array<string, int|float|string|null> $valeurs
     */
    private static function enregistrer(string $table, array $cles, array $blobs, array $valeurs): void
    {
        $ou = implode(' AND ', array_map(static fn (string $c): string => "$c = ?", array_keys($cles)));
        $existe = self::lignes("SELECT 1 AS n FROM $table WHERE $ou", array_values($cles)) !== [];
        $colonnes = array_map(static fn (string $json): string => Archives::compresser($json), $blobs) + $valeurs;
        if ($existe) {
            if ($colonnes === []) {
                return;
            }
            $affectations = implode(', ', array_map(static fn (string $c): string => "$c = ?", array_keys($colonnes)));
            $sql = "UPDATE $table SET $affectations WHERE $ou";
            $noms = array_merge(array_keys($colonnes), array_keys($cles));
            $parametres = array_merge(array_values($colonnes), array_values($cles));
        } else {
            $toutes = $cles + $colonnes;
            $noms = array_keys($toutes);
            $marques = implode(', ', array_fill(0, count($toutes), '?'));
            $sql = "INSERT INTO $table (" . implode(', ', $noms) . ") VALUES ($marques)";
            $parametres = array_values($toutes);
        }
        $requete = Db::pdo()->prepare($sql);
        foreach ($parametres as $i => $valeur) {
            $type = match (true) {
                isset($blobs[$noms[$i]]) => PDO::PARAM_LOB,
                $valeur === null => PDO::PARAM_NULL,
                is_int($valeur) => PDO::PARAM_INT,
                default => PDO::PARAM_STR,
            };
            $requete->bindValue($i + 1, $valeur, $type);
        }
        $requete->execute();
    }

    /**
     * @param list<int|string> $parametres
     * @return list<array<string, mixed>>
     */
    private static function lignes(string $sql, array $parametres): array
    {
        $requete = Db::pdo()->prepare($sql);
        $requete->execute($parametres);

        return array_values($requete->fetchAll());
    }

    public static function transaction(callable $action): void
    {
        $pdo = Db::pdo();
        if ($pdo->inTransaction()) {
            $action();

            return;
        }
        $pdo->beginTransaction();
        try {
            $action();
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }
    }

    /** @param list<int|string> $parametres */
    private static function executer(string $sql, array $parametres): void
    {
        Db::pdo()->prepare($sql)->execute($parametres);
    }

    private static function canonique(string $json): string
    {
        $trier = static function (mixed $v) use (&$trier): mixed {
            if ($v instanceof stdClass) {
                $t = get_object_vars($v);
                ksort($t, SORT_STRING);

                return (object) array_map($trier, $t);
            }

            return is_array($v) ? array_map($trier, $v) : $v;
        };

        $tri = $trier(self::lire($json));

        return $tri instanceof stdClass ? self::ecrireJson($tri) : '';
    }

    private static function lire(string $json): stdClass
    {
        $d = json_decode($json, false, self::PROFONDEUR, JSON_THROW_ON_ERROR);
        if (!$d instanceof stdClass) {
            throw new InvalidArgumentException('Format non reconnu.');
        }

        return $d;
    }

    private static function depuisBlob(mixed $blob): stdClass
    {
        return self::lire(Archives::decompresser(self::texte($blob)));
    }

    private static function ecrireJson(stdClass $d): string
    {
        return json_encode(
            $d,
            JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION,
            self::PROFONDEUR
        );
    }

    private static function champ(?stdClass $o, string $nom): mixed
    {
        return $o === null ? null : ($o->{$nom} ?? null);
    }

    private static function objet(?stdClass $o, string $nom): ?stdClass
    {
        $v = self::champ($o, $nom);

        return $v instanceof stdClass ? $v : null;
    }

    /** @return list<stdClass> */
    private static function liste(?stdClass $o, string $nom): array
    {
        $v = self::champ($o, $nom);

        return is_array($v) ? array_values(array_filter($v, static fn (mixed $x): bool => $x instanceof stdClass)) : [];
    }

    private static function origine(stdClass $e): string
    {
        $source = self::court(self::champ($e, 'source'), 20);
        if ($source !== null) {
            return $source;
        }

        return self::champ($e, 'nolio_id') !== null ? 'nolio' : 'inconnue';
    }

    private static function texte(mixed $v): string
    {
        return is_scalar($v) ? (string) $v : '';
    }

    private static function court(mixed $v, int $longueur): ?string
    {
        $t = self::texte($v);

        return $t === '' ? null : mb_substr($t, 0, $longueur);
    }

    private static function date(mixed $v): ?string
    {
        return preg_match('/^(\d{4})-(\d{2})-(\d{2})/', self::texte($v), $m) === 1
            && checkdate((int) $m[2], (int) $m[3], (int) $m[1]) ? $m[0] : null;
    }

    private static function entier(mixed $v, int $max): ?int
    {
        return is_numeric($v) && $v >= 0 && $v <= $max ? (int) round((float) $v) : null;
    }

    private static function decimal(mixed $v, int $max): ?float
    {
        return is_numeric($v) && $v >= 0 && $v <= $max ? round((float) $v, 3) : null;
    }
}
