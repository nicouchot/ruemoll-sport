// Protections de l'interface, chargées avant tout le reste. La politique de contenu est dans interface.html.
'use strict';

// Sur le site, uniquement en HTTPS ; jamais affichée dans le cadre d'une autre page.
if (location.protocol === 'http:' && /(^|\.)ruemoll\.com$/.test(location.hostname)) {
  location.replace('https:' + location.href.slice(5));
}
if (window.top !== window.self) {
  document.documentElement.hidden = true;
}

// Toute donnée venue d'ailleurs (archive, fichier importé, réglage, saisie relue) passe par nettoyer().
const CLES_ADRESSE = ['url', 'video', 'miniature', 'entrainement_garmin'];
const CLES_IDENTIFIANT = ['id', 'famille', 'phase', 'prevu_id', 'realise_id'];
const COULEUR_SURE = /^(#[0-9a-fA-F]{3,8}|var\(--[a-z-]+\)|(rgb|hsl)a?\([0-9 ,.%/]+\))$/;
const sansBalise = (texte) => texte.replace(/<(?=[a-zA-Z/!?])/g, '‹');

function nettoyer(valeur, cle = '') {
  if (typeof valeur === 'string') {
    if (CLES_ADRESSE.includes(cle)) {
      const adresse = valeur.trim();
      return /^https?:\/\/[^"'<>\s]+$/i.test(adresse) ? adresse : '';
    }
    if (cle === 'couleur') {
      return valeur === '' || COULEUR_SURE.test(valeur) ? valeur : '#607d8b';
    }
    if (CLES_IDENTIFIANT.includes(cle)) {
      return valeur.replace(/["'<>`\\]/g, '');
    }
    return sansBalise(valeur);
  }
  if (Array.isArray(valeur)) {
    return valeur.map((v) => nettoyer(v, cle));
  }
  if (valeur && typeof valeur === 'object') {
    return Object.fromEntries(Object.entries(valeur).map(([k, v]) => [sansBalise(k), nettoyer(v, k)]));
  }
  return valeur;
}

// Infobulles : tout est affiché en texte, seuls <b> et <br> sont mis en forme.
const texteInfobulle = (texte) => String(texte)
  .replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  .replace(/&lt;(\/?b|br)&gt;/g, '<$1>')
  .replace(/&amp;(amp|lt|gt|quot|#39);/g, '&$1;');
