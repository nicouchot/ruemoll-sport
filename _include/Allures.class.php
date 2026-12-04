<?php

declare(strict_types=1);

/**
 * Moteur de calcul des allures et des séances. Reprend la logique de l'interface (www/assets/app.js) :
 * « sh tools/verifier.sh » vérifie que les deux donnent les mêmes résultats.
 *
 * Les paramètres sont ceux d'une saison (reference, zones_allure, zones_fc, allures_specifiques).
 * Avec une entrée « table_rpe », une étape en RPE prend le milieu de la zone indiquée ;
 * sans elle, l'estimation reste celle de l'interface actuelle.
 */
final class Allures
{
    /** Table RPE → zone proposée à chaque coureur. */
    public const TABLE_RPE = [
        1 => 'Z1', 2 => 'Z1', 3 => 'Z2', 4 => 'Z2', 5 => 'Z3',
        6 => 'Z3', 7 => 'Z4', 8 => 'Z5', 9 => 'Z6', 10 => 'Z7',
    ];

    private const MARATHON_KM = 42.195;

    /** @var array<mixed> */
    private array $params;

    /**
     * @param array<mixed> $params
     * @param bool $feuille true pour retenir les allures écrites dans la feuille d'origine
     */
    public function __construct(array $params, private readonly bool $feuille = true)
    {
        $this->params = self::completer($params);
    }

    /** @return array<mixed> */
    public function parametres(): array
    {
        return $this->params;
    }

    /**
     * Donne un mode de calcul explicite aux allures spécifiques qui n'en ont pas.
     *
     * @param array<mixed> $p
     * @return array<mixed>
     */
    public static function completer(array $p): array
    {
        foreach ($p['allures_specifiques'] ?? [] as $i => $a) {
            if (!empty($a['mode'])) {
                continue;
            }
            $id = $a['id'] ?? '';
            if ($id === 'AM') {
                $a['mode'] = 'objectif';
                $a['temps'] = $p['reference']['objectif_marathon']['temps'] ?? null;
                $a['distance_km'] = ($p['reference']['objectif_marathon']['distance_km'] ?? null) ?: self::MARATHON_KM;
            } elseif ($id === 'AM_P5') {
                $a['mode'] = 'decalage';
                $a['base'] = 'AM';
                $a['decalage_s'] = 5;
            } else {
                $valeurs = self::derniereAnnee($a, 'valeurs_');
                if ($valeurs !== null) {
                    $a['mode'] = 'fixe';
                    $a['allure'] = $valeurs['allure_min_km'] ?? null;
                }
            }
            $p['allures_specifiques'][$i] = $a;
        }

        return $p;
    }

    /**
     * Paramètres recalés sur une période : VMA, FC max, allure marathon.
     *
     * @param array<mixed> $base
     * @param array<mixed>|null $periode
     * @return array<mixed>
     */
    public static function pourPeriode(array $base, ?array $periode): array
    {
        if ($periode === null) {
            return $base;
        }
        $q = self::completer($base);
        if (!empty($periode['vma_kmh'])) {
            $q['reference']['vma_kmh'] = (float) $periode['vma_kmh'];
        }
        if (!empty($periode['fc_max_bpm'])) {
            $q['reference']['fc_max_bpm'] = (float) $periode['fc_max_bpm'];
        }
        if (!empty($periode['am_temps'])) {
            $q['reference']['objectif_marathon']['temps'] = $periode['am_temps'];
            $q['reference']['objectif_marathon']['distance_km'] = self::MARATHON_KM;
            foreach ($q['allures_specifiques'] ?? [] as $i => $a) {
                if (($a['id'] ?? '') === 'AM') {
                    if (($a['mode'] ?? '') === 'objectif') {
                        $q['allures_specifiques'][$i]['temps'] = $periode['am_temps'];
                        $q['allures_specifiques'][$i]['distance_km'] = self::MARATHON_KM;
                    }
                    break;
                }
            }
        }

        return $q;
    }

