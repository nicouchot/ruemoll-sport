<?php

// Import et gestion des données de l'utilisateur connecté.

declare(strict_types=1);

require __DIR__ . '/../_include/bootstrap.php';

Web::demarrer();
$utilisateur = Auth::exiger();
$uid = (int) $utilisateur['id'];

$messages = [];
$erreur = false;
if (Web::envoi()) {
    // Au-delà de post_max_size, PHP vide $_POST : le signaler avant le contrôle du jeton.
    if ($_POST === [] && (int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > 0) {
        http_response_code(413);
        $messages[] = 'Envoi trop volumineux : importer les fichiers en plusieurs fois.';
        $erreur = true;
    } else {
        Csrf::exiger();
        try {
            $annee = (int) Web::champ('annee');
            switch (Web::champ('action')) {
                case 'importer':
                    $remplacer = Web::champ('remplacer') === '1';
                    $noms = $_FILES['fichiers']['name'] ?? null;
                    if (!is_array($noms)) {
                        throw new InvalidArgumentException('Aucun fichier reçu.');
                    }
                    foreach ($noms as $i => $nom) {
                        $nom = basename((string) $nom);
                        try {
                            $chemin = (string) $_FILES['fichiers']['tmp_name'][$i];
                            if ($_FILES['fichiers']['error'][$i] !== UPLOAD_ERR_OK || !is_uploaded_file($chemin)) {
                                throw new InvalidArgumentException('Fichier absent ou non transmis (trop volumineux ?).');
                            }
                            $fichier = Import::analyser((string) file_get_contents($chemin));
                            $etat = Archives::enregistrer($uid, $fichier, $remplacer);
                            $messages[] = $nom . ' : ' . ($etat === 'conservé'
                                ? 'des données existent déjà, cocher « Remplacer » pour les écraser.'
                                : $etat . ' (' . $fichier['resume'] . ').');
                            $erreur = $erreur || $etat === 'conservé';
                        } catch (InvalidArgumentException $e) {
                            $messages[] = $nom . ' : ' . $e->getMessage();
                            $erreur = true;
                        } catch (PDOException $e) {
                            error_log('Import de ' . $nom . ' : ' . $e->getMessage());
                            $messages[] = $nom . ' : la base a refusé l\'enregistrement (détail dans le journal PHP).';
                            $erreur = true;
                        }
                    }
                    break;
                case 'renommer':
                    Archives::renommer($uid, $annee, Web::champ('libelle'));
                    $messages[] = 'Saison renommée.';
                    break;
                case 'supprimer':
                    if (Web::champ('confirmer') !== '1') {
                        throw new InvalidArgumentException('Cocher « Confirmer » pour supprimer une saison.');
                    }
                    Archives::supprimerSaison($uid, $annee);
                    $messages[] = 'Saison ' . $annee . ' supprimée.';
                    break;
            }
        } catch (InvalidArgumentException $e) {
            $messages[] = $e->getMessage();
            $erreur = true;
        }
    }
}

$taille = static fn (int $octets): string => number_format($octets / 1024, 0, ',', ' ') . ' Ko';
$date = static fn (string $d): string => date('d/m/Y H:i', (int) strtotime($d));

$lignes = '';
foreach (Archives::saisons($uid) as $s) {
    $annee = (int) $s['annee'];
    $cache = Csrf::champCache() . '<input type="hidden" name="annee" value="' . $annee . '">';
    $lignes .= '<tr><td>' . $annee . '</td><td><form method="post">' . $cache
        . '<input type="text" name="libelle" maxlength="190" required value="' . Web::e($s['libelle']) . '">'
        . '<button class="btn" name="action" value="renommer">Renommer</button></form></td>'
        . '<td><small>' . $taille((int) $s['taille']) . '<br>' . $date($s['updated_at']) . '</small></td>'
        . '<td><a href="telecharger.php?saison=' . $annee . '">Télécharger</a>'
        . '<form method="post">' . $cache . '<label class="coche"><input type="checkbox" name="confirmer" value="1">Confirmer</label>'
        . '<button class="btn" name="action" value="supprimer">Supprimer</button></form></td></tr>';
}
$saisons = $lignes === '' ? '<p>Aucune saison importée.</p>'
    : '<table class="t"><thead><tr><th>Année</th><th>Libellé</th><th>Stocké</th><th></th></tr></thead><tbody>' . $lignes . '</tbody></table>';

$liste = '';
foreach (Archives::documents($uid) as $d) {
    $liste .= '<li>' . ($d['type'] === 'allures' ? 'Allures' : 'Itinéraires') . ' · ' . $taille((int) $d['taille']) . ' · '
        . $date($d['updated_at']) . ' · <a href="telecharger.php?document=' . Web::e($d['type']) . '">Télécharger</a></li>';
}
$documents = $liste === '' ? '<p>Aucun fichier d\'allures ni d\'itinéraires.</p>' : '<ul>' . $liste . '</ul>';

Web::page('Mes données', '<form method="post" enctype="multipart/form-data" class="card etroit"><h3>Importer</h3>' . Csrf::champCache()
    . '<label>Archives de saison, allures.json, itineraires.json<input type="file" name="fichiers[]" accept=".json,application/json" multiple required></label>'
    . '<label class="coche"><input type="checkbox" name="remplacer" value="1">Remplacer les données déjà importées</label>'
    . '<button class="btn primary" name="action" value="importer">Importer</button></form>'
    . '<div class="card"><h3>Saisons</h3>' . $saisons . '</div><div class="card"><h3>Allures et itinéraires</h3>' . $documents . '</div>',
    $utilisateur, implode("\n", $messages), $erreur, 'Saisons, allures et itinéraires de votre compte.');
