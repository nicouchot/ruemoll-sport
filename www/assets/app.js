"use strict";
/* ===================== État & utilitaires ===================== */
// ouverture locale sans saisons.js : l'année en cours
const SAISONS_DEFAUT = [{annee:new Date().getFullYear(), fichier:'nolio_'+new Date().getFullYear()+'_archive'}];
// valeur d'un champ suffixé par l'année (valeurs_2024, distance_km_estimee_2025…) : la plus récente
const yk=(o,pre)=>{ if(!o) return undefined; const k=Object.keys(o).filter(k=>k.startsWith(pre)&&/^\d{4}$/.test(k.slice(pre.length))).sort().pop(); return k?o[k]:undefined; };
let SAISONS = SAISONS_DEFAUT.slice();
let DATA_FILE = SAISONS_DEFAUT[0].fichier+'.json';
const S = { searchAll:true, data:null, params:null, params0:null, file:DATA_FILE, byId:new Map(), byDate:new Map(), month:null, calFilters:{prevu:true,real:true,comp:true,note:true,quiz:true,met:false}, phase:'all', healthKey:null, search:'', searchType:'all' };
const $ = (s,el=document)=>el.querySelector(s);
const esc = s => String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nf = (v,d=0)=> v==null||isNaN(v)?'–':Number(v).toLocaleString('fr-FR',{maximumFractionDigits:d,minimumFractionDigits:d});
const num = v => { if(v==null) return null; if(typeof v==='number') return v; const m=String(v).replace(/ |\s/g,'').replace(',','.').match(/-?\d+(\.\d+)?/); return m?parseFloat(m[0]):null; };
const hms = s => { if(s==null||isNaN(s)) return '–'; s=Math.round(s); const h=Math.floor(s/3600), m=Math.floor(s%3600/60), x=s%60; return h? `${h}h${String(m).padStart(2,'0')}` : (x? `${m}'${String(x).padStart(2,'0')}` : `${m} min`); };
const hhmm = s => { s=Math.round(s||0); const h=Math.floor(s/3600), m=Math.round(s%3600/60); return `${h}h${String(m).padStart(2,'0')}`; };
const toSec = t => { if(!t) return null; const p=String(t).split(':').map(Number); if(p.some(isNaN)) return null; return p.length===3?p[0]*3600+p[1]*60+p[2]:p.length===2?p[0]*60+p[1]:p[0]; };
const paceStr = kmh => { if(!kmh||kmh<=0) return '–'; let s=3600/kmh, m=Math.floor(s/60), r=Math.round(s-m*60); if(r===60){m++;r=0;} return `${m}:${String(r).padStart(2,'0')}`; };
const paceToKmh = p => { const s=toSec(p); return s? 3600/s : null; };
const norm = s => String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
const MOIS = ['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
const JOURS = ['lun','mar','mer','jeu','ven','sam','dim'];
const fdate = (d,opt={weekday:'long',day:'numeric',month:'long'}) => new Date(d+'T12:00:00').toLocaleDateString('fr-FR',opt);
const ymd = dt => dt.getFullYear()+'-'+String(dt.getMonth()+1).padStart(2,'0')+'-'+String(dt.getDate()).padStart(2,'0');
/* ===================== Compte connecté et accès aux données ===================== */
// MOI reste null en ouverture locale (fichiers) ; sur le site, les données viennent de la base.
let MOI = null, PREFIXE = '';
/* Réglages et saisies : dans le navigateur en ouverture locale, dans le compte sur le site.
   Sur le site, REGLAGES garde en mémoire le JSON de chaque clé ; chaque écriture entre dans une
   file d'attente conservée dans le navigateur jusqu'à confirmation du serveur. */
let REGLAGES = null;
const MOTIF_CLE = /^nolio_[a-z0-9_]+(:[A-Za-z0-9_.\-]{1,120})?$/;
const local = {
  get(k){ try{ return nettoyer(JSON.parse(localStorage.getItem(PREFIXE+k)),k); }catch(e){ return null; } },
  set(k,v){ try{ localStorage.setItem(PREFIXE+k,JSON.stringify(v)); }catch(e){} },
  del(k){ try{ localStorage.removeItem(PREFIXE+k);}catch(e){} } };
const store = {
  get(k){ if(!REGLAGES) return local.get(k); const t=REGLAGES.get(k); return t===undefined? null : nettoyer(JSON.parse(t)); },
  set(k,v){ if(!REGLAGES) return local.set(k,v); const t=JSON.stringify(v); if(t===undefined||REGLAGES.get(k)===t) return; REGLAGES.set(k,t); mettreEnAttente(k,t); },
  del(k){ if(!REGLAGES) return local.del(k); if(!REGLAGES.delete(k)) return; mettreEnAttente(k,null); } };
// file d'attente : clé => JSON à enregistrer, ou null pour une suppression
let ATTENTE = {}, EN_MEMOIRE = false, ENVOI = false, RELANCE = null;
const cleAttente = () => 'nolio_attente:'+MOI.id;
function lireAttente(){ if(!EN_MEMOIRE) try{ return JSON.parse(localStorage.getItem(cleAttente()))||{}; }catch(e){} return {...ATTENTE}; }
function ecrireAttente(q){ ATTENTE=q; try{ if(Object.keys(q).length) localStorage.setItem(cleAttente(),JSON.stringify(q)); else localStorage.removeItem(cleAttente()); EN_MEMOIRE=false; }catch(e){ EN_MEMOIRE=true; } }
function mettreEnAttente(k,t){ const q=lireAttente(); q[k]=t; ecrireAttente(q); envoyer(); }
function retirerAttente(k,t){ const q=lireAttente(); if(q[k]===t){ delete q[k]; ecrireAttente(q); } }
async function envoyer(){
  if(ENVOI) return; ENVOI=true; clearTimeout(RELANCE);
  let refus='';
  try{
    for(;;){
      const q=lireAttente(), k=Object.keys(q)[0]; if(k===undefined) break;
      const t=q[k];
      const corps = t===null? JSON.stringify({cle:k, supprimer:true}) : '{"cle":'+JSON.stringify(k)+',"valeur":'+t+'}';
      let r; try{ r=await fetch('api/preferences.php',{method:'POST', cache:'no-store', headers:{'Content-Type':'application/json','X-CSRF-Token':MOI.csrf}, body:corps}); }catch(e){ r=null; }
      if(r&&r.ok){ retirerAttente(k,t); continue; }
      if(r&&(r.status===413||r.status===422)){ retirerAttente(k,t); refus='Une modification a été refusée par le serveur (trop volumineuse) : exportez vos données avant de quitter la page.'; continue; }
      if(r&&r.status===401) return avertir('Session expirée : vos dernières modifications sont en attente. ', 'Se reconnecter', ()=>location.assign('connexion.php'));
      if(r&&r.status===403) return avertir('Modifications en attente d\'enregistrement. ', 'Recharger la page', ()=>location.reload());
      RELANCE=setTimeout(envoyer,15000);
      return avertir('Enregistrement impossible pour le moment : nouvel essai automatique. ', 'Réessayer', envoyer);
    }
    avertir(refus);
  } finally { ENVOI=false; }
}
function avertir(texte, action, faire){
  let b=document.getElementById('avis');
  if(!texte){ if(b) b.remove(); return; }
  if(!b){ b=document.createElement('div'); b.id='avis'; b.setAttribute('role','alert'); b.style.cssText='position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:1000;max-width:90vw;background:#8a4b00;color:#fff;padding:10px 16px;border-radius:8px;box-shadow:0 4px 18px rgba(0,0,0,.3);font-size:14px'; document.body.appendChild(b); }
  b.textContent=texte;
  if(action){ const x=document.createElement('button'); x.className='btn'; x.style.marginLeft='6px'; x.textContent=action; x.onclick=faire; b.appendChild(x); }
}
async function telechargerReglages(){
  const r=await fetch('api/preferences.php',{cache:'no-store'});
  if(r.status===401) return allerA('connexion.php');
  if(!r.ok) throw new Error('HTTP '+r.status);
  const m=new Map(Object.entries((await r.json()).reglages).map(([k,v])=>[k,JSON.stringify(v)]));
  // ce qui n'est pas encore enregistré l'emporte sur la version du serveur
  Object.entries(lireAttente()).forEach(([k,t])=>t===null? m.delete(k) : m.set(k,t));
  return m;
}
// Reprise, une seule fois par navigateur et par compte, de ce qui y était enregistré avant.
// Les valeurs d'origine restent dans le navigateur. En cas de doublon, le compte l'emporte.
function reprendreNavigateur(){
  const fait='nolio_migre:'+MOI.id;
  try{
    if(localStorage.getItem(fait)) return;
    const cles=[]; for(let i=0;i<localStorage.length;i++){ const c=localStorage.key(i); if(!c.startsWith(PREFIXE+'nolio_')) continue; const k=c.slice(PREFIXE.length); if(MOTIF_CLE.test(k)&&!/^nolio_(proprietaire|attente|migre)(:|$)/.test(k)) cles.push(k); }
    cles.forEach(k=>{ const ancien=local.get(k); if(ancien===null) return; const actuel=store.get(k); if(actuel===null) return store.set(k,ancien); store.set(k,fusionner(actuel,ancien)); });
    localStorage.setItem(fait,new Date().toISOString());
  }catch(e){ console.error('Reprise des réglages du navigateur', e); }
}
function fusionner(actuel, ancien){
  if(Array.isArray(actuel)&&Array.isArray(ancien)){ if(![...actuel,...ancien].every(x=>x&&x.id)) return actuel; const ids=new Set(actuel.map(x=>x.id)); return actuel.concat(ancien.filter(x=>!ids.has(x.id))); }
  const objet=x=>x&&typeof x==='object'&&!Array.isArray(x);
  return objet(actuel)&&objet(ancien)? {...ancien, ...actuel} : actuel;
}
// Sans les réglages du compte, l'interface ne démarre pas : une saisie écraserait ceux du serveur.
async function chargerReglages(){
  try{ REGLAGES=await telechargerReglages(); }
  catch(e){ avertir('Vos réglages n\'ont pas pu être chargés. ', 'Réessayer', ()=>location.reload()); return jamais(); }
  reprendreNavigateur();
  envoyer();
  // un autre onglet ou appareil a pu modifier le compte
  document.addEventListener('visibilitychange', async()=>{ if(document.visibilityState!=='visible') return; if(Object.keys(lireAttente()).length) return envoyer(); try{ const m=await telechargerReglages(); if(!Object.keys(lireAttente()).length) REGLAGES=m; }catch(e){} });
  window.addEventListener('online', envoyer);
}
// lieu d'enregistrement, pour les textes de l'interface
const lieu = () => MOI? 'dans votre compte' : 'dans ce navigateur';
const jamais = () => new Promise(()=>{}); // la page est en cours de remplacement
function allerA(page){ location.replace(page); return jamais(); }
async function identifier(){
  if(!/^https?:/.test(location.protocol)) return;
  if(location.protocol==='http:' && !/^(localhost|127\.)/.test(location.hostname)) return allerA('https:'+location.href.slice(5));
  let j; try{ const r=await fetch('api/donnees.php',{cache:'no-store'}); if(r.status===401) return allerA('connexion.php'); if(!r.ok) return; j=nettoyer(await r.json()); }catch(e){ return; }
  if(!j||!Array.isArray(j.saisons)) return;
  if(!j.saisons.length) return allerA('donnees.php');
  MOI=j; SAISONS=j.saisons.map(x=>({annee:x.annee, fichier:'nolio_'+x.annee+'_archive', libelle:x.libelle}));
  try{ let p=localStorage.getItem('nolio_proprietaire'); if(!p){ p=String(j.id); localStorage.setItem('nolio_proprietaire',p); } PREFIXE = p===String(j.id)? '' : 'u'+j.id+':'; }catch(e){}
  await chargerReglages();
}
async function lireDonnees(nom){
  if(!MOI) return fetch(nom,{cache:'no-store'});
  const m=nom.match(/^nolio_(\d{4})_archive\.json$/);
  const r=await fetch('api/donnees.php?'+(m? 'saison='+m[1] : 'document='+nom.replace(/\.json$/,'')),{cache:'no-store'});
  return r.status===401? allerA('connexion.php') : r;
}
const SPORT_COL = {'Trail':'#2e7d32','Course à pied':'#1976d2','Course à pied - Tapis':'#5c8fd6','Vélo - Home Trainer':'#ef6c00','Vélo - Route':'#f59a23','Vélo - Électrique ':'#c77d2a','Vélo - Tout terrain':'#a0522d','Natation':'#00838f','Renforcement musculaire':'#6a1b9a','Étirements':'#8d6e63','Hyrox':'#c62828','Triathlon':'#d81b60','Ski alpin':'#0288d1','Marche':'#9e9d24','Randonnée':'#689f38','Autre':'#757575'};
const sportCol = s => SPORT_COL[s] || '#607d8b';
const TYPE_LBL = {seance_prevue:'Séance prévue',seance_realisee:'Séance réalisée',competition_prevue:'Compétition prévue',competition_realisee:'Compétition réalisée',note:'Note',questionnaire_prevu:'Questionnaire envoyé',questionnaire_reponse:'Questionnaire (réponses)',metriques_quotidiennes:'Métriques du jour',cycle:'Cycle'};
// liens qui préparent l'écran d'arrivée, et vignettes introuvables
document.addEventListener('click',e=>{ const a=e.target.closest&&e.target.closest('[data-objopen],[data-mois]'); if(!a) return; if(a.dataset.objopen) S.objOpen=a.dataset.objopen; if(a.dataset.mois) S.month=a.dataset.mois; });
document.addEventListener('error',e=>{ if(e.target.classList&&e.target.classList.contains('exth')) e.target.remove(); },true);
const tip = $('#tip');
document.addEventListener('mousemove',e=>{ const t=e.target.closest('[data-tip]'); if(t){ tip.innerHTML=texteInfobulle(t.dataset.tip); tip.style.display='block'; tip.style.left=Math.min(e.clientX+12, innerWidth-300)+'px'; tip.style.top=(e.clientY+14)+'px'; } else tip.style.display='none'; });

/* ===================== Paramètres d'allure (calcul) ===================== */
function defaultSpecifics(p){
  // complète les allures spécifiques avec un mode de calcul explicite
  (p.allures_specifiques||[]).forEach(a=>{
    if(a.mode) return;
    if(a.id==='AM'){ a.mode='objectif'; a.temps=p.reference.objectif_marathon.temps; a.distance_km=p.reference.objectif_marathon.distance_km||42.195; }
    else if(a.id==='AM_P5'){ a.mode='decalage'; a.base='AM'; a.decalage_s=5; }
    else if(yk(a,'valeurs_')){ a.mode='fixe'; a.allure=yk(a,'valeurs_').allure_min_km; }
  });
  return p;
}
function zoneById(id){ return (S.params.zones_allure||[]).find(z=>z.id===id) || null; }
function fcById(id){ return (S.params.zones_fc||[]).find(z=>z.id===id) || null; }
function zonePace(id, p=S.params){
  const z=(p.zones_allure||[]).find(z=>z.id===id); if(!z) return null;
  const v=p.reference.vma_kmh; const lo=v*z.pct_vma[0]/100, hi=v*z.pct_vma[1]/100;
  return {lo,hi,lente:paceStr(lo),rapide:paceStr(hi),z};
}
function fcRange(id,p=S.params){ const z=(p.zones_fc||[]).find(z=>z.id===id); if(!z) return null; const m=p.reference.fc_max_bpm; return {lo:Math.round(m*z.pct_fc_max[0]/100),hi:Math.round(m*z.pct_fc_max[1]/100),z}; }
function specPace(id,p=S.params,depth=0){
  const a=(p.allures_specifiques||[]).find(a=>a.id===id); if(!a||depth>5) return null;
  if(a.mode==='objectif'){ const s=toSec(a.temps), d=Number(a.distance_km); if(!s||!d) return null; return 3600*d/s; }
  if(a.mode==='decalage'){ const b=specPace(a.base,p,depth+1); if(!b) return null; const sec=3600/b + Number(a.decalage_s||0); return 3600/sec; }
  if(a.mode==='pct_vma'){ return p.reference.vma_kmh*Number(a.pct||0)/100; }
  if(a.mode==='fixe'){ return paceToKmh(a.allure); }
  return null;
}
function zoneColor(id){ const z=zoneById(id)||fcById(id); return z? z.couleur : '#999'; }
function targetInfo(c){
  // => {label, detail, color, level}
  if(c.zone){ const r=zonePace(c.zone); const z=zoneById(c.zone); const rg=r? `${r.lente}–${r.rapide}/km` : ''; const fe=useFeuille(c);
    return {label:(c.estimee?'≈ ':'')+c.zone, detail: fe? `${c.feuille}/km` : rg, name:(z?z.nom:'')+(c.feuille? `<br>Feuille : ${c.feuille}/km${c.estimee?' (estimée)':''}${fe&&rg?'<br>Zone de la période : '+rg:''}`:'')+(c.note?'<br>'+esc(c.note):''), color:z?z.couleur:'#999', level:Number(c.zone.slice(1))}; }
  if(c.zone_fc){ const r=fcRange(c.zone_fc); const z=fcById(c.zone_fc); return {label:c.zone_fc, detail: r? `${r.lo}–${r.hi} bpm`:'', name:'Zone cardiaque', color:z?z.couleur:'#999', level:Number(c.zone_fc.slice(2))*1.3}; }
  if(c.allure){ const v=specPace(c.allure); const a=(S.params.allures_specifiques||[]).find(a=>a.id===c.allure); const off=Number(c.ecart_s||0);
    let kmh=v; if(v&&off){ kmh=3600/(3600/v+off); }
    const lbl = off? `${c.allure} ${off>0?'+':'−'}${Math.abs(off)} s` : c.allure;
    const lvl = kmh&&S.params.reference.vma_kmh ? Math.max(1,Math.min(7.4,(kmh/S.params.reference.vma_kmh*100-45)/8)) : 3.6;
    return {label:(c.estimee?'≈ ':'')+lbl, detail: kmh? paceStr(kmh)+'/km':'', name:(a?a.nom:c.allure)+(off?` ${off>0?'+':'−'} ${Math.abs(off)} s/km`:'')+(c.estimee?' — allure estimée':'')+(c.feuille?'<br>Feuille : '+c.feuille+'/km':'')+(c.note?'<br>'+esc(c.note):''), color: off<-20?'#A80BD0':off<-8?'#ff0035':off<=8?'#ff9e0d':off<=30?'#72ea24':'#11a9ed', level:lvl}; }
  if(c.pct_vma){ const v=S.params.reference.vma_kmh; const [a,b]=c.pct_vma; return {label:`${a??''}–${b??''} % VMA`, detail:`${paceStr(v*(a||0)/100)}–${paceStr(v*(b||0)/100)}/km`, name:'Pourcentage de VMA', color:'#11a9ed', level:Math.max(1,((b||a||60)-45)/8)}; }
  if(c.cadence) return {label:`Cadence ${c.cadence[0]||''}–${c.cadence[1]||''}`, detail:'ppm', name:'Cadence', color:'#8e24aa', level:2};
  if(c.rpe!=null) return {label: c.rpe_min!=null?`RPE ${c.rpe_min}–${c.rpe}/10`:`RPE ${c.rpe}/10`, detail:'', name:'Effort perçu', color:'#63D33D', level:Math.max(1,c.rpe*0.7)};
  if(c.allure_min_km) return {label:c.allure_min_km+'/km', detail:'', name:'Allure fixe', color:'#ff9e0d', level:3.5};
  if(c.autre==='no_target') return {label:'Libre', detail:'', name:'Sans cible', color:'#bbb', level:1};
  return {label:c.autre||'Cible', detail:'', name:'', color:'#bbb', level:1};
}
function targetChip(c){ const t=targetInfo(c); return `<span class="chip" data-tip="${esc(t.name)}${t.detail?'<br>'+esc(t.detail):''}"><span class="dot" style="background:${t.color}"></span><b>${esc(t.label)}</b>${t.detail?` <span class="muted">${esc(t.detail)}</span>`:''}</span>`; }

/* ===================== Structure de séance ===================== */
const INT_LBL={echauffement:'Échauffement',travail:'Travail',retour_calme:'Retour au calme',recuperation:'Récupération'};
function repCount(n){ if(n.repetitions) return n.repetitions; const one=(n.etapes||[]).reduce((a,s)=>a+(stepDuration(s)||60),0)||60; return n.duree_totale_s? Math.max(1,Math.round(n.duree_totale_s/one)) : 1; }
function stepDuration(n){ if(n.type==='repetition' && n.duree_totale_s) return n.duree_totale_s; if(n.type==='exercice' && !(n.series||[]).some(s=>s.duree_s||s.recup_s)) return (n.series||[]).reduce((a,s)=>a+(s.repetitions||0)*3,0); if(n.type==='repetition') return (n.repetitions||1)*(n.etapes||[]).reduce((a,s)=>a+stepDuration(s),0); if(n.type==='exercice') return (n.series||[]).reduce((a,s)=>a+(s.duree_s||(s.repetitions||0)*3)+(s.recup_s||0),0); if(n.type==='superset') return (n.exercices||[]).reduce((a,x)=>a+stepDuration(x),0); return n.duree_s||0; }
// Exercice de renforcement : nom, séries (durée ou répétitions), récupération, consigne, description et vidéo
// Estimation : durée des étapes en distance et distance des étapes en durée, d'après les allures prévues
function targetKmh(c){ if(!c) return null; const p=S.params, vma=p.reference.vma_kmh;
  if(useFeuille(c)) return paceToKmh(c.feuille);
  if(c.zone){ const r=zonePace(c.zone); return r? (r.lo+r.hi)/2 : null; }
  if(c.zone_fc){ const r=zonePace('Z'+Math.min(5,Number(String(c.zone_fc).slice(2))||2)); return r? (r.lo+r.hi)/2 : null; }
  if(c.allure){ const v=specPace(c.allure); if(!v) return null; const off=Number(c.ecart_s||0); return off? 3600/(3600/v+off) : v; }
  if(c.pct_vma){ const [a,b]=c.pct_vma; const m=((a??b)+(b??a))/2; return vma&&m? vma*m/100 : null; }
  if(c.allure_min_km) return paceToKmh(c.allure_min_km);
  if(c.rpe!=null){ const r=c.rpe_min!=null? (c.rpe+c.rpe_min)/2 : c.rpe; return vma? vma*(50+5*Math.min(10,r))/100 : null; }
  return null; }
const easyKmh=()=>{ const r=zonePace('Z1'); return r? (r.lo+r.hi)/2 : 9; };
function estimate(st){
  let dur=0, km=0, durEst=false, kmEst=false, manque=0, auTour=0, rpe=false;
  const walk=(nodes,mult)=>{ for(const n of nodes||[]){
    if(n.type==='repetition'){ walk(n.etapes, mult*repCount(n)); continue; }
    if(n.type==='exercice'||n.type==='superset'){ dur+=mult*stepDuration(n); continue; }
    let kmh=null; for(const c of n.cibles||[]){ kmh=targetKmh(c); if(kmh){ if(c.rpe!=null&&!c.zone&&!c.allure&&!c.pct_vma) rpe=true; break; } }
    if(!kmh) kmh=easyKmh();   // récupération, « libre » : allure facile (Z1)
    if(n.duree_s){ dur+=mult*n.duree_s; km+=mult*n.duree_s*kmh/3600; kmEst=true; }
    else if(n.distance_m){ km+=mult*n.distance_m/1000; dur+=mult*n.distance_m/1000/kmh*3600; durEst=true; }
    else if(n.fin_au_tour) auTour++; else manque++; } };
  walk(st,1);
  return {dur:Math.round(dur), km, durEst, kmEst, manque, auTour, rpe};
}
// durée / distance d'une séance prévue : annoncées (Nolio, feuille) sinon estimées « ~ »
function planTotals(pr){ pr=pr||{}; const st=pr.structure||[]; const e=st.length? estimate(st) : null;
  const dDecl=pr.duree_s||toSec(pr.duree)||null, kDecl=pr.distance_km||null;
  return {dur: dDecl || (e&&e.dur) || null, durTilde: !dDecl&&!!(e&&e.dur)&&(e.durEst||e.manque||e.auTour), km: kDecl || (e&&e.km) || null, kmTilde: !kDecl&&!!(e&&e.km)&&(e.kmEst||e.manque||e.auTour), e, dDecl, kDecl}; }
// contrôle durée / distance annoncées vs structure ; la distance n'est pas contrôlée quand l'allure n'est connue qu'en RPE ou sur trail (allure à plat non représentative)
function coherence(pr, sport){ const t=planTotals(pr); const e=t.e; if(!e) return [];
  const w=[];
  if(e.manque) w.push(`structure incomplète dans Nolio : ${e.manque} étape(s) sans durée ni distance`);
  else if(!e.auTour&&t.dDecl&&e.dur&&Math.abs(e.dur-t.dDecl)>Math.max(300,0.2*t.dDecl)) w.push(`durée annoncée ${hms(t.dDecl)}, structure ${e.durEst?'~':''}${hms(e.dur)}`);
  if(!e.manque&&!e.auTour&&!e.rpe&&sport!=='Trail'&&t.kDecl&&e.km&&Math.abs(e.km-t.kDecl)>Math.max(1.5,0.2*t.kDecl)) w.push(`distance annoncée ${nf(t.kDecl,1)} km, structure ${e.kmEst?'~':''}${nf(e.km,1)} km`);
  return w; }
const tl=(v,tilde,f)=> v? (tilde?'~':'')+f(v) : '–';
function seriesTxt(series, inSuperset){
  const S=series||[]; if(!S.length) return ''; const dS=v=>v<60? v+' s' : hms(v);
  const one=x=> x.duree_s!=null? dS(x.duree_s) : x.repetitions!=null? x.repetitions+' rép.' : '';
  const same=S.every(x=>one(x)===one(S[0])&&x.recup_s===S[0].recup_s);
  if(inSuperset) return `${one(S[0])}${S[0].recup_s?' · récup '+dS(S[0].recup_s):''}`;
  if(same) return `${S.length>1?S.length+' × ':''}${one(S[0])}${S[0].recup_s?' · récup '+dS(S[0].recup_s):''}`;
  return S.map(x=>one(x)+(x.recup_s?' (r. '+dS(x.recup_s)+')':'')).join(' / ');
}
function exerciceHTML(n, inSuperset){
  const S=n.series||[];
  return `<div class="st ex" style="border-left-color:#6a1b9a">${n.miniature?`<img class="exth" src="${esc(n.miniature)}" alt="" loading="lazy">`:''}<div class="exb"><div class="row" style="gap:8px"><b>${esc(n.nom||'Exercice #'+n.exercise_id)}</b><span class="mono small">${esc(seriesTxt(S,inSuperset))}</span>${!inSuperset&&S.length>1?'':''}${n.commentaire?`<span class="stc">${esc(n.commentaire)}</span>`:''}${n.video?`<a class="tag" href="${esc(n.video)}" target="_blank" rel="noopener">Vidéo ↗</a>`:''}</div>${n.description?`<details><summary class="small muted">Comment le faire</summary><div class="small" style="margin-top:4px">${esc(n.description)}</div></details>`:''}</div></div>`;
}
function feuilleFixe(st){ return (st||[]).map(n=> n.type==='repetition'? {...n, etapes:feuilleFixe(n.etapes)} : {...n, cibles:(n.cibles||[]).map(c=>c.allure_min_km? {allure_min_km:c.allure_min_km} : c)}); }
function feuilleBlock(st){ return st&&st.length? `<details class="small" style="margin-top:10px"><summary>Structure d'origine (feuille, allures en dur)</summary><div style="margin-top:8px">${renderStruct(feuilleFixe(st))}</div></details>` : ''; }
function renderStruct(st){
  if(!st||!st.length) return '<p class="muted small">Pas de structure détaillée.</p>';
  const one = n => {
    if(n.type==='repetition') return `<div class="rep"><div class="rh">${n.repetitions? n.repetitions+' ×' : n.duree_totale_s? `En boucle pendant ${hms(n.duree_totale_s)}${n.duree_deduite?' <span class="muted">(durée déduite)</span>':''}` : 'Répéter'} ${n.sauter_derniere_etape?'(dernière récup sautée)':''}</div><div class="struct">${(n.etapes||[]).map(one).join('')}</div></div>`;
    if(n.type==='exercice') return exerciceHTML(n);
    if(n.type==='superset') return `<div class="rep sup"><div class="rh">Superset · ${n.series||1} tour(s) <span class="muted small" style="font-weight:400">— enchaîner les exercices, puis recommencer</span></div><div class="struct">${(n.exercices||[]).map(x=>exerciceHTML(x,true)).join('')}</div></div>`;
    const c0 = (n.cibles||[])[0]; const col = c0? targetInfo(c0).color : 'var(--line)';
    return `<div class="st" style="border-left-color:${col}"><span class="dur">${esc((n.libelle||'').trim()|| (n.distance_m? n.distance_m+' m' : n.duree_s? hms(n.duree_s) : '—'))}</span><span class="int">${esc(INT_LBL[n.intensite]||'')}</span><span class="row">${(n.cibles||[]).map(targetChip).join(' ')}${n.commentaire?` <span class="stc">${esc(n.commentaire)}</span>`:''}${n.fin_au_tour?' <span class="tag" data-tip="L\'étape se termine en appuyant sur le bouton tour de la montre">⏱ fin au tour</span>':''}</span></div>`;
  };
  return `<div class="struct">${st.map(one).join('')}</div>`;
}
function flatSegments(st, out=[]){
  for(const n of st||[]){
    if(out.length>400) break;
    if(n.type==='repetition'){ const k=repCount(n); for(let i=0;i<k;i++) flatSegments(n.etapes,out); }
    else if(n.type==='exercice'){ out.push({d:stepDuration(n)||60, lvl:2.5, col:'#6a1b9a', lbl:(n.nom||'Exercice')+' · '+seriesTxt(n.series)}); }
    else if(n.type==='superset'){ const S=n.exercices||[]; for(let i=0;i<(n.series||1);i++) S.forEach(x=>{ const s=(x.series||[])[i]||(x.series||[])[0]||{}; out.push({d:(s.duree_s||(s.repetitions||0)*3||30)+(s.recup_s||0), lvl:2.5, col:i%2?'#8e3fb8':'#6a1b9a', lbl:(x.nom||'Exercice')+' · tour '+(i+1)}); }); }
    else { const c0=(n.cibles||[])[0]; const t=c0?targetInfo(c0):{level:1,color:'#bbb',label:''}; out.push({d:n.duree_s|| (n.distance_m? n.distance_m/3 : 60), lvl:t.level, col:t.color, lbl:`${(n.libelle||'').trim()} · ${t.label} ${t.detail||''}${n.commentaire?' · '+n.commentaire:''}`}); }
  }
  return out;
}
function profileSVG(st, h=64){
  const seg=flatSegments(st); if(!seg.length) return '';
  const tot=seg.reduce((a,s)=>a+s.d,0)||1; let x=0; const W=1000;
  const rects=seg.map(s=>{ const w=s.d/tot*W; const hh=Math.max(6,Math.min(1,s.lvl/7.5)*h); const r=`<rect x="${x.toFixed(1)}" y="${(h-hh).toFixed(1)}" width="${Math.max(w-0.6,0.6).toFixed(1)}" height="${hh.toFixed(1)}" fill="${s.col}" rx="1.5" data-tip="${esc(s.lbl)}"/>`; x+=w; return r; }).join('');
  return `<svg class="profile" viewBox="0 0 ${W} ${h}" preserveAspectRatio="none" style="height:${h}px">${rects}</svg>`;
}

/* ===================== Graphiques SVG ===================== */
function barChart({labels, series, height=220, bands=[], fmt=v=>nf(v), onClick}){
  // series: [{name,color,values,type:'bar'|'line'}]
  const W=1000,H=height,pl=44,pr=10,pt=10,pb=26; const n=labels.length;
  const max=Math.max(1,...series.flatMap(s=>s.values.map(v=>v||0)));
  const step=(W-pl-pr)/Math.max(1,n); const y=v=>pt+(H-pt-pb)*(1-(v||0)/max);
  let g='';
  bands.forEach(b=>{ g+=`<rect x="${pl+b.from*step}" y="${pt}" width="${(b.to-b.from+1)*step}" height="${H-pt-pb}" fill="${b.color}" opacity=".08"/><text x="${pl+b.from*step+4}" y="${pt+12}" style="fill:${b.color};font-weight:600">${esc(b.label)}</text>`; });
  for(let i=0;i<=4;i++){ const v=max*i/4; g+=`<line x1="${pl}" x2="${W-pr}" y1="${y(v)}" y2="${y(v)}" stroke="currentColor" opacity=".08"/><text x="${pl-6}" y="${y(v)+4}" text-anchor="end">${fmt(v)}</text>`; }
  const bars=series.filter(s=>s.type!=='line'); const bw=step*0.78/Math.max(1,bars.length);
  bars.forEach((s,si)=>s.values.forEach((v,i)=>{ if(!v) return; const x=pl+i*step+step*0.11+si*bw; g+=`<rect x="${x}" y="${y(v)}" width="${Math.max(bw-1,1)}" height="${H-pb-y(v)}" fill="${s.color}" rx="2" data-tip="${esc(labels[i])}<br>${esc(s.name)} : ${fmt(v)}" ${onClick?`data-i="${i}" style="cursor:pointer"`:''}/>`; }));
  series.filter(s=>s.type==='line').forEach(s=>{ const pts=s.values.map((v,i)=>v==null?null:`${pl+i*step+step/2},${y(v)}`).filter(Boolean); g+=`<polyline points="${pts.join(' ')}" fill="none" stroke="${s.color}" stroke-width="2" ${s.dash?'stroke-dasharray="5 4"':''}/>`; s.values.forEach((v,i)=>{ if(v!=null) g+=`<circle cx="${pl+i*step+step/2}" cy="${y(v)}" r="3" fill="${s.color}" data-tip="${esc(labels[i])}<br>${esc(s.name)} : ${fmt(v)}"/>`; }); });
  const every=Math.ceil(n/18); labels.forEach((l,i)=>{ if(i%every===0) g+=`<text x="${pl+i*step+step/2}" y="${H-8}" text-anchor="middle">${esc(l)}</text>`; });
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block" class="chart">${g}</svg>`;
}
function lineChart({points, height=240, color='#1f6f5c', avg=7, fmt=v=>nf(v,1), yLabel=''}){
  // points [{d:'2026-01-02', v}]
  if(!points.length) return '<p class="muted">Pas de données.</p>';
  const W=1000,H=height,pl=48,pr=10,pt=10,pb=26;
  const t0=new Date(points[0].d).getTime(), t1=new Date(points[points.length-1].d).getTime()||t0+1;
  const vals=points.map(p=>p.v); let mn=Math.min(...vals), mx=Math.max(...vals); if(mn===mx){mn-=1;mx+=1;} const pad=(mx-mn)*0.08; mn-=pad; mx+=pad;
  const x=d=>pl+(W-pl-pr)*((new Date(d).getTime()-t0)/Math.max(1,t1-t0)); const y=v=>pt+(H-pt-pb)*(1-(v-mn)/(mx-mn));
  let g='';
  for(let i=0;i<=4;i++){ const v=mn+(mx-mn)*i/4; g+=`<line x1="${pl}" x2="${W-pr}" y1="${y(v)}" y2="${y(v)}" stroke="currentColor" opacity=".08"/><text x="${pl-6}" y="${y(v)+4}" text-anchor="end">${fmt(v)}</text>`; }
  for(let m=0;m<12;m++){ const d=`${annee()}-${String(m+1).padStart(2,'0')}-01`; const xx=x(d); if(xx>=pl&&xx<=W-pr) g+=`<line x1="${xx}" x2="${xx}" y1="${pt}" y2="${H-pb}" stroke="currentColor" opacity=".06"/><text x="${xx+3}" y="${H-8}">${MOIS[m].slice(0,4)}.</text>`; }
  (S.data.phases||[]).forEach(p=>{ const a=Math.max(pl,x(p.debut)), b=Math.min(W-pr,x(p.fin)); if(b>a) g+=`<rect x="${a}" y="${pt}" width="${b-a}" height="${H-pt-pb}" fill="${p.couleur}" opacity=".07"/>`; });
  points.forEach(p=>{ g+=`<circle cx="${x(p.d)}" cy="${y(p.v)}" r="2.4" fill="${color}" opacity=".45" data-tip="${esc(fdate(p.d,{day:'numeric',month:'short'}))} : ${fmt(p.v)} ${esc(yLabel)}"/>`; });
  if(avg>1){ const ma=points.map((p,i)=>{ const w=points.slice(Math.max(0,i-avg+1),i+1); return {d:p.d,v:w.reduce((a,b)=>a+b.v,0)/w.length}; }); g+=`<polyline points="${ma.map(p=>`${x(p.d)},${y(p.v)}`).join(' ')}" fill="none" stroke="${color}" stroke-width="2.2"/>`; }
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block">${g}</svg>`;
}
function stackBar(obj, colorFn, total){
  const sum = total || Object.values(obj||{}).reduce((a,b)=>a+b,0); if(!sum) return '<div class="bar"></div>';
  return `<div class="bar">${Object.entries(obj).sort((a,b)=>a[0].localeCompare(b[0],undefined,{numeric:true})).map(([k,v])=>`<span style="width:${v/sum*100}%;background:${colorFn(k)}" data-tip="${esc(k)} : ${hms(v)} (${nf(v/sum*100)} %)"></span>`).join('')}</div>`;
}

/* ===================== Chargement ===================== */
/* Chargement automatique, dans l'ordre :
   (saisons listées dans saisons.js ; pour chaque saison :)
   1. <fichier>.json via le serveur local (lanceur) ;
   2. <fichier>.js posé à côté de interface.html (fonctionne en double-clic, sans serveur) ;
   3. dernier fichier ouvert dans ce navigateur (mémorisé) ;
   4. sinon, sélection manuelle. */
let DATA_JS = DATA_FILE.replace(/\.json$/,'.js');
function loadScriptData(src){ return new Promise((res,rej)=>{ const sc=document.createElement('script'); sc.src=src+'?t='+Date.now(); sc.onload=()=>{ const d=window.NOLIO_ARCHIVE; delete window.NOLIO_ARCHIVE; sc.remove(); d? res(nettoyer(d)) : rej(new Error('fichier .js sans données')); }; sc.onerror=()=>{ sc.remove(); rej(new Error(src+' introuvable')); }; document.head.appendChild(sc); }); }
const idb = { open(){ return new Promise((res,rej)=>{ try{ const r=indexedDB.open('nolio_archive',1); r.onupgradeneeded=()=>r.result.createObjectStore('f'); r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error); }catch(e){ rej(e); } }); },
  async get(k){ const db=await this.open(); return new Promise((res,rej)=>{ const q=db.transaction('f').objectStore('f').get(k); q.onsuccess=()=>res(q.result); q.onerror=()=>rej(q.error); }); },
  async set(k,v){ const db=await this.open(); return new Promise((res,rej)=>{ const t=db.transaction('f','readwrite'); t.objectStore('f').put(v,k); t.oncomplete=()=>res(); t.onerror=()=>rej(t.error); }); } };
