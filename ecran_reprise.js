/* AGN FINANCE Web — écran « Reprise de données » (administrateur, agence où AGN Finance a activé la reprise)
 * Étapes : choisir la source et les fichiers → aperçu et contrôle des soldes → sauvegarde obligatoire → import par lots → rapport.
 */
const REPRISE = { tables: null, resultat: null, controle: null, source: 'CM', mode: 'EN_COURS' };
const LOTS_REPRISE = [['utilisateurs', 'Utilisateurs'], ['conditions', 'Produits'], ['clients', 'Clients'], ['contrats', 'Contrats'], ['carnets', 'Carnets'],
  ['cartes', 'Cartes'], ['operations', 'Cotisations et soldes d\'ouverture'], ['avances', 'Avances'], ['comptes', 'Comptes et caisses']];

function chargerScript(src) {
  return new Promise((ok, ko) => {
    if (document.querySelector(`script[data-src="${src}"]`)) return ok();
    const s = document.createElement('script');
    s.src = src; s.dataset.src = src; s.onload = ok; s.onerror = () => ko(new Error('Impossible de charger ' + src + ' (connexion nécessaire)'));
    document.head.appendChild(s);
  });
}

/** Lit des fichiers .xlsx (un par table) et renvoie { NomTable: [ {colonne: texte} ] }. */
async function lireFichiersReprise(fichiers, progression, source) {
  await chargerScript('lib/xlsx.full.min.js');
  const out = {};
  for (const f of fichiers) {
    const nom = f.name.replace(/\.(xlsx|xls)$/i, '');
    if (progression) progression('Lecture de ' + f.name + '…');
    await new Promise((r) => setTimeout(r, 20));
    const wb = XLSX.read(await f.arrayBuffer(), { cellDates: true });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
    if (!rows.length) continue;
    const ent = rows[0].map(String);
    out[nom] = rows.slice(1).map((r) => {
      const o = {};
      ent.forEach((h, i) => {
        let v = r[i];
        if (v instanceof Date) { const iso = v.toISOString(); v = iso.slice(0, 10) + (iso.slice(11, 19) === '00:00:00' ? '' : ' ' + iso.slice(11, 19)); }
        o[h] = v === undefined || v === null ? '' : String(v);
      });
      return o;
    });
  }
  // noms de fichiers sans tenir compte des majuscules (ex. typeContrat.xlsx)
  const attendus = AGN_REPRISE_SOURCES[source || 'CM'].fichiers;
  Object.keys(out).forEach((k) => { const a = attendus.find((x) => x.toLowerCase() === k.toLowerCase()); if (a && a !== k) { out[a] = out[k]; delete out[k]; } });
  return out;
}

/** Crée et télécharge un classeur Excel à partir de feuilles { nom: [[cellule…]] } (une cellule peut être { f, v }). */
async function telechargerExcelReprise(feuilles, nomFichier) {
  await chargerScript('lib/xlsx.full.min.js');
  const wb = XLSX.utils.book_new();
  Object.keys(feuilles).forEach((nom) => {
    const ws = XLSX.utils.aoa_to_sheet(feuilles[nom]);
    const larg = [];
    feuilles[nom].forEach((l) => l.forEach((c, i) => { const t = String(c && typeof c === 'object' ? c.v : c === undefined || c === null ? '' : c).length; larg[i] = Math.max(larg[i] || 8, Math.min(60, t + 2)); }));
    ws['!cols'] = larg.map((w) => ({ wch: w }));
    XLSX.utils.book_append_sheet(wb, ws, nom.slice(0, 31));
  });
  XLSX.writeFile(wb, nomFichier);
}
const nomFichierSur = (t) => String(t).replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').trim();
const metaReprise = () => ({ agence: REPRISE.cible.agence, code: REPRISE.cible.code, environnement: REPRISE.cible.environnement,
  source: (AGN_REPRISE_SOURCES[REPRISE.source] || {}).nom || REPRISE.source, date: new Date().toISOString().slice(0, 16).replace('T', ' ') });
const blocCible = () => {
  const c = REPRISE.cible, test = c.environnement === 'TEST';
  return `<div class="alerte ${test ? '' : 'rouge'}" id="rp-cible" style="border-left:6px solid ${test ? '#e67e00' : '#c0392b'}">
    <b>Vous importez dans : ${esc(c.agence || 'Agence')} (${esc(c.code || 'sans code')})</b><br>Environnement : <b>${test ? 'TEST' : 'PRODUCTION'}</b>
    <div class="doux">${test ? 'Environnement d\'essai : rien de ce qui est fait ici n\'affecte la production.' : 'Environnement réel : les clients, les cartes et les soldes importés seront utilisés par les collecteurs.'}</div></div>`;
};

const dateDuJour = () => new Date().toISOString().slice(0, 10);
const tronque = (l, n) => l.slice(0, n);

