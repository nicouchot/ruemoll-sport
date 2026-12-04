<?php

declare(strict_types=1);

/**
 * Reconnaît et contrôle un fichier JSON importé : archive d'une saison, allures ou itinéraires.
 */
final class Import
{
    public const TAILLE_MAX = 15 * 1024 * 1024;

    /** MariaDB refuse (JSON_VALID) les documents imbriqués sur plus de 32 niveaux. */
    private const PROFONDEUR_MAX = 31;

    /**
     * @return array{type: 'saison'|'allures'|'itineraires', annee: int|null, titre: string, resume: string, json: string}
     */
    public static function analyser(string $contenu): array
    {
        if (str_starts_with($contenu, "\xEF\xBB\xBF")) {
            $contenu = substr($contenu, 3);
        }
        if (strlen($contenu) > self::TAILLE_MAX) {
            throw new InvalidArgumentException('Fichier trop volumineux (15 Mo au plus).');
        }
        try {
            $d = json_decode($contenu, true, self::PROFONDEUR_MAX + 1, JSON_THROW_ON_ERROR);
        } catch (JsonException $e) {
            throw new InvalidArgumentException('Ce n\'est pas un fichier JSON lisible (' . $e->getMessage() . ').');
        }
        if (!is_array($d)) {
            throw new InvalidArgumentException('Format non reconnu.');
        }

        if (isset($d['meta'], $d['calendrier'])) {
            return self::saison($d, $contenu);
        }
        if (is_array($d['periodes'] ?? null) && is_array($d['actuel'] ?? null)) {
            return self::document('allures', count($d['periodes']) . ' périodes', $contenu);
        }
        if (is_array($d['itineraires'] ?? null)) {
            return self::document('itineraires', count($d['itineraires']) . ' itinéraires', $contenu);
        }

        throw new InvalidArgumentException('Format non reconnu : attendu une archive de saison, allures.json ou itineraires.json.');
    }

    /**
     * @param array<mixed> $d
     * @return array{type: 'saison', annee: int, titre: string, resume: string, json: string}
     */
    private static function saison(array $d, string $contenu): array
    {
        $debut = $d['meta']['periode']['debut'] ?? null;
        if (!is_string($debut) || !preg_match('/^\d{4}-\d{2}-\d{2}/', $debut)) {
            throw new InvalidArgumentException('Archive incomplète : meta.periode.debut manquant.');
        }
        if (!is_array($d['calendrier']['evenements'] ?? null)
            || !is_array($d['catalogue']['familles'] ?? null)
            || !is_array($d['parametres'] ?? null)) {
            throw new InvalidArgumentException('Archive incomplète : calendrier, catalogue ou paramètres manquants.');
        }
        // Même règle que l'interface pour déterminer la saison.
        $annee = (int) ($d['meta']['saison'] ?? substr($debut, 0, 4));
        if ($annee < 1990 || $annee > 2100) {
            throw new InvalidArgumentException('Année de saison non plausible.');
        }

        return [
            'type' => 'saison',
            'annee' => $annee,
            'titre' => 'Saison ' . $annee,
            'resume' => count($d['calendrier']['evenements']) . ' événements',
            'json' => $contenu,
        ];
    }

    /**
     * @param 'allures'|'itineraires' $type
     * @return array{type: 'allures'|'itineraires', annee: null, titre: string, resume: string, json: string}
     */
    private static function document(string $type, string $resume, string $contenu): array
    {
        $titre = $type === 'allures' ? 'Allures' : 'Itinéraires';

        return ['type' => $type, 'annee' => null, 'titre' => $titre, 'resume' => $resume, 'json' => $contenu];
    }
}
