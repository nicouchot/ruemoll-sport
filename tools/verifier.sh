#!/bin/sh
# Contrôles à passer avant toute mise en ligne.
set -e
cd "$(dirname "$0")/.."
echo "== Syntaxe PHP"
find _include www sql tests -name '*.php' -print0 | xargs -0 -n1 php -l >/dev/null
echo "== PHPStan"
if [ -f tools/phpstan.phar ]; then
  php -d memory_limit=1G tools/phpstan.phar analyse -c phpstan.neon --no-progress
else
  echo "tools/phpstan.phar absent (voir docs/INSTALL.md)"; exit 1
fi
echo "== Tests PHP"
php tests/run.php
echo "== Modèle relationnel"
php tests/carnet.php
echo "== Moteur d'allures : PHP et interface"
php tests/moteur.php
echo "== Tests de l'interface"
JSC=/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc
"$JSC" tests/stubs.js www/assets/securite.js tests/securite.js
echo "== Aucun code dans les pages"
if grep -nE '(<[a-z][^>]*[[:space:]]on[a-z]+=|javascript:)' www/interface.html www/assets/app.js _include/Web.class.php; then
  echo "Gestionnaire en ligne ou lien javascript: interdit par la politique de contenu."; exit 1
fi
echo "Tout est conforme."