VUES.reprise = () => {
  const actif = ecranActif();
  titre('Reprise de données');
  afficher('<p class="doux">Chargement…</p>');
  apiOk('reprise_etat').then((e) => { if (actif()) dessinerReprise(e); })
    .catch((er) => afficher(`<div class="alerte rouge">${esc(er.message)}</div>`));
};

function dessinerReprise(etat) {
  REPRISE.cible = { agence: etat.agence, code: etat.code, environnement: etat.environnement, classeur: etat.classeur || { clients: 0, cartes: 0, utilisateurs: [], adogbe_actif: false } };
  if (!etat.active) {
    afficher(`<div class="carte"><b>Reprise non activée</b>
      <p>La reprise des données d'une ancienne application est réservée à AGN Finance. Elle s'active dans le classeur de l'agence (paramètre <code>reprise_active</code>).</p></div>`);
    return;
  }
  const histo = etat.reprises.slice().reverse().map((r) => `<div class="ligne"><div><b>${esc(r.id)}</b> · ${esc(r.source)} · ${esc(r.mode === 'HISTORIQUE' ? 'historique complet' : 'cartes en cours')}
      <div class="doux">${esc(r.date)} · ${esc(r.statut)}${r.sauvegarde_nom ? ' · ' + esc(r.sauvegarde_nom) : ''}</div></div>
      <span>${r.statut === 'IMPORTEE' ? `<button class="btn second" data-fiche="${esc(r.id)}">Fiche et écarts (Excel)</button> ` : ''}${r.statut !== 'RESTAUREE' && r.sauvegarde_id ? `<button class="btn second" data-restaurer="${esc(r.id)}">Restaurer la sauvegarde</button>` : ''}</span></div>`).join('');
  afficher(`
    ${blocCible()}
    <div class="carte">
      <b>1. Source et fichiers</b>
      <label>Ancienne application</label>
      <select id="rp-source"><option value="CM">Contrat Manager</option><option value="WD">WinDev AGN</option></select>
      <label>À reprendre</label>
      <select id="rp-mode"><option value="EN_COURS">Cartes en cours seulement (conseillé)</option><option value="HISTORIQUE">Historique complet : cartes en cours, clôturées, expirées et résiliées (lecture seule)</option></select>
      <div id="rp-ado" style="display:none"><label>Services adogbè de WinDev (identifiants séparés par des virgules, facultatif)</label>
      <input id="rp-svc" placeholder="ex. 9, 12"><div class="doux">Ces contrats sont repris comme contrats adogbè. Sans bouquet de même nom dans l'agence, ils sont rattachés à un « bouquet de migration », à régulariser avant la livraison.</div></div>
      <label>Fichiers exportés (.xlsx, un par table)</label>
      <div class="doux" id="rp-liste"></div>
      <input type="file" id="rp-fichiers" accept=".xlsx,.xls" multiple>
      <button class="btn" id="rp-analyser" style="margin-top:8px">Analyser les fichiers</button>
      <div id="rp-etat" class="doux"></div>
    </div>
    <div id="rp-apercu"></div>
    <div class="carte"><b>Reprises précédentes</b>${histo || '<p class="doux">Aucune.</p>'}</div>`);
  const listeFichiers = () => { $('#rp-liste').textContent = 'Tables attendues : ' + AGN_REPRISE_SOURCES[$('#rp-source').value].fichiers.filter((x) => x !== 'Prestations').join(', ') + '.'; };
  const choixSource = () => { listeFichiers(); $('#rp-ado').style.display = $('#rp-source').value === 'WD' ? '' : 'none'; };
  $('#rp-source').addEventListener('change', choixSource); choixSource();
  $('#rp-analyser').addEventListener('click', (ev) => action(ev.currentTarget, async () => {
    const f = $('#rp-fichiers').files;
    if (!f.length) throw new Error('Choisissez les fichiers exportés');
    REPRISE.source = $('#rp-source').value; REPRISE.mode = $('#rp-mode').value;
    const msg = (t) => { $('#rp-etat').textContent = t; };
    REPRISE.tables = await lireFichiersReprise(Array.from(f), msg, REPRISE.source);
    const pb = agnRepriseVerifier(REPRISE.source, REPRISE.tables);
    if (pb.length) { $('#rp-apercu').innerHTML = `<div class="alerte rouge"><b>Fichiers incomplets</b><br>${pb.map(esc).join('<br>')}</div>`; msg(''); return; }
    REPRISE.toutes = REPRISE.tables; REPRISE.agence_source = null;
    const ags = agnRepriseAgences(REPRISE.source, REPRISE.tables);
    msg('');
    if (ags.length > 1) { choixAgenceSource(ags); return; }   // v4.4 : plusieurs agences dans les fichiers : l'administrateur choisit
    $('#rp-apercu').innerHTML = '';
    await analyserReprise();
  }));
  surClic('[data-fiche]', (b) => action(b, async () => {
    const rp = etat.reprises.find((x) => x.id === b.dataset.fiche) || {};
    const e = await apiOk('reprise_ecarts', {});
    const feuilles = agnRepriseClasseurEcarts(e.analyse, { agence: e.agence, code: e.code, environnement: e.environnement, source: rp.source === 'WD' ? 'WinDev AGN' : 'Contrat Manager', date: rp.date || '' });
    feuilles['Fiche d\'import'] = ficheImportLignes(rp, e);
    await telechargerExcelReprise(feuilles, nomFichierSur('Fiche import ' + (e.agence || '') + ' ' + rp.id) + '.xlsx');
  }));
  surClic('[data-restaurer]', (b) => action(b, async () => {
    const mot = prompt('Cette action remet le classeur dans l\'état d\'avant l\'import ' + b.dataset.restaurer + '. Tout ce qui a été saisi depuis est perdu. Tapez RESTAURER pour confirmer :');
    if (mot !== 'RESTAURER') return;
    await apiOk('reprise_restaurer', { reprise_id: b.dataset.restaurer, confirmation: 'RESTAURER' });
    toast('Sauvegarde restaurée. Reconnectez-vous si besoin.', 8000);
    aller('reprise', {}, true);
  }));
}

