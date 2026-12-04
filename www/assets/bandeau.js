// Menus du bandeau : un seul ouvert à la fois, fermeture au clic ailleurs, sur un lien ou avec Échap.
'use strict';
(function () {
  const fermer = sauf => document.querySelectorAll('.onglet details[open]').forEach(d => { if (d !== sauf) d.open = false; });
  document.addEventListener('click', e => {
    const menu = e.target.closest('.onglet details');
    fermer(menu && !e.target.closest('a') ? menu : null);
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') fermer(null); });
})();