/* ===================== Saisons et périodes de préparation ===================== */
// Une période de préparation réunit la phase d'une archive et les allures de allures.json (même identifiant ;
// les dates de la phase l'emportent). Les ajouts et corrections sont enregistrés à part et priment.
const COULEURS=['#1565c0','#2e7d32','#c2185b','#ef6c00','#6a1b9a','#00838f'];
const SANS_FIN='9999-12-31';
const finDe=p=>p.fin||SANS_FIN;
const clone=o=>JSON.parse(JSON.stringify(o));
const veille=d=>{ const t=new Date(d+'T12:00:00'); t.setDate(t.getDate()-1); return ymd(t); };
function loadAllures(){ return new Promise(res=>{ const done=d=>{ S.allures0=d||{periodes:[],actuel:null}; construirePeriodes(); S.paceView=store.get('nolio_pace_view')||'periode'; res(); };
  const repli=()=>MOI? done(null) : viaScript();
  if(/^https?:/.test(location.protocol)) lireDonnees('allures.json').then(r=>r.ok?r.json():null).then(d=>d?done(nettoyer(d)):repli()).catch(repli); else viaScript();
  function viaScript(){ const sc=document.createElement('script'); sc.src='allures.js?t='+Date.now(); sc.onload=()=>{ const d=window.NOLIO_ALLURES; sc.remove(); done(d&&nettoyer(d)); }; sc.onerror=()=>{ sc.remove(); done(null); }; document.head.appendChild(sc); } }); }
const etatPeriodes=()=>({edits:store.get('nolio_allures_edit')||{}, ajouts:store.get('nolio_periodes_ajout')||[], retirees:store.get('nolio_periodes_retirees')||[]});
function listePeriodes(etat){
  const m=new Map(); ((S.allures0&&S.allures0.periodes)||[]).forEach(p=>m.set(p.id,clone(p)));
  Object.keys(S.infos||{}).sort().forEach(a=>{ const inf=S.infos[a], ref=inf.reference||{}; inf.phases.forEach(f=>{ const p=m.get(f.id);
    const phase={debut:f.debut, fin:f.fin, objectif:f.objectif||'', couleur:f.couleur};
    m.set(f.id, p? Object.assign(p,phase) : {id:f.id, nom:f.nom, vma_kmh:ref.vma_kmh, fc_max_bpm:ref.fc_max_bpm, am_temps:null, source:'Archive de la saison '+a, ...phase}); }); });
  etat.ajouts.forEach(p=>m.set(p.id,{...clone(p), ajoutee:true}));
  etat.retirees.forEach(id=>m.delete(id));
  m.forEach((p,id)=>{ const e=etat.edits[id]; if(e){ Object.assign(p,e); p.modifie=!p.ajoutee; } });
  const L=[...m.values()].sort((a,b)=>String(a.debut).localeCompare(String(b.debut)));
  L.forEach((p,i)=>{ p.couleur=p.couleur||COULEURS[i%COULEURS.length]; p.saison=Number(String(p.debut).slice(0,4)); p.am_allure=p.am_temps&&toSec(p.am_temps)? paceStr(42.195*3600/toSec(p.am_temps)) : null; });
  return L;
}
// « actuel » : références de la période la plus récente déjà commencée (dernier objectif marathon connu)
function referencesActuelles(L){
  const jour=ymd(new Date()), passees=L.filter(p=>p.debut<=jour), base=passees[passees.length-1]||L[L.length-1];
  if(!base) return (S.allures0&&S.allures0.actuel)||null;
  const am=[...passees].reverse().find(p=>p.am_temps);
  return {id:'actuel', nom:'Actuel', debut:jour, fin:null, vma_kmh:base.vma_kmh, fc_max_bpm:base.fc_max_bpm, am_temps:am?am.am_temps:null, am_allure:am?am.am_allure:null, source:base.nom};
}
function construirePeriodes(){ const L=listePeriodes(etatPeriodes()); S.allures={description:(S.allures0&&S.allures0.description)||'', periodes:L, actuel:referencesActuelles(L)}; S._pcache={}; }
const periodeAu=(date,L=(S.allures&&S.allures.periodes)||[])=>L.find(p=>date>=p.debut&&date<=finDe(p))||null;
function jeudi(semaine){ const m=String(semaine).match(/^(\d{4})-S(\d+)$/); if(!m) return ''; const d=new Date(Number(m[1]),0,4,12); d.setDate(d.getDate()-((d.getDay()+6)%7)+(Number(m[2])-1)*7+3); return ymd(d); }
const saisonsReglees=()=>store.get('nolio_saisons')||{};
// reporte sur les données d'une saison ses dates choisies, ses périodes et le rattachement des évènements
function appliquerPeriodes(data){
  if(!data||!data.calendrier||!S.allures) return;
  if(!data.__periode0) Object.defineProperty(data,'__periode0',{value:clone(data.meta.periode),enumerable:false,configurable:true});
  const an=String(data.meta.saison||data.__periode0.debut.slice(0,4)), choix=saisonsReglees()[an];
  data.meta.periode={...data.__periode0, ...(choix?{debut:choix.debut, fin:choix.fin}:{})};
  const per=data.meta.periode, L=S.allures.periodes, id=d=>{ const p=periodeAu(d,L); return p?p.id:null; };
  data.phases=L.filter(p=>p.debut<=per.fin&&finDe(p)>=per.debut).map(p=>({id:p.id, nom:p.nom, debut:p.debut, fin:p.fin||per.fin, ouverte:!p.fin, objectif:p.objectif||'', couleur:p.couleur}));
  data.calendrier.evenements.forEach(e=>{ if(!e.planifiee) e.phase=id(e.date); });
  (data.calendrier.semaines||[]).forEach(w=>w.phase=id(jeudi(w.semaine)));
  Object.entries(data.objectifs||{}).forEach(([k,v])=>{ if(/^competitions_/.test(k)) v.forEach(c=>c.phase=id(c.date)); });
}
function rafraichirPeriodes(){ construirePeriodes(); if(S.data) appliquerPeriodes(S.data); Object.values(S.allData||{}).forEach(x=>appliquerPeriodes(x.data)); S._pcache={}; S._search=null; S._health=null; }
// ce qu'il faut connaître de chaque saison sans la garder entière en mémoire
function infoDe(d){ const types=t=>d.calendrier.evenements.filter(e=>t.includes(e.type)&&!e.planifiee).map(e=>e.date);
  return {periode:clone(d.__periode0||d.meta.periode), phases:clone(d.phases||[]), reference:clone((d.parametres||{}).reference||{}), parametres:clone(d.parametres||{}), seances:types(['seance_prevue','seance_realisee']), prevues:types(['seance_prevue'])}; }
function completerSaisons(){
  const creees=Object.entries(saisonsReglees()).filter(([a,v])=>v.creee&&!S.archives.some(x=>String(x.annee)===a)).map(([a])=>({annee:Number(a), fichier:'nolio_'+a+'_archive', libelle:'Saison '+a, creee:true}));
  SAISONS=S.archives.concat(creees).sort((a,b)=>b.annee-a.annee);
}
const modeleSaison=()=>S.archives.map(x=>S.infos[x.annee]).find(Boolean);
// saison créée dans l'application : vide, avec les zones de l'archive la plus récente et les références actuelles
function squelette(sa){
  const a=String(sa.annee), choix=saisonsReglees()[a]||{}, modele=modeleSaison(), act=(S.allures&&S.allures.actuel)||{};
  const P=clone(modele? modele.parametres : {reference:{vma_kmh:15, fc_max_bpm:180, objectif_marathon:{temps:'4:00:00'}}, zones_allure:[], zones_fc:[], allures_specifiques:[]});
  P.reference={...P.reference, vma_kmh:Number(act.vma_kmh)||P.reference.vma_kmh, fc_max_bpm:Number(act.fc_max_bpm)||P.reference.fc_max_bpm, objectif_marathon:{...(P.reference.objectif_marathon||{}), temps:act.am_temps||(P.reference.objectif_marathon||{}).temps, distance_km:42.195}};
  const am=(P.allures_specifiques||[]).find(x=>x.id==='AM'); if(am&&am.mode==='objectif') am.temps=P.reference.objectif_marathon.temps;
  return {meta:{titre:'Saison '+a, saison:Number(a), periode:{debut:choix.debut||a+'-01-01', fin:choix.fin||a+'-12-31'}, source:'Saison créée dans l\'application', extrait_le:new Date().toISOString()},
    parametres:P, coachs:[], phases:[], objectifs:{}, catalogue:{familles:[]}, calendrier:{semaines:[], evenements:[]}};
}
async function lireArchive(sa){
  if(sa.creee) return squelette(sa);
  if(/^https?:/.test(location.protocol)){ try{ const r=await lireDonnees(sa.fichier+'.json'); if(r.ok) return nettoyer(await r.json()); }catch(e){} }
  if(!MOI){ try{ return await loadScriptData(sa.fichier+'.js'); }catch(e){} try{ const l=await idb.get('saison-'+sa.fichier); if(l&&l.texte) return nettoyer(JSON.parse(l.texte)); }catch(e){} }
  return null;
}
// lit une fois chaque archive : les périodes viennent de toutes les saisons
async function inventorier(){
  S.infos={}; S.brut={};
  const une=async sa=>{ const d=await lireArchive(sa); if(d&&d.meta&&d.calendrier){ S.infos[sa.annee]=infoDe(d); S.brut[sa.annee]=d; } };
  if(MOI) await Promise.all(S.archives.map(une)); else for(const sa of S.archives) await une(sa); // un seul fichier .js à la fois
}
function periodById(id){ if(!S.allures) return null; if(id==='actuel') return S.allures.actuel; return (S.allures.periodes||[]).find(p=>p.id===id)||null; }
function periodOfEvent(e){ if(!e) return null; const p=e.phase&&periodById(e.phase); return p||periodeAu(e.date); }
// paramètres de la saison, recalés sur une période (VMA, FC max, allure marathon)
function paramsForPeriod(base, p){ if(!p||!base) return base; if(!base.__k) Object.defineProperty(base,'__k',{value:Math.random().toString(36).slice(2),enumerable:false,configurable:true}); const k=base.__k+'|'+p.id+'|'+p.vma_kmh+'|'+p.fc_max_bpm+'|'+p.am_temps; S._pcache=S._pcache||{}; if(S._pcache[k]) return S._pcache[k];
  const q=JSON.parse(JSON.stringify(base)); if(p.vma_kmh) q.reference.vma_kmh=Number(p.vma_kmh); if(p.fc_max_bpm) q.reference.fc_max_bpm=Number(p.fc_max_bpm);
  if(p.am_temps){ q.reference.objectif_marathon={...(q.reference.objectif_marathon||{}), temps:p.am_temps, distance_km:42.195}; const am=(q.allures_specifiques||[]).find(a=>a.id==='AM'); if(am&&am.mode==='objectif'){ am.temps=p.am_temps; am.distance_km=42.195; } }
  Object.defineProperty(q,'__periode',{value:p,enumerable:false}); return S._pcache[k]=q; }
// allures à utiliser pour afficher une séance : celles de sa période (par défaut), « actuel » ou une période choisie
function viewParams(e, base){ base=base||S.params; const v=S.paceView||'periode'; const own=periodOfEvent(e); const p= v==='periode'? own : periodById(v); S._ownView= !(v!=='periode'&&p&&p!==own); return p? paramsForPeriod(base,p) : base; }
// séances converties de la feuille : l'allure d'origine (cible.feuille) sert tant qu'on affiche les allures de l'époque
const useFeuille=c=>c&&c.feuille&&S._ownView!==false;
function paceViewSelect(e, zones){ const P=((S.allures&&S.allures.periodes)||[]).slice().sort((a,b)=>String(b.debut).localeCompare(String(a.debut))); const own=periodOfEvent(e); const cur=S.paceView||'periode'; const shown= cur==='periode'? own : periodById(cur);
  const defaut= zones? 'Période de chaque séance (ici : références actuelles)' : e===null?'Période de chaque séance (allures de l\'époque)' : own?'Période de la séance : '+libellePeriode(own) : 'Hors préparation (références de l\'année)';
  return `<div class="row small paceview"><span class="muted">Allures affichées</span><select class="famsel" data-paceview>
    <option value="periode" ${cur==='periode'?'selected':''}>${esc(defaut)}</option>
    <option value="actuel" ${cur==='actuel'?'selected':''}>Actuelles (${esc(S.allures&&S.allures.actuel?S.allures.actuel.source.replace(/^Nolio \(|\)$/g,''):'')})</option>
    ${P.map(p=>`<option value="${esc(p.id)}" ${cur===p.id?'selected':''}>${esc(libellePeriode(p))}</option>`).join('')}</select>
    ${shown?`<span class="tag" data-tip="${esc(shown.source)}${shown.notes?'<br>'+esc(shown.notes):''}">VMA ${nf(shown.vma_kmh,1)} km/h${shown.am_allure?' · AM '+esc(shown.am_allure)+'/km':''} · FC max ${esc(shown.fc_max_bpm)}</span>`:''}${cur!=='periode'&&own&&shown&&own.id!==shown.id?'<span class="moved">allures recalculées ≠ époque</span>':''}</div>`; }
const libellePeriode=p=>'Saison '+String(p.debut).slice(0,4)+' - '+p.nom;
function bindPaceView(root, rer){ root.querySelectorAll('[data-paceview]').forEach(sl=>sl.onchange=()=>{ S.paceView=sl.value; store.set('nolio_pace_view',S.paceView); rer(); }); }
function loadRoutes(){ if(S.routes) return Promise.resolve(S.routes); return new Promise(res=>{ const done=d=>{ S.routes=d||{itineraires:[]}; res(S.routes); };
  const repli=()=>MOI? done(null) : viaScript();
  if(/^https?:/.test(location.protocol)) lireDonnees('itineraires.json').then(r=>r.ok?r.json():null).then(d=>d?done(nettoyer(d)):repli()).catch(repli); else viaScript();
  function viaScript(){ const sc=document.createElement('script'); sc.src='itineraires.js?t='+Date.now(); sc.onload=()=>{ const d=window.NOLIO_ITINERAIRES; sc.remove(); done(d&&nettoyer(d)); }; sc.onerror=()=>{ sc.remove(); done(null); }; document.head.appendChild(sc); } }); }
function loadManifest(){ return new Promise(res=>{ const sc=document.createElement('script'); sc.src='saisons.js?t='+Date.now(); sc.onload=()=>{ if(Array.isArray(window.NOLIO_SAISONS)&&window.NOLIO_SAISONS.length) SAISONS=nettoyer(window.NOLIO_SAISONS).sort((a,b)=>b.annee-a.annee); sc.remove(); res(); }; sc.onerror=()=>{ sc.remove(); res(); }; document.head.appendChild(sc); }); }
function currentSaison(){ const adr=new URLSearchParams(location.search);
  if(adr.has('accueil')){ adr.delete('accueil'); const reste=adr.toString(); history.replaceState(null,'',location.pathname+(reste?'?'+reste:'')+location.hash); const sa=saisonRecente(); if(sa){ store.set('nolio_saison',sa.annee); return sa; } }
  const q=adr.get('saison'); const st=store.get('nolio_saison'); const pick=a=>SAISONS.find(x=>String(x.annee)===String(a)); return pick(q)||pick(st)||SAISONS[0]; }
async function boot(saison){
  if(!saison){ await identifier(); if(!MOI) await loadManifest(); S.archives=SAISONS.slice(); await inventorier(); await loadAllures(); completerSaisons(); Object.keys(saisonsReglees()).forEach(a=>{ const sa=SAISONS.find(x=>x.creee&&String(x.annee)===a); if(sa) S.infos[a]=infoDe(squelette(sa)); }); saison=currentSaison(); S.catAll=!!store.get('nolio_cat_all'); S.catStruct=store.get('nolio_cat_struct')||''; S.catDecl=store.get('nolio_cat_decl')!==false; }
  S.saison=saison; DATA_FILE=saison.fichier+'.json'; DATA_JS=saison.fichier+'.js';
  S.data=null; S.month=null; S._search=null; S._health=null; S.fromCache=null; S.loadError=null;
  render(); // écran de chargement
  const errs=[];
  if(saison.creee){ load(squelette(saison), DATA_FILE); return; }
  const lue=S.brut&&S.brut[saison.annee]; if(lue){ delete S.brut[saison.annee]; load(lue, DATA_FILE); return; }
  if(/^https?:/.test(location.protocol)){
    try{ const r = await lireDonnees(DATA_FILE); if(!r.ok) throw new Error('HTTP '+r.status); load(nettoyer(await r.json()), DATA_FILE); return; }catch(e){ errs.push(DATA_FILE+' : '+(e.message||e)); }
  }
  if(MOI){ S.loadError = errs.join(' · '); render(); return; } // sur le site, aucun repli sur des fichiers
  try{ load(await loadScriptData(DATA_JS), DATA_JS); return; }catch(e){ errs.push(String(e.message||e)); }
  try{ const last=await idb.get('saison-'+saison.fichier); if(last&&last.texte){ load(nettoyer(JSON.parse(last.texte)), last.nom); S.fromCache=last.date; render(); return; } }catch(e){ errs.push('mémoire du navigateur : '+(e.message||e)); }
  S.loadError = errs.join(' · '); render();
}
/* ===================== Séances planifiées (duplication vers une période) ===================== */
const PLAN_KEY='nolio_planifiees';
const plansAll=()=>store.get(PLAN_KEY)||[];
function isoWeek(d){ const t=new Date(d+'T12:00:00'); const day=(t.getDay()+6)%7; t.setDate(t.getDate()-day+3); const y=t.getFullYear(); const f=new Date(y,0,4); const w=1+Math.round(((t-f)/864e5-3+((f.getDay()+6)%7))/7); return y+'-S'+String(w).padStart(2,'0'); }
function seasonYear(data){ return String((data.meta&&data.meta.periode&&data.meta.periode.debut)||'').slice(0,4); }
function injectPlans(data){ if(!data||!data.calendrier) return; injectObjectifs(data); const y=seasonYear(data);
  data.calendrier.evenements=data.calendrier.evenements.filter(e=>!e.planifiee).concat(plansAll().filter(p=>p.date.slice(0,4)===y).map(p=>JSON.parse(JSON.stringify(p))));
  data.calendrier.evenements.sort((a,b)=>a.date.localeCompare(b.date)); }
const OBJ_KEY='nolio_objectifs';
const objectifsSaisis=()=>store.get(OBJ_KEY)||[];
const aPied=sp=>['Course à pied','Trail','Course à pied - Tapis'].includes(sp);
const allureDe=(km,duree,sp)=>{ const t=toSec(duree); return km&&t&&aPied(sp)? paceStr(km/(t/3600))+'/km' : null; };
// un objectif saisi devient une compétition prévue, plus une compétition réalisée quand le résultat est renseigné
function evenementsObjectif(o){
  const r=o.resultat, commun={date:o.date, moment:null, heure:null, semaine:isoWeek(o.date), phase:null, titre:o.nom, sport:o.sport||null, famille:'competition', echanges:[], saisie:true};
  const prevue={...commun, id:o.id, type:'competition_prevue', realise_id:r?o.id+'-r':null, prevu:{duree_s:toSec(o.duree_objectif), duree:o.duree_objectif||'-', distance_km:o.distance_km, denivele_pos_m:o.denivele_pos_m, commentaire_coach:o.commentaire||null, structure:null, temps_par_zone_s:null}, competition:{lieu:o.lieu||null, epreuve:null, type_objectif:o.priorite||null}};
  if(!r) return [prevue];
  return [prevue, {...commun, id:o.id+'-r', type:'competition_realisee', prevu_id:o.id, competition:r.classement?{classement:r.classement}:null,
    realise:{duree_s:toSec(r.duree), duree:r.duree, distance_km:r.distance_km, denivele_pos_m:r.denivele_pos_m, allure_moy:allureDe(r.distance_km,r.duree,o.sport), fc_moy:r.fc_moy?r.fc_moy+' bpm':null, charge_foster:null, temps_par_zone_s:null},
    ressentis:{rpe:r.rpe, reponses:[], commentaire:r.commentaire?{auteur:(MOI&&MOI.prenom)||'Moi', texte:r.commentaire}:null}}];
}
function injectObjectifs(data){ if(!data||!data.calendrier) return; const y=seasonYear(data);
  data.calendrier.evenements=data.calendrier.evenements.filter(e=>!e.saisie).concat(objectifsSaisis().filter(o=>o.date.slice(0,4)===y).flatMap(evenementsObjectif));
  data.calendrier.evenements.sort((a,b)=>a.date.localeCompare(b.date)); }
// zone d'une allure (km/h) pour une VMA
function zoneOfKmh(kmh,vma){ const pct=kmh/vma*100; const Z=(S.params.zones_allure||[]); const z=Z.find(z=>pct<(z.pct_vma||[])[1])||Z[Z.length-1]; return z? z.id : 'Z2'; }
// structure adaptée à une autre période : cibles relatives (zones, AM ± s, % VMA, FC) recalculées ; allures fixes converties en zone
function adaptStruct(st, srcParams){ const W=[]; let rpe=false;
  const walk=nodes=>(nodes||[]).map(n=>{ n={...n}; if(n.type==='repetition'){ n.etapes=walk(n.etapes); return n; } if(n.type==='superset'||n.type==='exercice') return n;
    n.cibles=(n.cibles||[]).map(c=>{ c={...c}; delete c.feuille; delete c.estimee;
      if(c.allure_min_km&&!c.allure){ const kmh=paceToKmh(c.allure_min_km); const z=kmh&&srcParams? zoneOfKmh(kmh, srcParams.reference.vma_kmh) : 'Z2'; W.push(`Étape « ${(n.libelle||'').trim()||'—'} » : allure fixe ${c.allure_min_km}/km convertie en ${z} (VMA de la période d'origine).`); return {zone:z}; }
      if(c.allure) delete c.allure_min_km;
      if(c.rpe!=null) rpe=true; return c; }); return n; });
  const out=walk(JSON.parse(JSON.stringify(st||[])));
  if(rpe) W.push('Cibles en RPE (ressenti) : inchangées ; durée et distance estimées.');
  return {st:out, warnings:W}; }