/** Analyse les tables chargées (déjà filtrées sur l'agence source s'il y en avait plusieurs). */
async function analyserReprise() {
  $('#rp-etat').textContent = 'Analyse…';
  await new Promise((r) => setTimeout(r, 20));
  REPRISE.resultat = (REPRISE.source === 'WD' ? agnRepriseWD : agnRepriseCM)(REPRISE.tables, { mode: REPRISE.mode, date_import: dateDuJour(), services_adogbe: $('#rp-svc').value.split(/[,;\s]+/).filter(Boolean) });
  if (REPRISE.agence_source) REPRISE.resultat.resume.agence_source = REPRISE.agence_source;
  REPRISE.controle = agnRepriseControle(REPRISE.resultat);
  $('#rp-etat').textContent = '';
  apercuReprise();
}

/** Plusieurs agences dans les fichiers : choisir celle qu'on importe dans l'agence où l'on est connecté. */
function choixAgenceSource(ags) {
  const lib = (a) => `Agence ${a.id}${a.nom ? ' — ' + a.nom : ''} : ${fmt(a.clients)} clients, ${fmt(a.cartes)} cartes, ${fmt(a.collecteurs)} collecteurs`;
  $('#rp-apercu').innerHTML = `<div class="carte" id="rp-choix-ag"><b>Agence source</b>
    <div class="doux">Les fichiers contiennent ${ags.length} agences. Choisissez celle à importer dans l'agence où vous êtes connecté ; les données des autres ne sont pas reprises.</div>
    <select id="rp-ag">${ags.map((a) => `<option value="${esc(a.id)}">${esc(lib(a))}</option>`).join('')}</select>
    ${ags.sans_agence ? `<div class="alerte orange">${fmt(ags.sans_agence)} client(s) n'ont aucun compte dans une agence : ils ne sont repris dans aucune agence.</div>` : ''}
    <button class="btn" id="rp-ag-go" style="margin-top:8px">Analyser cette agence</button></div>`;
  $('#rp-ag-go').addEventListener('click', (ev) => action(ev.currentTarget, async () => {
    const a = ags.find((x) => x.id === $('#rp-ag').value);
    REPRISE.tables = agnRepriseFiltrerAgence(REPRISE.source, REPRISE.toutes, a.id);
    REPRISE.agence_source = `Agence ${a.id}${a.nom ? ' — ' + a.nom : ''} (${a.clients} clients dans les fichiers, ${ags.length} agences)`;
    await analyserReprise();
  }));
}

function apercuReprise() {
  const r = REPRISE.resultat, c = REPRISE.controle, s = r.resume;
  const nonGeres = Object.keys(r.exclus.cartes_produit_non_gere).map((k) => `${esc(k)} : ${r.exclus.cartes_produit_non_gere[k]}`).join(' · ') || 'aucun';
  $('#rp-apercu').innerHTML = `
    <div class="carte">
      <b>2. Aperçu avant import</b>
      <div class="grille">
        <div><div class="doux">Clients</div><div class="gros">${fmt(s.clients)}</div></div>
        <div><div class="doux">Cartes reprises</div><div class="gros">${fmt(s.cartes)}</div></div>
        <div><div class="doux">Contrats</div><div class="gros">${fmt(s.contrats)}</div></div>
        <div><div class="doux">Collecteurs</div><div class="gros">${fmt(s.utilisateurs)}</div></div>
        <div><div class="doux">Cotisations</div><div class="gros">${fmt(s.operations)}</div></div>
        <div><div class="doux">Avances</div><div class="gros">${fmt(s.avances)}</div></div>
      </div>
      <p class="doux">${r.adogbe ? `Contrats adogbè repris : <b>${r.adogbe}</b> (rattachés au bouquet de même nom, sinon à un bouquet de migration à régulariser).<br>` : ''}Exclues : ${r.exclus.cartes_resiliees} résiliées, ${r.exclus.cartes_cloturees} clôturées, ${r.exclus.cartes_expirees} expirées.<br>
      Produits non gérés par l'application (non repris) : ${nonGeres}.${r.exclus.paiements_annules ? `<br>Paiements annulés écartés : ${r.exclus.paiements_annules} lignes (le paiement et son annulation).` : ''}</p>
    </div>
    <div class="carte">
      <b>Contrôle des soldes</b>
      <p>Soldes des comptes tontine et épargne égaux à ceux de l'ancienne application : <b>${fmt(c.comptes_rapproches - c.ecarts)}</b> sur ${fmt(c.comptes_rapproches)} comptes.</p>
      <p class="doux">Soldes d'ouverture créés : ${fmt(c.ouvertures ? c.ouvertures.nb : 0)} clients (avances et régularisations déjà passées dans l'ancienne application).</p>
      ${c.sans_carte_porteuse ? `<div class="alerte">${c.sans_carte_porteuse} client(s) ont un solde mais aucune carte active pour le porter : leur solde est conservé dans l'onglet ComptesRepris, à traiter avec vous.</div>` : ''}
      <p class="doux">Hors périmètre (produits non gérés) : ${c.comptes_hors_perimetre} comptes, solde ${fmt(c.solde_hors_perimetre)} ${SYMB}, conservés dans ComptesRepris.<br>
      Comptes internes de l'agence : ${c.comptes_internes} (solde ${fmt(c.solde_internes)} ${SYMB}). Caisses : ${c.caisses} (solde ${fmt(c.solde_caisses)} ${SYMB}).</p>
      ${r.avertissements.length ? `<details><summary>${r.avertissements.length} avertissement(s)</summary><div class="doux">${tronque(r.avertissements, 30).map(esc).join('<br>')}${r.avertissements.length > 30 ? '<br>…' : ''}</div></details>` : ''}
    </div>
    ${blocControleClients()}
    ${blocListeControle()}
    <div class="carte">
      <b>3. Sauvegarde puis import</b>
      <p class="doux">Une sauvegarde horodatée du classeur est créée dans le Drive d'AGN Finance. L'import ne commence que si elle est confirmée.</p>
      <label class="ligne"><span><input type="checkbox" id="rp-cible-ok"> <b>Je confirme : j'importe dans ${esc(REPRISE.cible.agence || 'cette agence')} (${esc(REPRISE.cible.code || 'sans code')}), environnement ${REPRISE.cible.environnement === 'TEST' ? 'TEST' : 'PRODUCTION'}</b></span></label>
      <label>Tapez IMPORTER pour confirmer</label><input id="rp-confirm" autocomplete="off">
      <button class="btn" id="rp-go" style="margin-top:8px">Sauvegarder et importer</button>
      <div id="rp-avance" class="doux"></div>
    </div>
    <div id="rp-rapport"></div>`;
  $('#rp-go').addEventListener('click', (ev) => action(ev.currentTarget, lancerImportReprise));
  $('#rp-ecarts-xlsx').addEventListener('click', (ev) => action(ev.currentTarget, async () => {
    const feuilles = agnRepriseClasseurEcarts(agnRepriseAnalyseEcarts(REPRISE.resultat), metaReprise());
    await telechargerExcelReprise(feuilles, nomFichierSur('Analyse des ecarts ' + (REPRISE.cible.agence || '')) + '.xlsx');
  }));
}

/** Liste de contrôle avant l'import réel : chaque ligne est OK, à vérifier ou bloquante. */
function listeControleReprise() {
  const r = REPRISE.resultat, c = REPRISE.controle, cl = REPRISE.cible.classeur, l = [];
  const ok = (t) => l.push({ n: 'ok', t }), av = (t) => l.push({ n: 'av', t }), ko = (t) => l.push({ n: 'ko', t });
  ok('La reprise est activée dans cette agence.');
  REPRISE.agence_source ? ok('Agence source choisie : ' + REPRISE.agence_source + '. Les autres agences des fichiers ne sont pas reprises.') : ok('Une seule agence dans les fichiers : rien à choisir.');
  REPRISE.cible.environnement === 'TEST' ? ok('Environnement TEST : vous pouvez recommencer sans risque.') : av('Environnement PRODUCTION : une sauvegarde est créée avant l\'import ; vérifiez le nom de l\'agence ci-dessus.');
  if (r.adogbe > 0) cl.adogbe_actif ? ok(r.adogbe + ' contrat(s) adogbè à reprendre et l\'adogbè est activé.') : ko(r.adogbe + ' contrat(s) adogbè à reprendre mais l\'adogbè n\'est pas activé dans cette agence : activez « adogbe_actif » dans les paramètres avant l\'import.');
  cl.clients ? av('Le classeur contient déjà ' + fmt(cl.clients) + ' client(s) et ' + fmt(cl.cartes) + ' carte(s) : les clients identiques seront signalés comme doublons.') : ok('Le classeur ne contient encore aucun client.');
  const deja = r.utilisateurs.filter((u) => (cl.utilisateurs || []).includes(String(u.login).toLowerCase())).length;
  deja ? av(deja + ' collecteur(s) ont déjà le même identifiant : ils sont conservés, sans nouveau mot de passe.') : ok('Aucun identifiant de collecteur n\'existe déjà.');
  c.ecarts === 0 ? ok('Après les soldes d\'ouverture, les soldes sont égaux à ceux de l\'ancienne application.') : av(fmt(c.ecarts) + ' compte(s) ont encore un écart de solde (voir le contrôle des soldes).');
  c.sans_carte_porteuse ? av(c.sans_carte_porteuse + ' client(s) ont un solde mais pas de carte active : à traiter à la main (liste dans l\'Excel des écarts).') : ok('Tous les clients avec un solde ont une carte active.');
  const k = REPRISE.controleClients, nk = k ? k.corr.length + k.inv.length + k.dbl.length : 0;
  nk ? av(nk + ' point(s) sur les clients à valider (téléphones, doublons) : cochez « J\'ai vérifié ces points ».') : ok('Aucun numéro de téléphone ni doublon à corriger.');
  const fr = cl.frais;
  if (fr) {
    // frais des nouveaux contrats (v4.3) : l'historique importé n'est pas modifié ; les nouvelles cartes suivent le paramétrage de l'agence
    const sans = fr.produits.filter((x) => x.regime === 'AUCUN' || !x.montant);
    fr.produits.length && !sans.length ? ok('Frais de carnet des nouvelles cartes : ' + fr.produits.map((x) => x.code + ' ' + fmt(x.montant) + ' ' + SYMB + '').join(', ') + '.')
      : av('Frais de carnet à renseigner' + (sans.length ? ' pour : ' + sans.map((x) => x.code).join(', ') : '') + ' (Paramètres, ou « Reprendre les frais du groupe »).');
    fr.ouverture > 0 ? ok('Frais d\'ouverture des nouveaux clients : ' + fmt(fr.ouverture) + ' ' + SYMB + '' + (fr.ouverture_depuis ? ' (clients créés à partir du ' + fr.ouverture_depuis + ')' : '') + ', en plus du carnet. Les clients importés ne les paient pas.')
      : av('Frais d\'ouverture des nouveaux clients non renseignés : aucun nouveau client n\'en paiera (voir « Reprendre les frais du groupe »).');
    fr.adogbe.regime !== 'AUCUN' && fr.adogbe.montant > 0 ? ok('Frais de carnet adogbè : ' + fmt(fr.adogbe.montant) + ' ' + SYMB + '.') : (r.adogbe > 0 || cl.adogbe_actif) && av('Frais de carnet adogbè non renseignés.');
    av('Rappel : les frais de service des nouvelles cartes suivent le barème de l\'agence (' + (fr.produits.length ? fr.produits.map((x) => x.code + ' ' + (x.service === 'AUCUN' ? 'aucun' : x.service.toLowerCase())).join(', ') : 'aucun produit') + '). Vérifiez-le avant la mise en production.');
  }
  REPRISE.mode === 'HISTORIQUE' ? av('Mode historique : les cartes clôturées, expirées et résiliées sont aussi reprises (lecture seule).') : ok('Mode « cartes en cours » (conseillé).');
  return l;
}
function blocListeControle() {
  const l = listeControleReprise(), ico = { ok: '✅', av: '⚠️', ko: '❌' };
  REPRISE.bloquants = l.filter((x) => x.n === 'ko').length;
  return `<div class="carte"><b>Liste de contrôle avant l'import</b>
    ${l.map((x) => `<div class="ligne"><span>${ico[x.n]} ${esc(x.t)}</span></div>`).join('')}
    ${REPRISE.bloquants ? '<div class="alerte rouge">Corrigez les points ❌ avant d\'importer.</div>' : '<p class="doux">Aucun point bloquant. Les points ⚠️ sont à lire, ils n\'empêchent pas l\'import.</p>'}
    <button class="btn second" id="rp-ecarts-xlsx">Télécharger l'analyse des écarts (Excel)</button>
    <div class="doux">Un écart par client, avec les totaux par collecteur. Rien n'est écrit dans le classeur.</div></div>`;
}

