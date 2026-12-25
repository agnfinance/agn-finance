/* AGN FINANCE Web — espace client. Le client arrive par le QR code de sa carte : espace.html?a=<agence>&j=<code secret>.
   v5.41 : code PIN, détail des cartes ouvertes, demandes (retrait, changement de mise, résiliation) avec note vocale. */
'use strict';
(function () {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let SYMB = 'F', PIN = '', vocal = '', enreg = null;
  const fmt = (n) => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const dateFr = (s) => s ? String(s).slice(0, 10).split('-').reverse().join('/') : '';
  const LIB = { COTISATION: 'Versement', ACOMPTE_CARNET: 'Acompte carnet', FRAIS_OUVERTURE: 'Frais d\'ouverture', FRAIS_CARNET: 'Frais de carnet', DEBOURSEMENT: 'Déboursement', COMMISSION: 'Commission' };
  const LIBD = { RETRAIT: 'Retrait', MISE: 'Changement de mise', RESILIATION: 'Résiliation' };
  const LIBS = { EN_ATTENTE: 'en attente', ACCEPTEE: 'acceptée', REFUSEE: 'refusée', EXPIRE: 'expirée' };
  const LIBP = { COTISATION: 'Cotisation', CREDIT: 'Remboursement de crédit', EPARGNE: 'Épargne', ABO_ESPACE: 'Abonnement : mon espace client', ABO_ALERTES: 'Abonnement : alertes WhatsApp', ABO_SMS: 'Abonnement : alertes SMS' };
  const LIBPS = { A_VALIDER: 'en attente de validation', ENREGISTRE: 'enregistré', A_VERIFIER: 'à vérifier par l\'agence', REFUSE: 'refusé', ECHEC: 'échec', EN_ATTENTE: 'en attente de votre validation', EXPIRE: 'non confirmé', PAYE_NON_INSCRIT: 'payé : votre agence va l\'inscrire' };
  const LIBM = { QR: 'Scanner le QR de l\'agence et saisir la référence', DEMANDE: 'Recevoir une demande de paiement sur mon téléphone', LIEN: 'Payer avec un lien' };
  const LIBC = { OUVERTES: 'ouverte', PLEINES: 'pleine', EN_ATTENTE: 'en attente de validation', TERMINEES: 'terminée' };
  const q = new URLSearchParams(location.search);
  const cfg = (window.AGN_CONFIG && window.AGN_CONFIG.agences) || [];
  const ag = cfg.find((a) => a.code === q.get('a')) || (cfg.length === 1 ? cfg[0] : null);
  const vue = $('#vue');
  const erreur = (m) => { vue.innerHTML = `<div class="alerte rouge">${esc(m)}</div>`; };
  if (!ag || !q.get('j')) { erreur('Lien non valide. Scannez de nouveau le QR code de votre carnet.'); return; }
  if (!navigator.onLine) { erreur('Pas de connexion Internet. Réessayez quand le réseau est revenu.'); return; }
  const appel = (action, extra) => fetch(ag.url, { method: 'POST', body: JSON.stringify(Object.assign({ action, jeton: q.get('j'), pin: PIN }, extra || {})), headers: { 'Content-Type': 'text/plain;charset=utf-8' } }).then((r) => r.json());

  let CODE_MODIFIE = false;
  function saisiePin(msg) {
    vue.innerHTML = `<div class="carte"><b>Votre code PIN</b><p class="doux">Code à 4 chiffres donné par votre agence.</p>
      ${msg ? `<div class="alerte rouge">${esc(msg)}</div>` : ''}
      <label for="pin">Code PIN</label><input id="pin" type="password" inputmode="numeric" maxlength="4" autocomplete="off">
      <button class="btn plein" id="okpin">Entrer</button></div>`;
    $('#okpin').onclick = () => { PIN = $('#pin').value; charger(); };
  }

  function grille(g) { return `<div style="display:grid;grid-template-columns:repeat(6,1fr);gap:4px;margin:6px 0">${g.map((e) => `<span title="${esc(dateFr(e.date))}" style="text-align:center;padding:5px 0;border-radius:6px;font-size:12px;background:${e.statut === 'PAYEE' ? '#d9efe3' : e.statut === 'RETARD' ? '#f6d5d5' : '#ececec'}">${e.n}</span>`).join('')}</div><div class="doux">Vert : payée · rouge : en retard · gris : à venir</div>`; }

  function detail(c) {
    const d = c.detail; if (!d) return '';
    return `<div class="detail-carte" data-d="${esc(c.id)}" hidden>
      ${d.grille ? `<h3>Grille des échéances</h3>${grille(d.grille)}` : ''}
      ${d.historique ? `<h3>Historique de cette carte</h3><table>${d.historique.map((o) => `<tr><td>${dateFr(o.date)}</td><td>${o.annulation ? 'Annulation : ' : ''}${esc(LIB[o.type] || o.type)}</td><td class="n">${fmt(o.montant)}</td></tr>`).join('') || '<tr><td class="doux">Aucune opération</td></tr>'}</table>` : ''}
      ${d.frais_payes !== undefined ? `<div class="ligne"><span>Frais payés</span><b>${fmt(d.frais_payes)} ${SYMB}</b></div>${d.dette_frais ? `<div class="alerte rouge">Dette de frais : ${fmt(d.dette_frais)} ${SYMB}</div>` : ''}` : ''}
      ${d.reste !== undefined ? `<div class="ligne"><span>Reste à cotiser</span><b>${fmt(d.reste)} ${SYMB}</b></div><div class="doux">Fin prévue le ${dateFr(d.date_fin)}</div>` : ''}</div>`;
  }

  function afficherEspace(r) {
    SYMB = r.devise_symbole || 'F';
    const a = (c) => r.champs.indexOf(c) !== -1;
    document.title = `Espace de ${r.client.nom.trim()}`;
    if (r.logo && /^(data:|https:)/.test(r.logo)) { const b = document.getElementById('barre'); if (b && !document.getElementById('logo-ent')) { const i = document.createElement('img'); i.id = 'logo-ent'; i.alt = ''; i.src = r.logo; b.insertBefore(i, b.firstChild); } }
    const ouv = r.cartes.filter((c) => c.classe === 'OUVERTES');
    const infoCode = CODE_MODIFIE ? '<div class="alerte">Code modifié.</div>' : ''; CODE_MODIFIE = false;
    vue.innerHTML = `${infoCode}${r.pin_actif && r.pin_defaut ? `<div class="carte"><b>Choisissez votre code PIN</b><div class="doux">Choisissez un code personnel pour protéger votre espace.</div>
        <input id="npin" type="password" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="4 chiffres"><button class="btn plein" id="chpin">Enregistrer mon code</button> <button class="btn second" id="plustard">Plus tard</button><div id="pinmsg"></div></div>` : ''}
      <div class="carte"><b>${esc(r.client.nom)}</b><div class="doux">${esc(r.agence.nom)}${r.agence.telephone ? ' · ' + esc(r.agence.telephone) : ''}</div>
        ${r.collecteur ? `<div class="doux">Votre collecteur : ${esc(r.collecteur)}</div>` : ''}
        <div class="doux">Chiffres au ${dateFr(r.mis_a_jour)} (dernière synchronisation de votre agence)</div>
        ${a('SOLDES') && r.solde_epargne !== undefined ? `<div class="ligne" style="margin-top:8px"><span>Compte épargne</span><b>${fmt(r.solde_epargne)} ${SYMB}</b></div>` : ''}</div>
      ${blocAbo(r)}
      ${r.cartes.map((c) => `<div class="carte"><b>${esc(c.libelle)}</b> <span class="doux">carte n° ${esc(c.numero)} · ${esc(LIBC[c.classe] || '')}</span>
        <div class="doux">du ${dateFr(c.date_debut)} au ${dateFr(c.date_fin)}</div>
        ${c.classe === 'EN_ATTENTE' ? '<div class="alerte">En attente de validation par votre agence.</div>' : `
        ${a('MISES') ? `<div class="ligne"><span>Mises versées</span><b>${c.pcn}/${c.nb_echeances}</b></div><div class="barre-progres"><i style="width:${Math.min(100, Math.round(100 * c.pcn / Math.max(1, c.nb_echeances)))}%"></i></div>
          <div class="doux">Mise : ${fmt(c.mise_tontine)}${c.mise_epargne ? ' + épargne ' + fmt(c.mise_epargne) : ''} ${SYMB} par jour</div>
          ${c.retard ? `<div class="alerte rouge">Retard : ${fmt(c.retard)} ${SYMB}</div>` : ''}` : ''}
        ${a('SOLDES') ? `<div class="ligne"><span>Déjà versé</span><b>${fmt((c.cotise_tontine || 0) + (c.cotise_epargne || 0))} ${SYMB}</b></div>` : ''}
        ${a('CARNET') && c.carnet_numero !== undefined ? `<div class="doux">Carnet ${esc(c.carnet_numero)} : ${c.carnet_frais_paye ? 'soldé' : (c.carnet_acompte ? 'acompte de ' + fmt(c.carnet_acompte) + ' ' + SYMB + ' sur ' + fmt(c.carnet_montant) + ' ' + SYMB : 'frais à payer')}</div>` : ''}
        ${c.detail ? `<button class="btn second" data-voir="${esc(c.id)}">Voir le détail</button>${detail(c)}` : (r.acces && r.acces.detail === 'ABONNEMENT' && c.classe === 'OUVERTES' ? '<div class="doux">Le détail de la carte (grille, historique) est réservé aux abonnés.</div>' : '')}`}</div>`).join('')}
      ${a('OPERATIONS') && r.operations ? `<h3>Dernières opérations</h3><table>${r.operations.map((o) => `<tr><td>${dateFr(o.date)}</td><td>${o.annulation ? 'Annulation : ' : ''}${esc(LIB[o.type] || o.type)}</td><td class="n">${fmt(o.montant)}</td></tr>`).join('') || '<tr><td class="doux">Aucune opération</td></tr>'}</table>` : ''}
      ${blocPaiement(r.paiement)}
      <h3>Mes demandes</h3>
      ${r.demandes.map((d) => `<div class="carte"><b>${esc(LIBD[d.type] || d.type)}</b>${d.montant ? ' · ' + fmt(d.montant) + ' ' + SYMB : ''} <span class="doux">${dateFr(d.date)}</span>
        <div>${esc(LIBS[d.statut] || d.statut)}${d.motif ? ' — ' + esc(d.motif) : ''}</div></div>`).join('') || '<p class="doux">Aucune demande.</p>'}
      ${r.acces && r.acces.demandes !== 'OUI' ? (r.acces.demandes === 'ABONNEMENT' ? '<div class="carte"><b>Faire une demande</b><div class="alerte">Les demandes (retrait, changement de mise, résiliation) sont réservées aux abonnés. Abonnez-vous dans « Payer depuis mon téléphone » pour les utiliser.</div></div>' : '') : `<div class="carte"><b>Faire une demande</b><div class="doux">Votre agence traite votre demande et vous répond ici. Rien n'est fait automatiquement.</div>
        <label for="dt">Que souhaitez-vous ?</label><select id="dt">${r.demandes_actives ? '<option value="RETRAIT">Retirer de l\'épargne</option>' : ''}${ouv.length ? '<option value="MISE">Changer ma mise</option><option value="RESILIATION">Résilier ma carte</option>' : ''}</select>
        <div id="dcarte"><label for="dk">Carte</label><select id="dk">${ouv.map((c) => `<option value="${esc(c.id)}">${esc(c.libelle)} n° ${esc(c.numero)}</option>`).join('')}</select></div>
        <div id="dmont"><label for="dm" id="dml">Montant</label><input id="dm" inputmode="numeric"></div>
        ${r.vocal && window.MediaRecorder ? '<button class="btn second" id="mic">Enregistrer une note vocale (30 s)</button> <span class="doux" id="micmsg"></span>' : ''}
        <div id="dmsg"></div><button class="btn plein" id="denv">Envoyer ma demande</button></div>`}
      <p class="doux">Pour toute question, contactez votre agence.</p>`;
    document.querySelectorAll('[data-voir]').forEach((b) => { b.onclick = () => { const d = document.querySelector(`[data-d="${b.dataset.voir}"]`); d.hidden = !d.hidden; b.textContent = d.hidden ? 'Voir le détail' : 'Masquer le détail'; }; });
    const type = $('#dt'); const maj = () => { if (!type) return; const t = type.value; $('#dcarte').hidden = t === 'RETRAIT'; $('#dmont').hidden = t === 'RESILIATION'; $('#dml').textContent = t === 'MISE' ? 'Nouvelle mise souhaitée' : 'Montant'; };
    if (type) { type.onchange = maj; maj(); }
    if ($('#chpin')) { $('#chpin').onclick = () => { appel('espace_pin_changer', { nouveau_pin: $('#npin').value }).then((x) => { if (x.ok) { PIN = $('#npin').value; CODE_MODIFIE = true; charger(); } else $('#pinmsg').innerHTML = `<div class="alerte rouge">${esc(x.erreur)}</div>`; }); }; $('#plustard').onclick = () => { $('#chpin').closest('.carte').remove(); }; }
    if ($('#mic')) $('#mic').onclick = micro;
    brancherPaiement(r.paiement || {});
    brancherAlertes(r);
    if ($('#denv')) $('#denv').onclick = () => {
      const t = type.value;
      appel('espace_demande', { type: t, montant: $('#dm').value, carte_id: $('#dk').value, vocal }).then((x) => {
        if (!x.ok) { $('#dmsg').innerHTML = `<div class="alerte rouge">${esc(x.erreur)}</div>`; return; }
        vocal = ''; charger();
      }).catch(() => { $('#dmsg').innerHTML = '<div class="alerte rouge">Service injoignable. Réessayez plus tard.</div>'; });
    };
  }

  function blocAbo(r) {
    const a = r.abo || {}, ac = r.acces || {}, l = [];
    const ferme = Object.keys(ac).filter((k) => ac[k] === 'ABONNEMENT');
    if (a.espace && a.espace.fin) l.push(`<div class="alerte" style="background:#e3f3ea">Abonnement actif jusqu'au ${dateFr(a.espace.fin)} : toutes les fonctions sont ouvertes.</div>`);
    else if (a.espace && a.espace.provisoire) l.push(`<div class="alerte">${a.espace.provisoire.source === 'ESSAI' ? 'Essai gratuit' : 'Accès complet maintenu'} jusqu'au ${dateFr(a.espace.provisoire.fin)}. Ensuite certaines fonctions seront réservées aux abonnés.</div>`);
    else if (ferme.length) l.push('<div class="alerte">Votre accès est gratuit : vous voyez votre solde, vos cartes et vos dernières opérations. Le détail des cartes, les demandes et le paiement depuis le téléphone sont réservés aux abonnés. Abonnez-vous dans « Payer depuis mon téléphone ».</div>');
    const carteAl = (al, nom, p) => {   // p : préfixe des identifiants (al / sm)
      if (!al || !al.propose) return;
      if (al.fin && al.suspendu) l.push(`<div class="carte"><b>Alertes ${nom} suspendues</b><div>Votre abonnement court jusqu'au ${dateFr(al.fin)}. Vous ne recevez plus de messages.</div><button class="btn plein" id="${p}react">Réactiver les alertes</button><div id="${p}msg"></div></div>`);
      else if (al.fin) l.push(`<div class="carte"><b>Alertes ${nom}</b><div>Actives jusqu'au ${dateFr(al.fin)} : reçu après chaque versement, rappel d'échéance et de retard.</div><button class="btn second" id="${p}stop">Arrêter les alertes</button><div class="doux">Vous pourrez les réactiver tant que votre abonnement court.</div><div id="${p}msg"></div></div>`);
      else if (al.gratuit) l.push(`<div class="carte"><b>Alertes ${nom} (gratuites)</b><div class="doux">Recevez un message ${nom} après chaque versement et avant vos échéances.</div><label><input type="checkbox" id="${p}ok"> J'accepte de recevoir des messages ${nom} de mon agence</label><button class="btn plein" id="${p}start">Activer les alertes</button><div id="${p}msg"></div></div>`);
      else l.push(`<div class="carte"><b>Alertes ${nom}</b><div class="doux">Reçu après chaque versement, rappel d'échéance et de retard. ${al.prix.MOIS ? fmt(al.prix.MOIS) + ' ' + SYMB + ' par mois' : ''}${al.prix.MOIS && al.prix.AN ? ' · ' : ''}${al.prix.AN ? fmt(al.prix.AN) + ' ' + SYMB + ' par an' : ''}. Abonnez-vous dans « Payer depuis mon téléphone ».</div></div>`);
    };
    carteAl(a.alertes, 'WhatsApp', 'al'); carteAl(a.sms, 'SMS', 'sm');
    return l.join('');
  }
  function brancherAlertes(r) {
    [['al', 'ALERTES'], ['sm', 'SMS']].forEach(([p, type]) => {
      const go = (corps) => appel('espace_abonner', Object.assign({ type }, corps)).then((x) => { if (x.ok) charger(); else $('#' + p + 'msg').innerHTML = `<div class="alerte rouge">${esc(x.erreur)}</div>`; });
      if ($('#' + p + 'start')) $('#' + p + 'start').onclick = () => go({ formule: 'MOIS', accepte: !!$('#' + p + 'ok').checked });
      if ($('#' + p + 'stop')) $('#' + p + 'stop').onclick = () => go({ arreter: true });
      if ($('#' + p + 'react')) $('#' + p + 'react').onclick = () => go({ reactiver: true });
    });
  }

  function blocPaiement(o) {
    if (!o || !o.actif) return '';
    const abo = o.abonnements || []; o.tous = (o.types || []).concat(abo.map((a) => 'ABO_' + a.type));
    o.cibles = Object.assign({}, o.cibles); abo.forEach((a) => { o.cibles['ABO_' + a.type] = a.formules.map((f) => ({ id: f.id, libelle: `${f.libelle} : ${fmt(f.montant)} ${SYMB}`, montant: f.montant })); });
    const recentes = (o.recentes || []).map((x) => `<div class="ligne"><span>${dateFr(x.date)} · ${esc(LIBP[x.type] || x.type)}${x.operateur ? ' · ' + esc(x.operateur) : ''}</span><b>${fmt(x.montant)} ${SYMB}</b></div><div class="doux">${esc(LIBPS[x.statut] || x.statut)}${x.recu ? ' · reçu ' + esc(x.recu) : ''}${x.motif ? ' — ' + esc(x.motif) : ''}</div>${x.statut === 'EN_ATTENTE' || x.statut === 'EXPIRE' ? `<div class="liste-boutons">${x.lien ? `<a class="btn" href="${esc(x.lien)}" target="_blank" rel="noopener">Ouvrir le lien</a>` : ''}<button class="btn second" data-pstat="${esc(x.id)}">Vérifier mon paiement</button></div>` : ''}`).join('');
    if (!o.modes.length || !o.tous.length) return recentes ? `<h3>Mes paiements</h3><div class="carte">${recentes}</div>` : '';
    return `<h3>Payer depuis mon téléphone</h3><div class="carte">
      ${o.modes.length > 1 ? `<label for="pmode">Comment payer ?</label><select id="pmode">${o.modes.map((x) => `<option value="${x.mode}">${esc(LIBM[x.mode] || x.mode)}</option>`).join('')}</select>` : ''}
      <label for="pt">Que voulez-vous payer ?</label><select id="pt">${o.tous.map((t) => `<option value="${t}">${esc(LIBP[t] || t)}</option>`).join('')}</select>
      <label for="pc">Pour</label><select id="pc"></select>
      <label for="pm">Montant (${esc(SYMB)})</label><input id="pm" inputmode="numeric"><div class="doux" id="pminmax">Entre ${fmt(o.min)} et ${fmt(o.max)} ${esc(SYMB)}</div>
      <div id="pfrais" class="alerte" hidden></div>
      <div id="pop"><label for="po">Opérateur</label><select id="po"></select></div>
      <div id="ptel"><label for="ptelin">Numéro à débiter</label><input id="ptelin" inputmode="tel" value="${esc(o.telephone || '')}"></div>
      <div id="pqrbloc"><div id="pcompte" class="doux"></div><button class="btn second" id="pqr">Afficher le QR de l'agence</button><div id="pqrimg"></div>
        <p class="doux">1. Payez ce montant à l'agence avec l'application de votre opérateur. 2. Saisissez ici la référence de la transaction.</p>
        <label for="pr" id="prl">Référence de la transaction</label><input id="pr" autocapitalize="characters" autocomplete="off"></div>
      <div id="pmsg"></div><button class="btn plein" id="penv">J'ai payé</button>
      ${recentes ? `<h3>Mes paiements</h3>${recentes}` : ''}</div>`;
  }
  let sondage = null;
  function suivrePaiement(id, msgEl) {
    clearInterval(sondage); let n = 0;
    const verifier = () => appel('espace_paiement_statut', { id }).then((x) => {
      if (!x.ok) { clearInterval(sondage); return; }
      if (x.statut !== 'EN_ATTENTE' || ++n > 24) { clearInterval(sondage); charger(); } else if (msgEl) msgEl.innerHTML = '<div class="alerte">En attente de votre validation sur le téléphone…</div>';
    }).catch(() => {});
    sondage = setInterval(verifier, 5000);
  }
  function brancherPaiement(o) {
    if (!$('#pt')) { document.querySelectorAll('[data-pstat]').forEach((b) => { b.onclick = () => { b.disabled = true; appel('espace_paiement_statut', { id: b.dataset.pstat }).then(() => charger()); }; }); return; }
    const modeEl = $('#pmode'), mode = () => (modeEl ? modeEl.value : o.modes[0].mode), cfg = () => o.modes.find((x) => x.mode === mode());
    const majPrix = () => {   // abonnement : le prix est fixé par l'agence
      const abo = /^ABO_/.test($('#pt').value), c = (o.cibles[$('#pt').value] || []).find((x) => x.id === $('#pc').value);
      $('#pm').readOnly = abo; $('#pminmax').hidden = abo; if (abo && c) $('#pm').value = c.montant; else if (!abo && $('#pm').readOnly === false && $('#pm').dataset.abo) $('#pm').value = '';
      $('#pm').dataset.abo = abo ? '1' : ''; majFrais();
    };
    const majC = () => { $('#pc').innerHTML = (o.cibles[$('#pt').value] || []).map((c) => `<option value="${esc(c.id)}">${esc(c.libelle)}</option>`).join(''); majPrix(); };
    const majO = () => { const x = cfg().operateurs.find((y) => y.code === $('#po').value); $('#pcompte').textContent = mode() === 'QR' && x && x.compte ? x.compte : ''; $('#pqrimg').innerHTML = ''; };
    const majFrais = () => {
      const montant = Math.floor(Number($('#pm').value) || 0), frais = o.frais_client && mode() !== 'QR' ? Math.ceil(montant * o.frais_pct / 100) : 0, z = $('#pfrais');
      z.hidden = !frais; z.textContent = frais ? `Vous paierez ${fmt(montant + frais)} ${SYMB} : ${fmt(montant)} ${SYMB} + ${fmt(frais)} ${SYMB} de frais du prestataire de paiement.` : '';
      return montant + frais;
    };
    const majMode = () => {
      const m = mode();
      $('#po').innerHTML = cfg().operateurs.map((x) => `<option value="${esc(x.code)}">${esc(x.code)}</option>`).join('');
      $('#pop').hidden = m === 'LIEN'; $('#ptel').hidden = m !== 'DEMANDE'; $('#pqrbloc').hidden = m !== 'QR';
      $('#prl').textContent = 'Référence de la transaction' + (cfg().reference_obligatoire ? '' : ' (facultatif)');
      $('#penv').textContent = m === 'QR' ? 'J\'ai payé' : m === 'DEMANDE' ? 'Envoyer la demande sur mon téléphone' : 'Obtenir mon lien de paiement';
      majO(); majFrais();
    };
    $('#pc').onchange = majPrix; $('#pt').onchange = majC; $('#po').onchange = majO; $('#pm').oninput = majFrais; if (modeEl) modeEl.onchange = majMode; majC(); majMode();
    document.querySelectorAll('[data-pstat]').forEach((b) => { b.onclick = () => { b.disabled = true; appel('espace_paiement_statut', { id: b.dataset.pstat }).then(() => charger()); }; });
    $('#pqr').onclick = () => appel('espace_qr', { operateur: $('#po').value }).then((x) => { $('#pqrimg').innerHTML = x.ok && x.data ? `<img src="${x.data}" alt="QR de l'agence" style="max-width:100%;margin-top:8px;border-radius:8px">` : '<div class="alerte">QR non disponible : utilisez l\'identifiant marchand ci-dessus.</div>'; });
    $('#penv').onclick = () => {
      const m = mode(), corps = { mode: m, type: $('#pt').value, cible_id: $('#pc').value, montant: $('#pm').value, operateur: m === 'LIEN' ? '' : $('#po').value };
      if (m === 'QR') corps.reference = $('#pr').value; else { corps.total_accepte = majFrais(); if (m === 'DEMANDE') corps.telephone = $('#ptelin').value; }
      $('#penv').disabled = true;
      appel('espace_paiement', corps).then((x) => {
        $('#penv').disabled = false;
        if (!x.ok) { $('#pmsg').innerHTML = `<div class="alerte rouge">${esc(x.erreur)}</div>`; return; }
        if (x.statut === 'EN_ATTENTE') {
          $('#pmsg').innerHTML = `<div class="alerte">${esc(x.message)}${x.lien ? ` <a class="btn" href="${esc(x.lien)}" target="_blank" rel="noopener">Ouvrir le lien</a>` : ''}</div>`;
          $('#penv').disabled = true; suivrePaiement(x.id, null); if (x.lien) window.open(x.lien, '_blank', 'noopener'); return;
        }
        charger();
      }).catch(() => { $('#penv').disabled = false; $('#pmsg').innerHTML = '<div class="alerte rouge">Service injoignable. Réessayez plus tard.</div>'; });
    };
  }

  function micro() {
    const msg = $('#micmsg');
    if (enreg) { enreg.stop(); return; }
    navigator.mediaDevices.getUserMedia({ audio: true }).then((flux) => {
      const morceaux = []; enreg = new MediaRecorder(flux);
      enreg.ondataavailable = (e) => morceaux.push(e.data);
      enreg.onstop = () => {
        flux.getTracks().forEach((t) => t.stop()); clearTimeout(arret);
        const blob = new Blob(morceaux, { type: enreg.mimeType || 'audio/webm' }); enreg = null; $('#mic').textContent = 'Enregistrer une note vocale (30 s)';
        const fr = new FileReader(); fr.onload = () => { vocal = fr.result; msg.textContent = 'Note vocale prête.'; }; fr.readAsDataURL(blob);
      };
      const arret = setTimeout(() => { if (enreg) enreg.stop(); }, 30000);
      enreg.start(); $('#mic').textContent = 'Arrêter l\'enregistrement'; msg.textContent = 'Enregistrement…';
    }).catch(() => { msg.textContent = 'Microphone non autorisé.'; });
  }

  function charger() {
    appel('espace_client').then((r) => {
      if (r.pin_requis) { saisiePin(PIN ? r.erreur : ''); return; }
      if (!r.ok) { erreur(r.erreur || 'Erreur'); return; }
      afficherEspace(r);
    }).catch(() => erreur('Service injoignable pour le moment. Réessayez plus tard.'));
  }
  charger();
})();
