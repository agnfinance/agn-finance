/* AGN FINANCE Web — portail membre d'une tontine de groupe (v5.63). Le membre arrive par son lien : tontine.html?a=<agence>&j=<code secret>, puis saisit son code PIN. */
'use strict';
(function () {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const dateFr = (s) => s ? String(s).slice(0, 10).split('-').reverse().join('/') : '';
  let SYMB = 'F', PIN = '', info = '';
  const ST = { PAYE: 'payé', PARTIEL: 'partiel', RETARD: 'en retard', A_PAYER: 'à payer' }, STV = { A_VALIDER: 'en attente de validation', VALIDE: 'enregistré', REJETE: 'refusé', ANNULE: 'annulé' };
  const q = new URLSearchParams(location.search);
  const cfg = (window.AGN_CONFIG && window.AGN_CONFIG.agences) || [];
  const ag = cfg.find((a) => a.code === q.get('a')) || (cfg.length === 1 ? cfg[0] : null);
  const vue = $('#vue');
  const erreur = (m) => { vue.innerHTML = `<div class="alerte rouge">${esc(m)}</div>`; };
  if (!ag || !q.get('j')) { erreur('Lien non valide. Demandez-en un nouveau à votre agence.'); return; }
  if (!navigator.onLine) { erreur('Pas de connexion Internet. Réessayez quand le réseau est revenu.'); return; }
  const appel = (action, extra) => fetch(ag.url, { method: 'POST', body: JSON.stringify(Object.assign({ action, jeton: q.get('j'), pin: PIN }, extra || {})), headers: { 'Content-Type': 'text/plain;charset=utf-8' } }).then((r) => r.json());
  function saisiePin(msg) {
    vue.innerHTML = `<div class="carte"><b>Votre code PIN</b><p class="doux">Code à 4 chiffres donné par votre agence.</p>${msg ? `<div class="alerte rouge">${esc(msg)}</div>` : ''}
      <label for="pin">Code PIN</label><input id="pin" type="password" inputmode="numeric" maxlength="4" autocomplete="off"><button class="btn plein" id="okpin">Entrer</button></div>`;
    $('#okpin').onclick = () => { PIN = $('#pin').value; charger(); };
  }
  function afficherTontine(r) {
    SYMB = r.devise_symbole || 'F';
    const t = r.tontine, moi = r.moi, courant = r.tours.find((x) => x.courant), resp = t.responsable;
    document.title = t.nom;
    if (r.logo && /^(data:|https:)/.test(r.logo)) { const b = document.getElementById('barre'); if (b && !document.getElementById('logo-ent')) { const i = document.createElement('img'); i.id = 'logo-ent'; i.alt = ''; i.src = r.logo; b.insertBefore(i, b.firstChild); } }
    const ligne = (x) => `<div class="ligne"><span>${esc(x.nom)}</span><span>${fmt(x.restant)} ${SYMB} <span class="doux">${ST[x.statut] || ''}</span></span></div>`;
    vue.innerHTML = `${info ? `<div class="alerte">${esc(info)}</div>` : ''}${moi.pin_depart ? `<div class="carte"><b>Choisissez votre code PIN</b><div class="doux">Choisissez un code personnel pour protéger votre accès.</div>
        <input id="npin" type="password" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="4 chiffres"><button class="btn plein" id="chpin">Enregistrer mon code</button><div id="pinmsg"></div></div>` : ''}
      <div class="carte"><b>${esc(t.nom)}</b><div class="doux">${esc(moi.nom)} · ${moi.part_pct === 100 ? '1 part' : moi.part_pct + ' % d\'une part'} · ${fmt(t.montant_part)} ${SYMB} par part, un tour tous les ${t.pas_jours} jour(s)</div>
        ${t.statut === 'PREPARATION' ? '<div class="alerte">La tontine n\'a pas encore démarré.</div>' : ''}</div>
      ${courant ? `<div class="carte"><b>Tour ${courant.numero} · ${dateFr(courant.date_prevue)}</b>
        ${courant.moi_benef ? '<div class="alerte" style="background:#e3f3ea">C\'est votre tour de recevoir la cagnotte.</div>' : ''}
        ${courant.beneficiaire ? `<div class="doux">Bénéficiaire : ${esc(courant.beneficiaire)}</div>` : ''}
        <div class="ligne"><span>Réuni</span><b>${fmt(courant.paye)} / ${fmt(courant.attendu)} ${SYMB}</b></div>
        ${courant.membres ? courant.membres.map(ligne).join('') : `<div class="doux">${courant.nb_payes} membre(s) sur ${courant.nb_membres} ont payé.</div>`}
        ${courant.mien && courant.mien.restant > 0 && courant.mien.en_attente > 0 ? '<div class="alerte">Votre paiement est en attente de validation par l\'agence.</div>' : courant.mien && courant.mien.restant > 0 ? `<div class="alerte ${courant.mien.statut === 'RETARD' ? 'rouge' : ''}">À payer : <b>${fmt(courant.mien.restant)} ${SYMB}</b>${courant.mien.penalite_estimee ? ' + pénalité ' + fmt(courant.mien.penalite_estimee) + ' ' + SYMB : ''}</div>
          <label for="py">Moyen de paiement</label><select id="py">${r.moyens.map((m) => `<option>${esc(m)}</option>`).join('')}</select>
          <div id="pyref"><label for="pr">Référence du paiement</label><input id="pr"></div><div id="pymsg"></div>
          <button class="btn plein" id="pyok">J'ai payé : prévenir l'agence</button>` : '<div class="doux">Votre part est payée pour ce tour.</div>'}</div>` : ''}
      ${resp && courant ? `<div class="carte"><b>Responsable du groupe</b><div id="rlmsg"></div><button class="btn second" id="rel">Voir qui relancer</button>
        ${t.resp_enregistre ? `<label for="re_m">Enregistrer un versement en espèces reçu de</label><select id="re_m">${(courant.membres || []).map((x) => `<option value="${esc(x.id)}">${esc(x.nom)}</option>`).join('')}</select>
          <label for="re_a">Montant reçu (${SYMB})</label><input id="re_a" inputmode="numeric"><label for="re_p">Votre code PIN (confirmation)</label><input id="re_p" type="password" inputmode="numeric" maxlength="4"><div id="remsg"></div><button class="btn" id="reok">Enregistrer le versement</button>` : ''}</div>` : ''}
      <h3>Les tours</h3>${r.tours.map((x) => `<div class="ligne"><span>Tour ${x.numero} · ${dateFr(x.date_prevue)}${x.moi_benef ? ' <b>(vous)</b>' : ''}</span><span class="doux">${x.statut === 'SERVI' ? 'cagnotte versée' : (x.mien ? ST[x.mien.statut] : '')}</span></div>`).join('') || '<p class="doux">Pas encore de tour.</p>'}
      <h3>Mes derniers versements</h3>${r.mes_versements.map((v) => `<div class="ligne"><span>${dateFr(v.date)} · ${esc(v.moyen)}</span><span>${fmt(v.montant)} ${SYMB} <span class="doux">${STV[v.statut] || v.statut}${v.motif ? ' : ' + esc(v.motif) : ''}</span></span></div>`).join('') || '<p class="doux">Aucun versement.</p>'}
      <p class="doux">Pour toute question, contactez votre agence.</p>`;
    info = '';
    if ($('#chpin')) $('#chpin').onclick = () => appel('tg_portail_pin', { nouveau_pin: $('#npin').value }).then((x) => { if (x.ok) { PIN = $('#npin').value; info = 'Code modifié.'; charger(); } else $('#pinmsg').innerHTML = `<div class="alerte rouge">${esc(x.erreur)}</div>`; });
    if ($('#py')) { const maj = () => { $('#pyref').hidden = $('#py').value === 'ESPECES'; }; $('#py').onchange = maj; maj(); }
    if ($('#pyok')) $('#pyok').onclick = () => appel('tg_portail_payer', { tour_id: courant.id, moyen: $('#py').value, reference: $('#pr') ? $('#pr').value : '' }).then((x) => { if (x.ok) { info = x.message; charger(); } else $('#pymsg').innerHTML = `<div class="alerte rouge">${esc(x.erreur)}</div>`; });
    if ($('#rel')) $('#rel').onclick = () => appel('tg_portail_relancer').then((x) => { $('#rlmsg').innerHTML = x.ok ? (x.relances.length ? x.relances.map((l) => `<div class="ligne"><span>${esc(l.nom)}</span><a class="btn second" target="_blank" rel="noopener" href="https://wa.me/${encodeURIComponent(String(l.telephone || '').replace(/\D/g, ''))}?text=${encodeURIComponent(l.message)}">Relancer</a></div>`).join('') : '<div class="doux">Personne à relancer.</div>') : `<div class="alerte rouge">${esc(x.erreur)}</div>`; });
    if ($('#reok')) $('#reok').onclick = () => appel('tg_portail_enregistrer', { tour_id: courant.id, membre_id: $('#re_m').value, montant: $('#re_a').value, pin_confirm: $('#re_p').value }).then((x) => { if (x.ok) { info = x.message; charger(); } else $('#remsg').innerHTML = `<div class="alerte rouge">${esc(x.erreur)}</div>`; });
  }
  function charger() {
    appel('tg_portail').then((r) => {
      if (r.pin_requis) { saisiePin(PIN ? r.erreur : ''); return; }
      if (!r.ok) { erreur(r.erreur || 'Erreur'); return; }
      afficherTontine(r);
    }).catch(() => erreur('Service injoignable pour le moment. Réessayez plus tard.'));
  }
  charger();
})();