/** Lignes de la feuille « Fiche d'import ». */
function ficheImportLignes(rp, e) {
  const res = rp.resume || {}, ctl = rp.controle || {};
  return [['Fiche d\'import ' + (rp.id || '')], [],
    ['Agence', e.agence || ''], ['Code', e.code || ''], ['Environnement', e.environnement || ''], ['Source', rp.source === 'WD' ? 'WinDev AGN' : 'Contrat Manager'],
    ['Mode', rp.mode === 'HISTORIQUE' ? 'Historique complet' : 'Cartes en cours'], ['Date', rp.date || ''], ['Par', rp.par || ''], ['Statut', rp.statut || ''],
    ['Sauvegarde', rp.sauvegarde_nom || ''], ['Agence source', res.agence_source || 'Une seule agence dans les fichiers'], [],
    ['Clients', res.clients || 0], ['Contrats', res.contrats || 0], ['Carnets', res.carnets || 0], ['Cartes', res.cartes || 0], ['Cotisations et soldes d\'ouverture', res.operations || 0],
    ['Avances', res.avances || 0], ['Collecteurs', res.utilisateurs || 0], ['Comptes', res.comptes || 0], [],
    ['Comptes rapprochés', ctl.comptes_rapproches || 0], ['Comptes avec un écart restant', ctl.ecarts || 0], ['Soldes d\'ouverture créés', (ctl.ouvertures || {}).nb || 0],
    ['Clients avec solde sans carte active', ctl.sans_carte_porteuse || 0]];
}