function periodChoices(){ return [S.allures&&S.allures.actuel, ...((S.allures&&S.allures.periodes)||[]).slice().sort((a,b)=>String(b.debut).localeCompare(String(a.debut)))].filter(Boolean); }
function vDup(main, id){
  const e0=S.byId.get(id); const src= e0&&(isPlan(e0)? e0 : e0.prevu_id? S.byId.get(e0.prevu_id) : null);
  if(!src||!src.prevu||!(src.prevu.structure||[]).length){ main.innerHTML='<p>Séance introuvable ou sans structure à dupliquer.</p>'; return; }
  const base=S.params; const srcP=periodOfEvent(src); const srcParams=srcP? paramsForPeriod(base,srcP) : base;
  const tomorrow=ymd(new Date(Date.now()+864e5));
  const F=S.dupForm&&S.dupForm.src===id? S.dupForm : (S.dupForm={src:id, date:tomorrow, periode:(periodOfEvent({date:tomorrow})||S.allures.actuel||{}).id||'actuel', titre:src.titre});
  const tgtP=periodById(F.periode); const tgtParams=tgtP? paramsForPeriod(base,tgtP) : base;
  const {st,warnings}=adaptStruct(src.prevu.structure, srcParams);
  if(tgtP&&!tgtP.am_temps&&JSON.stringify(st).includes('"allure":"AM')) warnings.push(`La période « ${tgtP.nom} » n'a pas d'objectif marathon : les cibles AM ± s utilisent l'AM des paramètres de la saison.`);
  const keep=S.params; let A,B,srcHTML,tgtHTML;
  try{ S.params=srcParams; S._ownView=true; A=planTotals({structure:src.prevu.structure}); srcHTML=profileSVG(src.prevu.structure,40)+renderStruct(src.prevu.structure);
       S.params=tgtParams; S._ownView=false; B=planTotals({structure:st}); tgtHTML=profileSVG(st,40)+renderStruct(st); } finally { S.params=keep; S._ownView=true; }
  const tag=p=>p?`<span class="tag">VMA ${nf(p.vma_kmh,1)}${p.am_allure?' · AM '+esc(p.am_allure)+'/km':''} · FC max ${esc(p.fc_max_bpm)}</span>`:'<span class="tag">Paramètres de la saison</span>';
  const tot=t=>`<b class="mono">${tl(t.dur,t.durTilde,hms)}</b> · <b class="mono">${tl(t.km,t.kmTilde,v=>nf(v,1)+' km')}</b>`;
  const dd=(a,b,f)=> a&&b&&Math.abs(b-a)/a>0.005? ` <span class="${b<a?'warn':''} small">(${b>a?'+':'−'}${f(Math.abs(b-a))})</span>` : '';
  main.innerHTML=`<div class="top"><div><div class="hint"><a href="#/evt/${encodeURIComponent(src.id)}">← ${esc(src.titre)}</a></div><h2>Dupliquer une séance</h2><div class="hint">Les allures sont recalculées avec la période cible ; la durée (étapes en distance) et la distance (étapes en durée) suivent.</div></div></div>
  <div class="pair"><div class="card"><div class="row"><h3 style="margin:0">Origine</h3>${coachChip(coachOf(src))}</div>
      <p class="small" style="margin:8px 0">${esc(fdate(src.date))} · ${esc(srcP?srcP.nom:'Hors période')} ${tag(srcP)}</p><p class="small">Durée / distance (structure) : ${tot(A)}${src.prevu.duree_s||src.prevu.distance_km?` <span class="muted">· annoncé : ${esc([src.prevu.duree_s?hms(src.prevu.duree_s):'',src.prevu.distance_km?nf(src.prevu.distance_km,1)+' km':''].filter(Boolean).join(' · '))}</span>`:''}</p>${srcHTML}</div>
    <div class="card"><h3 style="margin:0 0 10px">Séance dupliquée</h3>
      <div class="row small" style="margin-bottom:8px"><label class="muted" style="width:70px">Date</label><input type="date" id="dpdate" value="${esc(F.date)}"></div>
      <div class="row small" style="margin-bottom:8px"><label class="muted" style="width:70px">Période</label><select id="dpper">${periodChoices().map(p=>`<option value="${esc(p.id)}" ${p.id===F.periode?'selected':''}>${esc(p.nom)}${p.debut?' ('+esc(String(p.debut).slice(0,7))+')':''}</option>`).join('')}</select> ${tag(tgtP)}</div>
      <div class="row small" style="margin-bottom:8px"><label class="muted" style="width:70px">Titre</label><input id="dptitre" value="${esc(F.titre)}" style="flex:1"></div>
      <p class="small">Durée / distance (structure) : ${tot(B)}${dd(A.dur,B.dur,hms)}${dd(A.km,B.km,v=>nf(v,1)+' km')}</p>
      ${warnings.length?`<ul class="small warn" style="margin:0 0 8px;padding-left:18px">${warnings.map(w=>`<li>${esc(w)}</li>`).join('')}</ul>`:''}
      ${tgtHTML}
      <div class="row" style="margin-top:12px"><button class="btn" id="dpok" style="background:var(--accent);color:#fff;border-color:var(--accent)">Créer la séance planifiée</button><span class="small muted">Enregistrée ${lieu()} ; « Séances planifiées » › Exporter pour la conserver.</span></div></div></div>`;
  const upd=()=>{ F.date=$('#dpdate').value||F.date; F.titre=$('#dptitre').value; vDup(main,id); };
  $('#dpdate').onchange=()=>{ const d=$('#dpdate').value; if(d){ F.date=d; const p=periodOfEvent({date:d}); if(p) F.periode=p.id; } F.titre=$('#dptitre').value; vDup(main,id); };
  $('#dpper').onchange=ev=>{ F.periode=ev.target.value; upd(); };
  $('#dpok').onclick=()=>{ F.titre=$('#dptitre').value||src.titre; const nid='plan-'+Date.now().toString(36);
    const p={id:nid, type:'seance_prevue', source:'duplication', planifiee:true, date:F.date, semaine:isoWeek(F.date), phase:F.periode, titre:F.titre, sport:src.sport, famille:src.famille, coach:(MOI&&MOI.prenom)||'Moi',
      origine:{saison:annee(), id:src.id, date:src.date, titre:src.titre, coach:coachOf(src), periode:srcP?srcP.id:null},
      prevu:{duree_s:null, distance_km:null, structure:st, commentaire_coach:src.prevu.commentaire_coach||null, adaptation:warnings}, cree_le:new Date().toISOString()};
    store.set(PLAN_KEY, plansAll().concat([p])); S.dupForm=null; S._search=null;
    if(F.date.slice(0,4)===seasonYear(S.data)){ S.pendingHash='#/evt/'+encodeURIComponent(nid); load(S.data,S.file); }
    else { const sa=SAISONS.find(x=>String(x.annee)===F.date.slice(0,4)); if(sa) changeSaison(sa.annee,'#/evt/'+encodeURIComponent(nid)); else location.hash='#/planification'; } };
}
function deletePlan(id){ store.set(PLAN_KEY, plansAll().filter(p=>p.id!==id)); S._search=null; }
function vPlanif(main){
  const L=plansAll().slice().sort((a,b)=>a.date.localeCompare(b.date)); const base=S.params; const y=seasonYear(S.data);
  const rows=L.map(p=>{ const per=periodById(p.phase); const keep=S.params; let t; try{ S.params=per?paramsForPeriod(base,per):base; S._ownView=true; t=planTotals(p.prevu); } finally { S.params=keep; }
    const here=p.date.slice(0,4)===y; const sa=SAISONS.find(x=>String(x.annee)===p.date.slice(0,4));
    return `<tr><td class="mono small">${esc(fdate(p.date,{weekday:'short',day:'numeric',month:'short',year:'numeric'}))}</td><td>${here?`<a href="#/evt/${encodeURIComponent(p.id)}"><b>${esc(p.titre)}</b></a>`:`<b>${esc(p.titre)}</b> ${sa?`<a href="#" data-plgo="${esc(sa.annee)}|${esc(p.id)}" class="small">saison ${esc(sa.annee)} →</a>`:'<span class="small muted">(pas de saison '+esc(p.date.slice(0,4))+' : visible ici uniquement)</span>'}`}
      <div class="small muted">d'après « ${esc(p.origine&&p.origine.titre||'')} » (${esc(p.origine?fdate(p.origine.date,{day:'numeric',month:'short',year:'numeric'}):'')}${p.origine&&p.origine.coach?', coach '+esc(p.origine.coach):''})</div></td>
      <td class="small">${esc(per?per.nom:p.phase||'')}</td><td class="mono small">${tl(t.dur,t.durTilde,hms)}</td><td class="mono small">${tl(t.km,t.kmTilde,v=>nf(v,1))}</td><td class="pf">${profileSVG(p.prevu.structure,18)}</td><td><button class="btn" data-pldel="${esc(p.id)}" style="padding:2px 8px">Supprimer</button></td></tr>`; }).join('');
  main.innerHTML=`<div class="top"><div><h2>Séances planifiées</h2><div class="hint">Séances dupliquées vers une période (allures recalculées). Pour en créer : bouton « Dupliquer » d'une séance prévue (fiche) ou d'une séance type (catalogue).</div></div>
    <div class="row"><button class="btn" id="plexp">Exporter (JSON)</button><label class="btn" style="cursor:pointer">Importer…<input type="file" id="plimp" accept=".json" style="display:none"></label></div></div>
    <div class="card">${L.length?`<table class="cc"><colgroup><col style="width:150px"><col><col style="width:210px"><col style="width:72px"><col style="width:58px"><col style="width:166px"><col style="width:100px"></colgroup><tr><th>Date</th><th>Séance</th><th>Période</th><th>Durée</th><th>Km</th><th>Profil</th><th></th></tr>${rows}</table>`:'<p class="muted">Aucune séance planifiée pour l\'instant.</p>'}
    <p class="small muted">${MOI?'Enregistrées dans votre compte : vous les retrouvez sur tous vos appareils.':'Enregistrées dans ce navigateur (par adresse du site) : exporte-les pour les conserver ou les retrouver ailleurs.'} Une séance dont l'année n'a pas de saison chargée n'apparaît que dans cette liste.</p></div>`;
  main.querySelectorAll('[data-pldel]').forEach(b=>b.onclick=()=>{ deletePlan(b.dataset.pldel); load(S.data,S.file); });
  main.querySelectorAll('[data-plgo]').forEach(a=>a.onclick=ev=>{ ev.preventDefault(); const [yy,pid]=a.dataset.plgo.split('|'); changeSaison(yy,'#/evt/'+encodeURIComponent(pid)); });
  $('#plexp').onclick=()=>download('seances_planifiees.json',{genere_le:new Date().toISOString(), seances:plansAll(), periodes_ajoutees:store.get('nolio_periodes_ajout')||[]});
  $('#plimp').onchange=ev=>{ const f=ev.target.files[0]; if(!f) return; const fr=new FileReader(); fr.onload=()=>{ try{ const d=nettoyer(JSON.parse(fr.result)); const cur=plansAll(); const ids=new Set(cur.map(p=>p.id)); store.set(PLAN_KEY, cur.concat((d.seances||[]).filter(p=>!ids.has(p.id))));
      const pa=store.get('nolio_periodes_ajout')||[]; const pids=new Set(pa.map(p=>p.id)); store.set('nolio_periodes_ajout', pa.concat((d.periodes_ajoutees||[]).filter(p=>!pids.has(p.id)))); rafraichirPeriodes(); load(S.data,S.file); }catch(e){ alert('Fichier invalide'); } }; fr.readAsText(f); };
}
function changeSaison(annee, hash){ const sa=SAISONS.find(x=>String(x.annee)===String(annee)); if(!sa) return; if(!S.saison||String(S.saison.annee)!==String(sa.annee)) S.phase='all'; store.set('nolio_saison',sa.annee); S.pendingHash=hash||'#/tableau'; history.replaceState(null,'',location.pathname+location.search+S.pendingHash); boot(sa); }
async function loadSeasonData(sa){ S.allData=S.allData||{}; if(S.allData[sa.annee]) return S.allData[sa.annee]; let d=null;
  if(S.saison&&String(S.saison.annee)===String(sa.annee)&&S.data) d=S.data;
  if(!d&&S.brut&&S.brut[sa.annee]){ d=S.brut[sa.annee]; delete S.brut[sa.annee]; }
  if(!d) d=await lireArchive(sa);
  if(d){ injectObjectifs(d); appliquerPeriodes(d); applyFamOverrides(d, sa.fichier); applySportOverrides(d, sa.fichier); applyFamNames(d); const byId=new Map(d.calendrier.evenements.map(e=>[e.id,e])); S.allData[sa.annee]={data:d, byId, params: parametresDe(d), saison:sa}; }
  return S.allData[sa.annee]||null; }
const annee = () => String((S.data&&S.data.meta&&(S.data.meta.saison||(S.data.meta.periode&&S.data.meta.periode.debut||'').slice(0,4)))||'');
function load(data, name){
  injectPlans(data); appliquerPeriodes(data);
  S.data=data; S.file=name||S.file; applyFamOverrides(data, srcKey()); applySportOverrides(data, srcKey()); applyFamNames(data); S.byId=new Map(); S.byDate=new Map();
  (data.calendrier.evenements||[]).forEach(e=>{ S.byId.set(e.id,e); if(!S.byDate.has(e.date)) S.byDate.set(e.date,[]); S.byDate.get(e.date).push(e); });
  S.params0 = defaultSpecifics(JSON.parse(JSON.stringify(data.parametres)));
  S.params = parametresDe(data);
  if(S.pendingMonth){ S.month=S.pendingMonth; S.pendingMonth=null; }
  S.month = S.month || (()=>{ const last=[...S.byDate.keys()].filter(d=>d<=ymd(new Date())).sort().pop()||data.meta.periode.debut; return last.slice(0,7); })();
  S.loadError=null; S._search=null; if(S.allData&&S.saison) delete S.allData[S.saison.annee];
  if(S.pendingHash){ const h=S.pendingHash; S.pendingHash=null; if(location.hash!==h){ location.hash=h; return; } }
  render();
}
function pickFile(file){ const fr=new FileReader(); fr.onload=()=>{ try{ const txt=String(fr.result).replace(/^\s*window\.NOLIO_ARCHIVE\s*=\s*/,'').replace(/;\s*$/,''); load(nettoyer(JSON.parse(txt)), file.name); { const sa=S.saison||SAISONS[0]; const k=String(file.name).replace(/\.(json|js)$/,''); const target=SAISONS.find(x=>x.fichier===k)||sa; idb.set('saison-'+target.fichier,{nom:file.name,texte:txt,date:new Date().toISOString()}).catch(()=>{}); } }catch(e){ alert('Fichier illisible : '+e.message); } }; fr.readAsText(file); }
/* ===================== Catégories modifiées à la main ===================== */
const FAM_NOMS={autre:'Autres',competition:'Compétition',cotes:'Fractionné côtes / travail en montée',c_renfo:'Renforcement intégré en course',ef:'Endurance fondamentale (EF)',fractionne_long:'Fractionné long / pyramidal (seuil, VMA longue)',fractionne_pyramide:'Fractionné pyramidal / progressif',natation:'Natation',renfo:'Renforcement musculaire / PPG / étirements',mixte_fartlek:'Fractionné mixte / fartlek / activation',sortie_longue_route:'Marathon - sortie longue',sortie_longue_trail:'Trail - sortie longue',marathon_specifique:'Marathon - séances spécifiques',trail_urbain:'Trail urbain – force & escaliers',velo_ht:'Vélo (home trainer, route)',vma_courte:'Fractionné court (VMA courte / intervalles courts)'};
const famKey=f=>'nolio_fam_edit:'+f;
const FAM_ALIAS={etirements:'renfo'}; // catégories fusionnées
const FAM_EN_BAS=['natation','velo_ht']; // toujours en fin de liste
const famSort=(a,b)=>(FAM_EN_BAS.indexOf(a.id)-FAM_EN_BAS.indexOf(b.id))||String(a.nom).localeCompare(String(b.nom));
function famOptions(data){ const m=new Map(Object.entries(FAM_NOMS)); ((data&&data.catalogue.familles)||[]).forEach(f=>m.set(f.id,f.nom)); return [...m.entries()].map(([id,nom])=>({id,nom})).sort(famSort).map(f=>[f.id,f.nom]); }
const sansOcc=o=>o.occurrences||[o]; // séance sans structure : regroupée (occurrences) ou isolée
// déplace une variante (ou une séance sans structure) vers une autre famille, et met à jour les séances concernées
function moveItem(data,itemId,toFam){
  const fams=data.catalogue.familles; let from=null,item=null,kind=null;
  for(const f of fams){ let i=f.variantes.findIndex(v=>v.id===itemId); if(i>=0){ item=f.variantes.splice(i,1)[0]; from=f; kind='v'; break; } i=(f.sans_structure||[]).findIndex(o=>o.id===itemId); if(i>=0){ item=f.sans_structure.splice(i,1)[0]; from=f; kind='s'; break; } }
  if(!item) return false;
  if(item.famille_origine==null) item.famille_origine=from.id;
  let to=fams.find(f=>f.id===toFam); if(!to){ to={id:toFam, nom:FAM_NOMS[toFam]||toFam, variantes:[], sans_structure:[]}; fams.push(to); }
  (kind==='v'? to.variantes : (to.sans_structure=to.sans_structure||[])).push(item);
  if(item.famille_origine===toFam) delete item.famille_origine;
  const ids=new Set(kind==='v'? item.occurrences.map(o=>o.id) : sansOcc(item).map(o=>o.id));
  const byId=new Map(data.calendrier.evenements.map(e=>[e.id,e]));
  ids.forEach(id=>{ const e=byId.get(id); if(!e) return; e.famille=toFam; const r=e.realise_id&&byId.get(e.realise_id); if(r) r.famille=toFam; });
  return true;
}
/* Noms de catégories (communs à toutes les saisons) */
const FAM_NOMS_DEF={...FAM_NOMS};
function famNamesOv(){ return store.get('nolio_fam_noms')||{}; }
function applyFamNames(data){ const ov=famNamesOv(); Object.keys(FAM_NOMS_DEF).forEach(k=>FAM_NOMS[k]=ov[k]||FAM_NOMS_DEF[k]); Object.entries(ov).forEach(([k,n])=>{ if(!(k in FAM_NOMS_DEF)) FAM_NOMS[k]=n; });
  ((data&&data.catalogue.familles)||[]).forEach(f=>{ if(f.nom_origine===undefined&&ov[f.id]) f.nom_origine=f.nom; if(ov[f.id]) f.nom=ov[f.id]; else if(f.nom_origine!==undefined){ f.nom=f.nom_origine; delete f.nom_origine; } }); }
function renameFam(id,nom){ const ov=famNamesOv(); nom=(nom||'').trim(); if(nom) ov[id]=nom; else delete ov[id]; store.set('nolio_fam_noms',ov);
  [S.data, ...Object.values(S.allData||{}).map(x=>x.data)].forEach(d=>d&&applyFamNames(d)); }
/* Sport modifié : 'T:<séance type>' (toutes ses séances prévues) ou 'E:<évènement>' (une séance) */
const sportKey=f=>'nolio_sport_edit:'+f;
function sportList(data){ const m=new Set(Object.keys(SPORT_COL)); ((data&&data.calendrier.evenements)||[]).forEach(e=>e.sport&&m.add(e.sport)); return [...m].sort((a,b)=>a.localeCompare(b)); }
function setSportOn(o,sp){ if(!o) return; if(o.sport_origine===undefined) o.sport_origine=o.sport??null; o.sport=sp; if(o.sport===o.sport_origine) delete o.sport_origine; }
function applySportOne(data,k,sp){
  const byId=new Map(data.calendrier.evenements.map(e=>[e.id,e]));
  if(k.startsWith('E:')) return setSportOn(byId.get(k.slice(2)),sp);
  const id=k.slice(2);
  for(const f of data.catalogue.familles){ const v=f.variantes.find(v=>v.id===id); const g=v?null:(f.sans_structure||[]).find(o=>o.id===id); const it=v||g; if(!it) continue;
    if(v) setSportOn(v,sp); else setSportOn(g,sp);
    (v? v.occurrences : sansOcc(g)).forEach(o=>setSportOn(byId.get(o.id),sp)); return; } }
function applySportOverrides(data,fichier){ if(!data||!fichier||data.__sportApplied===fichier) return; Object.defineProperty(data,'__sportApplied',{value:fichier,configurable:true,enumerable:false});
  const ov=store.get(sportKey(fichier))||{}; Object.entries(ov).filter(([k])=>k.startsWith('T:')).forEach(([k,v])=>applySportOne(data,k,v)); Object.entries(ov).filter(([k])=>k.startsWith('E:')).forEach(([k,v])=>applySportOne(data,k,v)); }
function setSport(st,k,sp,reset){ const key=sportKey(st.saison.fichier||srcKey()); const ov=store.get(key)||{};
  if(reset){ delete ov[k]; store.set(key,ov); return; }   // l'appelant recharge la saison
  if(k.startsWith('T:')){ const it=catItemById(st.data,k.slice(2)); (it? (it.occurrences||sansOcc(it)) : []).forEach(o=>delete ov['E:'+o.id]); }
  applySportOne(st.data,k,sp); ov[k]=sp; store.set(key,ov); }
function reloadSeason(st,rer){ S._search=null; if(!S.saison||String(st.saison.annee)===String(S.saison.annee)){ if(S.allData) delete S.allData[S.saison.annee]; changeSaison(S.saison.annee, location.hash); } else { delete S.allData[st.saison.annee]; rer&&rer(); } }
function catItemById(data,id){ for(const f of data.catalogue.familles){ const v=f.variantes.find(v=>v.id===id)||(f.sans_structure||[]).find(o=>o.id===id); if(v) return v; } return null; }
function sportSelect(attr, cur, orig, list){ return `<select class="famsel" ${attr}>${(cur&&!list.includes(cur)?[cur,...list]:list).map(x=>`<option value="${esc(x)}" ${x===cur?'selected':''}>${esc(x)}</option>`).join('')}</select>${orig!==undefined?`<span class="moved" data-tip="Sport d'origine : ${esc(orig||'–')}">modifié</span>`:''}`; }
function applyFamOverrides(data,fichier){ if(!data||!fichier||data.__famApplied===fichier) return; Object.defineProperty(data,'__famApplied',{value:fichier,configurable:true,enumerable:false}); const ov=store.get(famKey(fichier))||{}; Object.entries(ov).forEach(([id,f])=>moveItem(data,id,FAM_ALIAS[f]||f)); }
function setFam(st,itemId,toFam){
  if(!moveItem(st.data,itemId,toFam)) return;
  const k=famKey(st.saison.fichier||srcKey()); const ov=store.get(k)||{};
  const f=(st.data.catalogue.familles||[]).find(f=>f.variantes.some(v=>v.id===itemId)||(f.sans_structure||[]).some(o=>o.id===itemId));
  const it=f&&(f.variantes.find(v=>v.id===itemId)||f.sans_structure.find(o=>o.id===itemId));
  if(it&&it.famille_origine) ov[itemId]=toFam; else delete ov[itemId];
  store.set(k,ov);
}
function famEditsCount(fichier){ return Object.keys(store.get(famKey(fichier))||{}).length; }
function srcKey(){ return String(S.file||'').replace(/\.(json|js)$/,''); }
/* Zones et allures spécifiques : communes à toutes les saisons. La VMA, la FC max et l'allure marathon
   se règlent par période ; hors période, chaque saison garde les références de son archive. */
const ZONES_KEY='nolio_zones';
const paramsModified=()=>!!store.get(ZONES_KEY);
const copie=o=>JSON.parse(JSON.stringify(o));
function parametresDe(data){
  const p=defaultSpecifics(copie(data.parametres)), g=store.get(ZONES_KEY);
  if(!g) return p;
  p.zones_allure=g.zones_allure; p.zones_fc=g.zones_fc;
  const propres=new Map((p.allures_specifiques||[]).map(a=>[a.id,a])), retirees=new Set(g.retirees||[]);
  const am=propres.get('AM');
  const communes=g.allures_specifiques.map(a=>a.id!=='AM'? a : am? {...am, nom:a.nom} : {...a, mode:'objectif', temps:p.reference.objectif_marathon.temps, distance_km:42.195});
  const ids=new Set(communes.map(a=>a.id));
  p.allures_specifiques=communes.concat([...propres.values()].filter(a=>!ids.has(a.id)&&!retirees.has(a.id)));
  return p;
}
// applique les zones à toutes les saisons déjà chargées
function rafraichirParametres(){ S._pcache={}; S._search=null; S.params=parametresDe(S.data); Object.values(S.allData||{}).forEach(x=>x.params=parametresDe(x.data)); }

