<?php

declare(strict_types=1);

/**
 * Connexion, session et limitation des essais.
 */
final class Auth
{
    private const FENETRE_S = 900;
    private const MAX_PAR_COMPTE_ET_IP = 5;
    private const MAX_PAR_IP = 20;
    private const INACTIVITE_S = 7200;

    /** @return 'ok'|'refuse'|'bloque' */
    public static function connecter(string $email, string $motDePasse): string
    {
        $email = mb_substr(mb_strtolower(trim($email)), 0, 190);
        $ip = substr($_SERVER['REMOTE_ADDR'] ?? '', 0, 45);
        if (self::estBloque($email, $ip)) {
            return 'bloque';
        }

        $utilisateur = Utilisateurs::parEmail($email);
        // Un compte inconnu coûte le même temps de calcul qu'un compte existant.
        $hash = $utilisateur['password_hash'] ?? password_hash(bin2hex(random_bytes(8)), Utilisateurs::algorithme());
        $valide = password_verify($motDePasse, $hash) && $utilisateur !== null && (int) $utilisateur['actif'] === 1;

        self::noterEssai($email, $ip, $valide);
        if (!$valide) {
            return 'refuse';
        }

        session_regenerate_id(true);
        $_SESSION = ['uid' => (int) $utilisateur['id']];
        self::memoriser($utilisateur);
        Utilisateurs::noterConnexion((int) $utilisateur['id']);

        return 'ok';
    }

    /**
     * Utilisateur de la session, relu en base : un compte désactivé ou un mot de passe changé
     * ferme les sessions ouvertes.
     *
     * @return array<string, mixed>|null
     */
    public static function utilisateur(): ?array
    {
        if (!isset($_SESSION['uid'])) {
            return null;
        }
        $utilisateur = Utilisateurs::parId((int) $_SESSION['uid']);
        if (
            $utilisateur === null
            || (int) $utilisateur['actif'] !== 1
            || !hash_equals(self::empreinte($utilisateur), (string) ($_SESSION['empreinte'] ?? ''))
            || time() - (int) ($_SESSION['vu'] ?? 0) > self::INACTIVITE_S
        ) {
            self::deconnecter();

            return null;
        }
        $_SESSION['vu'] = time();

        return $utilisateur;
    }

    /** @return array<string, mixed> */
    public static function exiger(): array
    {
        return self::utilisateur() ?? Web::rediriger('connexion.php');
    }

    /** @return array<string, mixed> */
    public static function exigerAdmin(): array
    {
        $utilisateur = self::exiger();
        if ($utilisateur['role'] !== 'admin') {
            Web::introuvable();
        }

        return $utilisateur;
    }

    /** @param array<string, mixed> $utilisateur */
    public static function memoriser(array $utilisateur): void
    {
        $_SESSION['empreinte'] = self::empreinte($utilisateur);
        $_SESSION['vu'] = time();
    }

    public static function deconnecter(): void
    {
        $_SESSION = [];
        session_regenerate_id(true);
    }

    /** @param array<string, mixed> $utilisateur */
    private static function empreinte(array $utilisateur): string
    {
        return hash('sha256', (string) $utilisateur['password_hash']);
    }

    private static function estBloque(string $email, string $ip): bool
    {
        $depuis = date('Y-m-d H:i:s', time() - self::FENETRE_S);
        $requete = Db::pdo()->prepare(
            'SELECT COUNT(*) FROM login_attempts WHERE reussie = 0 AND tentee_le > ? AND ip = ? AND email = ?'
        );
        $requete->execute([$depuis, $ip, $email]);
        if ((int) $requete->fetchColumn() >= self::MAX_PAR_COMPTE_ET_IP) {
            return true;
        }
        $requete = Db::pdo()->prepare(
            'SELECT COUNT(*) FROM login_attempts WHERE reussie = 0 AND tentee_le > ? AND ip = ?'
        );
        $requete->execute([$depuis, $ip]);

        return (int) $requete->fetchColumn() >= self::MAX_PAR_IP;
    }

    private static function noterEssai(string $email, string $ip, bool $reussie): void
    {
        Db::pdo()->prepare('INSERT INTO login_attempts (ip, email, reussie, tentee_le) VALUES (?, ?, ?, ?)')
            ->execute([$ip, $email, $reussie ? 1 : 0, date('Y-m-d H:i:s')]);
        // Purge au fil de l'eau : le journal des essais n'a pas vocation à être conservé.
        Db::pdo()->prepare('DELETE FROM login_attempts WHERE tentee_le < ?')
            ->execute([date('Y-m-d H:i:s', time() - 30 * 86400)]);
    }
}