    /** « h:mm:ss », « m:ss » ou nombre de secondes. */
    public static function secondes(mixed $temps): int|float|null
    {
        if (empty($temps)) {
            return null;
        }
        $parties = [];
        foreach (explode(':', self::texte($temps)) as $partie) {
            $partie = trim($partie);
            if ($partie !== '' && !is_numeric($partie)) {
                return null;
            }
            $parties[] = $partie === '' ? 0 : $partie + 0;
        }

        return match (count($parties)) {
            3 => $parties[0] * 3600 + $parties[1] * 60 + $parties[2],
            2 => $parties[0] * 60 + $parties[1],
            default => $parties[0],
        };
    }

    /** Allure « m:ss » d'une vitesse en km/h. */
    public static function allure(int|float|null $kmh): string
    {
        if (!$kmh || $kmh <= 0) {
            return '–';
        }
        $s = 3600 / $kmh;
        $m = (int) floor($s / 60);
        $r = (int) round($s - $m * 60);
        if ($r === 60) {
            $m++;
            $r = 0;
        }

        return sprintf('%d:%02d', $m, $r);
    }

    public static function vitesse(mixed $allure): int|float|null
    {
        $s = self::secondes($allure);

        return $s ? 3600 / $s : null;
    }

    /** @return array{lo: float, hi: float, lente: string, rapide: string}|null */
    public function zone(string $id): ?array
    {
        $z = self::parId($this->params['zones_allure'] ?? [], $id);
        if ($z === null) {
            return null;
        }
        $vma = $this->vma();
        $lo = $vma * $z['pct_vma'][0] / 100;
        $hi = $vma * $z['pct_vma'][1] / 100;

        return ['lo' => $lo, 'hi' => $hi, 'lente' => self::allure($lo), 'rapide' => self::allure($hi)];
    }

    /** @return array{lo: int, hi: int}|null */
    public function zoneFc(string $id): ?array
    {
        $z = self::parId($this->params['zones_fc'] ?? [], $id);
        if ($z === null) {
            return null;
        }
        $max = $this->params['reference']['fc_max_bpm'] ?? 0;

        return [
            'lo' => (int) round($max * $z['pct_fc_max'][0] / 100),
            'hi' => (int) round($max * $z['pct_fc_max'][1] / 100),
        ];
    }

    /** Vitesse (km/h) d'une allure spécifique. */
    public function specifique(string $id, int $profondeur = 0): int|float|null
    {
        $a = self::parId($this->params['allures_specifiques'] ?? [], $id);
        if ($a === null || $profondeur > 5) {
            return null;
        }
        switch ($a['mode'] ?? '') {
            case 'objectif':
                $s = self::secondes($a['temps'] ?? null);
                $d = (float) ($a['distance_km'] ?? 0);

                return $s && $d ? 3600 * $d / $s : null;
            case 'decalage':
                $base = $this->specifique(self::texte($a['base'] ?? ''), $profondeur + 1);

                return $base ? 3600 / (3600 / $base + (float) ($a['decalage_s'] ?? 0)) : null;
            case 'pct_vma':
                return $this->vma() * (float) ($a['pct'] ?? 0) / 100;
            case 'fixe':
                return self::vitesse($a['allure'] ?? null);
            default:
                return null;
        }
    }

    /**
     * Vitesse (km/h) retenue pour estimer une étape qui porte cette cible.
     *
     * @param array<mixed> $c
     */
    public function vitesseCible(array $c): int|float|null
    {
        $vma = $this->vma();
        if ($this->avecFeuille($c)) {
            return self::vitesse($c['feuille']);
        }
        if (!empty($c['zone'])) {
            return $this->milieu(self::texte($c['zone']));
        }
        if (!empty($c['zone_fc'])) {
            $n = (int) substr(self::texte($c['zone_fc']), 2) ?: 2;

            return $this->milieu('Z' . min(5, $n));
        }
        if (!empty($c['allure'])) {
            $v = $this->specifique(self::texte($c['allure']));
            if (!$v) {
                return null;
            }
            $ecart = (float) ($c['ecart_s'] ?? 0);

            return $ecart ? 3600 / (3600 / $v + $ecart) : $v;
        }
        if (isset($c['pct_vma'])) {
            $a = $c['pct_vma'][0] ?? null;
            $b = $c['pct_vma'][1] ?? null;
            $m = (($a ?? $b) + ($b ?? $a)) / 2;

            return $vma && $m ? $vma * $m / 100 : null;
        }
        if (!empty($c['allure_min_km'])) {
            return self::vitesse($c['allure_min_km']);
        }
        if (isset($c['rpe'])) {
            $r = isset($c['rpe_min']) ? ($c['rpe'] + $c['rpe_min']) / 2 : $c['rpe'];
            if (isset($this->params['table_rpe'])) {
                $zone = $this->params['table_rpe'][(int) max(1, min(10, round((float) $r)))] ?? null;

                return $zone === null ? null : $this->milieu(self::texte($zone));
            }

            return $vma ? $vma * (50 + 5 * min(10, $r)) / 100 : null;
        }

        return null;
    }

