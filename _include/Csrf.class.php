<?php

declare(strict_types=1);

/**
 * Jeton anti-CSRF lié à la session.
 */
final class Csrf
{
    public static function jeton(): string
    {
        return $_SESSION['csrf'] ??= bin2hex(random_bytes(32));
    }

    public static function champCache(): string
    {
        return '<input type="hidden" name="csrf" value="' . self::jeton() . '">';
    }

    public static function valide(string $jeton): bool
    {
        return hash_equals(self::jeton(), $jeton);
    }

    /** Arrête la requête si le jeton envoyé ne correspond pas. */
    public static function exiger(): void
    {
        if (!self::valide(Web::champ('csrf'))) {
            http_response_code(400);
            exit('Formulaire expiré : revenir à la page précédente et la recharger.');
        }
    }
}
