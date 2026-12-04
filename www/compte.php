<?php

declare(strict_types=1);

require __DIR__ . '/../_include/bootstrap.php';

Web::demarrer();
$utilisateur = Auth::exiger();

$message = '';
$erreur = false;
if (Web::envoi()) {
    Csrf::exiger();
    try {
        if (Web::champ('action') === 'identite') {
            Utilisateurs::definirIdentite((int) $utilisateur['id'], Web::champ('prenom'), Web::champ('nom'));
            $utilisateur = Utilisateurs::parId((int) $utilisateur['id']) ?? Web::rediriger('connexion.php');
            $message = 'Informations enregistrées.';
        } else {
            if (!password_verify(Web::champ('actuel'), $utilisateur['password_hash'])) {
                throw new InvalidArgumentException('Mot de passe actuel incorrect.');
            }
            if (Web::champ('mot_de_passe') !== Web::champ('confirmation')) {
                throw new InvalidArgumentException('Les deux mots de passe diffèrent.');
            }
            Utilisateurs::definirMotDePasse((int) $utilisateur['id'], Web::champ('mot_de_passe'));
            $utilisateur = Utilisateurs::parId((int) $utilisateur['id']) ?? Web::rediriger('connexion.php');
            session_regenerate_id(true);
            Auth::memoriser($utilisateur);
            $message = 'Mot de passe modifié.';
        }
    } catch (InvalidArgumentException $e) {
        $message = $e->getMessage();
        $erreur = true;
    }
}

$min = Utilisateurs::LONGUEUR_MIN;
Web::page('Mon compte', '<div class="grid g2"><form method="post" class="card"><h3>Mes informations</h3>' . Csrf::champCache()
    . '<div class="duo"><label>Prénom<input type="text" name="prenom" required maxlength="120" autocomplete="given-name" value="' . Web::e($utilisateur['prenom'] ?? '') . '"></label>'
    . '<label>Nom<input type="text" name="nom" required maxlength="120" autocomplete="family-name" value="' . Web::e($utilisateur['nom']) . '"></label></div>'
    . '<label>Adresse e-mail<input type="email" value="' . Web::e($utilisateur['email']) . '" disabled></label>'
    . '<button class="btn primary" name="action" value="identite">Enregistrer</button></form>'
    . '<form method="post" class="card"><h3>Changer de mot de passe</h3>' . Csrf::champCache()
    . '<label>Mot de passe actuel<input type="password" name="actuel" required autocomplete="current-password"></label>'
    . '<label>Nouveau (' . $min . ' caractères au moins)<input type="password" name="mot_de_passe" required minlength="' . $min . '" autocomplete="new-password"></label>'
    . '<label>Confirmation<input type="password" name="confirmation" required autocomplete="new-password"></label>'
    . '<button class="btn primary" name="action" value="mot_de_passe">Modifier</button></form></div>', $utilisateur, $message, $erreur);