/** Contrôle des clients avant import : numéros à corriger, numéros invalides, doublons dans le fichier source. */
function controleClientsReprise() {
  const corr = [], inv = [], dbl = [], vus = {};
  REPRISE.resultat.clients.forEach((c) => {
    const brut = String(c.telephone || '').trim();
    if (brut) {
      const t = controleTel(brut);
      if (t.ok && t.numero !== brut) corr.push({ ref: c.ref, nom: `${c.nom} ${c.prenom || ''}`.trim(), avant: brut, apres: t.numero });
      else if (!t.ok) inv.push({ ref: c.ref, nom: `${c.nom} ${c.prenom || ''}`.trim(), tel: brut, erreur: t.erreur });
    }
    const cle = [c.nom, c.prenom, brut].join('|').toLowerCase();
    if (brut && vus[cle]) dbl.push({ ref: c.ref, nom: `${c.nom} ${c.prenom || ''}`.trim(), tel: brut, garde: vus[cle] });
    else if (brut) vus[cle] = c.ref;
  });
  return { corr, inv, dbl };
}
function blocControleClients() {
  const k = REPRISE.controleClients = controleClientsReprise();
  const n = k.corr.length + k.inv.length + k.dbl.length;
  if (!n) return '<div class="carte"><b>Contrôle des clients</b><p>Aucun numéro à corriger, aucun doublon dans le fichier.</p></div>';
  return `<div class="carte"><b>Contrôle des clients : ${n} point(s) à valider</b>
    <p class="doux">Rien n'est écrit avant votre validation. Décochez une correction pour garder le numéro d'origine.</p>
    ${k.corr.length ? `<h4>Numéros corrigés automatiquement (${k.corr.length})</h4>${k.corr.map((d) => `<label class="ligne"><span><input type="checkbox" class="rp-c" data-ref="${esc(d.ref)}" checked> ${esc(d.nom)} : ${esc(d.avant)} → <b>${esc(d.apres)}</b></span></label>`).join('')}` : ''}
    ${k.inv.length ? `<h4>Numéros invalides (${k.inv.length})</h4><div class="doux">Saisissez le bon numéro, ou laissez tel quel (gardé et signalé).</div>${k.inv.map((d) => `<div class="ligne"><span>${esc(d.nom)} <span class="doux">${esc(d.erreur)}</span></span><input class="rp-i" data-ref="${esc(d.ref)}" value="${esc(d.tel)}" style="width:140px"></div>`).join('')}` : ''}
    ${k.dbl.length ? `<h4>Doublons dans le fichier (${k.dbl.length})</h4><div class="doux">Même nom, prénom et numéro. Coché = ce client n'est pas importé (avec ses cartes).</div>${k.dbl.map((d) => `<label class="ligne"><span><input type="checkbox" class="rp-x" data-ref="${esc(d.ref)}" checked> ${esc(d.nom)} ${esc(d.tel)}</span></label>`).join('')}` : ''}
    <label class="ligne"><span><input type="checkbox" id="rp-valide"> <b>J'ai vérifié ces points</b></span></label></div>`;
}
function appliquerControleReprise() {
  const k = REPRISE.controleClients; if (!k || !(k.corr.length + k.inv.length + k.dbl.length)) return;
  if (!$('#rp-valide').checked) throw new Error('Cochez « J\'ai vérifié ces points » pour continuer');
  const r = REPRISE.resultat, par = {};
  r.clients.forEach((c) => { par[c.ref] = c; });
  k.corr.forEach((d) => { const e = document.querySelector(`.rp-c[data-ref="${CSS.escape(d.ref)}"]`); if (e && !e.checked) par[d.ref].telephone = d.avant; });
  document.querySelectorAll('.rp-i').forEach((e) => { const c = par[e.dataset.ref], v = e.value.trim(); if (c && v) { const t = controleTel(v); c.telephone = t.ok ? t.numero : v; } });
  const exclus = new Set(Array.from(document.querySelectorAll('.rp-x')).filter((e) => e.checked).map((e) => e.dataset.ref));
  if (exclus.size) {
    r.clients = r.clients.filter((c) => !exclus.has(c.ref));
    ['contrats', 'carnets', 'cartes', 'operations', 'avances', 'comptes'].forEach((t) => { r[t] = r[t].filter((x) => !exclus.has(x.client_ref)); });
    r.resume.clients = r.clients.length; r.resume.cartes = r.cartes.length; r.resume.contrats = r.contrats.length;
  }
}