    /**
     * Libellé et valeur affichés pour une cible.
     *
     * @param array<mixed> $c
     * @return array{libelle: string, valeur: string}
     */
    public function cible(array $c): array
    {
        $estimee = !empty($c['estimee']) ? '≈ ' : '';
        if (!empty($c['zone'])) {
            $r = $this->zone(self::texte($c['zone']));
            $valeur = $r === null ? '' : $r['lente'] . '–' . $r['rapide'] . '/km';
            if ($this->avecFeuille($c)) {
                $valeur = self::texte($c['feuille']) . '/km';
            }

            return ['libelle' => $estimee . self::texte($c['zone']), 'valeur' => $valeur];
        }
        if (!empty($c['zone_fc'])) {
            $r = $this->zoneFc(self::texte($c['zone_fc']));

            return [
                'libelle' => self::texte($c['zone_fc']),
                'valeur' => $r === null ? '' : $r['lo'] . '–' . $r['hi'] . ' bpm',
            ];
        }
        if (!empty($c['allure'])) {
            $kmh = $this->specifique(self::texte($c['allure']));
            $ecart = (float) ($c['ecart_s'] ?? 0);
            if ($kmh && $ecart) {
                $kmh = 3600 / (3600 / $kmh + $ecart);
            }
            $libelle = self::texte($c['allure']);
            if ($ecart) {
                $libelle .= ' ' . ($ecart > 0 ? '+' : '−') . self::texte(abs($ecart)) . ' s';
            }

            return ['libelle' => $estimee . $libelle, 'valeur' => $kmh ? self::allure($kmh) . '/km' : ''];
        }
        if (isset($c['pct_vma'])) {
            $vma = $this->vma();
            $a = $c['pct_vma'][0] ?? null;
            $b = $c['pct_vma'][1] ?? null;

            return [
                'libelle' => self::texte($a) . '–' . self::texte($b) . ' % VMA',
                'valeur' => self::allure($vma * ($a ?: 0) / 100) . '–' . self::allure($vma * ($b ?: 0) / 100) . '/km',
            ];
        }
        if (isset($c['cadence'])) {
            return [
                'libelle' => 'Cadence ' . self::texte($c['cadence'][0] ?? '') . '–' . self::texte($c['cadence'][1] ?? ''),
                'valeur' => 'ppm',
            ];
        }
        if (isset($c['rpe'])) {
            $plage = isset($c['rpe_min']) ? self::texte($c['rpe_min']) . '–' : '';

            return ['libelle' => 'RPE ' . $plage . self::texte($c['rpe']) . '/10', 'valeur' => ''];
        }
        if (!empty($c['allure_min_km'])) {
            return ['libelle' => self::texte($c['allure_min_km']) . '/km', 'valeur' => ''];
        }
        if (($c['autre'] ?? null) === 'no_target') {
            return ['libelle' => 'Libre', 'valeur' => ''];
        }

        return ['libelle' => self::texte($c['autre'] ?? null) ?: 'Cible', 'valeur' => ''];
    }

