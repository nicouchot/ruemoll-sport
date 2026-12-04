<?php

declare(strict_types=1);

/**
 * Socle des pages PHP : HTTPS, en-têtes de sécurité, session, échappement et gabarit.
 */
final class Web
{
    public static function demarrer(): void
    {
        ini_set('display_errors', '0');
        $local = PHP_SAPI === 'cli-server';
        if (!$local && (($_SERVER['HTTPS'] ?? '') === '' || $_SERVER['HTTPS'] === 'off')) {
            header('Location: https://' . $_SERVER['HTTP_HOST'] . $_SERVER['REQUEST_URI'], true, 301);
            exit;
        }
        header("Content-Security-Policy: default-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
        header('X-Content-Type-Options: nosniff');
        header('Referrer-Policy: same-origin');
        header('Cache-Control: no-store');
        if (!$local) {
            header('Strict-Transport-Security: max-age=15552000');
        }
        session_name('ruemoll_sport');
        session_set_cookie_params([
            'path' => '/',
            'secure' => !$local,
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
        ini_set('session.use_strict_mode', '1');
        session_start();
    }

    public static function e(string $texte): string
    {
        return htmlspecialchars($texte, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    }

    public static function envoi(): bool
    {
        return ($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST';
    }

    /** Champ de formulaire sous forme de chaîne (une valeur absente ou un tableau donne ''). */
    public static function champ(string $nom): string
    {
        $valeur = $_POST[$nom] ?? '';

        return is_string($valeur) ? $valeur : '';
    }

    public static function rediriger(string $page): never
    {
        header('Location: ' . $page, true, 303);
        exit;
    }

    public static function introuvable(): never
    {
        http_response_code(404);
        exit('Page introuvable');
    }

    /**
     * Gabarit reprenant celui de l'interface : menu latéral une fois connecté, carte centrée sinon.
     *
     * @param string $contenu HTML déjà échappé
     * @param array<string, mixed>|null $utilisateur
     */
    public static function page(string $titre, string $contenu, ?array $utilisateur = null, string $message = '', bool $erreur = false, string $aide = ''): void
    {
        $bandeau = $message === '' ? '' : '<p class="bandeau ' . ($erreur ? 'ko' : 'ok') . '">' . self::e($message) . '</p>';
        $entete = '<div class="top"><div><h2>' . self::e($titre) . '</h2>'
            . ($aide === '' ? '' : '<div class="hint">' . self::e($aide) . '</div>') . '</div></div>';

        if ($utilisateur === null) {
            $corps = '<main class="seul"><div class="marque"><h1>Archive d\'entraînement</h1></div>'
                . $entete . $bandeau . $contenu . '</main>';
        } else {
            $page = basename($_SERVER['SCRIPT_NAME'] ?? '');
            $lien = static fn (string $cible, string $icone, string $texte): string => '<a class="nav'
                . ($cible === $page ? ' on' : '') . '" href="' . $cible . '"><span class="ico">' . $icone . '</span>' . $texte . '</a>';
            $menu = '<nav class="side"><h1>Archive d\'entraînement</h1><div class="sub">' . self::e(Utilisateurs::nomComplet($utilisateur)) . '</div>'
                . $lien('./', '▦', 'Entraînement')
                . $lien('donnees.php', '⇅', 'Mes données')
                . $lien('compte.php', '◉', 'Mon compte')
                . ($utilisateur['role'] === 'admin' ? $lien('utilisateurs.php', '☰', 'Utilisateurs') : '')
                . '<div class="foot"><form method="post" action="deconnexion.php">' . Csrf::champCache()
                . '<button class="btn">Se déconnecter</button></form></div></nav>';
            $corps = '<div class="app">' . $menu . '<main>' . $entete . $bandeau . $contenu . '</main></div>';
        }

        header('Content-Type: text/html; charset=utf-8');
        echo '<!doctype html><html lang="fr"><head><meta charset="utf-8">'
            . '<meta name="viewport" content="width=device-width, initial-scale=1">'
            . '<title>' . self::e($titre) . ' – Archive d\'entraînement</title>'
            . '<link rel="stylesheet" href="assets/compte.css"></head><body>' . $corps . '</body></html>';
    }
}
