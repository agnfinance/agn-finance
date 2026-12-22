/* AGN FINANCE Web — v4.2 : environnement de test
 * Le test est une copie de la production (noms et téléphones fictifs par défaut), ouverte par la même adresse que la production.
 * L'éditeur AGN (entré par le Maître) prépare, active, désactive et supprime ; les administrateurs peuvent l'ouvrir.
 */

/** Affiche ou masque le bandeau orange « TEST » (toute l'application) avec le bouton de retour à la production. */
function majBandeauTest() {
  const b = document.getElementById('bandeau-test');
  if (!b) return;
  const test = !!(S.session && S.session.env === 'TEST');
  b.hidden = !test;
  if (!test) { b.innerHTML = ''; return; }
  b.innerHTML = '<span>ENVIRONNEMENT DE TEST — rien de ce que vous faites ici n\'est réel</span><button id="bt-retour" type="button">Revenir à la production</button>';
  document.getElementById('bt-retour').addEventListener('click', (ev) => action(ev.currentTarget, () => quitterTest()));
}

/** Passe dans le classeur de test. Les opérations en attente doivent être envoyées avant (elles resteraient dans la mauvaise file). */
async function ouvrirTest() {
  if (S.session.env) return;
  if (mesEnAttente().length || S.photos.length) throw new Error('Envoyez d\'abord les opérations et les photos en attente, puis ouvrez le test.');
  const r = await apiOk('test_ouvrir');
  const prod = S.session;
  S.session = { url: prod.url, agence_code: prod.agence_code + '|TEST', agence_nom: prod.agence_nom, token: r.token, utilisateur: r.utilisateur, secret_recu: r.secret_recu,
    via_maitre: !!r.via_maitre, env: 'TEST', prod: { session: prod, compteur: S.compteur } };
  S.compteur = Number(r.compteur_recu) || 0; S.donnees = null;
  await sauver('session', 'compteur', 'donnees');
  S.pile = []; aller('accueil');
  const d = await apiOk('donnees'); S.donnees = d.donnees; await sauver('donnees'); rafraichir();
}

/** Retour à la production (volontaire, ou parce que le test a été fermé ou a expiré). */
async function quitterTest(message) {
  if (!S.session || !S.session.env || !S.session.prod) return;
  const p = S.session.prod;
  S.session = p.session; S.compteur = p.compteur; S.donnees = null;
  await sauver('session', 'compteur', 'donnees');
  S.pile = []; aller('accueil');
  if (message) toast(message, 6000);
  try { const d = await apiOk('donnees'); S.donnees = d.donnees; await sauver('donnees'); rafraichir(); } catch (e) { /* hors ligne : les données reviendront à la synchronisation */ }
}

VUES.test_env = () => {
  const actif = ecranActif();
  titre('Environnement de test');
  afficher('<p class="doux">Chargement…</p>');
  apiOk('test_etat').then((e) => { if (actif()) dessinerTest(e); }).catch((er) => afficher(`<div class="alerte rouge">${esc(er.message)}</div>`));
};

function libellePhaseTest(e) {
  if (!e.cree) return 'Non préparé';
  if (e.phase === 'PRET') return e.actif ? 'Prêt et ouvert' : 'Prêt, fermé (désactivé)';
  if (e.phase === 'ECART') return 'Copie à refaire : les totaux ne correspondent pas';
  return 'Copie en cours (' + e.pct + ' %)';
}

