# Sécurité de l'application

## Interface
- Politique de contenu dans `interface.html` : seuls les fichiers de script du site s'exécutent. Aucun code dans
  les attributs (`onclick=`, liens `javascript:`) : `tools/verifier.sh` le contrôle.
- Toute donnée venue d'ailleurs passe par `nettoyer()` (`assets/securite.js`) : balises neutralisées, adresses
  limitées à http(s), couleurs et identifiants contrôlés. Un nouveau point d'entrée de données doit l'appeler.
- Les infobulles n'affichent que du texte, avec `<b>` et `<br>`.
- HTTPS imposé par le script sur le site ; page masquée si elle est placée dans un cadre.

## Pages PHP
En-têtes posés par `Web::demarrer()` (politique de contenu, `nosniff`, référent, HSTS), jeton CSRF,
sessions strictes, limitation des essais de connexion, requêtes préparées.

## Avant chaque mise en ligne

```sh
sh tools/verifier.sh
```

## Limites connues
- Les fichiers statiques sont servis par Nginx sans en-têtes propres (HSTS reste mémorisé par le navigateur
  grâce aux réponses PHP ; l'interdiction de mise en cadre repose sur le script).
- Les styles en ligne restent autorisés.
- À revoir avec la nouvelle interface (phase 3a) : en-têtes sur toutes les réponses, nettoyage côté serveur.
