<?php

declare(strict_types=1);

/**
 * Socle des pages PHP : HTTPS, en-têtes de sécurité, session, échappement et gabarit.
 */
final class Web
{
    public const NOM = 'Carnet d\'entraînement';

    /** Écrans de l'interface, repris de ROUTES dans assets/app.js pour l'accès rapide depuis le bandeau. */
    private const ECRANS = [
        'tableau' => ['◧', 'Tableau de bord'],
        'calendrier' => ['▦', 'Calendrier'],
        'catalogue' => ['☰', 'Catalogue des séances'],
        'planification' => ['⧉', 'Séances planifiées'],
        'itineraires' => ['⇝', 'Itinéraires'],
        'objectifs' => ['⚑', 'Objectifs'],
        'sante' => ['♥', 'Métriques santé'],
        'recherche' => ['⌕', 'Recherche'],
        'allures' => ['⚙', 'Paramètres'],
    ];

    public static function demarrer(): void
    {
        ini_set('display_errors', '0');
        $local = PHP_SAPI === 'cli-server';
        self::imposerHttps();
        header("Content-Security-Policy: default-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
        header('X-Content-Type-Options: nosniff');
        header('Referrer-Policy: same-origin');
        header('Cache-Control: no-store');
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

    /** Redirige vers HTTPS, puis demande au navigateur de s'y tenir (sauf sur le serveur local de PHP). */
    public static function imposerHttps(): void
    {
        if (PHP_SAPI === 'cli-server') {
            return;
        }
        if (($_SERVER['HTTPS'] ?? '') === '' || $_SERVER['HTTPS'] === 'off') {
            header('Location: https://' . $_SERVER['HTTP_HOST'] . $_SERVER['REQUEST_URI'], true, 301);
            exit;
        }
        header('Strict-Transport-Security: max-age=15552000');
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
            $corps = self::bandeau(null) . '<main class="seul">' . $entete . $bandeau . $contenu . '</main>';
        } else {
            $menu = '<nav class="side">' . self::liensCompte($utilisateur, 'nav') . '</nav>';
            $corps = self::bandeau($utilisateur) . '<div class="app">' . $menu . '<main>' . $entete . $bandeau . $contenu . '</main></div>';
        }

        header('Content-Type: text/html; charset=utf-8');
        echo '<!doctype html><html lang="fr"><head><meta charset="utf-8">'
            . '<meta name="viewport" content="width=device-width, initial-scale=1">'
            . '<title>' . self::e($titre) . ' – ' . self::e(self::NOM) . '</title>'
            . '<link rel="stylesheet" href="assets/compte.css"><link rel="stylesheet" href="assets/bandeau.css">'
            . '<script src="assets/bandeau.js" defer></script></head><body>' . $corps . '</body></html>';
    }

    /** @param array<string, mixed>|null $utilisateur */
    private static function bandeau(?array $utilisateur): string
    {
        $onglets = '';
        if ($utilisateur !== null) {
            $application = '';
            foreach (self::ECRANS as $ecran => [$icone, $texte]) {
                $application .= '<a href="./#/' . $ecran . '"><span class="ico">' . $icone . '</span>' . self::e($texte) . '</a>';
            }
            $compte = self::liensCompte($utilisateur, '') . self::formulaireDeconnexion();
            $onglets = '<nav class="onglets">'
                . self::onglet('', './', 'Entraînement', 'Accès rapide à l\'entraînement', $application)
                . self::onglet('on', 'compte.php', Utilisateurs::nomComplet($utilisateur), 'Gestion du compte', $compte)
                . '</nav>';
        }

        return '<header class="barre"><a class="marque" href="./?accueil=1#/tableau">' . self::e(self::NOM) . '</a>' . $onglets . '</header>';
    }

    private static function onglet(string $classe, string $cible, string $texte, string $titre, string $menu): string
    {
        return '<div class="onglet ' . $classe . '"><a href="' . $cible . '">' . self::e($texte) . '</a>'
            . '<details name="menu"><summary aria-label="' . self::e($titre) . '" title="' . self::e($titre) . '">▾</summary>'
            . '<div class="deroulant">' . $menu . '</div></details></div>';
    }

    /** @param array<string, mixed> $utilisateur */
    private static function liensCompte(array $utilisateur, string $classe): string
    {
        $page = basename($_SERVER['SCRIPT_NAME'] ?? '');
        $lien = static function (string $cible, string $icone, string $texte) use ($page, $classe): string {
            $classes = $classe === '' ? '' : ' class="' . $classe . ($cible === $page ? ' on' : '') . '"';

            return '<a' . $classes . ' href="' . $cible . '"><span class="ico">' . $icone . '</span>' . $texte . '</a>';
        };

        return $lien('donnees.php', '⇅', 'Mes données')
            . $lien('compte.php', '◉', 'Mon compte')
            . ($utilisateur['role'] === 'admin' ? $lien('utilisateurs.php', '☰', 'Utilisateurs') : '');
    }

    private static function formulaireDeconnexion(): string
    {
        return '<form method="post" action="deconnexion.php">' . Csrf::champCache()
            . '<button class="btn">Se déconnecter</button></form>';
    }
}
