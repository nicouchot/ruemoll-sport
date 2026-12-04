// Vérifie le nettoyage des données et les infobulles (voir tools/verifier.sh).
let total = 0;
const echecs = [];
const verifier = (nom, vrai) => { total++; if (!vrai) echecs.push(nom); };

const d = nettoyer({
  titre: '<img src=x onerror=alert(1)>', texte: 'FC < 150 et 3<4', couleur: 'red;background:url(x)',
  url: 'javascript:alert(1)', video: 'https://www.youtube.com/watch?v=a', miniature: 'https://x/"onerror="a',
  id: 'a"\'><b', liste: [{ url: 'data:text/html,x', couleur: '#1565c0' }], nombre: 12, vide: null,
});
verifier('balise neutralisée', !d.titre.includes('<'));
verifier('comparaison conservée', d.texte === 'FC < 150 et 3<4');
verifier('couleur douteuse remplacée', d.couleur === '#607d8b');
verifier('adresse javascript écartée', d.url === '');
verifier('adresse https conservée', d.video === 'https://www.youtube.com/watch?v=a');
verifier('adresse avec guillemet écartée', d.miniature === '');
verifier('identifiant épuré', d.id === 'ab');
verifier('listes traitées', d.liste[0].url === '' && d.liste[0].couleur === '#1565c0');
verifier('autres types inchangés', d.nombre === 12 && d.vide === null);
const i = texteInfobulle('<b>Titre</b><br><img src=x> &amp; fin');
verifier('infobulle : mise en forme conservée', i.startsWith('<b>Titre</b><br>'));
verifier('infobulle : autre balise affichée en texte', !i.includes('<img') && i.endsWith('&amp; fin'));

echecs.forEach((n) => print('ÉCHEC : ' + n));
print((total - echecs.length) + ' / ' + total + ' vérifications réussies (interface)');
if (echecs.length) throw new Error('tests en échec');