    /**
     * Durée et distance d'une structure de séance.
     *
     * @param array<mixed> $structure
     * @return array{dur: int, km: float, durEst: bool, kmEst: bool, manque: int, auTour: int, rpe: bool}
     */
    public function estimer(array $structure): array
    {
        $t = ['dur' => 0, 'km' => 0.0, 'durEst' => false, 'kmEst' => false, 'manque' => 0, 'auTour' => 0, 'rpe' => false];
        $this->parcourir($structure, 1, $t);
        $t['dur'] = (int) round($t['dur']);

        return $t;
    }

    /**
     * Structure reprise sur d'autres allures : les cibles relatives suivent, les allures fixes deviennent
     * des zones d'après la VMA des paramètres d'origine.
     *
     * @param array<mixed> $structure
     * @return array{st: array<mixed>, warnings: list<string>}
     */
    public function adapter(array $structure, ?self $origine): array
    {
        $alertes = [];
        $rpe = false;
        $st = $this->adapterNoeuds($structure, $origine, $alertes, $rpe);
        if ($rpe) {
            $alertes[] = 'Cibles en RPE (ressenti) : inchangées ; durée et distance estimées.';
        }

        return ['st' => $st, 'warnings' => $alertes];
    }

    /** @param array<mixed> $n */
    public static function dureeEtape(array $n): int|float
    {
        $type = $n['type'] ?? '';
        if ($type === 'repetition' && !empty($n['duree_totale_s'])) {
            return $n['duree_totale_s'];
        }
        $series = $n['series'] ?? [];
        if ($type === 'repetition') {
            return ($n['repetitions'] ?? 1 ?: 1) * self::somme($n['etapes'] ?? []);
        }
        if ($type === 'exercice') {
            $minutees = false;
            foreach ($series as $s) {
                $minutees = $minutees || !empty($s['duree_s']) || !empty($s['recup_s']);
            }
            $total = 0;
            foreach ($series as $s) {
                $total += $minutees
                    ? (($s['duree_s'] ?? 0) ?: ($s['repetitions'] ?? 0) * 3) + ($s['recup_s'] ?? 0)
                    : ($s['repetitions'] ?? 0) * 3;
            }

            return $total;
        }
        if ($type === 'superset') {
            return self::somme($n['exercices'] ?? []);
        }

        return $n['duree_s'] ?? 0;
    }

    /** @param array<mixed> $n */
    private static function repetitions(array $n): int|float
    {
        if (!empty($n['repetitions'])) {
            return $n['repetitions'];
        }
        $une = 0;
        foreach ($n['etapes'] ?? [] as $s) {
            $une += self::dureeEtape($s) ?: 60;
        }
        $une = $une ?: 60;

        return !empty($n['duree_totale_s']) ? max(1, round($n['duree_totale_s'] / $une)) : 1;
    }

    /** @param array<mixed> $noeuds */
    private static function somme(array $noeuds): int|float
    {
        $total = 0;
        foreach ($noeuds as $n) {
            $total += self::dureeEtape($n);
        }

        return $total;
    }

    /**
     * @param array<mixed> $noeuds
     * @param array{dur: int|float, km: float, durEst: bool, kmEst: bool, manque: int, auTour: int, rpe: bool} $t
     */
    private function parcourir(array $noeuds, int|float $fois, array &$t): void
    {
        foreach ($noeuds as $n) {
            $type = $n['type'] ?? '';
            if ($type === 'repetition') {
                $this->parcourir($n['etapes'] ?? [], $fois * self::repetitions($n), $t);
                continue;
            }
            if ($type === 'exercice' || $type === 'superset') {
                $t['dur'] += $fois * self::dureeEtape($n);
                continue;
            }
            $kmh = null;
            foreach ($n['cibles'] ?? [] as $c) {
                $kmh = $this->vitesseCible($c);
                if ($kmh) {
                    if (isset($c['rpe']) && empty($c['zone']) && empty($c['allure']) && !isset($c['pct_vma'])) {
                        $t['rpe'] = true;
                    }
                    break;
                }
            }
            // Récupération ou étape libre : allure facile (Z1).
            $kmh = $kmh ?: ($this->milieu('Z1') ?? 9);
            if (!empty($n['duree_s'])) {
                $t['dur'] += $fois * $n['duree_s'];
                $t['km'] += $fois * $n['duree_s'] * $kmh / 3600;
                $t['kmEst'] = true;
            } elseif (!empty($n['distance_m'])) {
                $t['km'] += $fois * $n['distance_m'] / 1000;
                $t['dur'] += $fois * $n['distance_m'] / 1000 / $kmh * 3600;
                $t['durEst'] = true;
            } elseif (!empty($n['fin_au_tour'])) {
                $t['auTour']++;
            } else {
                $t['manque']++;
            }
        }
    }

