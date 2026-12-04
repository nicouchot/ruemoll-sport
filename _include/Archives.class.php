<?php

declare(strict_types=1);

/**
 * Données d'entraînement d'un utilisateur. Chaque requête est limitée à son propriétaire.
 */
final class Archives
{
    /** @return list<array<string, mixed>> */
    public static function saisons(int $userId): array
    {
        $requete = Db::pdo()->prepare(
            'SELECT annee, libelle, LENGTH(donnees) AS taille, updated_at FROM saisons WHERE user_id = ? ORDER BY annee DESC'
        );
        $requete->execute([$userId]);

        return array_values($requete->fetchAll());
    }

    /** @return list<array<string, mixed>> */
    public static function documents(int $userId): array
    {
        $requete = Db::pdo()->prepare(
            'SELECT type, LENGTH(donnees) AS taille, updated_at FROM documents WHERE user_id = ? ORDER BY type'
        );
        $requete->execute([$userId]);

        return array_values($requete->fetchAll());
    }

    /** Saison telle que l'interface la reçoit : depuis les nouvelles tables une fois les données migrées. */
    public static function saisonCourante(int $userId, int $annee): ?string
    {
        $migree = Carnet::estActif($userId) ? Carnet::saison($userId, $annee) : null;

        return $migree ?? self::saison($userId, $annee);
    }

    public static function documentCourant(int $userId, string $type): ?string
    {
        $migre = $type === 'allures' && Carnet::estActif($userId) ? Carnet::allures($userId) : null;

        return $migre ?? self::document($userId, $type);
    }

    public static function saison(int $userId, int $annee): ?string
    {
        $requete = Db::pdo()->prepare('SELECT donnees FROM saisons WHERE user_id = ? AND annee = ?');
        $requete->execute([$userId, $annee]);
        $donnees = $requete->fetchColumn();

        return $donnees === false ? null : self::decompresser((string) $donnees);
    }

    public static function document(int $userId, string $type): ?string
    {
        $requete = Db::pdo()->prepare('SELECT donnees FROM documents WHERE user_id = ? AND type = ?');
        $requete->execute([$userId, $type]);
        $donnees = $requete->fetchColumn();

        return $donnees === false ? null : self::decompresser((string) $donnees);
    }

    /**
     * Enregistre un fichier analysé par Import. Sans $remplacer, des données existantes sont conservées.
     *
     * @param array{type: string, annee: int|null, titre: string, json: string} $fichier
     * @return 'ajouté'|'remplacé'|'conservé'
     */
    public static function enregistrer(int $userId, array $fichier, bool $remplacer): string
    {
        $saison = $fichier['type'] === 'saison';
        $existe = $saison
            ? self::saison($userId, (int) $fichier['annee']) !== null
            : self::document($userId, $fichier['type']) !== null;
        if ($existe && !$remplacer) {
            return 'conservé';
        }
        // Les données migrées sont mises à jour en même temps que la copie d'origine, ou pas du tout.
        $actif = Carnet::estActif($userId);
        Carnet::transaction(static function () use ($userId, $fichier, $existe, $saison, $actif): void {
            self::stocker($userId, $fichier, $existe);
            if (!$actif) {
                return;
            }
            if ($saison) {
                $annee = (int) $fichier['annee'];
                $libelles = array_column(self::saisons($userId), 'libelle', 'annee');
                Carnet::importerSaison($userId, $annee, (string) ($libelles[$annee] ?? $fichier['titre']), $fichier['json']);
            } elseif ($fichier['type'] === 'allures') {
                Carnet::importerAllures($userId, $fichier['json']);
            }
        });

        return $existe ? 'remplacé' : 'ajouté';
    }

    /** @param array{type: string, annee: int|null, titre: string, json: string} $fichier */
    private static function stocker(int $userId, array $fichier, bool $existe): void
    {
        $saison = $fichier['type'] === 'saison';
        $stocke = self::compresser($fichier['json']);
        $maintenant = date('Y-m-d H:i:s');
        $cle = $saison ? (int) $fichier['annee'] : $fichier['type'];
        if ($existe) {
            // Le libellé choisi par l'utilisateur est conservé lors d'un remplacement.
            $sql = $saison
                ? 'UPDATE saisons SET donnees = ?, updated_at = ? WHERE user_id = ? AND annee = ?'
                : 'UPDATE documents SET donnees = ?, updated_at = ? WHERE user_id = ? AND type = ?';
            self::ecrire($sql, $stocke, [$maintenant, $userId, $cle]);

            return;
        }
        if ($saison) {
            self::ecrire(
                'INSERT INTO saisons (donnees, user_id, annee, libelle, updated_at) VALUES (?, ?, ?, ?, ?)',
                $stocke,
                [$userId, $cle, $fichier['titre'], $maintenant]
            );
        } else {
            self::ecrire(
                'INSERT INTO documents (donnees, user_id, type, updated_at) VALUES (?, ?, ?, ?)',
                $stocke,
                [$userId, $cle, $maintenant]
            );
        }
    }

    public static function renommer(int $userId, int $annee, string $libelle): void
    {
        $libelle = trim($libelle);
        if ($libelle === '' || mb_strlen($libelle) > 190) {
            throw new InvalidArgumentException('Libellé obligatoire (190 caractères au plus).');
        }
        $actif = Carnet::estActif($userId);
        Carnet::transaction(static function () use ($userId, $annee, $libelle, $actif): void {
            Db::pdo()->prepare('UPDATE saisons SET libelle = ? WHERE user_id = ? AND annee = ?')
                ->execute([$libelle, $userId, $annee]);
            if ($actif) {
                Carnet::renommer($userId, $annee, $libelle);
            }
        });
    }

    public static function supprimerSaison(int $userId, int $annee): void
    {
        $actif = Carnet::estActif($userId);
        Carnet::transaction(static function () use ($userId, $annee, $actif): void {
            Db::pdo()->prepare('DELETE FROM saisons WHERE user_id = ? AND annee = ?')->execute([$userId, $annee]);
            if ($actif) {
                Carnet::supprimerSaison($userId, $annee);
            }
        });
    }

    /**
     * La requête attend les données en premier paramètre.
     *
     * @param list<int|string> $autres
     */
    private static function ecrire(string $sql, string $donnees, array $autres): void
    {
        $requete = Db::pdo()->prepare($sql);
        $requete->bindValue(1, $donnees, PDO::PARAM_LOB);
        foreach ($autres as $i => $valeur) {
            $requete->bindValue($i + 2, $valeur, is_int($valeur) ? PDO::PARAM_INT : PDO::PARAM_STR);
        }
        $requete->execute();
    }

    public static function compresser(string $json): string
    {
        $stocke = (string) gzencode($json, 9);
        $limite = Db::tailleMaxEnvoi();
        if ($limite !== null && strlen($stocke) > $limite - 65536) {
            throw new InvalidArgumentException('Fichier trop volumineux pour la base, même compressé.');
        }

        return $stocke;
    }

    public static function decompresser(string $stocke): string
    {
        // Les lignes enregistrées avant la compression sont du JSON en clair.
        if (!str_starts_with($stocke, "\x1f\x8b")) {
            return $stocke;
        }
        $json = gzdecode($stocke);
        if ($json === false) {
            throw new RuntimeException('Données illisibles en base.');
        }

        return $json;
    }
}