async function lancerImportReprise() {
  if (REPRISE.bloquants) throw new Error('Corrigez d\'abord les points ❌ de la liste de contrôle');
  if (!$('#rp-cible-ok').checked) throw new Error('Cochez la confirmation de l\'agence cible');
  if ($('#rp-confirm').value.trim().toUpperCase() !== 'IMPORTER') throw new Error('Tapez IMPORTER pour confirmer');
  appliquerControleReprise();
  const avance = (t) => { $('#rp-avance').innerHTML = t; };
  const r = REPRISE.resultat;
  avance('Création de la sauvegarde…');
  const sv = await apiOk('reprise_sauvegarde', { source: REPRISE.source, mode: REPRISE.mode });
  avance(`Sauvegarde créée ✅ ${esc(sv.sauvegarde.nom)} — vous pouvez continuer`);
  await new Promise((x) => setTimeout(x, 800));
  const bilan = {};
  for (const [table, lib] of LOTS_REPRISE) {
    const rows = r[table] || [];
    bilan[table] = { ajoutes: 0, ignores: 0, ecrases: 0, erreurs: [], doublons: [], motsdepasse: [], telephones_corriges: [], telephones_invalides: [] };
    for (let i = 0; i < rows.length; i += 300) {
      avance(`Import : ${esc(lib)} ${Math.min(i + 300, rows.length)} / ${rows.length}`);
      const res = await apiOk('reprise_lot', { reprise_id: sv.reprise_id, table, rows: rows.slice(i, i + 300), ecraser: false });
      const c = res.compte;
      ['ajoutes', 'ignores', 'ecrases'].forEach((k) => { bilan[table][k] += c[k]; });
      ['erreurs', 'doublons', 'motsdepasse', 'telephones_corriges', 'telephones_invalides'].forEach((k) => bilan[table][k].push(...(c[k] || [])));
    }
  }
  await apiOk('reprise_cloture', { reprise_id: sv.reprise_id, resume: r.resume, controle: REPRISE.controle, avertissements: r.avertissements });
  avance('Import terminé ✅');
  rapportReprise(sv, bilan);
}

