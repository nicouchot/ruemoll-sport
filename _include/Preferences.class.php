<?php

declare(strict_types=1);

/**
 * Réglages et saisies faites dans l'interface, propres à chaque compte.
 * Chaque valeur est un document JSON conservé tel quel.
 */
final class Preferences
{
    public const MOTIF_CLE = '/^nolio_[a-z0-9_]+(:[A-Za-z0-9_.\-]{1,120})?$/D';
    private const MAX_CLES = 200;
    private const MAX_OCTETS = 900000;
    private const MARGE_PAQUET = 65536;

    public static function cleValide(string $cle): bool
    {
        return preg_match(self::MOTIF_CLE, $cle) === 1;
    }

    /** @return array<string, string> clé => JSON */
    public static function toutes(int $utilisateurId): array
    {
        $requete = Db::pdo()->prepare('SELECT cle, valeur FROM preferences WHERE user_id = ? ORDER BY cle');
        $requete->execute([$utilisateurId]);

        return $requete->fetchAll(PDO::FETCH_KEY_PAIR);
    }

    /** @return 'ok'|'trop_gros'|'trop_de_cles' */
    public static function enregistrer(int $utilisateurId, string $cle, string $json): string
    {
        $limite = self::MAX_OCTETS;
        $paquet = Db::tailleMaxEnvoi();
        if ($paquet !== null) {
            $limite = min($limite, $paquet - self::MARGE_PAQUET);
        }
        if (strlen($json) > $limite) {
            return 'trop_gros';
        }

        $pdo = Db::pdo();
        $requete = $pdo->prepare('SELECT 1 FROM preferences WHERE user_id = ? AND cle = ?');
        $requete->execute([$utilisateurId, $cle]);
        if ($requete->fetchColumn() !== false) {
            $pdo->prepare('UPDATE preferences SET valeur = ? WHERE user_id = ? AND cle = ?')
                ->execute([$json, $utilisateurId, $cle]);

            return 'ok';
        }

        $requete = $pdo->prepare('SELECT COUNT(*) FROM preferences WHERE user_id = ?');
        $requete->execute([$utilisateurId]);
        if ((int) $requete->fetchColumn() >= self::MAX_CLES) {
            return 'trop_de_cles';
        }
        $pdo->prepare('INSERT INTO preferences (user_id, cle, valeur) VALUES (?, ?, ?)')
            ->execute([$utilisateurId, $cle, $json]);

        return 'ok';
    }

    public static function supprimer(int $utilisateurId, string $cle): void
    {
        Db::pdo()->prepare('DELETE FROM preferences WHERE user_id = ? AND cle = ?')
            ->execute([$utilisateurId, $cle]);
    }
}