function dessinerTest(e) {
  const enCours = e.cree && e.phase !== 'PRET' && e.phase !== 'ECART';
  const f = e.fiche;
  afficher(`
    <div class="carte">
      <b>Copie de la production pour essayer sans risque</b>
      <p class="doux">Le test contient les clients, cartes et opérations de la production, avec ${e.masquer ? 'des noms, adresses et téléphones fictifs' : 'les vrais noms et téléphones'} et sans photos.
      Il ne communique jamais avec le Maître, les clients ou les collecteurs. Il est effacé après ${e.limite_jours ? e.limite_jours + ' jours sans utilisation' : 'une suppression manuelle'}.</p>
      <div class="ligne"><span>État</span><b>${esc(libellePhaseTest(e))}</b></div>
      ${enCours ? `<div class="barre-test"><div style="width:${e.pct}%"></div></div>` : ''}
      ${e.copie_le ? `<div class="ligne"><span>Copie faite le</span><b>${esc(dateFr(e.copie_le))}</b></div>` : ''}
      ${e.derniere_activite ? `<div class="ligne"><span>Dernière utilisation</span><b>${esc(dateFr(e.derniere_activite))}</b></div>` : ''}
      ${e.jours_restants !== null && e.cree ? `<div class="ligne"><span>Effacement dans</span><b>${Math.max(0, e.jours_restants)} jour(s)</b></div>` : ''}
      ${e.alerte ? `<div class="alerte rouge">Le test sera effacé dans ${Math.max(0, e.jours_restants)} jour(s) s'il n'est pas utilisé. Ouvrez-le pour remettre le compteur à zéro.</div>` : ''}
      ${f ? `<div class="doux">Contrôle de la copie : ${fmt(f.clients)} clients, ${fmt(f.cartes)} cartes, ${fmt(f.operations)} opérations, total ${fmt(f.total_operations)} ${SYMB} — ${f.identique ? 'identique à la production ✅' : 'différent de la production ❌'}.</div>` : ''}
      <div id="te-prog" class="doux"></div>
      ${e.cree && e.phase === 'PRET' && e.actif ? '<button class="btn" id="te-ouvrir" style="margin-top:8px">Ouvrir le test</button>' : ''}
    </div>
    ${e.peut_gerer ? `
    <div class="carte">
      <b>Gestion du test (éditeur AGN)</b>
      ${enCours ? '<button class="btn" id="te-suite">Continuer la copie</button>' : ''}
      <label>Copier la production vers le test</label>
      <div class="doux">Le test actuel est remplacé. Tapez le nom exact de l'agence : <b>${esc(e.agence)}</b></div>
      <input id="te-nom" autocomplete="off" placeholder="${esc(e.agence)}">
      <button class="btn ${e.cree ? 'second' : ''}" id="te-copier" style="margin-top:8px">${e.cree ? 'Recopier la production' : 'Préparer le test'}</button>
      ${e.cree && e.phase === 'PRET' ? `<button class="btn second" id="te-bascule" style="margin-top:8px">${e.actif ? 'Désactiver le test' : 'Activer le test'}</button>` : ''}
      ${e.cree ? '<button class="btn second" id="te-suppr" style="margin-top:8px">Supprimer le test maintenant</button>' : ''}
    </div>
    <div class="carte">
      <b>Réglages</b>
      <label>Remplacer noms, adresses et téléphones par des valeurs fictives</label>
      <select id="te-masquer"><option value="OUI"${e.masquer ? ' selected' : ''}>Oui (conseillé)</option><option value="NON"${e.masquer ? '' : ' selected'}>Non : vrais noms dans le test</option></select>
      <label>Effacer après (jours sans utilisation, 0 = jamais)</label><input id="te-jours" type="number" min="0" value="${e.limite_jours}">
      <label>Prévenir (jours avant l'effacement)</label><input id="te-alerte" type="number" min="0" value="${e.alerte_jours}">
      <label>Préparer le test automatiquement la nuit</label>
      <select id="te-auto"><option value="OUI"${e.auto ? ' selected' : ''}>Oui</option><option value="NON"${e.auto ? '' : ' selected'}>Non</option></select>
      <button class="btn second" id="te-reglages" style="margin-top:8px">Enregistrer les réglages</button>
    </div>` : '<div class="carte"><p class="doux">La préparation, l\'activation et la suppression du test se font par l\'éditeur AGN, en entrant dans cette agence depuis le Maître AGN.</p></div>'}`);
  const recharger = () => aller('test_env', {}, true);
  const progression = async () => {
    for (let i = 0; i < 400; i++) {
      const r = await apiOk('test_copier_suite');
      $('#te-prog').innerHTML = `Copie en cours : ${r.pct} %`;
      if (r.phase === 'PRET' || r.phase === 'ECART') return r;
    }
    return null;
  };
  const o = $('#te-ouvrir'); if (o) o.addEventListener('click', (ev) => action(ev.currentTarget, ouvrirTest));
  const c = $('#te-copier');
  if (c) c.addEventListener('click', (ev) => action(ev.currentTarget, async () => {
    await apiOk('test_copier', { confirmation: $('#te-nom').value, recommencer: enCours });
    const r = await progression();
    toast(r && r.phase === 'PRET' ? 'Test prêt. Activez-le pour l\'ouvrir.' : 'La copie demande un contrôle', 6000);
    recharger();
  }));
  const su = $('#te-suite');
  if (su) su.addEventListener('click', (ev) => action(ev.currentTarget, async () => { await progression(); recharger(); }));
  const b = $('#te-bascule');
  if (b) b.addEventListener('click', (ev) => action(ev.currentTarget, async () => { await apiOk(e.actif ? 'test_desactiver' : 'test_activer'); toast(e.actif ? 'Test désactivé' : 'Test activé'); recharger(); }));
  const sp = $('#te-suppr');
  if (sp) sp.addEventListener('click', (ev) => action(ev.currentTarget, async () => {
    const mot = prompt('Le test sera supprimé et l\'espace Drive libéré. Tapez SUPPRIMER pour confirmer :');
    if (mot === null) return;
    await apiOk('test_supprimer', { confirmation: mot }); toast('Test supprimé'); recharger();
  }));
  const rg = $('#te-reglages');
  if (rg) rg.addEventListener('click', (ev) => action(ev.currentTarget, async () => {
    await apiOk('test_parametres', { masquer: $('#te-masquer').value, jours: $('#te-jours').value, alerte_jours: $('#te-alerte').value, auto: $('#te-auto').value });
    toast('Réglages enregistrés'); recharger();
  }));
}
