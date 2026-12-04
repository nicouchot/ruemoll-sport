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
        $stocke = self::compresser($fichier['json']);
        $maintenant = date('Y-m-d H:i:s');
        $cle = $saison ? (int) $fichier['annee'] : $fichier['type'];
        if ($existe) {
            // Le libellé choisi par l'utilisateur est conservé lors d'un remplacement.
            $sql = $saison
                ? 'UPDATE saisons SET donnees = ?, updated_at = ? WHERE user_id = ? AND annee = ?'
                : 'UPDATE documents SET donnees = ?, updated_at = ? WHERE user_id = ? AND type = ?';
            self::ecrire($sql, $stocke, [$maintenant, $userId, $cle]);

            return 'remplacé';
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

        return 'ajouté';
    }

    public static function renommer(int $userId, int $annee, string $libelle): void
    {
        $libelle = trim($libelle);
        if ($libelle === '' || mb_strlen($libelle) > 190) {
            throw new InvalidArgumentException('Libellé obligatoire (190 caractères au plus).');
        }
        Db::pdo()->prepare('UPDATE saisons SET libelle = ? WHERE user_id = ? AND annee = ?')
            ->execute([$libelle, $userId, $annee]);
    }

    public static function supprimerSaison(int $userId, int $annee): void
    {
        Db::pdo()->prepare('DELETE FROM saisons WHERE user_id = ? AND annee = ?')->execute([$userId, $annee]);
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

    private static function compresser(string $json): string
    {
        $stocke = (string) gzencode($json, 9);
        $limite = Db::tailleMaxEnvoi();
        if ($limite !== null && strlen($stocke) > $limite - 65536) {
            throw new InvalidArgumentException('Fichier trop volumineux pour la base, même compressé.');
        }

        return $stocke;
    }

    private static function decompresser(string $stocke): string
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
