#!/bin/bash
# Lance l'interface de l'archive Nolio dans le navigateur (serveur local sur le port 8765).
# Double-clic dans le Finder. Pour arrêter : fermer cette fenêtre du Terminal.
cd "$(dirname "$0")/../www" || exit 1
PORT=8765
if ! command -v python3 >/dev/null 2>&1; then
  echo "python3 est introuvable. Installe les outils en ligne de commande : xcode-select --install"
  read -r -p "Appuie sur Entrée pour fermer…"
  exit 1
fi
echo "Interface disponible sur http://localhost:$PORT/interface.html"
echo "Ferme cette fenêtre pour arrêter le serveur."
( sleep 1 && open "http://localhost:$PORT/interface.html" ) &
python3 -m http.server "$PORT" --bind 127.0.0.1