function rapportReprise(sv, bilan) {
  const erreurs = Object.keys(bilan).reduce((n, k) => n + bilan[k].erreurs.length, 0);
  const doublons = bilan.clients.doublons;
  const mdp = bilan.utilisateurs.motsdepasse;
  const telOk = bilan.clients.telephones_corriges, telKo = bilan.clients.telephones_invalides;
  $('#rp-rapport').innerHTML = `
    <div class="carte">
      <b>4. Rapport d'import</b>
      <table class="tab"><tr><th>Données</th><th>Importées</th><th>Déjà présentes</th><th>Erreurs</th></tr>
      ${LOTS_REPRISE.map(([k, lib]) => `<tr><td>${esc(lib)}</td><td>${fmt(bilan[k].ajoutes + bilan[k].ecrases)}</td><td>${fmt(bilan[k].ignores)}</td><td>${bilan[k].erreurs.length}</td></tr>`).join('')}</table>
      ${erreurs ? `<details><summary>${erreurs} erreur(s)</summary><div class="doux">${LOTS_REPRISE.flatMap(([k]) => bilan[k].erreurs).slice(0, 40).map(esc).join('<br>')}</div></details>` : '<p>Aucune erreur.</p>'}
      ${telOk.length ? `<div class="alerte verte"><b>${telOk.length} numéro(s) de téléphone mis au bon format</b>
        <details><summary>Voir</summary><div class="doux">${telOk.slice(0, 60).map((d) => esc(d.nom + ' : ' + d.avant + ' → ' + d.apres)).join('<br>')}</div></details></div>` : ''}
      ${telKo.length ? `<div class="alerte rouge"><b>${telKo.length} numéro(s) de téléphone invalide(s)</b> : gardés tels quels, à corriger depuis l'écran « Numéros de téléphone ».
        <details><summary>Voir</summary><div class="doux">${telKo.slice(0, 60).map((d) => esc(d.nom + ' : ' + d.telephone)).join('<br>')}</div></details></div>` : ''}
      ${doublons.length ? `<div class="alerte"><b>${doublons.length} doublon(s)</b> : ces clients existent déjà (même nom, prénom et téléphone) et n'ont pas été modifiés.
        <details><summary>Voir</summary><div class="doux">${doublons.slice(0, 40).map((d) => esc(d.nom + ' ' + d.prenom + ' ' + d.telephone + ' → ' + d.existant)).join('<br>')}</div></details>
        <button class="btn second" id="rp-ecraser">Rattacher et mettre à jour ces clients</button></div>` : ''}
      <button class="btn second" id="rp-fiche">Fiche d'import et écarts (Excel)</button>
      <p class="doux">Sauvegarde : ${esc(sv.sauvegarde.nom)} (${esc(sv.reprise_id)}). En cas de problème, utilisez « Restaurer la sauvegarde » dans la liste des reprises.</p>
    </div>
    ${mdp.length ? `<div class="carte"><b>Mots de passe provisoires des collecteurs</b>
      <p class="alerte">Notez-les maintenant : ils ne seront plus affichés. Chaque collecteur doit se connecter avec, puis le changer.</p>
      <table class="tab"><tr><th>Identifiant</th><th>Nom</th><th>Mot de passe</th><th>Actif</th></tr>
      ${mdp.map((m) => `<tr><td>${esc(m.login)}</td><td>${esc(m.nom)}</td><td><code>${esc(m.mdp)}</code></td><td>${esc(m.actif)}</td></tr>`).join('')}</table>
      <button class="btn second" id="rp-copier">Copier la liste</button> <button class="btn second" id="rp-mdp-xlsx">Télécharger la liste (Excel)</button></div>` : ''}`;
  const b = $('#rp-copier');
  if (b) b.addEventListener('click', () => { navigator.clipboard.writeText(mdp.map((m) => `${m.login}\t${m.nom}\t${m.mdp}`).join('\n')).then(() => toast('Liste copiée')); });
  const bx = $('#rp-mdp-xlsx');
  if (bx) bx.addEventListener('click', (ev) => action(ev.currentTarget, () => telechargerExcelReprise({ 'Mots de passe provisoires': [['Identifiant', 'Nom', 'Mot de passe provisoire', 'Actif']].concat(mdp.map((m) => [m.login, m.nom, m.mdp, m.actif])),
    'Lisez-moi': [['Agence : ' + (REPRISE.cible.agence || '') + ' (' + (REPRISE.cible.code || '') + '), environnement ' + REPRISE.cible.environnement], ['Chaque collecteur se connecte avec ce mot de passe provisoire puis doit le changer. Gardez ce fichier en lieu sûr et supprimez-le après distribution.']] },
    nomFichierSur('Mots de passe provisoires ' + (REPRISE.cible.agence || '')) + '.xlsx')));
  const bf = $('#rp-fiche');
  if (bf) bf.addEventListener('click', (ev) => action(ev.currentTarget, async () => {
    const e = await apiOk('reprise_ecarts', {});
    const rp = { id: sv.reprise_id, source: REPRISE.source, mode: REPRISE.mode, date: metaReprise().date, par: '', statut: 'IMPORTEE', sauvegarde_nom: sv.sauvegarde.nom, resume: REPRISE.resultat.resume, controle: REPRISE.controle };
    const feuilles = agnRepriseClasseurEcarts(e.analyse, { agence: e.agence, code: e.code, environnement: e.environnement, source: metaReprise().source, date: rp.date });
    feuilles['Fiche d\'import'] = ficheImportLignes(rp, e);
    await telechargerExcelReprise(feuilles, nomFichierSur('Fiche import ' + (e.agence || '') + ' ' + sv.reprise_id) + '.xlsx');
  }));
  const e = $('#rp-ecraser');
  if (e) e.addEventListener('click', (ev) => action(ev.currentTarget, async () => {
    const refs = new Set(doublons.map((d) => d.ref));
    const rows = REPRISE.resultat.clients.filter((c) => refs.has(c.ref));
    const res = await apiOk('reprise_lot', { reprise_id: sv.reprise_id, table: 'clients', rows, ecraser: true });
    toast(res.compte.ecrases + ' client(s) rattachés');
  }));
}
