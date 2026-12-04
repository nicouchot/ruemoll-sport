<?php

// Gestion des comptes, réservée aux administrateurs. Il n'y a pas d'inscription libre.

declare(strict_types=1);

require __DIR__ . '/../_include/bootstrap.php';

Web::demarrer();
$admin = Auth::exigerAdmin();

$message = '';
$erreur = false;
if (Web::envoi()) {
    Csrf::exiger();
    $id = (int) Web::champ('id');
    try {
        switch (Web::champ('action')) {
            case 'creer':
                Utilisateurs::creer(Web::champ('email'), Web::champ('prenom'), Web::champ('nom'), Web::champ('mot_de_passe'), Web::champ('role'));
                $message = 'Compte créé.';
                break;
            case 'activer':
            case 'desactiver':
                if ($id === (int) $admin['id']) {
                    throw new InvalidArgumentException('Impossible de désactiver son propre compte.');
                }
                Utilisateurs::definirActif($id, Web::champ('action') === 'activer');
                $message = 'Compte mis à jour.';
                break;
            case 'mot_de_passe':
                if ($id === (int) $admin['id']) {
                    throw new InvalidArgumentException('Changer son propre mot de passe depuis « Mon compte ».');
                }
                Utilisateurs::definirMotDePasse($id, Web::champ('mot_de_passe'));
                $message = 'Mot de passe réinitialisé.';
                break;
        }
    } catch (InvalidArgumentException $e) {
        $message = $e->getMessage();
        $erreur = true;
    }
}

$min = Utilisateurs::LONGUEUR_MIN;
$lignes = '';
foreach (Utilisateurs::lister() as $u) {
    $actif = (int) $u['actif'] === 1;
    $actions = '';
    if ((int) $u['id'] !== (int) $admin['id']) {
        $cache = Csrf::champCache() . '<input type="hidden" name="id" value="' . (int) $u['id'] . '">';
        $actions = '<form method="post">' . $cache . '<button class="btn" name="action" value="' . ($actif ? 'desactiver' : 'activer') . '">'
            . ($actif ? 'Désactiver' : 'Activer') . '</button></form>'
            . '<form method="post">' . $cache . '<input type="password" name="mot_de_passe" placeholder="Nouveau mot de passe" required minlength="' . $min . '" autocomplete="new-password">'
            . '<button class="btn" name="action" value="mot_de_passe">Réinitialiser</button></form>';
    }
    $lignes .= '<tr><td>' . Web::e(Utilisateurs::nomComplet($u)) . '<br><small class="muted">' . Web::e($u['email']) . '</small></td><td>'
        . ($u['role'] === 'admin' ? 'Administrateur' : 'Utilisateur') . '</td><td>' . ($actif ? 'Actif' : 'Désactivé')
        . '</td><td>' . $actions . '</td></tr>';
}

Web::page('Utilisateurs', '<div class="card"><table class="t"><thead><tr><th>Compte</th><th>Rôle</th><th>État</th><th>Actions</th></tr></thead><tbody>'
    . $lignes . '</tbody></table></div>'
    . '<form method="post" class="card etroit"><h3>Nouveau compte</h3>' . Csrf::champCache()
    . '<div class="duo"><label>Prénom<input type="text" name="prenom" required maxlength="120" autocomplete="off"></label>'
    . '<label>Nom<input type="text" name="nom" required maxlength="120" autocomplete="off"></label></div>'
    . '<label>Adresse e-mail<input type="email" name="email" required autocomplete="off"></label>'
    . '<label>Mot de passe provisoire (' . $min . ' caractères au moins)<input type="password" name="mot_de_passe" required minlength="' . $min . '" autocomplete="new-password"></label>'
    . '<label>Rôle<select name="role"><option value="user">Utilisateur</option><option value="admin">Administrateur</option></select></label>'
    . '<button class="btn primary" name="action" value="creer">Créer</button></form>', $admin, $message, $erreur);