/* ===================== Routeur & coque ===================== */
const ROUTES=[['tableau','Tableau de bord','◧'],['calendrier','Calendrier','▦'],['catalogue','Catalogue des séances','☰'],['planification','Séances planifiées','⧉'],['itineraires','Itinéraires','⇝'],['objectifs','Objectifs','⚑'],['sante','Métriques santé','♥'],['recherche','Recherche','⌕'],['allures','Paramètres','⚙']];
function route(){ const h=location.hash.replace(/^#\/?/,''); const [r,...rest]=h.split('/'); return {r: r||'tableau', arg: decodeURIComponent(rest.join('/'))}; }
window.addEventListener('hashchange',()=>{ render(); window.scrollTo(0,0); });
const APP_NOM="Carnet d'entraînement";
function bandeau(){
  const lien=(h,i,l)=>`<a href="${h}"><span class="ico">${i}</span>${l}</a>`;
  const onglet=(cls,h,texte,titre,menu)=>`<div class="onglet ${cls}"><a href="${h}">${texte}</a><details name="menu"><summary aria-label="${titre}" title="${titre}">▾</summary><div class="deroulant">${menu}</div></details></div>`;
  let onglets='';
  if(MOI){
    const nom=esc((MOI.prenom+' '+MOI.nom).trim()||'Mon compte');
    onglets=`<nav class="onglets">${onglet('on','#/tableau','Entraînement','Accès rapide à l\'entraînement',ROUTES.map(([id,l,i])=>lien('#/'+id,i,l)).join(''))}${onglet('','compte.php',nom,'Gestion du compte',lien('donnees.php','⇅','Mes données')+lien('compte.php','◉','Mon compte')+(MOI.admin?lien('utilisateurs.php','☰','Utilisateurs'):'')+`<form method="post" action="deconnexion.php"><input type="hidden" name="csrf" value="${esc(MOI.csrf)}"><button class="btn">Se déconnecter</button></form>`)}</nav>`;
  }
  return `<header class="barre"><a class="marque" href="#/tableau">${APP_NOM}</a>${onglets}</header>`;
}
// la saison la plus récente déjà commencée (une saison future vide n'est pas retenue)
const saisonRecente=()=>{ const an=new Date().getFullYear(); return SAISONS.find(x=>Number(x.annee)<=an)||SAISONS[SAISONS.length-1]; };
function allerAccueil(){ const sa=saisonRecente(); S.phase='all';
  if(sa&&S.saison&&String(S.saison.annee)!==String(sa.annee)) changeSaison(sa.annee,'#/tableau'); else if(route().r==='tableau'){ render(); window.scrollTo(0,0); } else location.hash='#/tableau'; }
document.addEventListener('click',e=>{ const a=e.target.closest&&e.target.closest('a.marque'); if(!a||e.button||e.ctrlKey||e.metaKey||e.shiftKey) return; e.preventDefault(); allerAccueil(); });
// choix de la saison, en haut à gauche des écrans qui portent sur une seule saison
function choixSaison(){
  const p=S.data.meta.periode, court={day:'numeric',month:'short',year:'numeric'};
  return `<div class="saisonbar"><label for="saisonSel">Saison</label><select id="saisonSel">${SAISONS.map(x=>`<option value="${x.annee}" ${S.saison&&String(S.saison.annee)===String(x.annee)?'selected':''}>${esc(x.libelle||x.annee)}</option>`).join('')}</select><span class="muted small">${esc(fdate(p.debut,court))} → ${esc(fdate(p.fin,court))}</span></div>`;
}
document.addEventListener('change',e=>{ if(e.target.id==='saisonSel') changeSaison(e.target.value, location.hash||'#/tableau'); });
// boutons « Toutes les saisons / une saison » des écrans filtrables
const filtreSaisons=(id,toutes)=>`<div class="seg" id="${id}"><button data-a="" class="${toutes?'on':''}">Toutes les saisons</button>${SAISONS.map(x=>`<button data-a="${x.annee}" class="${!toutes&&String(x.annee)===annee()?'on':''}">${esc(x.annee)}</button>`).join('')}</div>`;
function render(){
  const root=$('#root');
  if(!S.data){
    root.innerHTML = bandeau() + (S.loadError && MOI ? `<div class="drop"><h2>Saison indisponible</h2><p class="muted small">${esc(S.loadError)}</p><p><a href="donnees.php">Mes données</a> · <a href="./">Recharger</a></p></div>`
      : S.loadError ? `<div class="drop" id="drop"><h2>Ouvrir l'archive</h2><p>Le fichier <span class="mono">${DATA_FILE}</span> n'a pas pu être chargé automatiquement <span class="muted small">(${esc(S.loadError)})</span>.</p><p class="muted small">Place <span class="mono">${DATA_JS}</span> (ou <span class="mono">${DATA_FILE}</span> avec le lanceur) dans le même dossier que index.html, ou choisis le fichier ci-dessous / glisse-le ici : il sera mémorisé pour les prochaines ouvertures.</p><p><input type="file" id="fileIn" accept=".json,.js,application/json"></p>${SAISONS.length>1?`<p class="small">Autre saison : ${SAISONS.map(x=>`<a href="#/tableau" data-sa="${x.annee}">${esc(x.libelle||x.annee)}</a>`).join(' · ')}</p>`:''}</div>`
      : `<div class="drop"><p>Chargement de l'archive…</p></div>`);
    document.querySelectorAll('[data-sa]').forEach(a=>a.onclick=ev=>{ ev.preventDefault(); changeSaison(a.dataset.sa); });
    const fi=$('#fileIn'); if(fi) fi.onchange=e=>e.target.files[0]&&pickFile(e.target.files[0]);
    const dz=$('#drop'); if(dz){ dz.ondragover=e=>{e.preventDefault();dz.classList.add('over');}; dz.ondragleave=()=>dz.classList.remove('over'); dz.ondrop=e=>{e.preventDefault(); dz.classList.remove('over'); const f=e.dataTransfer.files[0]; if(f) pickFile(f);}; }
    return;
  }
  const {r,arg}=route();
  const m=S.data.meta;
  if(S.phase!=='all'&&S.phase!=='none'&&!(S.data.phases||[]).some(p=>p.id===S.phase)) S.phase='all';
  root.innerHTML = bandeau() + `<div class="app"><nav class="side">
    ${ROUTES.map(([id,l,i])=>`<a class="nav ${r===id||(r==='evt'&&id==='calendrier')||(r==='catalogue2'&&id==='catalogue')?'on':''}" href="#/${id}"><span class="ico">${i}</span>${l}</a>`).join('')}
    <div class="foot">Saison ${esc(annee())} affichée<br>Source : ${esc(m.source||'Nolio')}<br>Extrait le ${esc(new Date(m.extrait_le).toLocaleString('fr-FR'))}${MOI?'':`<br>Fichier : <span class="mono">${esc(S.file)}</span>${S.fromCache?` <span class="muted">(mémorisé le ${esc(new Date(S.fromCache).toLocaleDateString('fr-FR'))})</span>`:''}`}<br>${paramsModified()?'<span class="badge">Zones modifiées</span><br>':''}${MOI?'':`<label class="btn" style="display:inline-block;margin-top:8px;font-size:12px">Ouvrir un autre fichier<input type="file" accept=".json,.js" style="display:none" id="fileIn2"></label>`}</div></nav>
    <main id="main"></main></div>`;
  const f2=$('#fileIn2'); if(f2) f2.onchange=e=>e.target.files[0]&&pickFile(e.target.files[0]);
  const main=$('#main');
  const V={tableau:vDashboard,calendrier:vCalendar,evt:vEvent,catalogue:vCatalogue2,catalogue2:vCatalogue2,itineraires:vRoutes,objectifs:vGoals,sante:vHealth,recherche:vSearch,allures:vPaces,planification:vPlanif,dupliquer:vDup}[r]||vDashboard;
  V(main,arg);
}

/* ===================== Filtre de phase ===================== */
function phaseSeg(){
  const ph=S.data.phases||[];
  const opts=[['all','Toute la saison'],...ph.map(p=>[p.id,p.nom]),['none','Hors préparation']];
  return `<div class="seg" id="phaseSeg">${opts.map(([v,l])=>`<button data-v="${v}" class="${S.phase===v?'on':''}">${esc(l)}</button>`).join('')}</div>`;
}
function bindPhaseSeg(rer){ document.querySelectorAll('#phaseSeg button').forEach(b=>b.onclick=()=>{ S.phase=b.dataset.v; rer(); }); }
const inPhase = e => S.phase==='all' || (S.phase==='none'? !e.phase : e.phase===S.phase);
const isReal = e => e.type==='seance_realisee'||e.type==='competition_realisee';
const isPlan = e => e.type==='seance_prevue'||e.type==='competition_prevue';

/* ===================== Vue : Tableau de bord ===================== */
function allWeeks(){
  const map=new Map((S.data.calendrier.semaines||[]).map(w=>[w.semaine,w]));
  // reconstruit S01..S53 à partir des événements si besoin
  const ev=S.data.calendrier.evenements; const keys=new Set(ev.map(e=>e.semaine)); [...map.keys()].forEach(k=>keys.add(k));
  return [...keys].sort().map(k=>map.get(k)||{semaine:k,phase:null,prevu:{nb:0,duree_s:0,distance_km:0,denivele_pos_m:0},realise:{nb:0,duree_s:0,distance_km:0,denivele_pos_m:0,charge_foster:0},par_sport:{}});
}
function vDashboard(main){
  const ev=S.data.calendrier.evenements.filter(inPhase);
  const real=ev.filter(isReal), plan=ev.filter(isPlan);
  const sum=(a,f)=>a.reduce((s,e)=>s+(f(e)||0),0);
  const km=sum(real,e=>e.realise.distance_km), dp=sum(real,e=>e.realise.denivele_pos_m), dur=sum(real,e=>e.realise.duree_s), load=sum(real,e=>num(e.realise.charge_foster));
  const linked=plan.filter(e=>e.realise_id).length; const past=plan.filter(e=>e.date<=ymd(new Date())).length;
  const rpe=real.map(e=>e.ressentis&&e.ressentis.rpe).filter(v=>v!=null&&v!==''); const rpeAvg=rpe.length? rpe.reduce((a,b)=>a+Number(b),0)/rpe.length : null;
  // semaines
  let weeks=allWeeks(); if(S.phase!=='all') weeks=weeks.filter(w=>S.phase==='none'?!w.phase:w.phase===S.phase);
  // recalcul hebdo depuis événements (filtrés)
  const wk={}; weeks.forEach(w=>wk[w.semaine]={km:0,dp:0,dur:0,pkm:0,pdur:0,load:0});
  ev.forEach(e=>{ const w=wk[e.semaine]; if(!w) return; if(isReal(e)){ w.km+=e.realise.distance_km||0; w.dp+=e.realise.denivele_pos_m||0; w.dur+=e.realise.duree_s||0; w.load+=num(e.realise.charge_foster)||0; } if(isPlan(e)){ w.pkm+=e.prevu.distance_km||0; w.pdur+=e.prevu.duree_s||0; } });
  const labels=weeks.map(w=>w.semaine.replace(/^\d{4}-/,''));
  const bands=[]; (S.data.phases||[]).forEach(p=>{ const idx=weeks.map((w,i)=>w.phase===p.id?i:-1).filter(i=>i>=0); if(idx.length) bands.push({from:idx[0],to:idx[idx.length-1],color:p.couleur,label:p.nom}); });
  if(!S.dashMetric) S.dashMetric='km';
  const MET={km:['Distance (km)',w=>wk[w.semaine].km,w=>wk[w.semaine].pkm,v=>nf(v)],dur:['Durée (h)',w=>wk[w.semaine].dur/3600,w=>wk[w.semaine].pdur/3600,v=>nf(v,1)],dp:['D+ (m)',w=>wk[w.semaine].dp,null,v=>nf(v)],load:['Charge Foster (UA)',w=>wk[w.semaine].load,null,v=>nf(v)]};
  const [ml,fr,fp,fmt]=MET[S.dashMetric];
  const series=[{name:'Réalisé',color:'var(--accent)',values:weeks.map(fr)}]; if(fp) series.push({name:'Prévu',color:'#c9961a',type:'line',dash:true,values:weeks.map(fp)});
  // sports
  const bySport={}; real.forEach(e=>{ const s=e.sport||'Autre'; const o=bySport[s]=bySport[s]||{n:0,km:0,dur:0,dp:0}; o.n++; o.km+=e.realise.distance_km||0; o.dur+=e.realise.duree_s||0; o.dp+=e.realise.denivele_pos_m||0; });
  const sports=Object.entries(bySport).sort((a,b)=>b[1].dur-a[1].dur); const maxDur=Math.max(1,...sports.map(s=>s[1].dur));
  // zones
  const zAll={}, zPlan={}, zFc={}; real.forEach(e=>{ const t=e.realise.temps_par_zone_s||{}; Object.entries(t.Allure||{}).forEach(([k,v])=>zAll[k]=(zAll[k]||0)+v); Object.entries(t.Cardiaque||{}).forEach(([k,v])=>zFc[k]=(zFc[k]||0)+v); });
  plan.forEach(e=>{ const t=(e.prevu&&e.prevu.temps_par_zone_s)||{}; Object.entries(t.Allure||{}).forEach(([k,v])=>zPlan[k]=(zPlan[k]||0)+v); });
  // familles
  const fam={}; ev.filter(e=>e.type==='seance_prevue').forEach(e=>fam[e.famille]=(fam[e.famille]||0)+1);
  const famName=id=>((S.data.catalogue.familles||[]).find(f=>f.id===id)||{}).nom||id;
  // sensations
  const sens={}; real.forEach(e=>{ const r=(e.ressentis&&e.ressentis.reponses||[]).find(r=>r.question==='Sensation'); if(r&&r.valeur) sens[r.valeur]=(sens[r.valeur]||0)+1; });
  main.innerHTML = `${choixSaison()}<div class="top"><div><h2>Tableau de bord de la saison</h2><div class="hint">Volumes, charge et répartition — réalisé comparé au prévu</div></div>${phaseSeg()}</div>
  <div class="grid g4">
    <div class="card kpi"><div class="l">Séances réalisées</div><div class="v">${nf(real.length)}</div><div class="d">${nf(plan.length)} prévues · ${past?nf(linked/past*100):'–'} % des prévues passées réalisées</div></div>
    <div class="card kpi"><div class="l">Distance</div><div class="v">${nf(km)} km</div><div class="d">${nf(dp)} m D+</div></div>
    <div class="card kpi"><div class="l">Temps d'entraînement</div><div class="v">${hhmm(dur)}</div><div class="d">${nf(dur/3600/Math.max(1,weeks.length),1)} h / semaine en moyenne</div></div>
    <div class="card kpi"><div class="l">Charge Foster</div><div class="v">${nf(load)} UA</div><div class="d">RPE moyen ${rpeAvg?nf(rpeAvg,1):'–'} / 10</div></div>
  </div>
  <div class="card"><div class="row" style="margin-bottom:8px"><h3 style="margin:0">Volume hebdomadaire</h3><span class="spacer"></span><div class="seg" id="dm">${Object.entries(MET).map(([k,v])=>`<button data-k="${k}" class="${S.dashMetric===k?'on':''}">${v[0]}</button>`).join('')}</div></div>
    ${barChart({labels,series,bands,fmt,onClick:true})}
    <div class="legend"><span><i style="background:var(--accent)"></i>Réalisé</span>${fp?'<span><i style="background:#c9961a"></i>Prévu (pointillés)</span>':''}<span class="muted">Clique sur une barre pour ouvrir la semaine dans le calendrier.</span></div></div>
  <div class="grid g2">
    <div class="card"><h3>Répartition par sport</h3><table class="t"><tr><th>Sport</th><th>Séances</th><th>Durée</th><th>Distance</th><th>D+</th><th style="width:30%"></th></tr>
      ${sports.map(([s,o])=>`<tr style="white-space:nowrap"><td><span class="chip"><span class="dot" style="background:${sportCol(s)}"></span>${esc(s)}</span></td><td>${o.n}</td><td>${hhmm(o.dur)}</td><td>${nf(o.km)} km</td><td>${nf(o.dp)} m</td><td><div class="bar"><span style="width:${o.dur/maxDur*100}%;background:${sportCol(s)}"></span></div></td></tr>`).join('')}</table></div>
    <div class="card"><h3>Temps par zone</h3>
      <p class="small muted" style="margin:0 0 4px">Allure – réalisé</p>${stackBar(zAll,zoneColor)}
      <p class="small muted" style="margin:10px 0 4px">Allure – prévu (séances structurées)</p>${stackBar(zPlan,zoneColor)}
      <p class="small muted" style="margin:10px 0 4px">Fréquence cardiaque – réalisé</p>${stackBar(zFc,zoneColor)}
      <div class="legend" style="margin-top:10px">${(S.params.zones_allure||[]).map(z=>`<span><i style="background:${z.couleur}"></i>${z.id} ${esc(z.nom)}</span>`).join('')}</div></div>
  </div>
  <div class="grid g2">
    <div class="card"><h3>Séances prévues par famille</h3>${Object.entries(fam).sort((a,b)=>b[1]-a[1]).map(([k,v])=>`<div class="row" style="margin:4px 0"><a href="#/catalogue/${encodeURIComponent(k)}" style="min-width:220px">${esc(famName(k))}</a><div class="bar" style="flex:1"><span style="width:${v/Math.max(...Object.values(fam))*100}%;background:var(--accent)"></span></div><span class="small" style="width:30px;text-align:right">${v}</span></div>`).join('')||'<p class="muted">Aucune.</p>'}</div>
    <div class="card"><h3>Sensations déclarées</h3>${Object.entries(sens).sort((a,b)=>b[1]-a[1]).map(([k,v])=>`<div class="row" style="margin:4px 0"><span style="min-width:120px">${esc(k)}</span><div class="bar" style="flex:1"><span style="width:${v/Math.max(...Object.values(sens))*100}%;background:#c9961a"></span></div><span class="small" style="width:30px;text-align:right">${v}</span></div>`).join('')||'<p class="muted">Aucune.</p>'}</div>
  </div>`;
  bindPhaseSeg(()=>vDashboard(main));
  document.querySelectorAll('#dm button').forEach(b=>b.onclick=()=>{ S.dashMetric=b.dataset.k; vDashboard(main); });
  main.querySelectorAll('svg.chart [data-i]').forEach(r=>r.onclick=()=>{ const w=weeks[Number(r.dataset.i)]; const d=w.debut || (S.data.calendrier.evenements.find(e=>e.semaine===w.semaine)||{}).date; if(d){ S.month=d.slice(0,7); location.hash='#/calendrier'; } });
}

/* ===================== Vue : Calendrier ===================== */
function evClass(e){ return {seance_prevue:'prevu',competition_prevue:'comp',seance_realisee:'real',competition_realisee:'comp',note:'note',cycle:'note',questionnaire_prevu:'quiz',questionnaire_reponse:'quiz',metriques_quotidiennes:'met'}[e.type]; }
function evFilterKey(e){ return {seance_prevue:'prevu',competition_prevue:'comp',seance_realisee:'real',competition_realisee:'comp',note:'note',cycle:'note',questionnaire_prevu:'quiz',questionnaire_reponse:'quiz',metriques_quotidiennes:'met'}[e.type]; }
function evChip(e){
  const c=evClass(e); let s='';
  if(e.prevu) s=[e.prevu.duree_s?hms(e.prevu.duree_s):'', e.prevu.distance_km?nf(e.prevu.distance_km,1)+' km':''].filter(Boolean).join(' · ');
  if(e.realise) s=[hms(e.realise.duree_s), e.realise.distance_km?nf(e.realise.distance_km,1)+' km':'', e.realise.denivele_pos_m? nf(e.realise.denivele_pos_m)+' m+':''].filter(Boolean).join(' · ');
  if(e.type==='metriques_quotidiennes'){ const m=e.metriques||{}; const sl=m['Sommeil']&&(m['Sommeil'].valeur||m['Sommeil']); return `<a class="ev met" href="#/evt/${encodeURIComponent(e.id)}">♥ ${m['FC Repos']?esc(m['FC Repos']):''}${sl?' · 💤 '+esc(String(sl).slice(0,5)):''}</a>`; }
  const style = c==='real' ? `background:${sportCol(e.sport)}` : c==='prevu' ? `color:${sportCol(e.sport)}` : '';
  const ico = e.planifiee? '⧉ ' : ({comp:'🏁 ',quiz:'✎ ',note:'✦ '}[c]||'');
  const link = e.type==='seance_realisee'&&e.prevu_id ? ' ✓' : (e.type==='seance_prevue' && !e.planifiee && !e.realise_id && e.date<ymd(new Date()) ? ' ✗' : '');
  if(e.planifiee&&!s){ const keep=S.params, per=periodOfEvent(e); let t; try{ if(per) S.params=paramsForPeriod(keep,per); t=planTotals(e.prevu); } finally { S.params=keep; } s=[t.dur?'~'+hms(t.dur):'', t.km?'~'+nf(t.km,1)+' km':''].filter(Boolean).join(' · '); }
  return `<a class="ev ${c}${e.planifiee?' planif':''}" style="${style}" href="#/evt/${encodeURIComponent(e.id)}" data-tip="${e.planifiee?'Séance planifiée (dupliquée)':esc(TYPE_LBL[e.type])}${e.sport?' · '+esc(e.sport):''}<br><b>${esc(e.titre)}</b>${s?'<br>'+esc(s):''}${coachOf(e)?'<br>Coach '+esc(coachOf(e)):''}"><span class="t">${ico}${esc(e.titre)}${link}</span>${s?`<span class="s">${esc(s)}</span>`:''}</a>`;
}
const saisonExiste=an=>SAISONS.some(x=>String(x.annee)===String(an));
function vCalendar(main){
  const [Y,M]=S.month.split('-').map(Number);
  const first=new Date(Y,M-1,1); const start=new Date(first); start.setDate(1-((first.getDay()+6)%7));
  const last=new Date(Y,M,0); const end=new Date(last); end.setDate(last.getDate()+(6-((last.getDay()+6)%7)));
  const today=ymd(new Date());
  const phaseOf=d=>(S.data.phases||[]).find(p=>d>=p.debut&&d<=p.fin);
  let cells='';
  const F=S.calFilters;
  for(let w=new Date(start); w<=end; w.setDate(w.getDate()+7)){
    const days=[...Array(7)].map((_,i)=>{ const d=new Date(w); d.setDate(w.getDate()+i); return ymd(d); });
    const evs=days.flatMap(d=>S.byDate.get(d)||[]);
    const wkId=(evs[0]||{}).semaine || '';
    const rr=evs.filter(isReal); const km=rr.reduce((a,e)=>a+(e.realise.distance_km||0),0), du=rr.reduce((a,e)=>a+(e.realise.duree_s||0),0), dp=rr.reduce((a,e)=>a+(e.realise.denivele_pos_m||0),0);
    cells+=`<div class="wk" data-tip="Semaine ${esc(wkId)}<br>Réalisé : ${hhmm(du)} · ${nf(km)} km · ${nf(dp)} m D+">${esc(wkId.replace(/^\d{4}-/,''))}</div>`;
    days.forEach(d=>{
      const p=phaseOf(d); const list=(S.byDate.get(d)||[]).filter(e=>F[evFilterKey(e)]!==false);
      const order={competition_prevue:0,competition_realisee:1,seance_prevue:2,seance_realisee:3,questionnaire_reponse:4,questionnaire_prevu:5,note:6,cycle:6,metriques_quotidiennes:7};
      list.sort((a,b)=>(order[a.type]-order[b.type])||String(a.heure||'').localeCompare(String(b.heure||'')));
      cells+=`<div class="d ${d.slice(0,7)!==S.month?'out':''} ${d===today?'today':''}">${p?`<div class="ph" style="background:${p.couleur}" data-tip="${esc(p.nom)}"></div>`:''}<div class="n"><b>${Number(d.slice(8))}</b></div>${list.map(evChip).join('')}</div>`;
    });
  }
  const chk=(k,l)=>`<label class="chip" style="cursor:pointer"><input type="checkbox" data-f="${k}" ${F[k]!==false?'checked':''}> ${l}</label>`;
  const mi=M-1;
  main.innerHTML=`<div class="top"><div><h2>Calendrier</h2><div class="hint">Prévu en pointillés, réalisé en plein (✓ relié à une séance prévue, ✗ séance prévue sans activité)</div></div>
    <div class="row"><button class="btn" id="auj" ${saisonExiste(new Date().getFullYear())?'':'disabled'}>Aujourd'hui</button><button class="btn" id="pm" ${M===1&&!saisonExiste(Y-1)?'disabled':''}>‹</button><select id="msel">${[...Array(12)].map((_,i)=>`<option value="${i}" ${i===mi?'selected':''}>${MOIS[i]}</option>`).join('')}</select><select id="ysel">${[...new Set([...SAISONS.map(x=>Number(x.annee)),Y])].sort().map(y=>`<option ${y===Y?'selected':''}>${y}</option>`).join('')}</select><button class="btn" id="nm" ${M===12&&!saisonExiste(Y+1)?'disabled':''}>›</button></div></div>
    <div class="calbar"><div class="calf">${chk('prevu','Prévues')}${chk('real','Réalisées')}${chk('comp','Compétitions')}${chk('note','Notes')}${chk('quiz','Questionnaires')}${chk('met','Métriques')}</div><div class="calph">${(S.data.phases||[]).map(p=>`<span class="chip" data-tip="${esc(p.nom)}${p.objectif?' — '+esc(p.objectif):''}"><span class="dot" style="background:${p.couleur}"></span>${esc(p.nom.replace(/^Préparation\s+(du\s+|de\s+l'|de\s+la\s+|de\s+)?/i,'').replace(/^./,c=>c.toUpperCase()))} <span class="muted">${fdate(p.debut,{day:'numeric',month:'short'})} → ${fdate(p.fin,{day:'numeric',month:'short'})}</span></span>`).join('')}</div></div>
    <div class="cal"><div class="h"></div>${JOURS.map(j=>`<div class="h">${j}</div>`).join('')}${cells}</div>
    ${monthSummary(Y,M)}`;
  const go=(y,m)=>{ const d=new Date(y,m,1), an=d.getFullYear(), mois=an+'-'+String(d.getMonth()+1).padStart(2,'0');
    if(String(an)===annee()){ S.month=mois; vCalendar(main); return; }
    if(!saisonExiste(an)) return;
    S.pendingMonth=mois; changeSaison(an,'#/calendrier'); };
  $('#auj').onclick=()=>{ const t=new Date(); go(t.getFullYear(),t.getMonth()); const c=$('.d.today',main); if(c) c.scrollIntoView({block:'nearest',inline:'nearest'}); };
  $('#pm').onclick=()=>go(Y,M-2); $('#nm').onclick=()=>go(Y,M); $('#msel').onchange=e=>go(Y,Number(e.target.value)); $('#ysel').onchange=e=>go(Number(e.target.value),M-1);
  main.querySelectorAll('[data-f]').forEach(c=>c.onchange=()=>{ S.calFilters[c.dataset.f]=c.checked; vCalendar(main); });
}
function noteSummary(t){ return String(t||'').split('\n').filter(l=>l&&!/^Dernière mise à jour/.test(l)&&l!==','&&l!=='-').slice(0,3).join(' · ').slice(0,140); }
function monthSummary(Y,M){
  const pre=`${Y}-${String(M).padStart(2,'0')}`; const ev=S.data.calendrier.evenements.filter(e=>e.date.startsWith(pre));
  const real=ev.filter(isReal), plan=ev.filter(isPlan);
  const notes=ev.filter(e=>e.type==='note'&&e.texte);
  return `<div class="grid g2" style="margin-top:16px"><div class="card"><h3>Bilan de ${MOIS[M-1]} ${Y}</h3><div class="metrics">
    <div><div class="l">Séances réalisées</div><div class="v">${real.length}</div></div><div><div class="l">Séances prévues</div><div class="v">${plan.length}</div></div>
    <div><div class="l">Distance</div><div class="v">${nf(real.reduce((a,e)=>a+(e.realise.distance_km||0),0))} km</div></div><div><div class="l">D+</div><div class="v">${nf(real.reduce((a,e)=>a+(e.realise.denivele_pos_m||0),0))} m</div></div>
    <div><div class="l">Durée</div><div class="v">${hhmm(real.reduce((a,e)=>a+(e.realise.duree_s||0),0))}</div></div><div><div class="l">Charge</div><div class="v">${nf(real.reduce((a,e)=>a+(num(e.realise.charge_foster)||0),0))} UA</div></div></div></div>
    <div class="card"><h3>Notes du mois</h3>${notes.length? `<div class="scroll" style="max-height:220px"><table class="t">${notes.map(n=>`<tr><td class="small" style="white-space:nowrap">${fdate(n.date,{day:'numeric',month:'short'})}</td><td><a href="#/evt/${encodeURIComponent(n.id)}">${esc(n.titre)}</a><div class="small muted">${esc(noteSummary(n.texte))}</div></td></tr>`).join('')}</table></div>`:'<p class="muted">Aucune note.</p>'}</div></div>`;
}

/* ===================== Vue : Fiche événement ===================== */
function metricsGrid(r){
  const items=[['Durée',r.duree||hms(r.duree_s)],['Distance',r.distance_km!=null?nf(r.distance_km,2)+' km':null],['D+',r.denivele_pos_m!=null?nf(r.denivele_pos_m)+' m':null],['Allure moy.',r.allure_moy],['Vitesse moy.',r.vitesse_moy],['VAP',r.vap&&(r.vap+(r.vap_vitesse?' · '+r.vap_vitesse:''))],['FC moy.',r.fc_moy],['FC max',r.fc_max],['Cadence moy.',r.cadence_moy],['Cadence max',r.cadence_max],['Puissance moy.',r.puissance_moy],['Puissance max',r.puissance_max],['Effort total',r.effort_total],['Charge Foster',r.charge_foster],['Vitesse max',r.vitesse_max],['Calories',r.calories],['Effort relatif (Strava)',r.effort_relatif_strava],['Lieu',r.localisation],['Météo',r.meteo]];
  return `<div class="metrics">${items.filter(i=>i[1]&&i[1]!=='–').map(([l,v])=>`<div><div class="l">${l}</div><div class="v">${esc(v)}</div></div>`).join('')}</div>`;
}
function zonesBlock(t){
  if(!t) return '';
  return Object.entries(t).map(([axis,o])=>{ const tot=Object.values(o).reduce((a,b)=>a+b,0); return `<div style="margin:8px 0"><div class="row small"><b>${esc(axis)}</b><span class="muted">${hms(tot)}</span></div>${stackBar(o,zoneColor)}<div class="legend" style="margin-top:4px">${Object.entries(o).sort((a,b)=>a[0].localeCompare(b[0],undefined,{numeric:true})).map(([k,v])=>`<span><i style="background:${zoneColor(k)}"></i>${esc(k)} ${hms(v)}</span>`).join('')}</div></div>`; }).join('');
}
function lapsBlock(tours){
  if(!tours) return '';
  const keys=Object.keys(tours).filter(k=>tours[k]&&tours[k].length);
  if(!keys.length) return '';
  const name={auto:'Tours 1 km',up_and_down:'Montées & descentes',laps:'Tours montre',manual:'Tours montre'};
  return `<div class="card"><h3>Tours et segments</h3>${keys.map(k=>tours[k].map(t=>{ const rows=(t.rows||[]).filter(r=>r&&r.length); if(!rows.length) return ''; const head=t.head||[]; const keep=head.map((h,i)=>rows.some(r=>r[i]&&!/^(inf|0|-)$/.test(r[i]))); return `<details ${k==='laps'||k==='manual'?'open':''}><summary><b>${esc(t.section||name[k]||k)}</b> <span class="muted small">${rows.length} lignes</span></summary><div class="scroll" style="margin-top:8px"><table class="t"><tr>${head.map((h,i)=>keep[i]?`<th>${esc(h)}</th>`:'').join('')}</tr>${rows.map(r=>`<tr>${r.map((c,i)=>keep[i]?`<td style="white-space:nowrap">${esc(c)}</td>`:'').join('')}</tr>`).join('')}</table></div></details>`; }).join('')).join('')}</div>`;
}
function responsesBlock(rs, title='Réponses'){
  if(!rs||!rs.length) return '';
  return `<div class="card"><h3>${esc(title)}</h3><table class="t">${rs.map(r=>{ let v=r.valeur; if(r.type==='echelle'&&v!=null){ const pct=(v-(r.min||0))/((r.max||10)-(r.min||0))*100; v=`<div class="row"><b>${esc(v)}</b><span class="muted">/ ${esc(r.max)}</span><div class="bar" style="width:140px"><span style="width:${pct}%;background:var(--accent)"></span></div>${r.libelles&&r.libelles.length?`<span class="muted small">${esc(r.libelles[0])} → ${esc(r.libelles[r.libelles.length-1])}</span>`:''}</div>`; } else v=`<span class="pre">${esc(Array.isArray(v)?v.join(', '):(v??'–'))}</span>`; return `<tr><td style="width:38%">${esc(r.question)}</td><td>${v}</td></tr>`; }).join('')}</table></div>`;
}
function threadsBlock(th){
  if(!th||!th.length) return '';
  return `<div class="card"><h3>Échanges</h3>${th.map(t=>`<div class="small muted">Avec ${esc(t.avec)}</div>${t.messages.map(m=>`<div class="msg ${estMoi(m.auteur)?'me':'other'}"><div class="m">${esc(m.auteur)} · ${esc(m.date)}</div>${esc(m.texte)}</div>`).join('')}`).join('')}</div>`;
}
// Section « Itinéraire » de la fiche séance
function routeCard(p, real){
  const it=p.itineraire; if(!it) return '';
  if(!S.routes){ loadRoutes().then(()=>{ const r=route(); if(r.r==='evt') render(); }); }
  const R=((S.routes||{}).itineraires||[]).find(r=>r.id===it.id||r.url===it.url) || {nom:it.nom, url:it.url, utilisations:[]};
  const x=real&&real.realise; const autres=(R.utilisations||[]).filter(u=>u.id!==p.id);
  const use=u=>{ const same=S.saison&&String(S.saison.annee)===String(u.saison); return `<a class="tag" href="#/evt/${encodeURIComponent(u.id)}" ${same?'':`data-go-saison="${esc(u.saison)}" data-go-id="${esc(u.id)}"`} data-tip="${esc(u.titre||'')}">${esc(fdate(u.date,{day:'numeric',month:'short',year:'numeric'}))}${u.realise?' ✓':''}</a>`; };
  const m=[['Distance',R.distance_km!=null?nf(R.distance_km,2)+' km':R.distance_estimee_km!=null?'~'+nf(R.distance_estimee_km,1)+' km':null],['D+',R.denivele_m!=null?nf(R.denivele_m)+' m':R.denivele_mesure_m!=null?'~'+nf(R.denivele_mesure_m)+' m':null],['Temps estimé (Strava)',R.temps_estime],['Difficulté',R.difficulte],['Surface',R.surface],['Réalisé ce jour',x&&x.distance_km!=null?nf(x.distance_km,2)+' km'+(x.denivele_pos_m!=null?' · '+nf(x.denivele_pos_m)+' m D+':''):null]].filter(i=>i[1]);
  return `<div class="card"><div class="row"><h3 style="margin:0">⇝ Itinéraire</h3><b>${esc(R.nom||it.nom||'Itinéraire Strava')}</b><a class="tag" href="${esc(R.url||it.url)}" target="_blank" rel="noopener">Ouvrir sur Strava ↗</a><a class="tag" href="#/itineraires/${encodeURIComponent(R.id||it.id||'')}">Catalogue des itinéraires</a></div>
    ${R.sport||R.lieu?`<p class="small muted" style="margin:6px 0 0">${esc([R.sport,R.lieu].filter(Boolean).join(' · '))}</p>`:''}
    ${m.length?`<div class="metrics" style="margin:12px 0">${m.map(([l,v])=>`<div><div class="l">${l}</div><div class="v">${esc(v)}</div></div>`).join('')}</div>`:''}
    ${R.note?`<p class="small muted">${esc(R.note)}</p>`:''}
    ${autres.length?`<div class="row small"><span class="muted">Aussi utilisé le</span>${autres.map(use).join(' ')}</div>`:'<p class="small muted">Itinéraire utilisé uniquement pour cette séance.</p>'}</div>`;
}
function planInfo(p){ const it=p.itineraire; const links=`${it?`<a class="tag" href="#/itineraires/${encodeURIComponent(it.id||'')}" data-tip="Détail dans la section Itinéraire ci-dessous">⇝ ${esc(it.nom||'Itinéraire')}</a>`:''}${p.plan&&p.plan.entrainement_garmin?`<a class="tag" href="${esc(p.plan.entrainement_garmin)}" target="_blank" rel="noopener">Entraînement Garmin ↗</a>`:''}`;
  if(!p.plan) return links?`<div class="row" style="margin:10px 0">${links}</div>`:''; const x=p.plan; return `<div class="metrics" style="margin:10px 0">${[['Plan',x.feuille],['Semaine',x.semaine_plan],['Code',x.code],['Échéance',x.j_moins],['Colonne « Fait »',x.fait]].filter(i=>i[1]).map(([l,v])=>`<div><div class="l">${l}</div><div class="v">${esc(v)}</div></div>`).join('')}</div>${links?`<div class="row" style="margin:-2px 0 10px">${links}</div>`:''}`; }
function stravaCard(s){ if(!s) return ''; return `<div class="card"><div class="row"><h3 style="margin:0">Strava</h3><a class="tag" href="${esc(s.url)}" target="_blank" rel="noopener">Ouvrir sur Strava ↗</a>${s.decale_du?`<span class="tag">Faite le ${esc(fdate(s.debut.slice(0,10),{day:'numeric',month:'short'}))} (prévue le ${esc(fdate(s.decale_du,{day:'numeric',month:'short'}))})</span>`:''}</div>
  <div class="metrics" style="margin:12px 0">${[['Nom',s.nom],['Départ',s.debut&&s.debut.replace('T',' ')],['Distance',s.distance_km!=null?nf(s.distance_km,2)+' km':null],['Temps',hms(s.temps_deplacement_s)],['Allure moy.',s.allure_moy],['D+',s.denivele_pos_m!=null?nf(s.denivele_pos_m)+' m':null],['Cadence',s.cadence_moy?nf(s.cadence_moy)+' ppm':null],['Effort relatif',s.effort_relatif]].filter(i=>i[1]!=null&&i[1]!=='–').map(([l,v])=>`<div><div class="l">${l}</div><div class="v">${esc(v)}</div></div>`).join('')}</div>
  ${s.description?`<h3>Description Strava (consigne du jour, ressenti)</h3><div class="pre">${esc(s.description)}</div>`:''}</div>`; }
// séance type du catalogue (variante ou séance sans structure) à laquelle appartient une séance prévue
function catItemOf(evId, data=S.data){
  for(const f of (data.catalogue.familles||[])){
    const v=f.variantes.find(v=>v.occurrences.some(o=>o.id===evId)); if(v) return {fam:f, item:v, kind:'v', n:v.occurrences.length};
    const s=(f.sans_structure||[]).find(o=>sansOcc(o).some(x=>x.id===evId)); if(s) return {fam:f, item:s, kind:'s', n:sansOcc(s).length};
  }
  return null;
}
function famEditor(p){
  const c=catItemOf(p.id); if(!c) return p.famille?`<span class="tag">${esc(famName(p.famille))}</span>`:'';
  const f0=c.item.famille_origine;
  return `<span class="row" style="gap:6px"><select class="famsel" data-evfam="${esc(c.item.id)}" data-tip="Type de séance (catégorie du catalogue)${c.n>1?' — s\'applique aux '+c.n+' séances de ce type':''}">${famOptions(S.data).map(([id,n])=>`<option value="${esc(id)}" ${id===c.fam.id?'selected':''}>${esc(n)}</option>`).join('')}</select>${c.kind==='v'?`<a class="tag" href="#/catalogue/${encodeURIComponent(c.fam.id)}" data-tip="Voir dans le catalogue">${esc(c.item.id)}</a>`:''}${c.n>1?`<span class="small muted">${c.n} séances de ce type</span>`:''}${f0?`<span class="moved" data-tip="Catégorie d'origine : ${esc(FAM_NOMS[f0]||f0)}">modifié</span><button class="btn" style="padding:2px 8px;font-size:12px" data-evfamreset="${esc(c.item.id)}" data-orig="${esc(f0)}">Remettre</button>`:''}</span>`;
}
const lienObjectif=(id,sp)=>`<div class="row small" style="margin-top:8px"><span class="chip"><span class="dot" style="background:${sportCol(sp)}"></span>${esc(sp||'Sport non renseigné')}</span><a href="#/objectifs" data-objopen="s|${esc(id)}">Objectif créé dans l'application : modifier ou saisir le résultat →</a></div>`;
function plannedCard(p){
  const pr=p.prevu||{}; const coh=coherence(pr,p.sport);
  return `<div class="card"><div class="row"><h3 style="margin:0">Prévu</h3><span class="tag">${esc(TYPE_LBL[p.type])}</span>${coachChip(coachOf(p))}</div>
    ${isPlan(p)&&p.type==='seance_prevue'||catItemOf(p.id)?`<div class="row small" style="margin-top:10px"><span class="muted">Type de séance</span>${famEditor(p)}</div>`:''}
    ${p.saisie?lienObjectif(p.id,p.sport):`<div class="row small" style="margin-top:8px"><span class="muted">Sport</span><span class="dot" style="background:${sportCol(p.sport)}"></span>${sportSelect(`data-evsport="${esc(p.id)}" data-tip="Sport de cette séance prévue"`, p.sport, p.sport_origine, sportList(S.data))}${p.sport_origine!==undefined?`<button class="btn" style="padding:2px 8px;font-size:12px" data-evsportreset="${esc(p.id)}" data-orig="${esc(p.sport_origine||'')}">Remettre</button>`:''}</div>`}
    ${p.recurrence?`<p class="small muted" style="margin:8px 0 0">↻ ${esc(p.recurrence)}</p>`:''}${planInfo(p)}${p.objectif?`<p class="small">🎯 ${esc(Object.entries(p.objectif).map(([k,v])=>k.replace(/_/g,' ')+' : '+v).join(' · '))}</p>`:''}<div class="metrics" style="margin:12px 0">${[['Type d\'objectif',p.competition&&p.competition.type_objectif],['Lieu',p.competition&&p.competition.lieu],['Épreuve',p.competition&&p.competition.epreuve],['Durée',(()=>{ const t=planTotals(pr); return t.dur? tl(t.dur,t.durTilde,hms) : pr.duree; })()],['Distance',(()=>{ const t=planTotals(pr); return t.km? tl(t.km,t.kmTilde,v=>nf(v,1)+' km') : null; })()],['D+',pr.denivele_pos_m!=null?nf(pr.denivele_pos_m)+' m':null]].filter(i=>i[1]&&i[1]!=='-').map(([l,v])=>`<div><div class="l">${l}</div><div class="v">${esc(v)}</div></div>`).join('')}</div>
    ${coh.length?`<p class="small warn">⚠ Incohérence : ${coh.map(esc).join(' ; ')}</p>`:''}${(()=>{ const t=planTotals(pr); return (t.durTilde||t.kmTilde)?'<p class="small muted" style="margin-top:-6px">~ : estimé d\'après les allures prévues (paramètres de la saison, allure à plat).</p>':''; })()}
    ${pr.structure&&pr.structure.length? profileSVG(pr.structure)+'<div style="height:10px"></div>'+renderStruct(pr.structure)+feuilleBlock(pr.structure_feuille) : ''}
    ${p.type==='seance_prevue'&&pr.structure&&pr.structure.length?`<div class="row" style="margin-top:10px"><a class="btn" href="#/dupliquer/${encodeURIComponent(p.id)}" data-tip="Copier cette séance vers une date et une période : allures, durée et distance recalculées">⧉ Dupliquer vers une période</a></div>`:''}
    ${cleanComment(pr.commentaire_coach)?`<h3 style="margin-top:14px">${p.saisie?'Commentaire':p.source==='feuille'?'Consigne (feuille)':'Consignes du coach'}</h3><div class="pre">${esc(cleanComment(pr.commentaire_coach))}</div>`:''}
    ${pr.temps_par_zone_s?`<h3 style="margin-top:14px">Temps prévu par zone</h3>${zonesBlock(pr.temps_par_zone_s)}`:''}
    <p class="small muted" style="margin-bottom:0">Allures affichées selon les paramètres ${paramsModified()?'<b>modifiés</b>':annee()} — <a href="#/allures">modifier</a></p></div>`;
}
function realCard(r, hasPlan){
  const x=r.realise||{}; const rs=r.ressentis||{};
  return `<div class="card"><div class="row"><h3 style="margin:0">Réalisé</h3>${r.source==='strava'?'<span class="tag">Source Strava</span>':''}${r.heure?`<span class="tag">${esc(r.moment||'')} ${esc(r.heure)}</span>`:''}</div>
    ${r.saisie?lienObjectif(r.prevu_id,r.sport):`<div class="row small" style="margin-top:10px"><span class="muted">Sport</span><span class="dot" style="background:${sportCol(r.sport)}"></span>${sportSelect(`data-evsport="${esc(r.id)}" data-tip="Sport de cette activité"`, r.sport, r.sport_origine, sportList(S.data))}${r.sport_origine!==undefined?`<button class="btn" style="padding:2px 8px;font-size:12px" data-evsportreset="${esc(r.id)}" data-orig="${esc(r.sport_origine||'')}">Remettre</button>`:''}</div>`}
    <div style="margin:12px 0">${metricsGrid(x)}</div>
    ${r.competition?`<div class="metrics" style="margin-bottom:12px">${Object.entries(r.competition).map(([k,v])=>`<div><div class="l">${esc(k.replace('_',' '))}</div><div class="v">${esc(v)}</div></div>`).join('')}</div>`:''}
    <div class="metrics" style="margin-bottom:12px"><div><div class="l">RPE</div><div class="v">${rs.rpe!=null&&rs.rpe!==''?esc(rs.rpe)+' / 10':'–'}</div></div>${(rs.reponses||[]).filter(q=>q.question!=="Perception de l'effort").map(q=>`<div><div class="l">${esc(q.question)}</div><div class="v">${esc(q.valeur??'–')}${q.type==='echelle'&&q.max?' / '+esc(q.max):''}</div></div>`).join('')}</div>
    ${rs.commentaire&&cleanComment(rs.commentaire.texte)&&!(hasPlan&&!estMoi(rs.commentaire.auteur||''))?`<h3>Commentaire (${esc(rs.commentaire.auteur)})</h3><div class="pre">${esc(cleanComment(rs.commentaire.texte))}</div>`:''}
    ${x.temps_par_zone_s?`<h3 style="margin-top:14px">Temps par zone</h3>${zonesBlock(x.temps_par_zone_s)}`:''}
    ${r.prevu_affiche&&(r.prevu_affiche.duree||r.prevu_affiche.distance)?`<p class="small muted">Prévu affiché par Nolio : ${esc([r.prevu_affiche.duree,r.prevu_affiche.distance,r.prevu_affiche.denivele_pos].filter(Boolean).join(' · '))}</p>`:''}</div>`;
}
const famName=id=>((S.data.catalogue.familles||[]).find(f=>f.id===id)||{}).nom||id||'';
const COACH_COL=['#7b1fa2','#00897b','#ef6c00','#3949ab'];
// un message est « le mien » s'il porte mon prénom ; en ouverture locale, s'il ne vient pas d'un coach
function estMoi(auteur){ const p=MOI&&MOI.prenom; return p? norm(auteur).includes(norm(p)) : !coachList().includes(auteur); }
function coachList(){ return (S.data.coachs||[]).map(c=>c.nom); }
function coachOf(e){ if(!e) return null; if(e.coach) return e.coach; if(e.type!=='seance_prevue') return null; const c=(S.data.coachs||[]).find(c=>e.date>=c.debut&&e.date<=c.fin); return c?c.nom:null; }
function coachChip(n){ if(!n) return ''; const i=Math.max(0,coachList().indexOf(n)); return `<span class="chip" data-tip="Séance programmée par le coach ${esc(n)}"><span class="dot" style="background:${COACH_COL[i%COACH_COL.length]}"></span>Coach ${esc(n)}</span>`; }
const DATE_RE=/^\d{1,2} \S+ \d{4}( \d{1,2}:\d{2})?$/;
function cleanComment(t){ if(!t) return t; const L=String(t).split('\n'); for(let i=0;i<L.length;i++){ if(DATE_RE.test((L[i+1]||'').trim()) && L[i].trim().length<40){ return L.slice(0,i).join('\n').trim()||null; } if(DATE_RE.test(L[i].trim())) return L.slice(0,i).join('\n').trim()||null; } return t; }
function vEvent(main,id){
  const e=S.byId.get(id); const plan=e&&(isPlan(e)? e : (e.prevu_id? S.byId.get(e.prevu_id) : null));
  const keep=S.params; S.params=viewParams(plan||e, keep);
  try{ vEvent0(main,id); } finally { S.params=keep; S._ownView=true; }
  if(e&&(plan&&plan.prevu&&plan.prevu.structure&&plan.prevu.structure.length)){ const card=main.querySelector('.pair')||main.querySelector('.card'); if(card){ card.insertAdjacentHTML('beforebegin', paceViewSelect(plan)); bindPaceView(main, ()=>vEvent(main,id)); } }
}
function vEvent0(main,id){
  const e=S.byId.get(id); if(!e){ main.innerHTML='<p>Événement introuvable.</p>'; return; }
  const plan = isPlan(e)? e : (e.prevu_id? S.byId.get(e.prevu_id):null);
  const real = isReal(e)? e : (e.realise_id? S.byId.get(e.realise_id):null);
  // navigation chronologique sur les séances
  const seq=S.data.calendrier.evenements.filter(x=>x.type===e.type);
  const i=seq.indexOf(e); const prev=seq[i-1], next=seq[i+1];
  const ph=(S.data.phases||[]).find(p=>p.id===e.phase);
  let body='';
  if(plan||real){
    body = plan&&real ? `<div class="pair">${plannedCard(plan)}${realCard(real,true)}</div>` : (plan?plannedCard(plan):realCard(real));
    if(plan&&real&&plan.prevu&&real.realise){ const p=plan.prevu, r=real.realise; const d=(a,b,f)=>a&&b?`${f(b)} vs ${f(a)} (${b>=a?'+':''}${nf((b-a)/a*100)} %)`:'–'; body=`<div class="card"><h3>Écart prévu / réalisé</h3><div class="metrics"><div><div class="l">Durée</div><div class="v">${d(p.duree_s,r.duree_s,hms)}</div></div><div><div class="l">Distance</div><div class="v">${d(p.distance_km,r.distance_km,v=>nf(v,1)+' km')}</div></div><div><div class="l">D+</div><div class="v">${d(p.denivele_pos_m,r.denivele_pos_m,v=>nf(v)+' m')}</div></div></div></div>`+body; }
    if(real&&real.composantes) body+=`<div class="card"><h3>Épreuves enchaînées</h3><table class="t"><tr><th>Partie</th><th>Départ</th><th>Distance</th><th>Temps</th><th>Allure</th><th></th></tr>${real.composantes.map(c=>`<tr><td><span class="chip"><span class="dot" style="background:${sportCol(c.sport)}"></span>${esc(c.nom)}</span></td><td class="mono">${esc((c.debut||'').slice(11))}</td><td class="mono">${c.distance_km?nf(c.distance_km,2)+' km':'–'}</td><td class="mono">${hms(c.duree_s)}</td><td class="mono">${esc(c.allure_moy||'–')}</td><td>${c.url?`<a href="${esc(c.url)}" target="_blank" rel="noopener">Strava ↗</a>`:''}</td></tr>`).join('')}</table></div>`;
    if(plan&&plan.itineraire) body+=routeCard(plan, real);
    if(real&&real.strava) body+=stravaCard(real.strava);
    if(real&&real.note_import) body+=`<p class="small muted">ℹ ${esc(real.note_import)}</p>`;
    if(real) body+=lapsBlock(real.realise&&real.realise.tours);
    body+=threadsBlock([...(plan&&plan.echanges||[]),...(real&&real.echanges||[])]);
    if(real&&real.type==='competition_realisee'){ const q=postRaceQuiz(real.date); if(q) body+=responsesBlock(q.reponses,'Questionnaire post-course du '+fdate(q.date,{day:'numeric',month:'long'})); }
  } else if(e.type==='metriques_quotidiennes'){
    body=`<div class="card"><h3>Métriques du jour</h3><div class="metrics">${Object.entries(e.metriques||{}).map(([k,v])=>`<div><div class="l">${esc(k)}</div><div class="v">${esc(v&&v.valeur?v.valeur:v)}</div>${v&&v.detail?`<div class="small muted">${v.detail.map(esc).join('<br>')}</div>`:''}</div>`).join('')}</div></div>`+responsesBlock(e.reponses);
  } else if(e.type==='questionnaire_reponse'){
    body=responsesBlock(e.reponses,'Réponses');
  } else if(e.type==='questionnaire_prevu'){
    const rep=S.data.calendrier.evenements.find(x=>x.type==='questionnaire_reponse'&&x.date===e.date&&x.titre===e.titre);
    body=`<div class="card"><p>Questionnaire envoyé par le coach (${(e.reponses||[]).length} questions).</p>${rep?`<p><a href="#/evt/${encodeURIComponent(rep.id)}">Voir les réponses →</a></p>`:'<p class="muted">Pas de réponse enregistrée.</p>'}<details><summary>Questions</summary><ul>${(e.reponses||[]).map(q=>`<li>${esc(q.question)}</li>`).join('')}</ul></details></div>`;
  } else {
    body=`<div class="card"><h3>${esc(TYPE_LBL[e.type]||e.type)}${e.note_type?` <span class="tag">${esc(e.note_type)}</span>`:''}</h3><div class="pre">${esc(e.texte||'—')}</div></div>`+threadsBlock(e.echanges);
  }
  main.innerHTML=`<div class="top"><div><div class="hint"><a href="#/calendrier" data-mois="${esc(e.date.slice(0,7))}">← Calendrier</a> · ${esc(fdate(e.date))} · semaine ${esc(e.semaine)}${ph?` · <span style="color:${ph.couleur}">${esc(ph.nom)}</span>`:''}</div><h2>${esc(e.titre)}</h2>${e.planifiee?`<div class="small" style="margin-top:4px"><span class="moved">⧉ Séance planifiée</span> <span class="muted">dupliquée de « ${esc(e.origine&&e.origine.titre||'')} » (${esc(e.origine?fdate(e.origine.date,{day:'numeric',month:'short',year:'numeric'}):'')}${e.origine&&e.origine.coach?', coach '+esc(e.origine.coach):''})</span> <button class="btn" id="pldel1" style="padding:1px 8px;font-size:12px">Supprimer</button></div>${(e.prevu.adaptation||[]).length?`<div class="small warn">${e.prevu.adaptation.map(esc).join('<br>')}</div>`:''}`:''}${(plan||e).titre_origine?`<div class="small muted" data-tip="Titre de la feuille Excel ; les allures en dur sont remplacées par la cible (AM ± s ou zone)">Titre d'origine (feuille) : ${esc((plan||e).titre_origine)}</div>`:''}${coachOf(plan||e)?`<div style="margin-top:6px">${coachChip(coachOf(plan||e))}</div>`:''}</div>
    <div class="row">${prev?`<a class="btn" href="#/evt/${encodeURIComponent(prev.id)}">‹ ${esc(fdate(prev.date,{day:'numeric',month:'short'}))}</a>`:''}${next?`<a class="btn" href="#/evt/${encodeURIComponent(next.id)}">${esc(fdate(next.date,{day:'numeric',month:'short'}))} ›</a>`:''}</div></div>${body}`;
  const cur={data:S.data, saison:S.saison||{annee:annee()}};
  const pd=main.querySelector('#pldel1'); if(pd) pd.onclick=()=>{ if(!confirm('Supprimer cette séance planifiée ?')) return; deletePlan(e.id); S.pendingHash='#/planification'; load(S.data,S.file); };
  main.querySelectorAll('[data-go-saison]').forEach(x=>x.onclick=ev=>{ ev.preventDefault(); changeSaison(x.dataset.goSaison, '#/evt/'+encodeURIComponent(x.dataset.goId)); });
  main.querySelectorAll('[data-evsport]').forEach(sl=>sl.onchange=()=>{ setSport(cur,'E:'+sl.dataset.evsport, sl.value); S._search=null; if(S.allData&&S.saison) delete S.allData[S.saison.annee]; load(S.data,S.file); });
  main.querySelectorAll('[data-evsportreset]').forEach(b=>b.onclick=()=>{ setSport(cur,'E:'+b.dataset.evsportreset, null, true); reloadSeason(cur); });
  main.querySelectorAll('[data-evfam]').forEach(sl=>sl.onchange=()=>{ setFam(cur, sl.dataset.evfam, sl.value); S._search=null; if(S.allData&&S.saison) delete S.allData[S.saison.annee]; load(S.data,S.file); });
  main.querySelectorAll('[data-evfamreset]').forEach(b=>b.onclick=()=>{ setFam(cur, b.dataset.evfamreset, b.dataset.orig); S._search=null; load(S.data,S.file); });
}
function postRaceQuiz(date){
  const lim=new Date(date+'T12:00:00'); lim.setDate(lim.getDate()+5); const L=ymd(lim);
  return S.data.calendrier.evenements.find(x=>x.type==='questionnaire_reponse'&&/post/i.test(x.titre)&&x.date>=date&&x.date<=L);
}

/* ===================== Vue : Catalogue ===================== */
/* ===================== Vue : Itinéraires ===================== */
function vRoutes(main, sel){
  if(!S.routes){ main.innerHTML='<p class="muted">Chargement des itinéraires…</p>'; loadRoutes().then(()=>vRoutes(main,sel)); return; }
  const R=(S.routes.itineraires||[]); const cible=Number(S.rtKm)||0; const q=S.rtQ||'';
  const dist=r=>r.distance_km??r.distance_estimee_km??null;
  const sp=S.rtSport??''; const plan=false;
  const SPF={'':()=>true, pied:r=>['Course à pied','Trail'].includes(r.sport), 'Course à pied':r=>r.sport==='Course à pied', Trail:r=>r.sport==='Trail', 'Randonnée':r=>r.sport==='Randonnée', velo:r=>r.sport==='Vélo / autre'};
  let list=R.filter(r=>(SPF[sp]||SPF[''])(r)&&(!plan||(r.utilisations||[]).length)&&(!q||norm(r.nom+' '+(r.lieu||'')).includes(norm(q))));
  if(cible) list=list.slice().sort((a,b)=>Math.abs((dist(a)??1e9)-cible)-Math.abs((dist(b)??1e9)-cible)); else list=list.slice().sort((a,b)=>(dist(a)??1e9)-(dist(b)??1e9));
  const close=r=>cible&&dist(r)!=null&&Math.abs(dist(r)-cible)<=Math.max(1,cible*0.1);
  const use=u=>{ const same=S.saison&&String(S.saison.annee)===String(u.saison); return `<a class="tag" href="#/evt/${encodeURIComponent(u.id)}" ${same?'':`data-go-saison="${esc(u.saison)}" data-go-id="${esc(u.id)}"`} data-tip="${esc(u.titre||'')}${u.realise?'<br>Réalisé : '+esc(nf(u.realise.distance_km,1))+' km'+(u.realise.denivele_pos_m!=null?' · '+esc(u.realise.denivele_pos_m)+' m D+':''):''}">${esc(fdate(u.date,{day:'numeric',month:'short',year:'numeric'}))}${u.realise?' ✓':''}</a>`; };
  main.innerHTML=`<div class="top"><div><h2>Itinéraires</h2><div class="hint">Parcours utilisés dans les plans (liens de la feuille) — pour choisir un parcours adapté à la distance d'une séance</div></div>
    <div class="row"><label class="small muted">Distance de la séance</label><input type="number" id="rtkm" min="0" step="0.5" placeholder="km" value="${cible||''}" style="width:90px"><input type="search" id="rtq" placeholder="Filtrer…" value="${esc(q)}"></div></div>
    <div class="row" style="margin:-4px 0 12px"><div class="seg" id="rtsp">${[['','Tous'],['Course à pied','Course à pied'],['Trail','Trail']].map(([v,l])=>`<button data-v="${esc(v)}" class="${sp===v?'on':''}">${l} <span class="muted">${R.filter(SPF[v]).length}</span></button>`).join('')}</div>
<span class="small muted">${list.length} itinéraire(s)</span></div>
    ${R.length?'':'<p class="muted">Aucun itinéraire : fichier itineraires.js absent.</p>'}
    <div class="card"><table class="cc rt"><colgroup><col><col style="width:86px"><col style="width:74px"><col style="width:80px"><col style="width:100px"><col style="width:34%"></colgroup><tr><th>Itinéraire</th><th>Distance</th><th>D+</th><th>Temps Strava</th><th>Mesuré (moy.)</th><th>Utilisé pour</th></tr>
    ${list.map(r=>`<tr id="rt-${esc(r.id||'')}" class="${close(r)?'open':''} ${sel&&sel===r.id?'open':''}"><td><b>${esc(r.nom)}</b> <a class="tag" href="${esc(r.url)}" target="_blank" rel="noopener">Strava ↗</a><div class="small muted"><span class="dot" style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${sportCol(r.sport==='Vélo / autre'?'Vélo - Route':r.sport)}"></span> ${esc(r.sport||'')}${r.cree_le?' · créé le '+esc(fdate(r.cree_le,{day:'numeric',month:'short',year:'numeric'})):''}${r.difficulte?' · '+esc(r.difficulte):''}${r.surface?' · '+esc(r.surface):''}${r.lieu?' · '+esc(r.lieu):''}</div>${r.note?`<div class="small muted">${esc(r.note)}</div>`:''}</td>
      <td class="mono">${r.distance_km!=null?nf(r.distance_km,1)+' km':r.distance_estimee_km!=null?'~'+nf(r.distance_estimee_km,1)+' km':'–'}</td><td class="mono">${r.denivele_m!=null?nf(r.denivele_m)+' m':r.denivele_mesure_m!=null?'~'+nf(r.denivele_mesure_m)+' m':'–'}</td>
      <td class="mono small">${esc(r.temps_estime||'–')}</td><td class="mono small">${r.mesure_km!=null?nf(r.mesure_km,1)+' km':'–'}${r.allure_moy?`<div class="muted">${esc(r.allure_moy)}</div>`:''}</td>
      <td><div class="row small" style="gap:4px">${(r.utilisations||[]).map(use).join(' ')||'<span class="muted">–</span>'}</div><div class="small muted">${[...new Set((r.utilisations||[]).map(u=>u.titre).filter(Boolean))].slice(0,3).map(esc).join(' · ')}</div></td></tr>`).join('')}</table>
    <p class="small muted" style="margin-top:8px">Seuls les itinéraires liés à une séance dans la feuille Google sont repris. Distance, D+ et temps : fiche Strava de l'itinéraire ; ~ = estimé quand l'itinéraire n'a pas pu être lu. « Mesuré » : moyenne des sorties réalisées sur ce parcours. « Utilisé pour » : séances des plans qui renvoient à cet itinéraire.${cible?' Surlignés : à ±10 % de la distance demandée.':''}</p></div>`;
  $('#rtkm').oninput=e=>{ S.rtKm=e.target.value; const pos=e.target.selectionStart; vRoutes(main,sel); const n=$('#rtkm'); n.focus(); };
  main.querySelectorAll('#rtsp button').forEach(b=>b.onclick=()=>{ S.rtSport=b.dataset.v; vRoutes(main,sel); });
  $('#rtq').oninput=e=>{ S.rtQ=e.target.value; const pos=e.target.selectionStart; vRoutes(main,sel); const n=$('#rtq'); n.focus(); n.setSelectionRange(pos,pos); };
  main.querySelectorAll('[data-go-saison]').forEach(a=>a.onclick=ev=>{ ev.preventDefault(); changeSaison(a.dataset.goSaison, '#/evt/'+encodeURIComponent(a.dataset.goId)); });
  if(sel){ const tr=document.getElementById('rt-'+sel); if(tr) tr.scrollIntoView({block:'center'}); }
}
/* ===================== Vue : Catalogue (une ligne par séance type) ===================== */
/* Déclinaisons : même séance (même catégorie, sport, structure — répétitions, durées, distances, intensités —, consignes d'étape
   et précision entre parenthèses du titre) programmée dans plusieurs préparations / par plusieurs coachs, avec des cibles différentes */
function shapeKey(st){ return (st||[]).map(n=>{ if(n.type==='repetition') return `R${n.repetitions||('t'+n.duree_totale_s)}(${shapeKey(n.etapes)})`;
  if(n.type==='exercice') return `X${n.exercise_id||n.nom}:${(n.series||[]).length}`; if(n.type==='superset') return `S${n.series}[${(n.exercices||[]).map(x=>x.exercise_id||x.nom).join(',')}]`;
  return (n.duree_s?'d'+n.duree_s : n.distance_m?'m'+n.distance_m : n.fin_au_tour?'lap':'?')+(n.intensite||'-').slice(0,3); }).join(' '); }
function stepNotes(st){ return (st||[]).map(n=>n.type==='repetition'? stepNotes(n.etapes) : norm(n.commentaire||'')).join('|'); }
function parenOf(t){ const m=String(t||'').match(/\(([^)]*)\)?/); return m? norm(m[1]) : ''; }
function declKey(fid,r){ return r.k==='v'? ['V',fid,r.sport||'',shapeKey(r.item.structure),stepNotes(r.item.structure),parenOf(r.item.nom)].join('§') : ['S',fid,norm(r.item.titre_origine||r.nom)].join('§'); }
function groupDecl(fid,rows){ const m=new Map(); rows.forEach(r=>{ const k=declKey(fid,r); (m.get(k)||m.set(k,[]).get(k)).push(r); });
  return [...m.entries()].map(([k,D])=>{ if(D.length===1) return D[0];
    D.sort((a,b)=>String(b.st.saison.annee).localeCompare(String(a.st.saison.annee))||(b.occ[b.occ.length-1].date||'').localeCompare(a.occ[a.occ.length-1].date||''));
    const L=D[0]; return {...L, key:'G|'+k, decl:D, nOcc:D.reduce((a,d)=>a+d.occ.length,0), _t:null}; }); }
const nOcc=r=>r.nOcc||r.occ.length;
function vCatalogue2(main,famSel){
  if(S.catAll){
    const need=SAISONS.filter(sa=>!(S.allData&&S.allData[sa.annee]));
    if(need.length && !S._catLoading){ S._catLoading=true; main.innerHTML='<p class="muted">Chargement des saisons…</p>'; Promise.all(need.map(loadSeasonData)).then(()=>{ S._catLoading=false; vCatalogue2(main,famSel); }); return; }
  }
  const cur={data:S.data, byId:S.byId, params:S.params, saison:S.saison||{annee:annee()}};
  const sets = S.catAll ? SAISONS.map(sa=> String(sa.annee)===String(cur.saison.annee)? cur : (S.allData||{})[sa.annee]).filter(Boolean) : [cur];
  const q=S.cc2Q||''; const co=S.catCoach||''; const open=S.cc2Open||'';
  const fold=new Set(store.get('nolio_cat2_fold')||[]);
  const coaches=[...new Set(sets.flatMap(st=>(st.data.coachs||[]).map(c=>c.nom)))];
  const coachOcc=(o,st)=>o.coach||coachOf(st.byId.get(o.id));
  // lignes : variantes + séances sans structure, regroupées par famille
  const famMap=new Map();
  for(const st of sets){ for(const f of (st.data.catalogue.familles||[])){ const F=famMap.get(f.id)||{id:f.id, nom:f.nom, rows:[]}; famMap.set(f.id,F);
    f.variantes.forEach(v=>{ const occ=v.occurrences.filter(o=>!co||coachOcc(o,st)===co); if(co&&!occ.length) return; F.rows.push({k:'v', id:v.id, key:st.saison.annee+'|'+v.id, nom:v.nom, item:v, st, occ, sport:v.sport}); });
    (f.sans_structure||[]).forEach(o=>{ const occ=sansOcc(o).filter(x=>!co||coachOcc(x,st)===co); if(!occ.length) return; const e=st.byId.get(occ[0].id); F.rows.push({k:'s', id:o.id, key:st.saison.annee+'|'+o.id, nom:o.titre, item:o, st, occ, sport:e&&e.sport}); }); } }
  const cs=S.catStruct||'';
  const match=r=>(cs!=='avec'||r.k==='v')&&(cs!=='sans'||r.k==='s')&&(!q||norm(r.nom+' '+r.id+' '+(r.item.nom_origine||r.item.titre_origine||'')+' '+((r.item.titres_utilises)||[]).join(' ')).includes(norm(q)));
  const dec=S.catDecl!==false;
  const fams=[...famMap.values()].filter(f=>f.id!=='competition').map(f=>({...f, rows:(dec? groupDecl(f.id,f.rows) : f.rows).filter(r=>(r.decl||[r]).some(match)).sort((a,b)=>String(b.st.saison.annee).localeCompare(String(a.st.saison.annee))||nOcc(b)-nOcc(a)||a.nom.localeCompare(b.nom))})).filter(f=>f.rows.length).sort(famSort);
  const allFams=fams; const sel=famSel&&allFams.some(f=>f.id===famSel)? famSel : '';
  const shown=sel? allFams.filter(f=>f.id===sel) : allFams;
  const withParams=(st,fn)=>{ const keep=S.params; S.params=st.params||keep; try{ return fn(); } finally { S.params=keep; } };
  const withParamsR=(r,fn)=>{ const keep=S.params; const e0=r.st.byId.get(r.occ[r.occ.length-1].id); S.params=viewParams(e0, r.st.params||keep); try{ return fn(); } finally { S.params=keep; S._ownView=true; } };
  const dupLink=(o,st)=>{ const same=st===cur; return `<a class="btn" style="padding:2px 8px;font-size:12px" href="#/dupliquer/${encodeURIComponent(o.id)}" ${same?'':`data-dup-saison="${st.saison.annee}" data-dup-id="${esc(o.id)}"`} data-tip="Dupliquer vers une date et une période (allures recalculées)">⧉ Dupliquer</a>`; };
  const evLink=(o,st)=>{ const same=st===cur; const e=st.byId.get(o.id); return `<a class="tag" href="#/evt/${encodeURIComponent(o.id)}" ${same?'':`data-go-saison="${st.saison.annee}" data-go-id="${esc(o.id)}"`}>${esc(fdate(o.date,{day:'numeric',month:'short',year:S.catAll?'numeric':undefined}))}${e&&e.realise_id?' ✓':''}</a>`; };
  const tot=r=>{ if(r._t) return r._t; const e0=r.st.byId.get(r.occ[0].id); const pr=(e0&&e0.prevu)||{}; const t= r.k==='v'? planTotals({...pr, structure:r.item.structure, duree_s:r.item.duree_s||pr.duree_s, distance_km:yk(r.item,'distance_km_estimee_')||pr.distance_km}) : planTotals(pr); return r._t=t; };
  const durTxt=r=>withParamsR(r,()=>{ const t=tot(r); return tl(t.dur,t.durTilde,hms); });
  const kmTxt=r=>withParamsR(r,()=>{ const t=tot(r); return tl(t.km,t.kmTilde,v=>nf(v,1)); });
  const coachsOf=r=>[...new Set(r.occ.map(o=>coachOcc(o,r.st)).filter(Boolean))];
  const opts=st=>famOptions(st.data);
  const cols=S.catAll?8:7;
  const detail=r=>withParamsR(r,()=>{ const it=r.item; const f0=it.famille_origine;
    const famNow=(r.st.data.catalogue.familles.find(f=>f.variantes.includes(it)||(f.sans_structure||[]).includes(it))||{}).id;
    return `<tr class="det"><td colspan="${cols}">
      <div class="row" style="margin-bottom:8px"><label class="small muted">Sport</label><span class="dot" style="background:${sportCol(r.sport)}"></span>${sportSelect(`data-setsport="${esc(r.key)}" data-tip="S'applique aux ${r.occ.length} séance(s) prévue(s) de ce type"`, r.sport, it.sport_origine, sportList(r.st.data))}${it.sport_origine!==undefined?`<button class="btn" data-resetsport="${esc(r.key)}" data-orig="${esc(it.sport_origine||'')}">Remettre</button>`:''}</div>
      <div class="row" style="margin-bottom:10px"><label class="small muted">Catégorie</label><select data-setfam="${esc(r.key)}">${opts(r.st).map(([id,n])=>`<option value="${esc(id)}" ${id===famNow?'selected':''}>${esc(n)}</option>`).join('')}</select>
        ${f0?`<span class="moved">modifiée · d'origine : ${esc(FAM_NOMS[f0]||f0)}</span><button class="btn" data-resetfam="${esc(r.key)}" data-orig="${esc(f0)}">Remettre</button>`:''}
        <span class="spacer"></span>${r.k==='v'?`<span class="tag">${esc(r.id)}</span>`:''}${coachsOf(r).map(coachChip).join('')}</div>
      ${(()=>{ const t=tot(r); const w=r.k==='v'?coherence({...((r.st.byId.get(r.occ[0].id)||{}).prevu||{}), structure:it.structure}, r.sport):[]; return `<p class="small" style="margin:0 0 8px">Durée <b class="mono">${tl(t.dur,t.durTilde,hms)}</b> · distance <b class="mono">${tl(t.km,t.kmTilde,v=>nf(v,1)+' km')}</b>${(t.durTilde||t.kmTilde)?' <span class="muted">(~ estimé d\'après les allures prévues)</span>':''}${w.length?` <span class="warn">⚠ ${w.map(esc).join(' ; ')}</span>`:''}</p>`; })()}
      ${it.nom_origine||it.titre_origine?`<div class="small muted" style="margin-bottom:6px">Titre d'origine (feuille) : ${esc(it.nom_origine||it.titre_origine)}</div>`:''}
      ${r.k==='v'?`${it.titres_utilises&&it.titres_utilises.filter(t=>t!==it.nom&&t!==it.nom_origine).length?`<div class="small muted" style="margin-bottom:8px">Aussi nommée : ${it.titres_utilises.filter(t=>t!==it.nom&&t!==it.nom_origine).map(esc).join(' · ')}</div>`:''}
        <div style="margin-bottom:8px">${profileSVG(it.structure,48)}</div>${renderStruct(it.structure)}${feuilleBlock(it.structure_feuille)}`
        : `<p class="small muted">Séance sans structure détaillée${r.occ.length>1?' — '+r.occ.length+' séances de même titre regroupées':''}.</p>${it.titres_utilises&&it.titres_utilises.length>1?`<div class="small muted">Aussi nommée : ${it.titres_utilises.slice(1).map(esc).join(' · ')}</div>`:''}${(()=>{ const C=it.consignes|| (()=>{ const e=r.st.byId.get(r.occ[0].id); const c=e&&e.prevu&&e.prevu.commentaire_coach; return c?[c]:[]; })(); return C.map(c=>`<div class="pre small" style="margin-top:6px">${esc(cleanComment(c))}</div>`).join(''); })()}`}
      <div class="row small" style="margin-top:10px"><span class="muted">${r.occ.length} séance(s) :</span>${r.occ.map(o=>evLink(o,r.st)).join(' ')}<span class="spacer"></span>${r.k==='v'?dupLink(r.occ[r.occ.length-1],r.st):''}</div></td></tr>`; });
  const declBlock=d=>withParamsR(d,()=>{ const it=d.item; const t=tot(d); const eL=d.st.byId.get(d.occ[d.occ.length-1].id); const p=periodOfEvent(eL); const pv=S.params.__periode;
    return `<div class="decl"><div class="row" style="gap:6px"><span class="tag">${esc(d.st.saison.annee)}</span>${coachsOf(d).map(coachChip).join('')}${p?`<span class="small muted">${esc(p.nom)}</span>`:''}<span class="spacer"></span>${d.k==='v'?`<span class="tag">${esc(d.id)}</span>`:''}</div>
      <div style="margin:6px 0 2px"><b>${esc(d.nom)}</b></div>${it.nom_origine||it.titre_origine?`<div class="small muted">Titre d'origine (feuille) : ${esc(it.nom_origine||it.titre_origine)}</div>`:''}
      <p class="small" style="margin:4px 0 8px">Durée <b class="mono">${tl(t.dur,t.durTilde,hms)}</b> · distance <b class="mono">${tl(t.km,t.kmTilde,v=>nf(v,1)+' km')}</b>${pv?` <span class="muted">· allures ${esc(pv.nom.replace(/^Préparation /,''))} (VMA ${nf(pv.vma_kmh,1)}${pv.am_allure?' · AM '+esc(pv.am_allure):''})</span>`:''}</p>
      ${d.k==='v'? `<div style="margin-bottom:8px">${profileSVG(it.structure,40)}</div>${renderStruct(it.structure)}${feuilleBlock(it.structure_feuille)}` : '<p class="small muted">Séance sans structure détaillée.</p>'}
      <div class="row small" style="margin-top:8px"><span class="muted">${d.occ.length} séance(s) :</span>${d.occ.map(o=>evLink(o,d.st)).join(' ')}<span class="spacer"></span>${d.k==='v'?dupLink(d.occ[d.occ.length-1],d.st):''}</div></div>`; });
  const detailG=r=>{ const D=r.decl; const seas=[...new Set(D.map(d=>d.st.saison.annee))]; const coachs=[...new Set(D.flatMap(coachsOf))];
    const famNow=r.st.data.catalogue.familles.find(f=>f.variantes.includes(r.item)||(f.sans_structure||[]).includes(r.item))||{};
    return `<tr class="det"><td colspan="${cols}">
      <div class="row" style="margin-bottom:8px"><label class="small muted">Sport</label><span class="dot" style="background:${sportCol(r.sport)}"></span>${sportSelect(`data-setsportg="${esc(r.key)}" data-tip="S'applique aux ${D.length} déclinaisons (${nOcc(r)} séances prévues)"`, r.sport, undefined, sportList(r.st.data))}
        <label class="small muted" style="margin-left:14px">Catégorie</label><select data-setfamg="${esc(r.key)}" data-tip="S'applique aux ${D.length} déclinaisons">${opts(r.st).map(([id,n])=>`<option value="${esc(id)}" ${id===famNow.id?'selected':''}>${esc(n)}</option>`).join('')}</select>
        <span class="spacer"></span>${coachs.map(coachChip).join('')}</div>
      <p class="small muted" style="margin:0 0 10px">${D.length} déclinaisons de la même séance (même structure : répétitions, durées, distances) — ${seas.map(esc).join(', ')}. Chacune garde ses cibles et son coach ; le sélecteur « Allures affichées » permet de les comparer avec les mêmes allures (actuelles ou d'une période).</p>
      <div class="decls">${D.map(declBlock).join('')}</div></td></tr>`; };
  const edits=sets.reduce((a,st)=>a+famEditsCount(st.saison.fichier||srcKey()),0);
  main.innerHTML=`<div class="top"><div><h2>Catalogue des séances</h2><div class="hint">Une ligne par séance type ; clic sur une ligne pour le détail (structure, allures, consignes) et pour corriger sa catégorie</div></div>
    <div class="row">${filtreSaisons('csa',S.catAll)}
    <input type="search" id="cq2" placeholder="Filtrer…" value="${esc(q)}"><select id="cf2"><option value="">Toutes les catégories</option>${allFams.map(f=>`<option value="${esc(f.id)}" ${sel===f.id?'selected':''}>${esc(f.nom)}</option>`).join('')}</select>
    ${coaches.length?`<div class="seg" id="cc"><button data-c="" class="${!co?'on':''}">Tous les coachs</button>${coaches.map(c=>`<button data-c="${esc(c)}" class="${co===c?'on':''}">${esc(c)}</button>`).join('')}</div>`:''}
    <div class="seg" id="cdec" data-tip="Regrouper les déclinaisons d'une même séance (préparations, coachs, allures différentes)">${[['1','Déclinaisons regroupées'],['0','Séparées']].map(([v,l])=>`<button data-d="${v}" class="${(dec?'1':'0')===v?'on':''}">${l}</button>`).join('')}</div>
    <div class="seg" id="cst">${[['','Toutes'],['avec','Avec structure'],['sans','Sans structure']].map(([v,l])=>`<button data-s="${v}" class="${cs===v?'on':''}">${l}</button>`).join('')}</div>
    <button class="btn" id="cfoldall">${shown.every(f=>fold.has(f.id))?'Tout déplier':'Tout replier'}</button><button class="btn" id="cexp2">Exporter (JSON)</button></div></div>
    <div style="margin:-4px 0 10px">${paceViewSelect(null)}</div>
    ${edits?`<p class="small"><span class="moved">${edits} catégorie(s) modifiée(s)</span> <span class="muted">— enregistrées ${lieu()} et appliquées partout (calendrier, catalogue, fiches).${MOI?'':' Pour les rendre permanentes : « Paramètres » › « Archive en .js » ou « Archive complète », puis remplacer le fichier de la saison.'}</span></p>`:''}
    ${shown.map(f=>{ const fo=fold.has(f.id) && !sel; const n=f.rows.reduce((a,r)=>a+nOcc(r),0); return `<div class="card fam ${fo?'folded':''}" style="padding-bottom:${fo?14:6}px"><h3><button class="fold" data-fold="${esc(f.id)}" data-tip="${fo?'Déplier':'Replier'} la catégorie">${fo?'▸':'▾'}</button>${S.renFam===f.id?`<input class="renin" id="renin" value="${esc(f.nom)}"><button class="btn" id="renok">OK</button><button class="btn" id="renno">Annuler</button>${famNamesOv()[f.id]?`<button class="btn" id="rendef" data-tip="Nom d'origine : ${esc(FAM_NOMS_DEF[f.id]||'')}">Nom d'origine</button>`:''}`:`${esc(f.nom)}<button class="fold" data-ren="${esc(f.id)}" data-tip="Renommer la catégorie">✎</button>`} <span class="tag">${f.rows.length} séance(s) type</span><span class="small muted">${n} occurrence(s)</span></h3>
      ${fo?'':`<table class="cc ${S.catAll?'all':''}"><colgroup>${S.catAll?'<col class="c-sa">':''}<col class="c-nom"><col class="c-sp"><col class="c-co"><col class="c-du"><col class="c-km"><col class="c-n"><col class="c-pf"></colgroup><tr>${S.catAll?'<th>Saison</th>':''}<th>Séance</th><th>Sport</th><th>Coach</th><th>Durée</th><th>Km</th><th>Fois</th><th>Profil</th></tr>
      ${f.rows.map(r=>withParamsR(r,()=>`<tr class="it ${open===r.key?'open':''}" data-open="${esc(r.key)}">${S.catAll?`<td>${[...new Set((r.decl||[r]).map(d=>d.st.saison.annee))].map(a=>`<span class="tag">${esc(a)}</span>`).join(' ')}</td>`:''}<td><b>${esc(r.nom)}</b> ${r.decl?`<span class="tag decl-t" data-tip="${esc(r.decl.map(d=>d.st.saison.annee+' · '+(coachsOf(d).join(', ')||'?')+' · '+d.nom).join('<br>'))}">${r.decl.length} déclinaisons</span> `:''}${r.item.famille_origine?'<span class="moved">déplacée</span>':''}${r.k==='s'?' <span class="small muted">· sans structure</span>':''}</td><td><span class="chip"><span class="dot" style="background:${sportCol(r.sport)}"></span>${esc(r.sport||'–')}</span></td><td class="small">${esc([...new Set((r.decl||[r]).flatMap(coachsOf))].join(', ')||'–')}</td><td class="mono small">${durTxt(r)}</td><td class="mono small">${kmTxt(r)}</td><td class="mono">${nOcc(r)}</td><td class="pf">${r.k==='v'?profileSVG(r.item.structure,18):''}</td></tr>${open===r.key?(r.decl?detailG(r):detail(r)):''}`)).join('')}</table>`}</div>`; }).join('')}`;
  const rer=()=>vCatalogue2(main,famSel);
  bindPaceView(main, rer);
  const find=key=>{ for(const f of fams) for(const r of f.rows) if(r.key===key) return r; return null; };
  main.querySelectorAll('[data-open]').forEach(tr=>tr.onclick=ev=>{ if(ev.target.closest('a,select,button')) return; S.cc2Open= S.cc2Open===tr.dataset.open? '' : tr.dataset.open; rer(); });
  main.querySelectorAll('[data-setsportg]').forEach(sl=>sl.onchange=()=>{ const r=find(sl.dataset.setsportg); if(!r) return; r.decl.forEach(d=>setSport(d.st,'T:'+d.id, sl.value)); S._search=null; if(r.decl.some(d=>d.st===cur)) load(S.data,S.file); else rer(); });
  main.querySelectorAll('[data-setfamg]').forEach(sl=>sl.onchange=()=>{ const r=find(sl.dataset.setfamg); if(!r) return; r.decl.forEach(d=>setFam(d.st, d.id, sl.value)); S._search=null; if(r.decl.some(d=>d.st===cur)) load(S.data,S.file); else rer(); });
  main.querySelectorAll('[data-setsport]').forEach(sl=>sl.onchange=()=>{ const r=find(sl.dataset.setsport); if(!r) return; setSport(r.st,'T:'+r.id, sl.value); S._search=null; if(r.st===cur) load(S.data,S.file); else rer(); });
  main.querySelectorAll('[data-resetsport]').forEach(b=>b.onclick=()=>{ const r=find(b.dataset.resetsport); if(!r) return; setSport(r.st,'T:'+r.id, null, true); reloadSeason(r.st, rer); });
  main.querySelectorAll('[data-ren]').forEach(b=>b.onclick=ev=>{ ev.stopPropagation(); S.renFam=b.dataset.ren; rer(); const i=$('#renin'); if(i){ i.focus(); i.select(); } });
  if($('#renin')){ const done=v=>{ const id=S.renFam; S.renFam=null; if(v!==null) renameFam(id,v); rer(); };
    $('#renok').onclick=()=>done($('#renin').value); $('#renno').onclick=()=>done(null); if($('#rendef')) $('#rendef').onclick=()=>done('');
    $('#renin').onkeydown=e=>{ if(e.key==='Enter') done(e.target.value); if(e.key==='Escape') done(null); }; }
  main.querySelectorAll('[data-setfam]').forEach(sel=>sel.onchange=()=>{ const r=find(sel.dataset.setfam); if(!r) return; setFam(r.st, r.id, sel.value); S._search=null; if(r.st===cur) load(S.data,S.file); else rer(); });
  main.querySelectorAll('[data-resetfam]').forEach(b=>b.onclick=()=>{ const r=find(b.dataset.resetfam); if(!r) return; setFam(r.st, r.id, b.dataset.orig); S._search=null; if(r.st===cur) load(S.data,S.file); else rer(); });
  main.querySelectorAll('[data-fold]').forEach(b=>b.onclick=()=>{ const id=b.dataset.fold; fold.has(id)?fold.delete(id):fold.add(id); store.set('nolio_cat2_fold',[...fold]); rer(); });
  $('#cfoldall').onclick=()=>{ const all=shown.every(f=>fold.has(f.id)); shown.forEach(f=>all?fold.delete(f.id):fold.add(f.id)); store.set('nolio_cat2_fold',[...fold]); rer(); };
  $('#cf2').onchange=e=>{ location.hash='#/catalogue'+(e.target.value?'/'+encodeURIComponent(e.target.value):''); };
  $('#cexp2').onclick=()=>download(S.catAll?'catalogue_toutes_saisons.json':'catalogue_seances_parametre.json', S.catAll? {genere_le:new Date().toISOString(), saisons: sets.map(st=>withParams(st,()=>({saison:st.saison.annee, parametres:st.data.parametres, familles:(st.data.catalogue.familles||[]).map(f=>({id:f.id,nom:f.nom,variantes:f.variantes.map(v=>({id:v.id,nom:v.nom,sport:v.sport,coachs:v.coachs,duree_s:v.duree_s,structure:v.structure,structure_calculee:resolveStruct(v.structure),nb_occurrences:v.nb_occurrences})),sans_structure:f.sans_structure||[]}))})))} : exportCatalogue());
  $('#cq2').oninput=e=>{ S.cc2Q=e.target.value; const pos=e.target.selectionStart; rer(); const n=$('#cq2'); n.focus(); n.setSelectionRange(pos,pos); };
  main.querySelectorAll('#cc button').forEach(b=>b.onclick=()=>{ S.catCoach=b.dataset.c; rer(); });
  main.querySelectorAll('#cdec button').forEach(b=>b.onclick=()=>{ S.catDecl=b.dataset.d==='1'; store.set('nolio_cat_decl',S.catDecl); rer(); });
  main.querySelectorAll('#cst button').forEach(b=>b.onclick=()=>{ S.catStruct=b.dataset.s; store.set('nolio_cat_struct',S.catStruct); rer(); });
  main.querySelectorAll('#csa button').forEach(b=>b.onclick=()=>{ const a=b.dataset.a; S.catAll=!a; store.set('nolio_cat_all',S.catAll); if(a&&a!==annee()) changeSaison(a,location.hash); else rer(); });
  main.querySelectorAll('[data-go-saison]').forEach(a=>a.onclick=ev=>{ ev.preventDefault(); changeSaison(a.dataset.goSaison, '#/evt/'+encodeURIComponent(a.dataset.goId)); });
  main.querySelectorAll('[data-dup-saison]').forEach(a=>a.onclick=ev=>{ ev.preventDefault(); changeSaison(a.dataset.dupSaison, '#/dupliquer/'+encodeURIComponent(a.dataset.dupId)); });
}
function resolveStruct(st){
  return (st||[]).map(n=>{ if(n.type==='repetition') return {...n, etapes:resolveStruct(n.etapes)}; if(n.type!=='etape') return n; return {...n, cibles:(n.cibles||[]).map(c=>{ const t=targetInfo(c); return {...c, calcul:{libelle:t.label, valeur:t.detail||null}}; })}; });
}
function exportCatalogue(){
  return {genere_le:new Date().toISOString(), source:S.file, parametres:computedParams(), familles:(S.data.catalogue.familles||[]).map(f=>({id:f.id,nom:f.nom,variantes:f.variantes.map(v=>({id:v.id,nom:v.nom,sport:v.sport,coachs:v.coachs,duree_s:v.duree_s,structure:v.structure,structure_calculee:resolveStruct(v.structure),nb_occurrences_2026:v.nb_occurrences}))}))};
}

/* ===================== Vue : Objectifs ===================== */
// Une seule liste, toutes saisons : compétitions des archives, « objectifs suivants » de Nolio et objectifs saisis.
const STATUTS={realisee:'Réalisé',a_venir:'À venir',sans:'Sans résultat'};
const DISTANCES={court:['Moins de 15 km',0,15], semi:['15 à 30 km',15,30], marathon:['30 à 45 km',30,45], ultra:['45 km et plus',45,1e9]};
const statutDe=(r,date)=>r?'realisee':date>=ymd(new Date())?'a_venir':'sans';
function listeObjectifs(jeux){
  const L=[], cle=(d,n)=>d+'|'+norm(n||'');
  objectifsSaisis().forEach(o=>L.push({key:'s|'+o.id, id:o.id, origine:'saisi', annee:o.date.slice(0,4), date:o.date, nom:o.nom, sport:o.sport||'', priorite:o.priorite||'', lieu:o.lieu||'', commentaire:o.commentaire||'', prevu:{distance_km:o.distance_km, denivele_pos_m:o.denivele_pos_m, duree_objectif:o.duree_objectif}, resultat:o.resultat? {...o.resultat, id:o.id+'-r', allure_moy:allureDe(o.resultat.distance_km,o.resultat.duree,o.sport), fc_moy:o.resultat.fc_moy?o.resultat.fc_moy+' bpm':null} : null, saisi:o, st:jeux.find(j=>String(j.saison.annee)===o.date.slice(0,4))}));
  jeux.forEach(st=>{ const o=st.data.objectifs||{}; Object.keys(o).filter(k=>/^competitions_/.test(k)).forEach(k=>o[k].forEach(c=>{ const e=st.byId.get(c.id), comp=(e&&e.competition)||{};
    L.push({key:'a|'+c.id, id:c.id, origine:'archive', annee:String(c.date).slice(0,4), date:c.date, nom:c.nom, sport:(e&&e.sport)||c.sport||'', priorite:c.type_objectif||comp.type_objectif||'', lieu:c.lieu||comp.lieu||'', commentaire:(c.prevu&&c.prevu.commentaire)||'', prevu:c.prevu||{}, resultat:c.resultat, st}); })); });
  const dates=new Set(L.map(x=>x.date)), vus=new Set();
  jeux.forEach(st=>((st.data.objectifs||{}).objectifs_suivants_nolio||[]).forEach(g=>{ if(!g.date||g.date<ymd(new Date())||dates.has(g.date)||vus.has(cle(g.date,g.nom))) return; vus.add(cle(g.date,g.nom));
    L.push({key:'n|'+g.date+'|'+g.nom, origine:'nolio', annee:g.date.slice(0,4), date:g.date, nom:g.nom, sport:'', priorite:'', lieu:'', commentaire:'', prevu:{}, resultat:null}); }));
  L.forEach(x=>{ x.statut=statutDe(x.resultat,x.date); x.km=(x.resultat&&x.resultat.distance_km)??x.prevu.distance_km??null; x.dp=(x.resultat&&x.resultat.denivele_pos_m)??x.prevu.denivele_pos_m??null; });
  return L.sort((a,b)=>b.date.localeCompare(a.date)||a.nom.localeCompare(b.nom));
}
const quizApres=(data,date)=>{ const lim=new Date(date+'T12:00:00'); lim.setDate(lim.getDate()+5); const L=ymd(lim); return data.calendrier.evenements.find(x=>x.type==='questionnaire_reponse'&&/post/i.test(x.titre)&&x.date>=date&&x.date<=L); };
const joursAvant=d=>Math.round((new Date(d)-new Date(ymd(new Date())))/864e5);
const visee=x=>x.prevu.duree_objectif&&x.prevu.duree_objectif!=='-'? x.prevu.duree_objectif : '';
const FORM_VIDE={nom:'',date:'',sport:'Course à pied',priorite:'',distance_km:'',denivele_pos_m:'',duree_objectif:'',lieu:'',commentaire:'',r_duree:'',r_distance_km:'',r_denivele_pos_m:'',r_classement:'',r_rpe:'',r_fc_moy:'',r_commentaire:''};
function formulaireDe(o){ const v={...FORM_VIDE}; Object.keys(v).forEach(k=>{ const x=k.startsWith('r_')? o.resultat&&o.resultat[k.slice(2)] : o[k]; if(x!=null) v[k]=String(x); else if(k==='sport') v[k]=''; }); return v; }
function lireFormulaire(v){
  const txt=k=>String(v[k]||'').replace(/[<>]/g,'').trim(), nombre=(k,l,max)=>{ const t=txt(k).replace(',','.'); if(!t) return null; const n=Number(t); if(!(n>=0&&n<=max)) throw new Error(l+' : valeur incorrecte.'); return n; };
  const temps=(k,l)=>{ const t=txt(k); if(t&&!/^\d{1,3}:[0-5]\d:[0-5]\d$/.test(t)) throw new Error(l+' : indiquez heures:minutes:secondes (ex. 3:10:00).'); return t||null; };
  const o={nom:txt('nom'), date:txt('date'), sport:txt('sport'), priorite:txt('priorite'), distance_km:nombre('distance_km','Distance',10000), denivele_pos_m:nombre('denivele_pos_m','D+',100000), duree_objectif:temps('duree_objectif','Temps visé'), lieu:txt('lieu'), commentaire:txt('commentaire'), resultat:null};
  if(!o.nom) throw new Error('Indiquez le nom de l\'objectif.');
  if(!/^(19|20)\d\d-\d\d-\d\d$/.test(o.date)) throw new Error('Indiquez la date.');
  if(Object.keys(v).some(k=>k.startsWith('r_')&&txt(k))){
    if(o.date>ymd(new Date())) throw new Error('Un résultat ne peut pas être saisi avant la date de l\'objectif.');
    o.resultat={duree:temps('r_duree','Temps réalisé'), distance_km:nombre('r_distance_km','Distance réalisée',10000)??o.distance_km, denivele_pos_m:nombre('r_denivele_pos_m','D+ réalisé',100000), classement:txt('r_classement'), rpe:nombre('r_rpe','RPE (0 à 10)',10), fc_moy:nombre('r_fc_moy','FC moyenne',250), commentaire:txt('r_commentaire')};
    if(!o.resultat.duree) throw new Error('Indiquez le temps réalisé pour enregistrer un résultat.');
  }
  return o;
}
function formulaireObjectif(sports){
  const F=S.objForm, v=F.v, passe=v.date&&v.date<=ymd(new Date());
  const champ=(k,l,type='text',attr='')=>`<label>${l}<input type="${type}" data-champ="${k}" value="${esc(v[k])}" ${attr}></label>`;
  const choix=(k,l,opts)=>`<label>${l}<select data-champ="${k}">${opts.map(([o,t])=>`<option value="${esc(o)}" ${v[k]===o?'selected':''}>${esc(t)}</option>`).join('')}</select></label>`;
  const liste=[...new Set([...sports,'Hyrox','Triathlon',v.sport].filter(Boolean))].sort((a,b)=>a.localeCompare(b));
  return `<div class="card" id="oform"><h3>${F.id?'Modifier l\'objectif':'Nouvel objectif'}</h3><div class="formo">
    ${champ('nom','Nom *','text','maxlength="150"')}${champ('date','Date *','date')}${choix('sport','Sport',[['','Non renseigné'],...liste.map(x=>[x,x])])}${choix('priorite','Priorité',[['','Non renseignée'],['Principal','Principal'],['Secondaire','Secondaire']])}
    ${champ('distance_km','Distance (km)','text','inputmode="decimal"')}${champ('denivele_pos_m','D+ (m)','text','inputmode="numeric"')}${champ('duree_objectif','Temps visé','text','placeholder="h:mm:ss"')}${champ('lieu','Lieu','text','maxlength="150"')}
    <label class="plein">Commentaire<textarea data-champ="commentaire" maxlength="2000">${esc(v.commentaire)}</textarea></label></div>
    <h3 style="margin:16px 0 6px">Résultat</h3>${passe||v.r_duree?`<div class="formo">
    ${champ('r_duree','Temps réalisé','text','placeholder="h:mm:ss"')}${champ('r_distance_km','Distance (km)','text','inputmode="decimal" placeholder="distance prévue"')}${champ('r_denivele_pos_m','D+ (m)','text','inputmode="numeric"')}${champ('r_classement','Classement','text','maxlength="60"')}${champ('r_rpe','RPE (0 à 10)','text','inputmode="numeric"')}${champ('r_fc_moy','FC moyenne (bpm)','text','inputmode="numeric"')}
    <label class="plein">Ressenti<textarea data-champ="r_commentaire" maxlength="2000">${esc(v.r_commentaire)}</textarea></label></div>`:'<p class="small muted" style="margin:0">Saisie possible à partir de la date de l\'objectif.</p>'}
    ${F.erreur?`<p class="small ko">${esc(F.erreur)}</p>`:''}
    <div class="row" style="margin-top:12px"><button class="btn primary" id="ook">Enregistrer</button><button class="btn" id="onon">Annuler</button></div></div>`;
}
function enregistrerObjectifs(L){
  store.set(OBJ_KEY,L);
  Object.values(S.allData||{}).forEach(x=>{ injectObjectifs(x.data); appliquerPeriodes(x.data); x.byId=new Map(x.data.calendrier.evenements.map(e=>[e.id,e])); });
  S._search=null; S._health=null; load(S.data,S.file);
}
function vGoals(main){
  const toutes=S.objAll!==false;
  if(toutes){ const manque=SAISONS.filter(sa=>String(sa.annee)!==annee()&&!(S.allData&&S.allData[sa.annee]));
    if(manque.length&&!S._chargeObj){ main.innerHTML='<p class="muted">Chargement des saisons…</p>'; S._chargeObj=true; Promise.all(manque.map(loadSeasonData)).then(r=>{ S._chargeObj=r.some(x=>!x); if(route().r==='objectifs') vGoals($('#main')); S._chargeObj=false; }); return; } }
  const cur={data:S.data, byId:S.byId, saison:S.saison||{annee:annee()}};
  const jeux=toutes? SAISONS.map(sa=>String(sa.annee)===String(cur.saison.annee)? cur : (S.allData||{})[sa.annee]).filter(Boolean) : [cur];
  const F=S.objF=S.objF||{q:'',sport:'',statut:'',prio:'',dist:''};
  const tout=listeObjectifs(jeux).filter(x=>toutes||x.annee===annee());
  const sports=[...new Set(tout.map(x=>x.sport||'-'))].sort((a,b)=>a.localeCompare(b));
  if(F.sport&&!sports.includes(F.sport)) F.sport='';
  const d=DISTANCES[F.dist];
  const L=tout.filter(x=>(!F.sport||(x.sport||'-')===F.sport)&&(!F.statut||x.statut===F.statut)&&(!F.prio||(x.priorite||'-')===F.prio)&&(!d||(x.km!=null&&x.km>=d[1]&&x.km<d[2]))&&(!F.q||norm([x.nom,x.lieu,x.commentaire].join(' ')).includes(norm(F.q))));
  const fold=new Set(store.get('nolio_obj_fold')||[]);
  const annees=[...new Set(L.map(x=>x.annee))].sort().reverse();
  const seg=(id,val,opts)=>`<div class="seg" id="${id}">${opts.map(([v,l])=>`<button data-v="${v}" class="${val===v?'on':''}">${l}</button>`).join('')}</div>`;
  const lienEvt=(x,id,texte)=>{ const meme=x.st===cur; return `<a href="#/evt/${encodeURIComponent(id)}" ${meme?'':`data-go-saison="${esc(x.annee)}" data-go-id="${esc(id)}"`}>${texte}</a>`; };
  const detail=x=>{ const r=x.resultat, q=r&&x.st? quizApres(x.st.data,x.date) : null, ph=periodeAu(x.date);
    const scores=q?(q.reponses||[]).filter(z=>z.type==='echelle'):[];
    return `<tr class="det"><td colspan="9"><div class="row small">${ph?`<span class="tag" style="color:${ph.couleur}">${esc(ph.nom)}</span>`:''}${x.lieu?`<span class="tag">${esc(x.lieu)}</span>`:''}<span class="tag">${{saisi:'Créé dans l\'application',archive:'Importé',nolio:'Objectif suivant (Nolio)'}[x.origine]}</span></div>
      <div class="pair" style="margin-top:10px"><div><div class="small muted">Prévu</div><div>${esc([x.prevu.distance_km!=null?nf(x.prevu.distance_km,1)+' km':null,x.prevu.denivele_pos_m?nf(x.prevu.denivele_pos_m)+' m D+':null,visee(x)?'objectif '+visee(x):null].filter(Boolean).join(' · ')||'–')}</div></div>
      <div><div class="small muted">Résultat</div><div>${r?[`<b>${esc(r.duree||'–')}</b>`,r.distance_km!=null?nf(r.distance_km,1)+' km':null,r.denivele_pos_m!=null?nf(r.denivele_pos_m)+' m D+':null,r.allure_moy?esc(r.allure_moy):null,r.fc_moy?'FC '+esc(r.fc_moy):null,r.classement&&r.classement!=='-'?'classement '+esc(r.classement):null,r.rpe!=null?'RPE '+esc(r.rpe):null].filter(Boolean).join(' · '):'–'}</div></div></div>
      ${x.commentaire?`<div class="small pre" style="margin-top:8px">${esc(x.commentaire)}</div>`:''}${r&&x.origine==='saisi'&&r.commentaire?`<div class="small pre" style="margin-top:8px"><span class="muted">Ressenti :</span> ${esc(r.commentaire)}</div>`:''}
      ${scores.length?`<div class="row small" style="margin-top:8px">${scores.map(z=>`<span class="chip">${esc(z.question)} <b>${esc(z.valeur)}</b>/${esc(z.max)}</span>`).join('')}</div>`:''}
      <div class="row small" style="margin-top:10px">${x.origine!=='nolio'&&x.st?lienEvt(x,r&&r.id?r.id:x.id,'Fiche de la course →'):''}${q?lienEvt(x,q.id,'Questionnaire post-course →'):''}${x.origine==='saisi'&&!x.st?'<span class="muted">Visible dans le calendrier une fois la saison '+esc(x.annee)+' créée dans <a href="#/allures">Paramètres</a>.</span>':''}<span class="spacer"></span>
      ${x.origine==='saisi'?`<button class="btn mini" data-modif="${esc(x.id)}">${x.statut==='sans'?'Saisir le résultat / modifier':'Modifier'}</button><button class="btn mini" data-suppr="${esc(x.id)}">✕ Supprimer</button>`:x.origine==='nolio'?`<button class="btn mini" data-completer="${esc(x.key)}">Compléter cet objectif</button>`:'<span class="muted">Importé : se met à jour par un nouvel import.</span>'}</div></td></tr>`; };
  const ligne=x=>{ const ouvert=S.objOpen===x.key, j=joursAvant(x.date); return `<tr class="it ${ouvert?'open':''}" data-open="${esc(x.key)}"><td class="mono small">${esc(fdate(x.date,{day:'2-digit',month:'2-digit',year:'numeric'}))}</td><td><b>${esc(x.nom)}</b></td><td><span class="chip"><span class="dot" style="background:${sportCol(x.sport)}"></span>${esc(x.sport||'–')}</span></td><td>${x.priorite?`<span class="tag ${/Principal/i.test(x.priorite)?'priorite':''}">${esc(x.priorite)}</span>`:'<span class="muted">–</span>'}</td><td class="mono small">${x.km!=null?nf(x.km,1)+' km':'–'}</td><td class="mono small">${x.dp?nf(x.dp)+' m':'–'}</td><td class="mono small">${esc(visee(x)||'–')}</td><td class="mono small"><b>${esc((x.resultat&&x.resultat.duree)||'–')}</b></td><td><span class="tag">${x.statut==='a_venir'?'J-'+j:STATUTS[x.statut]}</span></td></tr>${ouvert?detail(x):''}`; };
  const cartes=annees.map(a=>{ const R=L.filter(x=>x.annee===a), plie=fold.has(a); return `<div class="card fam ${plie?'folded':''}" style="padding-bottom:${plie?14:6}px"><h3><button class="fold" data-fold="${a}" data-tip="${plie?'Déplier':'Replier'}">${plie?'▸':'▾'}</button>Saison ${esc(a)} <span class="tag">${R.length} objectif(s)</span>${saisonExiste(a)?'':'<span class="small muted">saison pas encore créée</span>'}</h3>
    ${plie?'':`<div class="large"><table class="cc obj"><colgroup><col class="c-od"><col><col class="c-os"><col class="c-op"><col class="c-on"><col class="c-on"><col class="c-ot"><col class="c-or"><col class="c-oe"></colgroup><tr><th>Date</th><th>Objectif</th><th>Sport</th><th>Priorité</th><th>Distance</th><th>D+</th><th>Visé</th><th>Réalisé</th><th>Statut</th></tr>${R.map(ligne).join('')}</table></div>`}</div>`; }).join('');
  const periodes=(S.allures&&S.allures.periodes||[]).filter(p=>toutes||(S.data.phases||[]).some(f=>f.id===p.id)).slice().sort((a,b)=>String(b.debut).localeCompare(String(a.debut)));
  const reels=jeux.flatMap(j=>j.data.calendrier.evenements.filter(isReal)), plieP=fold.has('prepas'), jma={day:'numeric',month:'short',year:'numeric'};
  const prepas=`<div class="card fam ${plieP?'folded':''}"><h3><button class="fold" data-fold="prepas">${plieP?'▸':'▾'}</button>Préparations <span class="tag">${periodes.length}</span></h3>${plieP?'':periodes.map(p=>{ const ev=reels.filter(e=>e.phase===p.id); return `<div style="border-left:4px solid ${p.couleur};padding:6px 12px;margin-bottom:10px"><b>${esc(p.nom)}</b> <span class="muted small">${fdate(p.debut,jma)} → ${p.fin?fdate(p.fin,jma):'aujourd\'hui'}</span><div class="small">${esc(p.objectif||'')}</div><div class="small muted">${ev.length} séances réalisées · ${nf(ev.reduce((a,e)=>a+(e.realise.distance_km||0),0))} km · ${nf(ev.reduce((a,e)=>a+(e.realise.denivele_pos_m||0),0))} m D+ · ${hhmm(ev.reduce((a,e)=>a+(e.realise.duree_s||0),0))}</div></div>`; }).join('')||'<p class="small muted">Aucune.</p>'}</div>`;
  main.innerHTML=`<div class="top"><div><h2>Objectifs</h2><div class="hint">Les plus récents en haut ; clic sur une ligne pour le détail</div></div><button class="btn primary" id="onew">+ Nouvel objectif</button></div>
    <div class="row" style="margin-bottom:12px">${filtreSaisons('osa',toutes)}
    <input type="search" id="oq" placeholder="Filtrer…" value="${esc(F.q)}"><select id="osp"><option value="">Tous les sports</option>${sports.map(x=>`<option value="${esc(x)}" ${F.sport===x?'selected':''}>${esc(x==='-'?'Sport non renseigné':x)}</option>`).join('')}</select>
    ${seg('ost',F.statut,[['','Tous'],['a_venir','À venir'],['realisee','Réalisés'],['sans','Sans résultat']])}
    ${seg('opr',F.prio,[['','Toutes priorités'],['Principal','Principal'],['Secondaire','Secondaire'],['-','Sans']])}
    <select id="odi"><option value="">Toutes les distances</option>${Object.entries(DISTANCES).map(([k,v])=>`<option value="${k}" ${F.dist===k?'selected':''}>${v[0]}</option>`).join('')}</select>
    <button class="btn" id="ofold">${annees.length&&annees.every(a=>fold.has(a))?'Tout déplier':'Tout replier'}</button><button class="btn" id="oexp">Exporter (JSON)</button></div>
    ${S.objForm?formulaireObjectif(sportList(S.data)):''}
    <p class="small muted" style="margin:0 0 8px">${L.length} objectif(s)${L.length!==tout.length?' sur '+tout.length:''}</p>
    ${cartes||'<div class="card"><p class="muted">Aucun objectif ne correspond.</p></div>'}${prepas}`;
  const rer=()=>vGoals(main), plier=()=>{ store.set('nolio_obj_fold',[...fold]); rer(); };
  const ouvrir=(id,v)=>{ S.objForm={id, v}; rer(); const f=$('#oform'); f.scrollIntoView({block:'start'}); window.scrollBy(0,-70); };
  const tous=(sel,fn)=>main.querySelectorAll(sel).forEach(fn);
  $('#onew').onclick=()=>ouvrir(null,{...FORM_VIDE});
  tous('#osa button',b=>b.onclick=()=>{ const a=b.dataset.a; S.objAll=!a; if(a&&a!==annee()) changeSaison(a,'#/objectifs'); else rer(); });
  $('#oq').oninput=e=>{ F.q=e.target.value; const pos=e.target.selectionStart; rer(); const n=$('#oq'); n.focus(); n.setSelectionRange(pos,pos); };
  $('#osp').onchange=e=>{ F.sport=e.target.value; rer(); };
  $('#odi').onchange=e=>{ F.dist=e.target.value; rer(); };
  tous('#ost button',b=>b.onclick=()=>{ F.statut=b.dataset.v; rer(); });
  tous('#opr button',b=>b.onclick=()=>{ F.prio=b.dataset.v; rer(); });
  $('#ofold').onclick=()=>{ const t=annees.every(a=>fold.has(a)); annees.forEach(a=>t?fold.delete(a):fold.add(a)); plier(); };
  tous('[data-fold]',b=>b.onclick=()=>{ const k=b.dataset.fold; fold.has(k)?fold.delete(k):fold.add(k); plier(); });
  tous('tr[data-open]',tr=>tr.onclick=ev=>{ if(ev.target.closest('a,button')) return; S.objOpen=S.objOpen===tr.dataset.open?'':tr.dataset.open; rer(); });
  tous('[data-go-saison]',a=>a.onclick=ev=>{ ev.preventDefault(); changeSaison(a.dataset.goSaison,'#/evt/'+encodeURIComponent(a.dataset.goId)); });
  $('#oexp').onclick=()=>download('objectifs.json',{genere_le:new Date().toISOString(), objectifs:L.map(x=>({date:x.date, nom:x.nom, sport:x.sport, priorite:x.priorite, lieu:x.lieu, statut:x.statut, origine:x.origine, prevu:x.prevu, resultat:x.resultat}))});
  tous('[data-modif]',b=>b.onclick=()=>{ const o=objectifsSaisis().find(x=>x.id===b.dataset.modif); if(o) ouvrir(o.id,formulaireDe(o)); });
  tous('[data-completer]',b=>b.onclick=()=>{ const x=tout.find(y=>y.key===b.dataset.completer); if(x) ouvrir(null,{...FORM_VIDE, nom:x.nom, date:x.date, sport:''}); });
  tous('[data-suppr]',b=>b.onclick=()=>{ const o=objectifsSaisis().find(x=>x.id===b.dataset.suppr); if(!o||!confirm(`Supprimer l'objectif « ${o.nom} »${o.resultat?' et son résultat':''} ?`)) return; S.objForm=null; enregistrerObjectifs(objectifsSaisis().filter(x=>x.id!==o.id)); });
  if(S.objForm){
    tous('[data-champ]',c=>{ c.oninput=()=>{ S.objForm.v[c.dataset.champ]=c.value; }; if(c.dataset.champ==='date') c.onchange=()=>{ S.objForm.v.date=c.value; rer(); }; });
    $('#onon').onclick=()=>{ S.objForm=null; rer(); };
    $('#ook').onclick=()=>{ let o; try{ o=lireFormulaire(S.objForm.v); }catch(e){ S.objForm.erreur=e.message; rer(); return; }
      o.id=S.objForm.id||'obj-'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
      S.objForm=null; S.objOpen='s|'+o.id; fold.delete(o.date.slice(0,4)); store.set('nolio_obj_fold',[...fold]);
      if(S.objAll===false&&o.date.slice(0,4)!==annee()) S.objAll=true;
      enregistrerObjectifs(objectifsSaisis().filter(x=>x.id!==o.id).concat([o])); };
  }
}

/* ===================== Vue : Santé ===================== */
function healthSeries(){
  if(S._health) return S._health;
  const ev=S.data.calendrier.evenements.filter(e=>e.type==='metriques_quotidiennes');
  const keys={};
  ev.forEach(e=>Object.entries(e.metriques||{}).forEach(([k,v])=>{ const raw=v&&v.valeur?v.valeur:v; let val; if(/^\d+:\d{2}(:\d{2})?$/.test(String(raw))) val=toSec(raw)/3600; else val=num(raw); if(val==null||isNaN(val)) return; (keys[k]=keys[k]||[]).push({d:e.date,v:val,raw:String(raw)}); }));
  Object.values(keys).forEach(a=>a.sort((x,y)=>x.d.localeCompare(y.d)));
  S._health=keys; return keys;
}
function vHealth(main){
  const H=healthSeries(); const keys=Object.keys(H).sort((a,b)=>H[b].length-H[a].length);
  if(!keys.length){ main.innerHTML=`${choixSaison()}<div class="top"><div><h2>Métriques santé</h2></div></div><div class="card"><p class="muted">Aucune métrique pour cette saison.</p></div>`; return; }
  const pref=['FC Repos','Score Sommeil','Sommeil','Poids','Garmin Body Battery','Nombre de pas','Taux de masse grasse','FC Réserve'];
  if(!S.healthKey||!H[S.healthKey]) S.healthKey=pref.find(k=>H[k])||keys[0];
  const k=S.healthKey; const pts=H[k]||[];
  const unit=(pts[0]&&pts[0].raw.replace(/[\d\s.,:-]/g,''))||(/Sommeil$/.test(k)?'h':'');
  const isDur=pts[0]&&/:/.test(pts[0].raw);
  const fmt=v=>isDur? `${Math.floor(v)}h${String(Math.round(v%1*60)).padStart(2,'0')}` : nf(v, Math.abs(v)<20?1:0);
  // par mois
  const byM={}; pts.forEach(p=>{ const m=p.d.slice(0,7); (byM[m]=byM[m]||[]).push(p.v); });
  // corrélation simple avec la charge de la veille
  main.innerHTML=`${choixSaison()}<div class="top"><div><h2>Métriques santé</h2><div class="hint">${Object.values(H).reduce((a,b)=>Math.max(a,b.length),0)} jours de métriques (montre / balance) — moyenne mobile sur 7 jours</div></div>
    <select id="hk">${keys.map(x=>`<option ${x===k?'selected':''}>${esc(x)}</option>`).join('')}</select></div>
    <div class="grid g4">${pref.filter(x=>H[x]).slice(0,4).map(x=>{ const a=H[x]; const last=a[a.length-1]; const avg=a.reduce((s,p)=>s+p.v,0)/a.length; const isD=/:/.test(last.raw); const f=v=>isD?`${Math.floor(v)}h${String(Math.round(v%1*60)).padStart(2,'0')}`:nf(v,Math.abs(v)<20?1:0); return `<a class="card kpi" href="#/sante" data-k="${esc(x)}"><div class="l">${esc(x)}</div><div class="v">${esc(f(avg))}</div><div class="d">moyenne · dernier ${esc(last.raw)} (${fdate(last.d,{day:'numeric',month:'short'})})</div></a>`; }).join('')}</div>
    <div class="card"><h3>${esc(k)}</h3>${lineChart({points:pts,fmt,yLabel:unit,color:'#c0392b'})}</div>
    <div class="grid g2"><div class="card"><h3>Par mois</h3><table class="t"><tr><th>Mois</th><th>Jours</th><th>Moyenne</th><th>Min</th><th>Max</th></tr>${Object.entries(byM).map(([m,a])=>`<tr><td>${MOIS[Number(m.slice(5))-1]}</td><td>${a.length}</td><td><b>${fmt(a.reduce((x,y)=>x+y,0)/a.length)}</b></td><td>${fmt(Math.min(...a))}</td><td>${fmt(Math.max(...a))}</td></tr>`).join('')}</table></div>
    <div class="card"><h3>Par phase</h3><table class="t"><tr><th>Période</th><th>Jours</th><th>Moyenne</th></tr>${[...(S.data.phases||[]).map(p=>[p.nom,pts.filter(x=>x.d>=p.debut&&x.d<=p.fin)]),['Hors préparation',pts.filter(x=>!(S.data.phases||[]).some(p=>x.d>=p.debut&&x.d<=p.fin))]].map(([n,a])=>`<tr><td>${esc(n)}</td><td>${a.length}</td><td><b>${a.length?fmt(a.reduce((s,p)=>s+p.v,0)/a.length):'–'}</b></td></tr>`).join('')}</table>
    <p class="small muted">Autres métriques disponibles : ${keys.map(esc).join(' · ')}</p></div></div>`;
  $('#hk').onchange=e=>{ S.healthKey=e.target.value; vHealth(main); };
  main.querySelectorAll('[data-k]').forEach(a=>a.onclick=ev=>{ ev.preventDefault(); S.healthKey=a.dataset.k; vHealth(main); });
}

/* ===================== Vue : Recherche ===================== */
const INDEX=new WeakMap(); // index des autres saisons
function searchIndex(data=S.data){
  const courant=data===S.data, deja=courant? S._search : INDEX.get(data);
  if(deja) return deja;
  const index=data.calendrier.evenements.filter(e=>e.type!=='metriques_quotidiennes'&&e.type!=='questionnaire_prevu').map(e=>{
    const parts=[['Titre',e.titre]]; if(e.titre_origine) parts.push(['Titre d\'origine (feuille)',e.titre_origine]);
    if(e.prevu&&e.prevu.commentaire_coach) parts.push(['Consignes coach',e.prevu.commentaire_coach]);
    if(e.ressentis&&e.ressentis.commentaire&&e.ressentis.commentaire.texte) parts.push(['Commentaire',e.ressentis.commentaire.texte]);
    if(e.texte) parts.push(['Note',e.texte]);
    (e.echanges||[]).forEach(t=>t.messages.forEach(m=>parts.push([`Message de ${m.auteur} (${m.date})`,m.texte])));
    (e.reponses||[]).forEach(r=>{ if(r.valeur!=null&&r.type!=='echelle') parts.push([r.question,Array.isArray(r.valeur)?r.valeur.join(', '):String(r.valeur)]); });
    if(e.ressentis) (e.ressentis.reponses||[]).forEach(r=>parts.push([r.question,String(r.valeur??'')]));
    return {e, parts:parts.filter(p=>p[1]).map(([l,t])=>({l,t,n:norm(t)}))};
  });
  if(courant) S._search=index; else INDEX.set(data,index);
  return index;
}
function snippet(t,q){ const n=norm(t); const i=n.indexOf(q); if(i<0) return esc(t.slice(0,160)); const a=Math.max(0,i-70), b=Math.min(t.length,i+q.length+110); return (a>0?'…':'')+esc(t.slice(a,i))+'<mark>'+esc(t.slice(i,i+q.length))+'</mark>'+esc(t.slice(i+q.length,b))+(b<t.length?'…':''); }
function vSearch(main){
  const toutes=S.searchAll;
  if(toutes){ const manque=SAISONS.filter(sa=>String(sa.annee)!==annee()&&!(S.allData&&S.allData[sa.annee]));
    if(manque.length&&!S._chargeRecherche){ main.innerHTML='<p class="muted">Chargement des saisons…</p>'; S._chargeRecherche=true; Promise.all(manque.map(loadSeasonData)).then(r=>{ S._chargeRecherche=r.some(x=>!x); if(route().r==='recherche') vSearch($('#main')); S._chargeRecherche=false; }); return; } }
  const jeux=toutes? SAISONS.map(sa=>String(sa.annee)===annee()? S.data : S.allData&&S.allData[sa.annee]&&S.allData[sa.annee].data).filter(Boolean) : [S.data];
  const q=norm(S.search.trim());
  const groups={all:'Tout',seance:'Séances',comp:'Compétitions',note:'Notes',quiz:'Questionnaires',msg:'Échanges'};
  const tOk=(e,p)=> S.searchType==='all' || (S.searchType==='seance'&&/seance/.test(e.type)) || (S.searchType==='comp'&&/competition/.test(e.type)) || (S.searchType==='note'&&e.type==='note') || (S.searchType==='quiz'&&/questionnaire/.test(e.type)) || (S.searchType==='msg'&&/^Message/.test(p.l));
  let res=[];
  if(q.length>=2){ for(const data of jeux) for(const it of searchIndex(data)){ if(!toutes&&!inPhase(it.e)) continue; const hits=it.parts.filter(p=>p.n.includes(q)&&tOk(it.e,p)); if(hits.length) res.push({e:it.e,hits,autre:data===S.data?'':String(data.meta.periode.debut).slice(0,4)}); } }
  res.sort((a,b)=>a.e.date.localeCompare(b.e.date)*(toutes?-1:1));
  main.innerHTML=`<div class="top"><div><h2>Recherche plein texte</h2><div class="hint">Titres, consignes du coach, commentaires, échanges, notes et réponses aux questionnaires</div></div><div class="row">${filtreSaisons('rs',toutes)}${toutes?'':phaseSeg()}</div></div>
    <div class="card"><div class="row"><input type="search" id="sq" placeholder="ex. mollet, gel, côte, allure marathon…" value="${esc(S.search)}" style="flex:1;min-width:240px;font-size:15px;padding:9px 12px" autofocus><div class="seg" id="st">${Object.entries(groups).map(([k,l])=>`<button data-k="${k}" class="${S.searchType===k?'on':''}">${l}</button>`).join('')}</div></div>
    <p class="small muted" style="margin:8px 0 0">${q.length<2?'Saisis au moins 2 caractères.':`${res.length} résultat(s)`}</p></div>
    ${res.slice(0,300).map(r=>`<div class="card" style="padding:12px 16px"><div class="row"><a href="#/evt/${encodeURIComponent(r.e.id)}" ${r.autre?`data-go-saison="${esc(r.autre)}" data-go-id="${esc(r.e.id)}"`:''}><b>${esc(r.e.titre)}</b></a><span class="muted small">${fdate(r.e.date,{day:'numeric',month:'long',year:toutes?'numeric':undefined})}</span><span class="tag">${esc(TYPE_LBL[r.e.type]||r.e.type)}</span>${r.e.sport?`<span class="chip"><span class="dot" style="background:${sportCol(r.e.sport)}"></span>${esc(r.e.sport)}</span>`:''}</div>${r.hits.slice(0,4).map(h=>`<div class="small" style="margin-top:6px"><span class="muted">${esc(h.l)} :</span> ${snippet(h.t,q)}</div>`).join('')}</div>`).join('')}`;
  const inp=$('#sq'); inp.oninput=e=>{ S.search=e.target.value; const pos=e.target.selectionStart; vSearch(main); const n=$('#sq'); n.focus(); n.setSelectionRange(pos,pos); };
  if(document.activeElement!==inp && !S.search) inp.focus();
  document.querySelectorAll('#st button').forEach(b=>b.onclick=()=>{ S.searchType=b.dataset.k; vSearch(main); });
  bindPhaseSeg(()=>vSearch(main));
  main.querySelectorAll('#rs button').forEach(b=>b.onclick=()=>{ const a=b.dataset.a; S.searchAll=!a; if(a&&a!==annee()) changeSaison(a,'#/recherche'); else vSearch(main); });
  main.querySelectorAll('[data-go-saison]').forEach(x=>x.onclick=ev=>{ ev.preventDefault(); changeSaison(x.dataset.goSaison,'#/evt/'+encodeURIComponent(x.dataset.goId)); });
}

/* ===================== Vue : Paramètres ===================== */
function computedParams(){
  const p=JSON.parse(JSON.stringify(S.params));
  p.zones_allure.forEach(z=>{ const r=zonePace(z.id,S.params); z.valeurs_calculees={vitesse_kmh:[+r.lo.toFixed(2),+r.hi.toFixed(2)], allure_min_km:{lente:r.lente,rapide:r.rapide}}; });
  p.zones_fc.forEach(z=>{ const r=fcRange(z.id,S.params); z.valeurs_calculees_bpm=[r.lo,r.hi]; });
  p.allures_specifiques.forEach(a=>{ const v=specPace(a.id,S.params); a.valeurs_calculees= v? {allure_min_km:paceStr(v), vitesse_kmh:+v.toFixed(2)} : null; });
  p.calcule_le=new Date().toISOString();
  return p;
}
function download(name,obj){ const b=new Blob([JSON.stringify(obj,null,1)],{type:'application/json'}); const a=document.createElement('a'); a.href=URL.createObjectURL(b); a.download=name; document.body.appendChild(a); a.click(); setTimeout(()=>{URL.revokeObjectURL(a.href); a.remove();},500); }
function vPaces(main){
  const manque=SAISONS.filter(sa=>String(sa.annee)!==annee()&&!(S.allData&&S.allData[sa.annee]));
  if(manque.length&&!S._chargeAllures){ main.innerHTML='<p class="muted">Chargement des saisons…</p>'; S._chargeAllures=true; Promise.all(manque.map(loadSeasonData)).then(()=>{ if(route().r==='allures') vPaces($('#main')); S._chargeAllures=false; }); return; }
  // les zones communes partent de celles de la saison la plus récente
  const recente=SAISONS.find(x=>!x.creee);
  const data=recente&&String(recente.annee)!==annee()&&S.allData&&S.allData[recente.annee]? S.allData[recente.annee].data : S.data;
  const P=parametresDe(data);
  const garde=S.params; S.params=P;
  try{ pageAllures(main, data, P); } finally { S.params=garde; }
}
function pageAllures(main, data, P){
  const modif=paramsModified(), origine=defaultSpecifics(copie(data.parametres));
  const actuel=S.allures&&S.allures.actuel;
  const vue=S.paceView||'periode', choisie=vue==='periode'||vue==='actuel'? null : periodById(vue);
  const ref=choisie||actuel, R=ref? paramsForPeriod(P,ref) : P; // valeurs affichées : période choisie, sinon références actuelles
  const allV=(data.catalogue.familles||[]).flatMap(f=>f.variantes.map(v=>({...v,fam:f.nom})));
  const V=allV.find(v=>v.id===S.paceVar)||allV[0];
  const apercu=()=>{ const k=S.params; S.params=R; S._ownView=!choisie; try{ return V?`<div style="margin-top:12px">${profileSVG(V.structure)}</div><div style="margin-top:10px">${renderStruct(V.structure)}</div>`:''; } finally { S.params=k; S._ownView=true; } };
  const o=(v)=>modif? `<td class="mono small muted">${v||''}</td>` : '';
  const th=modif? '<th>D\'origine</th>' : '';
  main.innerHTML=`<div class="top"><div><h2>Paramètres</h2><div class="hint">Vos saisons et périodes de préparation, puis les zones et allures communes à toutes.</div></div>
    ${modif?`<div class="row"><span class="badge">Zones modifiées (enregistré ${lieu()})</span><button class="btn" id="reset">Annuler mes modifications des zones</button></div>`:''}</div>
  ${sectionSaisons()}
  <h3 class="titre-section">Zones et allures spécifiques</h3><p class="small muted" style="margin:0 0 10px">Les allures et fréquences affichées ci-dessous correspondent ${choisie?`à la période <b>${esc(libellePeriode(choisie))}</b>`:'aux références actuelles'} (VMA ${nf(R.reference.vma_kmh,1)} km/h, FC max ${esc(R.reference.fc_max_bpm)} bpm). Les pourcentages sont communs à toutes les périodes ; la VMA, la FC max et l'objectif marathon se règlent par période, ci-dessus.</p>
  ${paceViewSelect(null,true)}
  <div class="card"><h3>Zones d'allure (% VMA)</h3><div class="scroll"><table class="t edit"><tr><th>Zone</th><th>Nom</th><th>% VMA bas</th><th>% VMA haut</th><th>Allure</th><th>Vitesse</th>${th}</tr>
      ${P.zones_allure.map((z,i)=>{ const r=zonePace(z.id,R), z0=(origine.zones_allure||[]).find(x=>x.id===z.id); return `<tr><td><div class="zonecell"><span class="sw" style="background:${z.couleur}"></span><b>${z.id}</b></div></td><td><input type="text" data-zn="${i}" value="${esc(z.nom)}" style="width:190px"></td><td><input type="number" data-zl="${i}" value="${z.pct_vma[0]}"></td><td><input type="number" data-zh="${i}" value="${z.pct_vma[1]}"></td><td class="mono"><b>${r.lente} → ${r.rapide}</b> /km</td><td class="mono">${nf(r.lo,1)}–${nf(r.hi,1)} km/h</td>${o(z0&&z0.pct_vma.join('–')+' %')}</tr>`; }).join('')}</table></div></div>
  <div class="grid g2">
    <div class="card"><h3>Zones cardiaques (% FC max)</h3><div class="scroll"><table class="t edit"><tr><th>Zone</th><th>% bas</th><th>% haut</th><th>bpm</th>${th}</tr>
      ${P.zones_fc.map((z,i)=>{ const r=fcRange(z.id,R), z0=(origine.zones_fc||[]).find(x=>x.id===z.id); return `<tr><td><div class="zonecell"><span class="sw" style="background:${z.couleur}"></span><b>${z.id}</b></div></td><td><input type="number" data-fl="${i}" value="${z.pct_fc_max[0]}"></td><td><input type="number" data-fh="${i}" value="${z.pct_fc_max[1]}"></td><td class="mono"><b>${r.lo}–${r.hi}</b></td>${o(z0&&z0.pct_fc_max.join('–')+' %')}</tr>`; }).join('')}</table></div></div>
    <div class="card"><h3>Allures spécifiques</h3><div class="scroll"><table class="t edit"><tr><th>Id</th><th>Nom</th><th>Calcul</th><th>Allure</th><th></th></tr>
      ${P.allures_specifiques.map((a,i)=>{ const v=specPace(a.id,R), am=a.id==='AM'; return `<tr><td><input type="text" data-ai="${i}" value="${esc(a.id)}" style="width:70px" ${am?'disabled':''}></td><td><input type="text" data-an="${i}" value="${esc(a.nom)}" style="width:170px"></td><td>${am?'<span class="small muted">allure marathon de la période</span>':`<select data-am="${i}">${['objectif','decalage','pct_vma','fixe'].map(m=>`<option value="${m}" ${a.mode===m?'selected':''}>${{objectif:'Temps objectif',decalage:'Décalage',pct_vma:'% VMA',fixe:'Allure fixe'}[m]}</option>`).join('')}</select>
        ${a.mode==='objectif'?` <input type="text" data-at="${i}" value="${esc(a.temps||'')}" style="width:80px" title="temps"> sur <input type="number" step="0.001" data-ad="${i}" value="${esc(a.distance_km||'')}" style="width:80px"> km`:''}
        ${a.mode==='decalage'?` <select data-ab="${i}">${P.allures_specifiques.filter(b=>b.id!==a.id).map(b=>`<option ${a.base===b.id?'selected':''}>${esc(b.id)}</option>`).join('')}</select> + <input type="number" data-ao="${i}" value="${a.decalage_s||0}" style="width:60px"> s/km`:''}
        ${a.mode==='pct_vma'?` <input type="number" data-ap="${i}" value="${a.pct||80}" style="width:70px"> %`:''}
        ${a.mode==='fixe'?` <input type="text" data-af="${i}" value="${esc(a.allure||'')}" style="width:70px"> /km`:''}`}</td>
        <td class="mono"><b>${v?paceStr(v):'–'}</b>/km</td><td>${am?'':`<button class="btn small" data-adel="${i}">✕</button>`}</td></tr>`; }).join('')}</table></div>
      <div class="row" style="margin-top:8px"><button class="btn" id="addSpec">+ Ajouter une allure (ex. AS10, AS21, allure trail)</button></div></div>
  </div>
  <div class="card"><div class="row"><h3 style="margin:0">Aperçu d'une séance avec les références actuelles</h3><span class="spacer"></span><select id="pv">${allV.map(v=>`<option value="${esc(v.id)}" ${V&&v.id===V.id?'selected':''}>${esc(v.fam)} — ${esc(v.nom)} (${esc(v.id)})</option>`).join('')}</select></div>
    ${apercu()}</div>
  <div class="card"><h3>Exporter / importer</h3><div class="row">
    <button class="btn primary" id="ex1">Exporter les zones et allures (JSON)</button>
    <label class="btn">Importer des zones…<input type="file" id="imp" accept=".json" style="display:none"></label>
    ${MOI?'':`<button class="btn" id="ex3">Archive complète avec ces zones</button><button class="btn" id="ex4" data-tip="Fichier à placer à côté de interface.html : l'interface le charge directement au double-clic, sans serveur">Archive en .js (ouverture directe)</button>`}</div></div>`;
  const retirees=new Set((store.get(ZONES_KEY)||{}).retirees||[]);
  const redessiner=()=>{ rafraichirParametres(); vPaces(main); renderSideBadge(); };
  const upd=()=>{ P.allures_specifiques.forEach(a=>retirees.delete(a.id)); store.set(ZONES_KEY,{zones_allure:P.zones_allure, zones_fc:P.zones_fc, allures_specifiques:P.allures_specifiques, retirees:[...retirees]}); redessiner(); };
  bindSaisons(main, ()=>{ S._pcache={}; vPaces(main); });
  const bindNum=(attr,fn)=>main.querySelectorAll(`[${attr}]`).forEach(inp=>inp.onchange=()=>{ fn(Number(inp.getAttribute(attr)), inp.value); upd(); });
  bindNum('data-zn',(i,v)=>P.zones_allure[i].nom=v); bindNum('data-zl',(i,v)=>P.zones_allure[i].pct_vma[0]=Number(v)); bindNum('data-zh',(i,v)=>P.zones_allure[i].pct_vma[1]=Number(v));
  bindNum('data-fl',(i,v)=>P.zones_fc[i].pct_fc_max[0]=Number(v)); bindNum('data-fh',(i,v)=>P.zones_fc[i].pct_fc_max[1]=Number(v));
  bindNum('data-ai',(i,v)=>{ const id=v.trim(); if(!id||P.allures_specifiques.some((a,j)=>j!==i&&a.id===id)) return; retirees.add(P.allures_specifiques[i].id); P.allures_specifiques[i].id=id; }); bindNum('data-an',(i,v)=>P.allures_specifiques[i].nom=v);
  bindNum('data-am',(i,v)=>{ const a=P.allures_specifiques[i]; a.mode=v; if(v==='objectif'){a.temps=a.temps||'1:30:00';a.distance_km=a.distance_km||21.097;} if(v==='decalage'){a.base=a.base||'AM';a.decalage_s=a.decalage_s||0;} if(v==='pct_vma') a.pct=a.pct||85; if(v==='fixe') a.allure=a.allure||'4:30'; });
  bindNum('data-at',(i,v)=>P.allures_specifiques[i].temps=v); bindNum('data-ad',(i,v)=>P.allures_specifiques[i].distance_km=Number(v));
  bindNum('data-ab',(i,v)=>P.allures_specifiques[i].base=v); bindNum('data-ao',(i,v)=>P.allures_specifiques[i].decalage_s=Number(v));
  bindNum('data-ap',(i,v)=>P.allures_specifiques[i].pct=Number(v)); bindNum('data-af',(i,v)=>P.allures_specifiques[i].allure=v);
  main.querySelectorAll('[data-adel]').forEach(b=>b.onclick=()=>{ const [a]=P.allures_specifiques.splice(Number(b.dataset.adel),1); retirees.add(a.id); upd(); });
  $('#addSpec').onclick=()=>{ let n=P.allures_specifiques.length+1; while(P.allures_specifiques.some(a=>a.id==='AS'+n)) n++; P.allures_specifiques.push({id:'AS'+n,nom:'Nouvelle allure',mode:'objectif',temps:'0:40:00',distance_km:10}); upd(); };
  if($('#reset')) $('#reset').onclick=()=>{ if(!confirm('Rétablir les zones et allures spécifiques d\'origine ? Les saisons et périodes ne sont pas modifiées.')) return; store.del(ZONES_KEY); redessiner(); };
  $('#pv').onchange=e=>{ S.paceVar=e.target.value; vPaces(main); };
  const avec=fn=>{ const k=S.params; S.params=R; try{ return fn(); } finally { S.params=k; } };
  $('#ex1').onclick=()=>download('parametres_zones.json', avec(computedParams));
  const archive=()=>{ const a=copie(S.data); if(paramsModified()){ a.parametres=parametresDe(S.data); a.meta={...a.meta, parametres_modifies_le:new Date().toISOString()}; } return a; };
  if($('#ex3')) $('#ex3').onclick=()=>download(S.file.replace(/\.(json|js)$/,'')+'_parametres_maj.json', archive());
  if($('#ex4')) $('#ex4').onclick=()=>{ const b=new Blob(['window.NOLIO_ARCHIVE = '+JSON.stringify(archive())+';'],{type:'text/javascript'}); const l=document.createElement('a'); l.href=URL.createObjectURL(b); l.download=srcKey()+'.js'; document.body.appendChild(l); l.click(); setTimeout(()=>{URL.revokeObjectURL(l.href); l.remove();},500); };
  $('#imp').onchange=e=>{ const f=e.target.files[0]; if(!f) return; const fr=new FileReader(); fr.onload=()=>{ try{ const j=nettoyer(JSON.parse(fr.result)); const q=j.parametres||j; if(!Array.isArray(q.zones_allure)||!Array.isArray(q.zones_fc)||!Array.isArray(q.allures_specifiques)) throw new Error('zones_allure, zones_fc ou allures_specifiques absentes'); const d=defaultSpecifics({...copie(q), reference:q.reference||P.reference}); P.zones_allure=d.zones_allure; P.zones_fc=d.zones_fc; P.allures_specifiques=d.allures_specifiques; upd(); }catch(err){ alert('Paramètres illisibles : '+err.message); } }; fr.readAsText(f); };
}
/* Saisons et périodes de préparation : les plus récentes en haut */
const datesSaison=a=>{ const c=saisonsReglees()[a]; return c? {debut:c.debut, fin:c.fin} : ((S.infos[a]&&S.infos[a].periode)||{debut:a+'-01-01', fin:a+'-12-31'}); };
const horsDates=(a,d)=>((S.infos[a]&&S.infos[a].seances)||[]).filter(x=>x<d.debut||x>d.fin).length;
function sectionSaisons(){
  const L=S.allures.periodes, base=S.params, jour=ymd(new Date()), derniere=L[L.length-1];
  const jourLong=d=>fdate(d,{day:'numeric',month:'short',year:'numeric'});
  const zp=(p,id)=>{ const r=zonePace(id, paramsForPeriod(base,p)); return r? `${r.rapide}–${r.lente}` : '–'; };
  const lien=(attr,val,texte)=>`<button class="lien" ${attr}="${esc(val)}">${texte}</button>`;
  const ligne=(p,an,d)=>{ const n=((S.infos[an]&&S.infos[an].prevues)||[]).filter(x=>x>=p.debut&&x<=finDe(p)).length; const enCours=p.debut<=jour&&jour<=finDe(p);
    return `<tr class="${enCours?'cur':''}">
      <td><div class="nomp"><span class="dot" style="background:${p.couleur}"></span><input type="text" data-pp="${esc(p.id)}" data-champ="nom" value="${esc(p.nom)}" data-tip="${esc(p.source||'')}${p.notes?'<br>'+esc(p.notes):''}"></div>
        <textarea class="obj" rows="2" data-pp="${esc(p.id)}" data-champ="objectif" placeholder="Objectif : course, date, distance…">${esc(p.objectif||'')}</textarea>
        <div class="sous">${p.ajoutee?'ajoutée':p.modifie?'modifiée · '+lien('data-retablir',p.id,'rétablir'):''}</div></td>
      <td><input type="date" data-pp="${esc(p.id)}" data-champ="debut" value="${esc(p.debut)}"></td>
      <td>${p.fin? `<input type="date" data-pp="${esc(p.id)}" data-champ="fin" value="${esc(p.fin)}"><div class="sous">${enCours?'<span class="tag">en cours</span> ':''}${p===derniere?lien('data-ouvrir',p.id,'sans date de fin'):''}</div>`
        : `<div class="ouverte">aujourd'hui</div><div class="sous">${lien('data-fermer',p.id,'fixer une date')}</div>`}</td>
      <td><input type="text" data-pp="${esc(p.id)}" data-champ="am_temps" value="${esc(p.am_temps||'')}" placeholder="h:mm:ss"><div class="sous mono">${p.am_allure?esc(p.am_allure)+'/km':''}</div></td>
      <td><input type="number" step="0.1" data-pp="${esc(p.id)}" data-champ="vma_kmh" value="${esc(p.vma_kmh??'')}"></td>
      <td><input type="number" step="1" data-pp="${esc(p.id)}" data-champ="fc_max_bpm" value="${esc(p.fc_max_bpm??'')}"></td>
      <td class="mono zp">Z2 ${zp(p,'Z2')}<br>Z4 ${zp(p,'Z4')}<br>Z6 ${zp(p,'Z6')}</td>
      <td class="act">${n?`<a href="#/calendrier" data-algo="${esc(p.id)}" data-an="${an}">${n} séance(s) →</a>`:'<span class="muted small">aucune séance</span>'}<div><button class="btn mini" data-suppr="${esc(p.id)}" title="Supprimer la période">✕ Supprimer</button></div></td></tr>`; };
  const act=S.allures.actuel||{};
  const ajout=an=>`<tr class="add"><td><div class="nomp"><span class="dot"></span><input type="text" id="apnom" placeholder="Nom de la préparation"></div><textarea class="obj" rows="2" id="apobj" placeholder="Objectif : course, date, distance…"></textarea></td>
      <td><input type="date" id="apdeb" min="${an}-01-01" max="${an}-12-31"></td><td><input type="date" id="apfin"><div class="sous">vide = aujourd'hui</div></td>
      <td><input type="text" id="apam" placeholder="h:mm:ss"></td><td><input type="number" step="0.1" id="apvma" placeholder="${esc(act.vma_kmh??'')}"></td><td><input type="number" id="apfc" placeholder="${esc(act.fc_max_bpm??'')}"></td>
      <td class="small muted">vide = valeurs actuelles</td><td class="act"><button class="btn primary mini" id="apok">Ajouter</button><div><button class="btn mini" id="apno">Annuler</button></div></td></tr>`;
  const table=(lignes)=>`<div class="large"><table class="prep"><colgroup><col><col class="c-d"><col class="c-d"><col class="c-am"><col class="c-n"><col class="c-n"><col class="c-z"><col class="c-a"></colgroup>
      <tr><th>Préparation et objectif</th><th>Début</th><th>Fin</th><th>Objectif marathon</th><th>VMA km/h</th><th>FC max</th><th>Allures /km</th><th>Séances</th></tr>${lignes}</table></div>`;
  const vues=new Set();
  const cartes=SAISONS.map(sa=>{ const an=String(sa.annee), d=datesSaison(an), n=horsDates(an,d);
    const P=L.filter(p=>p.debut<=d.fin&&finDe(p)>=d.debut).reverse(); P.forEach(p=>vues.add(p.id));
    const lignes=(S.ajoutPeriode===an?ajout(an):'')+P.map(p=>ligne(p,an,d)).join('');
    return `<div class="card saisonc"><div class="row tete"><h3>Saison ${esc(an)}</h3>
        <label>Début <input type="date" data-saison="${an}" data-borne="debut" value="${esc(d.debut)}" min="${an}-01-01" max="${an}-12-31"></label>
        <label>Fin <input type="date" data-saison="${an}" data-borne="fin" value="${esc(d.fin)}" min="${an}-01-01" max="${an}-12-31"></label>
        ${n?`<span class="badge">${n} séance(s) hors de ces dates, conservées</span>`:''}
        ${!sa.creee&&saisonsReglees()[an]?lien('data-dates-archive',an,'rétablir les dates de l\'archive'):''}
        <span class="spacer"></span>${sa.creee?`<button class="btn mini" data-suppr-saison="${an}">Supprimer la saison</button>`:''}<button class="btn" data-ajouter="${an}">+ Ajouter une période</button></div>
      ${lignes? table(lignes) : '<p class="muted small">Aucune période de préparation dans cette saison.</p>'}</div>`; }).join('');
  const orphelines=L.filter(p=>!vues.has(p.id)).reverse();
  const retirees=etatPeriodes().retirees.length;
  const prochaine=Math.max(...SAISONS.map(x=>Number(x.annee)))+1;
  return `<h3 class="titre-section">Saisons et préparations</h3>
    <p class="small muted" style="margin:0 0 10px">Définissez les dates de chaque saison et ses périodes de préparation : objectif, objectif marathon, VMA et FC max. Chaque séance prend les allures de la période qui contient sa date ; la période sans date de fin court jusqu'à aujourd'hui.</p>
    <div class="row" style="margin-bottom:12px"><span class="spacer"></span><label class="small muted">Nouvelle saison <input type="number" id="nsan" value="${prochaine}" style="width:84px"></label><button class="btn" id="nsok">+ Ajouter la saison</button><button class="btn" id="alexp">Exporter allures.json</button></div>
    ${cartes}${orphelines.length?`<div class="card saisonc"><div class="row tete"><h3>Hors des saisons</h3></div>${table(orphelines.map(p=>ligne(p,String(p.saison),datesSaison(p.saison))).join(''))}</div>`:''}
    ${retirees?`<p class="small">${lien('data-restaurer','1',`Rétablir ${retirees} période(s) supprimée(s)`)}</p>`:''}
    ${courbeAllures(L)}`;
}
function courbeAllures(L){
  const pts=L.filter(p=>p.am_temps||p.vma_kmh); const n=pts.length; if(n<2) return '';
  const W=900,H=150,X=50,T=14,B=30; const x=i=>X+i*(W-2*X)/(n-1);
  const am=pts.map(p=>p.am_temps? toSec(p.am_temps)/42.195 : null); const ams=am.filter(v=>v); const amin=Math.min(...ams)-8, amax=Math.max(...ams)+8;
  const vm=pts.map(p=>Number(p.vma_kmh)||null); const vmin=Math.min(...vm.filter(Boolean))-0.4, vmax=Math.max(...vm.filter(Boolean))+0.4;
  const mid=T+(H-T-B)/2; const ya=v=>T+8+(v-amin)/(amax-amin)*(mid-T-16); const yv=v=>H-B-6-(v-vmin)/(vmax-vmin)*(H-B-mid-14);
  const line=(arr,y,col)=>{ const ix=arr.map((v,i)=>v==null?null:i).filter(i=>i!=null); let segs=''; for(let k=1;k<ix.length;k++){ const i=ix[k-1], j=ix[k]; segs+=`<line x1="${x(i)}" y1="${y(arr[i])}" x2="${x(j)}" y2="${y(arr[j])}" stroke="${col}" stroke-width="2"${j>i+1?' stroke-dasharray="5 4" opacity=".6"':''}/>`; } return segs+arr.map((v,i)=>v==null?'':`<circle cx="${x(i)}" cy="${y(v)}" r="4" fill="${col}"><title>${col==='#c62828'?'Objectif marathon '+paceStr(3600/v)+'/km':'VMA '+v+' km/h'}</title></circle>`).join(''); };
  return `<div class="card"><h3>Évolution de la VMA et de l'objectif marathon</h3><svg viewBox="0 0 ${W} ${H}" style="width:100%;height:${H}px">${line(am,ya,'#c62828')}${line(vm,yv,'#1976d2')}
    ${pts.map((p,i)=>`<text x="${x(i)}" y="${H-10}" text-anchor="middle">${esc(String(p.debut).slice(0,7))}</text>${am[i]?`<text x="${x(i)}" y="${ya(am[i])-8}" text-anchor="middle" style="fill:#c62828">${paceStr(3600/am[i])}</text>`:''}${vm[i]?`<text x="${x(i)}" y="${yv(vm[i])+16}" text-anchor="middle" style="fill:#1976d2">${nf(vm[i],1)}</text>`:''}`).join('')}
    <text x="4" y="12" style="fill:#c62828">Objectif marathon /km (pointillés : périodes sans objectif marathon)</text><text x="4" y="${mid+4}" style="fill:#1976d2">VMA km/h</text></svg></div>`;
}
// enregistre un changement de périodes après contrôle des chevauchements et annonce des séances qui changent de période
function modifierPeriodes(etat, controler, question){
  const avant=S.allures.periodes, apres=listePeriodes(etat);
  for(const id of controler){ const p=apres.find(x=>x.id===id); if(!p) continue;
    if(!p.debut||(p.fin&&p.fin<p.debut)){ alert('La date de fin doit suivre la date de début.'); return false; }
    const autre=apres.find(o=>o.id!==id&&o.debut<=finDe(p)&&finDe(o)>=p.debut);
    if(autre){ alert(`« ${p.nom} » chevaucherait « ${autre.nom} » (${autre.debut} → ${autre.fin||'aujourd\'hui'}).`); return false; } }
  const de=(L,d)=>{ const p=periodeAu(d,L); return p?p.id:''; };
  const n=Object.values(S.infos).reduce((a,i)=>a+i.seances.filter(d=>de(avant,d)!==de(apres,d)).length,0);
  const texte=[question, n?`${n} séance(s) changeront de période, donc d'allures affichées.`:''].filter(Boolean).join('\n');
  if(texte&&!confirm(texte+'\nContinuer ?')) return false;
  store.set('nolio_allures_edit',etat.edits); store.set('nolio_periodes_ajout',etat.ajouts); store.set('nolio_periodes_retirees',etat.retirees);
  rafraichirPeriodes(); return true;
}
function bindSaisons(main, rer){
  const tous=(sel,fn)=>main.querySelectorAll(sel).forEach(el=>fn(el));
  const changer=(id,champ,valeur)=>{ const e=etatPeriodes(); e.edits[id]={...(e.edits[id]||{}), [champ]:valeur}; modifierPeriodes(e, champ==='debut'||champ==='fin'?[id]:[]); rer(); };
  tous('[data-pp]',i=>i.onchange=()=>{ const champ=i.dataset.champ; let v=i.value.trim();
    if(champ==='vma_kmh'||champ==='fc_max_bpm'){ v=Number(v); if(!(v>0)) return rer(); }
    if(champ==='am_temps'){ if(v&&!toSec(v)){ alert('Objectif marathon : format h:mm:ss'); return rer(); } v=v||null; }
    if(champ==='fin') v=v||null;
    if((champ==='nom'||champ==='debut')&&!v) return rer();
    changer(i.dataset.pp,champ,v); });
  tous('[data-ouvrir]',b=>b.onclick=()=>changer(b.dataset.ouvrir,'fin',null));
  tous('[data-fermer]',b=>b.onclick=()=>{ const p=periodById(b.dataset.fermer), jour=ymd(new Date()); changer(p.id,'fin',jour<p.debut?p.debut:jour); });
  tous('[data-retablir]',b=>b.onclick=()=>{ const e=etatPeriodes(); delete e.edits[b.dataset.retablir]; modifierPeriodes(e,[b.dataset.retablir]); rer(); });
  tous('[data-suppr]',b=>b.onclick=()=>{ const p=periodById(b.dataset.suppr), e=etatPeriodes(); if(p.ajoutee) e.ajouts=e.ajouts.filter(x=>x.id!==p.id); else e.retirees=[...e.retirees,p.id]; delete e.edits[p.id]; modifierPeriodes(e,[],`Supprimer la période « ${p.nom} » ? Les séances sont conservées.`); rer(); });
  tous('[data-restaurer]',b=>b.onclick=()=>{ const e=etatPeriodes(), ids=e.retirees; e.retirees=[]; modifierPeriodes(e,ids); rer(); });
  tous('[data-ajouter]',b=>b.onclick=()=>{ S.ajoutPeriode=b.dataset.ajouter; rer(); const i=$('#apnom'); if(i) i.focus(); });
  if($('#apno')) $('#apno').onclick=()=>{ S.ajoutPeriode=null; rer(); };
  if($('#apok')) $('#apok').onclick=()=>{ const v=x=>$(x).value.trim(); const nom=v('#apnom'), debut=v('#apdeb'), fin=v('#apfin')||null, am=v('#apam'), act=S.allures.actuel||{};
    if(!nom||!debut) return alert('Le nom et la date de début sont obligatoires.'); if(am&&!toSec(am)) return alert('Objectif marathon : format h:mm:ss');
    const p={id:'p-'+Date.now().toString(36), nom, debut, fin, objectif:v('#apobj'), vma_kmh:Number(v('#apvma'))||act.vma_kmh, fc_max_bpm:Number(v('#apfc'))||act.fc_max_bpm, am_temps:am||null, source:'Ajoutée dans l\'application ('+new Date().toLocaleDateString('fr-FR')+')'};
    const e=etatPeriodes(); e.ajouts=[...e.ajouts,p];
    // la période restée ouverte se termine la veille de la nouvelle
    const ouverte=S.allures.periodes.find(x=>!x.fin&&x.debut<debut); const controles=[p.id];
    if(ouverte){ e.edits[ouverte.id]={...(e.edits[ouverte.id]||{}), fin:veille(debut)}; controles.push(ouverte.id); }
    if(modifierPeriodes(e,controles,ouverte?`« ${ouverte.nom} » se terminera le ${veille(debut)}.`:'')){ S.ajoutPeriode=null; rer(); } };
  // saisons
  const appliquer=()=>{ rafraichirPeriodes(); rer(); };
  tous('[data-saison]',i=>i.onchange=()=>{ const an=i.dataset.saison, avant=datesSaison(an), d={...avant, [i.dataset.borne]:i.value};
    if(!d.debut||!d.fin||d.debut>d.fin||d.debut.slice(0,4)!==an||d.fin.slice(0,4)!==an){ alert(`Les dates de la saison ${an} doivent rester dans l'année, la fin après le début.`); return rer(); }
    const n=horsDates(an,d); if(n>horsDates(an,avant)&&!confirm(`${n} séance(s) seront hors des dates de la saison ; elles sont conservées. Continuer ?`)) return rer();
    const r=saisonsReglees(); r[an]={...(r[an]||{}), debut:d.debut, fin:d.fin}; store.set('nolio_saisons',r); appliquer(); });
  tous('[data-dates-archive]',b=>b.onclick=()=>{ const r=saisonsReglees(); delete r[b.dataset.datesArchive]; store.set('nolio_saisons',r); appliquer(); });
  $('#nsok').onclick=()=>{ const an=Number($('#nsan').value); if(!Number.isInteger(an)||an<1990||an>2100) return alert('Année attendue, par exemple 2027.');
    if(SAISONS.some(x=>Number(x.annee)===an)) return alert(`La saison ${an} existe déjà.`);
    const r=saisonsReglees(); r[an]={debut:an+'-01-01', fin:an+'-12-31', creee:true}; store.set('nolio_saisons',r); completerSaisons(); S.infos[an]=infoDe(squelette(SAISONS.find(x=>Number(x.annee)===an))); appliquer(); };
  tous('[data-suppr-saison]',b=>b.onclick=()=>{ const an=b.dataset.supprSaison; if(!confirm(`Supprimer la saison ${an} ? Les périodes et les séances planifiées sont conservées.`)) return;
    const r=saisonsReglees(); delete r[an]; store.set('nolio_saisons',r); completerSaisons(); delete S.infos[an]; if(S.allData) delete S.allData[an];
    if(annee()===an) changeSaison(SAISONS[0].annee,'#/allures'); else appliquer(); });
  tous('[data-algo]',a=>a.onclick=ev=>{ ev.preventDefault(); const p=periodById(a.dataset.algo), an=a.dataset.an; if(!p) return; const d=datesSaison(an), mois=(p.debut>d.debut?p.debut:d.debut).slice(0,7); if(an===annee()){ S.month=mois; location.hash='#/calendrier'; } else { S.pendingMonth=mois; changeSaison(an,'#/calendrier'); } });
  $('#alexp').onclick=()=>{ const A=clone(S.allures); [...A.periodes, A.actuel].filter(Boolean).forEach(p=>{ delete p.modifie; delete p.ajoutee; }); A.genere_le=ymd(new Date()); download('allures.json', A); };
  bindPaceView(main, rer);
}
function renderSideBadge(){ const f=document.querySelector('nav.side .foot'); if(!f) return; const b=f.querySelector('.badge'); if(paramsModified()&&!b){ f.insertAdjacentHTML('beforeend','<br><span class="badge">Zones modifiées</span>'); } if(!paramsModified()&&b) b.remove(); }

boot();
