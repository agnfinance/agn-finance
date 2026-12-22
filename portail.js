/* AGN FINANCE Web — portail de paiement client (v5.26). Le client arrive par un lien signé donné par AGN Finance. */
'use strict';
(function () {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const dateFr = (s) => s ? String(s).slice(0, 10).split('-').reverse().join('/') : '';
  const q = new URLSearchParams(location.search);
  const cfg = window.AGN_CONFIG || {};
  const vue = $('#vue');
  const erreur = (m) => { vue.innerHTML = `<div class="alerte rouge">${esc(m)}</div>`; };
  const ETAT = { ACTIF: 'Active', GRACE: 'Expirée, période de grâce en cours', EXPIRE: 'Expirée', SUSPENDU: 'Suspendue', EN_ATTENTE: 'En attente de paiement' };
  const base = { portee: q.get('p'), cible: q.get('c'), sig: q.get('s') };
  const appel = (o) => fetch(cfg.maitre_url, { method: 'POST', body: JSON.stringify(Object.assign({}, base, o)), headers: { 'Content-Type': 'text/plain;charset=utf-8' } }).then((r) => r.json());
  if (!cfg.maitre_url || !base.sig) { erreur('Lien non valide. Demandez-en un nouveau à AGN Finance.'); return; }
  if (!navigator.onLine) { erreur('Pas de connexion Internet. Réessayez quand le réseau est revenu.'); return; }
  appel({ action: 'portail_etat' }).then((r) => {
    if (!r.ok) { erreur(r.erreur || 'Erreur'); return; }
    const l = r.licence, S = r.devise, M = r.modes || {};
    const duree = (o) => o.duree_valeur + (o.duree_type === 'MOIS' ? ' mois' : ' jour' + (o.duree_valeur > 1 ? 's' : ''));
    vue.innerHTML = `<div class="carte"><b>${esc(r.cible)}</b>
        <div>${l ? `Licence : <b>${esc(ETAT[l.etat] || l.etat)}</b>${l.offre_nom ? ' · ' + esc(l.offre_nom) : ''}` : 'Aucune licence pour le moment'}</div>
        ${l && l.fin ? `<div class="doux">Fin : ${esc(dateFr(l.fin))}</div>` : ''}</div>
      <div class="carte"><b>Renouveler ou changer d'offre</b>
        <label for="po">Offre</label><select id="po">${r.offres.map((o) => `<option value="${esc(o.id)}">${esc(o.nom)} · ${o.prix_user ? fmt(o.prix_user) + ' ' + esc(S) + ' par utilisateur et par mois' : esc(duree(o)) + ' · ' + fmt(o.prix) + ' ' + esc(S)}</option>`).join('')}</select>
        <div id="zu"><div class="doux" id="zinfo"></div>
          <div id="zmt"${l && l.nb_users ? '' : ' hidden'}><label><input type="checkbox" id="pmt" style="width:auto"> Ajouter des utilisateurs à ma licence en cours (je ne paie que les jours restants)</label></div>
          <label for="pnu">Nombre d'utilisateurs</label><input id="pnu" type="number" min="1" inputmode="numeric" value="${l && l.nb_users ? l.nb_users : 5}">
          <div id="zmo"><label for="pmo">Durée</label><select id="pmo"><option value="1">1 mois</option><option value="3" selected>3 mois</option><option value="6">6 mois</option><option value="12">12 mois</option></select></div>
          <div class="gros" id="zprix"></div><div class="doux">Vos utilisateurs actifs aujourd'hui : ${r.actifs || 0}. Le groupe entier partage les utilisateurs achetés.</div></div>
        <div id="zpay"><label for="pp">Payer avec</label><select id="pp">${r.prestataires.map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join('')}${M.demande ? '<option value="@DEMANDE">Demande de paiement sur mon téléphone</option>' : ''}${M.lien ? '<option value="@LIEN_API">Lien de paiement</option>' : ''}${M.qr ? '<option value="@QR">QR / identifiant marchand d\'AGN</option>' : ''}</select>
        <div id="zop"><label for="pop">Opérateur</label><select id="pop"></select></div>
        <div id="ztel"><label for="ptel">Numéro à débiter</label><input id="ptel" inputmode="tel"></div>
        <div id="zqr"><div class="doux">${esc(M.marchand || '')}</div><p class="doux">Payez le montant avec l'application de votre opérateur, puis saisissez la référence de la transaction.</p><label for="pref">Référence de la transaction</label><input id="pref" autocomplete="off"></div>
        <div id="zfrais" class="alerte" hidden></div>
        <p class="doux">Si votre licence est encore active, la durée achetée s'ajoute à sa fin actuelle.</p>
        <button class="btn plein" id="pay"${r.offres.length ? '' : ' disabled'}>Payer</button><div id="res"></div></div>
        <div class="alerte" id="znopay" hidden>Le paiement en ligne n'est pas disponible. Contactez AGN Finance.</div></div>`;
    const aucun = !(r.prestataires.length || M.demande || M.lien || M.qr); $('#zpay').hidden = aucun; $('#znopay').hidden = !aucun;
    const mode = () => { const v = $('#pp').value; return v[0] === '@' ? v.slice(1) : ''; };
    const offre = () => r.offres.find((o) => o.id === $('#po').value) || {};
    const montee = () => !!$('#pmt') && $('#zmt') && !$('#zmt').hidden && $('#pmt').checked;
    const joursRestants = () => l && l.fin ? Math.max(0, Math.round((new Date(l.fin + 'T00:00:00Z') - new Date(r.auj + 'T00:00:00Z')) / 86400000)) : 0;
    const prix = () => {
      const o = offre(); if (!o.prix_user) return o.prix || 0;
      const nb = Math.floor(Number($('#pnu').value)) || 0, rem = (k) => Number((o.remises || {})[k]) || 0;
      if (montee()) { const mois = l && l.duree_type === 'MOIS' ? l.duree_valeur : 1; return Math.max(0, Math.round((nb - (l.nb_users || 0)) * o.prix_user * joursRestants() / 30 * (100 - rem(mois)) / 100)); }
      const m = Number($('#pmo').value) || 1; return Math.round(nb * o.prix_user * m * (100 - rem(m)) / 100);
    };
    const frais = () => (mode() === 'DEMANDE' || mode() === 'LIEN_API') && M.frais_agence ? Math.ceil(prix() * M.frais_pct / 100) : 0;
    const maj = () => {
      const o = offre(); $('#zu').hidden = !o.prix_user; if ($('#pmo')) $('#zmo').hidden = montee();
      $('#zinfo').textContent = o.prix_user ? (o.min_users ? 'Minimum ' + o.min_users + ' utilisateurs. ' : '') + (o.max_agences ? 'Jusqu\'à ' + o.max_agences + ' agence(s).' : 'Agences illimitées.') : '';
      $('#zprix').textContent = o.prix_user ? 'Total : ' + fmt(prix()) + ' ' + S : '';
      const m = mode(); $('#zop').hidden = !(m === 'DEMANDE' || m === 'QR'); $('#ztel').hidden = m !== 'DEMANDE'; $('#zqr').hidden = m !== 'QR';
      $('#pop').innerHTML = (m === 'QR' ? M.operateurs_qr : M.operateurs_api).map((x) => `<option value="${esc(x)}">${esc(x)}</option>`).join('');
      const f = frais(); $('#zfrais').hidden = !f; $('#zfrais').textContent = f ? `Vous paierez ${fmt(prix() + f)} ${S} : ${fmt(prix())} ${S} + ${fmt(f)} ${S} de frais du prestataire de paiement.` : '';
    };
    $('#pp').onchange = maj; $('#po').onchange = maj; ['pnu', 'pmo', 'pmt'].forEach((i) => { if ($('#' + i)) { $('#' + i).oninput = maj; $('#' + i).onchange = maj; } }); maj();
    const suivre = (id) => {
      let n = 0; const t = setInterval(() => appel({ action: 'portail_statut', paiement_id: id }).then((x) => {
        if (!x.ok) { clearInterval(t); return; }
        if (x.statut === 'PAYE') { clearInterval(t); $('#res').innerHTML = `<div class="alerte">Paiement confirmé. Licence prolongée jusqu'au ${esc(dateFr(x.licence_fin))}.</div>`; $('#pay').disabled = false; }
        else if (x.statut !== 'EN_COURS' || ++n > 36) { clearInterval(t); $('#res').innerHTML = `<div class="alerte rouge">${x.statut === 'ECHEC' ? esc(x.motif || 'Paiement échoué') : 'Paiement non confirmé pour le moment. Si vous avez payé, AGN Finance le vérifiera.'}</div>`; $('#pay').disabled = false; }
      }).catch(() => {}), 5000);
    };
    $('#pay').addEventListener('click', () => {
      $('#pay').disabled = true;
      const m = mode(), corps = m ? { action: 'portail_payer', offre: $('#po').value, mode: m, operateur: m === 'LIEN_API' ? '' : $('#pop').value } : { action: 'portail_payer', offre: $('#po').value, prestataire: $('#pp').value };
      if (offre().prix_user) { corps.nb_users = $('#pnu').value; corps.mois = $('#pmo').value; if (montee()) corps.montee = true; }
      if (m === 'DEMANDE') corps.telephone = $('#ptel').value; if (m === 'QR') corps.reference = $('#pref').value; if (frais()) corps.total_accepte = prix() + frais();
      appel(corps).then((x) => {
        if (!x.ok) { $('#res').innerHTML = `<div class="alerte rouge">${esc(x.erreur)}</div>`; $('#pay').disabled = false; return; }
        if (x.statut === 'A_VALIDER') { $('#res').innerHTML = `<div class="alerte">${esc(x.message)} Référence : <b>${esc(x.paiement_id)}</b></div>`; return; }
        if (x.statut === 'EN_COURS') {
          $('#res').innerHTML = `<div class="alerte">${m === 'DEMANDE' ? 'Une demande de paiement est envoyée sur votre téléphone : validez-la avec votre code.' : 'Ouvrez le lien pour payer.'}${x.url ? ` <a class="btn" href="${esc(x.url)}" target="_blank" rel="noopener">Ouvrir le lien</a>` : ''}</div>`;
          suivre(x.paiement_id); if (x.url) window.open(x.url, '_blank', 'noopener'); return;
        }
        if (x.url) { location.href = x.url; return; }
        $('#res').innerHTML = `<div class="alerte">Demande enregistrée : <b>${esc(x.paiement_id)}</b> · ${fmt(x.montant)} ${esc(S)}. Le paiement en ligne n'est pas encore ouvert : communiquez cette référence à AGN Finance.</div>`;
      }).catch(() => { $('#res').innerHTML = '<div class="alerte rouge">Connexion impossible, réessayez.</div>'; $('#pay').disabled = false; });
    });
  }).catch(() => erreur('Connexion impossible. Réessayez plus tard.'));
})();
