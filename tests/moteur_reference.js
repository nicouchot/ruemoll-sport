// Résultats de référence : exécute les fonctions de calcul de l'interface sur un fichier de cas.
// Usage (JavaScriptCore) : jsc tests/moteur_reference.js -- www/assets/app.js cas.json
const [chemin, fichierCas] = arguments;
const lignes = readFile(chemin).split('\n');
const NOMS = ['yk', 'toSec', 'paceStr', 'paceToKmh', 'defaultSpecifics', 'zoneById', 'fcById', 'zonePace', 'fcRange',
  'specPace', 'targetInfo', 'repCount', 'stepDuration', 'useFeuille', 'targetKmh', 'easyKmh', 'estimate',
  'paramsForPeriod', 'zoneOfKmh', 'adaptStruct', 'resolveStruct'];

// Extrait une déclaration : de sa première ligne jusqu'à ce que le texte soit syntaxiquement complet.
function extraire(nom) {
  const debut = lignes.findIndex(l => new RegExp('^(function ' + nom + '\\(|const ' + nom + '\\s*=)').test(l));
  if (debut < 0) throw new Error('déclaration introuvable : ' + nom);
  for (let fin = debut + 1; fin <= lignes.length; fin++) {
    const bloc = lignes.slice(debut, fin).join('\n');
    try { new Function(bloc); return bloc; } catch (e) { if (!(e instanceof SyntaxError)) throw e; }
  }
  throw new Error('déclaration incomplète : ' + nom);
}
const code = 'var S={}; const esc=s=>String(s);\n' + NOMS.map(extraire).join('\n')
  + '\nreturn {S, defaultSpecifics, paramsForPeriod, estimate, targetInfo, targetKmh, adaptStruct};';
const m = new Function(code)();

const copie = o => JSON.parse(JSON.stringify(o));
function cibles(st, sortie = []) {
  (st || []).forEach(n => {
    if (n.type === 'repetition') { cibles(n.etapes, sortie); return; }
    (n.cibles || []).forEach(c => { const t = m.targetInfo(c); sortie.push({ libelle: t.label, valeur: t.detail, kmh: m.targetKmh(c) }); });
  });
  return sortie;
}
const cas = JSON.parse(readFile(fichierCas));
const resultats = [];
cas.jeux.forEach(jeu => {
  const base = m.defaultSpecifics(copie(jeu.params));
  cas.periodes.forEach(periode => {
    m.S._pcache = {};
    const p = m.paramsForPeriod(base, periode);
    jeu.structures.forEach(st => {
      const r = {};
      [true, false].forEach(feuille => {
        m.S.params = p; m.S._ownView = feuille;
        r[feuille ? 'feuille' : 'zones'] = { estimation: m.estimate(st), cibles: cibles(st) };
      });
      // reprise de la séance de la période vers les références de la saison
      m.S.params = base; m.S._ownView = false;
      const adapte = m.adaptStruct(st, p);
      r.reprise = { st: adapte.st, warnings: adapte.warnings, estimation: m.estimate(adapte.st) };
      resultats.push(r);
    });
  });
});
print(JSON.stringify(resultats));