    /**
     * @param array<mixed> $noeuds
     * @param list<string> $alertes
     * @return array<mixed>
     */
    private function adapterNoeuds(array $noeuds, ?self $origine, array &$alertes, bool &$rpe): array
    {
        $sortie = [];
        foreach ($noeuds as $n) {
            $type = $n['type'] ?? '';
            if ($type === 'repetition') {
                $n['etapes'] = $this->adapterNoeuds($n['etapes'] ?? [], $origine, $alertes, $rpe);
            } elseif ($type !== 'superset' && $type !== 'exercice') {
                $cibles = [];
                foreach ($n['cibles'] ?? [] as $c) {
                    unset($c['feuille'], $c['estimee']);
                    if (!empty($c['allure_min_km']) && empty($c['allure'])) {
                        $kmh = self::vitesse($c['allure_min_km']);
                        $zone = $kmh && $origine !== null ? $this->zoneDeVitesse($kmh, $origine->vma()) : 'Z2';
                        $libelle = trim(self::texte($n['libelle'] ?? '')) ?: '—';
                        $alertes[] = sprintf(
                            'Étape « %s » : allure fixe %s/km convertie en %s (VMA de la période d\'origine).',
                            $libelle,
                            self::texte($c['allure_min_km']),
                            $zone
                        );
                        $cibles[] = ['zone' => $zone];
                        continue;
                    }
                    if (!empty($c['allure'])) {
                        unset($c['allure_min_km']);
                    }
                    $rpe = $rpe || isset($c['rpe']);
                    $cibles[] = $c;
                }
                $n['cibles'] = $cibles;
            }
            $sortie[] = $n;
        }

        return $sortie;
    }

    private function zoneDeVitesse(int|float $kmh, int|float $vma): string
    {
        $pct = $kmh / $vma * 100;
        $zones = array_values($this->params['zones_allure'] ?? []);
        foreach ($zones as $z) {
            if ($pct < ($z['pct_vma'][1] ?? 0)) {
                return self::texte($z['id']);
            }
        }

        return $zones === [] ? 'Z2' : self::texte($zones[count($zones) - 1]['id']);
    }

    private function milieu(string $zone): ?float
    {
        $r = $this->zone($zone);

        return $r === null ? null : ($r['lo'] + $r['hi']) / 2;
    }

    private function vma(): int|float
    {
        return $this->params['reference']['vma_kmh'] ?? 0;
    }

    /** @param array<mixed> $c */
    private function avecFeuille(array $c): bool
    {
        return $this->feuille && !empty($c['feuille']);
    }

    /**
     * @param array<mixed> $liste
     * @return array<mixed>|null
     */
    private static function parId(array $liste, string $id): ?array
    {
        foreach ($liste as $element) {
            if (($element['id'] ?? null) === $id) {
                return $element;
            }
        }

        return null;
    }

    /**
     * Valeur de la clé « préfixe + année » la plus récente.
     *
     * @param array<mixed> $objet
     * @return array<mixed>|null
     */
    private static function derniereAnnee(array $objet, string $prefixe): ?array
    {
        $cles = array_filter(
            array_map('strval', array_keys($objet)),
            static fn (string $k): bool => preg_match('/^' . preg_quote($prefixe, '/') . '\d{4}$/D', $k) === 1
        );
        if ($cles === []) {
            return null;
        }
        rsort($cles);
        $valeur = $objet[$cles[0]];

        return is_array($valeur) ? $valeur : null;
    }

    private static function texte(mixed $valeur): string
    {
        return is_scalar($valeur) ? (string) $valeur : '';
    }
}
