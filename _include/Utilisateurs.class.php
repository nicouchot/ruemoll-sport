<?php

declare(strict_types=1);

/**
 * Accès à la table users.
 */
final class Utilisateurs
{
    public const LONGUEUR_MIN = 12;

    public static function compter(): int
    {
        $requete = Db::pdo()->prepare('SELECT COUNT(*) FROM users');
        $requete->execute();

        return (int) $requete->fetchColumn();
    }

    /** @return array<string, mixed>|null */
    public static function parEmail(string $email): ?array
    {
        $requete = Db::pdo()->prepare('SELECT * FROM users WHERE email = ?');
        $requete->execute([self::normaliser($email)]);

        return $requete->fetch() ?: null;
    }

    /** @return array<string, mixed>|null */
    public static function parId(int $id): ?array
    {
        $requete = Db::pdo()->prepare('SELECT * FROM users WHERE id = ?');
        $requete->execute([$id]);

        return $requete->fetch() ?: null;
    }

    /** @return list<array<string, mixed>> */
    public static function lister(): array
    {
        $requete = Db::pdo()->prepare('SELECT * FROM users ORDER BY nom, email');
        $requete->execute();

        return array_values($requete->fetchAll());
    }

    public static function creer(string $email, string $prenom, string $nom, string $motDePasse, string $role = 'user'): void
    {
        $email = self::normaliser($email);
        [$prenom, $nom] = self::identite($prenom, $nom);
        if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 190) {
            throw new InvalidArgumentException('Adresse e-mail non valide.');
        }
        if (self::parEmail($email) !== null) {
            throw new InvalidArgumentException('Un compte existe déjà avec cette adresse.');
        }
        $requete = Db::pdo()->prepare('INSERT INTO users (email, prenom, nom, password_hash, role) VALUES (?, ?, ?, ?, ?)');
        $requete->execute([$email, $prenom, $nom, self::hacher($motDePasse), $role === 'admin' ? 'admin' : 'user']);
    }

    public static function definirIdentite(int $id, string $prenom, string $nom): void
    {
        [$prenom, $nom] = self::identite($prenom, $nom);
        Db::pdo()->prepare('UPDATE users SET prenom = ?, nom = ? WHERE id = ?')->execute([$prenom, $nom, $id]);
    }

    /** @param array<string, mixed> $utilisateur */
    public static function nomComplet(array $utilisateur): string
    {
        return trim(($utilisateur['prenom'] ?? '') . ' ' . $utilisateur['nom']);
    }

    public static function definirMotDePasse(int $id, string $motDePasse): void
    {
        Db::pdo()->prepare('UPDATE users SET password_hash = ? WHERE id = ?')
            ->execute([self::hacher($motDePasse), $id]);
    }

    public static function definirActif(int $id, bool $actif): void
    {
        Db::pdo()->prepare('UPDATE users SET actif = ? WHERE id = ?')->execute([$actif ? 1 : 0, $id]);
    }

    public static function noterConnexion(int $id): void
    {
        Db::pdo()->prepare('UPDATE users SET last_login_at = ? WHERE id = ?')->execute([date('Y-m-d H:i:s'), $id]);
    }

    public static function algorithme(): string
    {
        return defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_BCRYPT;
    }

    /** @return array{string, string} prénom et nom contrôlés */
    private static function identite(string $prenom, string $nom): array
    {
        $prenom = trim($prenom);
        $nom = trim($nom);
        if ($prenom === '' || $nom === '' || mb_strlen($prenom) > 120 || mb_strlen($nom) > 120) {
            throw new InvalidArgumentException('Prénom et nom obligatoires (120 caractères au plus chacun).');
        }

        return [$prenom, $nom];
    }

    private static function hacher(string $motDePasse): string
    {
        if (mb_strlen($motDePasse) < self::LONGUEUR_MIN) {
            throw new InvalidArgumentException('Mot de passe trop court (' . self::LONGUEUR_MIN . ' caractères au moins).');
        }
        // bcrypt ignore tout ce qui dépasse 72 octets.
        if (strlen($motDePasse) > 72) {
            throw new InvalidArgumentException('Mot de passe trop long (72 octets au plus).');
        }

        return password_hash($motDePasse, self::algorithme());
    }

    private static function normaliser(string $email): string
    {
        return mb_strtolower(trim($email));
    }
}
