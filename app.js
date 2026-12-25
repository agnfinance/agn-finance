/* AGN FINANCE Web — application (téléphone ou ordinateur), fonctionne aussi sans réseau pour la collecte. */
'use strict';

const CFG = window.AGN_CONFIG || { agences: [] };
const VERSION_APP = '6.0.9';
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => agnMontant(n);
const ROLE_LIBELLE = { ADMIN: 'Administrateur', CHEF: 'Chef d\'agence', CAISSIER: 'Caissier', COLLECTEUR: 'Collecteur' };
const TYPE_LIBELLE = { ABANDON_ADOGBE: 'Abandon du bouquet', CONSTAT_FRAIS: 'Frais constaté', SOLDE_OUVERTURE: 'Reprise de solde', VERSEMENT_PLAN: 'Versement plan d\'épargne', COTISATION: 'Cotisation', FRAIS_OUVERTURE: 'Frais d\'ouverture', FRAIS_CARNET: 'Frais de carnet', ACOMPTE_CARNET: 'Acompte carnet', DEBOURSEMENT: 'Déboursement', CREDIT_CARTE: 'Crédit sur carte', REMBOURSEMENT_CREDIT: 'Remboursement de crédit', PRET_ACCORD: 'Frais de dossier du prêt', PRET_RETRAIT: 'Retrait sur prêt', REMBOURSEMENT_PRET: 'Remboursement de prêt', RETRAIT_EPARGNE: 'Retrait d\'épargne', INTERET_EPARGNE: 'Intérêts sur épargne',
  ANNULATION: 'Annulation', REMISE: 'Remise de collecte', REMISE_RECUE: 'Remise reçue', DEPENSE: 'Dépense', TRANSFERT: 'Transfert envoyé',
  TRANSFERT_RECU: 'Transfert reçu', TRANSFERT_AGENCE: 'Transfert vers une autre agence', TRANSFERT_AGENCE_RECU: 'Transfert reçu d\'une autre agence', TRANSFERT_AGENCE_RETOUR: 'Retour d\'un transfert refusé', ECART_CAISSE: 'Écart de caisse', PRODUIT_DIVERS: 'Recette diverse', OUVERTURE_CARTE: 'Création de carte' };
const STATUT_LIBELLE = { VALIDE: 'Approuvée', EN_ATTENTE: 'À synchroniser', A_CONFIRMER: 'À confirmer (double contrôle)', A_VALIDER: 'En attente de validation', ANOMALIE: 'En anomalie',
  ANNULEE: 'ANNULÉE', ERREUR: 'Refusée', REJETEE: 'Rejetée', EXPIRE: 'Expirée', A_REGULARISER: 'À régulariser (décision du chef)' };

/** v5.57 : groupe en ligne obligatoire — règle de l'utilisateur ({ actif, delai, groupe }) ou null. */
const regleEnLigne = () => { const e = (D().agence || {}).en_ligne; return e && e.actif ? e : null; };
const enLigneStrict = () => { const e = regleEnLigne(); return !!e && Number(e.delai) === 0; };
const ageMinutes = (t) => (Date.now() - new Date(String(t).replace(' ', 'T')).getTime()) / 60000;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const COMPTE_LIB = { TONTINE: 'tontine', EPARGNE: 'épargne', ESPECES: 'espèces' };
const cpt = (c) => COMPTE_LIB[String(c || '').toUpperCase()] || String(c || '').toLowerCase();
const FORMATS = { rawbt: 'Ticket 58 mm – imprimante Bluetooth ou intégrée (RawBT)', t58: 'Ticket 58 mm – impression Android ou PDF',
  t80: 'Ticket de caisse 80 mm (PC)', a4: 'A4 avec logo, 2 exemplaires (PC ou PDF)', aucune: 'Pas d\'impression automatique' };

/* ---------------- Stockage local (IndexedDB) ---------------- */
const DB = {
  db: null,
  ouvrir() {
    return new Promise((ok, ko) => {
      const r = indexedDB.open('agn-finance', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => { this.db = r.result; ok(); };
      r.onerror = () => ko(r.error);
    });
  },
  get(k) {
    return new Promise((ok, ko) => {
      const t = this.db.transaction('kv').objectStore('kv').get(k);
      t.onsuccess = () => ok(t.result); t.onerror = () => ko(t.error);
    });
  },
  set(k, v) {
    return new Promise((ok, ko) => {
      const t = this.db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k);
      t.oncomplete = () => ok(); t.onerror = () => ko(t.error);
    });
  }
};

/** Devises proposées par AGN Finance (table commune calcul.js) ; SYMB = symbole de l'agence ouverte (« F » par défaut). */
const DEVISES = AGN_DEVISES;
let SYMB = 'F';
function appliquerDevise() { SYMB = agnDevise((S.donnees && S.donnees.devise) || (S.session && S.session.devise)).symbole; }
const S = {
  session: null, maitre: null, agencesMemo: {}, donnees: null, photos: [], file: [], compteur: 0, recus: {}, resultats: {}, derniereSync: '',
  reglages: { impression: 'rawbt', accents: true, largeur: 32, indicatif: CFG.indicatif_pays || '229' },
  appareil: '', memoTournee: {}, syncEnCours: false, pile: []
};
const CLES = ['session', 'maitre', 'agencesMemo', 'donnees', 'photos', 'file', 'compteur', 'recus', 'resultats', 'derniereSync', 'reglages', 'appareil', 'memoTournee'];
async function charger() { for (const k of CLES) { const v = await DB.get(k); if (v !== undefined) S[k] = v; } }
async function sauver(...ks) { for (const k of (ks.length ? ks : CLES)) await DB.set(k, S[k]); }



/** Contrôle du numéro selon les paramètres de l'entité (même règle que le serveur). Renvoie { ok, numero, corrige, erreur }. */
function cfgTelPays(code) {   // v5.55 : format du pays du client (sinon celui de l'agence)
  const t = (D() && D().agence && D().agence.telephone) || { validation: false };
  if (!code || code === t.code) return Object.assign({}, t, { aujourdhui: new Date().toISOString().slice(0, 10) });
  const f = (t.formats || []).find((x) => x.code === code);
  return f ? { validation: t.validation, obligatoire: t.obligatoire, code: f.code, pays: String(f.pays), longueur: f.longueur, prefixe: (f.prefixes || []).join(','), sans_zero: !!f.sans_zero, ancien: f.ancien || null, aujourdhui: new Date().toISOString().slice(0, 10) } : Object.assign({}, t, { aujourdhui: new Date().toISOString().slice(0, 10) });
}
/** Pays à retenir pour un numéro : celui choisi, ou celui de l'indicatif saisi si c'est un autre pays de la liste. */
function telAutoPays(valeur, pays) {
  const brut = String(valeur || '').trim(), d = brut.replace(/\D/g, '').replace(/^00/, ''), t = (D() && D().agence && D().agence.telephone) || {};
  if (controleTel(brut, pays).ok || !(/^\+/.test(brut) || /^00/.test(brut.replace(/\s/g, '')))) return pays;
  const autres = (t.formats || []).filter((f) => f.code !== (pays || t.code) && d.indexOf(String(f.pays)) === 0).sort((a, b) => String(b.pays).length - String(a.pays).length);
  return (autres.find((f) => controleTel(brut, f.code).ok) || {}).code || pays;
}
function controleTel(valeur, pays) {
  const c = cfgTelPays(pays);
  const brut = String(valeur || '').trim();
  if (!c.validation) return { ok: true, numero: brut, corrige: false, erreur: '' };
  if (!brut && c.obligatoire) return { ok: false, numero: '', corrige: false, erreur: 'Le numéro de téléphone est obligatoire' };
  return agnTelephone(brut, c);
}
/** Retourne le numéro à envoyer ; si 01 a été ajouté, demande confirmation. Lève une erreur si invalide. */
function numeroConfirme(valeur, pays) {
  const r = controleTel(valeur, pays);
  if (!r.ok) throw new Error(r.erreur);
  if (r.corrige && !confirm(`Le numéro sera enregistré ainsi : ${r.numero}\n(le préfixe a été ajouté). Confirmer ?`)) throw new Error('Corrigez le numéro');
  return r.numero;
}

/* ---------------- Photos (client, pièce, justificatif) ---------------- */
const PH = { tmp: {} };
function cfgPhotos() { const d = D(); return (d && d.agence && d.agence.photos) || { actif: false }; }
function justifRequis(montant) { const c = cfgPhotos(); return !!(c.actif && c.justificatif_obligatoire && (!c.justificatif_seuil || Number(montant) > c.justificatif_seuil)); }

/** Réduit la photo (côté long 1280 px au plus) puis baisse la qualité jusqu'à la taille visée. */
function compresserPhoto(fichier, cibleKo) {
  return new Promise((ok, ko) => {
    const url = URL.createObjectURL(fichier), img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      let max = 1280, q = 0.8, data = '';
      for (let i = 0; i < 10; i++) {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        data = c.toDataURL('image/jpeg', q);
        if (data.length * 0.75 / 1024 <= (cibleKo || 150)) break;
        if (q > 0.45) q -= 0.1; else max = Math.round(max * 0.8);
      }
      ok(data);
    };
    img.onerror = () => { URL.revokeObjectURL(url); ko(new Error('Photo illisible')); };
    img.src = url;
  });
}

/** Champ « photo » d'un formulaire : id court, libellé, obligatoire (texte) ou facultatif. */
function champPhoto(id, libelle, obligatoire) {
  return `<label>${esc(libelle)} <span class="doux">${obligatoire ? '(obligatoire)' : '(facultatif)'}</span></label>
    <input type="file" accept="image/*" id="phf_${id}" data-ph="${id}">
    <img id="phi_${id}" alt="" hidden style="max-width:140px;max-height:140px;margin-top:6px;border-radius:6px">`;
}
function brancherPhotos() {
  document.querySelectorAll('input[data-ph]').forEach((inp) => inp.addEventListener('change', async () => {
    const id = inp.dataset.ph, f = inp.files && inp.files[0];
    if (!f) { delete PH.tmp[id]; $('#phi_' + id).hidden = true; return; }
    try {
      PH.tmp[id] = await compresserPhoto(f, cfgPhotos().qualite_ko);
      const im = $('#phi_' + id); im.src = PH.tmp[id]; im.hidden = false;
    } catch (e) { delete PH.tmp[id]; toast(e.message); }
  }));
}
async function mettreEnFilePhoto(objet, cle, data, nom) {
  if (objet !== 'PJ') S.photos = S.photos.filter((x) => !(x.objet === objet && x.cle === cle));   // les pièces jointes s'ajoutent, elles ne remplacent rien
  S.photos.push({ id: uuid(), objet, cle, data, nom, essais: 0 });
  await sauver('photos');
}
/** Envoie les photos en attente ; celles qui échouent restent sur le téléphone (« photo en attente »). */
async function envoyerPhotos() {
  if (!S.photos.length || !navigator.onLine || !S.session || !S.session.token || S.phEnCours) return;
  S.phEnCours = true;
  try {
    for (const x of [...S.photos]) {
      let r;
      try { r = await api('photo_envoyer', { objet: x.objet, cle: x.cle, data: x.data, guid: x.id, nom: x.nom }); } catch (e) { break; }
      if (r.ok) S.photos = S.photos.filter((y) => y.id !== x.id);
      else { x.essais = (x.essais || 0) + 1; if (x.essais >= 3) { S.photos = S.photos.filter((y) => y.id !== x.id); toast('Photo refusée : ' + r.erreur, 6000); } }
    }
    await sauver('photos');
  } finally { S.phEnCours = false; }
}
async function enregistrerPhotosChoisies(objets) {
  let n = 0;
  for (const [id, objet, cle] of objets) if (PH.tmp[id]) { await mettreEnFilePhoto(objet, cle, PH.tmp[id]); delete PH.tmp[id]; n++; }
  if (n) await envoyerPhotos();
  return n;
}
/* ---- Pièces jointes (photos + PDF) d'une dépense ou d'un règlement : v5.45 ---- */
PH.pj = {};
function pieceRequise(montant, facture) {
  const c = cfgPhotos();
  if (!c.actif) return false;
  if (facture && c.facture_achat_obligatoire && (!c.justificatif_seuil || Number(montant) > c.justificatif_seuil)) return true;
  return justifRequis(montant);
}
function champPieces(id, libelle, obligatoire) {
  const c = cfgPhotos();
  return `<label>${esc(libelle)} <span class="doux">${obligatoire ? '(obligatoire)' : '(facultatif)'} · photos ou PDF, ${c.piece_max || 5} au plus</span></label>
    <input type="file" accept="image/*,application/pdf" multiple id="pjf_${id}" data-pj="${id}"><div id="pjl_${id}" class="doux"></div>`;
}
function lireFichier(f) { return new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ko(new Error('Fichier illisible')); r.readAsDataURL(f); }); }
function brancherPieces() {
  document.querySelectorAll('input[data-pj]').forEach((inp) => inp.addEventListener('change', async () => {
    const id = inp.dataset.pj, c = cfgPhotos(), liste = [];
    try {
      for (const f of Array.from(inp.files || []).slice(0, c.piece_max || 5)) {
        if (f.type === 'application/pdf') {
          if (f.size > (c.piece_pdf_max_ko || 3000) * 1024) throw new Error(`PDF « ${f.name} » trop lourd (${c.piece_pdf_max_ko || 3000} Ko au plus)`);
          liste.push({ data: await lireFichier(f), nom: f.name });
        } else liste.push({ data: await compresserPhoto(f, c.qualite_ko), nom: f.name });
      }
      PH.pj[id] = liste; $('#pjl_' + id).textContent = liste.map((x) => x.nom).join(' · ');
    } catch (e) { PH.pj[id] = []; inp.value = ''; $('#pjl_' + id).textContent = ''; toast(e.message, 5000); }
  }));
}
async function enregistrerPieces(id, cle) {
  const l = PH.pj[id] || []; delete PH.pj[id];
  for (const x of l) await mettreEnFilePhoto('PJ', cle, x.data, x.nom);
  if (l.length) await envoyerPhotos();
  return l.length;
}
function photosEnAttenteHtml() {
  return S.photos.length ? `<div class="alerte">Photo en attente d'envoi : ${S.photos.length}. Elle partira dès que le réseau le permet.</div>` : '';
}

/* ---------------- Utilitaires ---------------- */
function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (crypto.getRandomValues(new Uint8Array(1))[0] & 15); return (c === 'x' ? r : (r & 3) | 8).toString(16); });
}
const p2 = (n) => String(n).padStart(2, '0');
function dateHeureLocale(d = new Date()) { return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; }
const aujourdhui = () => dateHeureLocale().slice(0, 10);
/** Souffrance d'une carte (R-012) : avances − (net cotisé tontine) ; « en souffrance » quand le retard de la tontine atteint le seuil en jours (R-013). */
function souffranceCarte(k, st) {
  const montant = Math.max(0, (Number(k && k.avances) || 0) - (Number(st && st.a_debourser) || 0));
  if (!montant) return { montant: 0, jours: 0, en: false };
  let jours = 0;
  if (st.retard > 0 && st.echeances) {
    const miseT = Number(k.mise_tontine) || 0, pro = st.echeances[miseT > 0 ? Math.floor(st.cotise_tontine / miseT) : 0];
    if (pro && pro <= aujourdhui()) jours = Math.max(1, Math.round((new Date(aujourdhui()) - new Date(pro)) / 86400000));
  }
  const seuil = Number((D().agence || {}).souffrance_seuil_jours);
  return { montant, jours, en: jours > 0 && jours >= Math.max(1, Number.isFinite(seuil) ? seuil : 1) };
}
const dateFr = (s) => s ? String(s).slice(0, 10).split('-').reverse().join('/') + (String(s).length > 10 ? ' ' + String(s).slice(11, 16) : '') : '';
function toast(m, ms = 3500) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, ms); }
const role = () => (S.session && S.session.utilisateur.role) || '';
const estRole = (...rs) => rs.includes(role());
const moi = () => S.session.utilisateur;

/* ---------------- Serveur ---------------- */
async function api(action, data = {}, url) {
  url = url || (S.session && S.session.url);
  if (!navigator.onLine) throw new Error('Pas de connexion Internet');
  const ctrl = new AbortController();
  const minuteur = setTimeout(() => ctrl.abort(), 60000);
  let r;
  try {
    r = await fetch(url, { method: 'POST', body: JSON.stringify(Object.assign({ action, token: S.session && S.session.token }, S.session && S.session.env && url === S.session.url ? { env: S.session.env } : {}, data)),
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, signal: ctrl.signal });
  } catch (e) {
    // v2.0 : si l'adresse de l'entité a changé (bascule vers un autre compte Google), on la relit dans le Maître puis on réessaie une fois
    if (e.name !== 'AbortError' && !arguments[3] && CFG.maitre_url && url !== CFG.maitre_url && S.session && S.session.utilisateur && !S.session.via_maitre && navigator.onLine) {
      try {
        const rr = await api('resoudre', { login: S.session.utilisateur.login }, CFG.maitre_url, true);
        const ent = rr.ok && (rr.entites || []).find((x) => x.code === S.session.agence_code);
        if (ent && ent.url && ent.url !== S.session.url) { S.session.url = ent.url; await sauver('session'); return api(action, data, ent.url, true); }
      } catch (e2) { /* Maître injoignable aussi */ }
    }
    throw new Error(e.name === 'AbortError' ? 'Le serveur ne répond pas' : 'Serveur injoignable');
  } finally { clearTimeout(minuteur); }
  let j;
  try { j = await r.json(); } catch (e) { throw new Error('Réponse du serveur illisible (adresse /exec correcte ?)'); }
  if (j.env_test_ferme && S.session && S.session.env) { await quitterTest(j.erreur); throw new Error(j.erreur || 'Environnement de test fermé'); }
  if (j.session === false && S.session && S.session.env) { await quitterTest('Session de test expirée : retour à la production.'); throw new Error('Session de test expirée'); }
  if (j.horaire_alerte && Date.now() - (api.alerteHeure || 0) > 240000) { api.alerteHeure = Date.now(); toast(j.horaire_alerte, 9000); }
  if (j.changer_mdp) { aller('mdp_force', { maitre: !!(CFG.maitre_url && url === CFG.maitre_url) }); throw new Error(j.erreur || 'Changez votre mot de passe'); }
  if (j.session === false && CFG.maitre_url && url === CFG.maitre_url) { S.maitre = null; await sauver('maitre'); aller('connexion', { message: 'Session expirée : reconnectez-vous.' }); throw new Error('Session expirée'); }
  if (j.session === false) { S.session.token = ''; await sauver('session'); aller('connexion', { message: 'Session expirée : reconnectez-vous. Vos opérations en attente sont gardées.' }); throw new Error('Session expirée'); }
  return j;
}
/** v5.35 : calcul d'une période qui touche l'archive. Les mois archivés sont relus un par un (progression, bouton Arrêter), puis le calcul se fait avec ces lignes ; elles sont libérées ensuite. */
async function apiArchive(action, data, zone) {
  const m = await apiOk('archive_mois', { du: data.du, au: data.au });
  if (!m.mois.length) return apiOk(action, data);
  const jeton = 'J' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), id = S.navId;
  let i = 0, partiel = false, stop = false;
  const z = () => (zone ? $(zone) : null) || $('#vue');
  try {
    for (const mois of m.mois) {
      if (id !== S.navId) throw new Error('Écran quitté');
      z().innerHTML = `<div class="carte"><p>Lecture de l'archive : <b>${i} / ${m.mois.length}</b> mois (${esc(mois)})</p><progress max="${m.mois.length}" value="${i}"></progress><br><button class="btn second" id="arch-stop">Arrêter et afficher les mois déjà lus</button></div>`;
      const b = $('#arch-stop'); if (b) b.onclick = () => { stop = true; b.disabled = true; };
      const r = await apiOk('archive_charger', { jeton, mois });
      i++;
      if (r.plein) { partiel = true; break; }
      if (stop) { partiel = i < m.mois.length; break; }
    }
    const res = await apiOk(action, Object.assign({}, data, { archive_jeton: jeton }));
    res._archive = { mois: m.mois.length, lus: i, partiel };
    setTimeout(() => {
      if (id !== S.navId) return;
      const h = `<div class="alerte ${partiel ? 'rouge' : ''}">${partiel ? `<b>Chiffres partiels</b> : ${i} mois archivés sur ${m.mois.length} relus. Les totaux sont inférieurs à la réalité.` : `Période relue depuis l'archive (${m.mois.length} mois) : chiffres complets.`}</div>`;
      z().insertAdjacentHTML('afterbegin', h);
    }, 0);
    return res;
  } finally { apiOk('archive_liberer', { jeton }).catch(() => {}); }
}

async function apiOk(action, data) { const r = await api(action, data); if (!r.ok) throw new Error(r.erreur || 'Erreur'); return r; }

/** v6.04 : annulation. Le serveur prévient quand l'argent est déjà sorti ou quand la carte restera incomplète : on confirme, puis on renvoie. */
/** v6.06 : opérations à annuler ou à faire annuler, sous un prêt, un plan, un abandon ou un arrêté (liste préparée par le serveur). */
function blocAnnuler(titreB, ops) {
  const utiles = (ops || []).filter((o) => o.direct || o.demande || o.demandee || o.statut === 'ANNULEE');
  return !utiles.length ? '' : `<details><summary>${titreB} (${utiles.length})</summary>${utiles.map((o) => `<div class="ligne"><span>${esc(TYPE_LIBELLE[o.type] || o.type)}<div class="doux">${dateFr(o.date)}${o.recu ? ' · ' + esc(o.recu) : ''}${o.statut === 'ANNULEE' ? ' · annulé le ' + dateFr(o.annule_le) : o.demandee ? ' · annulation demandée' : ''}</div></span><b${o.statut === 'ANNULEE' ? ' style="text-decoration:line-through;opacity:.6"' : ''}>${fmt(o.montant)} ${SYMB}</b>
    ${o.direct || o.demande ? `<button class="btn second" data-xa="${esc(o.guid)}" data-dem="${o.direct ? '' : '1'}" data-lib="${esc((TYPE_LIBELLE[o.type] || o.type) + ', ' + fmt(o.montant) + ' ' + SYMB)}">${o.direct ? 'Annuler' : 'Demander l\'annulation'}</button>` : ''}</div>`).join('')}</details>`;
}
function lierAnnuler() {
  surClic('[data-xa]', (el) => action(el, async () => {
    if (!enLigneRequis()) return;
    const dem = !!el.dataset.dem, motif = prompt(`${dem ? 'Demander l\'annulation' : 'Annuler'} : ${el.dataset.lib}\nMotif (obligatoire) :`); if (!motif) return;
    const d = { guid: uuid(), cible: el.dataset.xa, motif };
    if (dem) await apiOk('annulation_demander', d); else { await apiAnnuler('annuler', d); await synchroniser(true); }
    toast(dem ? 'Demande envoyée' : 'Opération annulée', 5000); rafraichir();
  }));
}
async function apiAnnuler(action, data) {
  const r = await api(action, data);
  if (r.ok) return r;
  if (!r.confirmer) throw new Error(r.erreur || 'Erreur');
  if (!confirm(r.erreur + '\n\nContinuer quand même ?')) throw new Error('Annulation abandonnée : rien n\'a changé');
  return apiOk(action, { ...data, confirmer: 'OUI' });
}

function mesEnAttente() {
  if (!S.session) return [];
  return S.file.filter((f) => f.login === moi().login && f.agence === S.session.agence_code);
}

async function synchroniser(silencieux) {
  if (S.syncEnCours || !S.session || !S.session.token) return;
  if (!navigator.onLine) { if (!silencieux) toast('Hors ligne : les opérations seront envoyées dès que le réseau revient'); return; }
  S.syncEnCours = true; majEtat();
  envoyerEchecsImpression().catch(() => {});
  try {
    const ops = mesEnAttente().map((f) => f.op);
    const r = await api('sync', { ops });
    if (!r.ok) throw new Error(r.erreur);
    const vus = new Set();
    let anomalies = 0, erreurs = 0;
    r.resultats.forEach((res) => {
      vus.add(res.guid);
      S.resultats[res.guid] = res;
      if (res.statut === 'ANOMALIE') anomalies++;
      if (res.statut === 'ERREUR' || res.statut === 'A_REGULARISER') erreurs++;
      const rec = S.recus[res.guid];
      if (rec) {
        rec.statut = res.statut; rec.message = res.message || '';
        if (res.statut === 'VALIDE') { rec.part_tontine = res.part_tontine; rec.part_epargne = res.part_epargne; rec.dette_rembourse = (res.dette_tontine || 0) + (res.dette_epargne || 0); rec.frais_auto = res.frais_auto || null; rec.frais_lignes = res.frais_lignes || rec.frais_lignes || null; }
      }
    });
    S.file = S.file.filter((f) => !vus.has(f.op.guid));
    S.donnees = r.donnees;
    ((r.donnees && r.donnees.regul) || []).forEach((x) => { const rec = S.recus[x.guid]; if (rec && rec.statut === 'A_REGULARISER') { rec.statut = x.statut === 'ACCEPTEE' ? 'VALIDE' : 'REJETEE'; rec.message = x.motif_decision || ''; } });   // v5.57 : décision du chef
    S.derniereSync = r.serveur;
    nettoyerRecus();
    await sauver('file', 'resultats', 'recus', 'donnees', 'derniereSync');
    if (anomalies || erreurs) toast(`${anomalies + erreurs} opération(s) à vérifier : voir « Reçus du jour »`, 6000);
    else if (!silencieux) toast('Synchronisation terminée');
    if (S.pile.length && ['accueil', 'clients', 'client', 'recus'].includes(S.pile[S.pile.length - 1].vue)) rafraichir();
  } catch (e) {
    if (!silencieux) toast('Synchronisation impossible : ' + e.message);
  } finally { S.syncEnCours = false; majEtat(); }
  envoyerPhotos();
}

function nettoyerRecus() {
  const ks = Object.keys(S.recus).sort((a, b) => (S.recus[b].date || '').localeCompare(S.recus[a].date || ''));
  ks.slice(400).forEach((k) => delete S.recus[k]);
}

function majEtat() {
  const b = $('#etat-reseau');
  const n = mesEnAttente().length;
  b.className = 'pastille' + (!navigator.onLine ? ' hors' : n ? ' attente' : '');
  b.textContent = S.syncEnCours ? 'Envoi…' : !navigator.onLine ? `Hors ligne${n ? ' · ' + n : ''}` : n ? `${n} en attente` : 'À jour';
}

/* ---------------- Navigation ---------------- */
const VUES = {};
const THEMES = { VERT: ['Vert', '#0f5c4d', '#e6f2ef'], BLEU: ['Bleu', '#1A56DB', '#e8effc'], MAGENTA: ['Magenta', '#C026D3', '#f9e8fc'], INDIGO: ['Indigo', '#4F46E5', '#ecebfd'],
  TURQUOISE: ['Turquoise', '#0B7C86', '#e3f3f4'], ORANGE: ['Orange', '#C2410C', '#fbece4'], ARDOISE: ['Ardoise', '#475569', '#eaedf1'] };
function appliquerTheme(code) {
  const t = THEMES[code] || THEMES.VERT, st = document.documentElement.style, m = document.querySelector('meta[name=theme-color]');
  st.setProperty('--vert', t[1]); st.setProperty('--vert-clair', t[2]); if (m) m.setAttribute('content', t[1]);
}
/* ---------- Licence (v5.23) ---------- */
function licenceCourante() {
  if (!S.session || S.session.via_maitre) return null;
  return (S.donnees && S.donnees.licence) || S.session.licence || null;
}
function majBandeauLicence(vue) {
  const z = $('#bandeau-licence'); if (!z) return;
  const l = vue === 'connexion' ? null : licenceCourante();
  if (!l || !l.message || (l.etat !== 'GRACE' && l.etat !== 'EXPIRE')) { z.hidden = true; z.innerHTML = ''; return; }
  z.hidden = false;
  z.innerHTML = `<div class="alerte${l.etat === 'EXPIRE' ? ' rouge' : ''}">${esc(l.message)}</div>`;
}
/** Hors ligne : on garde l'accès pendant N jours après la dernière synchronisation (réglage du Maître), et jusqu'à la fin de la grâce. Renvoie le motif du blocage, ou ''. */
function licenceCaptureBloquee() {
  const l = licenceCourante();
  if (!l || l.etat === 'LIBRE') return '';
  if (l.refuse) return l.message;
  if (l.grace_fin && aujourdhui() > l.grace_fin) return 'Licence expirée : lecture seule. Contactez AGN Finance pour renouveler.';
  const n = Number(l.hors_ligne_jours) || 0;
  if (n > 0 && S.derniereSync) {
    const jours = Math.floor((Date.now() - new Date(String(S.derniereSync).replace(' ', 'T')).getTime()) / 86400000);
    if (jours >= n) return `Licence non vérifiée depuis ${jours} jours : reconnectez-vous au réseau et synchronisez avant de continuer.`;
  }
  return '';
}
function aller(vue, params = {}, remplacer) {
  appliquerTheme(S.session && S.session.token && S.session.utilisateur ? S.session.utilisateur.theme : '');
  if (remplacer) S.pile.pop();
  S.pile.push({ vue, params });
  rendre();
}
function retour() { if (S.pile.length > 1) { S.pile.pop(); rendre(); } }
function rafraichir() { rendre(); }
function rendre() {
  appliquerDevise();
  S.navId = (S.navId || 0) + 1;
  const { vue, params } = S.pile[S.pile.length - 1];
  $('#retour').hidden = S.pile.length <= 1 || vue === 'accueil' || vue === 'connexion';
  window.scrollTo(0, 0);
  majBandeauTest();
  majBandeauLicence(vue);
  try { VUES[vue](params); } catch (e) { console.error(e); $('#vue').innerHTML = `<div class="alerte rouge">Erreur d'affichage : ${esc(e.message)}</div>`; }
  majEtat();
}
/** Pour les réponses du serveur qui arrivent après un changement d'écran : true si l'écran affiché est toujours le même. */
/** v5.2 : libellé du retard, tontine et épargne séparés (retard d'épargne compté si le paramètre de l'agence est actif) */
function retardLib(st) {
  const re = D().agence && D().agence.retard_epargne !== false ? (st.retard_epargne || 0) : 0, rt = st.retard || 0;
  if (!rt && !re) return '';
  return 'Retard ' + (re ? `tontine ${fmt(rt)} · épargne ${fmt(re)}` : fmt(rt));
}
function ecranActif() { const id = S.navId; return () => id === S.navId; }
/* v5.71 : logos. Le serveur envoie les trois niveaux ; l'application choisit : agence, sinon (ancienne adresse) logo_url, sinon groupe, sinon AGN. */
const LOGOS = () => (D().agence && D().agence.logos) || {};
const FORMATS_LOGO = [['rawbt', 'RawBT'], ['t58', 'Ticket 58 mm'], ['t80', 'Ticket 80 mm'], ['a4', 'A4']];
function logoEffectif() { const L = LOGOS(); return L.agence || (D().agence && D().agence.logo_url) || L.groupe || L.agn || S.reglages.logo_agn || ''; }
const formatImpression = () => (S.reglages.impression === 'navigateur' ? 't58' : S.reglages.impression);
/** Logo à imprimer sur ce format : seulement si la case du format est cochée dans les réglages de l'agence. */
function logoImprime(mode) { const L = LOGOS(), l = (L.logo_formats || ['a4']).includes(mode) ? logoEffectif() : ''; return /^(data:|https:)/.test(l) ? l : ''; }
/** Mention de pied de reçu réglée au Maître : lignes à imprimer pour ce format (vide si le format n'est pas coché ou si tout est vide). */
function piedRecu(mode) { const p = LOGOS().pied; return p && (p.formats || []).includes(mode) ? [p.texte, p.contact, p.email].filter((x) => x && String(x).trim()) : []; }
function majLogoEntete() {
  const i = $('#logo-ent'); if (!i) return;
  const l = logoEffectif() || 'icon.svg', n = LOGOS().agn;
  if (i.getAttribute('src') !== l) i.src = l;
  i.hidden = false;
  if (n && S.reglages.logo_agn !== n) { S.reglages.logo_agn = n; sauver('reglages'); }   // mémorisé pour l'écran de connexion
}
function titre(t) { $('#titre').textContent = t; majLogoEntete(); }
/** Réduit une image choisie (PNG, JPEG, SVG…) à environ 128 px et la renvoie en PNG (base64) de moins de 20 000 caractères. */
function redimLogo(fichier) {
  return new Promise((ok, ko) => {
    const url = URL.createObjectURL(fichier), im = new Image();
    im.onload = () => {
      URL.revokeObjectURL(url);
      for (let max = 128; max >= 32; max = Math.round(max * 0.8)) {
        const k = Math.min(1, max / Math.max(im.naturalWidth || max, im.naturalHeight || max)), c = document.createElement('canvas');
        c.width = Math.max(1, Math.round((im.naturalWidth || max) * k)); c.height = Math.max(1, Math.round((im.naturalHeight || max) * k));
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        const d = c.toDataURL('image/png');
        if (d.length <= 20000) { ok(d); return; }
      }
      ko(new Error('Image trop complexe : choisissez un logo plus simple'));
    };
    im.onerror = () => { URL.revokeObjectURL(url); ko(new Error('Image illisible')); };
    im.src = url;
  });
}
function afficher(html) { $('#vue').innerHTML = html; }
function surClic(sel, f) { document.querySelectorAll(sel).forEach((el) => el.addEventListener('click', (e) => { e.preventDefault(); f(el, e); })); }
async function action(btn, f) {
  if (btn) btn.disabled = true;
  try { await f(); } catch (e) { toast(e.message, 6000); } finally { if (btn) btn.disabled = false; }
}
const enLigneRequis = () => { if (!navigator.onLine) { toast('Cette action demande une connexion Internet'); return false; } return true; };

/* ---------------- Données locales ---------------- */
const D = () => S.donnees || { clients: [], cartes: [], conditions: [], operations: [], agence: {} };
const client = (id) => D().clients.find((c) => c.id === id);
const cartesDuClient = (id) => D().cartes.filter((k) => k.client_id === id);

/** État d'une carte en tenant compte des cotisations pas encore envoyées. */
function etatLocal(carte, cleLocale) {
  const cle = cleLocale || carte.id;
  const e = carte.etat || {};
  const ops = [{ type: 'COTISATION', statut: 'VALIDE', part_tontine: e.cotise_tontine || 0, part_epargne: e.cotise_epargne || 0, dette_tontine: e.rembourse_tontine || 0 },
    { type: 'FRAIS_CARNET', statut: 'VALIDE', compte: 'TONTINE', montant: e.frais_tontine || 0 }];
  S.file.filter((f) => f.op.type === 'COTISATION' && f.carteLocale === cle).forEach((f) => {
    ops.push({ type: 'COTISATION', statut: 'VALIDE', part_tontine: f.op.part_tontine, part_epargne: f.op.part_epargne, dette_tontine: f.op.dette_tontine || 0 });
    if (f.fraisAuto && f.fraisAuto.compte === 'TONTINE') ops.push({ type: f.fraisAuto.type, statut: 'VALIDE', compte: 'TONTINE', montant: f.fraisAuto.montant });
  });
  return agnEtatCarte(carte, carte, ops, aujourdhui());
}

/** Solde épargne du client sur ce téléphone : base du serveur + cartes actives recalculées + opérations en attente. */
function soldeEpargneLocal(cl) {
  let s = Number(cl.solde_epargne_base !== undefined ? cl.solde_epargne_base : cl.solde_epargne) || 0;
  cartesDuClient(cl.id).forEach((k) => {
    const st = etatLocal(k); s += st.cotise_epargne - st.commission_epargne;
    const cc = carteCourante(k); if (cc.nouvelle) s += cc.etat.cotise_epargne - cc.etat.commission_epargne;
  });
  S.file.filter((f) => f.op.client_id === cl.id).forEach((f) => {
    s += Number(f.op.dette_epargne) || 0;
    if (f.fraisAuto && f.fraisAuto.compte === 'EPARGNE') s -= f.fraisAuto.montant;
    if (f.fraisLignes) f.fraisLignes.dettes.forEach((x) => { if (x.compte === 'EPARGNE') s -= x.montant; });
  });
  return s;
}

/** Carte qui recevra la prochaine cotisation : la carte active, ou une « nouvelle carte » créée à la synchronisation. */
function carteCourante(k) {
  const st = etatLocal(k);
  if (!st.terminee) return { carte: k, cle: k.id, etat: st, nouvelle: false };
  const v = Object.assign({}, k, { date_debut: aujourdhui(), etat: { cotise_tontine: 0, cotise_epargne: 0, rembourse_tontine: 0, frais_tontine: 0 }, numero: Number(k.numero) + 1 });
  const cle = 'V-' + k.contrat_id;
  return { carte: v, cle, etat: etatLocal(v, cle), nouvelle: true, ancienne: k };
}

function fraisDus(cl, k) {
  if (k.frais_liste) return null; // v5.10 : liste de frais du produit, voir lignesFraisLocales
  const regime = String(k.regime_frais || 'AUCUN').toUpperCase();
  const compte = String(k.frais_paiement || 'ESPECES').toUpperCase();
  const enFile = (type, filtre) => S.file.some((f) => (f.op.type === type && filtre(f.op)) || (f.fraisAuto && f.fraisAuto.type === type && filtre(f.op)));
  // frais d'ouverture : du produit (régime OUVERTURE) ou de l'agence en plus du carnet (v4.3, nouveaux clients seulement)
  const fo = Number(k.frais_ouverture) || 0;
  if ((regime === 'OUVERTURE' || (fo > 0 && !cl.frais_ouverture_exempt)) && !cl.frais_ouverture_paye && !enFile('FRAIS_OUVERTURE', (o) => o.client_id === cl.id)) return { type: 'FRAIS_OUVERTURE', montant: regime === 'OUVERTURE' ? k.montant_frais : fo, compte };
  if (regime === 'CARNET' && !k.carnet_frais_paye && !enFile('FRAIS_CARNET', (o) => o.carte_id === k.id)) {
    // carnet en espèces : on ne doit que le reste après les acomptes déjà versés (serveur) ou en attente (téléphone)
    const acomptes = (Number(k.carnet_acompte) || 0) + S.file.filter((f) => f.acompteCarnet && f.acompteCarnet.carnetId === k.carnet_id).reduce((t, f) => t + f.acompteCarnet.montant, 0);
    return { type: 'FRAIS_CARNET', montant: compte === 'ESPECES' ? Math.max(0, Number(k.montant_frais) - acomptes) : k.montant_frais, total: Number(k.montant_frais), compte };
  }
  return null;
}

/** v5.10 (R-042, R-043) : frais du produit côté téléphone = lignes envoyées par le serveur, moins ce qui attend déjà dans la file (même portée). */
function lignesFraisLocales(cl, k) {
  const fl = k && k.frais_liste; if (!fl) return null;
  const portee = (l, f) => {
    const o = f.op; if (o.client_id !== cl.id) return false;
    if (l.condition === 'CLIENT') return true;
    const kk = (D().cartes || []).find((x) => x.id === o.carte_id); if (!kk) return false;
    return l.condition === 'CARNET' ? kk.carnet_id === k.carnet_id : l.condition === 'CONTRAT' ? kk.contrat_id === k.contrat_id : kk.id === k.id;
  };
  const lignes = fl.lignes.map((l) => {
    let restant = l.restant, aIns = l.a_inscrire;
    S.file.forEach((f) => {
      if (!f.fraisLignes || !portee(l, f)) return;
      f.fraisLignes.prises.filter((x) => x.code === l.code).forEach((x) => { restant = Math.max(0, restant - x.montant); });
      if (f.fraisLignes.dettes.some((x) => x.code === l.code)) aIns = false;
    });
    return Object.assign({}, l, { restant, a_inscrire: aIns });
  });
  let dE = Number(fl.dette_e) || 0, dT = Number(fl.dette_t) || 0;
  S.file.forEach((f) => { if (f.fraisLignes && f.op.client_id === cl.id) f.fraisLignes.dettes.forEach((x) => { if (x.compte === 'EPARGNE') dE += x.montant; else if (f.op.carte_id === k.id) dT += x.montant; }); });
  return { lignes, dette_e: dE, dette_t: dT };
}

/** v5.10 : ce que le prochain versement doit couvrir (frais exigibles) et ce qui sera inscrit en dette. */
function infoFraisHtml(FL) {
  const du = FL.lignes.filter((l) => l.restant > 0), dettes = FL.lignes.filter((l) => l.a_inscrire);
  return (du.length ? `<div class="alerte">Frais pris en premier sur ce versement : ${du.map((l) => `${esc(l.libelle)} ${fmt(l.restant)} ${SYMB}`).join(', ')}. Tant qu'ils ne sont pas couverts, la mise n'est pas comptée.</div>` : '')
    + (dettes.length ? `<div class="alerte">À l'ouverture, ${dettes.map((l) => `${esc(l.libelle)} ${fmt(l.montant)} ${SYMB}`).join(', ')} sera inscrit en dette sur le compte ${dettes.some((l) => l.compte === 'TONTINE') ? 'tontine/' : ''}épargne du client : il n'est pas prélevé sur les versements.</div>` : '');
}

/* ---------------- Création d'une opération hors ligne ---------------- */
async function creerOperation(type, cl, carteInfo, montant, parts, pay) {
  const u = moi();
  const blocLic = licenceCaptureBloquee(); if (blocLic) throw new Error(blocLic);
  const el = regleEnLigne();   // v5.57 : groupe en ligne obligatoire
  if (el && Number(el.delai) === 0 && !navigator.onLine) throw new Error(`Connexion requise : encaissement impossible hors ligne (groupe « ${el.groupe} » : en ligne obligatoire)`);
  if (el && Number(el.delai) > 0) {
    const att = mesEnAttente();
    const age = att.length ? Math.max(...att.map((f) => ageMinutes(f.op.date_terrain))) : 0;
    if (att.length && age >= Number(el.delai)) throw new Error(`Délai hors ligne de ${el.delai} min atteint (la plus ancienne opération attend depuis ${Math.floor(age)} min) : reconnectez-vous et synchronisez avant de continuer`);
  }
  const plafondHL = Number((D().agence || {}).plafond_hors_ligne) || 0;
  if (plafondHL > 0) {
    const attente = mesEnAttente().reduce((t, f) => t + (Number(f.op.montant) || 0), 0);
    if (attente + montant > plafondHL) throw new Error(`Plafond atteint, synchronisez d'abord : ${fmt(attente)} ${SYMB} en attente, plafond ${fmt(plafondHL)} ${SYMB}`);
  }
  S.compteur = Number(S.compteur) + 1;
  const recu = agnNumeroRecu(u.code_collecteur, S.compteur);
  const date = dateHeureLocale();
  const carteId = carteInfo ? (carteInfo.ancienne ? carteInfo.ancienne.id : carteInfo.carte.id) : '';
  const op = { guid: uuid(), recu, type, client_id: cl.id, carte_id: carteId, montant, part_tontine: parts ? parts.tontine : 0,
    part_epargne: parts ? parts.epargne : 0, dette_tontine: parts ? parts.dette_tontine || 0 : 0, dette_epargne: parts ? parts.dette_epargne || 0 : 0,
    date_terrain: date, code: agnCodeRecu(recu, montant, carteId, date.slice(0, 10), S.session.secret_recu) };
  if (el && Number(el.delai) === 0) op.direct = true;
  if (pay && pay.plan_id) op.plan_id = pay.plan_id;
  if (pay && pay.moyen && pay.moyen !== 'ESPECES') { op.moyen = pay.moyen; op.reference = pay.reference || ''; }
  if (pay && pay.lat !== undefined && pay.lat !== null) { op.lat = pay.lat; op.lon = pay.lon; }
  const fraisAuto = parts && parts.frais_montant ? { type: parts.frais_type, montant: parts.frais_montant, compte: parts.frais_compte } : null;
  const acompteCarnet = parts && parts.acompte ? { montant, carnetId: carteInfo.carte.carnet_id } : null;
  const fraisLignes = parts && parts.pf ? parts.pf : null;
  S.file.push({ login: u.login, agence: S.session.agence_code, op, carteLocale: carteInfo ? carteInfo.cle : '', fraisAuto, acompteCarnet, fraisLignes });
  let apres = null;
  if (type === 'COTISATION') apres = etatLocal(carteInfo.carte, carteInfo.cle);
  const k = carteInfo ? carteInfo.carte : null;
  S.recus[op.guid] = {
    guid: op.guid, recu, moyen: op.moyen || '', reference: op.reference || '', type: acompteCarnet ? 'ACOMPTE_CARNET' : type, date, statut: 'EN_ATTENTE', montant, login: u.login, collecteur: u.nom, code_collecteur: u.code_collecteur,
    client: `${cl.nom} ${cl.prenom || ''}`.trim(), client_id: cl.id, client_tel: cl.telephone, carte_id: carteId,
    carnet: k ? k.carnet_numero : '', libelle: k ? k.libelle : '', part_tontine: op.part_tontine, part_epargne: op.part_epargne,
    pcn: apres ? apres.pcn : '', nb: k ? k.nb_echeances : '', cotise: apres ? apres.cotise_tontine + apres.cotise_epargne : '',
    retard: apres ? apres.retard : '', retard_epargne: apres && D().agence && D().agence.retard_epargne !== false ? apres.retard_epargne : '', nouvelle_carte: carteInfo && carteInfo.nouvelle,
    dette_rembourse: op.dette_tontine + op.dette_epargne, frais_auto: fraisAuto, frais_lignes: fraisLignes,
    dette_restante: apres ? apres.dette_tontine + Math.max(0, -soldeEpargneLocal(cl)) : '',
    souffrance: k && apres ? souffranceCarte(k, apres).montant : 0, souffrance_en: k && apres ? souffranceCarte(k, apres).en : false,
    solde_epargne: k && Number(k.mise_epargne) ? soldeEpargneLocal(cl) : '',
    qr: agnQrRecu(recu, montant, carteId, date.slice(0, 10), S.session.secret_recu)
  };
  await sauver('compteur', 'file', 'recus');
  if (!(pay && pay.sansSync)) { if (el && Number(el.delai) === 0) await confirmerStrict(op.guid); else synchroniser(true); }
  return op.guid;
}

/** v5.57 : en ligne strict — l'opération doit être confirmée par le serveur (nouvel essai pendant 60 s avec le même identifiant). */
async function confirmerStrict(guid) {
  const fin = Date.now() + 60000;
  while (Date.now() < fin) {
    if (navigator.onLine) { while (S.syncEnCours) await pause(300); await synchroniser(true); }
    const rec = S.recus[guid];
    if (rec && rec.statut !== 'EN_ATTENTE') {
      if (rec.statut === 'ERREUR' || rec.statut === 'A_REGULARISER') throw new Error(rec.message || 'Opération non enregistrée');
      return rec;
    }
    await pause(3000);
  }
  throw new Error('Non confirmé : l\'opération est peut-être enregistrée. Vérifiez dans « Reçus du jour » avant de ressaisir.');
}

/* ---------------- Reçus ---------------- */
/* v5.85 : le QR ne bloque jamais un reçu. Bibliothèque absente ou en erreur : mention « QR indisponible », échec noté sur l'appareil et signalé à l'agence (une fois par reçu). */
const MENTION_QR = 'QR indisponible';
const qrAgence = () => !(D() && D().agence && D().agence.recu_qr === false);
function qrEchoue(r, e) {
  try { console.warn(MENTION_QR, e && e.message); } catch (x) { /* rien */ }
  if (!S.reglages) return;
  S.reglages.qr_dernier_echec = dateHeureLocale();
  if (!r || !r.guid) return;
  const vus = S.reglages.qr_signales = S.reglages.qr_signales || {};
  if (vus[r.guid]) return;
  vus[r.guid] = 1; const ks = Object.keys(vus); if (ks.length > 300) delete vus[ks[0]];
  (S.reglages.impr_echecs = S.reglages.impr_echecs || []).push({ guid: r.guid, recu: r.recu || '', date: dateHeureLocale(), motif: MENTION_QR });
  Promise.resolve(sauver('reglages')).then(() => envoyerEchecsImpression()).catch(() => {});
}
function qrSvg(texte, taille, r) {
  try { const q = qrcode(0, 'M'); q.addData(texte); q.make(); return q.createSvgTag(taille || 3, 0); } catch (e) { qrEchoue(r, e); return ''; }
}
function lignesRecu(r) {
  if (r.lignes_libres) return qrAgence() ? r.lignes_libres : r.lignes_libres.filter((l) => l[0] !== 'qr');
  const a = D().agence || {};
  const titreOp = r.type === 'COTISATION' ? `DÉPÔT : ${(r.libelle || 'TONTINE').toUpperCase()}` : (TYPE_LIBELLE[r.type] || r.type).toUpperCase();
  const L = [];
  L.push(['c', `!! ${a.message || 'Conservez ce reçu, merci !'} !!`]);
  L.push(['t', a.nom || S.session.agence_nom]);
  if (a.telephone_agence) L.push(['c', a.telephone_agence]);
  if (r.duplicata) L.push(['f', 'DUPLICATA']);
  L.push(['sep']);
  L.push(['c', titreOp]);
  L.push(['l', 'Date', dateFr(r.date)]);
  L.push(['l', 'N° reçu', r.recu || r.guid.slice(0, 8)]);
  if (r.carnet) L.push(['l', 'Carnet', r.carnet]);
  if (r.carte_id) L.push(['l', 'Carte', r.carte_id + (r.nouvelle_carte ? ' (+1)' : '')]);
  L.push(['l', 'Client', r.client]);
  L.push(['m', 'Montant', fmt(r.montant) + ' ' + SYMB + '']);
  if (r.moyen && r.moyen !== 'ESPECES') L.push(['l', 'Payé par', `${r.moyen}${r.reference ? ' réf ' + r.reference : ''}`]);
  if (r.dette_rembourse) L.push(['l', ' dont dette remboursée', fmt(r.dette_rembourse)]);
  if (r.type === 'COTISATION' && (r.part_epargne || r.dette_rembourse)) { L.push(['l', ' dont tontine', fmt(r.part_tontine)]); if (r.part_epargne) L.push(['l', ' dont épargne', fmt(r.part_epargne)]); }
  if (r.frais_auto) L.push(['l', r.frais_auto.compte === 'ESPECES' ? 'Carnet soldé (acompte + versement)' : `${r.frais_auto.type === 'FRAIS_OUVERTURE' ? 'Frais ouverture' : 'Frais carnet'} (cpte ${cpt(r.frais_auto.compte)})`, r.frais_auto.compte === 'ESPECES' ? '' : '-' + fmt(r.frais_auto.montant)]);
  if (r.frais_lignes) {
    r.frais_lignes.prises.forEach((x) => L.push(['l', 'Frais ' + x.code.toLowerCase() + (x.complete ? '' : ' (acompte)'), fmt(x.montant) + ' ' + SYMB + '']));
    r.frais_lignes.dettes.forEach((x) => L.push(['l', 'Dette inscrite ' + x.code.toLowerCase(), fmt(x.montant) + ' ' + SYMB + '']));
  }
  (r.extra || []).forEach((x) => L.push(['l', x[0], x[1]]));
  if (r.statut === 'EN_ATTENTE') { L.push(['f', 'PROVISOIRE']); L.push(['c', 'Un message de confirmation vous sera envoyé']); }
  else L.push(['c', STATUT_LIBELLE[r.statut] || r.statut]);
  if (r.statut === 'ANNULEE') L.push(['f', 'ANNULÉ']);
  if (r.pcn !== '' && r.pcn !== undefined) L.push(['l', 'Position carte (PCN)', `${r.pcn}${r.nb ? '/' + r.nb : ''}`]);
  if (r.retard) L.push(['l', 'Retard tontine', fmt(r.retard) + ' ' + SYMB + '']);
  if (r.retard_epargne) L.push(['l', 'Retard épargne', fmt(r.retard_epargne) + ' ' + SYMB + '']);
  if (r.solde_epargne !== '' && r.solde_epargne !== undefined) L.push(['l', 'Solde épargne', fmt(r.solde_epargne) + ' ' + SYMB + '']);
  if (r.dette_restante) L.push(['l', 'Reste à devoir', fmt(r.dette_restante) + ' ' + SYMB + '']);
  if (r.souffrance) L.push(['m', 'Reste à devoir (avance)' + (r.souffrance_en ? ' - EN SOUFFRANCE' : ''), fmt(r.souffrance) + ' ' + SYMB + '']);
  L.push(['l', 'Terminal', S.appareil]);
  L.push(['l', r.type === 'COTISATION' || r.type === 'ACOMPTE_CARNET' || r.type === 'FRAIS_OUVERTURE' || r.type === 'FRAIS_CARNET' ? 'Collecteur' : 'Agent', `${r.code_collecteur || ''}`]);
  if (r.qr && !r.sans_qr && qrAgence()) L.push(['qr', r.qr]);   // v5.56 : QR au choix par format (jamais retiré d'un duplicata)
  L.push(['c', 'Merci de votre confiance']);
  return a.recu_solde_epargne === false ? L.filter((l) => l[1] !== 'Solde épargne') : L;   // v6.09 : un seul endroit pour tous les formats et duplicatas
}

function recuHtml(r, mode) {
  mode = mode || formatImpression();
  const lg = logoImprime(mode), pied = piedRecu(mode);
  const h = lignesRecu(r).map((l) => {
    if (l[0] === 'c') return `<div class="c">${esc(l[1])}</div>`;
    if (l[0] === 't') return `<div class="c t">${esc(l[1])}</div>`;
    if (l[0] === 'f') return `<div class="filigrane">${esc(l[1])}</div>`;
    if (l[0] === 'sep') return '<div class="sep"></div>';
    if (l[0] === 'l') return `<div class="l"><span>${esc(l[1])}</span><span>${esc(l[2])}</span></div>`;
    if (l[0] === 'm') return `<div class="l t"><span>${esc(l[1])}</span><span>${esc(l[2])}</span></div>`;
    if (l[0] === 'qr') return qrSvg(l[1], 3, r) || `<div class="c">${MENTION_QR}</div>`;
    return '';
  }).join('');
  return `<div class="recu">${lg ? `<img class="logo-t" src="${esc(lg)}" alt="">` : ''}${h}${pied.length ? `<div class="sep"></div>${pied.map((x) => `<div class="c pied">${esc(x)}</div>`).join('')}` : ''}</div>`;
}

function recuTexte(r) {
  return lignesRecu(r).filter((l) => l[0] !== 'qr' && l[0] !== 'sep').map((l) => l[0] === 'l' || l[0] === 'm' ? `${l[1]} : ${l[2]}` : l[1]).join('\n');
}

/* Page de code CP850, comme le programme WinDev Mobile actuel (accents corrects sur le NT-6001). */
const CP850 = (() => {
  const t = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»';
  const m = {}; for (let i = 0; i < t.length; i++) m[t[i]] = 0x80 + i;
  Object.assign(m, { 'Á': 0xb5, 'Â': 0xb6, 'À': 0xb7, '©': 0xb8, 'ã': 0xc6, 'Ã': 0xc7, 'Ê': 0xd2, 'Ë': 0xd3, 'È': 0xd4, 'Í': 0xd6, 'Î': 0xd7, 'Ï': 0xd8,
    'Ì': 0xde, 'Ó': 0xe0, 'ß': 0xe1, 'Ô': 0xe2, 'Ò': 0xe3, 'õ': 0xe4, 'Õ': 0xe5, 'Ú': 0xe9, 'Û': 0xea, 'Ù': 0xeb, '°': 0xf8, '·': 0xfa, 'œ': 0x6f, 'Œ': 0x4f });
  return m;
})();
function sansAccents(s) { return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’‘]/g, "'").replace(/[^\x20-\x7e]/g, '?'); }

/** Reçu au format ESC/POS (imprimantes de tickets 58 mm). */
function recuEscPos(r) {
  const W = Number(S.reglages.largeur) || 32;
  const b = [];
  const octets = (s) => {
    for (const ch of String(s).replace(/[’‘]/g, "'").replace(/[«»]/g, '"').replace(/ /g, ' ')) {
      const c = ch.charCodeAt(0);
      if (c < 128) b.push(c);
      else if (S.reglages.accents && CP850[ch]) b.push(CP850[ch]);
      else { const x = sansAccents(ch); b.push(x.charCodeAt(0) < 128 ? x.charCodeAt(0) : 63); }
    }
  };
  const cmd = (...x) => b.push(...x);
  const ligne = (g, d) => { g = String(g); d = String(d); const esp = W - g.length - d.length; octets(esp >= 1 ? g + ' '.repeat(esp) + d : g + '\n' + ' '.repeat(Math.max(0, W - d.length)) + d); octets('\n'); };
  cmd(27, 64);
  if (S.reglages.accents) cmd(27, 116, 2); // page de code PC850
  lignesRecu(r).forEach((l) => {
    if (l[0] === 'c' || l[0] === 't' || l[0] === 'f') {
      cmd(27, 97, 1); if (l[0] !== 'c') cmd(27, 69, 1); if (l[0] === 't') cmd(29, 33, 17);
      octets(l[1] + '\n'); cmd(29, 33, 0, 27, 69, 0, 27, 97, 0);
    } else if (l[0] === 'sep') octets('-'.repeat(W) + '\n');
    else if (l[0] === 'l') ligne(l[1], l[2]);
    else if (l[0] === 'm') { cmd(27, 69, 1); ligne(l[1], l[2]); cmd(27, 69, 0); }
    else if (l[0] === 'qr') {
      const d = Array.from(new TextEncoder().encode(l[1]));
      const n = d.length + 3;
      cmd(27, 97, 1, 29, 40, 107, 4, 0, 49, 65, 50, 0, 29, 40, 107, 3, 0, 49, 67, 5, 29, 40, 107, 3, 0, 49, 69, 49);
      cmd(29, 40, 107, n & 255, n >> 8, 49, 80, 48, ...d, 29, 40, 107, 3, 0, 49, 81, 48, 10, 27, 97, 0);
    }
  });
  const pied = piedRecu('rawbt');
  if (pied.length) { cmd(27, 97, 1); octets('-'.repeat(W) + '\n'); pied.forEach((x) => octets(x + '\n')); cmd(27, 97, 0); }
  cmd(10, 10, 10, 29, 86, 66, 0);
  return new Uint8Array(b);
}

function recuA4(r) {
  const a = D().agence || {};
  const L = lignesRecu(r).filter((l) => (l[0] === 'l' || l[0] === 'm') && !(r.signatures && /^Signature/.test(l[1])));
  const qr = (() => { if (!r.qr || r.sans_qr || !qrAgence()) return ''; return qrSvg(r.qr, 3, r) || `<div class="doux">${MENTION_QR}</div>`; })();
  const titreOp = r.titre || (r.type === 'COTISATION' ? `Dépôt : ${r.libelle || 'tontine'}` : (TYPE_LIBELLE[r.type] || r.type));
  const exemplaire = (nom) => `<section class="a4-ex">
    <header>${logoImprime('a4') ? `<img src="${esc(logoImprime('a4'))}" alt="">` : ''}<div><div class="a4-agence">${esc(a.nom || S.session.agence_nom)}</div>
      <div>${esc(a.telephone_agence || '')}</div></div><div class="a4-ex-nom">${nom}</div></header>
    <h1>${esc(titreOp)}${r.duplicata ? ' — DUPLICATA' : ''}${r.statut === 'ANNULEE' ? ' — ANNULÉ' : ''}</h1>
    <div class="a4-corps"><table>${L.map((l) => `<tr${l[0] === 'm' ? ' class="a4-m"' : ''}><td>${esc(l[1])}</td><td>${esc(l[2])}</td></tr>`).join('')}
      ${r.sans_statut ? '' : `<tr><td>Statut</td><td>${esc(STATUT_LIBELLE[r.statut] || r.statut)}</td></tr>`}</table>${qr}</div>
    <div class="a4-sign">${(r.signatures || ['Signature du client', 'Signature et cachet de l\'agence']).map((x) => `<div>${esc(x)}</div>`).join('')}</div>
    <div class="a4-pied">${esc(a.message || '')}</div>${piedRecu('a4').length ? `<div class="a4-mention">${esc(piedRecu('a4').join(' · '))}</div>` : ''}</section>`;
  return `<div class="a4">${exemplaire('Exemplaire client')}<div class="a4-coupe">✂</div>${exemplaire('Exemplaire agence')}</div>`;
}

function imprimerRecu(r0) {
  const mode = S.reglages.impression === 'navigateur' ? 't58' : S.reglages.impression;
  // v5.56 : le QR est imprimé selon le réglage du format ; un duplicata le garde toujours
  const r = r0.duplicata || S.reglages['qr_' + mode] !== false ? r0 : Object.assign({}, r0, { sans_qr: true });
  if (mode === 'rawbt') {
    const o = recuEscPos(r);
    let bin = ''; o.forEach((x) => { bin += String.fromCharCode(x); });
    window.location.href = 'intent:base64,' + btoa(bin) + '#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;';
    setTimeout(() => confirmerImpression(r0), 2500);
    return;
  }
  const z = $('#impression');
  z.className = mode === 'a4' ? 'f-a4' : mode === 't80' ? 'f-80' : 'f-58';
  z.innerHTML = mode === 'a4' ? recuA4(r) : recuHtml(r, mode);
  let st = $('#style-page');
  if (!st) { st = document.createElement('style'); st.id = 'style-page'; document.head.appendChild(st); }
  st.textContent = `@page { size: ${mode === 'a4' ? 'A4' : mode === 't80' ? '80mm auto' : '58mm auto'}; margin: ${mode === 'a4' ? '12mm' : '0'}; }`;
  setTimeout(() => { window.print(); setTimeout(() => confirmerImpression(r0), 600); }, 80);
}

/** Contrôle d'impression (paramètre recu_controle_impression) : le collecteur confirme que le reçu est sorti ; sinon l'échec est signalé à l'agence. */
function controleImpression() { return !!(D() && D().agence && D().agence.recu_controle && D().agence.recu_controle.actif); }
function duplicataPermis() {
  const c = (D() && D().agence && D().agence.recu_controle) || {};
  return !c.actif || c.qui === 'TOUS' || (c.qui === 'CHEF_ADMIN' && estRole('ADMIN', 'CHEF'));
}
async function confirmerImpression(r) {
  if (!controleImpression() || r.duplicata || r.guid === 'test' || !S.recus[r.guid]) return;
  if (confirm('L\'impression s\'est-elle bien passée ?\n\nOK = oui, Annuler = non (le reçu pourra être réimprimé comme un original).')) {
    S.recus[r.guid].imprime = true; await sauver('recus');
    if (S.pile.length && S.pile[S.pile.length - 1].vue === 'recu') rendre();
  } else {
    (S.reglages.impr_echecs = S.reglages.impr_echecs || []).push({ guid: r.guid, recu: r.recu, date: dateHeureLocale() }); await sauver('reglages');
    envoyerEchecsImpression();
  }
}
async function envoyerEchecsImpression() {
  const l = S.reglages.impr_echecs || [];
  if (!l.length || !navigator.onLine || !S.session || !S.session.token) return;
  const reste = [];
  for (const x of l) { try { const q = await api('impression_signaler', x); if (!q.ok) reste.push(x); } catch (e) { reste.push(x); } }
  S.reglages.impr_echecs = reste; await sauver('reglages');
}

function numeroWhatsapp(t, clientId) {
  let n = String(t || '').replace(/\D/g, '');
  if (!n) return '';
  const cl = clientId ? client(clientId) : null, cfg = cfgTelPays(cl && cl.pays_tel);
  const ind = cfg.pays || S.reglages.indicatif || '229';
  if (n.startsWith('00')) n = n.slice(2);
  else if (!n.startsWith(ind)) { if (cfg.sans_zero && n.startsWith('0')) n = n.slice(1); n = ind + n; }
  return n;
}
function envoyerWhatsapp(r) {
  const n = numeroWhatsapp(r.client_tel, r.client_id);
  window.open(`https://wa.me/${n}?text=${encodeURIComponent(recuTexte(r))}`, '_blank');
}

/* =================================================================== */
/* ============================== VUES =============================== */
/* =================================================================== */

VUES.connexion = (p) => {
  titre('AGN FINANCE');
  const ags = CFG.agences || [];
  const unique = !!CFG.maitre_url; // v2.0 : lien unique, l'entité est trouvée par le Maître AGN
  const enAttente = S.file.length;
  const loginMemo = S.session && S.session.utilisateur && !S.session.via_maitre ? S.session.utilisateur.login : (S.maitre ? S.maitre.utilisateur.login : '');
  afficher(`
    <img class="logo-conn" src="${esc(S.reglages.logo_agn || 'icon.svg')}" alt="">
    <div class="carte">
      <h2>Connexion</h2>
      ${p.message ? `<div class="alerte">${esc(p.message)}</div>` : ''}
      ${enAttente ? `<div class="alerte">${enAttente} opération(s) enregistrée(s) sur ce téléphone attendent l'envoi. Elles partiront à la connexion du même collecteur.</div>` : ''}
      ${unique ? '' : `<label for="ag">Agence</label>
      <select id="ag">${ags.map((a, i) => `<option value="${i}" ${S.session && S.session.agence_code === a.code ? 'selected' : ''}>${esc(a.nom)}</option>`).join('')}</select>`}
      <label for="lg">Identifiant</label><input id="lg" autocomplete="username" autocapitalize="none" value="${esc(loginMemo)}">
      <label for="mp">Mot de passe</label><input id="mp" type="password" autocomplete="current-password">
      <div id="zent"></div>
      <div id="zprog"></div>
      <button class="btn plein" id="go">Se connecter</button>
      <p class="doux">Version ${VERSION_APP}</p>
    </div>`);
  const memoDe = (l) => (S.agencesMemo || {})[String(l || '').trim().toLowerCase()];
  if (unique) { const m0 = memoDe(loginMemo); if (m0) reveillerAgence(m0.url); const l = $('#lg'); if (l) l.addEventListener('change', () => { const m = memoDe(l.value); if (m) reveillerAgence(m.url); }); }
  surClic('#go', (b) => action(b, async () => {
    const login = $('#lg').value.trim().toLowerCase(), mdp = $('#mp').value;
    const prog = progressionConnexion();
    try {
    if (!unique) {
      const ag = ags[Number($('#ag').value)];
      if (!ag) throw new Error('Aucune agence configurée (fichier config.js)');
      return await connecterEntite(ag, login, mdp, prog);
    }
    const memo = memoDe(login);
    if (memo && !($('#ent') && $('#ent').value)) return await connecterEntite({ code: memo.code, nom: memo.nom, url: memo.url }, login, mdp, prog);
    let ent = null, seul = false;
    try {
      prog.etape('Recherche de votre agence');
      const res = await api('resoudre', { login }, CFG.maitre_url);
      prog.fin();
      if (!res.ok) throw new Error(res.erreur);
      if (res.maitre) { prog.etape('Connexion au Maître'); return await connexionMaitre(login, mdp); }
      const liste = res.entites; seul = liste.length === 1;
      const choisi = $('#ent') ? $('#ent').value : '';
      if (liste.length > 1 && !choisi) {
        $('#zent').innerHTML = `<label for="ent">Entité</label><select id="ent">${liste.map((x) => `<option value="${esc(x.code)}">${esc(x.nom)}</option>`).join('')}</select>`;
        toast('Choisissez votre entité puis appuyez de nouveau sur Se connecter', 5000); return;
      }
      ent = liste.length === 1 ? liste[0] : liste.find((x) => x.code === choisi);
    } catch (e) {
      // Maître injoignable : on reprend la dernière entité de ce téléphone
      const memo = S.session && S.session.utilisateur && !S.session.via_maitre && S.session.utilisateur.login === login;
      if (!memo || !/injoignable|répond pas|Pas de connexion/.test(e.message)) throw e;
      ent = { code: S.session.agence_code, nom: S.session.agence_nom, url: S.session.url };
    }
    const fait = await connecterEntite(ent, login, mdp, prog);
    if (seul && ent && ent.url) { S.agencesMemo[login] = { code: ent.code, nom: ent.nom, url: ent.url }; await sauver('agencesMemo'); }   // v5.72 : la prochaine connexion saute la recherche par le Maître
    return fait;
    } catch (e) { prog.fin(true); throw e; }
  }));
};

async function connecterEntite(ag, login, mdp, prog) {
  if (prog) prog.etape('Vérification du mot de passe');
  const r = await api('login', { login, mdp }, ag.url);
  if (!r.ok) { if (S.agencesMemo[login]) { delete S.agencesMemo[login]; await sauver('agencesMemo'); } throw new Error(r.erreur); }
  if (prog) prog.fin();
  return ouvrirEntite(ag, r, prog);
}

/** v5.72 : étapes de connexion visibles, avec leur durée (aide à repérer ce qui est lent). */
function progressionConnexion() {
  const zone = $('#zprog'), lignes = [], t0 = Date.now(); let cur = null;
  const dessiner = () => { if (zone) zone.innerHTML = lignes.map((l) => `<div class="doux">${esc(l)}</div>`).join(''); };
  const sec = (ms) => (ms / 1000).toFixed(1).replace('.', ',') + ' s';
  const o = { durees: [],
    etape(nom) { o.fin(); cur = { nom, t: Date.now() }; lignes.push(nom + '…'); dessiner(); },
    fin(echec) { if (!cur) return; const d = Date.now() - cur.t; o.durees.push([cur.nom, d]); lignes[lignes.length - 1] = (echec ? '✗ ' : '✓ ') + cur.nom + ' (' + sec(d) + ')'; cur = null; dessiner(); },
    bilan() { o.fin(); return 'Connecté en ' + sec(Date.now() - t0) + ' — ' + o.durees.map((x) => x[0].toLowerCase() + ' ' + sec(x[1])).join(', '); } };
  return o;
}

/** v5.72 : réveille le script de l'agence pendant que l'utilisateur tape son mot de passe. */
function reveillerAgence(url) { try { if (url && navigator.onLine) fetch(url, { method: 'GET', mode: 'no-cors', cache: 'no-store' }).catch(() => {}); } catch (e) { /* secondaire */ } }

async function ouvrirEntite(ag, r, prog) {
  const memeCompte = S.session && S.session.agence_code === ag.code && S.session.utilisateur.login === r.utilisateur.login;
  S.session = { url: ag.url, agence_code: ag.code, agence_nom: ag.nom, token: r.token, utilisateur: r.utilisateur, secret_recu: r.secret_recu, via_maitre: !!r.via_maitre, licence: r.licence || null, devise: r.devise || 'XOF', fin_ms: Number(r.session_fin_ms) || 0, inactivite_min: Number(r.inactivite_min) || 0 };
  if (!memeCompte) { S.compteur = 0; S.donnees = null; }
  S.compteur = Math.max(Number(S.compteur) || 0, Number(r.compteur_recu) || 0);
  await sauver('session', 'compteur', 'donnees');
  S.pile = [];
  if (r.utilisateur && r.utilisateur.mdp_a_changer) { aller('mdp_force', { maitre: false }); return; }
  aller('accueil');
  if (prog) prog.etape('Chargement des données');
  await synchroniser(true);
  if (!S.donnees) { const d = await apiOk('donnees'); S.donnees = d.donnees; await sauver('donnees'); rafraichir(); }
  if (prog) toast(prog.bilan(), 7000);
}

/* ---------------- Maître AGN (v2.0) ---------------- */
async function connexionMaitre(login, mdp) {
  const r = await api('login', { login, mdp }, CFG.maitre_url);
  if (!r.ok) throw new Error(r.erreur);
  S.maitre = { url: CFG.maitre_url, token: r.token, utilisateur: r.utilisateur, entites: r.entites, fin_ms: Number(r.session_fin_ms) || 0, inactivite_min: Number(r.inactivite_min) || 0 };
  noterAction();
  await sauver('maitre');
  S.pile = [];
  if (r.utilisateur && r.utilisateur.mdp_a_changer) { aller('mdp_force', { maitre: true }); return; }
  aller('maitre');
}
const apiM = (action, data) => api(action, Object.assign({ token: S.maitre && S.maitre.token }, data || {}), CFG.maitre_url);
async function apiMOk(action, data) { const r = await apiM(action, data); if (!r.ok) throw new Error(r.erreur || 'Erreur'); return r; }
const estAgn = () => S.maitre && S.maitre.utilisateur.role === 'ADMIN_AGN';

async function entrerEntite(code) {
  const t = await apiMOk('ticket', { entite: code });
  const ent = (S.maitre.entites || []).find((x) => x.code === code) || { code, nom: code };
  const r = await api('login_maitre', { ticket: t.ticket }, t.url);
  if (!r.ok) throw new Error(r.erreur);
  await ouvrirEntite({ code, nom: ent.nom, url: t.url }, r);
}

async function quitterMaitre() {
  try { await apiM('deconnexion'); } catch (e) { /* hors ligne */ }
  S.maitre = null; await sauver('maitre'); S.pile = []; aller('connexion');
}

VUES.maitre = () => {
  const m = S.maitre; if (!m) { aller('connexion'); return; }
  titre(estAgn() ? 'AGN — Éditeur' : `Groupe ${m.utilisateur.groupe}`);
  const ent = m.entites || [];
  afficher(`<div class="carte"><div class="ligne"><div><b>${esc(m.utilisateur.nom)}</b><div class="doux">${estAgn() ? 'Administrateur AGN (éditeur)' : 'Administrateur du groupe ' + esc(m.utilisateur.groupe)}</div></div>
      <button class="btn second" id="out">Quitter</button></div></div>
    ${estAgn() ? '<div id="bandeau-drive"></div><div id="bandeau-secu"></div>' : ''}
    <h3>Entrer dans une entité</h3>
    <div class="grille">${ent.map((e) => `<button class="tuile" data-e="${esc(e.code)}"><b>${esc(e.nom)}</b><span>${esc(e.groupe)}${Number(e.remplissage_pct) >= 70 ? ' · stockage ' + e.remplissage_pct + ' %' : ''}</span></button>`).join('') || '<p class="doux">Aucune entité. ' + (estAgn() ? 'Créez-en une dans « Groupes et entités ».' : '') + '</p>'}</div>
    <h3>Gestion</h3>
    <div class="grille">
      <button class="tuile" data-v="maitre_conso"><b>Vue consolidée</b><span>Chiffres du jour et du mois</span></button>
      <button class="tuile" data-v="etats_sfd" data-groupe="1"><b>États du groupe</b><span>Compte de résultat et bilan SFD</span></button>
      <button class="tuile" data-v="maitre_horaires"><b>Horaires des groupes</b><span>Activer ou désactiver à certaines heures</span></button>
      <button class="tuile" data-v="maitre_sante"><b>Santé des classeurs</b><span>Taille, feu, archivage</span></button>
      <button class="tuile" data-v="maitre_acces"><b>Accès des utilisateurs</b><span>Qui peut aller où</span></button>
      ${!estAgn() ? '<button class="tuile" data-v="maitre_catalogue"><b>Catalogue du groupe</b><span>Articles et bouquets adogbè</span></button>' : ''}
      ${estAgn() ? `<button class="tuile" data-v="maitre_gestion"><b>Groupes et entités</b><span>Créer, modifier, basculer</span></button>
      <button class="tuile" data-v="maitre_licences"><b>Licences</b><span>Offres, activation, paiements</span></button>
      <button class="tuile" data-v="maitre_lic_paiements"><b>Paiement des licences</b><span>Modes, clés, validations</span></button>
      <button class="tuile" data-v="maitre_paiements"><b>Paiements encaissés</b><span>Clés du prestataire, reversements aux agences</span></button>
      <button class="tuile" data-v="maitre_admins"><b>Administrateurs</b><span>Éditeurs et admins de groupe</span></button>
      <button class="tuile" data-v="maitre_stock"><b>Stockage et sauvegardes</b><span>Alertes, journal éditeur</span></button>` : ''}
      <button class="tuile" data-v="maitre_identite"><b>Logos${estAgn() ? ' et mention de reçu' : ' du groupe'}</b><span>${estAgn() ? 'Logo AGN, logos des groupes, pied de reçu' : 'Logo de votre groupe'}</span></button>
      <button class="tuile" data-v="maitre_mdp"><b>Mon mot de passe</b><span>Changer</span></button>
    </div>
    <p class="doux">Version ${VERSION_APP}</p>`);
  surClic('[data-e]', (el) => action(el, () => entrerEntite(el.dataset.e)));
  surClic('[data-v]', (el) => aller(el.dataset.v, el.dataset.groupe ? { groupe: true } : {}));
  surClic('#out', (b) => action(b, quitterMaitre));
  if (estAgn()) {
    const actif = ecranActif();
    apiM('alertes_securite').then((r) => {
      const z = $('#bandeau-secu');
      if (!actif() || !z || !r.ok || !r.nb) return;
      z.innerHTML = `<div class="alerte rouge"><b>Connexions de nuit suspectes</b> : ${r.nb} blocage(s) ces 7 derniers jours.<br>${r.derniers.slice(0, 5).map((x) => `${esc(dateFr(x.date))} · ${esc(x.entite)} · ${esc(x.detail)}`).join('<br>')}</div>`;
    }).catch(() => {});
    apiM('stockage').then((s) => {
      const z = $('#bandeau-drive');
      if (!actif() || !z || !s.ok || !s.niveau) return;
      z.innerHTML = `<div class="alerte rouge">${s.niveau === 'CRITIQUE' ? 'Espace Drive critique' : 'Espace Drive à surveiller'} : ${s.drive_pct} % utilisé (${(s.drive_utilise / 1073741824).toFixed(1)} Go sur ${(s.drive_limite / 1073741824).toFixed(0)} Go). Augmentez le stockage du compte Google.</div>`;
    }).catch(() => {});
  }
};

VUES.maitre_catalogue = () => {
  titre('Catalogue du groupe');
  const actif = ecranActif();
  afficher('<p class="doux">Chargement…</p>');
  Promise.all([apiMOk('catalogue'), apiMOk('frais_groupe')]).then(([r, fg]) => {
    if (!actif()) return;
    const nomArt = (id) => (r.articles.find((a) => a.id === id) || {}).nom || id;
    const prix = (b) => b.lignes.reduce((t, l) => t + l.qte * ((r.articles.find((a) => a.id === l.article_id) || {}).prix_vente || 0), 0);
    afficher(`<div class="carte" id="fraisg"><h3>Frais du groupe</h3><div class="doux">Montants repris par les agences qui n'ont pas renseigné les leurs. Une agence qui a déjà ses frais les garde. Exemple : un nouveau client avec un carnet épargne-tontine paie ${fmt(fg.frais.ouverture)} + ${fmt(fg.frais.carnet_epargne_tontine)} = ${fmt(fg.frais.ouverture + fg.frais.carnet_epargne_tontine)} ${SYMB}.</div>
      ${[['carnet_epargne_tontine', 'Carnet épargne-tontine (F)'], ['carnet_tontine', 'Carnet tontine (F)'], ['carnet_adogbe', 'Carnet adogbè (F)'], ['ouverture', 'Ouverture de compte, nouveaux clients (F)']].map(([k, l]) => `<label>${l}</label><input data-fg="${k}" inputmode="numeric" value="${fg.frais[k]}" ${fg.modifiable ? '' : 'disabled'}>`).join('')}
      ${fg.modifiable ? '<button class="btn plein" id="fgok">Enregistrer les frais du groupe</button>' : ''}</div>
      <div class="carte"><div class="doux">Ce catalogue est repris par chaque agence du groupe (synchronisation). Chaque agence active elle-même les bouquets ; son stock et son coût (CUMP) restent les siens.</div></div>
      <div class="carte"><h3>Articles</h3><button class="btn plein" id="gan">Nouvel article</button></div>
      ${r.articles.map((a) => `<div class="carte"><div class="ligne"><b>${esc(a.nom)}</b><span class="badge">${a.actif === 'NON' ? 'Inactif' : 'Actif'}</span></div><div class="ligne"><span>${esc(a.unite)}</span><b>${fmt(a.prix_vente)} ${SYMB}</b></div><button class="btn second" data-gap="${esc(a.id)}">Modifier le prix</button></div>`).join('')}
      <div class="carte"><h3>Bouquets</h3><button class="btn plein" id="gbn">Nouveau bouquet</button></div>
      ${r.bouquets.map((b) => `<div class="carte"><div class="ligne"><b>${esc(b.nom)}</b><span class="badge">${b.actif === 'NON' ? 'Désactivé' : 'Actif'}</span></div>${b.lignes.map((l) => `<div class="ligne"><span>${l.qte} × ${esc(nomArt(l.article_id))}</span></div>`).join('')}
        <div class="ligne"><span>Prix du bouquet</span><b>${fmt(prix(b))} ${SYMB}</b></div><div class="doux">mise ${b.mise_min ? fmt(b.mise_min) : '0'} à ${b.mise_max ? fmt(b.mise_max) : 'sans maximum'} ${SYMB}</div>
        <button class="btn second" data-gba="${esc(b.id)}">${b.actif === 'NON' ? 'Réactiver' : 'Désactiver'}</button></div>`).join('')}`);
    surClic('#fgok', (b) => action(b, async () => {
      const frais = {}; document.querySelectorAll('[data-fg]').forEach((e) => { frais[e.dataset.fg] = Number(e.value); });
      await apiMOk('frais_groupe_enregistrer', { frais }); toast('Frais du groupe enregistrés : les agences sans valeur les reprennent à leur prochaine reprise'); rafraichir();
    }));
    surClic('#gan', (b) => action(b, async () => {
      const nom = prompt('Nom de l\'article :'); if (!nom) return;
      const unite = prompt('Unité (pièce, sac…) :', 'pièce') || 'pièce', pv = Number(prompt('Prix de vente du groupe (F) :', '0')) || 0;
      await apiMOk('catalogue_article_enregistrer', { article: { nom, unite, prix_vente: pv } }); toast('Article créé'); rafraichir();
    }));
    surClic('[data-gap]', (el) => action(el, async () => {
      const a = r.articles.find((x) => x.id === el.dataset.gap), pv = Number(prompt('Prix de vente du groupe de ' + a.nom + ' (F) :', String(a.prix_vente)));
      if (!(pv >= 0)) return;
      await apiMOk('catalogue_article_enregistrer', { article: { id: a.id, nom: a.nom, unite: a.unite, prix_vente: pv, actif: a.actif } }); toast('Prix enregistré : les agences le reprennent à la prochaine synchronisation'); rafraichir();
    }));
    surClic('#gbn', (b) => action(b, async () => {
      const nom = prompt('Nom du bouquet :'); if (!nom) return;
      const lignes = [];
      for (;;) {
        const a = prompt('Article du bouquet (nom exact, vide pour terminer) :\n' + r.articles.map((x) => x.nom).join(', ')); if (!a) break;
        const art = r.articles.find((x) => x.nom.toLowerCase() === a.trim().toLowerCase()); if (!art) { toast('Article inconnu'); continue; }
        const q = Number(prompt('Quantité :', '1')); if (q > 0) lignes.push({ article_id: art.id, qte: q });
      }
      if (!lignes.length) return;
      const mn = Number(prompt('Mise minimale par jour (0 = aucune) :', '0')) || 0, mx = Number(prompt('Mise maximale par jour (0 = aucune) :', '0')) || 0;
      await apiMOk('catalogue_bouquet_enregistrer', { bouquet: { nom, lignes, mise_min: mn, mise_max: mx } }); toast('Bouquet créé'); rafraichir();
    }));
    surClic('[data-gba]', (el) => action(el, async () => {
      const b = r.bouquets.find((x) => x.id === el.dataset.gba);
      await apiMOk('catalogue_bouquet_enregistrer', { bouquet: { id: b.id, nom: b.nom, mise_min: b.mise_min, mise_max: b.mise_max, lignes: b.lignes, actif: b.actif === 'NON' ? 'OUI' : 'NON' } }); rafraichir();
    }));
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};

/** v5.74 : champs « nouveau » + « confirmer » avec bouton œil (3 écrans de changement de mot de passe). */
const champsNouveauMdp = (libelle) => `<label for="n">${libelle}</label><input id="n" type="password" autocomplete="new-password">
  <label for="n2">Confirmer le nouveau mot de passe</label><input id="n2" type="password" autocomplete="new-password">
  <button type="button" class="btn second" id="oeil" aria-label="Afficher ou masquer les mots de passe">👁 Afficher / masquer</button>`;
function brancherOeil() { surClic('#oeil', () => { const t = $('#n').type === 'password' ? 'text' : 'password'; $('#n').type = t; $('#n2').type = t; }); }
/** Renvoie le nouveau mot de passe, ou lève une erreur si les deux champs diffèrent (rien n'est alors envoyé). */
function nouveauMdpConfirme() { if ($('#n').value !== $('#n2').value) throw new Error('Les deux mots de passe ne sont pas identiques'); return $('#n').value; }

/* ---------- v5.77 : notifications push (Firebase), chargé seulement quand on touche au bouton ---------- */
const PUSH_CLE_LOCALE = 'agn_push_actif';
function pushConfig() { const f = (D().agence && D().agence.firebase) || (window.AGN_CONFIG || {}).firebase || {}; return f.apiKey && f.messagingSenderId && f.vapidKey ? f : null; }
function pushScript(src) { return new Promise((ok, ko) => { if (document.querySelector('script[src="' + src + '"]')) return ok(); const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => ko(new Error('Chargement impossible : ' + src)); document.head.appendChild(s); }); }
async function pushMessagerie() {
  const f = pushConfig();
  await pushScript('lib/firebase-app-compat.js'); await pushScript('lib/firebase-messaging-compat.js');
  if (!window.firebase.apps.length) window.firebase.initializeApp({ apiKey: f.apiKey, projectId: f.projectId, messagingSenderId: f.messagingSenderId, appId: f.appId });
  return window.firebase.messaging();
}
function pushActifLocal() { try { return localStorage.getItem(PUSH_CLE_LOCALE) === S.session.utilisateur.login; } catch (e) { return false; } }
function pushAfficher() {
  const etat = $('#pu-etat'), bt = $('#pu-bt'); if (!etat || !bt) return;
  const dit = (t, b) => { etat.textContent = t; bt.hidden = !b; if (b) bt.textContent = b; };
  if (!pushConfig()) return dit('Notifications non configurées (le responsable AGN doit renseigner Firebase dans le Maître AGN).', '');
  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) return dit('Ce navigateur ne gère pas les notifications. Sur iPhone : ajoutez d\'abord l\'application à l\'écran d\'accueil (iOS 16.4 ou plus).', '');
  if (D().agence && D().agence.push_actif === false) return dit('Les notifications sont coupées dans cette agence (paramètre push_actif).', '');
  if (Notification.permission === 'denied') return dit('Notifications refusées dans les réglages du navigateur : autorisez-les pour ce site, puis revenez ici.', '');
  if (pushActifLocal() && Notification.permission === 'granted') dit('Actives sur ce téléphone.', 'Désactiver les notifications'); else dit('Désactivées sur ce téléphone.', 'Activer les notifications');
  surClic('#pu-bt', (b) => action(b, async () => {
    if (pushActifLocal()) {
      let jeton = ''; try { jeton = await (await pushMessagerie()).getToken({ vapidKey: pushConfig().vapidKey, serviceWorkerRegistration: await navigator.serviceWorker.ready }); } catch (e) { /* rien */ }
      if (jeton) await api('push_enregistrer', { token_fcm: jeton, appareil: S.appareil, actif: 'NON' });
      try { localStorage.removeItem(PUSH_CLE_LOCALE); } catch (e) { /* rien */ }
      toast('Notifications désactivées sur ce téléphone');
    } else {
      if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications non autorisées');
      const m = await pushMessagerie(), jeton = await m.getToken({ vapidKey: pushConfig().vapidKey, serviceWorkerRegistration: await navigator.serviceWorker.ready });
      if (!jeton) throw new Error('Aucun jeton de notification reçu');
      const r = await api('push_enregistrer', { token_fcm: jeton, appareil: S.appareil, actif: 'OUI' }); if (!r.ok) throw new Error(r.erreur || 'Refusé');
      try { localStorage.setItem(PUSH_CLE_LOCALE, S.session.utilisateur.login); } catch (e) { /* rien */ }
      // application ouverte : Firebase ne montre rien, on affiche nous-mêmes
      m.onMessage((p) => { const d = p.data || {}; toast((d.titre || '') + (d.corps ? ' — ' + d.corps : ''), 8000); navigator.serviceWorker.ready.then((reg) => reg.showNotification(d.titre || 'AGN Finance', { body: d.corps || '', icon: 'icon-192.png', tag: d.vue || 'agn' })); });
      toast('Notifications activées sur ce téléphone');
    }
    pushAfficher();
  }));
}
/** Déconnexion de l'agence (bouton « Quitter » de l'accueil et « Se déconnecter » de Mon compte). */
async function quitterAgence() {
  const n = mesEnAttente().length;
  if (n && !confirm(`${n} opération(s) ne sont pas encore envoyées. Elles resteront sur ce téléphone jusqu'à votre prochaine connexion. Se déconnecter ?`)) return;
  try { await api('deconnexion'); } catch (e) { /* hors ligne : on se déconnecte quand même */ }
  S.session.token = ''; await sauver('session'); S.pile = []; aller(S.session.via_maitre && S.maitre ? 'maitre' : 'connexion');
}

VUES.mdp_force = (p) => {
  titre('Nouveau mot de passe');
  afficher(`<div class="carte"><p>Pour votre sécurité, vous devez remplacer le mot de passe initial avant de continuer.</p>
    <label for="a">Mot de passe actuel</label><input id="a" type="password" autocomplete="current-password">
    ${champsNouveauMdp('Nouveau mot de passe (8 caractères minimum)')}
    <button class="btn plein" id="ok">Enregistrer</button></div>`);
  brancherOeil();
  surClic('#ok', (b) => action(b, async () => {
    const donnees = { ancien: $('#a').value, nouveau: nouveauMdpConfirme() };
    if (p.maitre) { await apiMOk('mot_de_passe', donnees); S.maitre.utilisateur.mdp_a_changer = false; await sauver('maitre'); toast('Mot de passe changé'); S.pile = []; aller('maitre'); }
    else { await apiOk('mot_de_passe', donnees); S.session.utilisateur.mdp_a_changer = false; await sauver('session'); toast('Mot de passe changé'); S.pile = []; aller('accueil'); await synchroniser(true); if (!S.donnees) { const d = await apiOk('donnees'); S.donnees = d.donnees; await sauver('donnees'); } rafraichir(); }
  }));
};

VUES.maitre_identite = async () => {
  titre('Logos et mention de reçu');
  afficher('<p class="doux">Chargement…</p>');
  const actif = ecranActif();
  let r; try { r = await apiMOk('identite'); } catch (e) { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); return; }
  if (!actif()) return;
  const agn = estAgn(), a = r.agn;
  let nouvAgn = null; const nouvG = {};
  const logo = (id, src) => `<img id="${id}" class="logo-conn" src="${esc(src || 'icon.svg')}" alt="">`;
  afficher(`${agn ? `<div class="carte"><h3>Logo AGN</h3>${logo('lg-agn', a.logo)}
      <div class="doux">${a.logo ? 'Logo AGN personnalisé' : 'Logo provisoire (carré vert AGN)'}. Il s'affiche à la connexion et dans toute agence qui n'a ni logo propre ni logo de groupe.</div>
      <label for="lg-agn-f">Choisir une image (réduite automatiquement)</label><input id="lg-agn-f" type="file" accept="image/*">
      <button class="btn plein" id="lg-agn-ok" disabled>Enregistrer le logo AGN</button>${a.logo ? '<button class="btn second plein" id="lg-agn-rev">Revenir au logo provisoire</button>' : ''}</div>
    <div class="carte"><h3>Mention de pied de reçu</h3>
      <div class="doux">Imprimée en bas des reçus de toutes les agences. Un texte vide n'imprime rien.</div>
      <label for="pi_t">Texte</label><input id="pi_t" maxlength="120" value="${esc(a.pied_texte)}">
      <label for="pi_c">Contact (téléphone)</label><input id="pi_c" maxlength="60" value="${esc(a.pied_contact)}">
      <label for="pi_e">E-mail</label><input id="pi_e" maxlength="80" value="${esc(a.pied_email)}">
      <label>Imprimer la mention sur</label>
      <div class="grille">${FORMATS_LOGO.map(([k, l]) => `<label><input type="checkbox" class="pif" data-f="${k}" style="width:auto" ${a.pied_formats.includes(k) ? 'checked' : ''}> ${l}</label>`).join('')}</div>
      <button class="btn plein" id="pi_ok">Enregistrer la mention</button></div>` : ''}
    ${agn ? `<div class="carte"><h3>Notifications Firebase</h3>
      <div class="doux">Valeurs PUBLIQUES du projet Firebase (Paramètres du projet &gt; Général &gt; Vos applications, et Cloud Messaging &gt; Certificats Web Push). Une seule saisie pour toutes les agences. La clé privée du compte de service ne se saisit jamais ici : elle se dépose dans les propriétés du script du Maître (FCM_COMPTE_SERVICE).</div>
      ${[['apiKey', 'Clé API (apiKey)'], ['projectId', 'Identifiant du projet (projectId)'], ['messagingSenderId', 'Identifiant d\'expéditeur (messagingSenderId)'], ['appId', 'Identifiant de l\'application (appId)'], ['vapidKey', 'Clé Web Push (vapidKey)']].map(([k, l]) => `<label for="fb_${k}">${l}</label><input id="fb_${k}" data-fb="${k}" maxlength="200" autocomplete="off" value="${esc((r.firebase || {})[k] || '')}">`).join('')}
      <button class="btn plein" id="fb_ok">Enregistrer la configuration Firebase</button></div>` : ''}
    <h3>${agn ? 'Logos des groupes' : 'Logo de votre groupe'}</h3>
    ${r.groupes.map((g) => `<div class="carte"><b>${esc(g.nom)}</b> <span class="doux">${esc(g.code)}</span>${logo('lg-' + g.code, g.logo)}
      <div class="doux">${g.logo ? 'Logo du groupe' : 'Pas de logo de groupe : les agences affichent le logo AGN'}</div>
      <input type="file" accept="image/*" data-gf="${esc(g.code)}">
      <button class="btn plein" data-gok="${esc(g.code)}" disabled>Enregistrer</button>${g.logo ? `<button class="btn second plein" data-grev="${esc(g.code)}">Retirer le logo</button>` : ''}</div>`).join('') || '<p class="doux">Aucun groupe.</p>'}
    <p class="doux">Les agences reçoivent ces changements à leur prochaine vérification de licence (toutes les 6 heures environ).</p>`);
  const choisir = (input, cible, bouton, apercu) => input.addEventListener('change', async () => {
    const f = input.files[0]; if (!f) return;
    try { const d = await redimLogo(f); cible(d); $(apercu).src = d; bouton.disabled = false; } catch (e) { bouton.disabled = true; toast(e.message, 5000); }
  });
  const enreg = (b, corps, msg) => action(b, async () => { await apiMOk(corps.action, corps.d); toast(msg); aller('maitre_identite', {}, true); });
  if (agn) {
    choisir($('#lg-agn-f'), (d) => { nouvAgn = d; }, $('#lg-agn-ok'), '#lg-agn');
    surClic('#lg-agn-ok', (b) => enreg(b, { action: 'identite_agn_enregistrer', d: { logo: nouvAgn } }, 'Logo AGN enregistré'));
    surClic('#lg-agn-rev', (b) => enreg(b, { action: 'identite_agn_enregistrer', d: { logo: '' } }, 'Logo provisoire rétabli'));
    surClic('#fb_ok', (b) => { const d = {}; document.querySelectorAll('[data-fb]').forEach((i) => { d[i.dataset.fb] = i.value; }); return enreg(b, { action: 'firebase_enregistrer', d }, 'Configuration Firebase enregistrée : les agences la reçoivent à leur prochaine vérification de licence'); });
    surClic('#pi_ok', (b) => enreg(b, { action: 'identite_agn_enregistrer', d: { pied_texte: $('#pi_t').value, pied_contact: $('#pi_c').value, pied_email: $('#pi_e').value,
      pied_formats: Array.from(document.querySelectorAll('.pif')).filter((x) => x.checked).map((x) => x.dataset.f) } }, 'Mention enregistrée'));
  }
  document.querySelectorAll('[data-gf]').forEach((i) => choisir(i, (d) => { nouvG[i.dataset.gf] = d; }, document.querySelector(`[data-gok="${i.dataset.gf}"]`), '#lg-' + i.dataset.gf));
  surClic('[data-gok]', (b) => enreg(b, { action: 'logo_groupe_enregistrer', d: { groupe: b.dataset.gok, logo: nouvG[b.dataset.gok] } }, 'Logo du groupe enregistré'));
  surClic('[data-grev]', (b) => enreg(b, { action: 'logo_groupe_enregistrer', d: { groupe: b.dataset.grev, logo: '' } }, 'Logo du groupe retiré'));
};

VUES.maitre_mdp = () => {
  titre('Mon mot de passe');
  afficher(`<div class="carte"><label for="a">Ancien mot de passe</label><input id="a" type="password">${champsNouveauMdp('Nouveau (8 caractères minimum)')}
    <button class="btn plein" id="ok">Changer</button></div>`);
  brancherOeil();
  surClic('#ok', (b) => action(b, async () => { await apiMOk('mot_de_passe', { ancien: $('#a').value, nouveau: nouveauMdpConfirme() }); toast('Mot de passe changé'); retour(); }));
};

VUES.maitre_conso = () => {
  titre('Vue consolidée');
  const actif = ecranActif();
  afficher('<p class="doux">Chargement…</p>');
  apiMOk('consolidation').then((r) => {
    if (!actif()) return;
    afficher(r.lignes.length ? `<p class="doux">Données de la dernière consolidation (chaque nuit).</p><table><tr><th>Entité</th><th class="n">Jour</th><th class="n">Mois</th><th class="n">Retard</th></tr>${r.lignes.map((l) => `<tr><td>${esc(l.nom || l.agence)}${l.erreur ? `<div class="doux" style="color:var(--rouge)">${esc(l.erreur)}</div>` : ''}</td><td class="n">${fmt(l.cotisations_jour)}</td><td class="n">${fmt(l.cotisations_mois)}</td><td class="n">${fmt(l.retard_total)}</td></tr>`).join('')}</table>`
      : '<p class="doux">Aucune consolidation disponible.</p>');
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};

VUES.maitre_acces = (p) => {
  titre('Accès des utilisateurs');
  const actif = ecranActif();
  afficher('<p class="doux">Chargement…</p>');
  Promise.all([apiMOk('acces_liste'), apiMOk('entites')]).then(([a, e]) => {
    if (!actif()) return;
    const nom = (c) => (e.entites.find((x) => x.code === c) || {}).nom || c;
    afficher(`<div class="carte"><b>Donner un accès</b><div class="doux">Les accès se remplissent aussi seuls quand un administrateur d'entité crée un utilisateur.</div>
      <label for="lg">Identifiant</label><input id="lg" autocapitalize="none">
      <label for="en">Entité</label><select id="en">${e.entites.filter((x) => x.actif !== 'NON').map((x) => `<option value="${esc(x.code)}">${esc(x.nom)}</option>`).join('')}</select>
      <button class="btn plein" id="ok">Enregistrer</button></div>
      <table><tr><th>Identifiant</th><th>Entité</th><th></th></tr>${a.acces.map((x) => `<tr><td>${esc(x.login)}${x.actif === 'NON' ? ' <span class="badge rouge">retiré</span>' : ''}<div class="doux">${esc(x.role || '')}</div></td><td>${esc(nom(x.entite))}</td>
      <td>${x.actif === 'NON' ? '' : `<button class="btn second" data-r="${esc(x.login)}|${esc(x.entite)}">Retirer</button>`}</td></tr>`).join('')}</table>`);
    surClic('#ok', (b) => action(b, async () => { await apiMOk('acces_enregistrer', { login: $('#lg').value, entite: $('#en').value }); toast('Accès enregistré'); rafraichir(); }));
    surClic('[data-r]', (el) => action(el, async () => { const [l, en] = el.dataset.r.split('|'); await apiMOk('acces_enregistrer', { login: l, entite: en, actif: 'NON' }); rafraichir(); }));
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};

VUES.maitre_gestion = () => {
  titre('Groupes et entités');
  const actif = ecranActif();
  afficher('<p class="doux">Chargement…</p>');
  Promise.all([apiMOk('groupes'), apiMOk('entites')]).then(([g, e]) => {
    if (!actif()) return;
    afficher(`<h3>Groupes</h3>
      <table><tr><th>Code</th><th>Nom</th><th>Compte Google</th></tr>${g.groupes.map((x) => `<tr><td>${esc(x.code)}${x.actif === 'NON' ? ' <span class="badge rouge">inactif</span>' : ''}</td><td>${esc(x.nom)}</td><td>${esc(x.compte_gmail)}</td></tr>`).join('')}</table>
      <div class="carte"><b>Créer ou modifier un groupe</b>
        <label for="gc">Code (ex. GA)</label><input id="gc" autocapitalize="characters"><label for="gn">Nom</label><input id="gn">
        <label for="gm">Compte Google du groupe (facultatif)</label><input id="gm" autocapitalize="none">
        <button class="btn plein" id="gok">Enregistrer le groupe</button></div>
      <h3>Entités</h3>
      <table><tr><th>Entité</th><th>Groupe</th><th></th></tr>${e.entites.map((x) => `<tr><td>${esc(x.nom)} <span class="doux">${esc(x.code)}</span>${x.actif === 'NON' ? ' <span class="badge rouge">inactive</span>' : ''}${x.liee ? '' : ' <span class="badge orange">non liée</span>'}
      <div class="doux">${x.remplissage_pct !== '' && x.remplissage_pct !== undefined ? 'classeur rempli à ' + x.remplissage_pct + ' %' : ''}${x.liee && x.dernier_contact ? ' · dernier contact ' + esc(x.dernier_contact) : ''}</div></td><td>${esc(x.groupe)}</td><td>${x.cloturee ? `<span class="badge rouge">clôturée le ${esc(x.cloture_le)}</span> <button class="btn second" data-cl="${esc(x.code)}">Clients</button>` : `<button class="btn second" data-m="${esc(x.code)}">Modifier</button> ${x.liee ? `<button class="btn second" data-rk="${esc(x.code)}">Renouveler la clé</button>` : `<button class="btn second" data-li="${esc(x.code)}">${x.a_adresse ? 'Lier' : 'Lier (adresse à saisir)'}</button>`} <button class="btn second" data-cl="${esc(x.code)}">Clôturer</button>`}</td></tr>`).join('')}</table>
      <div class="carte" id="fe"><b id="fet">Nouvelle entité</b>
        <input type="hidden" id="ec">
        <label for="eg">Groupe</label><select id="eg">${g.groupes.filter((x) => x.actif !== 'NON').map((x) => `<option value="${esc(x.code)}">${esc(x.code)} — ${esc(x.nom)}</option>`).join('')}</select>
        <label for="en">Nom de l'entité</label><input id="en">
        <label for="ed">Devise (aucune conversion ; verrouillée dès la première opération)</label><select id="ed">${DEVISES.map((x) => `<option value="${x.code}">${esc(x.nom)} : ${esc(x.symbole)}</option>`).join('')}</select>
        <label for="eu">Adresse /exec du script de l'agence</label><input id="eu" autocapitalize="none">
        <label for="ei">Identifiant du Sheet de l'agence (entre /d/ et /edit)</label><input id="ei" autocapitalize="none">
        <button class="btn plein" id="eok">Enregistrer l'entité</button>
        <div class="doux">Bascule vers un autre compte Google : modifiez l'adresse et l'identifiant du classeur ; l'ancienne adresse est conservée et les téléphones la relisent seuls.</div></div>`);
    surClic('#gok', (b) => action(b, async () => { await apiMOk('groupe_enregistrer', { groupe: { code: $('#gc').value, nom: $('#gn').value, compte_gmail: $('#gm').value } }); toast('Groupe enregistré'); rafraichir(); }));
    surClic('[data-cl]', (el) => aller('maitre_cloture', { code: el.dataset.cl }));
    surClic('[data-li]', (el) => action(el, async () => {
      const x = e.entites.find((y) => y.code === el.dataset.li);
      if (!x.a_adresse) { $('[data-m="' + x.code + '"]').click(); toast('Saisissez l\'adresse /exec et l\'identifiant du Sheet, puis enregistrez : la liaison se fait à l\'enregistrement', 8000); return; }
      toast('Liaison en cours…', 4000);
      const r = await apiMOk('entite_lier', { entite: x.code });
      toast('Agence liée' + (r.avertissement ? ' — ' + r.avertissement : ''), 7000); rafraichir();
    }));
    surClic('[data-rk]', (el) => action(el, async () => {
      if (!confirm('Renouveler la clé de liaison de cette agence ? Elle sera envoyée à l\'agence automatiquement.')) return;
      await apiMOk('entite_renouveler_cle', { entite: el.dataset.rk });
      toast('Clé renouvelée et reçue par l\'agence', 6000); rafraichir();
    }));
    surClic('[data-m]', (el) => {
      const x = e.entites.find((y) => y.code === el.dataset.m);
      $('#fet').textContent = 'Modifier ' + x.nom; $('#ec').value = x.code; $('#eg').value = x.groupe; $('#en').value = x.nom; $('#eu').value = x.url; $('#ei').value = x.id_google_sheet; $('#ed').value = x.devise || 'XOF'; $('#ed').disabled = !!x.devise_verrou;
      $('#fe').scrollIntoView();
    });
    surClic('#eok', (b) => action(b, async () => {
      const r = await apiMOk('entite_enregistrer', { entite: { code: $('#ec').value, groupe: $('#eg').value, nom: $('#en').value, url: $('#eu').value, id_google_sheet: $('#ei').value, devise: $('#ed').value } });
      if (r.liee) { toast('Entité enregistrée et liée' + (r.avertissement ? ' — ' + r.avertissement : ''), 7000); rafraichir(); }
      else if (r.erreur_liaison) { toast('Entité enregistrée, mais non liée : ' + r.erreur_liaison + ' Utilisez « Lier » pour réessayer.', 12000); rafraichir(); }
      else { toast('Entité enregistrée' + (r.code && !$('#eu').value ? ' (non liée : saisissez l\'adresse et l\'identifiant du Sheet pour la lier)' : ''), 7000); rafraichir(); }
    }));
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};

VUES.maitre_cloture = (p) => {
  titre('Clôture d\'une agence');
  const actif = ecranActif();
  afficher('<p class="doux">Chargement…</p>');
  apiMOk('entites').then((e) => {
    if (!actif()) return;
    const ag = e.entites.find((x) => x.code === p.code);
    if (!ag) { afficher('<div class="alerte rouge">Agence inconnue</div>'); return; }
    if (ag.cloturee) {
      afficher(`<div class="carte"><b>${esc(ag.nom)} : clôturée le ${esc(ag.cloture_le)}</b>
        <p class="doux">Transfert des clients vers ${esc((e.entites.find((x) => x.code === ag.cloture_vers) || {}).nom || ag.cloture_vers)} : chaque client est créé (ou retrouvé par son téléphone) et son épargne entre en « reprise de solde ». Par lots de 200 ; on peut relancer si le transfert s'interrompt.</p>
        <button class="btn plein" id="ctr">Transférer les clients</button><div id="ctrr"></div></div>`);
      surClic('#ctr', (b) => action(b, async () => {
        let c = 0, cr = 0, ra = 0, sc = 0, t = 0, r;
        do { r = await apiMOk('cloture_agence_clients', { code: ag.code, vers: ag.cloture_vers });
          c += r.lot.clients; cr += r.lot.crees; ra += r.lot.rattaches; sc += r.lot.sans_collecteur; t += r.lot.total;
          $('#ctrr').innerHTML = `<p>${c} client(s) transféré(s), ${fmt(t)} repris${r.termine ? '' : ' — suite en cours…'}</p>`; } while (!r.termine);
        $('#ctrr').innerHTML = `<div class="alerte">Terminé : ${c} client(s) (${cr} créés, ${ra} rattachés à un client existant), épargne reprise ${fmt(t)}.${sc ? ` ${sc} sans collecteur : à réaffecter.` : ''}</div>`;
      }));
      return;
    }
    const dest = e.entites.filter((x) => x.groupe === ag.groupe && x.code !== ag.code && !x.cloturee && x.actif !== 'NON' && (x.devise || 'XOF') === (ag.devise || 'XOF'));
    afficher(`<div class="carte"><b>Clôturer ${esc(ag.nom)}</b>
      <p class="doux">Les utilisateurs sont rattachés à l'agence de destination. L'agence passe en lecture seule définitive ; l'historique reste consultable. Les clients et leur épargne se transfèrent ensuite, depuis la liste des entités (bouton « Clients »).</p>
      ${dest.length ? `<label for="cv">Agence de destination (même groupe, même devise)</label><select id="cv">${dest.map((x) => `<option value="${esc(x.code)}">${esc(x.nom)}</option>`).join('')}</select>
      <button class="btn plein" id="crap">Vérifier avant de clôturer</button>` : '<div class="alerte">Aucune agence de destination possible dans ce groupe (même devise, active).</div>'}
      <div id="cres"></div></div>`);
    surClic('#crap', (b) => action(b, async () => {
      const vers = $('#cv').value, r = await apiMOk('cloture_agence_rapport', { code: ag.code, vers });
      const k = r.rapport, F = (v) => fmt(v);
      $('#cres').innerHTML = `<h3>Rapport de clôture</h3>
        <table><tr><td>Clients actifs</td><td>${k.clients_actifs}</td></tr>
        <tr><td>Épargne totale${k.epargne_partielle ? ' (partielle : ' + k.epargne_clients_calcules + ' clients calculés)' : ''}</td><td>${F(k.epargne_total)}</td></tr>
        <tr><td>Utilisateurs à rattacher</td><td>${k.utilisateurs.length}</td></tr>
        <tr><td>Opérations en attente</td><td>${k.operations_en_attente}</td></tr>
        <tr><td>Demandes en attente</td><td>${k.demandes_en_attente}</td></tr>
        <tr><td>Cartes en cours</td><td>${k.cartes_en_cours}</td></tr>
        <tr><td>Prêts accordés (cas particuliers)</td><td>${k.prets_accordes.nb} · ${F(k.prets_accordes.montant)}</td></tr>
        <tr><td>Crédits accordés (cas particuliers)</td><td>${k.credits_accordes.nb} · ${F(k.credits_accordes.montant)}</td></tr></table>
        ${r.bloquants.length ? r.bloquants.map((x) => `<div class="alerte rouge">${esc(x)}</div>`).join('')
          : `<label for="cc">Pour confirmer, tapez le code de l'agence : <b>${esc(ag.code)}</b></label><input id="cc" autocapitalize="none">
             <button class="btn plein" id="cok">Clôturer ${esc(ag.nom)} définitivement</button>`}`;
      surClic('#cok', (b2) => action(b2, async () => {
        const x = await apiMOk('cloture_agence_executer', { code: ag.code, vers, confirmation: $('#cc').value.trim() });
        toast(`Agence clôturée : ${x.crees.length} compte(s) créé(s) dans la destination`, 6000);
        aller('maitre_cloture', { code: ag.code }, true);
      }));
    }));
  }).catch((er) => { if (actif()) afficher(`<div class="alerte rouge">${esc(er.message)}</div>`); });
};

VUES.maitre_sante = () => {
  titre('Santé des classeurs');
  const actif = ecranActif();
  afficher('<p class="doux">Chargement…</p>');
  apiMOk('sante_liste').then((r) => {
    if (!actif()) return;
    const F = (n) => fmt(n), feu = { VERT: 'vert', ORANGE: 'orange', ROUGE: 'rouge', INCONNU: '' }, lib = { VERT: 'Vert', ORANGE: 'Orange', ROUGE: 'Rouge', INCONNU: 'Inconnu' };
    const agn = estAgn();
    afficher(`<p class="doux">Chiffres envoyés chaque nuit par les agences. Orange : ${F(r.seuils.orange_ops)} opérations ou moins de ${r.seuils.orange_mois} mois avant saturation ; rouge : ${F(r.seuils.rouge_ops)} ou moins de ${r.seuils.rouge_mois} mois. Capacité d'un classeur : 10 millions de cellules.</p>
      ${r.entites.map((x) => `<div class="carte"><div class="ligne"><b>${esc(x.nom)}</b> <span class="doux">${esc(x.groupe)}</span> <span class="badge ${feu[x.feu] || ''}">${lib[x.feu]}</span></div>
        <p>${esc(x.message)}</p>
        ${x.connu ? `<table><tr><td>Opérations actives</td><td>${F(x.operations)}</td></tr><tr><td>Clients / cartes</td><td>${F(x.clients)} / ${F(x.cartes)}</td></tr>
        <tr><td>Cellules utilisées</td><td>${F(x.cellules)} (${x.pct_cellules} %)</td></tr>
        <tr><td>Croissance par mois</td><td>${x.croissance_cellules_mois === null ? 'pas encore mesurée' : F(x.croissance_cellules_mois) + ' cellules'}</td></tr>
        <tr><td>Mois avant saturation</td><td>${x.mois_avant_saturation === null ? 'stable ou inconnu' : x.mois_avant_saturation}</td></tr>
        <tr><td>Lignes archivables</td><td>${F(x.archivables)}</td></tr><tr><td>Lecture de la table des opérations</td><td>${x.lecture_s} s</td></tr>
        <tr><td>Archivage</td><td>${x.archivage_actif ? 'actif' : 'inactif'}${x.dernier_archivage ? ' · dernier le ' + esc(x.dernier_archivage) : ''}</td></tr><tr><td>Dernière clôture automatique</td><td>${x.derniere_cloture ? 'jusqu\'au ' + esc(x.derniere_cloture) : 'aucune'}</td></tr><tr><td>Relevé du</td><td>${esc(x.date)}</td></tr></table>` : ''}
        ${agn && x.connu ? `<button class="btn second" data-sa="${esc(x.code)}">Archiver un lot</button> <button class="btn second" data-sr="${esc(x.code)}" data-v2="${x.archivage_actif ? 'NON' : 'OUI'}">${x.archivage_actif ? 'Désactiver' : 'Activer'} l'archivage automatique</button>` : ''}</div>`).join('') || '<p class="doux">Aucune agence.</p>'}
      ${agn ? `<div class="carte"><b>Seuils</b><label for="so">Orange : opérations</label><input id="so" type="number" value="${r.seuils.orange_ops}"><label for="sr">Rouge : opérations</label><input id="sr" type="number" value="${r.seuils.rouge_ops}">
        <label for="smo">Orange : mois avant saturation</label><input id="smo" type="number" value="${r.seuils.orange_mois}"><label for="smr">Rouge : mois avant saturation</label><input id="smr" type="number" value="${r.seuils.rouge_mois}">
        <button class="btn plein" id="sok">Enregistrer les seuils</button></div>` : ''}`);
    surClic('[data-sa]', (el) => action(el, async () => {
      if ((prompt('Tapez ARCHIVER pour lancer un lot d\'archivage :') || '').trim() !== 'ARCHIVER') return;
      const x = await apiMOk('sante_archiver', { code: el.dataset.sa, confirmation: 'ARCHIVER' });
      toast(`${x.bilan.nb} ligne(s) archivée(s), reste ${x.bilan.reste}`, 5000); rafraichir();
    }));
    surClic('[data-sr]', (el) => action(el, async () => { await apiMOk('sante_archivage_regler', { code: el.dataset.sr, actif: el.dataset.v2 === 'OUI' }); toast('Archivage réglé'); rafraichir(); }));
    surClic('#sok', (b) => action(b, async () => { await apiMOk('sante_seuils', { seuils: { orange_ops: $('#so').value, rouge_ops: $('#sr').value, orange_mois: $('#smo').value, rouge_mois: $('#smr').value } }); toast('Seuils enregistrés'); rafraichir(); }));
  }).catch((er) => { if (actif()) afficher(`<div class="alerte rouge">${esc(er.message)}</div>`); });
};

VUES.maitre_admins = () => {
  titre('Administrateurs');
  const actif = ecranActif();
  afficher('<p class="doux">Chargement…</p>');
  Promise.all([apiMOk('utilisateurs_maitre'), apiMOk('groupes')]).then(([u, g]) => {
    if (!actif()) return;
    afficher(`<table><tr><th>Identifiant</th><th>Rôle</th></tr>${u.utilisateurs.map((x) => `<tr><td>${esc(x.login)}${x.actif === 'NON' ? ' <span class="badge rouge">inactif</span>' : ''}<div class="doux">${esc(x.nom)}</div></td><td>${x.role === 'ADMIN_AGN' ? 'Éditeur AGN' : 'Admin groupe ' + esc(x.groupe)}</td></tr>`).join('')}</table>
      <div class="carte"><b>Créer ou modifier</b><div class="doux">Prévoyez au moins deux comptes éditeur (un de secours).</div>
        <label for="l">Identifiant</label><input id="l" autocapitalize="none"><label for="n">Nom</label><input id="n">
        <label for="r">Rôle</label><select id="r"><option value="ADMIN_GROUPE">Administrateur de groupe</option><option value="ADMIN_AGN">Éditeur AGN</option></select>
        <label for="g">Groupe (pour un admin de groupe)</label><select id="g">${g.groupes.map((x) => `<option value="${esc(x.code)}">${esc(x.code)} — ${esc(x.nom)}</option>`).join('')}</select>
        <label for="m">Mot de passe (8 caractères minimum)</label><input id="m" type="password">
        <label for="a">Compte actif</label><select id="a"><option>OUI</option><option>NON</option></select>
        <button class="btn plein" id="ok">Enregistrer</button></div>`);
    surClic('#ok', (b) => action(b, async () => {
      await apiMOk('utilisateur_maitre_enregistrer', { utilisateur: { login: $('#l').value, nom: $('#n').value, role: $('#r').value, groupe: $('#g').value, mdp: $('#m').value, actif: $('#a').value } });
      toast('Enregistré'); rafraichir();
    }));
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};

/* ---------- Licences (v5.23) : éditeur AGN seulement ---------- */
VUES.maitre_paiements = () => {
  titre('Paiements encaissés par AGN');
  const actif = ecranActif();
  afficher('<p class="doux">Chargement…</p>');
  apiMOk('pg_etat').then((r) => {
    if (!actif()) return;
    afficher(`<div class="carte"><b>Prestataire de paiement</b> <span class="badge ${r.complet ? '' : 'orange'}">${r.complet ? 'prêt' : 'clés incomplètes'}</span>
        <div class="doux">Utilisé quand une agence choisit « AGN encaisse pour l'agence ». Les clés ne sont jamais réaffichées.</div>
        <label for="pc">Prestataire</label><select id="pc"><option value="">Aucun</option><option value="FEDAPAY">FedaPay (MTN, Moov, Celtiis)</option><option value="MTN">MTN MoMo direct</option></select>
        <label for="pe">Environnement</label><select id="pe"><option value="SANDBOX">Essai (sans argent réel)</option><option value="LIVE">Réel</option></select>
        <label for="pf">FedaPay : clé secrète ${r.cles.feda_cle ? '· enregistrée' : ''}</label><input id="pf" type="password" autocomplete="off">
        <label for="pu">MTN : identifiant API ${r.cles.mtn_user ? '· enregistré' : ''}</label><input id="pu" type="password" autocomplete="off">
        <label for="pk">MTN : clé API ${r.cles.mtn_cle ? '· enregistrée' : ''}</label><input id="pk" type="password" autocomplete="off">
        <label for="pa">MTN : clé d'abonnement ${r.cles.mtn_abonnement ? '· enregistrée' : ''}</label><input id="pa" type="password" autocomplete="off">
        <label for="pt">MTN : environnement cible en réel</label><input id="pt" value="${esc(r.cles.mtn_cible || 'mtnbenin')}">
        <div id="pmsg"></div><button class="btn plein" id="pok">Enregistrer</button></div>
      <h3>Agences : encaissé et reversé</h3>
      ${r.agences.map((a) => `<div class="carte"><div class="ligne"><b>${esc(a.nom)}</b><span class="badge ${a.reste > 0 ? 'orange' : ''}">reste ${fmt(a.reste)} ${SYMB}</span></div>
        <div class="doux">${esc(a.groupe)} · ${a.nb} paiement(s) · encaissé ${fmt(a.encaisse)} ${SYMB} · commission ${a.commission_pct} % (${fmt(a.commission)} ${SYMB}) · à reverser ${fmt(a.a_reverser)} ${SYMB} · déjà reversé ${fmt(a.reverse)} ${SYMB}</div>
        <div class="liste-boutons"><input data-com="${esc(a.code)}" inputmode="decimal" value="${a.commission_pct}" style="max-width:90px" aria-label="Commission en pourcent"><button class="btn second" data-comok="${esc(a.code)}">Commission %</button></div>
        <div class="liste-boutons"><input data-rm="${esc(a.code)}" inputmode="numeric" placeholder="Montant reversé" style="max-width:150px"><input data-rn="${esc(a.code)}" placeholder="Note (référence du virement)"><button class="btn" data-rok="${esc(a.code)}">Enregistrer le reversement</button></div>
        <button class="btn second" data-rl="${esc(a.code)}">Voir les reversements</button><div data-rz="${esc(a.code)}"></div></div>`).join('') || '<p class="doux">Aucune agence.</p>'}
      <p class="doux">Une agence ne reçoit rien par ce canal tant qu'elle n'a pas choisi le mode « AGN encaisse pour l'agence ». Les frais du prestataire supportés par l'agence ne sont pas déduits automatiquement : tenez-en compte dans le montant que vous reversez (il ne peut pas dépasser le reste à reverser).</p>`);
    $('#pc').value = r.connecteur; $('#pe').value = r.env;
    surClic('#pok', (b) => action(b, async () => {
      await apiMOk('pg_secrets_regler', { connecteur: $('#pc').value, env: $('#pe').value, feda_cle: $('#pf').value, mtn_user: $('#pu').value, mtn_cle: $('#pk').value, mtn_abonnement: $('#pa').value, mtn_cible: $('#pt').value });
      toast('Enregistré'); rafraichir();
    }));
    surClic('[data-comok]', (b) => action(b, async () => { await apiMOk('pg_commission_regler', { entite: b.dataset.comok, pct: document.querySelector(`[data-com="${b.dataset.comok}"]`).value.replace(',', '.') }); toast('Commission enregistrée'); rafraichir(); }));
    surClic('[data-rok]', (b) => action(b, async () => {
      const e = b.dataset.rok; await apiMOk('pg_reversement_enregistrer', { entite: e, montant: document.querySelector(`[data-rm="${e}"]`).value, note: document.querySelector(`[data-rn="${e}"]`).value });
      toast('Reversement enregistré'); rafraichir();
    }));
    surClic('[data-rl]', (b) => action(b, async () => {
      const x = await apiMOk('pg_reversements_liste', { entite: b.dataset.rl });
      document.querySelector(`[data-rz="${b.dataset.rl}"]`).innerHTML = x.reversements.map((v) => `<div class="ligne"><span>${esc(dateFr(v.date))} · ${esc(v.note || '')}<span class="doux"> (${esc(v.par)})</span></span><b>${fmt(v.montant)} ${SYMB}</b></div>`).join('') || '<p class="doux">Aucun reversement.</p>';
    }));
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};

VUES.maitre_lic_paiements = () => {
  titre('Paiement des licences');
  const actif = ecranActif();
  afficher('<p class="doux">Chargement…</p>');
  Promise.all([apiMOk('lic_modes_etat'), apiMOk('lic_paiements_liste')]).then(([r, l]) => {
    if (!actif()) return;
    const LIB = { EN_COURS: 'en cours', PAYE: 'payé', ECHEC: 'échec', A_VALIDER: 'à valider', REFUSE: 'refusé' };
    const sel = (id, v, ch) => `<select id="${id}">${ch.map((c) => `<option value="${c[0]}"${c[0] === v ? ' selected' : ''}>${esc(c[1])}</option>`).join('')}</select>`;
    const ON = [['NON', 'Non'], ['OUI', 'Oui']];
    afficher(`<div class="carte"><b>Compte des licences</b> <span class="badge ${r.complet ? '' : 'orange'}">${r.complet ? 'prêt' : 'clés incomplètes'}</span>
        <div class="doux">Compte distinct de celui qui encaisse pour les clients des agences. Les clés ne sont jamais réaffichées.</div>
        <label for="lc">Prestataire</label>${sel('lc', r.connecteur, [['', 'Aucun'], ['FEDAPAY', 'FedaPay (MTN, Moov, Celtiis)'], ['MTN', 'MTN MoMo direct']])}
        <label for="le">Environnement</label>${sel('le', r.env, [['SANDBOX', 'Essai (sans argent réel)'], ['LIVE', 'Réel']])}
        <label for="lf">FedaPay : clé secrète ${r.cles.feda_cle ? '· enregistrée' : ''}</label><input id="lf" type="password" autocomplete="off">
        <label for="lu">MTN : identifiant API ${r.cles.mtn_user ? '· enregistré' : ''}</label><input id="lu" type="password" autocomplete="off">
        <label for="lk">MTN : clé API ${r.cles.mtn_cle ? '· enregistrée' : ''}</label><input id="lk" type="password" autocomplete="off">
        <label for="la">MTN : clé d'abonnement ${r.cles.mtn_abonnement ? '· enregistrée' : ''}</label><input id="la" type="password" autocomplete="off">
        <label for="lt">MTN : environnement cible en réel</label><input id="lt" value="${esc(r.cles.mtn_cible || 'mtnbenin')}">
        <h3>Modes proposés à l'agence</h3>
        <label for="ld">Demande de paiement sur le téléphone</label>${sel('ld', r.mode_demande, ON)}
        <label for="ll">Lien de paiement (FedaPay)</label>${sel('ll', r.mode_lien, ON)}
        <label for="lq">QR / identifiant marchand d'AGN (validé par vous)</label>${sel('lq', r.mode_qr, ON)}
        <label for="lm">Texte affiché pour le QR (ex. MTN ID marchand 123456)</label><input id="lm" value="${esc(r.marchand)}">
        <label for="lo">Opérateurs proposés (séparés par des virgules)</label><input id="lo" value="${esc(r.operateurs)}">
        <h3>Frais et vérification</h3>
        <label for="lfa">Ajouter les frais du prestataire à l'agence (demande et lien)</label>${sel('lfa', r.frais_agence, [['NON', 'Non : AGN les supporte'], ['OUI', 'Oui']])}
        <label for="lfp">Frais en %</label><input id="lfp" inputmode="decimal" value="${esc(r.frais_pct)}">
        <label for="lva">Vérification automatique des paiements non confirmés</label>${sel('lva', r.verif_auto, [['OUI', 'Oui'], ['NON', 'Non']])}
        <label for="lvm">Fréquence en minutes</label>${sel('lvm', String(r.verif_minutes), [['5', '5'], ['10', '10'], ['15', '15'], ['30', '30']])}
        <div id="lmsg"></div><button class="btn plein" id="lok">Enregistrer</button></div>
      <h3>Paiements de licence</h3><button class="btn second" id="lver">Actualiser les paiements en cours</button>
      ${l.paiements.map((x) => `<div class="carte"><div class="ligne"><b>${esc(x.cible)}</b><b>${fmt(x.montant)} ${SYMB}</b></div>
        <div class="doux">${esc(String(x.date).slice(0, 16))} · ${esc(x.offre)} · ${esc(x.mode || x.prestataire)}${x.operateur ? ' ' + esc(x.operateur) : ''}${x.frais ? ' · frais ' + fmt(x.frais) : ''} · réf. ${esc(x.reference || '—')}</div>
        <div><span class="badge">${esc(LIB[x.statut] || x.statut)}</span>${x.motif ? ' — ' + esc(x.motif) : ''}</div>
        ${x.statut === 'A_VALIDER' ? `<div class="liste-boutons"><button class="btn plein" data-lok="${esc(x.id)}">Valider</button><button class="btn danger" data-lno="${esc(x.id)}">Refuser</button></div>` : ''}</div>`).join('') || '<div class="carte"><p>Aucun paiement.</p></div>'}`);
    surClic('#lok', (b) => action(b, async () => {
      const v = (i) => $(i).value;
      const x = await apiMOk('lic_modes_regler', { connecteur: v('#lc'), env: v('#le'), feda_cle: v('#lf'), mtn_user: v('#lu'), mtn_cle: v('#lk'), mtn_abonnement: v('#la'), mtn_cible: v('#lt'), mode_demande: v('#ld'), mode_lien: v('#ll'), mode_qr: v('#lq'), marchand: v('#lm'), operateurs: v('#lo'),
        frais_agence: v('#lfa'), frais_pct: v('#lfp').replace(',', '.'), verif_auto: v('#lva'), verif_minutes: Number(v('#lvm')) });
      toast(x.note, 6000); rafraichir();
    }));
    surClic('#lver', (b) => action(b, async () => { const x = await apiMOk('lic_paiements_verifier'); toast(x.modifies ? x.modifies + ' paiement(s) mis à jour' : 'Rien de nouveau'); rafraichir(); }));
    surClic('[data-lok]', (b) => action(b, async () => { await apiMOk('lic_paiement_decider', { id: b.dataset.lok, decision: 'ACCEPTER' }); toast('Licence prolongée'); rafraichir(); }));
    surClic('[data-lno]', (b) => action(b, async () => { const m = prompt('Motif du refus :'); if (!m) return; await apiMOk('lic_paiement_decider', { id: b.dataset.lno, decision: 'REFUSER', motif: m }); rafraichir(); }));
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};

VUES.maitre_licences = () => {
  titre('Licences');
  const actif = ecranActif();
  afficher('<p class="doux">Chargement…</p>');
  apiMOk('licences_liste').then((r) => {
    if (!actif()) return;
    const nomCible = (l) => l.portee === 'GROUPE' ? 'Groupe ' + l.cible : ((r.entites.find((e) => e.code === l.cible) || {}).nom || l.cible);
    const dureeTxt = (t, n) => n + (t === 'MOIS' ? ' mois' : ' jour' + (n > 1 ? 's' : ''));
    const COULEUR = { ACTIF: '', GRACE: 'orange', EXPIRE: 'rouge', SUSPENDU: 'rouge', EN_ATTENTE: 'orange' };
    afficher(`<div class="carte"><b>Réglages</b>
        <label for="lp-g">Jours de grâce après la fin (accès complet, avec bandeau)</label><input id="lp-g" type="number" min="0" max="90" value="${esc(r.parametres.licence_grace_jours)}">
        <label for="lp-h">Jours d'accès hors ligne après la dernière vérification</label><input id="lp-h" type="number" min="0" max="90" value="${esc(r.parametres.licence_hors_ligne_jours)}">
        <label for="lp-o">Licence obligatoire (sans licence : accès refusé)</label><select id="lp-o"><option value="NON">Non : les agences sans licence continuent</option><option value="OUI">Oui</option></select>
        <label for="lp-p">Portail de paiement client (page publique à lien signé)</label><select id="lp-p"><option value="NON">Désactivé</option><option value="OUI">Activé</option></select>
        <label for="lp-e">Adresse e-mail alertée quand un paiement échoue (vide = aucun e-mail)</label><input id="lp-e" type="email" value="${esc(r.parametres.email_alerte_paiement || '')}">
        <button class="btn second plein" id="lp-ok">Enregistrer les réglages</button></div>
      <h3>Licences</h3>
      ${r.licences.length ? `<table><tr><th>Client</th><th>Fin</th><th></th></tr>${r.licences.map((l) => `<tr><td>${esc(nomCible(l))}<div class="doux">${esc(l.offre_nom || 'sans offre')}${l.nb_users ? ' · ' + l.nb_users + ' utilisateurs' : ''} · ${esc(l.canal || '')}${l.reference ? ' · ' + esc(l.reference) : ''}</div></td>
        <td>${l.fin ? esc(dateFr(l.fin)) : '—'}<div><span class="badge ${COULEUR[l.etat] || ''}">${esc(l.etat)}</span></div></td>
        <td>${l.statut === 'SUSPENDU' ? `<button class="btn second" data-re="${esc(l.id)}">Réactiver</button>` : `<button class="btn second" data-su="${esc(l.id)}">Suspendre</button>`}<button class="btn second" data-lp="${esc(l.portee)}|${esc(l.cible)}">Lien du portail</button></td></tr>`).join('')}</table>` : '<p class="doux">Aucune licence.</p>'}
      <div class="carte"><b>Activer ou renouveler (manuel)</b>
        <label for="la-p">Pour</label><select id="la-p"><option value="AGENCE">Une agence</option><option value="GROUPE">Un groupe entier</option></select>
        <label for="la-c">Agence ou groupe</label><select id="la-c"></select>
        <label for="la-o">Offre (limite d'agences)</label><select id="la-o"><option value="">Sans offre (sans limite)</option>${r.offres.filter((o) => o.actif !== 'NON').map((o) => `<option value="${esc(o.id)}">${esc(o.nom)}</option>`).join('')}</select>
        <label for="la-nu">Utilisateurs achetés (facultatif ; vide = pas de limite d'utilisateurs)</label><input id="la-nu" type="number" min="0">
        <label for="la-d">Début</label><input id="la-d" type="date" value="${esc(r.auj)}">
        <label for="la-t">Durée</label><select id="la-t"><option value="MOIS:1">1 mois</option><option value="MOIS:3">3 mois</option><option value="MOIS:6">6 mois</option><option value="MOIS:12">1 an</option><option value="JOURS">Nombre de jours…</option></select>
        <div id="la-j" hidden><label for="la-n">Nombre de jours</label><input id="la-n" type="number" min="1" max="3650" value="30"></div>
        <label for="la-r">Référence de paiement (facultatif : Espèces, Virement…)</label><input id="la-r">
        <div id="la-m" hidden><div class="alerte">Cette licence est encore active. Que faire ?</div>
          <label for="la-mm">Action</label><select id="la-mm"><option value="PROLONGER">Prolonger : la nouvelle durée s'ajoute à la fin actuelle</option><option value="REMPLACER">Remplacer : la durée repart de la date de début</option></select></div>
        <button class="btn plein" id="la-ok">Activer la licence</button></div>
      <h3>Offres</h3>
      ${r.offres.length ? `<table><tr><th>Offre</th><th class="n">Prix / utilisateur / mois</th><th class="n">Minimum</th><th class="n">Agences</th></tr>${r.offres.map((o) => `<tr><td><button class="btn second" data-of="${esc(o.id)}">${esc(o.nom)}</button>${o.actif === 'NON' ? ' <span class="badge rouge">masquée</span>' : ''}</td><td class="n">${o.prix_user ? fmt(o.prix_user) : '<span class="doux">ancienne offre</span>'}${Object.keys(o.remises || {}).length ? '<div class="doux">' + Object.keys(o.remises).map((k) => k + ' mois : −' + o.remises[k] + ' %').join(' · ') + '</div>' : ''}</td><td class="n">${o.min_users || '—'}</td><td class="n">${o.max_agences || '∞'}</td></tr>`).join('')}</table>` : '<p class="doux">Aucune offre.</p>'}
      <div class="carte" id="fo"><b id="fot">Nouvelle offre</b><input type="hidden" id="of-id">
        <label for="of-n">Nom</label><input id="of-n">
        <label for="of-pu">Prix par utilisateur et par mois (devise de l'agence)</label><input id="of-pu" type="number" min="1" value="3000">
        <div class="doux">Remise en % selon la durée choisie par le client (0 = aucune)</div>
        <div class="ligne"><label>1 mois <input id="of-r1" type="number" min="0" max="100" value="0"></label><label>3 mois <input id="of-r3" type="number" min="0" max="100" value="0"></label></div>
        <div class="ligne"><label>6 mois <input id="of-r6" type="number" min="0" max="100" value="0"></label><label>12 mois <input id="of-r12" type="number" min="0" max="100" value="0"></label></div>
        <label for="of-mn">Minimum d'utilisateurs (0 = aucun)</label><input id="of-mn" type="number" min="0" value="0">
        <label for="of-a">Agences maximum (0 = illimité ; toutes les agences créées comptent)</label><input id="of-a" type="number" min="0" value="0">
        <label for="of-x">Proposée aux clients</label><select id="of-x"><option value="OUI">Oui</option><option value="NON">Non (masquée)</option></select>
        <button class="btn plein" id="of-ok">Enregistrer l'offre</button><button class="btn second" id="of-dup" hidden>Dupliquer cette offre</button></div>
      <h3>Paiement en ligne</h3>
      ${r.prestataires.map((p) => `<div class="carte"><div class="ligne"><div><b>${esc(p.code)}</b><div class="doux">${p.cle_configuree ? 'Clé du webhook enregistrée' : 'Clé du webhook non enregistrée : les paiements sont rejetés'}</div></div>
        <select data-pa="${esc(p.code)}"><option value="OUI"${p.actif ? ' selected' : ''}>Actif</option><option value="NON"${p.actif ? '' : ' selected'}>Désactivé</option></select></div>
        <label for="pk-${esc(p.code)}">Clé secrète du webhook (laisser vide pour ne pas la changer)</label><input id="pk-${esc(p.code)}" type="password" autocomplete="off">
        <button class="btn second" data-pk="${esc(p.code)}">Enregistrer</button></div>`).join('')}
      <p class="doux">Portail : le client ouvre son lien, choisit une offre et paie. Le paiement prolonge la licence dès que le webhook signé du prestataire arrive. Sans adresse de paiement enregistrée, le portail affiche la référence à régler.</p>`);
    $('#lp-o').value = r.parametres.licence_obligatoire; $('#lp-p').value = r.parametres.portail_actif || 'NON';
    const cibles = () => { $('#la-c').innerHTML = $('#la-p').value === 'GROUPE' ? r.groupes.map((g) => `<option value="${esc(g.code)}">${esc(g.code)} — ${esc(g.nom)}</option>`).join('') : r.entites.map((e) => `<option value="${esc(e.code)}">${esc(e.nom)} (${esc(e.code)})</option>`).join(''); };
    const encore = () => { const l = r.licences.find((x) => x.portee === $('#la-p').value && x.cible === $('#la-c').value); $('#la-m').hidden = !(l && l.statut === 'ACTIF' && l.fin >= r.auj); };
    cibles(); encore();
    $('#la-p').addEventListener('change', () => { cibles(); encore(); }); $('#la-c').addEventListener('change', encore);
    $('#la-t').addEventListener('change', () => { $('#la-j').hidden = $('#la-t').value !== 'JOURS'; });
    surClic('#lp-ok', (b) => action(b, async () => { await apiMOk('licence_parametres', { licence_grace_jours: $('#lp-g').value, licence_hors_ligne_jours: $('#lp-h').value, licence_obligatoire: $('#lp-o').value, portail_actif: $('#lp-p').value, email_alerte_paiement: $('#lp-e').value }); toast('Réglages enregistrés'); rafraichir(); }));
    surClic('#la-ok', (b) => action(b, async () => {
      const t = $('#la-t').value, [type, n] = t === 'JOURS' ? ['JOURS', $('#la-n').value] : t.split(':');
      const rr = await apiM('licence_activer', { portee: $('#la-p').value, cible: $('#la-c').value, offre: $('#la-o').value, debut: $('#la-d').value, duree_type: type, duree_valeur: Number(n), reference: $('#la-r').value, nb_users: $('#la-nu').value, mode: $('#la-m').hidden ? '' : $('#la-mm').value });
      if (!rr.ok) { if (rr.deja_active) $('#la-m').hidden = false; throw new Error(rr.erreur); }
      toast(`Licence active jusqu'au ${dateFr(rr.fin)}`); rafraichir();
    }));
    surClic('[data-su]', (el) => action(el, async () => { await apiMOk('licence_suspendre', { id: el.dataset.su }); toast('Licence suspendue'); rafraichir(); }));
    surClic('[data-lp]', (el) => action(el, async () => {
      const [portee, cible] = el.dataset.lp.split('|'), x = await apiMOk('portail_lien', { portee, cible });
      const base = (CFG.portail_url || (location.origin + location.pathname.replace(/[^/]*$/, '') + 'portail.html'));
      const lien = `${base}?p=${portee}&c=${encodeURIComponent(cible)}&s=${x.sig}`;
      try { await navigator.clipboard.writeText(lien); toast('Lien copié'); } catch (e) { prompt('Lien du portail à transmettre au client', lien); }
    }));
    surClic('[data-re]', (el) => action(el, async () => { await apiMOk('licence_reactiver', { id: el.dataset.re }); toast('Licence réactivée'); rafraichir(); }));
    surClic('[data-of]', (el) => {
      const o = r.offres.find((x) => x.id === el.dataset.of);
      $('#fot').textContent = 'Modifier ' + o.nom; $('#of-id').value = o.id; $('#of-n').value = o.nom; $('#of-pu').value = o.prix_user || 3000;
      [1, 3, 6, 12].forEach((k) => { $('#of-r' + k).value = (o.remises || {})[k] || 0; });
      $('#of-mn').value = o.min_users || 0; $('#of-a').value = o.max_agences; $('#of-x').value = o.actif === 'NON' ? 'NON' : 'OUI'; $('#of-dup').hidden = false; $('#fo').scrollIntoView();
    });
    surClic('#of-dup', (b) => action(b, async () => { await apiMOk('offre_dupliquer', { id: $('#of-id').value }); toast('Offre dupliquée (masquée) : modifiez-la puis affichez-la'); rafraichir(); }));
    surClic('#of-ok', (b) => action(b, async () => {
      const rem = {}; [1, 3, 6, 12].forEach((k) => { const v = Number($('#of-r' + k).value) || 0; if (v > 0) rem[k] = v; });
      await apiMOk('offre_enregistrer', { offre: { id: $('#of-id').value, nom: $('#of-n').value, prix_user: Number($('#of-pu').value), remises: rem, min_users: Number($('#of-mn').value), max_agences: Number($('#of-a').value), actif: $('#of-x').value } });
      toast('Offre enregistrée'); rafraichir();
    }));
    surClic('[data-pk]', (el) => action(el, async () => {
      const c = el.dataset.pk, sel = document.querySelector(`[data-pa="${c}"]`);
      await apiMOk('prestataire_regler', { code: c, actif: sel.value, cle_webhook: $('#pk-' + c).value }); toast(c + ' enregistré'); rafraichir();
    }));
    document.querySelectorAll('[data-pa]').forEach((sel) => sel.addEventListener('change', () => action(sel, async () => { await apiMOk('prestataire_regler', { code: sel.dataset.pa, actif: sel.value }); toast('Prestataire mis à jour'); rafraichir(); })));
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};

VUES.maitre_stock = () => {
  titre('Stockage et sauvegardes');
  const actif = ecranActif();
  afficher('<p class="doux">Chargement…</p>');
  Promise.all([apiMOk('stockage'), apiMOk('journal')]).then(([s, j]) => {
    if (!actif()) return;
    afficher(`${s.alerte ? '<div class="alerte rouge">Stockage à surveiller (70 % et plus) : prévoyez de basculer un groupe vers son propre compte.</div>' : ''}
      <div class="carte"><b>Espace du compte Google du Maître</b>
        <div class="gros">${s.drive_pct === null ? 'non disponible' : s.drive_pct + ' %'}</div>
        ${s.drive_limite ? `<div class="doux">${(s.drive_utilise / 1073741824).toFixed(1)} Go sur ${(s.drive_limite / 1073741824).toFixed(0)} Go</div>` : ''}</div>
      <table><tr><th>Entité</th><th class="n">Classeur rempli</th></tr>${s.entites.map((x) => `<tr><td>${esc(x.nom)}</td><td class="n">${x.remplissage_pct === '' ? '—' : esc(x.remplissage_pct) + ' %'}</td></tr>`).join('')}</table>
      <div class="carte"><b>Alerte d'espace Drive</b>
        <label for="al-a">Attention à partir de (%)</label><input id="al-a" type="number" min="1" max="99" value="${s.seuil_attention}">
        <label for="al-c">Critique à partir de (%)</label><input id="al-c" type="number" min="2" max="100" value="${s.seuil_critique}">
        <label for="al-e">Autres e-mails à prévenir (séparés par des virgules)</label><input id="al-e" value="${esc((s.alerte_emails || ''))}">
        <button class="btn second plein" id="al-ok">Enregistrer les seuils</button>
        <p class="doux">Contrôle chaque nuit à 3 h ; e-mail au propriétaire du compte, puis un rappel par semaine.</p></div>
      <button class="btn plein" id="sv">Lancer une sauvegarde maintenant</button>
      <h3>Journal éditeur</h3>
      <table><tr><th>Date</th><th>Action</th></tr>${j.journal.map((x) => `<tr><td>${dateFr(x.date)}<div class="doux">${esc(x.login)}</div></td><td>${esc(x.action)}<div class="doux">${esc(x.entite)} ${esc(x.detail)}</div></td></tr>`).join('')}</table>`);
    surClic('#al-ok', (b) => action(b, async () => { await apiMOk('alerte_drive_parametres', { valeurs: { alerte_drive_attention: $('#al-a').value, alerte_drive_critique: $('#al-c').value, alerte_drive_emails: $('#al-e').value } }); toast('Seuils enregistrés'); rafraichir(); }));
    surClic('#sv', (b) => action(b, async () => { const r = await apiMOk('sauvegarde_lancer'); toast(`${r.copies} copie(s) créée(s)`); rafraichir(); }));
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};

/* ---------- Export complet de l'entité (administrateur) ---------- */
VUES.export = () => {
  titre('Export complet');
  const actif = ecranActif();
  afficher('<p class="doux">Chargement…</p>');
  apiOk('export_tables').then((r) => {
    if (!actif()) return;
    afficher(`<p class="doux">Un fichier CSV par table (les mots de passe et sessions ne sont jamais exportés). Gardez-les en lieu sûr.</p>
      <div class="grille">${r.tables.map((t) => `<button class="tuile" data-t="${esc(t)}"><b>${esc(t)}</b><span>Télécharger</span></button>`).join('')}</div>`);
    surClic('[data-t]', (el) => action(el, async () => {
      let debut = 0, tete = null; const L = [];
      for (;;) {
        const x = await apiOk('export_table', { table: el.dataset.t, debut, limite: 1000 });
        if (!tete) { tete = x.colonnes; L.push(tete); }
        x.lignes.forEach((l) => L.push(l));
        debut += 1000; if (debut >= x.total) break;
      }
      telechargerCsv(`export_${S.session.agence_code}_${el.dataset.t}_${aujourdhui()}.csv`, L);
      toast(`${L.length - 1} ligne(s) exportée(s)`);
    }));
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};

/* v3.9 : accueil des administrateurs et chefs en sections repliables (les autres rôles gardent la grille simple) */
const SECTIONS_ACCUEIL = [
  ['collecte', 'Collecte du jour', ['demandes_client', 'clients', 'tournee', 'recus', 'fiche', 'confirmations', 'recouvrement', 'plans', 'credits', 'prets', 'mes_demandes', 'demandes_deb', 'demandes_ann', 'renouvellements', 'virements']],
  ['argent', 'Argent et caisses', ['transferts', 'transferts_ag', 'arretes', 'caisses', 'depense', 'produit', 'validations', 'ecritures', 'etats_sfd', 'correspondance_sfd', 'mobile_money', 'paiements_client', 'abonnements', 'interets']],
  ['pilotage', 'Pilotage', ['par', 'performance', 'tableau', 'suivi', 'portefeuille', 'anomalies', 'alertes_gps', 'export', 'photos', 'souffrance', 'notifications', 'tg']],
  ['controles', 'Contrôles', ['cartes_validation', 'controles', 'droits', 'delegations', 'verifier_releve', 'verifier', 'kyc', 'telephones']],
  ['configuration', 'Configuration', ['utilisateurs', 'conditions', 'categories', 'natures', 'parametres', 'archivage', 'reprise', 'droits_agn', 'test_env', 'adogbe']],
  ['compte', 'Mon compte', ['reglages']]
];
const cleSections = (login) => 'agn_sections_' + login;
function sectionsOuvertes(login) {
  try { const v = localStorage.getItem(cleSections(login)); if (v) return JSON.parse(v); } catch (e) { /* stockage indisponible */ }
  return ['collecte'];
}
function basculerSection(login, id) {
  const o = sectionsOuvertes(login), i = o.indexOf(id);
  if (i === -1) o.push(id); else o.splice(i, 1);
  try { localStorage.setItem(cleSections(login), JSON.stringify(o)); } catch (e) { /* tant pis : revient à l'état par défaut */ }
}
const tuileHtml = (t) => `<button class="tuile" data-v="${t[0]}"><b>${esc(t[1])}</b><span>${esc(t[2])}</span></button>`;
function blocTuilesAccueil(tuiles, u) {
  if (!estRole('ADMIN', 'CHEF')) {
    const fortes = tuiles.filter((t) => t[0] === 'tournee' || t[0] === 'clients'); // le geste du jour d'abord
    const autres = tuiles.filter((t) => fortes.indexOf(t) === -1);
    return `<div class="grille fortes">${fortes.map((t) => tuileHtml(t).replace('class="tuile"', 'class="tuile fort"')).join('')}</div><div class="grille">${autres.map(tuileHtml).join('')}</div>`;
  }
  const ouvertes = sectionsOuvertes(u.login);
  const hors = tuiles.filter((t) => t[0] === 'maitre');
  const reste = tuiles.filter((t) => t[0] !== 'maitre');
  const place = {}; SECTIONS_ACCUEIL.forEach(([id, , ids]) => ids.forEach((x) => { place[x] = id; }));
  const parSection = {}; SECTIONS_ACCUEIL.forEach(([id]) => { parSection[id] = []; });
  reste.forEach((t) => parSection[place[t[0]] || 'configuration'].push(t));
  const aTraiter = (t) => /^[1-9]\d*\s+(à|en)\s/.test(String(t[2]));
  return (hors.length ? `<div class="grille">${hors.map(tuileHtml).join('')}</div>` : '')
    + SECTIONS_ACCUEIL.filter(([id]) => parSection[id].length).map(([id, titre]) => {
      const ouv = ouvertes.indexOf(id) !== -1, l = parSection[id], pastille = !ouv && l.some(aTraiter);
      return `<button class="section-accueil" data-sec="${id}" aria-expanded="${ouv}"><span class="chev">${ouv ? '▾' : '▸'}</span><b>${esc(titre)}</b><span class="doux">${l.length}</span>${pastille ? '<span class="pastille" aria-label="à traiter"></span>' : ''}</button>`
        + (ouv ? `<div class="grille">${l.map(tuileHtml).join('')}</div>` : '');
    }).join('');
}

VUES.accueil = () => {
  const u = moi(); const d = D();
  titre(`${d.agence && d.agence.nom ? d.agence.nom : S.session.agence_nom}`);
  const jour = aujourdhui();
  const recusJour = Object.values(S.recus).filter((r) => r.login === u.login && String(r.date).slice(0, 10) === jour && r.statut !== 'ANNULEE' && r.statut !== 'ERREUR');
  const totalJour = recusJour.filter((r) => r.type !== 'DEBOURSEMENT').reduce((s, r) => s + Number(r.montant), 0);
  const enCaisse = (Number(d.caisse) || 0) + mesEnAttente().reduce((s, f) => s + (f.op.type === 'VISITE' || f.op.moyen ? 0 : Number(f.op.montant)), 0);
  const bloque = Number(d.caisse_bloque) || 0;
  let nbVoir = null, nbRetard = null;
  if (estRole('COLLECTEUR')) {
    try { nbVoir = tourneeDuJour({}).resume.nb_a_faire; } catch (e) { /* pas de tournée : pas de compteur */ }
    try { nbRetard = D().clients.filter((c) => cartesDuClient(c.id).some((k) => (carteCourante(k).etat.retard || 0) + (carteCourante(k).etat.retard_epargne || 0) > 0)).length; } catch (e) { /* idem */ }
  }
  const tuiles = [
    ['clients', estRole('COLLECTEUR') ? 'Mes clients' : 'Collecte', estRole('COLLECTEUR') ? 'Chercher un client, encaisser' : 'Clients et cartes'],
    ...((d.agence && d.agence.tournee_active) && estRole('COLLECTEUR', 'CHEF', 'ADMIN') ? [['tournee', estRole('COLLECTEUR') ? 'Ma tournée' : 'Tournée', nbVoir === null ? 'Clients à visiter aujourd\'hui' : `${nbVoir} client(s) à voir aujourd'hui`]] : []),
    ['recus', estRole('COLLECTEUR') ? 'Mes reçus' : 'Reçus du jour', estRole('COLLECTEUR') ? `${recusJour.length} reçu(s) du jour` : `${recusJour.length} reçu(s)`],
    ['fiche', 'Fiche de collecte', 'Récapitulatif du jour']
  ];
  if (regleEnLigne() || Number(d.regul_attente) > 0) tuiles.push(['regul', 'À régulariser', Number(d.regul_attente) > 0 ? `${d.regul_attente} à décider` : 'Opérations hors délai']);
  tuiles.push(['transferts', 'Transferts d\'argent', d.transferts_a_valider ? `${d.transferts_a_valider} à valider` : 'Remettre ou recevoir de l\'argent'],
    ['arretes', 'Arrêté de caisse', d.arrete_du_jour ? 'Fait aujourd\'hui' : 'Compter ma caisse']);
  if (estRole('CAISSIER', 'CHEF', 'ADMIN')) tuiles.push(['caisses', 'Caisses', 'Soldes de chacun']);
  if (d.agence && d.agence.adogbe && d.agence.adogbe.actif && estRole('ADMIN', 'CHEF', 'CAISSIER')) tuiles.push(['fournisseurs', 'Fournisseurs', 'Règlements, restes dus']);
  if ((d.categories || []).length) tuiles.push(['depense', 'Dépense', 'Payer une dépense de la caisse']);
  if ((d.natures_produits || []).length && estRole('CAISSIER', 'CHEF', 'ADMIN')) tuiles.push(['produit', 'Recette diverse', 'Autre produit encaissé']);
  if (d.agence && d.agence.plan && d.agence.plan.actif) tuiles.push(['plans', 'Épargne planifiée', 'Objectifs, versements, retards']);
  if (d.agence && d.agence.adogbe && d.agence.adogbe.actif && estRole('ADMIN', 'CHEF')) tuiles.push(['adogbe', 'Adogbè : stock et achats', 'Articles, commandes, CUMP']);
  tuiles.push(['confirmations', 'Confirmations', u.envoi_confirmations ? 'Récapitulatifs à envoyer' : 'Mes clients du jour']);
  tuiles.push(['recouvrement', 'Recouvrement', nbRetard === null ? 'Clients en retard et relances' : `${nbRetard} client(s) en retard`]);
  if (estRole('CHEF', 'ADMIN')) tuiles.push(['par', 'Portefeuille à risque', 'Retards de 1, 7 et 30 jours']);
  if (estRole('CHEF', 'ADMIN')) tuiles.push(['performance', 'Statistique de performance collecteur', 'Collecte, objectifs, commissions']);
  if (estRole('CHEF', 'ADMIN')) tuiles.push(['tableau', 'Tableau de bord', 'Chiffres de l\'agence'], ['suivi', 'Suivi par nature', 'Produits, charges, collecteurs'],
    ['portefeuille', 'Portefeuilles', 'Clients par collecteur, transferts'],
    ['validations', 'Dépenses et retraits à valider', `${(d.depenses_en_attente || []).length + (d.retraits_en_attente || []).length + (d.controles_en_attente || []).length} en attente`], ['anomalies', 'Anomalies', `${(d.anomalies || []).length} à régulariser`]);
  if (estRole('CAISSIER') && ((d.depenses_en_attente || []).concat(d.retraits_en_attente || [])).some((o) => o.circuit && o.circuit.peut)) tuiles.push(['validations', 'Dépenses et retraits à valider', 'À votre niveau']);
  tuiles.push(['cartes_validation', 'Cartes à valider', 'Création de cartes soumise à validation']);
  if (estRole('ADMIN', 'CHEF') && d.agence && d.agence.mobile_money_actif) tuiles.push(['mobile_money', 'Mobile money', 'Soldes et rapprochement']);
  if (estRole('ADMIN', 'CHEF') && d.agence && d.agence.gps_controle !== 'NON') tuiles.push(['alertes_gps', 'Alertes de position', `${(d.alertes_gps || []).length} sur 14 jours`]);
  if (estRole('ADMIN', 'CHEF') && d.agence && d.agence.photos && d.agence.photos.actif) tuiles.push(['photos', 'Photos', 'Manquantes et stockage']);
  if (estRole('ADMIN', 'CHEF') && d.agence && d.agence.telephone && d.agence.telephone.validation) tuiles.push(['telephones', 'Numéros de téléphone', 'Numéros à corriger']);
  if (d.agence && d.agence.deboursement && (d.agence.deboursement.flux === 'DEMANDE' || (d.agence.restitution && d.agence.restitution.flux && !estRole('COLLECTEUR')))) tuiles.push(['demandes_deb', estRole('COLLECTEUR') ? 'Mes demandes de déboursement' : 'Demandes de déboursement', estRole('CAISSIER') ? 'Clients à débourser' : 'Validation, décaissement, paiement']);
  if (d.agence && d.agence.demandes_en_cours !== undefined && ((d.agence.deboursement && d.agence.deboursement.flux === 'DEMANDE') || (d.agence.annulation && d.agence.annulation.flux === 'DEMANDE'))) tuiles.push(['mes_demandes', 'Mes demandes', d.agence.demandes_en_cours > 0 ? d.agence.demandes_en_cours + ' en cours' : 'Où en est chaque demande']);
  if (d.agence && d.agence.annulation && d.agence.annulation.flux === 'DEMANDE') tuiles.push(['demandes_ann', estRole('ADMIN', 'CHEF') ? 'Demandes d\'annulation' : 'Mes demandes d\'annulation', estRole('ADMIN', 'CHEF') ? 'À valider ou rejeter' : 'Suivi de mes demandes']);
  if (d.agence && d.agence.virement && d.agence.virement.actif && d.agence.virement.peut) tuiles.push(['virements', 'Virements entre clients', 'Régler la dette d\'un autre client']);
  if (d.agence && d.agence.renouvellement && d.agence.renouvellement.actif) tuiles.push(['renouvellements', 'Cartes à renouveler', 'Fins de carte, nouvelle mise, création']);
  if (d.agence && (d.agence.notif_non_lues >= 0 || estRole('ADMIN'))) tuiles.push(['notifications', 'Notifications agence' + (d.agence.notif_non_lues > 0 ? ' (' + d.agence.notif_non_lues + ')' : ''), d.agence.notif_non_lues > 0 ? d.agence.notif_non_lues + ' non lue(s)' : 'Événements de l\'agence']);
  if (estRole('ADMIN', 'CHEF') && d.agence && d.agence.transfert_agence) tuiles.push(['transferts_ag', 'Transferts entre agences', 'Envoyer ou recevoir de l\'argent d\'une autre agence']);
  if (d.agence && d.agence.tg_voir) tuiles.push(['tg', 'Tontines de groupe', 'Tontines à tour de rôle entre personnes']);
  const droitAgn = (...l) => ((d.agence || {}).droits_agn || []).some((x) => l.includes(x));   // v5.73 : droits réservés à l'éditeur AGN
  if (estRole('ADMIN') && droitAgn('ARCHIVAGE', 'SANTE')) tuiles.push(['archivage', droitAgn('ARCHIVAGE') ? 'Archivage' : 'Santé du classeur', droitAgn('ARCHIVAGE') ? 'Alléger les feuilles, archives sur Drive' : 'Taille et feu du classeur']);
  if (estRole('ADMIN', 'CHEF')) tuiles.push(['souffrance', 'Souffrance par produit', 'Avances à rembourser, en souffrance']);
  if (d.agence && d.agence.pret && d.agence.pret.actif) tuiles.push(['prets', 'Prêts', 'Demandes, compte du client, remboursements']);
  if (d.agence && d.agence.credit && d.agence.credit.actif) tuiles.push(['credits', 'Crédits sur cartes', 'Demandes, décaissements, remboursements']);
  if (estRole('ADMIN', 'CHEF') && d.agence && d.agence.kyc && d.agence.kyc.actif) tuiles.push(['kyc', 'Dossiers KYC', 'Incomplets et pièces expirées']);
  if (estRole('ADMIN', 'CHEF')) tuiles.push(['verifier_releve', 'Vérifier un relevé', 'Authenticité d\'un relevé imprimé']);
  if (estRole('ADMIN', 'CHEF')) tuiles.push(['controles', 'Contrôles et sécurité', 'Seuils, clôture, journal']);
  if (estRole('ADMIN')) tuiles.push(['droits', 'Droits et validations', 'Plafonds, circuits, arbitrage']);
  tuiles.push(['delegations', 'Délégations', 'Se faire remplacer pour valider']);
  if (estRole('ADMIN', 'CHEF')) tuiles.push(['paiements_client', 'Paiements des clients', 'Espace client : validation et QR']);
  if (estRole('ADMIN', 'CHEF', 'CAISSIER') && d.agence && d.agence.espace_client_actif) tuiles.push(['abonnements', 'Abonnements des clients', 'Espace client et alertes WhatsApp']);
  if (d.agence && d.agence.espace_client_actif) tuiles.push(['demandes_client', 'Demandes des clients', 'Retraits, mises, résiliations']);
  if (estRole('ADMIN')) tuiles.push(['ecritures', 'Écritures comptables', 'Journal et export'], ['etats_sfd', 'États périodiques', 'Compte de résultat et bilan SFD'], ['correspondance_sfd', 'Correspondance SFD', 'Comptes et postes du plan SFD'], ['export', 'Export complet', 'Sauvegarde des données (CSV)']);
  if (S.session && S.session.via_maitre && S.maitre) tuiles.unshift(['maitre', 'Retour au Maître AGN', 'Changer d\'entité']);
  if (estRole('ADMIN') && d.agence && d.agence.interet_actif) tuiles.push(['interets', 'Intérêts sur l\'épargne', 'Aperçu et versement']);
  if (estRole('ADMIN')) tuiles.push(['utilisateurs', 'Utilisateurs', 'Comptes et rôles'], ['conditions', 'Produits', 'Conditions de l\'agence'], ['categories', 'Catégories de dépenses', 'Droits et plafonds'],
    ['natures', 'Natures', 'Produits et charges suivis'], ['cycles', 'Cycles par produit', '1, 3, 6 et 12 mois : agence, rôle, utilisateur'], ['parametres', 'Paramètres de l\'agence', 'Règles propres à l\'agence']);
  if (estRole('ADMIN') && droitAgn('REPRISE')) tuiles.push(['reprise', 'Reprise de données', 'Importer une ancienne application']);
  if (estRole('ADMIN') && (d.agence || {}).editeur_agn) tuiles.push(['droits_agn', 'Droits AGN', 'Archivage, reprise, santé : qui y a droit']);
  if (estRole('ADMIN') && !S.session.env) { const t = (d.agence && d.agence.test) || {}; tuiles.push(['test_env', 'Environnement de test', !t.cree ? 'Non préparé' : t.alerte ? 'Effacement dans ' + Math.max(0, t.jours_restants) + ' j' : t.actif ? 'Ouvert' : 'Fermé']); }
  tuiles.push(['verifier', 'Vérifier un reçu', 'Contrôle du QR code'], ['reglages', 'Réglages', 'Impression, compte']);
  afficher(`
    <div class="carte">
      <div class="ligne"><div><b>${esc(u.nom)}</b><div class="doux">${ROLE_LIBELLE[u.role] || u.role} · ${esc(u.code_collecteur)}</div></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end"><button class="btn second" id="sync">Synchroniser</button><button class="btn danger" id="quitter">Quitter</button></div></div>
      <div class="grille" style="margin-top:10px">
        <div><div class="doux">Encaissé aujourd'hui</div><div class="gros">${fmt(totalJour)}</div></div>
        <div><div class="doux">Ma caisse</div><div class="gros">${fmt(enCaisse)}</div>${bloque ? `<div class="doux">dont ${fmt(bloque)} bloqués (transfert en attente)</div>` : ''}</div>
      </div>
      ${d.agence && d.agence.arrete_obligatoire && d.arretes_manquants ? `<div class="alerte rouge">Arrêté de caisse manquant pour ${d.arretes_manquants} jour(s) : faites-le avec le chef.</div>` : ''}
      ${d.interet_auto && d.interet_auto.vu === 'NON' ? `<div class="alerte verte">Intérêts versés automatiquement le ${dateFr(d.interet_auto.date)} : ${d.interet_auto.nb} client(s), ${fmt(d.interet_auto.total)} ${SYMB} (${esc(d.interet_auto.code)}). <button class="btn second" id="autovu">Compris</button></div>` : ''}
      ${photosEnAttenteHtml()}
      <div id="alertes"></div>
      ${d.transferts_a_valider ? `<div class="alerte">${d.transferts_a_valider} transfert(s) d'argent attendent votre validation.</div>` : ''}
      ${d.pin_depart ? `<div class="alerte">${d.pin_depart} client(s) ont encore le code de départ. <button class="btn second" id="voirpin">Voir</button></div>` : ''}
      ${d.transferts_au_nom ? `<div class="alerte rouge">${d.transferts_au_nom} transfert(s) ont été faits au nom de votre caisse par un chef. <button class="btn second" id="voirnom">Voir</button></div>` : ''}
      <div class="doux">Dernière synchronisation : ${S.derniereSync ? dateFr(S.derniereSync) : 'jamais'}</div>
    </div>
    ${blocTuilesAccueil(tuiles, u)}`);
  surClic('[data-sec]', (el) => { basculerSection(u.login, el.dataset.sec); rafraichir(); });
  if (navigator.onLine && (estRole('ADMIN', 'CHEF') || (estRole('CAISSIER') && d.agence && d.agence.deboursement && d.agence.deboursement.flux === 'DEMANDE'))) apiOk('alertes').then((r) => {
    const z = $('#alertes'); if (!z) return;
    z.innerHTML = r.alertes.map((a) => `<button class="alerte ${a.niveau === 'ROUGE' ? 'rouge' : ''}" data-al="${esc(a.ecran)}" style="width:100%;text-align:left">${esc(a.titre)}</button>`).join('');
    surClic('[data-al]', (el) => aller(el.dataset.al));
  }).catch(() => {});
  surClic('.tuile', (el) => aller(el.dataset.v));
  surClic('#voirnom', () => aller('transferts'));
  surClic('#voirpin', () => aller('pin_depart'));
  surClic('#sync', (b) => action(b, () => synchroniser(false)));
  surClic('#quitter', (b) => action(b, quitterAgence));
  surClic('#autovu', (b) => action(b, async () => { await apiOk('interets_auto_vu'); await synchroniser(true); rafraichir(); }));
};

/* ---------- Clients ---------- */
VUES.clients = (p) => {
  titre(estRole('COLLECTEUR') ? 'Mes clients' : 'Collecte');
  const d = D();
  const peutCreer = role() !== 'COLLECTEUR' || (d.agence && d.agence.collecteur_cree_clients);
  afficher(`
    <input id="q" placeholder="Rechercher un nom, un téléphone, une carte…" value="${esc(p.q || '')}" autocomplete="off">
    ${peutCreer ? '<div class="liste-boutons"><button class="btn second" id="nouveau">+ Nouveau client</button></div>' : ''}
    ${estRole('COLLECTEUR', 'CHEF', 'ADMIN') ? '<div class="liste-boutons"><button class="btn second" id="pf-ouvrir">Imprimer le portefeuille</button></div><div id="pf-zone"></div>' : ''}
    <div id="liste"></div>`);
  const lister = () => {
    const q = $('#q').value.trim().toLowerCase();
    p.q = q;
    const cl = d.clients.filter((c) => !q || `${c.nom} ${c.prenom} ${c.telephone} ${c.id} ${cartesDuClient(c.id).map((k) => k.id).join(' ')}`.toLowerCase().includes(q))
      .sort((a, b) => (a.nom + a.prenom).localeCompare(b.nom + b.prenom)).slice(0, 150);
    $('#liste').innerHTML = cl.length ? cl.map((c) => {
      const ks = cartesDuClient(c.id).map((k) => { const cc = carteCourante(k); return `${cc.nouvelle ? 'nouvelle carte' : `PCN ${cc.etat.pcn}/${k.nb_echeances}`}${retardLib(cc.etat) ? ` · <span class="badge rouge">${retardLib(cc.etat)}</span>` : ''}`; });
      return `<button class="tuile" style="width:100%;margin:6px 0" data-id="${c.id}"><b>${esc(c.nom)} ${esc(c.prenom)}</b><span>${esc(c.telephone || '')} ${ks.length ? '· ' + ks.join(' · ') : '· aucune carte'}</span></button>`;
    }).join('') : '<p class="doux">Aucun client. Synchronisez ou créez un client.</p>';
    surClic('#liste .tuile', (el) => aller('client', { id: el.dataset.id }));
  };
  $('#q').addEventListener('input', lister);
  lister();
  surClic('#nouveau', () => enLigneRequis() && aller('client_form', {}));
  surClic('#pf-ouvrir', () => enLigneRequis() && portefeuilleImprimer());
};

/* v5.83 : impression du portefeuille d'un collecteur (A4 paysage), lot par lot : le serveur ne calcule que les cartes du lot. */
function portefeuilleImprimer() {
  const chef = estRole('CHEF', 'ADMIN'), cols = (D().utilisateurs || []).filter((x) => x.role === 'COLLECTEUR'), z = $('#pf-zone');
  z.innerHTML = `<div class="carte"><b>Imprimer le portefeuille</b>
    ${chef ? `<label for="pf-c">Collecteur</label><select id="pf-c"><option value="">Choisir…</option>${cols.map((c) => `<option value="${esc(c.login)}">${esc(c.nom || c.login)}</option>`).join('')}</select>` : ''}
    <label for="pf-e">Cartes</label><select id="pf-e"><option value="OUVERTES">Ouvertes</option><option value="TERMINEES">Terminées</option><option value="TOUTES">Toutes</option></select>
    <label for="pf-p">Produit</label><select id="pf-p"><option value="">Tous</option><option value="TONTINE_SIMPLE">Tontine simple</option><option value="EPARGNE_TONTINE">Épargne-tontine</option><option value="ADOGBE">Adogbè</option></select>
    <label for="pf-t">Tri</label><select id="pf-t"><option value="RETARD">Retard décroissant</option><option value="NOM">Nom</option><option value="PAIEMENT">Dernier paiement</option></select>
    <label class="ligne" style="justify-content:flex-start;gap:8px"><input type="checkbox" id="pf-r" style="width:auto"> En retard seulement</label>
    <button class="btn plein" id="pf-go">Préparer l'impression</button><div id="pf-res" style="margin-top:8px"></div></div>`;
  const filtres = () => ({ collecteur: chef ? $('#pf-c').value : '', etat: $('#pf-e').value, produit: $('#pf-p').value, tri: $('#pf-t').value, retard: $('#pf-r').checked });
  let base = null, lot1 = null;
  surClic('#pf-go', (b) => action(b, async () => {
    const f = filtres();
    if (chef && !f.collecteur) { toast('Choisissez un collecteur'); return; }
    const r = await apiOk('portefeuille_imprimer', Object.assign({ lot: 1 }, f));
    base = { f, ordre: r.ordre }; lot1 = r;
    $('#pf-res').innerHTML = r.nb_total ? `<div class="doux">${r.nb_total} carte(s) · ${r.nb_lots} lot(s) de ${r.taille} cartes au plus. Les totaux sont ceux de chaque lot.</div><div class="liste-boutons">${Array.from({ length: r.nb_lots }, (_, i) => `<button class="btn second" data-lot="${i + 1}">Imprimer le lot ${i + 1} sur ${r.nb_lots}</button>`).join('')}</div>` : '<p class="doux">Aucune carte pour ces filtres.</p>';
    surClic('#pf-res [data-lot]', (bt) => action(bt, async () => {
      const n = Number(bt.dataset.lot), rl = n === 1 ? lot1 : await apiOk('portefeuille_imprimer', Object.assign({ lot: n, ordre: base.ordre }, base.f));
      portefeuilleImprime(rl);
    }));
  }));
}
function portefeuilleImprime(r) {
  const f = r.filtres, E = { OUVERTES: 'ouvertes', TERMINEES: 'terminées', TOUTES: 'toutes' }[f.etat], PR = { TONTINE_SIMPLE: 'tontine simple', EPARGNE_TONTINE: 'épargne-tontine', ADOGBE: 'adogbè' }[f.produit] || 'tous les produits';
  const TRI = { RETARD: 'retard décroissant', NOM: 'nom', PAIEMENT: 'dernier paiement' }[f.tri], v = (n) => (n ? fmt(n) : '');
  const ent = ['N°', 'Client', 'Téléphone', 'Produit', 'Carnet / carte', 'Mise', 'Cotisé', 'PCN', 'Dernier paiement', 'Retard (j)', 'Avance tontine (date)', 'Avance', 'Frais de service', 'Observation'];
  let corps = '', prod = null;
  r.lignes.forEach((l) => {
    if (l.produit_libelle !== prod) { prod = l.produit_libelle; corps += `<tr class="pf-prod"><td colspan="${ent.length}">${esc(prod)}</td></tr>`; }
    corps += `<tr><td>${l.n}</td><td>${esc(l.client)}</td><td>${esc(l.telephone)}</td><td>${esc(l.produit_code)}</td><td>${esc(l.carnet)} / ${esc(l.numero)}</td><td>${fmt(l.mise_tontine)}${l.mise_epargne ? ' + ' + fmt(l.mise_epargne) : ''}</td><td>${fmt(l.cotise)}</td><td>${l.pcn}/${l.nb_echeances}</td><td>${dateFr(l.dernier_paiement)}</td><td>${l.retard_jours || ''}</td><td>${dateFr(l.avance_date)}</td><td>${v(l.avance)}</td><td>${v(l.frais_service)}</td><td></td></tr>`;
  });
  const st = r.sous_totaux.map((s) => `<tr class="pf-sous"><td colspan="6">Sous-total ${esc(s.produit)} : ${s.nb} carte(s)</td><td>${fmt(s.cotise)}</td><td colspan="4"></td><td>${v(s.avance)}</td><td>${v(s.frais_service)}</td><td></td></tr>`).join('');
  const z = $('#impression'); z.className = 'f-a4l';
  z.innerHTML = `<div class="pf-imp"><h2>${esc((D().agence && D().agence.nom) || S.session.agence_nom || '')} · Portefeuille de ${esc(r.collecteur_nom)}</h2>
    <div class="pf-ent">Édité le ${dateFr(r.genere_le)} · cartes ${E}, ${PR}${f.retard ? ', en retard seulement' : ''} · tri : ${TRI} · <b>Lot ${r.lot} sur ${r.nb_lots}</b> (${r.nb_total} carte(s) au total)</div>
    <table class="perf pf-tab"><thead><tr>${ent.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${corps}${st}
    <tr class="perf-total"><td colspan="6">Total du lot : ${r.totaux.nb} carte(s)</td><td>${fmt(r.totaux.cotise)}</td><td colspan="4"></td><td>${v(r.totaux.avance)}</td><td>${v(r.totaux.frais_service)}</td><td></td></tr></tbody></table>
    <div class="pf-pied">Avance = montant avant frais de service, avances d'avant la migration comprises ; les remboursements ne sont pas retranchés. Totaux du lot ${r.lot} sur ${r.nb_lots}.</div></div>`;
  let sp = $('#style-page'); if (!sp) { sp = document.createElement('style'); sp.id = 'style-page'; document.head.appendChild(sp); }
  sp.textContent = '@page { size: A4 landscape; margin: 8mm; }';
  setTimeout(() => window.print(), 80);
}

VUES.client = (p) => {
  const c = client(p.id);
  if (!c) { afficher('<div class="alerte">Client introuvable sur ce téléphone. Synchronisez.</div>'); return; }
  titre(`${c.nom} ${c.prenom || ''}`);
  const d = D();
  const peutCreer = role() !== 'COLLECTEUR' || (d.agence && d.agence.collecteur_cree_clients);
  const ks = cartesDuClient(c.id);
  const blocs = ks.map((k) => {
    const cc = carteCourante(k); const st = cc.etat; const fdBrut = fraisDus(c, k); const fdE = fdBrut && fdBrut.compte === 'ESPECES' ? fdBrut : null; const carnetAcompte = fdE && fdE.type === 'FRAIS_CARNET'; const fd = fdE && !carnetAcompte ? fdE : null;
    const pct = Math.min(100, Math.round(100 * (st.cotise_tontine + st.cotise_epargne) / Math.max(1, st.total_tontine + st.total_epargne)));
    return `<div class="carte">
      <div class="ligne"><b>${esc(k.libelle)}</b><span class="badge">${cc.nouvelle ? 'Nouvelle carte' : 'Carte ' + esc(k.id)}</span></div>
      <div class="doux">Carnet ${esc(k.carnet_id)} (n° ${esc(k.carnet_numero)} du contrat) · carte n° ${esc(cc.carte.numero)} · du ${dateFr(cc.carte.date_debut)} au ${dateFr(st.date_fin)}</div>
      <div class="doux">Mise : ${fmt(k.mise_tontine)}${k.mise_epargne ? ' + épargne ' + fmt(k.mise_epargne) : ''} ${k.pas_jours >= 28 ? 'par mois' : k.pas_jours > 1 ? 'par semaine' : 'par jour'}${agnCommissionParMois(k, k, 'T') ? ' · commission : une mise par mois payé' : ''}</div>
      ${cc.nouvelle ? `<div class="alerte">La carte ${esc(k.id)} est terminée${vivante(k) ? ' (à débourser)' : ''}. Le prochain versement ouvrira la carte suivante.</div>` : ''}
      <div class="ligne" style="margin-top:6px"><span>Jours payés <b>${st.pcn}/${k.nb_echeances}</b></span><span>Cotisé <b>${fmt(st.cotise_tontine + st.cotise_epargne)}</b></span></div>
      <div class="barre-progres"><i style="width:${pct}%"></i></div>
      ${retardLib(st) ? `<div class="alerte rouge">${retardLib(st)} ${SYMB} (${st.echeances_passees} échéance(s) passée(s))</div>` : ''}
      ${fd ? `<div class="alerte">Frais d'ouverture non payés : ${fmt(fd.montant)} ${SYMB}. À encaisser avant la cotisation.</div>` : ''}
      ${carnetAcompte ? `<div class="alerte">Carnet non soldé : reste ${fmt(fdE.montant)} ${SYMB}. Un versement plus petit reste en acompte (la mise n'est pas comptée).</div>` : ''}
      ${fdBrut && !fdE ? `<div class="doux">${fdBrut.type === 'FRAIS_OUVERTURE' ? 'Frais d\'ouverture' : 'Frais de carnet'} (${fmt(fdBrut.montant)} ${SYMB}) : pris sur le compte ${cpt(fdBrut.compte)} au prochain versement.</div>` : ''}
      <div class="ligne doux"><span>Tontine cotisée sur la carte</span><span>${fmt(st.solde_tontine)} ${SYMB}</span></div>
      ${st.dette_tontine ? `<div class="alerte rouge">Reste à devoir sur cette carte : ${fmt(st.dette_tontine)} ${SYMB}</div>` : ''}
      ${(() => { const sf = souffranceCarte(k, st); return sf.montant ? `<div class="alerte ${sf.en ? 'rouge' : ''}">Reste à devoir de l'avance : ${fmt(sf.montant)} ${SYMB}${sf.en ? ' · en souffrance depuis ' + sf.jours + ' jour(s)' : ''}</div>` : ''; })()}
      ${k.frais_liste && soldeEpargneLocal(c) < 0 ? `<div class="alerte rouge">Dette de frais sur le compte épargne : ${fmt(-soldeEpargneLocal(c))} ${SYMB} (non prélevée sur les versements)</div>` : ''}
      <div class="liste-boutons">
        ${fd ? `<button class="btn" data-frais="${k.id}" data-type="${fd.type}" data-m="${fd.montant}">Encaisser les frais</button>` : `<button class="btn" data-enc="${k.id}">Encaisser</button>`}
        <details class="plus"><summary>Plus d'actions</summary><div class="liste-boutons">
        <button class="btn second" data-rel="${k.id}">Relevé</button>
        ${k.frais_liste && soldeEpargneLocal(c) < 0 && navigator.onLine ? `<button class="btn second" data-rfr="${k.id}" data-dt="${-soldeEpargneLocal(c)}">Régler la dette de frais</button>` : ''}
        ${(d.agence.retrait_tontine_actif) && vivante(k) && navigator.onLine && estRole('CAISSIER', 'CHEF', 'ADMIN') && st.a_debourser > 0 ? `<button class="btn second" data-rtp="${k.id}" data-max="${st.a_debourser}">Retrait partiel</button>` : ''}
        ${Number(k.avances) > 0 && vivante(k) && navigator.onLine && estRole('CAISSIER', 'CHEF', 'ADMIN') ? `<button class="btn second" data-rba="${k.id}" data-av="${k.avances}">Rembourser l'avance par l'épargne</button>` : ''}
        ${(d.agence.credit || {}).actif && vivante(k) && navigator.onLine && !(d.credits || []).some((x) => x.carte_id === k.id) ? `<button class="btn second" data-cred="${k.id}">Crédit sur carte</button>` : ''}
        ${((d.agence.deboursement || {}).flux === 'DEMANDE' ? vivante(k) : estRole('CAISSIER', 'CHEF', 'ADMIN') && (st.terminee || cc.nouvelle || estRole('CHEF', 'ADMIN')) && vivante(k)) ? `<button class="btn second" data-deb="${k.id}">${(d.agence.deboursement || {}).flux === 'DEMANDE' ? 'Demander un déboursement' : 'Débourser'}</button>` : ''}
        </div></details>
      </div></div>`;
  }).join('');
  afficher(`
    <div class="carte"><div class="ligne"><div><b>${esc(c.nom)} ${esc(c.prenom || '')}</b><div class="doux">${esc(c.id)} · ${esc(c.telephone || 'pas de téléphone')}</div>
    <div class="doux">${esc(c.adresse || '')}</div></div>
    ${peutCreer ? '<button class="btn second" id="modif">Modifier</button>' : ''}${peutCreer && (d.agence.adogbe || {}).actif && navigator.onLine ? '<button class="btn second" id="bqsouscrire">Souscrire un bouquet</button>' : ''}</div>
    ${(d.agence.pret || {}).actif && navigator.onLine ? `<button class="btn second plein" data-pret="${c.id}">Demander un prêt</button>` : ''}
    ${(d.prets || []).filter((x) => x.client_id === c.id).map((x) => `<div class="carte"><div class="ligne"><b>Prêt ${esc(x.id)}</b><span class="badge">${esc(LIB_PRET[x.statut] || x.statut)}</span></div><div class="doux">${fmt(x.montant)} ${SYMB} · ${x.duree_mois} mois · reste dû ${fmt(x.reste_du)} ${SYMB}</div>${x.retard ? `<div class="alerte rouge">Retard : ${fmt(x.retard)} ${SYMB}</div>` : ''}<button class="btn second" data-vp="1">Voir les prêts</button></div>`).join('')}
    ${(d.credits || []).filter((x) => x.client_id === c.id).map((x) => `<div class="carte"><div class="ligne"><b>Crédit ${esc(x.carte_id)}</b><span class="badge">${esc(LIB_CREDIT[x.statut] || x.statut)}</span></div><div class="doux">${fmt(x.montant)} ${SYMB} + frais ${fmt(x.frais)} = ${fmt(x.du)} ${SYMB} · reste ${fmt(x.reste)} ${SYMB}</div>${x.retard ? `<div class="alerte rouge">Retard : ${fmt(x.retard)} ${SYMB}</div>` : ''}<button class="btn second" data-vc="1">Voir les crédits</button></div>`).join('')}
    ${c.kyc ? `<div class="carte"><div class="ligne"><b>Dossier KYC</b><span class="badge ${c.kyc.niveau === 'INCOMPLET' ? 'rouge' : ''}">${{ INCOMPLET: 'Incomplet', STANDARD: 'Standard', RENFORCE: 'Renforcé' }[c.kyc.niveau]}</span></div>${c.kyc.manques.length ? `<div class="doux">À compléter : ${c.kyc.manques.map(esc).join(', ')}</div>` : ''}${c.kyc.expire === 'BIENTOT' ? `<div class="alerte">La pièce expire le ${dateFr(c.piece_expire)}</div>` : ''}</div>` : ''}
    ${navigator.onLine ? '<button class="btn second plein" id="relc">Relevé certifié</button> <button class="btn second plein" id="cptc">Comptes du client</button>' : ''}${navigator.onLine && d.agence.retrait_groupe && !estRole('COLLECTEUR') ? ' <button class="btn second plein" id="rgc">Retirer plusieurs cartes</button>' : ''}
    <div class="doux">Frais d'ouverture : ${c.frais_ouverture_paye ? 'payés' : c.frais_ouverture_exempt ? 'non dus (client antérieur)' : 'non payés'}</div>
    ${(() => { const se = soldeEpargneLocal(c); return `<div class="ligne"><span>Compte épargne</span><b>${fmt(se)} ${SYMB}</b></div>${se < 0 ? `<div class="alerte rouge">Reste à devoir sur l'épargne : ${fmt(-se)} ${SYMB}</div>` : ''}`; })()}</div>
    ${blocs || '<p class="doux">Aucune carte active.</p>'}
    ${cfgPhotos().actif ? `<div class="carte"><b>Photos</b>
      <div class="ligne"><span>Photo du client : ${c.photo ? 'oui' : 'non'}</span>${c.photo ? '<button class="btn second" data-voir="CLIENT">Voir</button>' : ''}</div>
      <div class="ligne"><span>Pièce d'identité : ${c.piece ? 'oui' : 'non'}</span>${c.piece ? '<button class="btn second" data-voir="PIECE">Voir</button>' : ''}</div>
      ${S.photos.some((x) => x.cle === c.id) ? '<div class="alerte">Photo en attente d\'envoi pour ce client.</div>' : ''}
      ${champPhoto('cli', c.photo ? 'Remplacer la photo du client' : 'Ajouter la photo du client', false)}${champPhoto('piece', c.piece ? 'Remplacer la pièce d\'identité' : 'Ajouter la pièce d\'identité', false)}
      <button class="btn second plein" id="phok">Envoyer les photos</button><div id="phvue"></div></div>` : ''}
    ${peutCreer ? '<button class="btn second plein" id="ouvrir">+ Ouvrir une carte</button>' : ''}
    ${d.agence && d.agence.retrait_actif && estRole('CAISSIER', 'CHEF', 'ADMIN') && navigator.onLine ? '<button class="btn second plein" id="retrait">Retrait d\'épargne</button>' : ''}
    ${navigator.onLine && estRole('ADMIN', 'CHEF', 'COLLECTEUR') ? '<button class="btn second plein" id="score">Score du client</button><div id="scoreres"></div>' : ''}
    ${d.agence && d.agence.espace_client_actif && navigator.onLine ? '<button class="btn second plein" id="espace">QR espace client</button><button class="btn second plein" id="abo">Abonnement du client</button>' : ''}
    ${d.agence && d.agence.gps_enregistrement_clients ? `<button class="btn second plein" id="gps">${c.lat !== null && c.lat !== undefined ? 'Mettre à jour la position du client' : 'Enregistrer la position du client'}</button>` : ''}
    ${navigator.onLine ? '<button class="btn second plein" id="historique">Toutes les cartes (historique)</button><button class="btn second plein" id="chg">Ce que le client a payé (cette année)</button><div id="chgres"></div>' : ''}`);
  surClic('[data-enc]', (el) => aller('encaisser', { carte: el.dataset.enc }));
  surClic('[data-frais]', (el) => action(el, async () => {
    const k = d.cartes.find((x) => x.id === el.dataset.frais);
    const m = Number(el.dataset.m);
    if (!confirm(`Encaisser ${fmt(m)} ${SYMB} de ${el.dataset.type === 'FRAIS_OUVERTURE' ? 'frais d\'ouverture' : 'frais de carnet'} ?`)) return;
    const g = await creerOperation(el.dataset.type, c, { carte: k, cle: k.id }, m, null);
    aller('recu', { guid: g, imprimer: true });
  }));
  surClic('[data-cred]', (el) => aller('credit_demande', { carte: el.dataset.cred }));
  surClic('[data-pret]', (el) => aller('pret_demande', { client: el.dataset.pret }));
  surClic('[data-vp]', () => aller('prets'));
  surClic('#bqsouscrire', (b) => action(b, async () => { await souscrireBouquet(c); }));
  surClic('[data-rel]', (el) => enLigneRequis() && aller('releve', { carte: el.dataset.rel }));
  surClic('[data-deb]', (el) => enLigneRequis() && aller('debourser', { carte: el.dataset.deb }));
  surClic('[data-rtp]', (el) => action(el, async () => {
    const m = Math.floor(Number(prompt(`Montant à retirer du compte tontine de la carte (net cotisé : ${fmt(el.dataset.max)} ${SYMB}) :`) || 0));
    if (!(m > 0)) return;
    const r = await apiOk('retrait_tontine_enregistrer', { guid: uuid(), carte_id: el.dataset.rtp, montant: m });
    toast(r.message, 5000);
  }));
  surClic('[data-rfr]', (el) => action(el, async () => {
    const m = Math.floor(Number(prompt(`Montant reçu en espèces pour la dette de frais (dette : ${fmt(el.dataset.dt)} ${SYMB}) :`, el.dataset.dt) || 0));
    if (!(m > 0)) return;
    await apiOk('frais_regler', { guid: uuid(), client_id: c.id, carte_id: el.dataset.rfr, montant: m, compte: 'EPARGNE' });
    await synchroniser(true); toast('Dette réglée : ' + fmt(m) + ' ' + SYMB + ''); rafraichir();
  }));
  surClic('[data-rba]', (el) => action(el, async () => {
    const m = Math.floor(Number(prompt(`Montant de l'avance à rembourser avec l'épargne du client (avance restante : ${fmt(el.dataset.av)} ${SYMB} ; frais selon l'agence) :`, el.dataset.av) || 0));
    if (!(m > 0)) return;
    const r = await apiOk('remb_avance_demander', { guid: uuid(), carte_id: el.dataset.rba, montant: m });
    toast(r.message, 5000);
  }));
  if (cfgPhotos().actif) {
    PH.tmp = {}; brancherPhotos();
    surClic('#phok', (b) => action(b, async () => {
      if (!enLigneRequis()) return;
      const n = await enregistrerPhotosChoisies([['cli', 'CLIENT', c.id], ['piece', 'PIECE', c.id]]);
      if (!n) throw new Error('Choisissez d\'abord une photo');
      await synchroniser(true); toast('Photo envoyée'); rafraichir();
    }));
    surClic('[data-voir]', (b) => action(b, async () => {
      if (!enLigneRequis()) return;
      const r = await apiOk('photo_lire', { objet: b.dataset.voir, cle: c.id });
      $('#phvue').innerHTML = r.data ? `<img src="${r.data}" alt="" style="max-width:100%;margin-top:8px;border-radius:8px">` : '<div class="doux">Aucune photo</div>';
    }));
  }
  surClic('#modif', () => enLigneRequis() && aller('client_form', { id: c.id }));
  surClic('[data-vc]', () => aller('credits'));
  surClic('#relc', () => aller('releve_certifie', { client: c.id }));
  surClic('#cptc', () => aller('comptes_client', { client: c.id }));
  surClic('#rgc', () => aller('retrait_groupe', { client: c.id }));
  surClic('#ouvrir', () => enLigneRequis() && aller('carte_form', { client: c.id }));
  surClic('#historique', () => aller('historique', { client: c.id }));
  surClic('#espace', () => aller('espace_qr', { client: c.id }));
  surClic('#abo', () => aller('abonnements', { client: c.id }));
  surClic('#retrait', () => aller('retrait', { client: c.id }));
  surClic('#score', (b) => action(b, async () => {
    const r = await apiOk('score_client', { client_id: c.id });
    $('#scoreres').innerHTML = r.score === null ? `<div class="carte"><b>Score</b><div class="doux">${esc(r.message)}</div></div>`
      : `<div class="carte"><div class="ligne"><b>Score du client</b><span class="gros">${r.score}/100 · ${r.niveau}</span></div>
        <table>${r.detail.map((x) => `<tr><td>${esc(x.libelle)}</td><td class="n">${x.points > 0 ? '+' : ''}${x.points}</td></tr>`).join('')}</table>
        <p class="doux">Information pour le suivi : le score ne bloque aucune opération.</p></div>`;
  }));
  surClic('#gps', (b) => action(b, async () => {
    if (!enLigneRequis()) return;
    toast('Recherche de la position…');
    const pos = await positionActuelle();
    await apiOk('client_position', { client_id: c.id, lat: pos.lat, lon: pos.lon });
    c.lat = pos.lat; c.lon = pos.lon; await sauver('donnees');
    toast('Position du client enregistrée'); rafraichir();
  }));
  surClic('#chg', (b) => action(b, async () => {
    const per = agnPeriode('ANNEE', aujourdhui());
    const r = await apiArchive('client_suivi', { client_id: c.id, du: per.du, au: per.au }, '#chgres');
    const ch = r.natures.filter((n) => n.sens === 'PRODUIT'), pr = r.natures.filter((n) => n.sens === 'CHARGE');
    const tab = (l) => l.map((n) => `<tr><td>${esc(n.libelle)}</td><td class="n">${fmt(n.encaisse)}</td><td class="n doux">${n.en_cours ? fmt(n.en_cours) : ''}</td></tr>`).join('');
    $('#chgres').innerHTML = `<div class="carte"><h3>Du ${dateFr(r.du)} au ${dateFr(r.au)}</h3>
      <table><tr><th>Charges du client</th><th class="n">Payé</th><th class="n">Dû</th></tr>${tab(ch) || '<tr><td class="doux">Aucune</td></tr>'}</table>
      ${pr.length ? `<table><tr><th>Produits du client</th><th class="n">Reçu</th><th class="n">À recevoir</th></tr>${tab(pr)}</table>` : ''}
      <p class="doux">« Dû » : frais pris sur un compte que le client doit encore rembourser, ou commission encore à prélever sur la carte en cours.</p></div>`;
  }));
};

VUES.client_form = (p) => {
  const c = p.id ? client(p.id) : {};
  titre(p.id ? 'Modifier le client' : 'Nouveau client');
  const cols = (D().utilisateurs || []).filter((u) => u.role === 'COLLECTEUR');
  afficher(`<div class="carte">
    <label>Nom</label><input id="nom" value="${esc(c.nom || '')}">
    <label>Prénom</label><input id="prenom" value="${esc(c.prenom || '')}">
    ${(() => { const t = (D().agence || {}).telephone || {}; return t.validation && (t.formats || []).length > 1 ? `<label>Pays du numéro</label><select id="pays" ${p.id && role() !== 'ADMIN' && role() !== 'CHEF' ? 'disabled' : ''}>${t.formats.map((f) => `<option value="${esc(f.code)}"${(c.pays_tel || t.code) === f.code ? ' selected' : ''}>${esc(f.nom)} (+${esc(f.pays)})</option>`).join('')}</select>` : ''; })()}
    <label>Téléphone <span class="doux" id="telregle">${(() => { const t = cfgTelPays(c.pays_tel); return t && t.validation ? `(${t.longueur} chiffres${t.prefixe ? ' commençant par ' + t.prefixe.split(',').join(' ou ') : ''}${t.obligatoire ? ', obligatoire' : ''})` : ''; })()}</span></label><input id="tel" inputmode="tel" value="${esc(c.telephone || '')}">
    <label>Adresse</label><input id="adr" value="${esc(c.adresse || '')}">
    <label>Jours de passage <span class="doux">(aucun coché = tous les jours)</span></label>
    <div class="choix">${[['1', 'Lun'], ['2', 'Mar'], ['3', 'Mer'], ['4', 'Jeu'], ['5', 'Ven'], ['6', 'Sam'], ['7', 'Dim']].map((j) => `<label style="display:inline-block;margin-right:8px"><input type="checkbox" class="jp" value="${j[0]}" ${String(c.jours_passage || '').split(',').includes(j[0]) ? 'checked' : ''}> ${j[1]}</label>`).join('')}</div>
    ${p.id && estRole('ADMIN', 'CHEF') ? `<label>Retrait d'épargne quand une carte est en cours <span class="doux">(valeur de l'agence copiée à la création)</span></label><select id="rcc"><option value="PERMIS" ${c.retrait_carte !== 'BLOQUE' ? 'selected' : ''}>Permis</option><option value="BLOQUE" ${c.retrait_carte === 'BLOQUE' ? 'selected' : ''}>Bloqué</option></select>
    <label>Jours payés exigés avant une avance</label><input id="mma" inputmode="numeric" value="${c.deboursement_pcn_min === null || c.deboursement_pcn_min === undefined ? '' : c.deboursement_pcn_min}">
    <label>Motif si vous changez l'une de ces deux règles</label><input id="rmo" placeholder="obligatoire en cas de changement">` : ''}
    ${role() !== 'COLLECTEUR' ? `<label>Collecteur (portefeuille)</label>${p.id && role() !== 'ADMIN' ? '<div class="doux">Seul l\'administrateur change le collecteur (écran Portefeuilles).</div>' : ''}<select id="col" ${p.id && role() !== 'ADMIN' ? 'disabled' : ''}><option value="">—</option>${cols.map((u) => `<option value="${esc(u.login)}" ${c.collecteur === u.login ? 'selected' : ''}>${esc(u.nom)} (${esc(u.code_collecteur)})</option>`).join('')}</select>` : ''}
    ${(D().agence || {}).credit && D().agence.credit.actif && role() !== 'COLLECTEUR' ? `<label>Crédit sur carte : mises minimales pour ce client <span class="doux">(vide = ${D().agence.credit.pcn_min} pour tous)</span></label><input id="cpm" inputmode="numeric" value="${c.credit_pcn_min === null || c.credit_pcn_min === undefined ? '' : c.credit_pcn_min}">` : ''}
    ${(D().agence || {}).kyc && D().agence.kyc.actif ? `<h3>Dossier KYC</h3>
    <label>Profession</label><input id="prof" value="${esc(c.profession || '')}">
    <label>Pièce d'identité : type</label><select id="pty">${['', 'CIP', 'CNI', 'PASSEPORT', 'PERMIS', 'CARTE ÉLECTEUR'].map((t) => `<option${(c.piece_type || '') === t ? ' selected' : ''}>${t}</option>`).join('')}</select>
    <label>Numéro de la pièce</label><input id="pnu" value="${esc(c.piece_numero || '')}">
    <label>Date d'expiration de la pièce</label><input id="pex" type="date" value="${esc(c.piece_expire || '')}">
    <label>Personne à contacter : nom</label><input id="cno" value="${esc(c.contact_nom || '')}">
    <label>Personne à contacter : téléphone</label><input id="cte" inputmode="tel" value="${esc(c.contact_tel || '')}">
    <label>Seconde pièce (dossier renforcé) : type et numéro</label><div class="grille"><input id="p2t" value="${esc(c.piece2_type || '')}" placeholder="type"><input id="p2n" value="${esc(c.piece2_numero || '')}" placeholder="numéro"></div>` : ''}
    ${cfgPhotos().actif ? champPhoto('cli', 'Photo du client', cfgPhotos().client_obligatoire && !c.photo) + champPhoto('piece', 'Photo de la pièce d\'identité', cfgPhotos().piece_obligatoire && !c.piece) : ''}
    ${p.id && role() === 'ADMIN' ? `<label>Frais et pénalité dont ce client est exonéré <span class="doux">(codes séparés par des virgules, ex. DOSSIER,OUVERTURE,PENALITE)</span></label><input id="fex" value="${esc((c.frais_exoneres || []).join(','))}">` : ''}
    <button class="btn plein" id="ok">Enregistrer</button></div>`);
  PH.tmp = {}; brancherPhotos();
  surClic('#ok', (b) => action(b, async () => {
    const cp = cfgPhotos();
    if (cp.actif && cp.client_obligatoire && !c.photo && !PH.tmp.cli) throw new Error('La photo du client est obligatoire');
    if (cp.actif && cp.piece_obligatoire && !c.piece && !PH.tmp.piece) throw new Error('La photo de la pièce d\'identité est obligatoire');
    const paysSaisi = telAutoPays($('#tel').value, $('#pays') ? $('#pays').value : undefined);
    if ($('#pays') && paysSaisi) $('#pays').value = paysSaisi;
    const tel = numeroConfirme($('#tel').value, paysSaisi);
    const r = await apiOk('client_enregistrer', { client: { id: p.id, nom: $('#nom').value, prenom: $('#prenom').value, telephone: tel, ...($('#pays') ? { pays_tel: paysSaisi } : {}), adresse: $('#adr').value,
      jours_passage: [...document.querySelectorAll('.jp:checked')].map((x) => x.value).join(','),
      collecteur: $('#col') ? $('#col').value : '',
      ...($('#cpm') ? { credit_pcn_min: $('#cpm').value } : {}),
      ...($('#prof') ? { profession: $('#prof').value, piece_type: $('#pty').value, piece_numero: $('#pnu').value, piece_expire: $('#pex').value, contact_nom: $('#cno').value, contact_tel: $('#cte').value, piece2_type: $('#p2t').value, piece2_numero: $('#p2n').value } : {}) } });
    await enregistrerPhotosChoisies([['cli', 'CLIENT', r.id], ['piece', 'PIECE', r.id]]);
    if ($('#rcc')) {
      const ch = {}; const cc0 = c || {};
      if ($('#rcc').value !== (cc0.retrait_carte || 'PERMIS')) ch.retrait_carte = $('#rcc').value;
      if ($('#mma').value !== '' && Number($('#mma').value) !== Number(cc0.deboursement_pcn_min)) ch.deboursement_pcn_min = Number($('#mma').value);
      if (Object.keys(ch).length) await apiOk('client_regles', Object.assign({ client_id: r.id, motif: $('#rmo').value }, ch));
    }
    if ($('#fex') && $('#fex').value.trim().toUpperCase().replace(/\s+/g, '') !== (c.frais_exoneres || []).join(',')) await apiOk('client_exonerer', { client_id: r.id, codes: $('#fex').value.trim().toUpperCase() });
    await synchroniser(true);
    toast('Client enregistré');
    if (r.doublons && r.doublons.length) toast('Attention : ce numéro est déjà utilisé par ' + r.doublons.map((d) => d.nom).slice(0, 3).join(', '), 7000);
    aller('client', { id: r.id }, true);
  }));
};

VUES.carte_form = (p) => {
  const c = client(p.client);
  titre('Ouvrir une carte');
  // v5.4 : produit, puis cycle (1 mois = 31 jours d'échéances) parmi ceux que cet utilisateur peut ouvrir
  const conds = (D().conditions || []).filter((x) => (x.cycles || [1]).length);
  if (!conds.length) { afficher('<div class="carte"><div class="alerte rouge">Aucun produit n\'est autorisé pour votre profil.</div></div>'); return; }
  const nomProduit = (x) => ((x.cycles || [1]).length > 1 || (x.cycles || [1])[0] > 1 ? String(x.libelle).replace(/\s*31 jours\s*$/i, '') : x.libelle);
  const condN = (x, n) => (n > 1 ? Object.assign({}, x, { nb_echeances: Number(x.nb_echeances) * n, prelev_tontine: Number(x.prelev_tontine) * n, prelev_epargne: Number(x.prelev_epargne) * n }) : x);
  afficher(`<div class="carte"><div class="doux">${esc(c.nom)} ${esc(c.prenom || '')}</div>
    <label>Produit</label><select id="cond">${conds.map((x) => `<option value="${esc(x.code)}">${esc(nomProduit(x))}</option>`).join('')}</select>
    <div id="bcyc"><label>Cycle</label><select id="cyc"></select></div>
    <div id="infos" class="doux"></div>
    <label>Mise tontine par jour</label><input id="mt" inputmode="numeric" class="montant">
    <div id="blocE"><label>Mise épargne par jour</label><input id="me" inputmode="numeric" class="montant"></div>
    <label>Date de début</label><input id="deb" type="date" value="${aujourdhui()}">
    <div id="apercu" class="alerte verte" hidden></div>
    <button class="btn plein" id="ok">Ouvrir la carte</button></div>`);
  const majCycles = () => {
    const base = conds.find((y) => y.code === $('#cond').value) || {}, l = base.cycles || [1];
    $('#cyc').innerHTML = l.map((n) => `<option value="${n}">${n === 1 ? '1 mois' : n + ' mois'} · ${Number(base.nb_echeances) * n} jours</option>`).join('');
    $('#bcyc').hidden = l.length < 2;
  };
  const maj = () => {
    const base = conds.find((y) => y.code === $('#cond').value) || {};
    const x = condN(base, Number($('#cyc').value) || 1);
    const ep = x.type_produit === 'EPARGNE_TONTINE';
    $('#blocE').hidden = !ep;
    $('#infos').textContent = `${x.nb_echeances} échéances · ${x.prelev_tontine} mise(s) de commission${ep ? ' + ' + x.prelev_epargne + ' sur l\'épargne' : ''}${agnCommissionParMois({ commission_rythme: (D().agence || {}).commission_rythme }, x, 'T') ? ', une par mois de 31 échéances' : ''} · tontine ${x.mise_min_tontine}–${x.mise_max_tontine}${ep ? ` · épargne ${x.mise_min_epargne}–${x.mise_max_epargne}` : ''} · frais : ${String(x.regime_frais).toLowerCase()} ${x.montant_frais || ''}`;
    const mt = Number($('#mt').value) || 0, me = ep ? Number($('#me').value) || 0 : 0;
    if (mt && $('#deb').value) {
      const ech = agnEcheancier($('#deb').value, Number(x.nb_echeances), x.jours_exclus, x.dates_exclues);
      $('#apercu').hidden = false;
      $('#apercu').textContent = `Fin le ${dateFr(ech[ech.length - 1])}. Carte pleine : ${fmt(ech.length * (mt + me))} ${SYMB} ; à débourser : ${fmt(mt * (ech.length - x.prelev_tontine))} ${SYMB} (commission ${fmt(mt * x.prelev_tontine + me * (x.prelev_epargne || 0))}).`;
    }
  };
  $('#cond').addEventListener('input', () => { majCycles(); maj(); });
  ['#cyc', '#mt', '#me', '#deb'].forEach((s) => $(s).addEventListener('input', maj));
  majCycles(); maj();
  surClic('#ok', (b) => action(b, async () => {
    const r = await apiOk('carte_ouvrir', { client_id: c.id, condition_code: $('#cond').value, cycle_mois: Number($('#cyc').value) || 1, mise_tontine: Number($('#mt').value), mise_epargne: Number($('#me').value) || 0, date_debut: $('#deb').value });
    await synchroniser(true);
    toast(`Carte ${r.carte_id} ouverte, fin le ${dateFr(r.date_fin)}` + (r.a_valider ? ' · EN ATTENTE DE VALIDATION' : '') + (r.avertissement_kyc ? ' · ' + r.avertissement_kyc : ''), r.avertissement_kyc || r.a_valider ? 8000 : 3000);
    aller('client', { id: c.id }, true);
  }));
};

/* ---------- Encaisser ---------- */
VUES.encaisser = (p) => {
  const k = D().cartes.find((x) => x.id === p.carte);
  const c = client(k.client_id);
  const cc = carteCourante(k); const st = cc.etat;
  const parJour = Number(k.mise_tontine) + Number(k.mise_epargne);
  titre('Encaisser');
  const fd = fraisDus(c, cc.carte);
  const FL = lignesFraisLocales(c, cc.carte);
  const acompteCarnet = fd && fd.compte === 'ESPECES' && fd.type === 'FRAIS_CARNET';
  const fraisEspeces = fd && fd.compte === 'ESPECES' && !acompteCarnet;
  let confirme = false;
  const soldeE = soldeEpargneLocal(c);
  const dette = st.dette_tontine + Math.max(0, -soldeE);
  afficher(`<div class="carte"><b>${esc(c.nom)} ${esc(c.prenom || '')}</b>
    <div class="doux">${esc(k.libelle)} · ${cc.nouvelle ? 'nouvelle carte (créée à la synchronisation)' : 'carte ' + esc(k.id)} · jours payés ${st.pcn}/${k.nb_echeances}</div>
    ${k.suspendue ? '<div class="alerte orange">Carte suspendue : une demande de clôture ou de retrait anticipé est en cours. Un versement saisi ici sera mis en anomalie, à régulariser par le chef.</div>' : ''}
    <div class="doux">Reste à cotiser : ${fmt(st.reste_tontine + st.reste_epargne)} ${SYMB}${retardLib(st) ? ` · ${retardLib(st).toLowerCase()} ${SYMB}` : ''}</div>
    ${dette ? `<div class="alerte rouge">Le client doit ${fmt(dette)} ${SYMB} : ${D().agence.dette_prioritaire !== false ? 'ce versement rembourse d\'abord la dette.' : 'la dette sera retenue au déboursement.'}</div>` : ''}
    ${FL ? infoFraisHtml(FL) : ''}
    ${fraisEspeces ? `<div class="alerte rouge">Frais non payés : encaissez d'abord les frais en espèces.</div>` : ''}
    ${acompteCarnet ? `<div class="alerte">Carnet non soldé : reste ${fmt(fd.montant)} ${SYMB}. Le versement solde d'abord le carnet ; s'il est plus petit, il reste en acompte et la mise n'est pas comptée.</div>` : ''}
    ${fd && !fraisEspeces && !acompteCarnet ? `<div class="alerte">${fd.type === 'FRAIS_OUVERTURE' ? 'Frais d\'ouverture' : 'Frais de carnet'} de ${fmt(fd.montant)} ${SYMB} pris sur le compte ${cpt(fd.compte)} avec ce versement.</div>` : ''}
    <label for="m">Montant reçu (F)</label><input id="m" class="montant" inputmode="numeric" value="${parJour}">
    ${D().agence.mobile_money_actif && !acompteCarnet ? `<label for="moy">Mode de paiement</label><select id="moy"><option value="ESPECES">Espèces</option>${(D().agence.mobile_money_operateurs || []).map((o) => `<option>${esc(o)}</option>`).join('')}</select>
    <div id="zref" style="display:none"><label for="ref">Référence de la transaction${D().agence.mobile_money_reference_obligatoire ? '' : ' (facultatif)'}</label><input id="ref" autocapitalize="characters"></div>` : ''}
    <div class="choix">${[1, 2, 3, 5, 7].map((j) => `<button data-j="${j}">${j} jour${j > 1 ? 's' : ''}</button>`).join('')}${st.retard ? `<button data-r="1">Retard ${fmt(st.retard)}</button>` : ''}</div>
    <div id="rep" class="alerte verte"></div>
    <div id="rpt" class="carte" hidden><b>Nouvelle carte</b>
      <div id="rmises"><label for="rmt">Mise tontine par jour</label><input id="rmt" inputmode="numeric" class="montant" style="font-size:20px" value="${Number(k.mise_tontine)}">
      ${Number(k.mise_epargne) ? `<label for="rme">Mise épargne par jour</label><input id="rme" inputmode="numeric" class="montant" style="font-size:20px" value="${Number(k.mise_epargne)}">` : ''}
      <div class="doux" style="margin-top:6px">Ouverture : ${dateFr(aujourdhui())} (non modifiable)</div></div>
      <div id="rtxt" class="alerte verte"></div></div>
    ${st.retard ? '<div class="doux">Le retard de tontine est payé en premier.</div>' : ''}
    <button class="btn plein" id="ok" ${fraisEspeces ? 'disabled' : ''}>Valider et imprimer le reçu</button></div>`);
  const calcAncien = (mm) => agnPreparerCotisation({ montant: mm, miseT: k.mise_tontine, miseE: k.mise_epargne, resteT: st.reste_tontine, resteE: st.reste_epargne,
    soldeT: st.solde_tontine, soldeE, frais: fd && !fraisEspeces && !acompteCarnet ? { montant: fd.montant, compte: fd.compte } : null, dettePrioritaire: D().agence.dette_prioritaire !== false, prioriteTontine: D().agence.priorite_tontine !== false ? Math.max((st.retard || 0) - (Number(k.mise_tontine) || 0), Number(k.avances) || 0, 0) : 0 });
  // v5.10 : les frais exigibles sont pris en premier ; les dettes de frais déjà inscrites ne sont pas prélevées sur le versement (R-042 B)
  const calc = (mm) => {
    if (!FL) return calcAncien(mm);
    const pf = agnFraisPrelever(FL.lignes, mm);
    const exE = Math.min(FL.dette_e, Math.max(0, -soldeE)), exT = Math.min(FL.dette_t, Math.max(0, -st.solde_tontine));
    const r0 = agnPreparerCotisation({ montant: pf.reste, miseT: k.mise_tontine, miseE: k.mise_epargne, resteT: st.reste_tontine, resteE: st.reste_epargne,
      soldeT: st.solde_tontine + exT, soldeE: soldeE + exE, frais: null, dettePrioritaire: D().agence.dette_prioritaire !== false,
      prioriteTontine: D().agence.priorite_tontine !== false ? Math.max((st.retard || 0) - (Number(k.mise_tontine) || 0), Number(k.avances) || 0, 0) : 0 });
    r0.pf = pf; return r0;
  };
  const modeEx = (D().agence || {}).excedent_mode || 'BLOCAGE';
  // v5.9.3 (R-048) : carte suivante déjà ouverte du même contrat ?
  const suivanteK = cc.nouvelle ? null : cartesDuClient(c.id).find((x) => x.contrat_id === k.contrat_id && x.id !== k.id && vivante(x) && !etatLocal(x).terminee);
  const nbCartesCarnet = cartesDuClient(c.id).filter((x) => x.carnet_id === k.carnet_id).length;
  const carnetPlein = Number(k.carnet_nb_cartes) > 0 && nbCartesCarnet >= Number(k.carnet_nb_cartes);
  const nouvelleCarte = (surplus) => {
    const nT = Math.floor(Number(($('#rmt') || {}).value) || k.mise_tontine), nE = $('#rme') ? Math.floor(Number($('#rme').value) || 0) : Number(k.mise_epargne);
    const v = Object.assign({}, k, { date_debut: aujourdhui(), etat: { cotise_tontine: 0, cotise_epargne: 0, rembourse_tontine: 0, frais_tontine: 0 }, numero: Number(k.numero) + 1, mise_tontine: nT, mise_epargne: nE });
    const cle = 'V-' + k.contrat_id, e2 = etatLocal(v, cle);
    const r2 = agnPreparerCotisation({ montant: surplus, miseT: nT, miseE: nE, resteT: e2.reste_tontine, resteE: e2.reste_epargne, soldeT: 0, soldeE, frais: null, dettePrioritaire: false, prioriteTontine: 0 });
    return { v, cle, nT, nE, r2, jours: Math.floor(surplus / ((nT + nE) || 1)) };
  };
  const maj = () => {
    const m = Math.floor(Number($('#m').value) || 0);
    if ($('#rpt')) $('#rpt').hidden = true;
    if ($('#ok') && !confirme) $('#ok').textContent = 'Valider et imprimer le reçu';
    let r = calc(m);
    r.frais_type = fd ? fd.type : '';
    const e = $('#rep');
    if (!(m > 0)) { e.className = 'alerte rouge'; e.textContent = 'Saisissez un montant.'; return null; }
    if (acompteCarnet && fd.montant > 0 && m <= fd.montant) {
      // R-030 : versement insuffisant pour solder le carnet → acompte, mise non comptée
      e.className = 'alerte'; e.textContent = `${fmt(m)} ${SYMB} iront en acompte carnet (reste ${fmt(fd.montant - m)} ${SYMB}). La mise n'est pas comptée.`;
      return { acompte: true, tontine: 0, epargne: 0, dette_tontine: 0, dette_epargne: 0, frais_montant: m === fd.montant ? fd.total : 0, frais_type: 'FRAIS_CARNET', frais_compte: 'ESPECES', excedent: 0 };
    }
    if (acompteCarnet && fd.montant > 0) {
      const r2 = agnPreparerCotisation({ montant: m - fd.montant, miseT: k.mise_tontine, miseE: k.mise_epargne, resteT: st.reste_tontine, resteE: st.reste_epargne,
        soldeT: st.solde_tontine, soldeE, frais: null, dettePrioritaire: D().agence.dette_prioritaire !== false, prioriteTontine: D().agence.priorite_tontine !== false ? Math.max((st.retard || 0) - (Number(k.mise_tontine) || 0), Number(k.avances) || 0, 0) : 0 });
      r2.frais_montant = fd.total; r2.frais_type = 'FRAIS_CARNET'; r2.frais_compte = 'ESPECES';
      if (r2.excedent > 0) { e.className = 'alerte rouge'; e.textContent = `Montant trop élevé : il ne reste que ${fmt(st.reste_tontine + st.reste_epargne + r2.dette_tontine + r2.dette_epargne + fd.montant)} ${SYMB} à verser (carnet compris).`; return null; }
      e.className = 'alerte verte'; e.textContent = `carnet soldé ${fmt(fd.montant)} ${SYMB} · tontine ${fmt(r2.tontine)} ${SYMB}` + (Number(k.mise_epargne) ? ` · épargne ${fmt(r2.epargne)} ${SYMB}` : '');
      return r2;
    }
    if (r.excedent > 0) {
      const resteTotal = st.reste_tontine + st.reste_epargne + r.dette_tontine + r.dette_epargne;
      const blocage = () => { $('#rpt').hidden = true; e.className = 'alerte rouge'; e.textContent = `Montant trop élevé : il ne reste que ${fmt(resteTotal)} ${SYMB} à verser.`; return null; };
      if (modeEx === 'AJUSTEMENT') {
        const rendu = r.excedent; r = calc(m - rendu); r.rendu = rendu; $('#rpt').hidden = true;
        e.className = 'alerte'; e.textContent = `Excédent de ${fmt(rendu)} ${SYMB} : rendez-le au client. Seuls ${fmt(m - rendu)} ${SYMB} sont encaissés.`;
        return r;
      }
      if (modeEx !== 'REPORT' || cc.nouvelle) return blocage();
      if (!navigator.onLine) { blocage(); e.textContent += ' Connectez-vous pour reporter le surplus sur une nouvelle carte.'; return null; }
      if (!suivanteK && carnetPlein) { blocage(); e.textContent += ' Carnet complet : le surplus ne peut pas être reporté.'; return null; }
      const surplus = r.excedent;
      $('#rpt').hidden = false; $('#rmises').hidden = !!suivanteK || (D().agence.excedent_report_mode === 'EXISTANTE');
      if (!suivanteK && D().agence.excedent_report_mode === 'EXISTANTE') return blocage();
      const nc = suivanteK ? null : nouvelleCarte(surplus);
      $('#rtxt').textContent = suivanteK ? `Surplus de ${fmt(surplus)} ${SYMB} : il sera placé sur la carte suivante ${suivanteK.id}.`
        : nc.r2.excedent > 0 ? 'Le surplus dépasse une carte entière.' : `Surplus ${fmt(surplus)} ${SYMB} → ${nc.jours} jour(s) complet(s) (${fmt(nc.jours * (nc.nT + nc.nE))} ${SYMB}) + ${fmt(surplus - nc.jours * (nc.nT + nc.nE))} ${SYMB} de mise partielle`;
      if (nc && nc.r2.excedent > 0) { e.className = 'alerte rouge'; e.textContent = 'Montant trop élevé : le surplus dépasse une carte entière.'; return null; }
      e.className = 'alerte'; e.textContent = `Ce versement dépasse le reste de la carte (${fmt(resteTotal)} ${SYMB}). Le surplus de ${fmt(surplus)} ${SYMB} sera reporté sur ${suivanteK ? 'la carte suivante' : 'une nouvelle carte'}.`;
      $('#ok').textContent = suivanteK ? 'Confirmer : solder la carte et reporter le surplus' : 'Confirmer : solder la carte et ouvrir la nouvelle';
      r.report = { surplus, nc }; return r;
    }
    e.className = 'alerte verte';
    const morceaux = [];
    const fraisPris = r.pf ? r.pf.prises.reduce((t, x) => t + x.montant, 0) : 0;
    if (fraisPris) morceaux.push(`frais ${fmt(fraisPris)} ${SYMB}`);
    if (r.dette_tontine + r.dette_epargne) morceaux.push(`dette ${fmt(r.dette_tontine + r.dette_epargne)} ${SYMB}`);
    morceaux.push(`tontine ${fmt(r.tontine)} ${SYMB}`);
    if (Number(k.mise_epargne)) morceaux.push(`épargne ${fmt(r.epargne)} ${SYMB}`);
    const reste = r.dette_restante_tontine + r.dette_restante_epargne;
    e.textContent = morceaux.join(' · ') + (reste ? ` · reste à devoir ${fmt(reste)} ${SYMB}` : '');
    return r;
  };
  if ($('#moy')) $('#moy').addEventListener('change', () => { $('#zref').style.display = $('#moy').value === 'ESPECES' ? 'none' : 'block'; });
  ['#rmt', '#rme'].forEach((id) => { if ($(id)) $(id).addEventListener('input', () => maj()); });
  $('#m').addEventListener('input', () => { confirme = false; $('#ok').textContent = 'Valider et imprimer le reçu'; maj(); });
  const marquer = (el) => { document.querySelectorAll('.choix button').forEach((x) => x.classList.toggle('actif', x === el)); };
  surClic('[data-j]', (el) => { $('#m').value = parJour * Number(el.dataset.j); marquer(el); maj(); });
  surClic('[data-r]', (el) => { $('#m').value = st.retard; marquer(el); maj(); });
  maj();
  surClic('#ok', (b) => action(b, async () => {
    const r = maj(); if (!r) return;
    const m = Math.floor(Number($('#m').value));
    // R-031 : si l'agence l'exige, le collecteur confirme avant d'enregistrer un acompte
    if (r.acompte && D().agence.acompte_confirmation && !confirme) {
      confirme = true; $('#ok').textContent = `Confirmer l'acompte de ${fmt(m)} ${SYMB}`;
      $('#rep').className = 'alerte rouge'; $('#rep').textContent = `Versement insuffisant : ${fmt(m)} ${SYMB} iront en acompte carnet, la mise ne sera pas comptée. Confirmez pour enregistrer.`;
      return;
    }
    const pay = { moyen: $('#moy') ? $('#moy').value : 'ESPECES', reference: $('#ref') ? $('#ref').value.trim() : '' };
    if (pay.moyen !== 'ESPECES' && !pay.reference && D().agence.mobile_money_reference_obligatoire) { toast('Saisissez la référence de la transaction', 5000); return; }
    // contrôle de position (v1.9)
    const ag = D().agence;
    if (ag.gps_controle && ag.gps_controle !== 'NON') {
      let pos = null;
      try { pos = await positionActuelle(8000); } catch (e) { pos = null; }
      if (pos) {
        pay.lat = pos.lat; pay.lon = pos.lon;
        if (ag.gps_controle === 'BLOQUE' && c.lat !== null && c.lat !== undefined && agnDistance(pos.lat, pos.lon, c.lat, c.lon) > ag.gps_rayon_metres) {
          toast(`Encaissement refusé : vous êtes à ${agnDistance(pos.lat, pos.lon, c.lat, c.lon)} m du client (rayon ${ag.gps_rayon_metres} m)`, 7000); return;
        }
      } else if (ag.gps_obligatoire_encaissement && ag.gps_controle === 'BLOQUE') { toast('Activez la localisation du téléphone pour encaisser', 6000); return; }
    }
    if (r.report) {
      // v5.9.3 (R-048) : solder la carte, puis placer le surplus sur la nouvelle carte (tout ou rien côté serveur)
      const surplus = r.report.surplus, nc = r.report.nc;
      const p1 = Object.assign({}, pay, { sansSync: true }), r1 = calc(m - surplus);
      const g1 = await creerOperation('COTISATION', c, cc, m - surplus, r1, p1);
      const info2 = nc ? { carte: nc.v, cle: nc.cle, etat: etatLocal(nc.v, nc.cle), nouvelle: true, ancienne: k } : carteCourante(k);
      const parts2 = nc ? nc.r2 : agnPreparerCotisation({ montant: surplus, miseT: info2.carte.mise_tontine, miseE: info2.carte.mise_epargne, resteT: info2.etat.reste_tontine, resteE: info2.etat.reste_epargne, soldeT: 0, soldeE, frais: null, dettePrioritaire: false, prioriteTontine: 0 });
      const g2 = await creerOperation('COTISATION', c, info2, surplus, parts2, p1);
      const opsR = [g1, g2].map((gg) => S.file.find((f) => f.op.guid === gg).op);
      try {
        const rr = await apiOk('cotisation_report', { ops: opsR, mise_tontine: nc ? nc.nT : 0, mise_epargne: nc ? nc.nE : 0 });
        if (rr.donnees) { /* la synchronisation qui suit met à jour les données */ }
      } catch (err) {
        // rien n'a été enregistré : on retire les deux opérations du téléphone et on rend les numéros de reçu
        S.file = S.file.filter((f) => f.op.guid !== g1 && f.op.guid !== g2); delete S.recus[g1]; delete S.recus[g2]; S.compteur = Number(S.compteur) - 2;
        await sauver('compteur', 'file', 'recus');
        throw err;
      }
      await synchroniser(true);
      aller('recu', { guid: g1, imprimer: true, suivant: g2 }, true);
      return;
    }
    const mNet = m - (r.rendu || 0);
    const g = await creerOperation('COTISATION', c, cc, mNet, r, pay);
    aller('recu', { guid: g, imprimer: true }, true);
  }));
};

/* ---------- Reçu ---------- */
VUES.recu = (p) => {
  const r = S.recus[p.guid];
  titre('Reçu');
  if (!r) { afficher('<div class="alerte">Reçu introuvable sur ce téléphone.</div>'); return; }
  const res = S.resultats[r.guid];
  afficher(`
    ${r.statut === 'ANOMALIE' || r.statut === 'ERREUR' || r.statut === 'A_REGULARISER' || r.statut === 'REJETEE' ? `<div class="alerte rouge">${STATUT_LIBELLE[r.statut]} : ${esc(r.message || (res && res.message) || '')}</div>` : ''}
    ${r.statut === 'EN_ATTENTE' && enLigneStrict() ? '<div class="alerte rouge">Non confirmé par le serveur : impression impossible (groupe en ligne obligatoire). Vérifiez avant de ressaisir.</div><div class="liste-boutons" style="justify-content:center"><button class="btn second" id="reess">Réessayer l\'envoi</button></div>' : ''}
    ${r.statut === 'EN_ATTENTE' && !enLigneStrict() ? '<div class="alerte">Reçu PROVISOIRE : enregistré sur le téléphone, il sera envoyé au serveur dès que possible. La confirmation au client partira après la synchronisation.</div>' : ''}
    ${recuHtml(r)}
    <div class="liste-boutons" style="justify-content:center">
      ${(controleImpression() && r.imprime) || (enLigneStrict() && r.statut === 'EN_ATTENTE') ? '' : '<button class="btn" id="imp">Imprimer</button>'}
      ${r.client_tel && r.statut === 'VALIDE' ? '<button class="btn second" id="wa">WhatsApp</button>' : ''}
      ${duplicataPermis() && (!controleImpression() || r.imprime) ? '<button class="btn second" id="dup">Duplicata</button>' : ''}
      <button class="btn second" id="fin">${p.suivant ? 'Reçu suivant (surplus)' : 'Terminé'}</button>
    </div>`);
  surClic('#reess', (b) => action(b, async () => { await synchroniser(false); rafraichir(); }));
  surClic('#imp', () => imprimerRecu(r));
  surClic('#wa', () => envoyerWhatsapp(r));
  surClic('#dup', () => imprimerRecu(Object.assign({}, r, { duplicata: true })));
  surClic('#fin', () => { if (p.suivant) { aller('recu', { guid: p.suivant, imprimer: true }, true); return; } S.pile = S.pile.filter((x) => x.vue === 'accueil' || x.vue === 'clients' || x.vue === 'client'); rendre(); });
  if (p.imprimer && S.reglages.impression !== 'aucune' && !(enLigneStrict() && r.statut === 'EN_ATTENTE')) { p.imprimer = false; setTimeout(() => imprimerRecu(r), 300); }
};

VUES.recus = () => {
  titre('Reçus du jour');
  const jour = aujourdhui();
  const liste = Object.values(S.recus).filter((r) => r.login === moi().login && String(r.date).slice(0, 10) === jour).sort((a, b) => b.date.localeCompare(a.date));
  afficher(liste.length ? `<table><tr><th>Heure</th><th>Client</th><th class="n">Montant</th><th>Statut</th></tr>${liste.map((r) => `<tr data-g="${r.guid}">
    <td>${esc(String(r.date).slice(11, 16))}</td><td>${esc(r.client)}<div class="doux">${esc(TYPE_LIBELLE[r.type] || r.type)} · ${esc(r.recu)}</div></td>
    <td class="n">${fmt(r.montant)}</td><td><span class="badge ${r.statut === 'ANOMALIE' || r.statut === 'ERREUR' ? 'rouge' : r.statut === 'EN_ATTENTE' ? 'orange' : ''}">${esc(STATUT_LIBELLE[r.statut] || r.statut)}</span></td></tr>`).join('')}</table>`
    : '<p class="doux">Aucun reçu aujourd\'hui sur ce téléphone.</p>');
  surClic('tr[data-g]', (el) => aller('recu', { guid: el.dataset.g }));
  if (estRole('ADMIN', 'CHEF') && navigator.onLine) apiOk('impressions_echecs').then((x) => {   // v5.56 : impressions ratées signalées par les collecteurs
    if (!x.liste.length || !$('#vue')) return;
    $('#vue').insertAdjacentHTML('beforeend', `<div class="carte"><b>Impressions signalées comme ratées</b><table><tr><th>Date</th><th>Reçu</th><th>Collecteur</th><th>Motif</th></tr>${x.liste.slice(0, 30).map((y) => `<tr><td>${esc(y.date)}</td><td>${esc(y.recu)}</td><td>${esc(y.login)}</td><td>${esc(y.motif || 'Impression ratée')}</td></tr>`).join('')}</table></div>`);
  }).catch(() => {});
};

/** v5.57 : opérations refusées pour délai hors ligne dépassé, en attente de la décision du chef. */
VUES.regul = () => {
  titre('À régulariser');
  afficher('<p class="doux">Chargement…</p>');
  if (!navigator.onLine) { afficher('<div class="alerte">Cet écran demande une connexion Internet.</div>'); return; }
  const chef = estRole('ADMIN', 'CHEF');
  apiOk('regul_liste').then((x) => {
    if (!$('#vue')) return;
    const ligne = (y, dec) => `<tr><td>${esc(dateFr(y.date_terrain))}</td><td>${esc(y.client)}</td><td class="d">${fmt(y.montant)} ${SYMB}</td><td>${esc(y.login)}</td><td>${esc(y.motif)}${dec ? `<br><b>${esc(y.statut === 'ACCEPTEE' ? 'Acceptée' : 'Rejetée')}</b> par ${esc(y.decide_par)} : ${esc(y.motif_decision)}` : ''}</td>${!dec && chef ? `<td><button class="btn" data-ra="${esc(y.guid)}">Accepter</button> <button class="btn danger" data-rr="${esc(y.guid)}">Rejeter</button></td>` : (dec ? '' : '<td></td>')}</tr>`;
    afficher(`<div class="carte"><b>En attente de décision (${x.en_attente.length})</b>${x.en_attente.length ? `<div style="overflow:auto"><table><tr><th>Date</th><th>Client</th><th>Montant</th><th>Saisi par</th><th>Motif</th><th></th></tr>${x.en_attente.map((y) => ligne(y, false)).join('')}</table></div>` : '<p class="doux">Rien à régulariser.</p>'}</div>
      ${x.decidees.length ? `<div class="carte"><b>Dernières décisions</b><div style="overflow:auto"><table><tr><th>Date</th><th>Client</th><th>Montant</th><th>Saisi par</th><th>Décision</th></tr>${x.decidees.map((y) => ligne(y, true)).join('')}</table></div></div>` : ''}`);
    const decider = (el, decision) => action(el, async () => {
      const motif = (prompt(decision === 'ACCEPTER' ? 'Motif de l\'acceptation (obligatoire) :' : 'Motif du rejet (obligatoire) :') || '').trim();
      if (!motif) { toast('Motif obligatoire'); return; }
      await apiOk('regul_decider', { guid: el.dataset.ra || el.dataset.rr, decision, motif }); toast(decision === 'ACCEPTER' ? 'Opération acceptée' : 'Opération rejetée'); await synchroniser(true); rafraichir();
    });
    surClic('[data-ra]', (el) => decider(el, 'ACCEPTER'));
    surClic('[data-rr]', (el) => decider(el, 'REJETER'));
  }).catch((e) => { if ($('#vue')) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};

VUES.fiche = () => {
  titre('Fiche de collecte');
  const u = moi(); const jour = aujourdhui();
  const liste = Object.values(S.recus).filter((r) => r.login === u.login && String(r.date).slice(0, 10) === jour && ['COTISATION', 'ACOMPTE_CARNET', 'FRAIS_OUVERTURE', 'FRAIS_CARNET'].includes(r.type))
    .sort((a, b) => a.date.localeCompare(b.date));
  const valides = liste.filter((r) => r.statut !== 'ERREUR' && r.statut !== 'ANNULEE');
  const total = valides.reduce((s, r) => s + Number(r.montant), 0);
  const fiche = { guid: 'fiche', type: 'FICHE', date: dateHeureLocale(), recu: `${u.code_collecteur}-${jour}`, client: u.nom, montant: total, statut: 'VALIDE',
    code_collecteur: u.code_collecteur, extra: [['Opérations', String(valides.length)]].concat(valides.map((r) => [`${String(r.date).slice(11, 16)} ${r.client.slice(0, 14)}`, fmt(r.montant)])) };
  afficher(`<div class="carte"><div class="ligne"><b>${esc(u.nom)}</b><span>${dateFr(jour)}</span></div>
    <div class="gros">${fmt(total)} ${SYMB}</div><div class="doux">${valides.length} opération(s) · ${liste.length - valides.length} refusée(s) ou annulée(s)</div></div>
    <table><tr><th>Heure</th><th>Client</th><th class="n">Montant</th></tr>${liste.map((r) => `<tr><td>${esc(String(r.date).slice(11, 16))}</td><td>${esc(r.client)}<div class="doux">${esc(r.recu)} · ${esc(STATUT_LIBELLE[r.statut])}</div></td><td class="n">${fmt(r.montant)}</td></tr>`).join('')}</table>
    <button class="btn plein" id="imp">Imprimer la fiche</button>`);
  surClic('#imp', () => imprimerRecu(fiche));
};


/* ---------- Position GPS ---------- */
function positionActuelle(delai) {
  return new Promise((ok, ko) => {
    if (!navigator.geolocation) { ko(new Error('Position GPS non disponible sur cet appareil')); return; }
    navigator.geolocation.getCurrentPosition((p) => ok({ lat: Math.round(p.coords.latitude * 1e6) / 1e6, lon: Math.round(p.coords.longitude * 1e6) / 1e6 }),
      () => ko(new Error('Position refusée ou introuvable : activez la localisation')), { enableHighAccuracy: true, timeout: delai || 15000, maximumAge: 60000 });
  });
}

/* ---------- Espace client (QR code) ---------- */
function urlEspace(jeton) {
  const base = location.href.replace(/[^/]*$/, '').split('?')[0];
  return `${base}espace.html?a=${encodeURIComponent(S.session.agence_code)}&j=${jeton}`;
}
VUES.pin_depart = () => {
  titre('Codes de départ');
  afficher('<div class="carte"><p class="doux">Chargement…</p></div>');
  const actif = ecranActif();
  const charger = (vu) => apiOk('espace_pin_depart').then((r) => {
    if (!actif()) return;
    afficher(`${vu ? `<div class="alerte"><b>Code PIN de ${esc(vu.nom)}</b><div style="font-size:2rem;letter-spacing:.4em;text-align:center;margin:8px 0">${esc(vu.pin)}</div><div class="doux">Dites ce code au client. Il ne sera plus affiché ensuite.</div><button class="btn plein" id="pinnote">J'ai noté le code</button></div>` : ''}
      <div class="doux">Ces clients ont un lien mais encore le code de départ.</div>
      ${r.clients.length ? r.clients.map((x) => `<div class="carte ligne"><span>${esc(x.nom)}</span><button class="btn second" data-gen="${esc(x.id)}" data-nom="${esc(x.nom)}">Nouveau code</button></div>`).join('') : '<div class="alerte">Aucun client avec le code de départ.</div>'}`);
    surClic('#pinnote', () => charger());
    surClic('[data-gen]', (b) => action(b, async () => { const x = await apiOk('espace_pin_reinit', { client_id: b.dataset.gen }); await synchroniser(true); await charger({ nom: b.dataset.nom, pin: x.pin }); }));
  });
  charger();
};
VUES.espace_qr = (p) => {
  const c = client(p.client);
  titre('Espace client');
  afficher('<div class="carte"><p class="doux">Génération du lien…</p></div>');
  const actif = ecranActif();
  let pinVu = '';
  const charger = (extra) => apiOk('espace_lien', Object.assign({ client_id: c.id }, extra || {})).then((r) => {
    if (!actif()) return;
    if (r.pin) pinVu = r.pin;
    if (!r.jeton) { afficher(`<div class="alerte">Le lien de ${esc(c.nom)} est révoqué.</div><button class="btn plein" id="nouv">Créer un nouveau lien</button>`); surClic('#nouv', (b) => action(b, () => charger({ renouveler: true }))); return; }
    const url = urlEspace(r.jeton);
    const qrHtml = qrSvg(url, 6, null);
    afficher(`${pinVu ? `<div class="alerte"><b>Code PIN de ${esc(c.nom)}</b><div style="font-size:2rem;letter-spacing:.4em;text-align:center;margin:8px 0" id="pinvu">${esc(pinVu)}</div><div class="doux">Dites ce code au client. Il ne sera plus affiché ensuite.</div><button class="btn plein" id="pinnote">J'ai noté le code</button></div>` : ''}<div class="carte" style="text-align:center"><b>${esc(c.nom)} ${esc(c.prenom || '')}</b>
      ${qrHtml ? `<div class="doux">Le client scanne ce QR code pour voir ses soldes (lecture seule).</div><div style="max-width:260px;margin:12px auto">${qrHtml}</div>` : `<div class="alerte">${MENTION_QR}. Envoyez ce lien au client (lecture seule).</div>`}
      <div class="doux" style="word-break:break-all">${esc(url)}</div>${qrHtml ? '' : '<button class="btn second plein" id="cplien">Copier le lien</button>'}</div>
      ${estRole('CHEF', 'ADMIN') ? '<button class="btn second plein" id="renouv">Remplacer le lien (l\'ancien QR ne marchera plus)</button><button class="btn danger plein" id="revoq">Révoquer le lien</button>' : ''}${D().peut_pin_reinit ? '<button class="btn second plein" id="pinr">Nouveau code PIN</button>' : ''}`);
    surClic('#cplien', () => { try { navigator.clipboard.writeText(url).then(() => toast('Lien copié'), () => toast('Copie impossible : sélectionnez le lien')); } catch (e) { toast('Copie impossible : sélectionnez le lien'); } });
    surClic('#pinnote', () => { pinVu = ''; charger(); });
    surClic('#pinr', (b) => action(b, async () => { if (confirm('Générer un nouveau code PIN pour ce client ? L\'ancien code ne marchera plus.')) { const x = await apiOk('espace_pin_reinit', { client_id: c.id }); pinVu = x.pin; await charger(); } }));
    surClic('#renouv', (b) => action(b, async () => { if (confirm('Remplacer le lien ? L\'ancien QR code ne fonctionnera plus.')) await charger({ renouveler: true }); }));
    surClic('#revoq', (b) => action(b, async () => { if (confirm('Révoquer le lien de ce client ?')) await charger({ revoquer: true }); }));
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
  charger();
};

/* ---------- Abonnements des clients (v5.50) : espace client et alertes WhatsApp ---------- */
VUES.abonnements = (p) => {
  const c = p.client ? client(p.client) : null;
  titre(c ? `Abonnement de ${c.nom} ${c.prenom || ''}` : 'Abonnements des clients');
  const actif = ecranActif();
  const LIBT = { ESPACE: 'Espace client', ALERTES: 'Alertes WhatsApp', SMS: 'Alertes SMS' }, LIBF = { MOIS: '1 mois', AN: '1 an' }, LIBS = { PAIEMENT: 'payé par le client', AGENCE: 'encaissé à l\'agence', COLLECTEUR: 'encaissé par le collecteur', GRATUIT: 'offert', GRATUIT_CLIENT: 'gratuit (client)' };
  afficher('<p class="doux">Chargement…</p>');
  apiOk('abo_liste', c ? { client_id: c.id } : {}).then((r) => {
    if (!actif()) return;
    const types = ['ESPACE'].concat(r.alertes_actif && r.canal !== 'SMS' ? ['ALERTES'] : []).concat(r.alertes_actif && r.canal !== 'WHATSAPP' ? ['SMS'] : []), N = r.niveaux || {};
    afficher(`${c ? `<div class="carte"><b>Encaisser un abonnement</b><div class="doux">Le montant est celui fixé par l'agence. L'argent entre dans votre caisse.</div>
        <label for="at">Abonnement</label><select id="at">${types.map((t) => `<option value="${t}">${LIBT[t]}</option>`).join('')}</select>
        <label for="af">Durée</label><select id="af"></select>
        <div id="amsg"></div><button class="btn plein" id="aenc">Encaissé en espèces</button>
        ${estRole('ADMIN', 'CHEF') ? '<button class="btn second plein" id="aoff">Offrir cet abonnement</button>' : ''}</div>` : `<div class="carte"><b>Niveaux de l'espace client</b>
        <div class="doux">Détail des cartes : ${esc(N.DETAIL)} · Demandes : ${esc(N.DEMANDES)} · Paiement : ${esc(N.PAIEMENT)}. Prix, essai et délai de grâce : écran Paramètres (abo_… et espace_niveau_…).</div>
        <div class="doux">Espace : ${fmt(r.prix.ESPACE.MOIS)} / mois, ${fmt(r.prix.ESPACE.AN)} / an. Alertes WhatsApp : ${fmt(r.prix.ALERTES.MOIS)} / mois, ${fmt(r.prix.ALERTES.AN)} / an. Alertes SMS : ${fmt(r.prix.SMS.MOIS)} / mois, ${fmt(r.prix.SMS.AN)} / an (0 = non proposé ou gratuit). Canal : ${esc(r.canal)}. ${r.alertes_actif ? r.en_attente + ' message(s) en attente.' : 'Alertes WhatsApp désactivées (paramètre alertes_actif).'}</div></div>
        ${estRole('ADMIN') ? `<div class="carte"><b>Clés WhatsApp de l'agence</b> <span class="doux">(jamais réaffichées)</span>
          <label for="wt">Jeton d'accès WhatsApp Cloud API ${r.wa.token ? '· enregistré' : ''}</label><input id="wt" type="password" autocomplete="off" placeholder="${r.wa.token ? 'laisser vide pour conserver' : ''}">
          <label for="wp">Identifiant du numéro WhatsApp Business</label><input id="wp" value="${esc(r.wa.phone_id || '')}">
          <label for="su">Fournisseur SMS : adresse d'envoi (https)</label><input id="su" value="${esc(r.sms.url || '')}" placeholder="https://…">
          <label for="sc">Clé du fournisseur SMS ${r.sms.cle ? '· enregistrée' : ''}</label><input id="sc" type="password" autocomplete="off" placeholder="${r.sms.cle ? 'laisser vide pour conserver' : ''}">
          <label for="se">Numéro expéditeur des SMS</label><input id="se" inputmode="tel" value="${esc(r.sms.expediteur || '')}">
          <div id="wmsg"></div><button class="btn" id="wok">Enregistrer</button></div>` : ''}`}
      ${r.abonnements.map((x) => `<div class="carte"><div class="ligne"><b>${c ? '' : esc(x.client) + ' · '}${esc(LIBT[x.type] || x.type)} · ${esc(LIBF[x.formule] || x.formule)}</b><span class="badge">${x.annule ? 'annulé' : x.suspendu ? 'suspendu par le client' : x.actif ? 'actif' : 'terminé'}</span></div>
        <div class="doux">${x.annule ? 'recette annulée' : 'du ' + dateFr(x.debut) + ' au ' + dateFr(x.fin)} · ${x.montant ? fmt(x.montant) + ' ' + SYMB : 'gratuit'} · ${esc(LIBS[x.source] || x.source)}${x.commission ? ' · part du collecteur ' + fmt(x.commission) + ' ' + SYMB : ''}</div></div>`).join('') || '<p class="doux">Aucun abonnement.</p>'}`);
    if (c) {
      const majF = () => { const t = $('#at').value, pr = r.prix[t]; $('#af').innerHTML = ['MOIS', 'AN'].map((f) => `<option value="${f}">${LIBF[f]}${pr[f] ? ' : ' + fmt(pr[f]) + ' ' + SYMB : ' : gratuit'}</option>`).join(''); };
      $('#at').onchange = majF; majF();
      const corps = (mode) => ({ client_id: c.id, type: $('#at').value, formule: $('#af').value, mode, guid: uuid() });
      surClic('#aenc', (b) => action(b, async () => { if (!enLigneRequis()) return; const x = await apiOk('abo_encaisser', corps('ESPECES')); toast(`Abonnement actif jusqu'au ${dateFr(x.abonnement.fin)}`, 5000); rafraichir(); }));
      surClic('#aoff', (b) => action(b, async () => { if (!enLigneRequis()) return; const x = await apiOk('abo_encaisser', corps('GRATUIT')); toast(`Offert jusqu'au ${dateFr(x.abonnement.fin)}`, 5000); rafraichir(); }));
    }
    surClic('#wok', (b) => action(b, async () => { await apiOk('alertes_secrets_regler', { wa_token: $('#wt').value, wa_phone_id: $('#wp').value, sms_url: $('#su').value, sms_cle: $('#sc').value, sms_expediteur: $('#se').value }); toast('Clés enregistrées'); rafraichir(); }));
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};

/* ---------- Demandes des clients (v5.41) ---------- */
/** Paiements faits par les clients depuis leur espace (v5.47) : validation, suivi, QR de l'agence par opérateur. */
VUES.paiements_client = () => {
  titre('Paiements des clients');
  const actif = ecranActif();
  const LIBPS = { A_VALIDER: 'à valider', ENREGISTRE: 'enregistré', A_VERIFIER: 'à vérifier', REFUSE: 'refusé', ECHEC: 'échec', EN_ATTENTE: 'en attente du client', EXPIRE: 'non confirmé', PAYE_NON_INSCRIT: 'payé, à inscrire' };
  const LIBP = { COTISATION: 'Cotisation', CREDIT: 'Crédit', EPARGNE: 'Épargne' };
  afficher('<p class="doux">Chargement…</p>');
  apiOk('paiements_client_liste').then((r) => {
    if (!actif()) return;
    const api = r.api || {}, agn = api.compte_mode === 'AGN', K = api.cles || {};
    afficher(`${r.actif ? '' : '<div class="alerte">Le paiement par les clients n\'est pas activé : paramètres « paiement_client_actif » et « paiement_qr_actif » (écran Paramètres).</div>'}
      <div class="carte"><div class="ligne"><b>Compte marchand</b><span class="badge">${agn ? 'AGN encaisse pour l\'agence' : api.connecteur === 'AUCUN' ? 'QR seulement' : esc(api.connecteur) + (api.env === 'LIVE' ? ' · réel' : ' · essai')}</span></div>
        <div class="doux">${agn ? 'Les paiements par demande ou lien arrivent chez AGN, qui vous les reverse. Le suivi est tenu par AGN.' : 'Prestataire choisi dans le paramètre « paiement_connecteur » ; demande sur téléphone : « paiement_demande_actif » ; lien : « paiement_lien_actif ». Frais : ' + (api.frais_client ? api.frais_pct + ' % ajoutés au client' : 'supportés par l\'agence') + '.'}</div>
        ${api.connecteur !== 'AUCUN' || agn ? '<button class="btn second" id="pverif">Actualiser les paiements en attente</button>' : ''}</div>
      ${!agn && estRole('ADMIN') ? `<div class="carte"><b>Clés du prestataire</b> <span class="doux">(jamais réaffichées)</span>
        <label for="kf">FedaPay : clé secrète ${K.feda_cle ? '· enregistrée' : ''}</label><input id="kf" type="password" autocomplete="off" placeholder="${K.feda_cle ? 'laisser vide pour conserver' : ''}">
        <label for="ku">MTN : identifiant API (API user) ${K.mtn_user ? '· enregistré' : ''}</label><input id="ku" type="password" autocomplete="off">
        <label for="kk">MTN : clé API ${K.mtn_cle ? '· enregistrée' : ''}</label><input id="kk" type="password" autocomplete="off">
        <label for="ka">MTN : clé d'abonnement (Collection) ${K.mtn_abonnement ? '· enregistrée' : ''}</label><input id="ka" type="password" autocomplete="off">
        <label for="kc">MTN : environnement cible en réel (ex. mtnbenin)</label><input id="kc" value="${esc(K.mtn_cible || '')}">
        <div id="kmsg"></div><button class="btn" id="kok">Enregistrer les clés</button></div>` : ''}
      ${r.paiements.map((x) => `<div class="carte"><div class="ligne"><b>${esc(x.client)}</b><b>${fmt(x.montant)} ${SYMB}</b></div>
        <div class="doux">${dateFr(x.date)} · ${esc(LIBP[x.type] || x.type)} · ${esc(x.mode || '')}${x.operateur ? ' ' + esc(x.operateur) : ''} · réf. ${esc(x.reference || '—')}${x.frais ? ' · frais ' + fmt(x.frais) + ' ' + SYMB : ''}</div>
        <div><span class="badge">${esc(LIBPS[x.statut] || x.statut)}</span>${x.recu ? ' ' + esc(x.recu) : ''}${x.motif ? ' — ' + esc(x.motif) : ''}</div>
        ${x.statut === 'A_VALIDER' ? `<div class="liste-boutons"><button class="btn plein" data-ok="${esc(x.id)}">Valider</button><button class="btn danger" data-no="${esc(x.id)}">Refuser</button></div>` : ''}</div>`).join('') || '<div class="carte"><p>Aucun paiement.</p></div>'}
      ${estRole('ADMIN') ? `<h3>QR de l'agence par opérateur</h3><div class="doux">Choisissez l'image du QR marchand de l'opérateur (capture ou photo). Le texte affiché au client (identifiant marchand) se règle dans le paramètre « paiement_qr_comptes ».</div>
        ${r.operateurs.map((o) => `<div class="carte"><div class="ligne"><b>${esc(o)}</b><span class="badge">${r.qr[o] ? 'QR enregistré' : 'pas de QR'}</span></div>${r.qr_operateurs.indexOf(o) === -1 ? '<div class="doux">Opérateur non proposé aux clients (paramètre « paiement_qr_operateurs »).</div>' : ''}
          <input type="file" accept="image/*" data-qr="${esc(o)}"><button class="btn" data-qrok="${esc(o)}">Enregistrer ce QR</button></div>`).join('')}` : ''}`);
    surClic('#pverif', (b) => action(b, async () => { const x = await apiOk('paiements_client_verifier'); toast(x.modifies ? x.modifies + ' paiement(s) mis à jour' : 'Rien de nouveau'); rafraichir(); }));
    surClic('#kok', (b) => action(b, async () => {
      const x = await apiOk('paiement_secrets_regler', { feda_cle: $('#kf').value, mtn_user: $('#ku').value, mtn_cle: $('#kk').value, mtn_abonnement: $('#ka').value, mtn_cible: $('#kc').value });
      toast('Clés enregistrées'); rafraichir();
    }));
    surClic('[data-ok]', (b) => action(b, async () => { const x = await apiOk('paiement_client_decider', { id: b.dataset.ok, decision: 'ACCEPTER' }); toast(x.message || 'Validé', 5000); rafraichir(); }));
    surClic('[data-no]', (b) => action(b, async () => { const m = prompt('Motif du refus :'); if (!m) return; await apiOk('paiement_client_decider', { id: b.dataset.no, decision: 'REFUSER', motif: m }); rafraichir(); }));
    surClic('[data-qrok]', (b) => action(b, async () => {
      if (!enLigneRequis()) return;
      const inp = document.querySelector(`input[data-qr="${b.dataset.qrok}"]`), f = inp && inp.files && inp.files[0]; if (!f) throw new Error('Choisissez d\'abord une image');
      const data = await compresserPhoto(f, 400);
      await apiOk('photo_envoyer', { objet: 'QRPAIE', cle: b.dataset.qrok, data, guid: uuid() }); toast('QR enregistré'); rafraichir();
    }));
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};

VUES.demandes_client = () => {
  titre('Demandes des clients');
  const actif = ecranActif();
  const LIBD = { RETRAIT: 'Retrait', MISE: 'Changement de mise', RESILIATION: 'Résiliation' };
  const LIBS = { EN_ATTENTE: 'en attente', ACCEPTEE: 'acceptée', REFUSEE: 'refusée', EXPIRE: 'expirée' };
  apiOk('demandes_client_liste').then((r) => {
    if (!actif()) return;
    afficher(r.demandes.map((x) => `<div class="carte"><b>${esc(x.client)}</b> · ${esc(LIBD[x.type] || x.type)}${x.montant ? ' · ' + fmt(x.montant) + ' ' + SYMB : ''}
      <div class="doux">${esc(String(x.date).slice(0, 10))} · ${esc(LIBS[x.statut] || x.statut)}${x.motif ? ' — ' + esc(x.motif) : ''}${x.decide_par ? ' (' + esc(x.decide_par) + ')' : ''}</div>
      ${x.vocal ? `<button class="btn second" data-voc="${esc(x.id)}">Écouter la note vocale</button>` : ''}
      ${x.statut === 'EN_ATTENTE' && x.peut_decider ? `<div class="liste-boutons"><button class="btn" data-acc="${esc(x.id)}">Accepter</button><button class="btn danger" data-ref="${esc(x.id)}">Refuser</button></div>` : ''}</div>`).join('') || '<p class="doux">Aucune demande.</p>');
    surClic('[data-acc]', (el) => action(el, async () => { const a = await apiOk('demande_client_decider', { id: el.dataset.acc, decision: 'ACCEPTER' }); toast(a.message || 'Demande acceptée'); rafraichir(); }));
    surClic('[data-ref]', (el) => action(el, async () => { const m = prompt('Motif du refus (obligatoire)'); if (!m) return; await apiOk('demande_client_decider', { id: el.dataset.ref, decision: 'REFUSER', motif: m }); rafraichir(); }));
    surClic('[data-voc]', (el) => action(el, async () => { const v = await apiOk('demande_client_vocal', { id: el.dataset.voc }); new Audio(v.data).play(); }));
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};

/* ---------- Tournée du collecteur ---------- */
function tourneeDuJour(opts) {
  const d = D(); const u = moi(); const jour = aujourdhui();
  const ag = d.agence || {};
  const cartes = d.cartes;
  const clients = d.clients.filter((c) => role() !== 'COLLECTEUR' ? (c.gere_par || c.collecteur) === (opts && opts.collecteur || u.login) : true).map((c) => {
    const ks = cartes.filter((k) => k.client_id === c.id);
    let attendu = 0, retardEch = 0, aVisiter = false;
    ks.forEach((k) => {
      const st = etatLocal(k);
      if (st.terminee) return;
      const mise = Number(k.mise_tontine) + Number(k.mise_epargne);
      if (Number(k.pas_jours) > 1) { if (!(st.retard > 0)) return; attendu += st.retard; } else attendu += mise;
      aVisiter = true;
      if (st.retard && Number(k.mise_tontine) > 0) retardEch = Math.max(retardEch, Math.ceil(st.retard / Number(k.mise_tontine)));
    });
    if (!ks.length || (ks.some((k) => Number(k.pas_jours) > 1) && !aVisiter)) return null;
    return { id: c.id, nom: `${c.nom} ${c.prenom || ''}`.trim(), lat: c.lat, lon: c.lon, jours_passage: c.jours_passage, attendu, retard_echeances: retardEch };
  }).filter(Boolean);
  const payes = {};
  Object.values(S.recus).filter((r) => r.login === u.login && String(r.date).slice(0, 10) === jour && ['COTISATION', 'ACOMPTE_CARNET'].includes(r.type) && r.statut !== 'ERREUR' && r.statut !== 'ANNULEE')
    .forEach((r) => { payes[r.client_id] = true; });
  const visites = (d.visites || []).filter((v) => v.collecteur === u.login).concat(S.file.filter((f) => f.op.type === 'VISITE').map((f) => f.op).map((o) => ({ client_id: o.client_id, jour: o.jour, statut: o.statut, promesse_pour: o.promesse_pour, saisi: '9' })));
  const m = S.memoTournee[u.login];
  return agnTournee({ jour, clients, visites, payes, pos: opts && opts.pos || null, memo: m && m.jour === jour ? m.ids : [], ordre: ag.tournee_ordre, retards_en_tete: ag.tournee_retards_en_tete,
    jours_retard_alerte: ag.tournee_jours_retard_alerte });
}
async function noterVisite(cl, statut, promesse, note) {
  const blocLic = licenceCaptureBloquee(); if (blocLic) throw new Error(blocLic);
  const op = { guid: uuid(), type: 'VISITE', client_id: cl, jour: aujourdhui(), statut, promesse_pour: promesse || '', note: note || '', date_terrain: dateHeureLocale() };
  try { const pos = await positionActuelle(8000); op.lat = pos.lat; op.lon = pos.lon; } catch (e) { /* sans position : la visite reste notée, seule la preuve GPS manque */ }
  S.file.push({ login: moi().login, agence: S.session.agence_code, op });
  await sauver('file');
  synchroniser(true);
}
VUES.tournee = (p) => {
  titre('Tournée du jour');
  const d = D(); const ag = d.agence || {}; const u = moi();
  const t = tourneeDuJour({ pos: p.pos });
  const resume = t.resume;
  const encaisse = Object.values(S.recus).filter((r) => r.login === u.login && String(r.date).slice(0, 10) === aujourdhui() && ['COTISATION', 'ACOMPTE_CARNET'].includes(r.type) && r.statut !== 'ERREUR' && r.statut !== 'ANNULEE')
    .reduce((s, r) => s + Number(r.montant), 0);
  const lib = { RETARD: 'En retard', PROMESSE: 'Promesse à honorer' };
  const gps = ag.tournee_ordre !== 'MANUEL';
  afficher(`<div class="carte"><div class="ligne"><b>${dateFr(aujourdhui())}</b><span class="badge">${resume.nb_a_faire} à voir</span></div>
    <div class="grille" style="margin-top:8px"><div><div class="doux">Encaissé</div><div class="gros">${fmt(encaisse)}</div></div><div><div class="doux">Attendu</div><div class="gros">${fmt(resume.attendu)}</div></div></div>
    <div class="doux">${resume.nb_payes} payé(s) · ${resume.nb_absents} absent(s) · ${resume.nb_promesses} promesse(s) pour plus tard · reste ${fmt(Math.max(0, resume.attendu - encaisse))} ${SYMB}</div></div>
    ${gps ? '<button class="btn second plein" id="prop">Proposer l\'ordre selon ma position</button>' : ''}
    ${t.lignes.map((l, i) => `<div class="carte" data-id="${esc(l.id)}">
      <div class="ligne"><div><b>${i + 1}. ${esc(l.nom)}</b>${l.raison !== 'NORMAL' && l.statut === 'A_FAIRE' ? `<div class="doux" style="color:var(--rouge)">${lib[l.raison]}</div>` : ''}
      <div class="doux">${fmt(l.attendu)} ${SYMB} attendus${l.distance !== null && l.distance !== undefined ? ' · ' + (l.distance >= 1000 ? (l.distance / 1000).toFixed(1).replace('.', ',') + ' km' : l.distance + ' m') : ''}${l.lat === null || l.lat === undefined ? ' · position inconnue' : ''}</div></div>
      <span class="badge">${l.statut === 'PAYE' ? 'Payé' : l.statut === 'ABSENT' ? 'Absent' : ''}</span></div>
      ${l.statut === 'A_FAIRE' ? `<div class="liste-boutons"><button class="btn" data-ouv="${esc(l.id)}">Ouvrir</button><button class="btn second" data-abs="${esc(l.id)}">Absent</button><button class="btn second" data-nop="${esc(l.id)}">Visité, n'a pas payé</button><button class="btn second" data-pro="${esc(l.id)}">Promesse</button>
        <button class="btn second" data-mon="${i}" aria-label="Monter">&#8593;</button><button class="btn second" data-desc="${i}" aria-label="Descendre">&#8595;</button></div>` : ''}</div>`).join('') || '<p class="doux">Aucun client à visiter aujourd\'hui.</p>'}
    ${t.futures.length ? `<h3>Promesses pour plus tard</h3>${t.futures.map((l) => `<div class="carte"><div class="ligne"><span>${esc(l.nom)}</span><span class="doux">le ${dateFr(l.promesse_pour)}</span></div></div>`).join('')}` : ''}`);
  const idsAFaire = t.lignes.filter((l) => l.statut === 'A_FAIRE').map((l) => l.id);
  const memoriser = async (ids) => { S.memoTournee[u.login] = { jour: aujourdhui(), ids }; await sauver('memoTournee'); rafraichir(); };
  surClic('[data-ouv]', (el) => { const c = client(el.dataset.ouv); const k = cartesDuClient(c.id)[0]; k ? aller('encaisser', { carte: k.id }) : aller('client', { id: c.id }); });
  surClic('[data-abs]', (el) => action(el, async () => { await noterVisite(el.dataset.abs, 'ABSENT'); toast('Absence notée'); rafraichir(); }));
  surClic('[data-nop]', (el) => action(el, async () => { await noterVisite(el.dataset.nop, 'NON_PAYE'); toast('Visite notée'); rafraichir(); }));
  surClic('[data-pro]', (el) => action(el, async () => {
    const max = Number(ag.promesse_delai_max_jours) || 7;
    const auj = aujourdhui();
    const v = prompt(`Promesse de paiement : date (AAAA-MM-JJ), au plus ${max} jour(s) à partir d'aujourd'hui`, agnAjouterJours(auj, 1));
    if (!v) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v <= auj || v > agnAjouterJours(auj, max)) { toast(`Date invalide : entre demain et ${dateFr(agnAjouterJours(auj, max))}`, 6000); return; }
    await noterVisite(el.dataset.pro, 'PROMESSE', v); toast('Promesse notée'); rafraichir();
  }));
  surClic('[data-mon]', (el) => { const i = Number(el.dataset.mon); const a = idsAFaire.slice(); if (i > 0 && i < a.length) { [a[i - 1], a[i]] = [a[i], a[i - 1]]; memoriser(a); } });
  surClic('[data-desc]', (el) => { const i = Number(el.dataset.desc); const a = idsAFaire.slice(); if (i < a.length - 1) { [a[i + 1], a[i]] = [a[i], a[i + 1]]; memoriser(a); } });
  surClic('#prop', (b) => action(b, async () => {
    toast('Recherche de la position…');
    const pos = await positionActuelle();
    delete S.memoTournee[u.login]; await sauver('memoTournee');
    aller('tournee', { pos }, true);
  }));
};


/* ---------- Mobile money : soldes et rapprochement ---------- */
function lireReleve(texte) {
  // lignes « référence ; montant » (séparateur ; , ou tabulation) ; la colonne de la référence et celle du montant sont détectées par l'en-tête sinon : 1re et 2e colonnes
  const L = String(texte).replace(/^﻿/, '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  if (!L.length) return [];
  const sep = [';', '\t', ','].find((x) => L[0].includes(x)) || ';';
  const cols = (l) => l.split(sep).map((x) => x.trim().replace(/^"|"$/g, ''));
  let iRef = 0, iMont = 1, debut = 0;
  const en = cols(L[0]).map((x) => x.toLowerCase());
  const r = en.findIndex((x) => /r[ée]f|transaction|id/.test(x)), m = en.findIndex((x) => /montant|amount|cr[ée]dit|valeur/.test(x));
  if (r >= 0 && m >= 0) { iRef = r; iMont = m; debut = 1; }
  else if (isNaN(Number(String(cols(L[0])[1]).replace(/\s/g, '').replace(',', '.')))) debut = 1;
  return L.slice(debut).map((l) => { const c = cols(l); return { reference: c[iRef], montant: Math.round(Number(String(c[iMont] || '').replace(/[\s\u00a0]/g, '').replace(',', '.')) || 0) }; }).filter((x) => x.reference);
}
VUES.mobile_money = () => {
  titre('Mobile money');
  const actif = ecranActif();
  afficher('<p class="doux">Chargement…</p>');
  apiOk('mm_situation').then((r) => {
    if (!actif()) return;
    afficher(`${r.operateurs.map((o) => `<div class="carte"><div class="ligne"><b>${esc(o.moyen)}</b><span class="gros">${fmt(o.solde)} ${SYMB}</span></div>
      <div class="doux">${o.rapproches} rapprochée(s) · ${o.a_rapprocher} à rapprocher · ${o.ecarts} écart(s)${o.en_retard ? ` · <b style="color:var(--rouge)">${o.en_retard} en retard</b>` : ''}</div></div>`).join('') || '<p class="doux">Aucun versement par mobile money.</p>'}
      <div class="carte"><b>Rapprocher avec le relevé de l'opérateur</b>
      <div class="doux">Fichier CSV avec la référence et le montant de chaque transaction (en-têtes « Référence » et « Montant », ou 1re et 2e colonnes).</div>
      <input type="file" id="fic" accept=".csv,.txt"><div id="res"></div></div>
      ${r.operations.length ? `<h3>À rapprocher</h3><table><tr><th>Date</th><th>Référence</th><th class="n">Montant</th></tr>${r.operations.map((o) => `<tr><td>${dateFr(o.date)}<div class="doux">${esc(o.moyen)}${o.en_retard ? ' · en retard' : ''}</div></td>
      <td>${esc(o.reference)}<div class="doux">${esc(((client(o.client_id) || {}).nom) || '')}</div></td><td class="n">${fmt(o.montant)}${o.rapprochement === 'ECART' && estRole('ADMIN') ? `<div><button class="btn second" data-f="${esc(o.guid)}">Valider</button></div>` : ''}</td></tr>`).join('')}</table>` : ''}`);
    $('#fic').addEventListener('change', async () => {
      const f = $('#fic').files[0]; if (!f) return;
      const lignes = lireReleve(await f.text());
      if (!lignes.length) { toast('Aucune ligne lisible dans ce fichier', 5000); return; }
      const res = await apiOk('mm_rapprocher', { lignes });
      $('#res').innerHTML = `<div class="alerte verte">${res.rapproches} rapprochée(s) · ${res.restantes} restante(s)</div>
        ${res.ecarts.length ? `<div class="alerte rouge"><b>Écarts de montant</b>${res.ecarts.map((e) => `<div>${esc(e.reference)} : saisi ${fmt(e.montant_op)} ${SYMB}, relevé ${fmt(e.montant_releve)} ${SYMB}</div>`).join('')}</div>` : ''}
        ${res.inconnues.length ? `<div class="alerte"><b>Dans le relevé mais pas dans l'application</b>${res.inconnues.map((e) => `<div>${esc(e.reference)} : ${fmt(e.montant)} ${SYMB}</div>`).join('')}</div>` : ''}`;
      await synchroniser(true);
    });
    surClic('[data-f]', (el) => action(el, async () => {
      const motif = prompt('Motif de la validation manuelle (obligatoire) :'); if (!motif) return;
      await apiOk('mm_forcer', { guid: el.dataset.f, motif }); toast('Rapprochée'); rafraichir();
    }));
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};

/* ---------- Alertes de position ---------- */
VUES.alertes_gps = () => {
  titre('Alertes de position');
  const l = D().alertes_gps || [];
  const nom = (lg) => ((D().utilisateurs || []).find((u) => u.login === lg) || {}).nom || lg;
  afficher(l.length ? `<p class="doux">Encaissements des 14 derniers jours saisis loin du client ou sans position (rayon ${D().agence.gps_rayon_metres} m).</p>
    <table><tr><th>Date</th><th>Client</th><th class="n">Montant</th></tr>${l.map((o) => `<tr><td>${dateFr(o.date)}<div class="doux">${esc(String(o.date).slice(11, 16))} · ${esc(nom(o.utilisateur))}</div></td>
    <td>${esc(((client(o.client_id) || {}).nom) || '')}<div class="doux" style="color:var(--rouge)">${o.alerte === 'HORS_ZONE' ? `à ${fmt(o.distance)} m du client` : 'position GPS absente'}</div></td><td class="n">${fmt(o.montant)}</td></tr>`).join('')}</table>`
    : '<p class="doux">Aucune alerte sur les 14 derniers jours (à la dernière synchronisation).</p>');
};

/* ---------- Écritures comptables ---------- */
VUES.ecritures = (p) => {
  titre('Écritures comptables');
  const actif = ecranActif();
  const mois = agnPeriode('MOIS', aujourdhui());
  p.du = p.du || mois.du; p.au = p.au || mois.au;
  afficher(`<div class="carte"><div class="ligne"><div><label>Du</label><input type="date" id="du" value="${p.du}"></div><div><label>Au</label><input type="date" id="au" value="${p.au}"></div></div>
    ${D().agence && D().agence.tg_voir ? `<label><input type="checkbox" id="tgi" style="width:auto" ${p.tg ? 'checked' : ''}> Inclure les tontines de groupe</label>` : ''}
    <button class="btn plein" id="go">Calculer le journal</button></div><div id="res"></div>`);
  surClic('#go', (b) => action(b, async () => {
    p.du = $('#du').value; p.au = $('#au').value; p.tg = !!($('#tgi') && $('#tgi').checked);
    const r = await apiOk('ecritures', { du: p.du, au: p.au, inclure_tg: p.tg ? 'OUI' : '' });
    if (!actif()) return;
    $('#res').innerHTML = `<div class="carte"><b>${r.nb} ligne(s)</b> du ${dateFr(r.du)} au ${dateFr(r.au)}
      <div class="ligne"><span>Total débit</span><b>${fmt(r.total_debit)}</b></div><div class="ligne"><span>Total crédit</span><b>${fmt(r.total_credit)}</b></div>
      ${r.anomalies.length ? `<div class="alerte rouge"><b>${r.anomalies.length} anomalie(s)</b>${r.anomalies.slice(0, 8).map((a) => `<div>${esc(a.recu)} : ${esc(a.message)}</div>`).join('')}<div class="doux">Complétez les comptes dans les paramètres (compta_plan) ou dans les natures.</div></div>` : '<div class="alerte verte">Toutes les écritures sont équilibrées et ont un compte.</div>'}
      <button class="btn second plein" id="csv">Exporter le journal (Excel / comptable)</button></div>
      <table><tr><th>Date</th><th>Compte</th><th class="n">Débit</th><th class="n">Crédit</th></tr>${r.ecritures.slice(0, 60).map((e) => `<tr><td>${dateFr(e.date)}<div class="doux">${esc(e.journal)} ${esc(e.piece)}</div></td><td>${esc(e.compte || '?')}<div class="doux">${esc(e.libelle)}</div></td><td class="n">${e.debit ? fmt(e.debit) : ''}</td><td class="n">${e.credit ? fmt(e.credit) : ''}</td></tr>`).join('')}</table>
      ${r.ecritures.length > 60 ? `<p class="doux">… ${r.ecritures.length - 60} autres lignes dans le fichier exporté.</p>` : ''}`;
    surClic('#csv', () => telechargerCsv(`ecritures_${r.du}_${r.au}.csv`, [['Date', 'Journal', 'Piece', 'Compte', 'Libelle', 'Debit', 'Credit']]
      .concat(r.ecritures.map((e) => [dateFr(e.date), e.journal, e.piece, e.compte, e.libelle, e.debit || '', e.credit || ''])), r.separateur));
  }));
};

/* ---------- États périodiques à l'autorité de contrôle (v5.42) ---------- */
const TYPES_ETAT = [['MOIS', 'Mensuel'], ['TRIMESTRE', 'Trimestriel'], ['ANNEE', 'Annuel']];
function etatSfdHtml(r, titreEnt) {
  const bloc = (t, l, tot) => `<h4>${t}</h4><table><tr><th>Poste</th><th>Libellé</th><th class="n">Montant</th></tr>${l.map((x) => `<tr><td>${esc(x.poste)}</td><td>${esc(x.libelle)}</td><td class="n">${fmt(x.montant)}</td></tr>`).join('') || '<tr><td colspan="3" class="doux">Aucun</td></tr>'}<tr><td colspan="2"><b>Total</b></td><td class="n"><b>${fmt(tot)}</b></td></tr></table>`;
  return `<div class="etat-sfd"><h3>${esc(r.autorite || 'À valider par l\'autorité')}</h3>
    <div><b>${esc(titreEnt)}</b> · du ${dateFr(r.du)} au ${dateFr(r.au)}</div>
    <h3>Compte de résultat</h3>${bloc('Produits', r.produits, r.total_produits)}${bloc('Charges', r.charges, r.total_charges)}
    <div class="ligne"><span>Résultat de la période</span><b>${fmt(r.resultat)}</b></div>
    <h3>Bilan au ${dateFr(r.au)}</h3>${bloc('Actif', r.actif, r.total_actif)}${bloc('Passif', r.passif, r.total_passif)}
    ${(r.echecs || []).length ? `<div class="alerte rouge"><b>État incomplet : ${r.echecs.length} agence(s) injoignable(s)</b>${r.echecs.map((e) => `<div>${esc(e.nom)} : ${esc(e.erreur)}</div>`).join('')}</div>` : ''}
    ${(r.anomalies || []).length ? `<div class="alerte rouge"><b>${r.anomalies.length} poste(s) « Non classé »</b>${r.anomalies.map((a) => `<div>${esc(a.agence ? a.agence + ' : ' : '')}${esc(a.message)} (${fmt(a.montant)})</div>`).join('')}<div class="doux">Complétez la correspondance SFD.</div></div>` : ''}</div>`;
}
function etatSfdExcel(r, titreEnt) {
  const l = (t, a) => [[t], ['Poste', 'Libellé', 'Montant']].concat(a.map((x) => [x.poste, x.libelle, x.montant]));
  const f = [[r.autorite || 'À valider par l\'autorité'], [titreEnt], ['Du ' + dateFr(r.du) + ' au ' + dateFr(r.au)], []]
    .concat(l('Produits', r.produits), [['Total produits', '', r.total_produits], []], l('Charges', r.charges), [['Total charges', '', r.total_charges], [], ['Résultat de la période', '', r.resultat], []],
      l('Bilan - Actif', r.actif), [['Total actif', '', r.total_actif], []], l('Bilan - Passif', r.passif), [['Total passif', '', r.total_passif]]);
  if ((r.anomalies || []).length) f.push([], ['Postes non classés'], ...r.anomalies.map((a) => [a.agence || '', a.compte, a.montant]));
  return telechargerExcelReprise({ 'Etat': f }, nomFichierSur('etat_sfd_' + titreEnt + '_' + r.du + '_' + r.au) + '.xlsx');
}
VUES.etats_sfd = (p) => {
  const groupe = !!p.groupe;
  titre(groupe ? 'États du groupe (autorité)' : 'États périodiques (autorité)');
  const actif = ecranActif();
  p.type = p.type || 'MOIS'; p.ref = p.ref || aujourdhui();
  afficher(`<div class="carte"><div class="ligne"><div><label for="tp">Périodicité</label><select id="tp">${TYPES_ETAT.map((t) => `<option value="${t[0]}"${p.type === t[0] ? ' selected' : ''}>${t[1]}</option>`).join('')}</select></div>
    <div><label for="rf">Date dans la période</label><input type="date" id="rf" value="${p.ref}"></div></div>
    <button class="btn plein" id="go">Produire l'état</button></div><div id="res"></div>`);
  surClic('#go', (b) => action(b, async () => {
    p.type = $('#tp').value; p.ref = $('#rf').value || aujourdhui();
    const per = agnPeriode(p.type, p.ref);
    const r = groupe ? await apiMOk('etat_sfd_groupe', per) : await apiOk('etat_sfd', per);
    if (!actif()) return;
    const ent = groupe ? 'Consolidé groupe' : (r.agence || 'Agence');
    $('#res').innerHTML = `<div class="carte"><div class="ligne"><button class="btn second" id="xl">Excel</button><button class="btn second" id="pdf">PDF / Imprimer</button></div></div><div class="carte" id="corps">${etatSfdHtml(r, ent)}</div>`;
    surClic('#xl', () => etatSfdExcel(r, ent));
    surClic('#pdf', () => {
      const z = $('#impression'); z.className = 'f-a4'; z.innerHTML = etatSfdHtml(r, ent);
      let st = $('#style-page'); if (!st) { st = document.createElement('style'); st.id = 'style-page'; document.head.appendChild(st); }
      st.textContent = '@page { size: A4 portrait; margin: 12mm; }';
      setTimeout(() => window.print(), 80);
    });
  }));
};

VUES.correspondance_sfd = () => {
  titre('Correspondance comptes - plan SFD');
  const actif = ecranActif();
  afficher('<p class="doux">Chargement…</p>');
  apiOk('correspondance_liste').then((r) => {
    if (!actif()) return;
    afficher(`<div class="carte"><p class="doux">Chaque compte de l'application est relié à un poste du plan comptable des SFD. À corriger quand le plan est validé par l'autorité. Un compte plus court couvre ses sous-comptes (706 couvre 7062).</p>
      <table><tr><th>Compte</th><th>Poste SFD</th><th>Libellé</th><th></th></tr>${r.lignes.map((x) => `<tr><td>${esc(x.compte)}</td><td>${esc(x.poste)}</td><td>${esc(x.libelle)}</td><td><button class="btn second" data-sup="${esc(x.compte)}">Retirer</button></td></tr>`).join('')}</table></div>
      <div class="carte"><b>Ajouter ou modifier</b><label for="cc">Compte</label><input id="cc" inputmode="numeric"><label for="cp">Poste SFD</label><input id="cp" inputmode="numeric"><label for="cl">Libellé</label><input id="cl">
      <button class="btn plein" id="ok">Enregistrer</button></div>`);
    surClic('[data-sup]', (el) => action(el, async () => { await apiOk('correspondance_supprimer', { compte: el.dataset.sup }); rafraichir(); }));
    surClic('#ok', (b) => action(b, async () => { await apiOk('correspondance_enregistrer', { compte: $('#cc').value, poste: $('#cp').value, libelle: $('#cl').value }); toast('Enregistré'); rafraichir(); }));
  }).catch((e) => { if (actif()) afficher(`<p class="alerte rouge">${esc(e.message)}</p>`); });
};

/* ---------- Horaires d'activité des groupes (v5.43) ---------- */
VUES.maitre_horaires = (p) => {
  titre('Horaires des groupes');
  const actif = ecranActif();
  afficher('<p class="doux">Chargement…</p>');
  apiMOk('groupes').then(async (g) => {
    if (!actif()) return;
    p.groupe = p.groupe || (g.groupes[0] && g.groupes[0].code) || '';
    if (!p.groupe) { afficher('<p class="doux">Aucun groupe.</p>'); return; }
    const h = (await apiMOk('horaire_lire', { groupe: p.groupe })).horaire;
    if (!actif()) return;
    afficher(`<div class="carte"><label for="hg">Groupe</label><select id="hg">${g.groupes.map((x) => `<option value="${esc(x.code)}"${x.code === p.groupe ? ' selected' : ''}>${esc(x.nom)}</option>`).join('')}</select>
      <label><input type="checkbox" id="ha"${h.actif === 'OUI' ? ' checked' : ''}> Horaire actif (hors plage, le groupe est fermé)</label>
      <p class="doux">Une plage par jour, au format 07:00-19:00. Un jour vide est un jour fermé. L'heure est celle de l'agence.</p>
      ${AGN_JOURS_HORAIRE.map((jr, i) => `<label for="hj${i}">${jr}</label><input id="hj${i}" value="${esc(h.j[i] || '')}" placeholder="07:00-19:00">`).join('')}
      <button class="btn plein" id="ok">Enregistrer</button></div>`);
    $('#hg').addEventListener('change', () => { p.groupe = $('#hg').value; rafraichir(); });
    surClic('#ok', (b) => action(b, async () => {
      const r = await apiMOk('horaire_enregistrer', { groupe: p.groupe, actif: $('#ha').checked ? 'OUI' : 'NON', jours: AGN_JOURS_HORAIRE.map((x, i) => $('#hj' + i).value) });
      toast(r.echecs.length ? `Enregistré. ${r.echecs.length} agence(s) injoignable(s) : ${r.echecs.map((e) => e.nom).join(', ')} gardent l'ancien horaire jusqu'à leur prochaine vérification` : `Enregistré (${r.agences_a_jour} agence(s) à jour)`, 8000);
    }));
  }).catch((e) => { if (actif()) afficher(`<p class="alerte rouge">${esc(e.message)}</p>`); });
};

/* ---------- Fournisseurs : restes dus et règlements (v5.44) ---------- */
VUES.fournisseurs = () => {
  titre('Fournisseurs');
  const actif = ecranActif();
  afficher('<p class="doux">Chargement…</p>');
  apiOk('commandes').then((r) => {
    if (!actif()) return;
    const ouvertes = r.commandes.filter((c) => c.du && (c.du - c.paye > 0 || c.en_attente));
    const par = {}; ouvertes.forEach((c) => { (par[c.fournisseur] = par[c.fournisseur] || []).push(c); });
    const noms = Object.keys(par).sort();
    afficher(noms.length ? noms.map((n) => {
      const l = par[n], reste = l.reduce((t, c) => t + c.du - c.paye, 0);
      return `<div class="carte"><div class="ligne"><b>${esc(n)}</b><b>${fmt(reste)} ${SYMB} à régler</b></div>${l.map((c) => `<div class="ligne"><span>${dateFr(c.cree_le)} · dû ${fmt(c.du)} · payé ${fmt(c.paye)}${c.en_attente ? ` · en attente ${fmt(c.en_attente)}` : ''}</span>
        ${c.du - c.paye - c.en_attente > 0 ? `<button class="btn" data-rg="${esc(c.id)}">Régler</button>` : `<span class="badge">${esc(LIB_PAIE[c.statut_paiement])}</span>`}</div>`).join('')}</div>`;
    }).join('') : '<div class="carte"><p>Aucun reste dû aux fournisseurs.</p></div>');
    surClic('[data-rg]', (el) => action(el, async () => { if (await reglerCommande(r.commandes.find((x) => x.id === el.dataset.rg))) rafraichir(); }));
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};

/* ---------- Relevé et historique ---------- */
VUES.releve = (p) => {
  titre('Relevé de carte');
  afficher('<p class="doux">Chargement…</p>');
  apiOk('releve_carte', { carte_id: p.carte }).then((r) => {
    const k = r.carte; const st = k.etat;
    const peutAnnuler = estRole('CHEF', 'ADMIN');
    const cfgAnn = (D().agence || {}).annulation || {};
    const jourLibre = (o) => cfgAnn.jour_libre && (cfgAnn.jour_types || []).includes(o.type) && String(o.date_serveur).slice(0, 10) === aujourdhui();
    const fluxAnn = ((D().agence || {}).annulation || {}).flux === 'DEMANDE';
    const direct = (o) => estRole('ADMIN') || (peutAnnuler && (o.utilisateur !== moi().login || o.statut === 'ANOMALIE'));   // v6.04 : le chef passe par une demande pour ses propres saisies
    afficher(`<div class="carte"><b>${esc(r.client.nom)} ${esc(r.client.prenom || '')}</b>
      <div class="doux">${esc(k.libelle)} · carte ${esc(k.id)} · carnet ${esc(k.carnet_id)} · ${esc(libCarte(k))}</div>
      <div class="doux">Du ${dateFr(k.date_debut)} au ${dateFr(k.date_fin)} · mise ${fmt(k.mise_tontine)}${k.mise_epargne ? ' + ' + fmt(k.mise_epargne) : ''}</div>
      <table style="margin-top:8px">
        <tr><td>Position (PCN)</td><td class="n">${st.pcn}/${k.nb_echeances}</td></tr>
        <tr><td>Cotisé tontine</td><td class="n">${fmt(st.cotise_tontine)}</td></tr>
        ${k.mise_epargne ? `<tr><td>Cotisé épargne</td><td class="n">${fmt(st.cotise_epargne)}</td></tr>` : ''}
        <tr><td>Retard</td><td class="n">${fmt(st.retard)}</td></tr>
        <tr><td>Commission${k.mise_epargne ? ' (tontine + épargne)' : ''}</td><td class="n">${fmt(st.commission)}</td></tr>
        <tr><td><b>À débourser</b></td><td class="n"><b>${fmt(st.a_debourser)}</b></td></tr>
        ${k.mise_epargne ? `<tr><td>Épargne nette</td><td class="n">${fmt(st.epargne_nette)}</td></tr>` : ''}
      </table></div>
      ${(() => { const sf = souffranceCarte(k, st); return sf.montant ? `<div class="alerte ${sf.en ? 'rouge' : ''}">Reste à devoir de l'avance : <b>${fmt(sf.montant)} ${SYMB}</b>${sf.en ? ' · en souffrance depuis ' + sf.jours + ' jour(s)' : ''}</div>` : ''; })()}
      <h3>Opérations</h3>
      <table><tr><th>Date</th><th>Opération</th><th class="n">Montant</th>${peutAnnuler || fluxAnn ? '<th></th>' : ''}</tr>
      ${r.operations.map((o) => `<tr><td>${dateFr(o.date_terrain)}</td><td>${esc(TYPE_LIBELLE[o.type] || o.type)}<div class="doux">${esc(o.recu || '')} · ${esc(STATUT_LIBELLE[o.statut] || o.statut)}${o.motif ? ' · ' + esc(o.motif) : ''}</div></td>
        <td class="n">${fmt(o.montant)}</td>${direct(o) ? `<td>${o.statut !== 'ANNULEE' && o.type !== 'ANNULATION' ? `<button class="btn second" data-ann="${esc(o.guid)}">Annuler</button>` : ''}</td>` : fluxAnn || peutAnnuler ? `<td>${fluxAnn && o.type !== 'ANNULATION' && ['VALIDE', 'ANOMALIE'].includes(o.statut) && o.utilisateur === moi().login ? (jourLibre(o) ? `<button class="btn second" data-adj="${esc(o.guid)}">Annuler (aujourd'hui)</button>` : `<button class="btn second" data-dan="${esc(o.guid)}">Demander l'annulation</button>`) : ''}</td>` : ''}</tr>`).join('')}</table>
      <button class="btn second plein" id="imp">Imprimer le relevé</button>`);
    surClic('[data-adj]', (el) => action(el, async () => {
      const motif = prompt('Motif de l\'annulation (obligatoire) :');
      if (!motif) return;
      await apiAnnuler('annulation_directe', { guid: uuid(), cible: el.dataset.adj, motif });
      toast('Opération annulée'); await synchroniser(true); rafraichir();
    }));
    surClic('[data-dan]', (el) => action(el, async () => {
      const motif = prompt('Motif de la demande d\'annulation (obligatoire) :');
      if (!motif) return;
      await apiOk('annulation_demander', { guid: uuid(), cible: el.dataset.dan, motif });
      toast('Demande envoyée', 5000); rafraichir();
    }));
    surClic('[data-ann]', (el) => action(el, async () => {
      const motif = prompt('Motif de l\'annulation (obligatoire) :');
      if (!motif) return;
      await apiAnnuler('annuler', { guid: uuid(), cible: el.dataset.ann, motif });
      toast('Opération annulée'); await synchroniser(true); rafraichir();
    }));
    surClic('#imp', () => {
      const rec = { guid: 'rel', type: 'RELEVE', date: dateHeureLocale(), recu: k.id, client: `${r.client.nom} ${r.client.prenom || ''}`, montant: st.cotise_tontine + st.cotise_epargne,
        statut: 'VALIDE', carte_id: k.id, pcn: st.pcn, nb: k.nb_echeances, retard: st.retard, code_collecteur: moi().code_collecteur,
        extra: [['À débourser', fmt(st.a_debourser)]].concat(r.operations.filter((o) => o.statut !== 'ANNULEE').map((o) => [`${dateFr(o.date_terrain).slice(0, 5)} ${(TYPE_LIBELLE[o.type] || o.type).slice(0, 12)}`, fmt(o.montant)])) };
      imprimerRecu(rec);
    });
  }).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
};

VUES.historique = (p) => {
  titre('Historique des cartes');
  afficher('<p class="doux">Chargement…</p>');
  apiOk('cartes_client', { client_id: p.client }).then((r) => {
    afficher(r.cartes.length ? r.cartes.reverse().map((k) => `<button class="tuile" style="width:100%;margin:6px 0" data-k="${esc(k.id)}"><b>${esc(k.libelle)} · ${esc(k.id)}</b>
      <span>${dateFr(k.date_debut)} → ${dateFr(k.date_fin)} · ${esc(libCarte(k))} · cotisé ${fmt(k.etat.cotise_tontine + k.etat.cotise_epargne)}</span></button>`).join('') : '<p class="doux">Aucune carte.</p>');
    surClic('[data-k]', (el) => aller('releve', { carte: el.dataset.k }));
  }).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
};

/* ---------- Déboursement ---------- */
VUES.debourser = (p) => {
  titre('Déboursement');
  afficher('<p class="doux">Chargement…</p>');
  apiOk('releve_carte', { carte_id: p.carte }).then((r) => {
    const k = r.carte; const st = k.etat;
    if (st.pleine) titre('Demande de déboursement');
    const flux = ((D().agence || {}).deboursement || {}).flux === 'DEMANDE', payer = !!p.demande, envoi = flux && !payer;   // v5.7 : demande puis paiement
    if (envoi) titre('Demande de déboursement'); else if (payer) titre('Paiement du déboursement demandé');
    const anticipe = !st.pleine;                    // carte bouclée : aucun frais ni pénalité
    const finIncomplete = !!st.terminee && !st.pleine;   // v5.3 : carte terminée non pleine : retenues selon le paramètre de l'agence
    const regleFin = k.regle_fin_incomplete || 'PENALITE';
    const avances = Number(k.avances) || 0;
    const plafond = Math.max(0, Math.floor((Number(st.deboursement_brut || k.deboursement_brut) || 0) * (Number(k.avance_plafond_pct) || 0) / 100) - avances);
    const penDe = (base) => (k.penalite_type === 'FIXE' ? Number(k.penalite_valeur) : k.penalite_type === 'POURCENT' ? Math.round(base * Number(k.penalite_valeur) / 100) : 0) || 0;
    let mode = anticipe ? 'RETRAIT_ANTICIPE' : 'BOUCLE';
    const minAv = Number(r.client && r.client.deboursement_pcn_min), avanceAuto = anticipe && !finIncomplete && !p.demande && minAv >= 0 && Number(st.pcn) >= minAv && plafond > 0;   // v5.73 : jours payés atteints, plafond disponible : « Avance » est proposée d'office
    if (avanceAuto) mode = 'DEMANDE';
    if (payer) mode = p.dmode === 'AVANCE' ? 'DEMANDE' : p.dmode === 'RETRAIT_ANTICIPE' ? 'RETRAIT_ANTICIPE' : 'BOUCLE';
    const rg = (D().agence || {}).restitution || { defaut: 'TONTINE', flux: true, permis: true };
    const demandeEp = payer && p.drest && p.drest !== 'TONTINE';
    const restituable = Math.max(0, soldeEpargneLocal(client(k.client_id) || r.client || {}));
    const rsInit = !rg.permis ? 'TONTINE' : payer && p.drest ? p.drest : (rg.defaut || 'TONTINE'), emInit = payer && p.dem !== undefined && p.dem !== '' ? p.dem : '';
    const rsChoix = () => { const e = document.querySelector('input[name="rs"]:checked'); return mode === 'DEMANDE' || !e ? 'TONTINE' : e.value; };
    const bloque = demandeEp && !rg.permis;
    const envoiEff = () => envoi || (!payer && rsChoix() !== 'TONTINE' && !!rg.flux);
    const detail = () => {
      if (mode === 'DEMANDE') {
        const m = Math.floor(Number((document.getElementById('dm') || {}).value) || 0);
        const fs = m > 0 ? agnFraisService(k, { a_debourser: m, deboursement_brut: m }) : 0;
        return `<table style="margin-top:8px">
          <tr><td>Montant de l'avance</td><td class="n">${fmt(m)}</td></tr>
          <tr><td>Frais de service</td><td class="n">− ${fmt(fs)}</td></tr>
          <tr><td><b>À verser au client</b></td><td class="n"><b>${fmt(Math.max(0, m - fs))}</b></td></tr>
          <tr><td class="doux">Plafond de l'avance</td><td class="n doux">${fmt(plafond)}</td></tr></table>
          <div class="alerte">La carte reste active. Le client rembourse avec ses cotisations à venir ; à la fin de la carte, ces avances (déjà ${fmt(avances)}) sont déduites de la cotisation nette.</div>`;
      }
      const base = Math.max(0, st.a_debourser - avances), pen = mode === 'BOUCLE' || (finIncomplete && regleFin === 'AUCUNE') ? 0 : penDe(st.a_debourser);
      const fsFin = finIncomplete && regleFin === 'PENALITE_ET_FRAIS' ? agnFraisService(k, { a_debourser: st.a_debourser, deboursement_brut: st.deboursement_brut }) : 0;
      return `<table style="margin-top:8px">
        <tr><td>Cotisé tontine</td><td class="n">${fmt(st.cotise_tontine)}</td></tr>
        <tr><td>Commission tontine</td><td class="n">− ${fmt(st.commission_tontine)}</td></tr>
        ${avances ? `<tr><td>Avances sur cotisations déjà versées</td><td class="n">− ${fmt(avances)}</td></tr>` : ''}
        ${pen ? `<tr><td>Pénalité (retrait avant la fin${k.retenues_compte === 'EPARGNE' ? ', prise sur l\'épargne' : ''})</td><td class="n">− ${fmt(pen)}</td></tr>` : ''}
        ${fsFin ? `<tr><td>Frais de service</td><td class="n">− ${fmt(fsFin)}</td></tr>` : ''}
        ${st.frais_tontine ? `<tr><td>Frais pris sur la tontine</td><td class="n">− ${fmt(st.frais_tontine)}</td></tr>` : ''}
        <tr><td><b>À verser au client</b> <span class="doux">(avant dette éventuelle)</span></td><td class="n"><b>${fmt(Math.max(0, base - (k.retenues_compte === 'EPARGNE' ? 0 : pen + fsFin)))}</b></td></tr>
        ${k.mise_epargne ? `<tr><td>Épargne cotisée</td><td class="n">${fmt(st.cotise_epargne)}</td></tr><tr><td>Commission épargne</td><td class="n">− ${fmt(st.commission_epargne)}</td></tr><tr><td>Épargne nette (reste sur son compte épargne)</td><td class="n">${fmt(st.epargne_nette)}</td></tr>` : ''}
      </table>
      ${mode === 'BOUCLE' ? '<div class="alerte">Demande de déboursement d\'une carte clôturée : cotisation nette, aucun frais de service, aucune pénalité.</div>' : (finIncomplete ? `<div class="alerte rouge">Carte terminée non entièrement cotisée : ${regleFin === 'AUCUNE' ? 'aucune retenue' : regleFin === 'PENALITE_ET_FRAIS' ? 'pénalité et frais de service' : 'pénalité seule, pas de frais de service'} (politique de l\'agence).</div>` : '<div class="alerte rouge">Retrait avant la fin de la carte : la pénalité de l\'agence s\'applique, pas de frais de service.</div>')}`;
    };
    afficher(`<div class="carte"><b>${esc(r.client.nom)} ${esc(r.client.prenom || '')}</b><div class="doux">${esc(k.libelle)} · carte ${esc(k.id)}</div>
      ${anticipe && !finIncomplete ? `<div style="margin:8px 0"><label><input type="radio" name="md" value="RETRAIT_ANTICIPE" ${avanceAuto ? '' : 'checked'}> Retrait anticipé, le client arrête</label><br>
        <label><input type="radio" name="md" value="DEMANDE" ${avanceAuto ? 'checked' : ''}> Avance sur cotisations, le client continue</label></div>
        <div id="zdm" ${avanceAuto ? '' : 'hidden'}><label>Montant de l'avance${estRole('ADMIN') ? '' : ' (fixé au plafond)'}<input id="dm" type="number" inputmode="numeric" min="1" max="${plafond}" value="${plafond}" ${estRole('ADMIN') ? '' : 'readonly'} placeholder="max ${fmt(plafond)}"></label>${estRole('ADMIN') ? '<div class="doux">Vous pouvez diminuer ce montant, jamais le dépasser.</div>' : ''}</div>` : ''}
      ${demandeEp && !rg.permis ? '<div class="alerte rouge">Cette demande rend de l\'épargne au client : vous n\'avez pas le droit de payer une restitution d\'épargne.</div>' : ''}
      ${rg.permis && (restituable > 0 || payer) ? `<div id="zrs" class="carte" style="margin:8px 0"><b>Rendre au client</b>
        ${[['TONTINE', 'La tontine seule'], ['LES_DEUX', 'La tontine et l\'épargne'], ['EPARGNE', 'L\'épargne seule (la tontine nette est versée à son compte épargne)']].map(([v, l]) => `<label style="display:flex;align-items:center;gap:10px;margin:6px 0"><input type="radio" name="rs" value="${v}" style="width:auto;flex:none" ${v === rsInit ? 'checked' : ''}><span>${l}</span></label>`).join('')}
        <div id="zem" hidden><label>Épargne rendue (solde positif : ${fmt(restituable)} ${SYMB})<input id="em" type="number" inputmode="numeric" min="0" max="${restituable}" value="${emInit}" placeholder="max ${fmt(restituable)}"></label>
        ${rg.flux ? '<div class="doux">Rendre de l\'épargne passe par une demande validée par le chef, puis payée en caisse.</div>' : ''}</div></div>` : ''}
      <div id="det">${detail()}</div>
      ${envoi ? '<div class="alerte">La demande sera validée par un chef d\'agence, puis le décaissement par un chef, avant le paiement en caisse. Sans réponse en 24 h, elle est rejetée.</div>' : ''}
      ${cfgPhotos().actif && !envoi ? champPhoto('justif', 'Photo du justificatif (signature, pièce…)', justifRequis(st.a_debourser)) : ''}
      <button class="btn plein" id="ok">${envoi ? 'Envoyer la demande' : 'Payer et imprimer le reçu'}</button></div>`);
    PH.tmp = {}; brancherPhotos();
    const maj = () => {
      document.getElementById('det').innerHTML = detail(); const z = document.getElementById('zdm'); if (z) z.hidden = mode !== 'DEMANDE';
      const zr = document.getElementById('zrs'); if (zr) zr.hidden = mode === 'DEMANDE';
      const ze = document.getElementById('zem'); if (ze) ze.hidden = rsChoix() === 'TONTINE';
      const bt = document.getElementById('ok'); if (bt) { bt.textContent = envoiEff() ? 'Envoyer la demande' : 'Payer et imprimer le reçu'; bt.disabled = bloque; }
    };
    document.querySelectorAll('input[name="rs"]').forEach((el) => el.addEventListener('change', maj));
    maj();
    document.querySelectorAll('input[name="md"]').forEach((el) => el.addEventListener('change', () => { mode = el.value; maj(); }));
    const dm = document.getElementById('dm'); if (dm) dm.addEventListener('input', maj);
    if (payer) {
      document.querySelectorAll('input[name="md"]').forEach((el) => { el.checked = el.value === mode; el.disabled = true; });
      if (dm) { dm.value = p.dmontant || ''; dm.readOnly = true; } maj();
    }
    surClic('#ok', (b) => action(b, async () => {
      const rs = rsChoix(), em = (document.getElementById('em') || {}).value, envoi = envoiEff();
      const montant = mode === 'DEMANDE' ? Math.floor(Number((document.getElementById('dm') || {}).value) || 0) : 0;
      if (mode === 'DEMANDE' && !(montant > 0)) throw new Error('Saisissez le montant de l\'avance sur cotisations');
      if (mode === 'DEMANDE' && montant > plafond) throw new Error('Plafond de l\'avance sur cotisations : ' + fmt(plafond) + ' ' + SYMB + '');
      const montantJustif = mode === 'DEMANDE' ? montant : st.a_debourser;
      if (!envoi && justifRequis(montantJustif) && !PH.tmp.justif) throw new Error('La photo du justificatif est obligatoire pour ce montant');
      if (!confirm(envoi ? 'Envoyer la demande au chef d\'agence ?' : 'Confirmer le paiement au client ?')) return;
      let exo = null;
      if (estRole('ADMIN') && !envoi && !payer && mode !== 'DEMANDE' && !st.pleine && penDe(st.a_debourser) > 0 && confirm('Exonérer la pénalité de ' + fmt(penDe(st.a_debourser)) + ' ' + SYMB + ' ? (OK = exonérer, Annuler = la retenir)')) {
        const mo = prompt('Motif de l\'exonération (obligatoire) :'); if (!mo) return;
        exo = { exonerer_penalite: true, motif_exo: mo };
      }
      const g = uuid();
      if (envoi) {
        const dr = await apiOk('demande_deb_creer', { guid: g, carte_id: k.id, mode: mode === 'DEMANDE' ? 'AVANCE' : mode === 'BOUCLE' ? 'DEBOURSEMENT' : 'RETRAIT_ANTICIPE', montant, restitution: rs !== 'TONTINE' ? rs : undefined, epargne_montant: rs !== 'TONTINE' && em !== '' ? em : undefined });
        toast(dr.message, 5000); aller('demandes_deb', {}, true); return;
      }
      const res = payer ? await apiOk('demande_deb_payer', { id: p.demande, guid: g, restitution: rs, epargne_montant: rs !== 'TONTINE' && em !== '' ? em : undefined })
        : await apiOk('debourser', mode === 'DEMANDE' ? { guid: g, carte_id: k.id, mode: 'DEMANDE', montant } : Object.assign({ guid: g, carte_id: k.id, mode: anticipe ? 'RETRAIT_ANTICIPE' : undefined, anticipe, restitution: rs, epargne_montant: rs !== 'TONTINE' && em !== '' ? em : undefined }, exo || {}));
      const c = client(k.client_id) || r.client;
      const extra = mode === 'DEMANDE'
        ? [['Avance sur cotisations', fmt(res.demande)], ['Frais de service', fmt(res.frais_service)], ['Total des avances sur la carte', fmt(res.avances_total)]]
        : [['Cotisé tontine', fmt(res.etat.cotise_tontine)], ['Commission tontine', fmt(res.etat.commission_tontine)]].concat(avances ? [['Avances déjà versées', fmt(avances)]] : [])
          .concat(res.penalite ? [['Pénalité' + (res.retenues_sur_epargne ? ' (épargne)' : ''), fmt(res.penalite)]] : res.penalite_exoneree ? [['Pénalité exonérée', fmt(res.penalite_exoneree)]] : [])
          .concat(res.dette_remboursee ? [['Dette remboursée', fmt(res.dette_remboursee)]] : []).concat(res.dette_restante ? [['Reste à devoir', fmt(res.dette_restante)]] : [])
          .concat(res.etat.cotise_epargne ? [['Commission épargne', fmt(res.etat.commission_epargne)]] : []).concat(res.epargne_restituee ? [['Épargne rendue au client', fmt(res.epargne_restituee)]] : []).concat(res.tontine_vers_epargne ? [['Tontine versée à son compte épargne', fmt(res.tontine_vers_epargne)]] : []).concat([['Solde épargne', fmt(res.solde_epargne)]]);
      const op = res.operation || {};   // v6.08 : numéro, montant et date enregistrés par l'agence, pour que le QR se vérifie
      S.recus[g] = { guid: g, recu: op.recu, qr: agnQrRecu(op.recu, op.montant, k.id, op.date, S.session.secret_recu), type: 'DEBOURSEMENT', date: dateHeureLocale(), statut: op.statut || 'VALIDE', montant: res.net + (res.epargne_restituee || 0), login: moi().login,
        code_collecteur: moi().code_collecteur, client: `${c.nom} ${c.prenom || ''}`, client_tel: c.telephone, carte_id: k.id, carnet: k.carnet_numero,
        libelle: (mode === 'DEMANDE' ? 'Avance sur cotisations - ' : mode === 'BOUCLE' ? 'Demande de déboursement - ' : finIncomplete ? 'Retrait (carte terminée, non remplie) - ' : 'Retrait anticipé - ') + k.libelle, extra };
      await sauver('recus'); await enregistrerPhotosChoisies([['justif', 'JUSTIFICATIF', g]]); await synchroniser(true);
      aller('recu', { guid: g, imprimer: true }, true);
    }));
  }).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
};

/* ---------- Caisse ---------- */
VUES.caisses = () => {
  titre('Caisses');
  const cs = D().caisses || [];
  afficher(`<table><tr><th>Personne</th><th class="n">Solde</th><th class="n">Disponible</th></tr>${cs.map((x) => `<tr><td>${esc(x.nom)}<div class="doux">${ROLE_LIBELLE[x.role] || ''}</div></td><td class="n">${fmt(x.solde)}</td><td class="n">${fmt(x.disponible === undefined ? x.solde : x.disponible)}${x.bloque ? `<div class="doux">${fmt(x.bloque)} bloqués</div>` : ''}</td></tr>`).join('')}
    <tr><td><b>Total</b></td><td class="n"><b>${fmt(cs.reduce((s, x) => s + x.solde, 0))}</b></td><td></td></tr></table>
    <p class="doux">Soldes à la dernière synchronisation (${dateFr(S.derniereSync)}).</p>`);
};

/* ---------- Chef / admin ---------- */
VUES.tableau = () => {
  titre('Tableau de bord');
  afficher('<p class="doux">Chargement…</p>');
  apiOk('tableau').then((r) => {
    const t = r.tableau;
    const tuile = (l, v) => `<div class="carte"><div class="doux">${l}</div><div class="gros">${v}</div></div>`;
    afficher(`<div class="grille">${tuile('Cotisations du jour', fmt(t.cotisations_jour))}${tuile('Cotisations du mois', fmt(t.cotisations_mois))}
      ${tuile('Cartes actives', t.cartes_actives)}${tuile('Cartes en retard', t.cartes_en_retard)}
      ${tuile('Encours tontine', fmt(t.encours_tontine))}${tuile('Encours épargne', fmt(t.encours_epargne))}
      ${tuile('Retard total', fmt(t.retard_total))}${tuile('Anomalies', t.anomalies)}
      ${tuile('Commissions encaissées (mois)', fmt(t.commissions_mois))}${tuile('Commissions à venir', fmt(t.commissions_a_venir))}
      ${tuile('Frais du mois', fmt(t.frais_mois))}${tuile('Pénalités et frais de service', fmt(t.penalites_mois))}
      ${tuile('Dépenses du mois', fmt(t.depenses_mois))}${tuile('Marge du mois', fmt(t.marge_mois))}
      ${tuile('Déboursé ce mois', fmt(t.deboursements_mois))}${tuile('Dépenses à valider', t.depenses_en_attente)}
      ${tuile('Dettes des clients', fmt(t.dettes_clients))}${tuile('Transferts en attente', t.transferts_en_attente + (t.transferts_en_retard ? ` <span class="badge rouge">${t.transferts_en_retard} en retard</span>` : ''))}
      ${tuile('Arrêtés à valider', t.arretes_a_valider)}</div>
      ${t.arretes_manquants && t.arretes_manquants.length ? `<div class="alerte rouge">Arrêtés de caisse manquants : ${t.arretes_manquants.map((m) => `${esc(nomUtil(m.login))} le ${dateFr(m.jour)}`).join(', ')}</div>` : ''}
      <p class="doux">Commission encaissée : dès que les mises versées couvrent les prélèvements du produit. « À venir » : cartes en cours qui ont déjà au moins une mise.</p>
      <h3>Collecte du jour par collecteur</h3><table>${Object.keys(t.par_collecteur).map((k) => `<tr><td>${esc(k)}</td><td class="n">${fmt(t.par_collecteur[k])}</td></tr>`).join('') || '<tr><td class="doux">Aucune</td></tr>'}</table>
      <h3>Caisses</h3><table>${t.caisses.map((x) => `<tr><td>${esc(x.nom)}</td><td class="n">${fmt(x.solde)}${x.bloque ? `<div class="doux">${fmt(x.bloque)} bloqués</div>` : ''}</td></tr>`).join('')}</table>`);
  }).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
};

VUES.anomalies = () => {
  titre('Anomalies');
  const an = D().anomalies || [];
  const cl = (id) => client(id) || { nom: id, prenom: '' };
  afficher(an.length ? an.map((o) => `<div class="carte"><div class="ligne"><b>${esc(cl(o.client_id).nom)} ${esc(cl(o.client_id).prenom || '')}</b><span>${fmt(o.montant)} ${SYMB}</span></div>
    <div class="doux">${esc(TYPE_LIBELLE[o.type])} · ${esc(o.recu)} · ${dateFr(o.date_terrain)} · ${esc(o.utilisateur)}</div>
    <div class="alerte rouge">${esc(o.motif)}</div>
    <div class="liste-boutons"><button class="btn" data-rv="${esc(o.guid)}">Régulariser</button><button class="btn second" data-an="${esc(o.guid)}">Annuler (rembourser)</button></div></div>`).join('')
    : '<p class="doux">Aucune anomalie. 👍</p>' + `<p class="doux">Liste à la dernière synchronisation (${dateFr(S.derniereSync)}).</p>`);
  surClic('[data-rv]', (el) => action(el, async () => { await apiOk('revalider', { guid: el.dataset.rv }); toast('Opération régularisée'); await synchroniser(true); rafraichir(); }));
  surClic('[data-an]', (el) => action(el, async () => {
    const motif = prompt('Motif de l\'annulation (obligatoire) :'); if (!motif) return;
    await apiAnnuler('annuler', { guid: uuid(), cible: el.dataset.an, motif }); toast('Opération annulée'); await synchroniser(true); rafraichir();
  }));
};

VUES.utilisateurs = () => {
  titre('Utilisateurs');
  const us = D().utilisateurs || [];
  afficher(`<button class="btn second plein" id="nv">+ Nouvel utilisateur</button>
    ${us.map((u) => `<button class="tuile" style="width:100%;margin:6px 0" data-l="${esc(u.login)}"><b>${esc(u.nom)} ${u.actif === 'NON' ? '<span class="badge rouge">inactif</span>' : ''}</b>
    <span>${esc(u.login)} · ${ROLE_LIBELLE[u.role] || u.role} · ${esc(u.code_collecteur)}</span></button>`).join('')}`);
  surClic('#nv', () => aller('utilisateur', {}));
  surClic('[data-l]', (el) => aller('utilisateur', { login: el.dataset.l }));
};

VUES.utilisateur = (p) => {
  const u = (D().utilisateurs || []).find((x) => x.login === p.login) || {};
  titre(p.login ? 'Modifier un utilisateur' : 'Nouvel utilisateur');
  afficher(`<div class="carte">
    <label>Nom (prénom puis nom)</label><input id="nom" value="${esc(u.nom || '')}">
    <label>Code (identifiant de connexion et code sur les reçus)</label><input id="lg" value="${esc(p.login ? (u.code_collecteur || u.login) : '')}" ${p.login ? 'readonly' : ''} autocapitalize="characters" maxlength="8" placeholder="proposé à partir du nom">
    ${p.login ? '<div class="doux">Le code ne change plus après la création.</div>' : '<div class="doux" id="lgmsg">Saisissez le nom : un code est proposé (modifiable : 3 à 8 lettres ou chiffres, sans espace). Il doit être libre sur tout le système.</div>'}
    <label>Rôle</label><select id="role">${Object.keys(ROLE_LIBELLE).map((r) => `<option value="${r}" ${u.role === r ? 'selected' : ''}>${ROLE_LIBELLE[r]}</option>`).join('')}</select>
    <label>Téléphone</label><input id="tel" value="${esc(u.telephone || '')}">
    <label>Actif</label><select id="actif"><option>OUI</option><option ${u.actif === 'NON' ? 'selected' : ''}>NON</option></select>
    <label>Peut envoyer les confirmations de tous les clients</label><select id="conf"><option>NON</option><option ${u.envoi_confirmations ? 'selected' : ''}>OUI</option></select>
    ${(D().agence || {}).credit && D().agence.credit.actif ? `<label>Validateur groupe des crédits (2e validation)</label><select id="vg"><option value="">NON</option><option value="OUI" ${u.validateur_groupe ? 'selected' : ''}>OUI</option></select>` : ''}
    <label>Plafond de caisse (${SYMB})</label><input id="pl" inputmode="numeric" value="${esc(u.plafond_caisse === undefined ? '' : u.plafond_caisse)}" placeholder="par défaut du rôle">
    <div class="doux">Au-dessus de ce solde, les chefs sont alertés (les encaissements ne sont jamais bloqués). Vide : plafond par défaut du rôle (${fmt(((D().agence || {}).plafonds_caisse || {})[u.role || 'COLLECTEUR'] || 0)} ${SYMB} pour ce rôle ; 0 = aucun). 0 ici : aucune alerte pour cette personne.</div>
    <label>Peut générer un nouveau code PIN client</label><select id="prr"><option value="">Règle du rôle</option><option value="OUI" ${u.pin_reinit === 'OUI' ? 'selected' : ''}>Oui</option><option value="NON" ${u.pin_reinit === 'NON' ? 'selected' : ''}>Non</option></select>
    <label>Transfert de caisse : montant</label><select id="trg"><option value="">Règle du rôle</option>${['LIBRE', 'TOUT_LE_SOLDE', 'SOLDE_A_LAISSER'].map((x) => `<option value="${x}" ${u.transfert_regle === x ? 'selected' : ''}>${{ LIBRE: 'Libre', TOUT_LE_SOLDE: 'Tout le solde', SOLDE_A_LAISSER: 'Solde à laisser' }[x]}</option>`).join('')}</select>
    <label>Solde à laisser (${SYMB}, si « Solde à laisser »)</label><input id="trl" inputmode="numeric" value="${esc(u.transfert_laisser === undefined ? '' : u.transfert_laisser)}" placeholder="valeur du rôle">
    <label>${p.login ? 'Nouveau mot de passe (laisser vide pour ne pas changer)' : 'Mot de passe'}</label><input id="mdp" type="text" autocomplete="off">
    <button class="btn plein" id="ok">Enregistrer</button></div>`);
  if (!p.login) $('#nom').addEventListener('change', async () => {
    const nom = $('#nom').value.trim(); if (!nom || $('#lg').dataset.saisi) return;
    try { const r = await apiOk('code_proposer', { nom }); $('#lg').value = r.code; $('#lgmsg').textContent = 'Code proposé : ' + r.code + ' (modifiable).'; }
    catch (e) { $('#lgmsg').textContent = e.message; }
  });
  if (!p.login) $('#lg').addEventListener('input', () => { $('#lg').dataset.saisi = '1'; });
  surClic('#ok', (b) => action(b, async () => {
    const telU = numeroConfirme($('#tel').value);
    const code = $('#lg').value.trim().toUpperCase();
    await apiOk('utilisateur_enregistrer', { utilisateur: { nouveau: !p.login, login: p.login || code.toLowerCase(), nom: $('#nom').value, role: $('#role').value, code_collecteur: code,
      telephone: telU, actif: $('#actif').value, mdp: $('#mdp').value, envoi_confirmations: $('#conf').value, validateur_groupe: $('#vg') ? $('#vg').value : undefined } });
    if ($('#pl').value.trim() !== String(u.plafond_caisse === undefined ? '' : u.plafond_caisse)) await apiOk('plafond_caisse_regler', { login: p.login || $('#lg').value.trim().toLowerCase(), valeur: $('#pl').value.trim() });
    if ($('#trg').value !== String(u.transfert_regle || '') || $('#trl').value.trim() !== String(u.transfert_laisser === undefined ? '' : u.transfert_laisser)) await apiOk('transfert_regle_regler', { login: p.login || $('#lg').value.trim().toLowerCase(), regle: $('#trg').value, laisser: $('#trl').value.trim() });
    if ($('#prr').value !== String(u.pin_reinit || '')) await apiOk('pin_reinit_regler', { login: p.login || $('#lg').value.trim().toLowerCase(), valeur: $('#prr').value });
    toast('Utilisateur enregistré'); await synchroniser(true); retour();
  }));
};

const CHAMPS_CONDITION = [
  ['code', 'Code (ex. TS31)'], ['libelle', 'Libellé'], ['type_produit', 'Type', ['TONTINE_SIMPLE', 'EPARGNE_TONTINE']],
  ['nb_echeances', 'Nombre d\'échéances (ex. 31 ou 372)'], ['jours_exclus', 'Jours exclus (0 = dimanche … 6 = samedi, séparés par des virgules)'],
  ['dates_exclues', 'Dates exclues (AAAA-MM-JJ, séparées par des virgules)'], ['prelev_tontine', 'Mises de commission sur la tontine'],
  ['prelev_epargne', 'Mises de commission sur l\'épargne'], ['mise_min_tontine', 'Mise tontine minimum'], ['mise_max_tontine', 'Mise tontine maximum'],
  ['mise_min_epargne', 'Mise épargne minimum'], ['mise_max_epargne', 'Mise épargne maximum'], ['regime_frais', 'Frais', ['OUVERTURE', 'CARNET', 'AUCUN']],
  ['montant_frais', 'Montant des frais'], ['cartes_par_carnet', 'Cartes par carnet'], ['multi_cartes', 'Plusieurs cartes en même temps', ['NON', 'OUI']],
  ['penalite_type', 'Pénalité carte non remplie', ['AUCUNE', 'FIXE', 'POURCENT']], ['penalite_valeur', 'Valeur de la pénalité (F ou %)'],
  ['frais_service_type', 'Frais de service au déboursement', ['AUCUN', 'FIXE', 'POURCENT', 'BAREME']],
  ['frais_service_valeur', 'Valeur : montant (FIXE), taux % arrondi à 5 ' + SYMB + ' (POURCENT), ou barème « 15000:250;30000:600;*:7300 »'],
  ['frais_service_base', 'Base du calcul', ['VERSE', 'BRUT', 'NET_WINDEV']],
  ['frais_paiement', 'Paiement des frais d\'ouverture / de carnet', ['ESPECES', 'TONTINE', 'EPARGNE']],
  ['retenues_compte', 'Pénalités et frais de service pris sur', ['TONTINE', 'EPARGNE']],
  ['date_effet', 'Date d\'effet (AAAA-MM-JJ)'], ['actif', 'Actif', ['OUI', 'NON']]
];

VUES.conditions = () => {
  titre('Produits et conditions');
  const cs = D().conditions || [];
  afficher(`<div class="alerte">Les contrats déjà ouverts gardent les conditions du jour de leur ouverture.</div>
    <button class="btn second plein" id="nv">+ Nouveau produit</button>
    ${cs.map((c) => `<button class="tuile" style="width:100%;margin:6px 0" data-c="${esc(c.code)}"><b>${esc(c.libelle)}</b><span>${esc(c.code)} · ${c.nb_echeances} échéances · commission ${c.prelev_tontine}${Number(c.prelev_epargne) ? '+' + c.prelev_epargne : ''} · frais ${esc(String(c.regime_frais).toLowerCase())}</span></button>`).join('')}
    <p class="doux">Les produits inactifs ou à date d'effet future ne sont pas listés ici : voir l'onglet Conditions du Google Sheet.</p>`);
  surClic('#nv', () => aller('condition', {}));
  surClic('[data-c]', (el) => aller('condition', { code: el.dataset.c }));
};

VUES.condition = (p) => {
  const c = (D().conditions || []).find((x) => x.code === p.code) || { date_effet: aujourdhui(), actif: 'OUI', jours_exclus: '0', cartes_par_carnet: 12 };
  titre(p.code ? 'Modifier le produit' : 'Nouveau produit');
  afficher(`<div class="carte">${CHAMPS_CONDITION.map(([k, l, opts]) => `<label>${esc(l)}</label>${opts
    ? `<select id="f_${k}">${opts.map((o) => `<option ${String(c[k]) === o ? 'selected' : ''}>${o}</option>`).join('')}</select>`
    : `<input id="f_${k}" value="${esc(c[k] === undefined ? '' : c[k])}" ${k === 'code' && p.code ? 'readonly' : ''}>`}`).join('')}
    <input type="hidden" id="f_moment_prelevement" value="FIN">
    <h3>Frais du produit</h3>
    <div class="doux">Liste vide : le produit garde le fonctionnement ci-dessus (régime et montant des frais). Dès qu'une ligne existe, la liste remplace ce réglage pour les nouveaux contrats. Exigible : pris en premier sur les versements, jusqu'à extinction. Dette : inscrite sur le compte tontine ou épargne du client, jamais prélevée sur les versements.</div>
    <div id="fl"></div>
    <button class="btn second" id="fadd">+ Ajouter un frais</button> <button class="btn second" id="fmod">Modèle : carnet exigible + ouverture en dette</button>
    <button class="btn plein" id="ok">Enregistrer</button></div>`);
  // v5.10 : éditeur de la liste de frais (R-042, R-043)
  let FR = []; try { FR = JSON.parse(c.frais_liste || '[]') || []; } catch (e) { FR = []; }
  const lireFrais = () => { document.querySelectorAll('#fl [data-fi]').forEach((el) => { FR[Number(el.dataset.fi)][el.dataset.fc] = el.value; }); };
  const sel = (i, ch, opts, lib) => `<select data-fi="${i}" data-fc="${ch}">${opts.map((o, j) => `<option value="${o}" ${FR[i][ch] === o ? 'selected' : ''}>${lib[j]}</option>`).join('')}</select>`;
  const dessinerFrais = () => {
    $('#fl').innerHTML = FR.map((f, i) => `<div class="carte"><div class="grille"><input data-fi="${i}" data-fc="code" value="${esc(f.code || '')}" placeholder="Code" ${f.code === 'OUVERTURE' || f.code === 'CARNET' ? 'readonly' : ''}><input data-fi="${i}" data-fc="libelle" value="${esc(f.libelle || '')}" placeholder="Nom"><input data-fi="${i}" data-fc="montant" inputmode="numeric" value="${esc(f.montant || '')}" placeholder="Montant (F)"></div>
      <label>Mode</label>${sel(i, 'mode', ['EXIGIBLE', 'DETTE'], ['Exigible (pris sur les versements)', 'Dette (inscrite au compte)'])}
      <label>Dû une fois par</label>${sel(i, 'condition', ['CLIENT', 'CARNET', 'CONTRAT', 'CARTE'], ['client (tous produits)', 'carnet', 'contrat', 'carte'])}
      <label>Compte de destination</label>${sel(i, 'compte', ['TONTINE', 'EPARGNE', 'FRAIS_AGENCE'], ['Compte tontine', 'Compte épargne', 'Frais de l\'agence'])}
      <button class="btn second" data-fdel="${i}">Retirer ce frais</button></div>`).join('') || '<div class="doux">Aucun frais dans la liste.</div>';
    surClic('[data-fdel]', (el) => { lireFrais(); FR.splice(Number(el.dataset.fdel), 1); dessinerFrais(); });
  };
  dessinerFrais();
  surClic('#fadd', () => { lireFrais(); FR.push({ code: '', libelle: '', montant: '', mode: 'EXIGIBLE', condition: 'CONTRAT', compte: 'FRAIS_AGENCE' }); dessinerFrais(); });
  surClic('#fmod', () => { FR = [{ code: 'CARNET', libelle: 'Carnet', montant: Number(c.montant_frais) || 500, mode: 'EXIGIBLE', condition: 'CARNET', compte: 'TONTINE' },
    { code: 'OUVERTURE', libelle: 'Frais d\'ouverture', montant: Number((D().agence || {}).frais_ouverture_montant) || 3500, mode: 'DETTE', condition: 'CLIENT', compte: 'EPARGNE' }]; dessinerFrais(); });
  surClic('#ok', (b) => action(b, async () => {
    const d = { moment_prelevement: 'FIN' };
    CHAMPS_CONDITION.forEach(([k]) => { d[k] = $('#f_' + k).value.trim(); });
    lireFrais(); d.frais_liste = JSON.stringify(FR.map((f) => ({ code: String(f.code || '').trim().toUpperCase(), libelle: f.libelle, montant: Number(f.montant), mode: f.mode, condition: f.condition, compte: f.compte })));
    await apiOk('condition_enregistrer', { condition: d });
    toast('Produit enregistré'); await synchroniser(true); retour();
  }));
};

/* ---------- Dépenses ---------- */
VUES.depense = () => {
  titre('Dépense');
  const cats = (D().categories || []).filter((c) => c.code !== 'ACHAT_FOURNISSEUR');   // les achats se règlent depuis « Fournisseurs »
  const pers = (D().utilisateurs || []).filter((u) => u.actif !== 'NON');
  afficher(`<div class="carte"><p class="doux">L'argent sort de votre caisse (solde à la dernière synchronisation : ${fmt(D().caisse)} ${SYMB}).</p>
    <label>Catégorie</label><select id="cat">${cats.map((c) => `<option value="${esc(c.code)}">${esc(c.libelle)}${c.plafond ? ` (jusqu'à ${fmt(c.plafond)} ${SYMB} sans validation)` : ''}${c.validation === 'OUI' ? ' — validation obligatoire' : ''}</option>`).join('')}</select>
    <label>Montant (F)</label><input id="m" class="montant" inputmode="numeric">
    <div id="info" class="alerte" hidden></div>
    <label>Bénéficiaire</label><input id="ben">
    <label>Imputer à</label><select id="imp"><option value="">L'agence (frais généraux)</option>${pers.map((u) => `<option value="${esc(u.login)}">${esc(u.nom)} (${ROLE_LIBELLE[u.role] || u.role})</option>`).join('')}</select>
    <label>N° de pièce justificative</label><input id="piece">
    <label>Motif</label><input id="mo">
    ${cfgPhotos().actif ? `<div id="blocph">${champPieces('pj', 'Justificatif (facture, reçu)', false)}</div>` : ''}
    <button class="btn plein" id="ok">Enregistrer et imprimer le bon</button></div>`);
  PH.tmp = {}; PH.pj = {}; brancherPieces();
  const majPh = () => { const l = $('#blocph label'); if (l) l.querySelector('span').textContent = justifRequis(Number($('#m').value) || 0) ? '(obligatoire)' : '(facultatif)'; };
  $('#m').addEventListener('input', majPh); majPh();
  const maj = () => {
    const c = cats.find((x) => x.code === $('#cat').value) || {}; const m = Number($('#m').value) || 0;
    const v = c.validation === 'OUI' || (c.plafond && m > c.plafond && role() !== 'ADMIN');
    $('#info').hidden = !v; $('#info').textContent = 'Cette dépense devra être validée par un chef d\'agence ou l\'administrateur avant de sortir de la caisse.';
  };
  ['#cat', '#m'].forEach((x) => $(x).addEventListener('input', maj)); maj();
  surClic('#ok', (b) => action(b, async () => {
    if (justifRequis(Number($('#m').value) || 0) && !(PH.pj.pj || []).length) throw new Error('Le justificatif (photo ou PDF) est obligatoire pour ce montant');
    const g = uuid();
    const c = cats.find((x) => x.code === $('#cat').value) || {};
    const r = await apiOk('depense_enregistrer', { guid: g, categorie: c.code, montant: Number($('#m').value), beneficiaire: $('#ben').value, imputation: $('#imp').value,
      piece: $('#piece').value, motif: $('#mo').value });
    S.recus[g] = { guid: g, recu: r.operation.recu, type: 'DEPENSE', date: dateHeureLocale(), statut: r.a_valider ? 'A_VALIDER' : 'VALIDE', montant: r.operation.montant,
      login: moi().login, code_collecteur: moi().code_collecteur, client: $('#ben').value || '—',
      extra: [['Catégorie', c.libelle], ['Pièce', $('#piece').value || '—'], ['Imputation', $('#imp').selectedOptions[0].textContent.slice(0, 18)], ['Motif', $('#mo').value.slice(0, 20)]] };
    await sauver('recus'); toast(r.message, 5000); await enregistrerPieces('pj', g); await synchroniser(true);
    aller('recu', { guid: g, imprimer: !r.a_valider }, true);
  }));
};

VUES.validations = () => {
  titre('Dépenses et retraits à valider');
  const l = D().depenses_en_attente || [];
  const rt = D().retraits_en_attente || [];
  const ctrl = D().controles_en_attente || [];
  const nom = (lg) => ((D().utilisateurs || []).find((u) => u.login === lg) || {}).nom || lg;
  const cat = (c) => ((D().categories || []).find((x) => x.code === c) || {}).libelle || c;
  const nomClient = (id) => { const c = client(id); return c ? `${c.nom} ${c.prenom || ''}`.trim() : id; };
  const boutons = (o, act) => {
    const c = o.circuit || null;
    const lib = { depense_decider: 'dep', retrait_decider: 'ret' }[act];
    const prog = c && c.avec_circuit ? `<div class="doux">${c.niveaux.map((n) => `Niveau ${n.niveau} (${libModeCircuit(n)}${n.approbateurs.map(esc).join(' / ')}) : ${n.ok ? '✔ ' + n.faits.map(esc).join(', ') : (n.niveau === c.courant ? 'en attente' : 'à venir')}`).join('<br>')}</div>` : '';
    const peut = c ? c.peut : o.utilisateur !== moi().login;
    let b = '';
    if (o.utilisateur === moi().login) b = '<span class="doux">Votre propre demande : un autre responsable doit décider.</span>';
    else if (peut) b = `<button class="btn" data-dec="${act}|${esc(o.guid)}|APPROUVER|0">Approuver</button><button class="btn danger" data-dec="${act}|${esc(o.guid)}|REJETER|0">Rejeter</button>`;
    else if (c && c.avec_circuit) b = '<span class="doux">Ce n\'est pas votre niveau de validation.</span>';
    if (c && c.arbitrage && o.utilisateur !== moi().login && !peut) b += `<button class="btn second" data-dec="${act}|${esc(o.guid)}|APPROUVER|1">Arbitrer : approuver</button><button class="btn second" data-dec="${act}|${esc(o.guid)}|REJETER|1">Arbitrer : rejeter</button>`;
    return prog + `<div class="liste-boutons">${b}</div>`;
  };
  afficher((l.length || rt.length || ctrl.length ? '' : `<p class="doux">Rien en attente (à la dernière synchronisation, ${dateFr(S.derniereSync)}).</p>`)
    + (ctrl.length ? '<h3>Double contrôle (à confirmer par une autre personne)</h3>' : '') + ctrl.map((o) => `<div class="carte"><div class="ligne"><b>${o.type === 'DEBOURSEMENT' ? 'Déboursement' : 'Recette diverse'}</b><span class="gros">${fmt(o.montant)}</span></div>
    <div class="doux">${dateFr(o.date_terrain)} · saisi par ${esc(nom(o.utilisateur))} · ${esc(o.recu)}${o.fractionnement === 'OUI' ? ' · <b>cumul au-dessus du seuil</b>' : ''}</div>
    <div>${esc(o.motif)}</div><div class="liste-boutons">${o.utilisateur === moi().login ? '<span class="doux">Votre propre opération : un autre responsable doit confirmer.</span>' : `<button class="btn" data-dec="controle_decider|${esc(o.guid)}|APPROUVER|0">Confirmer</button><button class="btn danger" data-dec="controle_decider|${esc(o.guid)}|REJETER|0">Rejeter</button>`}</div></div>`).join('')
    + (rt.length ? '<h3>Retraits d\'épargne</h3>' : '') + rt.map((o) => `<div class="carte"><div class="ligne"><b>${esc(nomClient(o.client_id))}</b><span class="gros">${fmt(Number(o.montant) + (Number(o.retenue) || 0))}</span></div>
    <div class="doux">${dateFr(o.date_terrain)} · demandé par ${esc(nom(o.utilisateur))} · ${esc(o.recu)}</div>
    <div>${o.carte_id && o.compte === 'TONTINE' ? `<b>Retrait partiel</b> sur la carte ${esc(o.carte_id)} · ` : ''}Le client reçoit ${fmt(o.montant)} ${SYMB}${Number(o.retenue) ? ` (frais ${fmt(o.retenue)} ${SYMB})` : ''}</div>${boutons(o, 'retrait_decider')}</div>`).join('')
    + (l.length ? '<h3>Dépenses</h3>' : '') + l.map((o) => `<div class="carte"><div class="ligne"><b>${esc(cat(o.categorie))}</b><span class="gros">${fmt(o.montant)}</span></div>
    <div class="doux">${dateFr(o.date_terrain)} · demandé par ${esc(nom(o.utilisateur))} · ${esc(o.recu)}</div>
    <div>${esc(o.motif)}${o.beneficiaire ? ' · bénéficiaire : ' + esc(o.beneficiaire) : ''}${o.piece ? ' · pièce ' + esc(o.piece) : ''}${o.imputation ? ' · imputée à ' + esc(nom(o.imputation)) : ''}</div>${boutons(o, 'depense_decider')}</div>`).join(''));
  if (navigator.onLine && estRole('ADMIN', 'CHEF')) apiOk('remb_avance_liste').then((r) => {
    if (!r.liste.length || !$('#vue')) return;
    const bloc = document.createElement('div');
    bloc.innerHTML = '<h3>Remboursements d\'avance par l\'épargne</h3>' + r.liste.map((x) => `<div class="carte"><div class="ligne"><b>${esc(x.client)}</b><span class="gros">${fmt(x.montant)}</span></div>
      <div class="doux">carte ${esc(x.carte_id)} · demandé par ${esc(nom(x.par))} · frais ${fmt(x.frais)} ${SYMB} pris sur l'épargne</div>
      ${x.peut_decider ? `<div class="liste-boutons"><button class="btn" data-rb="${esc(x.guid)}|APPROUVER">Approuver</button><button class="btn danger" data-rb="${esc(x.guid)}|REJETER">Rejeter</button></div>` : '<span class="doux">Votre propre demande : un autre responsable doit décider.</span>'}</div>`).join('');
    $('#vue').appendChild(bloc);
    surClic('[data-rb]', (el) => action(el, async () => {
      const [guid, dec] = el.dataset.rb.split('|'); let motif = '';
      if (dec === 'REJETER') { motif = prompt('Motif du rejet (obligatoire) :'); if (!motif) return; }
      await apiOk('remb_avance_decider', { guid, decision: dec, motif }); await synchroniser(true); aller('validations', {}, true);
    }));
  }).catch(() => {});
  surClic('[data-dec]', (el) => action(el, async () => {
    const [act, guid, dec, arb] = el.dataset.dec.split('|');
    let motif = '';
    if (dec === 'REJETER' || arb === '1') { motif = prompt(arb === '1' ? 'Motif de l\'arbitrage (obligatoire) :' : 'Motif du rejet (obligatoire) :'); if (!motif) return; }
    const r = await apiOk(act, { guid, decision: dec, motif, arbitrage: arb === '1' });
    toast(r.message || (dec === 'APPROUVER' ? (act === 'controle_decider' ? 'Opération confirmée' : act === 'retrait_decider' ? 'Retrait approuvé : payez le client' : 'Dépense approuvée') : 'Rejeté'), 5000);
    await synchroniser(true); rafraichir();
  }));
};

/* ---------- Droits personnels et circuits de validation (v2.1) ---------- */
VUES.photos = () => {
  titre('Photos');
  afficher('<div class="carte"><div class="doux">Chargement…</div></div>');
  apiOk('photos_resume').then((r) => {
    const nom = (id) => { const c = client(id); return c ? `${c.nom} ${c.prenom || ''}`.trim() : id; };
    afficher(`<div class="carte"><div class="ligne"><span>Photos enregistrées</span><b>${r.nb_photos}</b></div>
      <div class="ligne"><span>Poids total</span><b>${r.mo} Mo</b></div>
      <div class="ligne"><span>Stockage Google Drive utilisé</span><b>${r.drive_pct === null ? 'inconnu' : r.drive_pct + ' %'}</b></div>
      ${r.alerte ? `<div class="alerte rouge">Stockage à ${r.drive_pct} % (seuil ${r.seuil_pct} %) : pensez à basculer ce groupe vers son propre compte Google.</div>` : ''}
      ${photosEnAttenteHtml()}</div>
      ${r.clients_sans_photo.length ? `<div class="carte"><b>Clients sans photo (${r.clients_sans_photo.length})</b><div class="doux">${r.clients_sans_photo.slice(0, 40).map((i) => esc(nom(i))).join(', ')}</div></div>` : ''}
      ${r.clients_sans_piece.length ? `<div class="carte"><b>Clients sans pièce d'identité (${r.clients_sans_piece.length})</b><div class="doux">${r.clients_sans_piece.slice(0, 40).map((i) => esc(nom(i))).join(', ')}</div></div>` : ''}
      ${r.depenses_sans_justificatif.length ? `<div class="carte"><b>Dépenses ou déboursements sans justificatif (${r.depenses_sans_justificatif.length})</b></div>` : ''}`);
  }).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
};

VUES.transferts_ag = () => {
  const actif = ecranActif();
  titre('Transferts entre agences');
  afficher('<p class="doux">Chargement…</p>');
  apiOk('transferts_ag').then((r) => {
    if (!actif()) return;
    const ST = { EN_ROUTE: 'En route', RECU: 'Reçu', REFUSE: 'Refusé', RETOURNE: 'Refusé, argent rendu' };
    const ligne = (t) => {
      const entrant = t.vers === r.agence;
      return `<div class="carte"><div class="ligne"><b>${entrant ? 'De ' + esc(t.de_nom) : 'Vers ' + esc(t.vers_nom)}</b><span class="gros">${fmt(t.montant)} ${SYMB}</span></div>
        <div class="doux">${dateFr(t.cree_le)} · ${esc(t.motif)} · <b>${ST[t.statut] || esc(t.statut)}</b>${t.motif_decision ? ' · ' + esc(t.motif_decision) : ''}</div>
        ${entrant && t.statut === 'EN_ROUTE' ? `<div class="liste-boutons"><button class="btn" data-ta="${esc(t.id)}|ACCEPTER">Recevoir l'argent</button><button class="btn danger" data-ta="${esc(t.id)}|REFUSER">Refuser</button></div>` : ''}</div>`;
    };
    afficher(`<div class="carte"><p class="doux">Disponible dans votre caisse : <b>${fmt(r.dispo)} ${SYMB}</b>. Seulement entre agences actives du même groupe et de même devise ; un transfert validé ne se modifie plus (contre-opération seulement).
      Sans réponse après ${r.relance_heures} h, vous êtes alerté.${r.plafond ? ' Alerte au chef au-dessus de ' + fmt(r.plafond) + ' ' + SYMB + '.' : ''}</p>
      ${r.agences.length ? `<label for="tav">Agence destinataire</label><select id="tav">${r.agences.map((x) => `<option value="${esc(x.code)}">${esc(x.nom)}</option>`).join('')}</select>
      <label for="tam">Montant (${SYMB})</label><input id="tam" class="montant" inputmode="numeric">
      <label for="tamo">Motif</label><input id="tamo" value="Appoint de caisse">
      <button class="btn plein" id="taok">Envoyer</button>` : '<div class="alerte">Aucune autre agence du même groupe et de même devise.</div>'}</div>
      <h3>Transferts</h3>${r.transferts.length ? r.transferts.map(ligne).join('') : '<p class="doux">Aucun transfert.</p>'}`);
    const g = uuid();
    surClic('#taok', (b) => action(b, async () => {
      const x = await apiOk('transfert_ag_envoyer', { guid: g, vers: $('#tav').value, montant: Number($('#tam').value), motif: $('#tamo').value });
      toast(x.message, 6000); await synchroniser(true); aller('transferts_ag', {}, true);
    }));
    surClic('[data-ta]', (el) => action(el, async () => {
      const [id, dec] = el.dataset.ta.split('|'); let motif = '';
      if (dec === 'REFUSER') { motif = prompt('Motif du refus (obligatoire) :'); if (!motif) return; }
      const x = await apiOk('transfert_ag_decider', { id, decision: dec, motif });
      toast(x.message, 6000); await synchroniser(true); aller('transferts_ag', {}, true);
    }));
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};

/** v5.73 : l'éditeur AGN accorde l'archivage, la reprise et la santé, administrateur par administrateur. */
VUES.droits_agn = () => {
  const actif = ecranActif();
  titre('Droits AGN');
  afficher('<p class="doux">Chargement…</p>');
  apiOk('droits_agn_liste').then((r) => {
    if (!actif()) return;
    const lib = r.droits;
    afficher(`<div class="carte"><p class="doux">Par défaut, un administrateur n'a aucun de ces droits. Cochez ceux que vous lui accordez.</p>
      ${r.liste.map((x) => `<div class="carte"><b>${esc(x.nom || x.login)}</b> <span class="doux">${x.type === 'groupe' ? 'administrateur de groupe' + (x.groupe ? ' ' + esc(x.groupe) : '') : 'administrateur d\'agence'} · ${esc(x.login)}</span>
        ${Object.keys(lib).map((k) => `<label style="display:block"><input type="checkbox" data-dl="${esc(x.login)}" data-dk="${k}" ${x.droits.includes(k) ? 'checked' : ''}> ${esc(lib[k])}</label>`).join('')}</div>`).join('') || '<p class="doux">Aucun administrateur.</p>'}
      <div class="carte"><b>Administrateur de groupe pas encore entré dans cette agence</b>
        <label>Identifiant dans le Maître<input id="dgl" autocapitalize="none" placeholder="ex. jean"></label>
        ${Object.keys(lib).map((k) => `<label style="display:block"><input type="checkbox" data-dn="${k}"> ${esc(lib[k])}</label>`).join('')}
        <button class="btn second" id="dgo">Accorder</button></div></div>`);
    document.querySelectorAll('[data-dl]').forEach((el) => el.addEventListener('change', () => action(el, async () => {
      const l = el.dataset.dl, cases = [...document.querySelectorAll('[data-dl="' + l + '"]')];
      await apiOk('droits_agn_enregistrer', { login: l, droits: cases.filter((c) => c.checked).map((c) => c.dataset.dk) });
      toast('Droits enregistrés', 2500);
    })));
    surClic('#dgo', (b) => action(b, async () => {
      const l = $('#dgl').value.trim(); if (!l) throw new Error('Saisissez l\'identifiant de l\'administrateur de groupe');
      await apiOk('droits_agn_enregistrer', { login: l, droits: [...document.querySelectorAll('[data-dn]')].filter((c) => c.checked).map((c) => c.dataset.dn) });
      toast('Droits enregistrés', 2500); aller('droits_agn', {}, true);
    }));
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};

VUES.archivage = () => {
  const actif = ecranActif();
  titre('Archivage');
  afficher('<p class="doux">Chargement…</p>');
  apiOk('archivage_etat').then((r) => {
    if (!actif()) return;
    if (!r.voit_archivage) { afficher(`<div class="carte"><b>Santé du classeur</b>${r.sante ? `<div class="alerte ${r.sante.feu === 'ROUGE' ? 'rouge' : ''}"><b>${esc(r.sante.feu)}</b> — ${esc(r.sante.message)}</div>` : '<p class="doux">Aucune mesure reçue pour l\'instant.</p>'}</div>`); return; }
    const dn = r.dernier, total = r.tables.reduce((t, x) => t + x.a_archiver, 0);
    afficher(`<div class="carte"><p class="doux">Les anciennes lignes de ces tables partent vers un fichier Google Drive (un par année), jamais avant que la copie soit vérifiée. Les opérations des cartes terminées (périodes de caisse closes) sont archivées avec des reports mensuels : soldes inchangés, relevés lus dans l'archive. Les reçus et soldes ne bougent pas.
      Automatique le 1er du mois : <b>${r.actif ? 'activé' : 'désactivé'}</b> (réglage « archivage_actif » dans les paramètres).</p>
      <table><tr><th>Table</th><th>Lignes actives</th><th>Gardées (mois)</th><th>À archiver</th></tr>${r.tables.map((x) => `<tr><td>${esc(x.nom === 'Securite' ? 'Sécurité' : x.nom)}</td><td>${x.lignes}</td><td>${x.garder_mois}</td><td>${x.a_archiver}</td></tr>`).join('')}</table>
      ${dn ? `<div class="doux">Dernier archivage : ${dateFr(dn.date)} · ${dn.nb} ligne(s) en ${dn.duree_s} s · reste ${dn.reste}${dn.erreur ? ' · <b>' + esc(dn.erreur) + '</b>' : ''}</div>` : '<div class="doux">Aucun archivage fait pour l\'instant.</div>'}
      ${r.sante ? `<div class="alerte ${r.sante.feu === 'ROUGE' ? 'rouge' : ''}"><b>Santé du classeur : ${esc(r.sante.feu)}</b> — ${esc(r.sante.message)}</div>` : ''}
      ${r.peut_archiver ? '' : '<div class="doux">L\'archivage est décidé et lancé par AGN Finance. Vous recevez une alerte quand le classeur grossit.</div>'}
      <button class="btn plein" id="barch" ${total && r.peut_archiver ? '' : 'disabled'} ${r.peut_archiver ? '' : 'hidden'}>${dn && dn.reste > 0 ? 'Continuer l\'archivage' : 'Archiver maintenant'}</button>
      <div class="doux">Un lot par table à chaque clic ; il faut taper ARCHIVER pour confirmer.</div></div>`);
    surClic('#barch', (b) => action(b, async () => {
      if ((prompt('Tapez ARCHIVER pour lancer l\'archivage :') || '').trim() !== 'ARCHIVER') return;
      const x = await apiOk('archiver_lot', { confirmation: 'ARCHIVER' });
      toast(`${x.bilan.nb} ligne(s) archivée(s), reste ${x.bilan.reste}`, 5000);
      await synchroniser(true); aller('archivage', {}, true);
    }));
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};

const libModeCircuit = (n) => (n.mode === 'TOUS' ? 'tous : ' : n.mode === 'MAJORITE' ? `majorité, ${n.attendu} sur ${n.base} : ` : n.mode === 'POURCENT' ? `${n.seuil_pct} %, ${n.attendu} sur ${n.base} : ` : '');
const optionsMode = '<option value="UN">Un seul suffit</option><option value="TOUS">Tous doivent valider</option><option value="MAJORITE">Majorité</option><option value="POURCENT">Pourcentage</option>';
VUES.droits = () => {
  titre('Droits et validations');
  const actif = ecranActif();
  afficher('<p class="doux">Chargement…</p>');
  apiOk('droits').then((r) => {
    if (!actif()) return;
    const users = (D().utilisateurs || []).filter((u) => u.actif !== 'NON');
    const nomT = { PRET_RETRAIT: 'Retrait sur prêt', PRET_ENCAISSEMENT: 'Encaissement de prêt', OUVERTURE_CARTE: 'Création de carte', COTISATION: 'Cotisation (dépôt)', DEBOURSEMENT: 'Retrait ou déboursement de carte', DEPENSE: 'Dépense', RETRAIT_EPARGNE: 'Retrait d\'épargne', RESTITUTION_EPARGNE: 'Restitution d\'épargne au déboursement', PRODUIT_DIVERS: 'Recette diverse', VIREMENT_CLIENT: 'Virement entre clients', TG_VOIR: 'Tontine de groupe : voir', TG_CREER: 'Tontine de groupe : créer et régler', TG_MEMBRES: 'Tontine de groupe : gérer les membres', TG_ORDRE: 'Tontine de groupe : valider l\'ordre', TG_VERSEMENT: 'Tontine de groupe : enregistrer et valider un versement', TG_CAGNOTTE: 'Tontine de groupe : verser la cagnotte', TG_EXONERER: 'Tontine de groupe : exonérer une pénalité', TG_RESPONSABLE: 'Tontine de groupe : désigner un responsable', RELEVE_DETAILLE: 'Relevé du client : versions détaillées (compte, tontine, épargne)' };
    const nomC = { TOUS: 'Tous les comptes', EPARGNE: 'Épargne', EPARGNE_TONTINE: 'Épargne tontine', TONTINE_SIMPLE: 'Tontine simple', ADOGBE: 'Adogbè' };
    const nomB = (l) => l.startsWith('GROUPE:') ? 'Groupe ' + l.slice(7) : l.startsWith('ROLE:') ? 'Rôle ' + l.slice(5) : l;
    const circuits = {};
    r.circuits.filter((c) => c.type).forEach((c) => { const k = c.type + '|' + c.montant_min; (circuits[k] = circuits[k] || []).push(c); });
    afficher(`${r.admins_actifs < 2 ? '<div class="alerte rouge">Un seul administrateur actif : prévoyez au moins deux administrateurs (personne ne peut modifier ses propres droits).</div>' : ''}
      <h3>Droits (personnes, rôles et groupes)</h3><p class="doux">Sans règle sur une opération, chacun garde les droits de son rôle. Dès qu'une règle existe pour une opération, seuls les comptes qu'elle couvre sont permis. Une règle s'applique pendant sa période de validité.</p>
      <table><tr><th>Qui</th><th>Opération · compte</th><th></th></tr>${r.droits.filter((d) => d.login).map((d) => `<tr><td>${esc(nomB(d.login))}${d.actif === 'NON' ? ' <span class="badge rouge">inactive</span>' : ''}</td>
        <td>${esc(nomT[d.type] || d.type)} · <b>${esc(nomC[d.compte || 'TOUS'])}</b><div class="doux">${d.peut_faire === 'NON' ? 'interdit' : 'plafond ' + (Number(d.plafond) ? fmt(d.plafond) + ' ' + SYMB + '' : 'aucun') + ' · validation ' + esc(d.validation)}${d.du || d.au ? ` · ${esc(d.du || '…')} → ${esc(d.au || '…')}` : ''}${d.peut_autoriser ? ' · autorise : ' + esc(d.peut_autoriser) + (Number(d.plafond_autorisation) ? ' jusqu\'à ' + fmt(d.plafond_autorisation) + ' ' + SYMB + '' : '') : ''}</div></td>
        <td><button class="btn second" data-d="${esc(d.id)}">Modifier</button></td></tr>`).join('')}</table>
      <div class="carte" id="fd"><b id="fdt">Nouvelle règle</b><input type="hidden" id="did">
        <label for="dl">Qui (personne, rôle ou groupe)</label><select id="dl"><optgroup label="Personnes">${users.map((u) => `<option value="${esc(u.login)}">${esc(u.nom)} (${esc(u.login)})</option>`).join('')}</optgroup>
          <optgroup label="Rôles">${['COLLECTEUR', 'CAISSIER', 'CHEF', 'ADMIN'].map((x) => `<option value="ROLE:${x}">Rôle ${x}</option>`).join('')}</optgroup>
          ${r.groupes.length ? `<optgroup label="Groupes">${r.groupes.map((g) => `<option value="GROUPE:${esc(g.nom)}">Groupe ${esc(g.nom)}</option>`).join('')}</optgroup>` : ''}</select>
        <label for="dt">Opération</label><select id="dt">${r.types.map((t) => `<option value="${t}">${esc(nomT[t] || t)}</option>`).join('')}</select>
        <label for="dc">Sur quel compte</label><select id="dc">${r.comptes.map((c) => `<option value="${c}">${esc(nomC[c] || c)}</option>`).join('')}</select>
        <label for="df">Peut la faire</label><select id="df"><option>OUI</option><option>NON</option></select>
        <label for="dp">Plafond par opération (F, 0 = aucun)</label><input id="dp" inputmode="numeric" value="0">
        <label for="dv">Au-delà du plafond</label><select id="dv"><option value="AU_DELA">Soumettre à validation (dépenses et retraits) ou refuser</option><option value="NON">Refuser</option><option value="OUI">Toujours soumettre à validation</option></select>
        <label for="da">Peut autoriser les opérations des autres</label><select id="da"><option value="">Selon son rôle</option><option>OUI</option><option>NON</option></select>
        <label for="dpa">Plafond d'autorisation (F, 0 = aucun)</label><input id="dpa" inputmode="numeric" value="0">
        <div class="ligne"><div><label for="ddu">Du</label><input id="ddu" type="date"></div><div><label for="dau">Au</label><input id="dau" type="date"></div></div>
        <label for="dac">Règle active</label><select id="dac"><option>OUI</option><option>NON</option></select>
        <button class="btn plein" id="dok">Enregistrer</button></div>
      <h3>Groupes</h3><p class="doux">Une personne dans plusieurs groupes cumule leurs droits. Une règle personnelle l'emporte sur celle du groupe.</p>
      ${r.groupes.map((g) => `<div class="carte"><b>${esc(g.nom)}</b><div class="doux">${g.membres.length ? esc(g.membres.join(', ')) : 'Aucun membre'}</div>${g.en_ligne ? `<div class="alerte">En ligne obligatoire : ${Number(g.en_ligne_delai) === 0 ? 'strict (aucune saisie hors ligne)' : 'délai hors ligne de ' + esc(g.en_ligne_delai) + ' min'}</div>` : ''}
        <div class="liste-boutons"><button class="btn second" data-ge="${esc(g.id)}">Modifier</button><button class="btn danger" data-gs="${esc(g.id)}">Supprimer</button></div></div>`).join('') || '<p class="doux">Aucun groupe.</p>'}
      <div class="carte" id="fg"><b id="fgt">Nouveau groupe</b><input type="hidden" id="gid">
        <label for="gn">Nom du groupe</label><input id="gn" maxlength="40" placeholder="Caissiers tontine simple">
        <label for="gm">Membres (identifiants séparés par des virgules)</label><input id="gm" autocapitalize="none" placeholder="cai1, cai2">
        <label for="gel">En ligne obligatoire (les membres ne peuvent plus travailler hors ligne au-delà du délai)</label><select id="gel"><option value="NON">NON : comme avant</option><option value="OUI">OUI</option></select>
        <label for="gdl">Délai hors ligne autorisé, en minutes (0 = en ligne strict ; 30 par défaut)</label><input id="gdl" inputmode="numeric" value="30">
        <button class="btn plein" id="gok">Enregistrer le groupe</button></div>
      <h3>Circuits de validation</h3><p class="doux">Dépenses et retraits d'épargne. Chaque circuit s'applique à partir de son montant minimum (le plus haut qui convient est retenu). Approbateurs : rôles (CHEF, ADMIN, CAISSIER), identifiants, ou ADMIN_GROUPE.</p>
      ${Object.keys(circuits).map((k) => { const l = circuits[k].sort((a, b) => a.niveau - b.niveau); return `<div class="carte"><b>${esc(nomT[l[0].type] || l[0].type)} — dès ${fmt(l[0].montant_min)} ${SYMB}</b>
        ${l.map((c) => `<div>Niveau ${c.niveau} : ${esc(c.approbateurs)} <span class="doux">(${{ TOUS: 'tous doivent valider', MAJORITE: 'majorité', POURCENT: (c.seuil_pct || '') + ' % des approbateurs' }[c.mode] || 'un seul suffit'})</span></div>`).join('')}
        ${l[0].delai_heures !== '' && l[0].delai_heures != null ? `<div class="doux">Délai propre à ce circuit : ${Number(l[0].delai_heures) ? esc(l[0].delai_heures) + ' h' : 'aucun'}</div>` : ''}
        <button class="btn danger" data-cs="${esc(l[0].type)}|${esc(l[0].montant_min)}">Supprimer ce circuit</button></div>`; }).join('') || '<p class="doux">Aucun circuit : validation par un chef ou un administrateur (comme avant).</p>'}
      <div class="carte"><b>Nouveau circuit (remplace celui du même montant)</b>
        <label for="ct">Opération</label><select id="ct">${r.types_validation.map((t) => `<option value="${t}">${esc(nomT[t] || t)}</option>`).join('')}</select>
        <label for="cm">À partir de (F)</label><input id="cm" inputmode="numeric" value="0">
        ${[1, 2, 3].map((i) => `<label for="ca${i}">Niveau ${i} — approbateurs (séparés par des virgules)</label><input id="ca${i}" autocapitalize="characters" placeholder="${i === 1 ? 'CHEF' : i === 2 ? 'ADMIN' : 'ADMIN_GROUPE'}">
          <select id="cn${i}">${optionsMode}</select><input id="cp${i}" inputmode="numeric" placeholder="Pourcentage (si mode Pourcentage)">`).join('')}
        <label for="cd">Délai propre à ce circuit, en heures (vide = délai unique, 0 = aucun délai)</label><input id="cd" inputmode="numeric" placeholder="vide">
        <button class="btn plein" id="cok">Enregistrer le circuit</button></div>`);
    const cleSD = 'agn_droits_sections_' + moi().login;
    const lireSD = () => { try { return JSON.parse(localStorage.getItem(cleSD)) || []; } catch (er) { return []; } };
    const ecrireSD = (o) => { try { localStorage.setItem(cleSD, JSON.stringify(o)); } catch (er) { /* tant pis : tout fermé */ } };
    const ouvrirSD = (id) => { const o = lireSD(); if (o.indexOf(id) === -1) { o.push(id); ecrireSD(o); } };
    (() => {
      const v = $('#vue'), noms = { 'Droits (personnes, rôles et groupes)': ['droits', 'Droits', r.droits.filter((d) => d.login).length], Groupes: ['groupes', 'Groupes', r.groupes.length], 'Circuits de validation': ['circuits', 'Circuits de validation', Object.keys(circuits).length] };
      const ouv = lireSD(); const groupes = []; let cur = null;
      Array.from(v.children).forEach((el) => {
        if (el.tagName === 'H3' && noms[el.textContent]) { cur = { m: noms[el.textContent], els: [] }; groupes.push(cur); el.remove(); }
        else if (el.id === 'fd') { cur = { m: ['regle', 'Nouvelle règle', null], els: [el] }; groupes.push(cur); }
        else if (cur) cur.els.push(el);
      });
      groupes.forEach((g) => {
        const [id, nom, n] = g.m, o = ouv.indexOf(id) !== -1;
        const bt = document.createElement('button'); bt.className = 'section-accueil'; bt.dataset.sd = id; bt.setAttribute('aria-expanded', String(o));
        bt.innerHTML = `<span class="chev">${o ? '▾' : '▸'}</span><b>${esc(nom)}</b>${n === null ? '' : `<span class="doux">${n}</span>`}`;
        const corps = document.createElement('div'); corps.id = 'sd-' + id; corps.hidden = !o;
        g.els.forEach((x) => corps.appendChild(x)); v.appendChild(bt); v.appendChild(corps);
        bt.addEventListener('click', () => {
          const o2 = lireSD(), k = o2.indexOf(id), ferme = k !== -1;
          if (ferme) o2.splice(k, 1); else o2.push(id); ecrireSD(o2);
          corps.hidden = ferme; bt.setAttribute('aria-expanded', String(!ferme)); bt.querySelector('.chev').textContent = ferme ? '▸' : '▾';
        });
      });
    })();
    const montrerSD = (id) => { ouvrirSD(id); const c = $('#sd-' + id), bt = document.querySelector('[data-sd=' + id + ']'); if (c) c.hidden = false; if (bt) { bt.setAttribute('aria-expanded', 'true'); bt.querySelector('.chev').textContent = '▾'; } };
    surClic('[data-d]', (el) => {
      const d = r.droits.find((x) => x.id === el.dataset.d); if (!d) return; montrerSD('regle');
      $('#fdt').textContent = 'Modifier la règle'; $('#did').value = d.id; $('#dl').value = d.login; $('#dt').value = d.type; $('#dc').value = d.compte || 'TOUS'; $('#df').value = d.peut_faire; $('#dp').value = d.plafond;
      $('#dv').value = d.validation || 'AU_DELA'; $('#da').value = d.peut_autoriser || ''; $('#dpa').value = d.plafond_autorisation; $('#ddu').value = String(d.du || '').slice(0, 10);
      $('#dau').value = String(d.au || '').slice(0, 10); $('#dac').value = d.actif; $('#fd').scrollIntoView();
    });
    surClic('#dok', (b) => action(b, async () => {
      await apiOk('droit_enregistrer', { droit: { id: $('#did').value, login: $('#dl').value, type: $('#dt').value, compte: $('#dc').value, peut_faire: $('#df').value, plafond: $('#dp').value, validation: $('#dv').value,
        peut_autoriser: $('#da').value, plafond_autorisation: $('#dpa').value, du: $('#ddu').value, au: $('#dau').value, actif: $('#dac').value } });
      toast('Règle enregistrée'); ouvrirSD('droits'); rafraichir();
    }));
    surClic('[data-ge]', (el) => { const g = r.groupes.find((x) => x.id === el.dataset.ge); if (!g) return; $('#fgt').textContent = 'Modifier le groupe'; $('#gid').value = g.id; $('#gn').value = g.nom; $('#gm').value = g.membres.join(', '); $('#gel').value = g.en_ligne ? 'OUI' : 'NON'; $('#gdl').value = g.en_ligne_delai === undefined ? 30 : g.en_ligne_delai; $('#fg').scrollIntoView(); });
    surClic('#gok', (b) => action(b, async () => { await apiOk('groupe_enregistrer', { id: $('#gid').value, nom: $('#gn').value, membres: $('#gm').value, en_ligne: $('#gel').value, en_ligne_delai: $('#gdl').value }); toast('Groupe enregistré'); rafraichir(); }));
    surClic('[data-gs]', (el) => action(el, async () => { if (!confirm('Supprimer ce groupe ? Ses règles de droits seront désactivées.')) return; await apiOk('groupe_supprimer', { id: el.dataset.gs }); rafraichir(); }));
    surClic('#cok', (b) => action(b, async () => {
      await apiOk('circuit_enregistrer', { circuit: { type: $('#ct').value, montant_min: $('#cm').value, delai_heures: $('#cd').value, niveaux: [1, 2, 3].map((i) => ({ approbateurs: $('#ca' + i).value, mode: $('#cn' + i).value, seuil: $('#cp' + i).value })) } });
      toast('Circuit enregistré'); rafraichir();
    }));
    surClic('[data-cs]', (el) => action(el, async () => { const [t, m] = el.dataset.cs.split('|'); await apiOk('circuit_supprimer', { type: t, montant_min: m }); rafraichir(); }));
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};

/* ---------- Délégations de validation (v5.40) ---------- */
VUES.delegations = () => {
  titre('Délégations de validation');
  const actif = ecranActif();
  apiOk('delegations_liste').then((r) => {
    if (!actif()) return;
    const admin = estRole('ADMIN');
    afficher(`<div class="carte"><b>Se faire remplacer pour valider</b>
      <div class="doux">Pendant la période, le remplaçant valide à votre place (retraits d'épargne). Pas de délégation pour les dépenses, ni en chaîne. Le journal indique « X pour le compte de Y ».</div>
      ${admin ? `<label for="dde">Approbateur remplacé</label><select id="dde">${r.utilisateurs.map((x) => `<option value="${esc(x.login)}"${x.login === r.moi ? ' selected' : ''}>${esc(x.login)} (${esc(x.role)})</option>`).join('')}</select>` : ''}
      <label for="dda">Remplaçant</label><select id="dda">${r.utilisateurs.filter((x) => x.login !== r.moi || admin).map((x) => `<option value="${esc(x.login)}">${esc(x.login)} (${esc(x.role)})</option>`).join('')}</select>
      <label for="ddu">Du</label><input id="ddu" type="date"><label for="dau">Au</label><input id="dau" type="date">
      <button class="btn plein" id="dok">Enregistrer la délégation</button></div>
      <h3>En cours</h3>${r.delegations.map((d) => `<div class="carte">${esc(d.de)} remplacé par <b>${esc(d.a)}</b> du ${esc(d.du)} au ${esc(d.au)}
        ${admin || d.de === r.moi ? `<button class="btn danger" data-da="${esc(d.id)}">Annuler</button>` : ''}</div>`).join('') || '<p class="doux">Aucune délégation en cours.</p>'}`);
    surClic('#dok', (b) => action(b, async () => { await apiOk('delegation_enregistrer', { de: admin ? $('#dde').value : r.moi, a: $('#dda').value, du: $('#ddu').value, au: $('#dau').value }); toast('Délégation enregistrée'); rafraichir(); }));
    surClic('[data-da]', (el) => action(el, async () => { await apiOk('delegation_annuler', { id: el.dataset.da }); rafraichir(); }));
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};

/* ---------- Retrait d'épargne ---------- */
VUES.retrait = (p) => {
  const c = client(p.client);
  titre('Retrait d\'épargne');
  if (!c) { afficher('<div class="alerte">Client introuvable. Synchronisez.</div>'); return; }
  const ag = D().agence || {};
  const solde = Number(c.solde_epargne) || 0;
  const fraisPour = (m) => ag.retrait_frais_type === 'FIXE' ? Math.round(ag.retrait_frais_valeur) : ag.retrait_frais_type === 'POURCENT' ? Math.round(m * ag.retrait_frais_valeur / 100) : 0;
  afficher(`<div class="carte"><b>${esc(c.nom)} ${esc(c.prenom || '')}</b>
    <div class="ligne"><span>Solde d'épargne</span><b>${fmt(solde)} ${SYMB}</b></div>
    ${ag.retrait_solde_a_laisser ? `<div class="doux">À laisser sur le compte : ${fmt(ag.retrait_solde_a_laisser)} ${SYMB} · retirable : ${fmt(Math.max(0, solde - ag.retrait_solde_a_laisser))} ${SYMB}</div>` : ''}
    <label for="m">Montant retiré du compte (F)</label><input id="m" class="montant" inputmode="numeric" placeholder="${fmt(ag.retrait_minimum || 0)} minimum">
    <div id="rep" class="alerte verte">Saisissez le montant.</div>
    <button class="btn plein" id="ok" disabled>Payer le client</button></div>`);
  const maj = () => {
    const m = Math.floor(Number($('#m').value) || 0), f = fraisPour(m);
    let msg = '', bon = false;
    if (m < (ag.retrait_minimum || 0) || m <= 0) msg = `Minimum ${fmt(ag.retrait_minimum || 0)} ${SYMB}.`;
    else if (solde - m < (ag.retrait_solde_a_laisser || 0)) msg = 'Solde insuffisant (il doit rester ' + fmt(ag.retrait_solde_a_laisser || 0) + ' ' + SYMB + ').';
    else if (f >= m) msg = 'Les frais dépassent le montant.';
    else { bon = true; msg = `Le client reçoit ${fmt(m - f)} ${SYMB}${f ? ` (frais ${fmt(f)} ${SYMB})` : ''}. Nouveau solde : ${fmt(solde - m)} ${SYMB}.${ag.retrait_validation_seuil === 0 || m > ag.retrait_validation_seuil ? ' Ce retrait attendra la validation d\'un autre responsable.' : ''}`; }
    $('#rep').textContent = msg; $('#rep').className = 'alerte ' + (bon ? 'verte' : 'rouge'); $('#ok').disabled = !bon;
  };
  $('#m').addEventListener('input', maj);
  surClic('#ok', (b) => action(b, async () => {
    const m = Math.floor(Number($('#m').value) || 0);
    if (!confirm(`Confirmer le retrait de ${fmt(m)} ${SYMB} ?`)) return;
    const g = uuid();
    const res = await apiOk('retrait_enregistrer', { guid: g, client_id: c.id, montant: m });
    await synchroniser(true);
    if (res.a_valider || res.message.startsWith('Dossier KYC')) { toast(res.message, 7000); }
    if (res.a_valider) { aller('client', { id: c.id }, true); return; }
    S.recus[g] = { guid: g, recu: res.operation.recu, type: 'RETRAIT_EPARGNE', date: dateHeureLocale(), statut: 'VALIDE', montant: res.net, login: moi().login, code_collecteur: moi().code_collecteur,
      client: `${c.nom} ${c.prenom || ''}`.trim(), client_id: c.id, client_tel: c.telephone,
      extra: [['Montant retiré', fmt(res.brut)]].concat(res.frais ? [['Frais de retrait', fmt(res.frais)]] : []).concat([['Solde épargne', fmt(res.solde_epargne)]]) };
    await sauver('recus');
    aller('recu', { guid: g, imprimer: true }, true);
  }));
};

/* ---------- Intérêts sur l'épargne ---------- */
VUES.interets = (p) => {
  titre('Intérêts sur l\'épargne');
  const actif = ecranActif();
  const d0 = new Date(); d0.setDate(1); d0.setMonth(d0.getMonth() - 1);
  const fin = p.fin || `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, '0')}`;
  afficher(`<div class="carte"><label for="fin">Dernier mois de la période (AAAA-MM)</label><input id="fin" value="${esc(fin)}">
    <button class="btn plein" id="apercu">Calculer l'aperçu</button></div><div id="res"></div>
    <div class="carte"><b>Simulation avant de changer un taux</b>
      <div class="doux">Rien n'est enregistré. Exemple de la règle : 200 ${SYMB} par jour hors dimanche pendant 12 mois (62 400 ${SYMB} versés), intérêts simples calculés chaque mois (mois de 30 jours), puis coût estimé sur les vrais soldes. Les autres réglages (base, jours, paliers, plafond) sont ceux de l'agence.</div>
      <label for="stx">Taux annuel à simuler (%)</label><input id="stx" type="number" min="0" step="0.1" placeholder="vide = taux actuel">
      <button class="btn second" id="simu">Simuler</button><div id="sres"></div></div>
    <div class="carte"><b>Écart avec la dernière période versée</b>
      <div class="doux">Depuis la v5.38, la base des intérêts suit exactement le solde d'épargne (soldes d'ouverture, plans, reports d'archive…). Cette liste montre qui aurait eu plus d'intérêts à la dernière période versée. Rien n'est versé.</div>
      <button class="btn second" id="ecart">Voir l'écart</button><div id="eres"></div></div>
    <div class="carte"><b>Plans d'épargne à terme</b>
      <div class="doux">Actif seulement si le réglage « interet_versement » vaut ECHEANCE_PLANS : les intérêts du plan sont versés une fois, à sa date cible.</div>
      <button class="btn second" id="plans">Voir les intérêts de plans à verser</button><div id="pres"></div></div>
    <h3>Versements déjà faits</h3><div id="hist"><p class="doux">Chargement…</p></div>`);
  const hist = () => apiOk('interets_historique').then((r) => {
    if (!actif()) return;
    $('#hist').innerHTML = r.versements.map((v) => `<div class="carte"><div class="ligne"><b>${esc(v.code)}${v.auto ? ' (automatique)' : ''}</b><span>${fmt(v.total)} ${SYMB}</span></div>
      <div class="doux">${v.nb} client(s) · ${dateFr(v.date)}${v.annules ? ` · ${v.annules} annulé(s)` : ''}</div>
      ${v.nb ? `<button class="btn danger" data-ann="${esc(v.code)}">Annuler ce versement</button>` : ''}</div>`).join('') || '<p class="doux">Aucun.</p>';
    surClic('[data-ann]', (el) => action(el, async () => {
      const motif = prompt('Motif de l\'annulation (obligatoire) :'); if (!motif) return;
      await apiAnnuler('interets_annuler', { code: el.dataset.ann, motif }); toast('Versement annulé'); await synchroniser(true); hist();
    }));
  }).catch(() => {});
  hist();
  surClic('#simu', (b) => action(b, async () => {
    const tx = $('#stx').value.trim(), r = await apiOk('interets_simulation', { reglages: tx ? { taux_annuel: tx } : {} }), L = { SOLDE_FIN: 'Solde de fin de mois', SOLDE_MOYEN: 'Solde moyen du mois', SOLDE_MINIMUM: 'Solde minimum du mois' };
    $('#sres').innerHTML = `<table><tr><th>Base de calcul</th><th class="n">Intérêts sur 12 mois</th></tr>${r.exemple.map((x) => `<tr><td>${esc(L[x.base])}</td><td class="n">${fmt(x.interets)} ${SYMB}</td></tr>`).join('')}</table>
      ${r.reel ? `<div class="ligne"><span>Coût estimé sur vos soldes (${dateFr(r.reel.periode.du)} au ${dateFr(r.reel.periode.au)})</span><b>${fmt(r.reel.total_net)} ${SYMB}</b></div><div class="doux">${r.reel.nb} client(s) concerné(s).</div>` : '<div class="doux">Coût sur vos soldes : pas de période terminée à estimer.</div>'}`;
  }));
  surClic('#ecart', (b) => action(b, async () => {
    const r = await apiOk('interets_ecart');
    $('#eres').innerHTML = !r.periode ? '<p class="doux">Aucun versement d\'intérêts encore fait.</p>' : `<div class="doux">Période du ${dateFr(r.periode.du)} au ${dateFr(r.periode.au)}</div>
      <table><tr><th>Client</th><th class="n">Versé</th><th class="n">Dû</th><th class="n">Écart</th></tr>${r.lignes.map((l) => `<tr><td>${esc(l.nom)}</td><td class="n">${fmt(l.paye)}</td><td class="n">${fmt(l.du)}</td><td class="n">${fmt(l.ecart)}</td></tr>`).join('') || '<tr><td colspan="4" class="doux">Aucun écart.</td></tr>'}</table>
      <div class="ligne"><b>Total</b><b>${fmt(r.total)} ${SYMB}</b></div>`;
  }));
  surClic('#plans', (b) => action(b, async () => {
    const r = await apiOk('interets_plans_apercu');
    if (!r.actif) { $('#pres').innerHTML = '<p class="doux">Mode non activé.</p>'; return; }
    $('#pres').innerHTML = `<table><tr><th>Plan</th><th>Au</th><th class="n">Intérêts</th></tr>${r.lignes.map((l) => `<tr><td>${esc(l.plan_id)}</td><td>${dateFr(l.au)}</td><td class="n">${fmt(l.net)}${l.perdu ? `<div class="doux">${fmt(l.perdu)} perdus (retrait anticipé)</div>` : ''}</td></tr>`).join('') || '<tr><td colspan="3" class="doux">Aucun plan arrivé à sa date cible.</td></tr>'}</table>
      ${r.lignes.length ? '<button class="btn plein" id="pverser">Verser ces intérêts</button>' : ''}`;
    surClic('#pverser', (b2) => action(b2, async () => {
      if (!confirm(`Verser ${fmt(r.total_net)} ${SYMB} d'intérêts de plans ?`)) return;
      const v = await apiOk('interets_plans_verser'); toast(`${v.nb} versement(s) : ${fmt(v.total_net)} ${SYMB}`); await synchroniser(true); rafraichir();
    }));
  }));
  surClic('#apercu', (b) => action(b, async () => {
    const r = await apiOk('interets_apercu', { fin: $('#fin').value.trim() });
    $('#res').innerHTML = `<div class="carte"><b>Du ${dateFr(r.periode.du)} au ${dateFr(r.periode.au)}</b> <span class="doux">taux ${r.taux} % par an</span>
      <table><tr><th>Client</th><th class="n">Base</th><th class="n">Intérêts</th></tr>${r.lignes.map((l) => `<tr><td>${esc(l.nom)}</td><td class="n">${fmt(l.base)}</td><td class="n">${fmt(l.net)}${l.retenue ? `<div class="doux">retenue ${fmt(l.retenue)}</div>` : ''}</td></tr>`).join('') || '<tr><td class="doux">Aucun client</td></tr>'}</table>
      <div class="ligne"><b>Total à verser</b><b>${fmt(r.total_net)} ${SYMB}</b></div>${r.nb_deja ? `<div class="doux">${r.nb_deja} client(s) déjà servis pour cette période.</div>` : ''}
      ${r.lignes.length ? '<button class="btn plein" id="verser">Verser ces intérêts</button>' : ''}</div>`;
    surClic('#verser', (b2) => action(b2, async () => {
      if (!confirm(`Verser ${fmt(r.total_net)} ${SYMB} d'intérêts à ${r.lignes.length} client(s) ?`)) return;
      const v = await apiOk('interets_verser', { fin: $('#fin').value.trim() });
      toast(`${v.nb} versement(s) : ${fmt(v.total_net)} ${SYMB}`); await synchroniser(true); aller('interets', { fin: $('#fin').value.trim() }, true);
    }));
  }));
};

VUES.marges = (p) => {
  titre('Marges');
  const mois = p.mois || aujourdhui().slice(0, 7);
  afficher(`<label>Mois</label><input id="mois" type="month" value="${mois}"><div id="res"><p class="doux">Chargement…</p></div>`);
  $('#mois').addEventListener('change', () => { p.mois = $('#mois').value; rafraichir(); });
  apiOk('marges', { mois }).then((r) => {
    const m = r.marges; const a = m.agence;
    $('#res').innerHTML = `<div class="carte"><div class="ligne"><b>Agence</b><span class="gros">${fmt(a.marge)}</span></div>
      <table><tr><td>Commissions encaissées</td><td class="n">${fmt(a.commissions)}</td></tr><tr><td>Frais</td><td class="n">${fmt(a.frais)}</td></tr>
      <tr><td>Pénalités et frais de service</td><td class="n">${fmt(a.penalites)}</td></tr><tr><td>Dépenses (dont non imputées ${fmt(a.depenses_non_imputees)})</td><td class="n">− ${fmt(a.depenses)}</td></tr>
      <tr><td class="doux">Commissions à venir (cartes en cours)</td><td class="n doux">${fmt(m.commissions_a_venir)}</td></tr></table></div>
      <h3>Par collecteur</h3><table><tr><th>Collecteur</th><th class="n">Collecté</th><th class="n">Comm.</th><th class="n">Frais</th><th class="n">Dép.</th><th class="n">Marge</th></tr>
      ${m.collecteurs.map((l) => `<tr><td>${esc(l.nom)}</td><td class="n">${fmt(l.collecte)}</td><td class="n">${fmt(l.commissions)}</td><td class="n">${fmt(l.frais + l.penalites)}</td><td class="n">${fmt(l.depenses)}</td><td class="n"><b>${fmt(l.marge)}</b></td></tr>`).join('') || '<tr><td class="doux">Aucune activité</td></tr>'}</table>
      <h3>Dépenses par catégorie</h3><table>${m.depenses_par_categorie.map((c) => `<tr><td>${esc(c.libelle)}${c.compte ? ` <span class="doux">(${esc(c.compte)})</span>` : ''}</td><td class="n">${fmt(c.montant)}</td></tr>`).join('') || '<tr><td class="doux">Aucune dépense</td></tr>'}</table>
      <p class="doux">Une commission est encaissée dès que les mises versées couvrent les prélèvements du produit. Les dépenses imputées à un collecteur (prime, transport…) diminuent sa marge.</p>`;
  }).catch((e) => { $('#res').innerHTML = `<div class="alerte rouge">${esc(e.message)}</div>`; });
};

VUES.categories = () => {
  titre('Catégories de dépenses');
  const l = D().toutes_categories || [];
  afficher(`<button class="btn second plein" id="nv">+ Nouvelle catégorie</button>
    ${l.map((c) => `<button class="tuile" style="width:100%;margin:6px 0" data-c="${esc(c.code)}"><b>${esc(c.libelle)} ${c.actif === 'NON' ? '<span class="badge rouge">inactive</span>' : ''}</b>
    <span>${esc(c.code)}${c.compte ? ' · compte ' + esc(c.compte) : ''} · ${esc(c.roles_autorises)} · ${Number(c.plafond) ? 'plafond ' + fmt(c.plafond) : 'sans plafond'}${c.validation === 'OUI' ? ' · validation obligatoire' : ''}</span></button>`).join('')}`);
  surClic('#nv', () => aller('categorie', {}));
  surClic('[data-c]', (el) => aller('categorie', { code: el.dataset.c }));
};

VUES.categorie = (p) => {
  const c = (D().toutes_categories || []).find((x) => x.code === p.code) || { roles_autorises: 'CHEF,ADMIN', plafond: 0, validation: 'NON', actif: 'OUI' };
  const roles = String(c.roles_autorises || '').toUpperCase().split(/[,;\s]+/);
  titre(p.code ? 'Modifier la catégorie' : 'Nouvelle catégorie');
  afficher(`<div class="carte">
    <label>Code</label><input id="code" value="${esc(c.code || '')}" ${p.code ? 'readonly' : ''} autocapitalize="characters">
    <label>Libellé</label><input id="lib" value="${esc(c.libelle || '')}">
    <label>Compte comptable (facultatif)</label><input id="cpt" value="${esc(c.compte || '')}">
    <label>Qui peut payer cette dépense</label>${['CAISSIER', 'CHEF', 'ADMIN'].map((r) => `<label><input type="checkbox" class="rl" value="${r}" style="width:auto" ${roles.includes(r) ? 'checked' : ''}> ${ROLE_LIBELLE[r]}</label>`).join('')}
    <label>Plafond sans validation (F, 0 = sans plafond ; l'administrateur n'est pas limité)</label><input id="pl" inputmode="numeric" value="${esc(c.plafond)}">
    <label>Validation obligatoire quel que soit le montant</label><select id="va"><option>NON</option><option ${c.validation === 'OUI' ? 'selected' : ''}>OUI</option></select>
    <label>Active</label><select id="ac"><option>OUI</option><option ${c.actif === 'NON' ? 'selected' : ''}>NON</option></select>
    <button class="btn plein" id="ok">Enregistrer</button></div>`);
  surClic('#ok', (b) => action(b, async () => {
    const rl = Array.from(document.querySelectorAll('.rl:checked')).map((x) => x.value).join(',');
    await apiOk('categorie_enregistrer', { categorie: { code: $('#code').value, libelle: $('#lib').value, compte: $('#cpt').value, roles_autorises: rl, plafond: $('#pl').value,
      validation: $('#va').value, actif: $('#ac').value } });
    toast('Catégorie enregistrée'); await synchroniser(true); retour();
  }));
};

/* ---------- Outils v1.3 : période, export ---------- */
const PERIODES = [['JOUR', 'Jour'], ['SEMAINE', 'Semaine'], ['MOIS', 'Mois'], ['TRIMESTRE', 'Trimestre'], ['ANNEE', 'Année'], ['LIBRE', 'Dates libres']];

/** Choix d'une période : connue (jour, semaine, mois, trimestre, année) avec ◀ ▶, ou dates libres. */
function periodeHtml(p) {
  return `<div class="carte"><div class="choix">${PERIODES.map(([k, l]) => `<button data-per="${k}" class="${p.type === k ? 'actif' : ''}">${l}</button>`).join('')}</div>
    ${p.type === 'LIBRE' ? `<div class="grille"><div><label>Du</label><input id="du" type="date" value="${p.du}"></div><div><label>Au</label><input id="au" type="date" value="${p.au}"></div></div>`
      : `<div class="ligne" style="margin-top:8px"><button class="btn second" id="prec">◀</button><b>${dateFr(p.du)}${p.du !== p.au ? ' → ' + dateFr(p.au) : ''}</b><button class="btn second" id="suiv">▶</button></div>`}
    ${p.comparable ? `<label><input type="checkbox" id="cmp" style="width:auto" ${p.comparer ? 'checked' : ''}> Comparer avec la période précédente</label>` : ''}
    ${p.tgopt && D().agence && D().agence.tg_voir ? `<label><input type="checkbox" id="tgi" style="width:auto" ${p.tg ? 'checked' : ''}> Inclure les tontines de groupe</label>` : ''}</div>`;
}
function periodeInit(p) {
  if (!p.type) { p.type = 'MOIS'; Object.assign(p, agnPeriode('MOIS', aujourdhui())); }
}
function periodeBrancher(p) {
  surClic('[data-per]', (el) => { p.type = el.dataset.per; if (p.type !== 'LIBRE') Object.assign(p, agnPeriode(p.type, p.du)); rafraichir(); });
  surClic('#prec', () => { Object.assign(p, agnPeriode(p.type, agnAjouterJours(p.du, -1))); rafraichir(); });
  surClic('#suiv', () => { Object.assign(p, agnPeriode(p.type, agnAjouterJours(p.au, 1))); rafraichir(); });
  ['#du', '#au'].forEach((s) => { const e = $(s); if (e) e.addEventListener('change', () => { p.du = $('#du').value; p.au = $('#au').value; if (p.du && p.au) rafraichir(); }); });
  const c = $('#cmp'); if (c) c.addEventListener('change', () => { p.comparer = c.checked; rafraichir(); });
  const tg = $('#tgi'); if (tg) tg.addEventListener('change', () => { p.tg = tg.checked; rafraichir(); });
}

/** Fichier CSV (séparateur « ; », lisible par Excel et Google Sheets). */
function telechargerCsv(nom, lignes, sep) {
  sep = sep || ';';
  const cel = (v) => { const s = String(v === undefined || v === null ? '' : v); return /[;,"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const blob = new Blob(['﻿' + lignes.map((l) => l.map(cel).join(sep)).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nom; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

const nomUtil = (lg) => (lg ? (((D().destinataires || []).concat(D().utilisateurs || [])).find((u) => u.login === lg) || {}).nom || lg : 'Agence');

/* ---------- Numéros de téléphone à corriger ---------- */
VUES.telephones = () => {
  const actif = ecranActif();
  titre('Numéros de téléphone');
  afficher('<div class="carte"><div class="doux">Chargement…</div></div>');
  apiOk('telephones_invalides').then((r) => {
    if (!actif()) return;
    if (!r.actif) { afficher('<div class="carte"><p>Le contrôle des numéros est désactivé (paramètre <b>telephone_validation</b>).</p></div>'); return; }
    afficher(`<div class="carte"><div class="doux">Règle : ${esc(r.regle)}.</div>
      <div class="ligne"><span>Numéros à corriger</span><b>${r.liste.length}</b></div>
      <div class="ligne"><span>Corrigeables automatiquement</span><b>${r.corrigeables}</b></div>
      ${r.corrigeables && role() === 'ADMIN' ? '<button class="btn plein" id="corr">Appliquer les corrections proposées</button>' : ''}</div>
      ${r.liste.length ? `<div class="carte"><table><tr><th>Nom</th><th>Numéro</th><th>Proposé</th></tr>${r.liste.slice(0, 150).map((x) => `<tr><td>${x.type === 'CLIENT' ? `<a href="#" data-cl="${esc(x.id)}">${esc(x.nom)}</a>` : esc(x.nom)}</td><td>${esc(x.telephone)}</td><td>${x.propose ? esc(x.propose) : `<span class="doux">${esc(x.erreur)}</span>`}</td></tr>`).join('')}</table></div>` : '<p class="doux">Tous les numéros respectent la règle.</p>'}`);
    if (role() === 'ADMIN') {   // v5.55 : conversion après un changement de plan de numérotation
      const fm = ((D().agence || {}).telephone || {}).formats || [], code0 = ((D().agence || {}).telephone || {}).code;
      $('#vue').insertAdjacentHTML('beforeend', `<div class="carte"><b>Convertir les numéros d'un pays</b>
        <div class="doux">Quand un pays change son plan de numérotation. Un aperçu est affiché d'abord ; rien n'est modifié sans votre confirmation, et l'ancien numéro est conservé.</div>
        <label for="cvp">Pays</label><select id="cvp">${fm.map((f) => `<option value="${esc(f.code)}"${f.code === code0 ? ' selected' : ''}>${esc(f.nom)}</option>`).join('')}</select>
        <label for="cvr">Règle</label><select id="cvr"><option value="AJOUTER_DEBUT">Ajouter des chiffres au début</option><option value="RETIRER_DEBUT">Retirer des chiffres au début</option><option value="INSERER">Insérer des chiffres à une position</option></select>
        <label for="cvv">Chiffres</label><input id="cvv" inputmode="numeric" placeholder="ex. 01">
        <div id="cvpos" hidden><label for="cvn">Position (nombre de chiffres avant l'insertion)</label><input id="cvn" inputmode="numeric" value="0"></div>
        <button class="btn second" id="cva">Voir l'aperçu</button><div id="cvres"></div></div>`);
      $('#cvr').onchange = () => { $('#cvpos').hidden = $('#cvr').value !== 'INSERER'; };
      const corps = (appliquer) => ({ pays: $('#cvp').value, regle: { type: $('#cvr').value, valeur: $('#cvv').value, position: $('#cvn').value }, appliquer });
      $('#cva').onclick = () => action($('#cva'), async () => {
        const x = await apiOk('telephones_convertir', corps(false));
        $('#cvres').innerHTML = `<p>${x.nombre} numéro(s) seraient convertis${x.ignores ? `, ${x.ignores} resteraient à corriger à la main` : ''}.</p>
          ${x.liste.length ? `<table><tr><th>Nom</th><th>Avant</th><th>Après</th></tr>${x.liste.slice(0, 50).map((y) => `<tr><td>${esc(y.nom)}</td><td>${esc(y.ancien)}</td><td>${esc(y.nouveau)}</td></tr>`).join('')}</table>` : ''}
          ${x.nombre ? '<button class="btn plein" id="cvok">Convertir ces numéros</button>' : ''}`;
        surClic('#cvok', (bb) => action(bb, async () => {
          if (!confirm(`Convertir ${x.nombre} numéro(s) ?`)) return;
          const y = await apiOk('telephones_convertir', corps(true)); await synchroniser(true); toast(`${y.convertis} numéro(s) converti(s)`); rafraichir();
        }));
      });
    }
    surClic('[data-cl]', (el) => aller('client', { id: el.dataset.cl }));
    surClic('#corr', (b) => action(b, async () => {
      if (!confirm(`Corriger ${r.corrigeables} numéro(s) ?`)) return;
      const c = await apiOk('telephones_corriger'); await synchroniser(true); toast(`${c.corriges} numéro(s) corrigé(s)`); rafraichir();
    }));
  }).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
};

/* ---------- Crédit sur carte (v2.8) ---------- */
const LIB_CREDIT = { DEMANDE: 'À valider (agence)', ATTENTE_GROUPE: 'À valider (groupe)', ACCORDE: 'Accordé, à décaisser', DECAISSE: 'En cours', SOLDE: 'Soldé', REJETE: 'Rejeté', ANNULE: 'Annulé' };

VUES.credit_demande = (p) => {
  const k = (D().cartes || []).find((x) => x.id === p.carte), c = k && client(k.client_id);
  titre('Crédit sur carte');
  if (!k) { afficher('<div class="alerte">Carte introuvable. Synchronisez.</div>'); return; }
  const mode0 = (D().agence.credit || {}).mode || 'FIN_CARTE';
  afficher(`<div class="carte"><b>${esc(c.nom)} ${esc(c.prenom || '')}</b> · carte ${esc(k.id)}<div id="csim" class="doux">Calcul…</div></div>
    <div class="carte" id="cform" style="display:none">
      <label>Montant demandé (F)</label><input id="cm" inputmode="numeric">
      <label>Remboursement</label><select id="cmo"><option value="FIN_CARTE"${mode0 === 'FIN_CARTE' ? ' selected' : ''}>Retenu au déboursement de la carte</option><option value="ECHEANCES"${mode0 === 'ECHEANCES' ? ' selected' : ''}>Échéances journalières pendant la carte</option></select>
      <div id="cdet" class="doux"></div><label>Motif (facultatif)</label><input id="cmot">
      <button class="btn plein" id="cok">Envoyer la demande</button></div>`);
  const maj = async () => {
    const r = await api('credit_simuler', { carte_id: k.id, montant: Number($('#cm').value) || undefined, mode: $('#cmo').value });
    if (!r.ok) { $('#csim').innerHTML = `<span style="color:#b00020">${esc(r.erreur)}</span>`; return; }
    $('#cform').style.display = '';
    $('#csim').innerHTML = `Cotisé sur la tontine : ${fmt(r.cotise)} ${SYMB} · plafond ${r.taux} % = <b>${fmt(r.plafond)} ${SYMB}</b> · frais ${r.frais_pct} %`;
    if (!$('#cm').value) { $('#cm').value = r.plafond; return maj(); }
    $('#cdet').innerHTML = `Frais ${fmt(r.frais)} ${SYMB} · à rembourser <b>${fmt(r.du)} ${SYMB}</b>${r.mode === 'ECHEANCES' ? ` · ${r.nb_echeances} échéance(s) de ${fmt(r.echeance)} ${SYMB}` : ''}`;
  };
  maj().then(() => { $('#cm').addEventListener('input', maj); $('#cmo').addEventListener('change', maj); });
  surClic('#cok', (b) => action(b, async () => {
    const r = await apiOk('credit_demander', { guid: uuid(), carte_id: k.id, montant: Number($('#cm').value), mode: $('#cmo').value, motif: $('#cmot').value });
    await synchroniser(true); toast(r.message); aller('credits', {}, true);
  }));
};

VUES.credits = () => {
  const actif = ecranActif();
  titre('Crédits sur cartes');
  afficher('<div class="carte"><div class="doux">Chargement…</div></div>');
  apiOk('credits').then((r) => {
    if (!actif()) return;
    const me = moi().login, agence = estRole('ADMIN', 'CHEF');
    afficher(r.credits.length ? r.credits.map((x) => `<div class="carte"><div class="ligne"><b>${esc(x.client)}</b><span class="badge">${esc(LIB_CREDIT[x.statut] || x.statut)}</span></div>
      <div class="doux">Carte ${esc(x.carte_id)} · demandé le ${dateFr(x.demande_le)} par ${esc(x.demande_par)} · ${x.mode === 'ECHEANCES' ? x.nb_echeances + ' échéances de ' + fmt(x.echeance) + ' ' + SYMB + '' : 'retenu au déboursement'}</div>
      <div class="ligne"><span>Montant ${fmt(x.montant)} + frais ${fmt(x.frais)}</span><b>${fmt(x.du)} ${SYMB}</b></div>
      ${x.statut === 'DECAISSE' ? `<div class="ligne"><span>Remboursé ${fmt(x.rembourse)}</span><b>reste ${fmt(x.reste)} ${SYMB}</b></div>${x.retard ? `<div class="alerte rouge">Retard : ${fmt(x.retard)} ${SYMB}</div>` : ''}` : ''}
      <div class="liste-boutons">
      ${x.statut === 'DEMANDE' && agence && x.demande_par !== me ? `<button class="btn" data-cd="${x.id}|APPROUVER">Approuver</button><button class="btn danger" data-cd="${x.id}|REJETER">Rejeter</button>` : ''}
      ${x.statut === 'ATTENTE_GROUPE' && r.peut_groupe && x.demande_par !== me && x.agence_par !== me ? `<button class="btn" data-cd="${x.id}|APPROUVER">Approuver (groupe)</button><button class="btn danger" data-cd="${x.id}|REJETER">Rejeter</button>` : ''}
      ${x.statut === 'ACCORDE' && (x.demande_par === me || estRole('CAISSIER', 'CHEF', 'ADMIN')) ? `<button class="btn" data-cx="${x.id}" data-m="${x.montant}">Décaisser ${fmt(x.montant)} ${SYMB}</button>` : ''}
      ${x.statut === 'DECAISSE' ? `<button class="btn" data-cr="${x.id}" data-r="${x.reste}">Encaisser un remboursement</button>` : ''}</div></div>`).join('') : '<div class="carte"><p>Aucun crédit en cours.</p></div>');
    surClic('[data-cd]', (el) => action(el, async () => {
      const [id, dec] = el.dataset.cd.split('|'); let motif = '';
      if (dec === 'REJETER') { motif = prompt('Motif du rejet (obligatoire) :'); if (!motif) return; }
      await apiOk('credit_decider', { id, decision: dec, motif }); toast('Décision enregistrée'); rafraichir();
    }));
    surClic('[data-cx]', (el) => action(el, async () => {
      if (!confirm(`Remettre ${fmt(el.dataset.m)} ${SYMB} au client ?`)) return;
      await apiOk('credit_decaisser', { guid: uuid(), id: el.dataset.cx }); await synchroniser(true); toast('Crédit décaissé'); rafraichir();
    }));
    surClic('[data-cr]', (el) => action(el, async () => {
      const m = Number(prompt(`Montant encaissé (reste ${fmt(el.dataset.r)} ${SYMB}) :`, el.dataset.r)); if (!(m > 0)) return;
      await apiOk('credit_rembourser', { guid: uuid(), id: el.dataset.cr, montant: m }); await synchroniser(true); toast('Remboursement enregistré'); rafraichir();
    }));
  }).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
};

/* ---------- Prêt classique (v5.6) ---------- */
const LIB_PRET = { DEMANDE: 'À valider (agence)', ATTENTE_GROUPE: 'À valider (groupe)', ACCORDE: 'Accordé', SOLDE: 'Soldé', REJETE: 'Rejeté', ANNULE: 'Annulé' };

VUES.pret_demande = (p) => {
  const c = client(p.client), cfg = (D().agence.pret || {});
  titre('Demande de prêt');
  if (!c) { afficher('<div class="alerte">Client introuvable. Synchronisez.</div>'); return; }
  const durees = Array.from({ length: cfg.duree_max || 12 }, (_, i) => i + 1);
  afficher(`<div class="carte"><b>${esc(c.nom)} ${esc(c.prenom || '')}</b>
    <label>Montant demandé (F)</label><input id="pm" inputmode="numeric" placeholder="${fmt(cfg.montant_min || 0)} à ${cfg.montant_max ? fmt(cfg.montant_max) : '…'}">
    <label>Durée</label><select id="pd">${durees.map((d) => `<option value="${d}"${d === Math.min(12, durees.length) ? ' selected' : ''}>${d} mois</option>`).join('')}</select>
    <label>Taux annuel (%) <span class="doux">maximum ${cfg.taux_max}</span></label><input id="pt" inputmode="decimal" value="${cfg.taux_defaut}">
    <div id="psim" class="doux">Saisissez le montant.</div>
    ${cfg.caution ? '<h3>Caution</h3>' : '<h3>Caution (facultative)</h3>'}
    <label>Nom de la caution</label><input id="pcn"><label>Téléphone</label><input id="pct" inputmode="tel"><label>Pièce d'identité (type et numéro)</label><input id="pcp">
    <label>Motif (facultatif)</label><input id="pmo">
    <button class="btn plein" id="pok">Envoyer la demande</button></div>`);
  const maj = async () => {
    const m = Number($('#pm').value); if (!(m > 0)) { $('#psim').textContent = 'Saisissez le montant.'; return; }
    const r = await api('pret_simuler', { montant: m, duree_mois: Number($('#pd').value), taux: $('#pt').value });
    if (!r.ok) { $('#psim').innerHTML = `<span style="color:#b00020">${esc(r.erreur)}</span>`; return; }
    $('#psim').innerHTML = `<div class="ligne"><span>Mensualité</span><b>${fmt(r.mensualite)} ${SYMB}</b></div><div class="ligne"><span>Total à rembourser</span><b>${fmt(r.total_a_rembourser)} ${SYMB}</b></div><div class="ligne"><span>dont intérêts</span><span>${fmt(r.interets)} ${SYMB}</span></div>`
      + (r.frais ? `<div class="ligne"><span>Frais de dossier (retenus)</span><span>${fmt(r.frais)} ${SYMB}</span></div><div class="ligne"><span>Remis au client</span><b>${fmt(r.net_remis)} ${SYMB}</b></div>` : '')
      + (r.epargne_bloquee ? `<div class="ligne"><span>Épargne bloquée en garantie</span><span>${fmt(r.epargne_bloquee)} ${SYMB}</span></div>` : '')
      + `<div class="doux">Mois 1 : ${fmt(r.echeancier[0].interets)} ${SYMB} d'intérêts + ${fmt(r.echeancier[0].capital)} ${SYMB} de capital</div>`;
  };
  ['#pm', '#pt'].forEach((s) => $(s).addEventListener('input', maj)); $('#pd').addEventListener('change', maj);
  surClic('#pok', (b) => action(b, async () => {
    const r = await apiOk('pret_demander', { guid: uuid(), client_id: c.id, montant: Number($('#pm').value), duree_mois: Number($('#pd').value), taux: $('#pt').value, caution_nom: $('#pcn').value, caution_tel: $('#pct').value, caution_piece: $('#pcp').value, motif: $('#pmo').value });
    await synchroniser(true); toast(r.message); aller('prets', {}, true);
  }));
};

VUES.prets = () => {
  const actif = ecranActif();
  titre('Prêts');
  afficher('<div class="carte"><div class="doux">Chargement…</div></div>');
  apiOk('prets').then((r) => {
    if (!actif()) return;
    const me = moi().login, agence = estRole('ADMIN', 'CHEF'), cfg = r.config || {};
    const ech = (x) => `<table><tr><th>N°</th><th>Date</th><th class="n">Capital</th><th class="n">Intérêts</th><th class="n">À payer</th></tr>${x.echeancier.map((l) => `<tr${l.paye ? ' style="opacity:.55"' : ''}><td>${l.n}</td><td>${dateFr(l.date)}</td><td class="n">${fmt(l.capital)}</td><td class="n">${fmt(l.interets)}</td><td class="n">${fmt(l.total)}${l.paye ? ' ✓' : l.partiel ? ' …' : ''}</td></tr>`).join('')}</table>`;
    const carte = (x) => `<div class="carte"><div class="ligne"><b>${esc(x.client)}</b><span class="badge">${esc(LIB_PRET[x.statut] || x.statut)}</span></div>
      <div class="doux">${esc(x.id.slice(0, 11))} · demandé le ${dateFr(x.demande_le)} par ${esc(x.demande_par)} · ${x.duree_mois} mois à ${x.taux} %</div>
      <div class="ligne"><span>Montant</span><b>${fmt(x.montant)} ${SYMB}</b></div>
      <div class="ligne"><span>Mensualité · total à rembourser</span><span>${fmt(x.mensualite)} ${SYMB} · ${fmt(x.total_a_rembourser)} ${SYMB}</span></div>
      ${x.frais ? `<div class="ligne"><span>Frais de dossier</span><span>${fmt(x.frais)} ${SYMB}</span></div>` : ''}
      ${x.caution_nom ? `<div class="doux">Caution : ${esc(x.caution_nom)} · ${esc(x.caution_tel)} · ${esc(x.caution_piece)}</div>` : ''}
      ${x.epargne_bloquee ? `<div class="doux">Épargne bloquée : ${fmt(x.epargne_bloquee)} ${SYMB}</div>` : ''}
      ${x.statut === 'ACCORDE' ? `<div class="alerte verte"><div class="doux">Compte du prêt · disponible à retirer</div><div style="font-size:26px;font-weight:800">${fmt(x.disponible)} ${SYMB}</div>
        <div class="doux">Retiré ${fmt(x.retire)} ${SYMB}${x.fin_retrait ? ' · délai de retrait terminé' : (x.delai_fin ? ' · retrait possible jusqu\'au ' + dateFr(x.delai_fin) : '')}</div></div>
        <div class="ligne"><span>Remboursé ${fmt(x.rembourse)} ${SYMB}</span><b>reste dû ${fmt(x.reste_du)} ${SYMB}</b></div>
        ${x.prochaine ? `<div class="doux">Prochaine échéance : ${dateFr(x.prochaine.date)}, ${fmt(x.prochaine.a_payer)} ${SYMB}</div>` : ''}
        ${x.retard ? `<div class="alerte rouge">Retard : ${fmt(x.retard)} ${SYMB}${x.penalite_restante ? ' + pénalité ' + fmt(x.penalite_restante) + ' ' + SYMB + '' : ''} (${x.jours_retard} jour(s))</div>` : (x.penalite_restante ? `<div class="alerte rouge">Pénalité à payer : ${fmt(x.penalite_restante)} ${SYMB}</div>` : '')}` : ''}
      ${x.echeancier && (x.statut === 'ACCORDE' || x.statut === 'DEMANDE' || x.statut === 'ATTENTE_GROUPE') ? `<details><summary>Échéancier</summary>${ech(x)}</details>` : ''}
      ${x.penalite_exoneree ? `<div class="doux">Pénalité exonérée : ${fmt(x.penalite_exoneree)} ${SYMB}</div>` : ''}
      ${blocAnnuler('Argent remis et frais', x.ops)}
      ${(x.remboursements || []).length ? `<details><summary>Remboursements (${x.remboursements.length})</summary>${x.remboursements.map((o) => `<div class="ligne"><span>${dateFr(o.date)}<div class="doux">${o.statut === 'ANNULEE' ? 'annulé le ' + dateFr(o.annule_le) : o.virement ? 'par virement : à annuler dans Virements' : esc(o.recu || '')}</div></span><b${o.statut === 'ANNULEE' ? ' style="text-decoration:line-through;opacity:.6"' : ''}>${fmt(o.montant)} ${SYMB}</b>${o.statut === 'VALIDE' && !o.virement ? `<button class="btn second" ${estRole('ADMIN') ? 'data-px' : 'data-pq'}="${esc(o.guid)}" data-m="${o.montant}"${o.demandee ? ' disabled' : ''}>${o.demandee ? 'Demande en attente' : estRole('ADMIN') ? 'Annuler' : 'Demander l\'annulation'}</button>` : ''}</div>`).join('')}</details>` : ''}
      <div class="liste-boutons">
      ${x.statut === 'DEMANDE' && agence && x.demande_par !== me ? `<button class="btn" data-pd="${x.id}|APPROUVER">Approuver</button><button class="btn danger" data-pd="${x.id}|REJETER">Rejeter</button>` : ''}
      ${x.statut === 'ATTENTE_GROUPE' && r.peut_groupe && x.demande_par !== me && x.agence_par !== me ? `<button class="btn" data-pd="${x.id}|APPROUVER">Approuver (groupe)</button><button class="btn danger" data-pd="${x.id}|REJETER">Rejeter</button>` : ''}
      ${x.statut === 'ACCORDE' && x.disponible > 0 && !x.fin_retrait && cfg.peut_retirer ? `<button class="btn" data-pr="${x.id}" data-d="${x.disponible}">Retirer</button>` : ''}
      ${x.statut === 'ACCORDE' && x.disponible > 0 && !x.fin_retrait && agence ? `<button class="btn second" data-pc="${x.id}">Clôturer le retrait</button>` : ''}
      ${x.statut === 'ACCORDE' && x.penalite_restante > 0 && estRole('ADMIN') ? `<button class="btn second" data-pxo="${x.id}" data-m="${x.penalite_restante}">Exonérer la pénalité</button>` : ''}
      ${x.statut === 'ACCORDE' && cfg.peut_encaisser && (x.fin_retrait || x.disponible <= 0) ? `<button class="btn" data-pe="${x.id}" data-r="${x.reste_du}" data-p="${x.prochaine ? x.prochaine.a_payer : x.reste_du}">Encaisser une échéance</button>` : ''}</div></div>`;
    const att = (r.retraits_en_attente || []).map((o) => `<div class="carte"><div class="ligne"><b>${esc(o.client)}</b><span class="badge">Retrait à valider</span></div><div class="doux">${esc(o.pret_id)} · demandé par ${esc(o.par)}</div>
      <div class="ligne"><span>Montant</span><b>${fmt(o.montant)} ${SYMB}</b></div>${agence && o.par !== me ? `<div class="liste-boutons"><button class="btn" data-pw="${o.guid}|APPROUVER">Approuver</button><button class="btn danger" data-pw="${o.guid}|REJETER">Rejeter</button></div>` : ''}</div>`).join('');
    afficher(att + (r.prets.length ? r.prets.map(carte).join('') : '<div class="carte"><p>Aucun prêt en cours.</p></div>') + ((r.soldes || []).length ? '<h3>Prêts soldés</h3>' + r.soldes.map(carte).join('') : ''));
    lierAnnuler();
    surClic('[data-pxo]', (el) => action(el, async () => {
      const motif = prompt(`Effacer la pénalité de ${fmt(el.dataset.m)} ${SYMB} ? C'est définitif.\nMotif (obligatoire) :`); if (!motif) return;
      const v = await apiOk('pret_exonerer', { id: el.dataset.pxo, motif }); toast(`Pénalité exonérée : ${fmt(v.montant)} ${SYMB}`); rafraichir();
    }));
    surClic('[data-px]', (el) => action(el, async () => {
      const motif = prompt(`Annuler ce remboursement de ${fmt(el.dataset.m)} ${SYMB} ? Le client le devra de nouveau.\nMotif (obligatoire) :`); if (!motif) return;
      await apiAnnuler('annuler', { guid: uuid(), cible: el.dataset.px, motif }); await synchroniser(true); toast('Remboursement annulé'); rafraichir();
    }));
    surClic('[data-pq]', (el) => action(el, async () => {
      const motif = prompt(`Demander l'annulation de ce remboursement de ${fmt(el.dataset.m)} ${SYMB} ? L'administrateur décidera.\nMotif (obligatoire) :`); if (!motif) return;
      await apiOk('annulation_demander', { guid: uuid(), cible: el.dataset.pq, motif }); toast('Demande envoyée à l\'administrateur', 5000); rafraichir();
    }));
    surClic('[data-pd]', (el) => action(el, async () => {
      const [id, dec] = el.dataset.pd.split('|'); let motif = '';
      if (dec === 'REJETER') { motif = prompt('Motif du rejet (obligatoire) :'); if (!motif) return; }
      await apiOk('pret_decider', { id, decision: dec, motif }); toast('Décision enregistrée'); rafraichir();
    }));
    surClic('[data-pr]', (el) => action(el, async () => {
      const m = Number(prompt(`Montant à retirer (disponible ${fmt(el.dataset.d)} ${SYMB}) :`, el.dataset.d)); if (!(m > 0)) return;
      const v = await apiOk('pret_retirer', { guid: uuid(), id: el.dataset.pr, montant: m }); await synchroniser(true); toast(v.message, 5000); rafraichir();
    }));
    surClic('[data-pc]', (el) => action(el, async () => {
      if (!confirm('Clôturer le retrait ? La part non retirée sera annulée et les intérêts correspondants effacés.')) return;
      await apiOk('pret_cloturer_retrait', { id: el.dataset.pc }); toast('Retrait clôturé'); rafraichir();
    }));
    surClic('[data-pe]', (el) => action(el, async () => {
      const m = Number(prompt(`Montant encaissé (échéance ${fmt(el.dataset.p)} ${SYMB}, reste dû ${fmt(el.dataset.r)} ${SYMB}) :`, el.dataset.p)); if (!(m > 0)) return;
      await apiOk('pret_encaisser', { guid: uuid(), id: el.dataset.pe, montant: m }); await synchroniser(true); toast('Remboursement enregistré'); rafraichir();
    }));
    surClic('[data-pw]', (el) => action(el, async () => {
      const [guid, dec] = el.dataset.pw.split('|'); let motif = '';
      if (dec === 'REJETER') { motif = prompt('Motif du rejet (obligatoire) :'); if (!motif) return; }
      await apiOk('pret_retrait_decider', { guid, decision: dec, motif }); await synchroniser(true); toast('Décision enregistrée'); rafraichir();
    }));
  }).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
};


/* ---------- Demandes de déboursement (v5.7) ---------- */
const LIB_DEMANDE_ST = { DEMANDE: 'À valider (flux 1)', DECAISSEMENT: 'Décaissement à valider (flux 2)', A_DEBOURSER: 'À débourser', PAYE: 'Payée', REJETE: 'Rejetée', EXPIRE: 'Expirée', ANNULE: 'Annulée' };
VUES.souffrance = () => {
  const actif = ecranActif();
  titre('Souffrance par produit');
  afficher('<div class="carte"><div class="doux">Chargement…</div></div>');
  apiOk('souffrance_rapport').then((r) => {
    if (!actif()) return;
    afficher(`<div class="carte"><div class="ligne"><b>Total</b><span>${r.total.nb} carte(s)</span></div>
      <div class="ligne"><span>Reste à devoir des avances</span><b>${fmt(r.total.encours)} ${SYMB}</b></div>
      <div class="ligne"><span>En souffrance (${r.seuil} jour(s) de retard ou plus)</span><b class="rouge">${fmt(r.total.souffrance)} ${SYMB} · ${r.total.pct} %</b></div></div>`
      + (r.produits.length ? r.produits.map((p) => `<div class="carte"><div class="ligne"><b>${esc(p.produit)}</b><span>${p.nb_cartes} carte(s)</span></div>
        <div class="ligne"><span>Reste à devoir</span><span>${fmt(p.encours)} ${SYMB}</span></div>
        <div class="ligne"><span>En souffrance</span><b>${fmt(p.souffrance)} ${SYMB} · ${p.pct} %</b></div>
        <table><tr><th>Collecteur</th><th class="n">Cartes</th><th class="n">Reste à devoir</th><th class="n">En souffrance</th></tr>
        ${p.collecteurs.map((c) => `<tr><td>${esc(c.collecteur || '-')}</td><td class="n">${c.nb_cartes}</td><td class="n">${fmt(c.encours)}</td><td class="n">${fmt(c.souffrance)}</td></tr>`).join('')}</table></div>`).join('')
        : '<p class="doux">Aucune avance à rembourser.</p>'));
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};

VUES.notifications = () => {
  const actif = ecranActif();
  titre('Notifications agence');
  afficher('<div class="carte"><div class="doux">Chargement…</div></div>');
  apiOk('notif_liste').then((r) => {
    if (!actif()) return;
    const msg = (x) => `AGN Finance · ${x.titre}\n${dateFr(String(x.date).slice(0, 10))} ${String(x.date).slice(11, 16)}${x.montant ? '\nMontant : ' + fmt(x.montant) + ' ' + SYMB + '' : ''}${x.par ? '\nPar : ' + x.par : ''}${x.detail ? '\n' + (['ANNULATION', 'ANN_DEMANDE', 'ANN_DECISION'].includes(x.evenement) ? 'Motif : ' : '') + x.detail : ''}`;
    let h = '';
    if (r.membre) {
      h += `<div class="carte"><div class="ligne"><b>${r.non_lues} non lue(s)</b>${r.non_lues ? '<button class="btn" data-nl="tous">Tout marquer comme lu</button>' : ''}</div></div>`;
      h += r.liste.length ? r.liste.map((x) => `<div class="carte"><div class="ligne"><b>${x.lu ? '' : '● '}${esc(x.titre)}</b><span class="doux">${dateFr(String(x.date).slice(0, 10))} ${esc(String(x.date).slice(11, 16))}</span></div>
        ${x.montant ? `<div>${fmt(x.montant)} ${SYMB}</div>` : ''}${x.par ? `<div class="doux">Par ${esc(x.par)}</div>` : ''}${x.detail ? `<div>${['ANNULATION', 'ANN_DEMANDE', 'ANN_DECISION'].includes(x.evenement) ? 'Motif : ' : ''}${esc(x.detail)}</div>` : ''}
        <div class="liste-boutons">${x.lu ? '' : `<button class="btn" data-nl="${x.id}">Marquer comme lue</button>`}<button class="btn" data-nwa="${x.id}">Envoyer par WhatsApp</button></div></div>`).join('') : '<p class="doux">Aucune notification.</p>';
    } else h += '<p class="doux">Vous ne faites pas partie du groupe « Notifications agence ».</p>';
    if (r.evenements) {
      h += `<div class="carte"><b>Événements qui notifient</b><div class="doux">Décochez ceux que l'agence ne veut pas suivre.</div>
        ${r.evenements.map((e) => `<label style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin:6px 0"><span>${esc(e.libelle)}</span><input type="checkbox" style="width:auto;flex:none" data-nev="${e.code}" ${e.actif ? 'checked' : ''}></label>`).join('')}
        <div class="doux">Membres : ${esc(r.membres.join(', '))} (modifiables dans « Groupes »)</div></div>`;
    }
    afficher(h);
    surClic('[data-nl]', (el) => action(el, async () => { await apiOk('notif_lire', el.dataset.nl === 'tous' ? { tous: true } : { ids: [el.dataset.nl] }); await synchroniser(true); rafraichir(); }));
    surClic('[data-nwa]', (el) => { const x = r.liste.find((y) => y.id === el.dataset.nwa); if (x) window.open(`https://wa.me/?text=${encodeURIComponent(msg(x))}`, '_blank'); });
    document.querySelectorAll('[data-nev]').forEach((c) => c.addEventListener('change', () => action(c, async () => {
      const actifs = [...document.querySelectorAll('[data-nev]')].filter((i) => i.checked).map((i) => i.dataset.nev);
      await apiOk('notif_evenements', { actifs }); toast('Événements enregistrés');
    })));
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};

VUES.renouvellements = () => {
  const actif = ecranActif();
  titre('Cartes à renouveler');
  afficher('<div class="carte"><div class="doux">Chargement…</div></div>');
  apiOk('renouvellement_liste').then((r) => {
    if (!actif()) return;
    if (!r.actif) { afficher('<div class="alerte">Le renouvellement des cartes n\'est pas activé dans cette agence.</div>'); return; }
    const carte = (x) => `<div class="carte"><div class="ligne"><b>${esc(x.client)}</b><span class="badge">${x.a_venir ? 'Fin le ' + dateFr(x.date_fin) : (x.pleine ? 'Terminée' : 'Incomplète')}</span></div>
      <div class="doux">${esc(x.produit)} · ${x.cycle_mois} mois · collecteur ${esc(x.collecteur || '-')} · fin le ${dateFr(x.date_fin)}</div>
      <div class="ligne"><span>Mise actuelle</span><span>${fmt(x.mise_tontine)} ${SYMB}${x.mise_epargne ? ' + ' + fmt(x.mise_epargne) + ' ' + SYMB + ' épargne' : ''}</span></div>
      <div class="ligne"><span>Mise du prochain cycle</span><b>${fmt(x.prop_tontine)} ${SYMB}${x.prop_epargne ? ' + ' + fmt(x.prop_epargne) + ' ' + SYMB + ' épargne' : ''}</b></div>
      <div class="doux">${x.signalee ? 'Mise signalée par le client' : 'Mise reconduite sans changement'}${x.peut_signaler ? ' · à signaler avant le ' + dateFr(x.date_limite) : ''}</div>
      ${x.motif && !x.a_venir ? `<div class="alerte">${esc(x.motif)}</div>` : ''}
      <div class="liste-boutons">
        ${x.peut_signaler ? `<button class="btn second" data-rm="${x.carte_id}" data-t="${x.prop_tontine}" data-e="${x.prop_epargne}">Mise du prochain cycle</button>` : ''}
        ${x.creatable ? `<button class="btn" data-rc="${x.carte_id}">Créer la nouvelle carte</button>` : ''}
        ${x.peut_renoncer ? `<button class="btn danger" data-rr="${x.carte_id}">Client renonce</button>` : ''}</div></div>`;
    const fin = r.liste.filter((x) => !x.a_venir), avenir = r.liste.filter((x) => x.a_venir);
    afficher(`<div class="doux">${r.auto ? 'Création automatique le lendemain de la fin de la carte.' : 'Création par le collecteur.'} Date limite pour changer la mise : ${r.delai} jour(s) avant la fin.</div>` +
      (fin.length ? fin.map(carte).join('') : '<div class="carte"><p>Aucune carte terminée à renouveler.</p></div>') +
      (avenir.length ? `<h3>Fin de carte proche (${avenir.length})</h3>${avenir.map(carte).join('')}` : ''));
    surClic('[data-rm]', (el) => action(el, async () => {
      const t = prompt('Mise tontine du prochain cycle (F) :', el.dataset.t); if (t === null) return;
      let e = 0; if (Number(el.dataset.e) > 0) { const v = prompt('Mise épargne du prochain cycle (F) :', el.dataset.e); if (v === null) return; e = Number(v); }
      await apiOk('renouvellement_mise', { carte_id: el.dataset.rm, mise_tontine: Number(t), mise_epargne: e }); toast('Mise enregistrée'); rafraichir();
    }));
    surClic('[data-rc]', (el) => action(el, async () => {
      if (!confirm('Créer la nouvelle carte ?')) return;
      const x = await apiOk('renouvellement_creer', { carte_id: el.dataset.rc }); toast(x.message_validation || 'Nouvelle carte créée'); await synchroniser(true); rafraichir();
    }));
    surClic('[data-rr]', (el) => action(el, async () => {
      const motif = prompt('Motif (obligatoire) :'); if (!motif) return;
      await apiOk('renouvellement_renoncer', { carte_id: el.dataset.rr, motif }); toast('Enregistré'); rafraichir();
    }));
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};

VUES.virements = () => {
  const actif = ecranActif();
  titre('Virements entre clients');
  afficher('<div class="carte"><div class="doux">Chargement…</div></div>');
  apiOk('virement_liste').then((r) => {
    if (!actif()) return;
    if (!r.actif) { afficher('<div class="alerte">Les virements entre clients ne sont pas activés dans cette agence.</div>'); return; }
    const TD = { DETTE: 'Dette', CREDIT: 'Crédit', PRET: 'Prêt' }, ST = { DEMANDE: 'À valider', EXECUTE: 'Exécuté', REJETE: 'Rejeté', ANNULE: 'Annulé' };
    const ligne = (v) => `<div class="carte"><div class="ligne"><b>${esc(v.payeur)} → ${esc(v.debiteur)}</b><span class="badge">${ST[v.statut] || v.statut}</span></div>
      <div class="doux">${TD[v.type_dette] || v.type_dette} · ${fmt(v.montant)} ${SYMB}${v.frais ? ' · frais ' + fmt(v.frais) + ' ' + SYMB + '' : ''} · par ${esc(v.demande_par)}${v.motif ? ' · ' + esc(v.motif) : ''}</div>
      <div class="liste-boutons">${v.statut === 'DEMANDE' && r.peut_decider ? `<button class="btn" data-va="${v.id}">Valider</button><button class="btn danger" data-vr="${v.id}">Rejeter</button>` : ''}
      ${v.statut === 'DEMANDE' && v.demande_par === moi().login ? `<button class="btn second" data-vt="${v.id}">Retirer ma demande</button>` : ''}
      ${v.statut === 'EXECUTE' && r.est_admin ? `<button class="btn danger" data-vn="${v.id}">Annuler le virement</button>` : ''}</div></div>`;
    const form = r.peut_demander ? `<div class="carte"><b>Nouveau virement</b>
      <label for="bq">Client qui paie</label><input id="bq" placeholder="Rechercher un nom"><select id="bp"></select>
      <label for="aq">Client dont on règle la dette</label><input id="aq" placeholder="Rechercher un nom"><select id="ap"></select>
      <div id="zone"></div></div>` : '';
    afficher(`<div class="doux">${r.flux === 'DIRECT' ? 'Exécution immédiate.' : 'Le chef valide la demande, puis le virement s\'exécute.'}</div>${form}` +
      (r.liste.length ? r.liste.map(ligne).join('') : '<div class="carte"><p>Aucun virement.</p></div>'));
    const rec = () => rafraichir();
    surClic('[data-va]', (el) => action(el, async () => { if (!confirm('Valider et exécuter ce virement ?')) return; await apiOk('virement_decider', { id: el.dataset.va, decision: 'APPROUVER' }); await synchroniser(true); toast('Virement exécuté'); rec(); }));
    surClic('[data-vr]', (el) => action(el, async () => { const m = prompt('Motif du rejet (obligatoire) :'); if (!m) return; await apiOk('virement_decider', { id: el.dataset.vr, decision: 'REJETER', motif: m }); rec(); }));
    surClic('[data-vt]', (el) => action(el, async () => { await apiOk('virement_decider', { id: el.dataset.vt, decision: 'RETIRER' }); rec(); }));
    surClic('[data-vn]', (el) => action(el, async () => { const m = prompt('Motif de l\'annulation (obligatoire) :'); if (!m) return; await apiAnnuler('virement_annuler', { id: el.dataset.vn, motif: m }); await synchroniser(true); toast('Virement annulé'); rec(); }));
    if (!r.peut_demander) return;
    const cls = D().clients || [];
    const remplir = (sel, q) => { const t = q.trim().toLowerCase(); const l = cls.filter((c) => !t || (c.nom + ' ' + (c.prenom || '')).toLowerCase().includes(t)).slice(0, 30);
      sel.innerHTML = '<option value="">— choisir —</option>' + l.map((c) => `<option value="${esc(c.id)}">${esc(c.nom)} ${esc(c.prenom || '')}</option>`).join(''); };
    const nom = (id) => { const c = client(id); return c ? (c.nom + ' ' + (c.prenom || '')).trim() : ''; };
    remplir($('#bp'), ''); remplir($('#ap'), '');
    $('#bq').addEventListener('input', () => remplir($('#bp'), $('#bq').value)); $('#aq').addEventListener('input', () => remplir($('#ap'), $('#aq').value));
    let opt = null;
    const zone = async () => {
      const b = $('#bp').value, a = $('#ap').value; opt = null;
      if (!b || !a) { $('#zone').innerHTML = ''; return; }
      try { opt = await apiOk('virement_options', { payeur_id: b, debiteur_id: a }); } catch (e) { $('#zone').innerHTML = `<div class="alerte rouge">${esc(e.message)}</div>`; return; }
      if (!opt.dettes.length) { $('#zone').innerHTML = '<div class="alerte">Ce client n\'a aucune dette que l\'on puisse solder par virement.</div>'; return; }
      $('#zone').innerHTML = `<label for="dt">Dette à solder</label><select id="dt">${opt.dettes.map((d, i) => `<option value="${i}">${esc(d.libelle)} · reste ${fmt(d.reste)} ${SYMB}</option>`).join('')}</select>
        <label for="sr">Compte qui paie</label><select id="sr">${opt.sources.map((s, i) => `<option value="${i}">${esc(s.libelle)} · disponible ${fmt(s.max)} ${SYMB}</option>`).join('')}</select>
        <label for="vm">Montant du virement (F)</label><input id="vm" class="montant" inputmode="numeric">
        <div id="pv" class="alerte">Saisissez le montant.</div><button class="btn plein" id="vok" disabled>${r.flux === 'DIRECT' ? 'Virer maintenant' : 'Envoyer la demande'}</button>`;
      ['dt', 'sr', 'vm'].forEach((i) => $('#' + i).addEventListener('input', maj)); $('#vok').addEventListener('click', envoyer); maj();
    };
    const calc = () => {
      const d = opt.dettes[Number($('#dt').value)], s = opt.sources[Number($('#sr').value)], m = Math.floor(Number($('#vm').value) || 0);
      const f = opt.frais.type === 'FIXE' ? Math.round(opt.frais.valeur) : opt.frais.type === 'POURCENT' ? Math.round(m * opt.frais.valeur / 100) : 0;
      const credit = opt.frais.payeur === 'A' ? m - f : m;
      return { d, s, m, f, credit, total: credit + f };
    };
    const maj = () => {
      const c = calc(); let msg = '', bon = false;
      if (c.m <= 0) msg = 'Saisissez le montant.';
      else if (c.credit <= 0) msg = 'Les frais dépassent le montant.';
      else if (c.s.type === 'TONTINE' && c.f > 0) msg = 'Avec des frais, le compte qui paie doit être l\'épargne.';
      else if (c.total > c.s.max) msg = 'Solde disponible insuffisant (' + fmt(c.s.max) + ' ' + SYMB + ').';
      else if (c.credit > c.d.reste) msg = 'Le montant dépasse la dette (' + fmt(c.d.reste) + ' ' + SYMB + ').';
      else { bon = true; msg = `${nom($('#bp').value)} sort ${fmt(c.total)} ${SYMB}${c.f ? ' (frais ' + fmt(c.f) + ' ' + SYMB + ')' : ''} ; la dette de ${nom($('#ap').value)} baisse de ${fmt(c.credit)} ${SYMB}.`; }
      $('#pv').textContent = msg; $('#pv').className = 'alerte ' + (bon ? 'verte' : 'rouge'); $('#vok').disabled = !bon;
    };
    const envoyer = (ev) => action(ev.currentTarget, async () => {
      const c = calc(); if (!confirm('Confirmer le virement de ' + fmt(c.m) + ' ' + SYMB + ' ?')) return;
      const x = await apiOk('virement_demander', { guid: uuid(), payeur_id: $('#bp').value, debiteur_id: $('#ap').value, type_dette: c.d.type, cible: c.d.cible, compte: c.d.compte, source: c.s.type, source_carte: c.s.carte_id, montant: c.m });
      await synchroniser(true); toast(x.execute ? 'Virement exécuté' : 'Demande envoyée pour validation'); rec();
    });
    $('#bp').addEventListener('change', zone); $('#ap').addEventListener('change', zone);
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};

VUES.demandes_ann = () => {
  const actif = ecranActif();
  titre('Demandes d\'annulation');
  afficher('<div class="carte"><div class="doux">Chargement…</div></div>');
  const LIB = { DEMANDE: 'À valider', VALIDEE: 'Validée', REJETEE: 'Rejetée', EXPIREE: 'Expirée' };
  apiOk('annulation_liste').then((r) => {
    if (!actif()) return;
    afficher(r.liste.length ? r.liste.map((x) => `<div class="carte"><div class="ligne"><b>${esc(x.client)}</b><span class="badge">${esc(LIB[x.statut] || x.statut)}</span></div>
      <div class="doux">${esc(TYPE_LIBELLE[x.type_op] || x.type_op)} · ${fmt(x.montant)} ${SYMB} · demandée par ${esc(x.demande_par)} le ${dateFr(x.demande_le)}</div>
      <div>Motif : ${esc(x.motif)}</div>${friseHtml(x.frise)}
      ${x.limite ? `<div class="doux">Réponse attendue avant le ${dateFr(x.limite.slice(0, 10))} à ${esc(x.limite.slice(11, 16))} (sinon la demande expire)</div>` : ''}
      ${x.decide_par ? `<div class="doux">Décision de ${esc(x.decide_par)}${x.motif_decision ? ' : ' + esc(x.motif_decision) : ''}</div>` : (x.statut === 'EXPIREE' && x.motif_decision ? `<div class="alerte rouge">${esc(x.motif_decision)}</div>` : '')}
      ${x.peut_decider ? `<div class="liste-boutons"><button class="btn" data-ad="${x.id}|VALIDER">Valider l'annulation</button><button class="btn danger" data-ad="${x.id}|REJETER">Rejeter</button></div>` : (x.statut === 'DEMANDE' && x.admin_seul && !estRole('ADMIN') ? '<div class="doux">Seul l\'administrateur peut valider cette annulation.</div>' : '')}</div>`).join('')
      : '<p class="doux">Aucune demande d\'annulation.</p>');
    surClic('[data-ad]', (el) => action(el, async () => {
      const [id, decision] = el.dataset.ad.split('|');
      let motif = '';
      if (decision === 'REJETER') { motif = prompt('Motif du rejet (obligatoire) :'); if (!motif) return; }
      await apiAnnuler('annulation_decider', { guid: uuid(), id, decision, motif });
      toast(decision === 'VALIDER' ? 'Opération annulée' : 'Demande rejetée'); await synchroniser(true); rafraichir();
    }));
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};

/* ---------- v5.78 : frise du niveau d'une demande ---------- */
function friseHtml(frise) {
  if (!frise || !frise.length) return '';
  const ICONE = { FAIT: '✔', EN_COURS: '●', A_VENIR: '○', STOP: '✖' };
  return '<ul class="frise">' + frise.map((e) => {
    let d = '';
    if (e.etat === 'EN_COURS') {
      const a = e.attendus || [];
      const dej = (e.deja || []).length ? `Déjà validé par ${esc(e.deja.join(', '))} · ` : '';
      d = (e.progres ? `${esc(e.progres)} validation(s) · ` : '') + dej + (a.length ? `En attente de ${esc(a.slice(0, 3).join(', '))}${a.length > 3 ? ` <details class="frise-plus"><summary>et ${a.length - 3} autre(s)</summary>${esc(a.slice(3).join(', '))}</details>` : ''}` : 'En attente d\'une personne habilitée');
      if (e.limite) d += ` · avant le ${dateFr(e.limite.slice(0, 10))} à ${esc(e.limite.slice(11, 16))}`;
    } else if (e.etat !== 'A_VENIR') {
      d = e.inconnu ? 'non enregistré' : `${e.par ? 'par ' + esc(e.par) : ''}${e.le ? ' le ' + dateFr(e.le) : (e.sans_date ? ' · date non enregistrée' : '')}`;
      if (e.motif && e.etat === 'STOP') d += `${d ? ' · ' : ''}${esc(e.motif)}`;
    }
    return `<li class="frise-${e.etat.toLowerCase().replace('_', '-')}"><span class="frise-i">${ICONE[e.etat]}</span><span><b>${esc(e.libelle)}</b>${d ? `<br><span class="doux">${d}</span>` : ''}</span></li>`;
  }).join('') + '</ul>';
}
const cleFiltreDemandes = (login) => 'agn_filtre_demandes_' + login;
VUES.mes_demandes = () => {
  const actif = ecranActif();
  titre('Mes demandes');
  let f = {}; try { f = JSON.parse(localStorage.getItem(cleFiltreDemandes(S.session.utilisateur.login)) || '{}'); } catch (e) { f = {}; }
  const charger = () => {
    $('#md-res').innerHTML = '<div class="carte"><div class="doux">Chargement…</div></div>';
    apiOk('mes_demandes', f).then((r) => {
      if (!actif()) return;
      const carte = (x) => `<div class="carte"><div class="ligne"><b>${esc(x.client)}</b><span class="badge">${esc(x.statut_libelle || LIB_DEMANDE_ST[x.statut] || x.statut)}</span></div>
        <div class="doux">${esc(x.mode_libelle)} · ${fmt(x.montant)} ${SYMB} · demandée par ${esc(x.demande_par)} le ${dateFr(x.demande_le)}</div>${friseHtml(x.frise)}</div>`;
      $('#md-res').innerHTML = (r.ag_indispo ? `<div class="alerte">${esc(r.ag_indispo)}</div>` : '') + (r.liste.length ? r.liste.map(carte).join('') : '<div class="carte"><p>Aucune demande pour ce filtre.</p></div>') + (r.jours ? `<p class="doux">Les demandes terminées restent visibles ${r.jours} jours.</p>` : '');
    }).catch((e) => { if (actif()) $('#md-res').innerHTML = `<div class="alerte rouge">${esc(e.message)}</div>`; });
  };
  const chef = estRole('ADMIN', 'CHEF');
  afficher(`<div class="carte"><div class="grille">
    <div><label for="md-s">Statut</label><select id="md-s"><option value="">Tous</option><option value="EN_COURS">En cours</option><option value="TERMINEES">Terminées</option><option value="PAYE">Payées ou validées</option><option value="REJETE">Rejetées</option><option value="EXPIRE">Expirées</option><option value="ANNULE">Annulées</option></select></div>
    <div><label for="md-t">Type</label><select id="md-t"><option value="">Tous</option><option value="AVANCE">Avance</option><option value="RETRAIT_ANTICIPE">Retrait anticipé</option><option value="DEBOURSEMENT">Déboursement</option><option value="ANNULATION">Annulation</option><option value="DEPENSE">Dépense</option><option value="RETRAIT_EPARGNE">Retrait d'épargne</option><option value="OUVERTURE_CARTE">Ouverture de carte</option><option value="DEMANDE_CLIENT">Demande du client</option><option value="PAIEMENT_CLIENT">Paiement du client</option><option value="TRANSFERT_CAISSE">Transfert de caisse</option><option value="TRANSFERT_AGENCE">Transfert entre agences</option><option value="CREDIT">Crédit</option><option value="PRET">Prêt</option><option value="VIREMENT">Virement entre clients</option><option value="ARRETE">Arrêté de caisse</option><option value="REGULARISATION">Régularisation</option><option value="RENOUVELLEMENT">Renouvellement de carte</option></select></div>
    ${chef ? '<div><label for="md-p">Personne</label><select id="md-p"><option value="">Toutes</option></select></div>' : ''}
    <div><label for="md-d">Du</label><input id="md-d" type="date"></div><div><label for="md-a">Au</label><input id="md-a" type="date"></div></div></div><div id="md-res"></div>`);
  const lire = () => { f = { statut: $('#md-s').value, type: $('#md-t').value, personne: chef ? $('#md-p').value : '', du: $('#md-d').value, au: $('#md-a').value }; try { localStorage.setItem(cleFiltreDemandes(S.session.utilisateur.login), JSON.stringify(f)); } catch (e) { /* tant pis */ } };
  const poser = () => { $('#md-s').value = f.statut || ''; $('#md-t').value = f.type || ''; if (chef && $('#md-p')) $('#md-p').value = f.personne || ''; $('#md-d').value = f.du || ''; $('#md-a').value = f.au || ''; };
  poser();
  if (chef) apiOk('mes_demandes', { statut: 'ZZ' }).then((r) => { if (!actif()) return; $('#md-p').innerHTML = '<option value="">Toutes</option>' + r.personnes.map((x) => `<option value="${esc(x.login)}">${esc(x.nom)}</option>`).join(''); $('#md-p').value = f.personne || ''; }).catch(() => {});
  ['#md-s', '#md-t', '#md-p', '#md-d', '#md-a'].forEach((id) => { const el = $(id); if (el) el.addEventListener('change', () => { lire(); charger(); }); });
  charger();
};
VUES.demandes_deb = () => {
  const actif = ecranActif();
  titre('Demandes de déboursement');
  afficher('<div class="carte"><div class="doux">Chargement…</div></div>');
  apiOk('demande_deb_liste').then((r) => {
    if (!actif()) return;
    const carte = (x) => `<div class="carte"><div class="ligne"><b>${esc(x.client)}</b><span class="badge">${esc(LIB_DEMANDE_ST[x.statut] || x.statut)}</span></div>
      ${x.groupe ? `<div><span class="badge">Retrait groupé ${esc(x.groupe.slice(0, 6).toUpperCase())}</span> <span class="doux">${esc(x.carte_id)}</span></div>` : ''}<div class="doux">${esc(x.mode_libelle)} · ${esc(x.produit)} · demandée par ${esc(x.demande_par)} le ${dateFr(x.demande_le)}</div>${friseHtml(x.frise)}
      ${x.mode === 'AVANCE' ? `<div class="ligne"><span>Avance demandée</span><b>${fmt(x.montant)} ${SYMB}</b></div><div class="ligne"><span>Frais de service · net au client</span><span>${fmt(x.frais_estimes)} ${SYMB} · ${fmt(x.net_estime)} ${SYMB}</span></div>` : ''}
      ${x.flux1_par ? `<div class="doux">Flux 1 validé par ${esc(x.flux1_par)}${x.flux2_par ? ' · décaissement validé par ' + esc(x.flux2_par) : ''}${x.paye_par ? ' · payé par ' + esc(x.paye_par) : ''}</div>` : ''}
      ${x.limite && (x.statut === 'DEMANDE' || x.statut === 'DECAISSEMENT') ? `<div class="doux">Réponse attendue avant le ${dateFr(x.limite.slice(0, 10))} à ${esc(x.limite.slice(11, 16))} (sinon rejet automatique)</div>` : ''}
      ${x.motif && ['REJETE', 'EXPIRE', 'ANNULE'].includes(x.statut) ? `<div class="alerte rouge">${esc(x.motif)}</div>` : ''}
      <div class="liste-boutons">
        ${x.peut_decider ? `<button class="btn" data-dd="${x.id}|APPROUVER">${x.statut === 'DEMANDE' ? 'Valider la demande' : 'Valider le décaissement'}</button>${x.mode !== 'AVANCE' && !x.exo_penalite ? `<button class="btn second" data-dd="${x.id}|APPROUVER|EXO">Valider et exonérer la pénalité</button>` : ''}<button class="btn danger" data-dd="${x.id}|REJETER">Rejeter</button>` : ''}
        ${x.exo_penalite ? `<div class="alerte">Pénalité exonérée par ${esc(x.exo_par)} : ${esc(x.exo_motif)}</div>` : ''}
        ${x.peut_payer ? `<button class="btn" data-dp="${x.id}" data-c="${x.carte_id}" data-m="${esc(x.mode)}" data-mt="${x.montant}" data-rs="${esc(x.restitution || '')}" data-em="${x.epargne_montant === '' || x.epargne_montant === undefined ? '' : x.epargne_montant}">Débourser (paiement en caisse)</button>` : ''}
        ${x.peut_annuler ? `<button class="btn second" data-da="${x.id}">Annuler la demande</button>` : ''}</div></div>`;
    const ouv = r.liste.filter((x) => ['DEMANDE', 'DECAISSEMENT', 'A_DEBOURSER'].includes(x.statut)), clos = r.liste.filter((x) => !ouv.includes(x)).slice(0, 30);
    afficher(!r.flux ? '<div class="alerte">Les demandes de déboursement ne sont pas activées dans cette agence.</div>' : '' +
      (ouv.length ? ouv.map(carte).join('') : '<div class="carte"><p>Aucune demande en cours.</p></div>') + (clos.length ? `<details><summary>Dernières demandes terminées (${clos.length})</summary>${clos.map(carte).join('')}</details>` : ''));
    surClic('[data-dd]', (el) => action(el, async () => {
      const [id, dec, opt] = el.dataset.dd.split('|'); let motif = ''; let exo = {};
      if (dec === 'REJETER') { motif = prompt('Motif du rejet (obligatoire) :'); if (!motif) return; }
      if (opt === 'EXO') { const mo = prompt('Motif de l\'exonération de la pénalité (obligatoire) :'); if (!mo) return; exo = { exonerer_penalite: true, motif_exo: mo }; }
      await apiOk('demande_deb_decider', Object.assign({ id, decision: dec, motif }, exo)); toast('Décision enregistrée'); rafraichir();
    }));
    surClic('[data-dp]', (el) => aller('debourser', { carte: el.dataset.c, demande: el.dataset.dp, dmode: el.dataset.m, dmontant: el.dataset.mt, drest: el.dataset.rs, dem: el.dataset.em }));
    surClic('[data-da]', (el) => action(el, async () => {
      if (!confirm('Annuler cette demande ?')) return;
      await apiOk('demande_deb_annuler', { id: el.dataset.da }); toast('Demande annulée'); rafraichir();
    }));
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};

/* ---------- KYC et relevé certifié (v2.7) ---------- */
VUES.kyc = () => {
  const actif = ecranActif();
  titre('Dossiers KYC');
  afficher('<div class="carte"><div class="doux">Chargement…</div></div>');
  apiOk('kyc_liste').then((r) => {
    if (!actif()) return;
    if (!r.actif) { afficher('<div class="carte"><p>Le contrôle KYC est désactivé (paramètre <b>kyc_actif</b>).</p></div>'); return; }
    afficher(`<div class="carte"><div class="ligne"><span>Dossiers à régulariser</span><b>${r.incomplets}</b></div><div class="ligne"><span>Dossiers renforcés</span><b>${r.renforces}</b></div></div>
      ${r.liste.length ? `<div class="carte"><table><tr><th>Client</th><th>Niveau</th><th>À faire</th></tr>${r.liste.map((x) => `<tr><td><a href="#" data-cl="${esc(x.id)}">${esc(x.nom)}</a></td><td>${x.expire === 'EXPIREE' ? 'Expirée' : x.expire === 'BIENTOT' ? 'Expire ' + dateFr(x.piece_expire) : x.niveau === 'INCOMPLET' ? 'Incomplet' : 'Standard'}</td><td>${x.manques.map(esc).join(', ') || '—'}</td></tr>`).join('')}</table></div>` : '<div class="carte"><p>Tous les dossiers sont en règle.</p></div>'}`);
    surClic('[data-cl]', (el) => aller('client', { id: el.dataset.cl }));
  }).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
};

const LIB_VUE_REL = { CONSOLIDE: 'consolidé', DETAILLE: 'consolidé détaillé', TONTINE: 'tontine', EPARGNE: 'épargne', ADOGBE: 'adogbè' };
const releveHtml = (r) => {
    const qr = r.qr ? (qrSvg(r.qr, 3, null) || `<div class="doux">${MENTION_QR}</div>`) : '';
    const det = r.vue === 'DETAILLE', cpt = (l) => ({ EPARGNE: 'Épargne', ADOGBE: 'Adogbè' })[l.compte] || 'Tontine';
    const corps = `<div class="rel-imp"><h2 style="text-align:center;font-size:15px">${esc(r.agence.nom)} — Relevé de compte${r.vue && r.vue !== 'CONSOLIDE' ? ' ' + LIB_VUE_REL[r.vue] : ''}</h2>
      <div>Client : <b>${esc(r.client.nom)}</b>${r.client.telephone ? ' · ' + esc(r.client.telephone) : ''}<br>Étendue : <b>${esc(r.etendue_libelle || 'Tous les contrats')}</b> · Version : <b>${esc(LIB_VUE_REL[r.vue] || 'consolidé')}</b><br>Période : du ${dateFr(r.du)} au ${dateFr(r.au)} · émis le ${dateFr(r.emis_le)}</div>
      <table class="rel-t" border="1" cellpadding="3"><tr><th>Date</th><th>Carte</th><th>Opération</th>${det ? '<th class="r-recu">Compte</th>' : ''}<th class="r-recu">Reçu</th><th>Débit</th><th>Crédit</th><th>Solde</th></tr>
      <tr><td colspan="3"><b>Solde au ${dateFr(r.du)}</b></td>${det ? '<td class="r-recu"></td>' : ''}<td class="r-recu"></td><td></td><td></td><td class="r-n"><b>${fmt(r.solde_depart)}</b></td></tr>
      ${r.lignes.map((l) => `<tr><td>${dateFr(l.date)}</td><td>${esc(l.carte || '—')}</td><td>${esc(l.libelle).replace(/éch\. /g, 'éch.\u00a0')}<div class="r-sous">${esc([det ? cpt(l) : '', l.recu].filter(Boolean).join(' · '))}</div></td>${det ? `<td class="r-recu">${cpt(l)}</td>` : ''}<td class="r-recu">${esc(l.recu)}</td><td class="r-n">${l.sortie ? fmt(l.sortie) : ''}</td><td class="r-n">${l.entree ? fmt(l.entree) : ''}</td><td class="r-n">${fmt(l.solde)}</td></tr>`).join('')}
      <tr><td colspan="3"><b>Total</b></td>${det ? '<td class="r-recu"></td>' : ''}<td class="r-recu"></td><td class="r-n"><b>${fmt(r.sorties)}</b></td><td class="r-n"><b>${fmt(r.entrees)}</b></td><td class="r-n"><b>${fmt(r.solde_final)}</b></td></tr></table>
      ${r.etendue && r.etendue !== 'T' ? '<div class="doux" style="font-size:11px">Les opérations sans carte (par exemple un retrait d\'épargne libre) n\'apparaissent que dans « Tous les contrats ».</div>' : ''}
      <div>Solde final : <b>${fmt(r.solde_final)} ${SYMB}${r.solde_final < 0 ? ' — débiteur : le client doit cette somme' : ''}</b> · ${r.nb} ligne(s)</div>
      <div>Total des frais de la période : <b>${fmt(r.frais)} ${SYMB}</b> (frais, commissions et pénalités)</div>
      <div class="doux" style="font-size:11px">Crédit : l'argent versé par le client. Débit : les retraits et les frais.${r.lignes.some((l) => /^Vers\./.test(l.libelle)) ? ' Vers. = versement, éch. = échéance.' : ''}</div>
      ${r.code ? `<div style="display:flex;gap:10px;align-items:center;margin-top:8px">${qr}<div>Code de contrôle : <b>${esc(r.code)}</b><br><span class="doux" style="font-size:10px">${esc(r.qr)}</span></div></div>` : ''}
      ${r.mention ? `<p style="font-size:11px">${esc(r.mention)}</p>` : ''}</div>`;
  return corps;
};

const LIB_COMPTE = { TONTINE: 'Tontine', EPARGNE: 'Épargne', ADOGBE: 'Adogbè' };
/* v5.97 : retrait groupé de plusieurs cartes terminées d'un même produit */
function recuGroupeHtml(c, res) {
  const lignes = res.cartes.map((x) => x.operation).map((o) => `<tr><td>${esc(o.carte_id)}</td><td>${esc(o.recu)}</td><td align="right">${fmt(o.montant)} ${SYMB}${o.statut === 'A_CONFIRMER' ? '<br>à confirmer' : ''}</td></tr>`).join('');
  return `<h2>Reçu groupé de retrait</h2><p><b>${esc((D().agence || {}).nom || '')}</b><br>${esc(`${c.nom} ${c.prenom || ''}`.trim())} (${esc(c.id)})<br>${dateFr(dateHeureLocale().slice(0, 10))} · ${esc(moi().login)}</p>
    <table style="width:100%;border-collapse:collapse" border="1" cellpadding="6"><tr><th>Carte</th><th>Reçu</th><th>Net</th></tr>${lignes}
    <tr><td colspan="2"><b>Total payé</b></td><td align="right"><b>${fmt(res.total_paye)} ${SYMB}</b></td></tr>
    ${res.total_a_confirmer ? `<tr><td colspan="2">En attente du double contrôle, non payé</td><td align="right">${fmt(res.total_a_confirmer)} ${SYMB}</td></tr>` : ''}</table>`;
}
VUES.retrait_groupe = (p) => {
  const actif = ecranActif(), c = client(p.client), g = uuid();   // un seul identifiant par écran : un nouvel essai après coupure ne paie pas deux fois
  titre('Retirer plusieurs cartes');
  afficher('<div class="carte"><div class="doux">Chargement…</div></div>');
  apiOk('retrait_groupe_liste', { client_id: c.id }).then((r) => {
    if (!actif()) return;
    const nom = `<b>${esc(c.nom)} ${esc(c.prenom || '')}</b>`;
    if (r.cartes.length < 2) return afficher(`<div class="carte">${nom}<p>Il faut au moins deux cartes terminées pour un retrait groupé.</p></div>`);
    const cases = () => [...document.querySelectorAll('[data-rk]')];
    const choix = () => r.cartes.filter((x) => cases().some((e) => e.checked && e.dataset.rk === x.carte_id));
    const total = (k) => choix().reduce((t, x) => t + x[k], 0);
    const photo = () => !r.flux && (choix().some((x) => justifRequis(x.brut)) || (r.validation === 'TOTAL' && justifRequis(total('brut'))));
    afficher(`<div class="carte">${nom}
      ${r.flux ? '<div class="alerte">Circuit de demandes actif : une demande par carte sera créée, à valider puis à payer comme d\'habitude.</div>' : ''}
      ${r.cartes.map((x) => `<label class="ligne"><span><input type="checkbox" style="width:auto" data-rk="${esc(x.carte_id)}" data-pr="${esc(x.produit)}"> ${esc(x.carte_id)} · ${esc(x.libelle)} · fin ${dateFr(x.fin)}</span><b style="white-space:nowrap">${fmt(x.net)} ${SYMB}</b></label>`).join('')}
      <div class="ligne"><b>Total</b><b id="rgt">0 ${SYMB}</b></div>
      <div class="doux">Montants avant une éventuelle dette d'épargne ou un crédit. L'épargne reste sur le compte du client.</div>
      ${cfgPhotos().actif && !r.flux ? champPhoto('justif', 'Photo du justificatif (signature, pièce…)', false) : ''}
      <button class="btn plein" id="rgok">${r.flux ? 'Créer les demandes' : 'Débourser les cartes cochées'}</button></div>`);
    PH.tmp = {}; brancherPhotos();
    cases().forEach((e) => e.addEventListener('change', () => {
      const pr = (choix()[0] || {}).produit;
      cases().forEach((x) => { x.disabled = !!pr && x.dataset.pr !== pr; });
      $('#rgt').textContent = fmt(total('net')) + ' ' + SYMB;
    }));
    surClic('#rgok', (b) => action(b, async () => {
      const l = choix();
      if (l.length < 2) throw new Error('Cochez au moins deux cartes');
      if (photo() && !PH.tmp.justif) throw new Error('La photo du justificatif est obligatoire pour ce montant');
      if (!confirm(`${r.flux ? 'Créer une demande pour' : 'Débourser'} ${l.length} cartes, total ${fmt(total('net'))} ${SYMB} ?`)) return;
      const res = await apiOk('retrait_groupe', { guid: g, cartes: l.map((x) => x.carte_id) });
      if (res.mode === 'DEMANDES') { toast(`${res.nb} demandes créées`, 5000); aller('demandes_deb', {}, true); return; }
      const ph = PH.tmp.justif;
      for (const { operation: o } of res.cartes) {
        const x = l.find((y) => y.carte_id === o.carte_id);
        S.recus[o.guid] = { guid: o.guid, recu: o.recu, type: 'DEBOURSEMENT', date: dateHeureLocale(), statut: o.statut, montant: Number(o.montant), login: moi().login, code_collecteur: moi().code_collecteur,
          client: `${c.nom} ${c.prenom || ''}`, client_tel: c.telephone, carte_id: o.carte_id, libelle: 'Retrait groupé - ' + x.libelle, extra: [] };
        if (ph) await mettreEnFilePhoto('JUSTIFICATIF', o.guid, ph);
      }
      PH.tmp = {}; await sauver('recus'); if (ph) await envoyerPhotos();
      const corps = recuGroupeHtml(c, res);
      await synchroniser(true);
      afficher(`<div class="carte">${corps}<button class="btn plein" id="rgpdf">Imprimer / PDF</button></div><div class="carte"><b>Reçu de chaque carte</b><div class="liste-boutons">${res.cartes.map((x) => `<button class="btn second" data-rc="${esc(x.operation.guid)}">${esc(x.operation.carte_id)}</button>`).join('')}</div></div>`);
      surClic('[data-rc]', (el) => aller('recu', { guid: el.dataset.rc }));
      surClic('#rgpdf', () => {
        const z = $('#impression'); z.className = 'f-a4'; z.innerHTML = corps;
        let st = $('#style-page'); if (!st) { st = document.createElement('style'); st.id = 'style-page'; document.head.appendChild(st); }
        st.textContent = '@page { size: A4 portrait; margin: 12mm; }';
        setTimeout(() => window.print(), 80);
      });
    }));
  }).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
};

VUES.comptes_client = (p) => {
  const actif = ecranActif(), c = client(p.client);
  titre('Comptes du client');
  const auj = new Date().toISOString().slice(0, 10);
  afficher(`<div class="carte"><b>${esc(c.nom)} ${esc(c.prenom || '')}</b><label>Du (facultatif : tout l'historique)</label><input id="cdu" type="date" value="${p.du || ''}"><label>Au</label><input id="cdt" type="date" value="${p.au || p.date || auj}"><button class="btn plein" id="cgo">Afficher</button></div><div id="cres"></div>`);
  const aller_rel = (o) => aller('releve_certifie', Object.assign({ client: c.id, au: $('#cdt').value, du: $('#cdu').value || String(c.cree_le || '2000-01-01').slice(0, 10) }, o));
  const charger = async () => {
    const r = await apiOk('comptes_client', { client_id: c.id, du: $('#cdu').value || undefined, au: $('#cdt').value });
    if (!actif()) return;
    const lib = (k) => LIB_COMPTE[k] || k, n = (v) => fmt(v);
    const periode = r.du ? `du ${dateFr(r.du)} au ${dateFr(r.au)}` : `jusqu'au ${dateFr(r.au)}`;
    const t = r.total_ligne;
    let h = `<div class="carte"><h3>Situation ${periode}</h3><table style="width:100%;border-collapse:collapse;font-size:12px" border="1" cellpadding="4"><tr><th></th><th>Début</th><th>Débits</th><th>Crédits</th><th>Fin</th></tr>`;
    if (r.detail_visible) h += r.comptes.map((x) => `<tr><td><button class="btn second" data-cpt="${esc(x.compte)}">${esc(lib(x.compte))}</button></td><td align="right">${n(x.debut)}</td><td align="right">${n(x.sorties)}</td><td align="right">${n(x.entrees)}</td><td align="right"><b>${n(x.fin)}</b></td></tr>`).join('');
    h += `<tr><td><b>Total</b></td><td align="right">${n(t.debut)}</td><td align="right">${n(t.sorties)}</td><td align="right">${n(t.entrees)}</td><td align="right"><b>${n(t.fin)} ${SYMB}</b></td></tr></table><div class="doux">Total = consolidé du relevé. Un clic sur un compte ouvre son relevé avec la même période.</div></div>`;
    if (r.detail_visible) {
      const rows = [];
      r.cartes.forEach((k) => k.lignes.forEach((l, i) => { if (l.debut || l.entrees || l.sorties || l.fin) rows.push(`<tr><td><button class="btn second" data-kt="${esc(k.carte)}">${esc(k.carte)}</button><br><span class="doux" style="font-size:10px">${esc(k.contrat_id || '')} · ${esc(k.carnet_id || '')}</span></td><td>${esc(lib(r.comptes_liste[i]))}</td><td align="right">${n(l.debut)}</td><td align="right">${n(l.sorties)}</td><td align="right">${n(l.entrees)}</td><td align="right"><b>${n(l.fin)}</b></td></tr>`); }));
      r.sans_carte_lignes.forEach((l, i) => { if (l.debut || l.entrees || l.sorties || l.fin) rows.push(`<tr><td>Sans carte</td><td>${esc(lib(r.comptes_liste[i]))}</td><td align="right">${n(l.debut)}</td><td align="right">${n(l.sorties)}</td><td align="right">${n(l.entrees)}</td><td align="right"><b>${n(l.fin)}</b></td></tr>`); });
      h += `<div class="carte"><details><summary><b>Détail par carte</b></summary><table style="width:100%;border-collapse:collapse;font-size:11px" border="1" cellpadding="3"><tr><th>Carte</th><th>Compte</th><th>Début</th><th>Débits</th><th>Crédits</th><th>Fin</th></tr>${rows.join('') || '<tr><td colspan="6">Aucune opération sur la période.</td></tr>'}</table></details></div>`;
    }
    const d = r.dettes;
    h += `<div class="carte"><h3>Dettes et frais (état du jour)</h3>
      <div class="ligne"><span>Frais exigibles non payés</span><b>${n(d.frais_exigibles)} ${SYMB}</b></div>
      <div class="ligne"><span>Dette sur la tontine</span><b>${n(d.tontine)} ${SYMB}</b></div>
      <div class="ligne"><span>Dette sur l'épargne</span><b>${n(d.epargne)} ${SYMB}</b></div>
      <div class="doux">Ces trois lignes sont l'état au ${dateFr(d.au_jour)}, quelle que soit la période choisie.</div></div>`;
    $('#cres').innerHTML = h;
    surClic('[data-cpt]', (el) => aller_rel({ vue: el.dataset.cpt }));
    surClic('[data-kt]', (el) => aller_rel({ carte: el.dataset.kt }));
  };
  surClic('#cgo', (b) => action(b, charger));
  charger().catch((e) => { $('#cres').innerHTML = `<div class="carte">${esc(e.message)}</div>`; });
};

VUES.releve_certifie = (p) => {
  const c = client(p.client);
  titre('Relevé certifié');
  const rl = (D().agence || {}).releve || { jours: 90 };
  const auj = new Date().toISOString().slice(0, 10), deb = new Date(Date.now() - rl.jours * 86400000).toISOString().slice(0, 10);
  afficher(`<div class="carte"><b>${esc(c.nom)} ${esc(c.prenom || '')}</b>
    <label>Du</label><input id="rdu" type="date" value="${p.du || deb}"><label>Au</label><input id="rau" type="date" value="${p.au || auj}">
    ${(D().agence || {}).releve_detaille ? `<label>Version du relevé</label><select id="rvue">${[['CONSOLIDE', 'Consolidé'], ['DETAILLE', 'Consolidé détaillé (avec le compte)'], ['TONTINE', 'Tontine'], ['EPARGNE', 'Épargne'], ...((D().agence || {}).releve_adogbe ? [['ADOGBE', 'Adogbè']] : [])].map(([v, l]) => `<option value="${v}"${p.vue === v ? ' selected' : ''}>${l}</option>`).join('')}</select>` : ''}
    <label>Contrat</label><select id="rct"><option value="">Tous les contrats</option>${[...new Set(cartesDuClient(c.id).map((k) => k.contrat_id).filter(Boolean))].map((x) => `<option value="${esc(x)}">${esc(x)}</option>`).join('')}</select>
    <label>Carnet</label><select id="rcn"><option value="">Tous les carnets</option>${[...new Set(cartesDuClient(c.id).map((k) => k.carnet_id).filter(Boolean))].map((x) => `<option value="${esc(x)}">${esc(x)}</option>`).join('')}</select>
    <label>Carte</label><select id="rka"><option value="">Toutes les cartes</option></select>
    <button class="btn plein" id="rgo">Établir le relevé</button> <button class="btn second" id="rall">Toutes les versions (PDF)</button></div><div id="rres"></div>`);
  const etendue = () => ({ contrat_id: $('#rct').value || undefined, carnet_id: $('#rcn').value || undefined, carte_id: $('#rka').value || undefined });
  const cartesChoix = () => { const ct = $('#rct').value, cn = $('#rcn').value; return cartesDuClient(c.id).filter((k) => (!ct || k.contrat_id === ct) && (!cn || k.carnet_id === cn)); };
  const majCartes = () => { $('#rka').innerHTML = '<option value="">Toutes les cartes</option>' + cartesChoix().map((k) => `<option value="${esc(k.id)}">${esc(k.id)}</option>`).join(''); };
  // carte ou carnet choisi : la période se préremplit (début de la 1re carte, fin de la dernière ou aujourd'hui si elle est ouverte), modifiable
  const periode = () => {
    const ka = $('#rka').value, cn = $('#rcn').value; if (!ka && !cn) return;
    const l = ka ? cartesDuClient(c.id).filter((k) => k.id === ka) : cartesDuClient(c.id).filter((k) => k.carnet_id === cn);
    if (!l.length) return;
    const d = l.map((k) => String(k.date_debut || '').slice(0, 10)).filter(Boolean).sort(), f = l.some((k) => k.statut === 'ACTIVE') ? auj : l.map((k) => String(k.date_fin || '').slice(0, 10)).filter(Boolean).sort().pop();
    if (d[0]) $('#rdu').value = d[0]; if (f) $('#rau').value = f > auj ? auj : f;
  };
  $('#rct').onchange = () => { majCartes(); };
  $('#rcn').onchange = () => { majCartes(); periode(); };
  $('#rka').onchange = periode;
  if (p.contrat || p.carnet || p.carte) {
    if (p.contrat) { $('#rct').value = p.contrat; majCartes(); }
    if (p.carnet) { $('#rcn').value = p.carnet; majCartes(); }
    if (p.carte) { $('#rka').value = p.carte; }
    periode();
  }
  if (p.du) $('#rdu').value = p.du;
  if (p.au) $('#rau').value = p.au;
  if (p.vue && $('#rvue')) $('#rvue').value = p.vue;
  const imprimer = (corps) => {
    const z = $('#impression'); z.className = 'f-a4'; z.innerHTML = corps;
    let st = $('#style-page'); if (!st) { st = document.createElement('style'); st.id = 'style-page'; document.head.appendChild(st); }
    st.textContent = '@page { size: A4 portrait; margin: 12mm; }';
    setTimeout(() => window.print(), 80);
  };
  surClic('#rall', (b) => action(b, async () => {
    const r = await apiOk('releve_complet', Object.assign({ client_id: c.id, du: $('#rdu').value, au: $('#rau').value }, etendue()));
    const synth = `<div class="rel-imp"><h2 style="text-align:center;font-size:15px">${esc(r.agence.nom)} — Relevé de compte, toutes les versions</h2>
      <div>Client : <b>${esc(r.client.nom)}</b> · ${esc(r.etendue_libelle)}<br>Période : du ${dateFr(r.du)} au ${dateFr(r.au)} · émis le ${dateFr(r.emis_le)}</div>
      <table style="width:100%;border-collapse:collapse;margin:8px 0" border="1" cellpadding="3"><tr><th>Version</th><th>Opérations</th><th>Solde final</th><th>Code</th></tr>
      ${r.versions.map((v) => `<tr><td>${esc(LIB_VUE_REL[v.vue])}</td><td align="right">${v.nb}</td><td align="right"><b>${fmt(v.solde_final)} ${SYMB}</b></td><td>${esc(v.code || '')}</td></tr>`).join('')}</table>
      <div class="doux">Tontine + épargne (+ adogbè s'il est séparé) = consolidé.</div></div>`;
    const corps = synth + r.versions.map((v) => `<div style="page-break-before:always">${releveHtml(v)}</div>`).join('');
    $('#rres').innerHTML = `<div class="carte">${synth}<div class="doux">${r.versions.length} version(s) dans le PDF.</div><button class="btn plein" id="rpdf2">Imprimer / PDF</button></div>`;
    surClic('#rpdf2', () => imprimer(corps));
  }));
  surClic('#rgo', (b) => action(b, async () => {
    const r = await apiOk('releve', Object.assign({ client_id: c.id, du: $('#rdu').value, au: $('#rau').value, vue: ($('#rvue') || {}).value || 'CONSOLIDE' }, etendue()));
    const corps = releveHtml(r);
    $('#rres').innerHTML = `<div class="carte">${corps}<button class="btn plein" id="rpdf">Imprimer / PDF</button></div>`;
    surClic('#rpdf', () => {
      const z = $('#impression'); z.className = 'f-a4'; z.innerHTML = corps;
      let st = $('#style-page'); if (!st) { st = document.createElement('style'); st.id = 'style-page'; document.head.appendChild(st); }
      st.textContent = '@page { size: A4 portrait; margin: 12mm; }';
      setTimeout(() => window.print(), 80);
    });
  }));
};


/* ---------- Épargne planifiée (v2.9) ---------- */
const LIB_PLAN = { EN_COURS: 'En cours', EN_RETARD: 'En retard', ATTEINT: 'Objectif atteint', ECHU: 'Date dépassée', ANNULE: 'Annulé' };
const LIB_FREQ = { QUOTIDIEN: 'par jour', HEBDOMADAIRE: 'par semaine', MENSUEL: 'par mois' };

VUES.plans = () => {
  const actif = ecranActif();
  titre('Épargne planifiée');
  afficher('<div class="carte"><div class="doux">Chargement…</div></div>');
  const ag = (D().agence || {}).plan || {};
  const liste = (D().plans || []);
  const rendu = (plans) => {
    afficher(`<div class="carte"><button class="btn plein" id="pnew">Nouveau plan</button> <div class="doux">Retrait avant la date cible : pénalité de ${ag.penalite_pct || 0} % sur le montant retiré du plan.</div></div>` +
      (plans.length ? plans.map((x) => `<div class="carte"><div class="ligne"><b>${esc(x.client)}</b><span class="badge">${esc(LIB_PLAN[x.etat] || x.etat)}</span></div>
        <div class="doux">Objectif ${fmt(x.objectif)} ${SYMB} avant le ${dateFr(x.date_cible)} · ${fmt(x.mise)} ${SYMB} ${LIB_FREQ[x.frequence] || ''}</div>
        <div class="ligne"><span>Versé ${fmt(x.verse)} ${SYMB} (${x.pct} %)</span><b>reste ${fmt(x.reste)} ${SYMB}</b></div>
        ${x.retard ? `<div class="alerte rouge">Retard : ${fmt(x.retard)} ${SYMB} (${x.retard_jours} jour(s))</div>` : ''}
        <div class="liste-boutons">${x.etat !== 'ATTEINT' ? `<button class="btn" data-pv="${esc(x.id)}" data-m="${x.mise}">Verser</button>` : ''}
        <button class="btn" data-pr="${esc(x.id)}">Relevé</button>
        ${estRole('ADMIN', 'CHEF') ? `<button class="btn danger" data-pa="${esc(x.id)}">Annuler</button>` : ''}</div></div>`).join('') : '<div class="carte"><p>Aucun plan.</p></div>'));
    surClic('#pnew', () => aller('plan_creer'));
    surClic('[data-pv]', (el) => action(el, async () => {
      const x = plans.find((p) => p.id === el.dataset.pv), cl = client(x.client_id);
      const m = Number(prompt(`Montant versé pour ${x.client} (mise ${fmt(x.mise)} ${SYMB}) :`, x.mise)); if (!(m > 0)) return;
      const g = await creerOperation('VERSEMENT_PLAN', cl, null, m, null, { plan_id: x.id });
      toast('Versement enregistré'); aller('recu', { guid: g, imprimer: true });
    }));
    surClic('[data-pr]', (el) => aller('plan_releve', { id: el.dataset.pr }));
    surClic('[data-pa]', (el) => action(el, async () => {
      const motif = prompt('Motif de l\'annulation (obligatoire) :'); if (!motif) return;
      await apiOk('plan_annuler', { id: el.dataset.pa, motif }); toast('Plan annulé'); await synchroniser(true); rafraichir();
    }));
  };
  rendu(liste);
  if (navigator.onLine) apiOk('plans').then((r) => { if (actif() && r.plans) rendu(r.plans); }).catch(() => {});
};

VUES.plan_creer = (p) => {
  titre('Nouveau plan d\'épargne');
  const ag = (D().agence || {}).plan || { frequences: ['MENSUEL'] };
  const auj = dateHeureLocale().slice(0, 10);
  afficher(`<div class="carte"><label>Client</label><select id="pc">${(D().clients || []).map((c) => `<option value="${esc(c.id)}"${p && p.client === c.id ? ' selected' : ''}>${esc(c.nom)} ${esc(c.prenom || '')}</option>`).join('')}</select>
    <label>Objectif (F)</label><input id="po" inputmode="numeric">
    <label>Date cible</label><input id="pd" type="date">
    <label>Rythme</label><select id="pf">${ag.frequences.map((f) => `<option value="${esc(f)}">${esc(f)}</option>`).join('')}</select>
    <label>Mise par échéance (vide = calculée)</label><input id="pm" inputmode="numeric">
    <label>But (facultatif)</label><input id="pmo"><button class="btn plein" id="pok">Créer le plan</button></div>`);
  surClic('#pok', (b) => action(b, async () => {
    if (!enLigneRequis()) return;
    const r = await apiOk('plan_creer', { guid: uuid(), client_id: $('#pc').value, objectif: Number($('#po').value), date_debut: auj, date_cible: $('#pd').value, frequence: $('#pf').value, mise: Number($('#pm').value) || 0, motif: $('#pmo').value });
    await synchroniser(true); toast(r.message); aller('plans', {}, true);
  }));
};

VUES.plan_releve = (p) => {
  titre('Relevé du plan');
  afficher('<div class="carte"><div class="doux">Chargement…</div></div>');
  apiOk('plan_releve', { id: p.id }).then((r) => {
    const qr = r.qr ? (qrSvg(r.qr, 3, null) || `<div class="doux">${MENTION_QR}</div>`) : '';
    const corps = `<div class="rel-imp"><h2 style="text-align:center;font-size:15px">${esc(r.agence.nom)} — Plan d'épargne</h2>
      <div>Client : <b>${esc(r.client.nom)}</b><br>Objectif ${fmt(r.plan.objectif)} ${SYMB} avant le ${dateFr(r.plan.date_cible)} · ${fmt(r.plan.mise)} ${SYMB} ${LIB_FREQ[r.plan.frequence] || ''} · émis le ${dateFr(r.emis_le)}</div>
      <table style="width:100%;border-collapse:collapse;margin:8px 0" border="1" cellpadding="3"><tr><th>Date</th><th>Reçu</th><th>Opération</th><th>Versé</th><th>Retiré</th><th>Total</th></tr>
      ${r.lignes.map((l) => `<tr><td>${dateFr(l.date)}</td><td>${esc(l.recu)}</td><td>${esc(l.libelle)}</td><td align="right">${l.entree ? fmt(l.entree) : ''}</td><td align="right">${l.sortie ? fmt(l.sortie) : ''}</td><td align="right">${fmt(l.solde)}</td></tr>`).join('')}</table>
      <div>Montant versé : <b>${fmt(r.plan.verse)} ${SYMB}</b> sur ${fmt(r.plan.objectif)} ${SYMB} (${r.plan.pct} %)</div>
      ${r.code ? `<div style="display:flex;gap:10px;align-items:center;margin-top:8px">${qr}<div>Code de contrôle : <b>${esc(r.code)}</b></div></div>` : ''}
      ${r.mention ? `<p style="font-size:11px">${esc(r.mention)}</p>` : ''}</div>`;
    const annP = blocAnnuler('Versements', r.ops);
    afficher(`<div class="carte">${corps}<button class="btn plein" id="rpdf">Imprimer / PDF</button></div>${annP ? `<div class="carte">${annP}</div>` : ''}`); lierAnnuler();
    surClic('#rpdf', () => {
      const z = $('#impression'); z.className = 'f-a4'; z.innerHTML = corps;
      let st = $('#style-page'); if (!st) { st = document.createElement('style'); st.id = 'style-page'; document.head.appendChild(st); }
      st.textContent = '@page { size: A4 portrait; margin: 12mm; }';
      setTimeout(() => window.print(), 80);
    });
  }).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
};

/* ---------- Adogbè : articles, achats, CUMP (v3.0) ---------- */
const LIB_CMD = { COMMANDEE: 'Commandée', PARTIELLE: 'Reçue en partie', RECUE: 'Reçue' };
const LIB_PAIE = { NON_PAYEE: 'Non payée', PARTIELLE: 'Partiellement payée', PAYEE: 'Payée', EN_ATTENTE: 'Règlement en attente de validation' };
const ligneFinance = (c) => (c.du ? `<div class="ligne"><span>Dû ${fmt(c.du)} · payé ${fmt(c.paye)}${c.en_attente ? ` · en attente ${fmt(c.en_attente)}` : ''} ${SYMB}</span><span class="badge">${esc(LIB_PAIE[c.statut_paiement] || c.statut_paiement)}</span></div>` : '');
/** Règlement d'une commande : dépense « Achat fournisseur » rattachée à la commande (v5.44). */
function reglerCommande(c) { aller('regler', { commande: c }); return Promise.resolve(false); }
VUES.regler = (p) => {
  const c = p.commande, dispo = c.du - c.paye - c.en_attente, MM = !!(D().agence && D().agence.achat_mobile_money_actif);
  titre('Régler ' + c.fournisseur);
  afficher(`<div class="carte"><p class="doux">Reste à régler : ${fmt(dispo)} ${SYMB}. L'argent sort de votre caisse.</p>
    <label>Montant (F)</label><input id="m" class="montant" inputmode="numeric" value="${dispo}">
    ${MM ? `<label for="moy">Payé avec</label><select id="moy"><option value="ESPECES">Caisse (espèces)</option>${(D().agence.mobile_money_operateurs || []).map((o) => `<option>${esc(o)}</option>`).join('')}</select>
    <div id="zref" style="display:none"><label for="ref">Référence de la transaction${D().agence.mobile_money_reference_obligatoire ? '' : ' (facultatif)'}</label><input id="ref" autocapitalize="characters"></div>` : ''}
    ${cfgPhotos().actif ? `<div id="blocph">${champPieces('pj', 'Facture ou bon de livraison', false)}</div>` : ''}
    <button class="btn plein" id="ok">Enregistrer le règlement</button></div>`);
  PH.pj = {}; brancherPieces();
  if (MM) $('#moy').addEventListener('change', () => { $('#zref').style.display = $('#moy').value === 'ESPECES' ? 'none' : ''; });
  const majPh = () => { const l = $('#blocph label'); if (l) l.querySelector('span').textContent = pieceRequise(Number($('#m').value) || 0, true) ? '(obligatoire)' : '(facultatif)'; };
  $('#m').addEventListener('input', majPh); majPh();
  surClic('#ok', (b) => action(b, async () => {
    const m = Math.floor(Number($('#m').value) || 0); if (m <= 0) throw new Error('Montant invalide');
    if (pieceRequise(m, true) && !(PH.pj.pj || []).length) throw new Error('La facture (photo ou PDF) est obligatoire pour ce montant');
    const moyen = MM ? $('#moy').value : 'ESPECES', ref = MM ? $('#ref').value.trim() : '';
    if (moyen !== 'ESPECES' && !ref && D().agence.mobile_money_reference_obligatoire) throw new Error('Saisissez la référence de la transaction');
    const g = uuid();
    const r = await apiOk('depense_enregistrer', { guid: g, categorie: 'ACHAT_FOURNISSEUR', commande_id: c.id, montant: m, moyen, reference: ref });
    toast(r.message || 'Règlement enregistré', 6000); await enregistrerPieces('pj', g); await synchroniser(true); retour();
  }));
};
/** Pièces jointes d'une opération : liste, consultation, ajout (jusqu'à la clôture de la période). */
VUES.pieces = (p) => {
  titre('Pièces jointes');
  const actif = ecranActif();
  afficher('<p class="doux">Chargement…</p>');
  apiOk('pieces_liste', { guid: p.guid }).then((r) => {
    if (!actif()) return;
    afficher(`<div class="carte"><b>${esc(p.titre || '')}</b>${r.pieces.map((x, i) => `<div class="ligne"><span>${x.type === 'PDF' ? 'PDF' : 'Photo'} ${esc(x.nom || '')} · ${esc(x.par || '')}</span><button class="btn" data-pv="${i}">Voir</button></div>`).join('') || '<p class="doux">Aucune pièce.</p>'}
      <div id="pvue"></div></div>` + (r.peut_ajouter ? `<div class="carte">${champPieces('pj', 'Ajouter des pièces', false)}<button class="btn plein" id="ok">Envoyer</button></div>` : '<p class="doux">Ajout impossible (nombre maximum atteint, période clôturée ou droits).</p>'));
    PH.pj = {}; brancherPieces();
    surClic('[data-pv]', (b) => action(b, async () => {
      if (!enLigneRequis()) return;
      const x = r.pieces[Number(b.dataset.pv)];
      const v = await apiOk('photo_lire', x.objet === 'PJ' ? { objet: 'PJ', cle: p.guid, id: x.id } : { objet: 'JUSTIFICATIF', cle: p.guid });
      $('#pvue').innerHTML = !v.data ? '<div class="doux">Introuvable</div>' : /^data:application\/pdf/.test(v.data) ? `<a class="btn" href="${v.data}" target="_blank" download="${esc(v.nom || 'piece.pdf')}">Ouvrir le PDF</a>` : `<img src="${v.data}" alt="" style="max-width:100%;margin-top:8px;border-radius:8px">`;
    }));
    surClic('#ok', (b) => action(b, async () => {
      if (!enLigneRequis()) return;
      const n = await enregistrerPieces('pj', p.guid); if (!n) throw new Error('Choisissez d\'abord un fichier');
      toast('Envoyé'); rafraichir();
    }));
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};
/* ---------- Adogbè : bouquets, contrat, livraison (v3.1) ---------- */
async function souscrireBouquet(c) {
  const r = await apiOk('bouquets', { actifs: true });
  if (!r.bouquets.length) { toast('Aucun bouquet actif'); return; }
  const liste = r.bouquets.map((b, i) => `${i + 1}. ${b.nom} : ${fmt(b.prix)} ${SYMB}`).join('\n');
  const n = Number(prompt('Bouquet pour ' + c.nom + ' :\n' + liste + '\nNuméro :')); if (!(n >= 1 && n <= r.bouquets.length)) return;
  const b = r.bouquets[n - 1];
  if (!r.cycles.length) { toast('L\'adogbè n\'est pas autorisé pour votre profil'); return; }
  const mois = r.cycles.length === 1 ? r.cycles[0] : Number(prompt('Durée en mois (' + r.cycles.join(' ou ') + ') :', String(r.cycles.indexOf(r.cycle_defaut) !== -1 ? r.cycle_defaut : r.cycles[0]))); if (!(mois > 0)) return;
  const pers = r.periodicites || ['JOUR'], LP = { JOUR: 'par jour', SEMAINE: 'par semaine', MOIS: 'par mois' };
  let per = pers[0];
  if (pers.length > 1) { const q = Number(prompt('Rythme des versements :\n' + pers.map((x, i) => `${i + 1}. ${LP[x]}`).join('\n') + '\nNuméro :', '1')); if (!(q >= 1 && q <= pers.length)) return; per = pers[q - 1]; }
  const x = await apiOk('adogbe_souscrire', { guid: uuid(), client_id: c.id, bouquet_id: b.id, cycle_mois: mois, periodicite: per });
  await synchroniser(true); toast(x.message); aller('client', { id: c.id }, true);
}

function ongletsAdogbe(o) {
  const t = [['articles', 'Articles'], ['bouquets', 'Bouquets'], ['livraisons', 'Livraisons'], ['preparer', 'À préparer'], ['abandons', 'Abandons'], ['marges', 'Marges'], ['commandes', 'Commandes'], ['mouvements', 'Mouvements']];
  return `<div class="liste-boutons">${t.map((x) => `<button class="btn${o === x[0] ? ' plein' : ''}" data-o="${x[0]}">${x[1]}</button>`).join('')}</div>`;
}
const LIB_MARGE = { ROUGE: 'Vendu à perte', ORANGE: 'Marge faible', OK: 'OK', SANS_PRIX: 'Prix non fixé' };

async function adogbeBouquets(actif, bar, lier) {
  const [r, ar] = await Promise.all([apiOk('bouquets'), apiOk('articles')]);
  if (!actif()) return;
  const cat = ((D().agence || {}).adogbe || {}).catalogue || { source: 'LOCAL_SEUL', local_autorise: true, lie: false };
  afficher(bar + `<div class="carte">${cat.local_autorise ? '<button class="btn plein" id="bnew">Nouveau bouquet</button> ' : ''}${cat.lie && cat.source !== 'LOCAL_SEUL' ? '<button class="btn second" id="bsync">Synchroniser avec le groupe</button>' : ''}${!cat.local_autorise && !(cat.lie && cat.source !== 'LOCAL_SEUL') ? '<div class="doux">Catalogue géré par le groupe.</div>' : ''}</div>` + r.bouquets.map((b) => `<div class="carte"><div class="ligne"><b>${esc(b.nom)}${b.groupe ? ' <span class="badge">Groupe</span>' : ''}</b><span class="badge">${b.actif ? esc(LIB_MARGE[b.etat] || b.etat) : 'Désactivé'}</span></div>
    ${b.changement ? `<div class="alerte">${esc(b.changement)} <button class="btn second" data-cv="${esc(b.id)}">Vu</button></div>` : ''}
    ${b.lignes.filter((x) => x.qte > 0).map((x) => `<div class="ligne"><span>${x.qte} × ${esc(x.article)}</span><span>${fmt(x.prix_vente)} ${SYMB}</span></div>`).join('')}
    <div class="ligne"><span>Prix du bouquet</span><b>${fmt(b.prix)} ${SYMB}</b></div><div class="doux">Coût CUMP ${fmt(b.cout)} ${SYMB} · marge ${fmt(b.marge)} ${SYMB} (${b.marge_pct} %) · mise ${b.mise_min ? fmt(b.mise_min) : '0'} à ${b.mise_max ? fmt(b.mise_max) : 'sans maximum'} ${SYMB}</div>
    <div class="liste-boutons">${b.groupe ? '' : `<button class="btn" data-bm="${esc(b.id)}">Modifier les bornes</button>`}<button class="btn second" data-ba="${esc(b.id)}">${b.actif ? 'Désactiver' : 'Activer'}</button></div></div>`).join(''));
  lier();
  surClic('#bsync', (b) => action(b, async () => { if (!enLigneRequis()) return; const v = await apiOk('catalogue_groupe_sync'); toast(v.message, 5000); rafraichir(); }));
  surClic('[data-cv]', (el) => action(el, async () => { await apiOk('catalogue_changement_vu', { bouquet_id: el.dataset.cv }); rafraichir(); }));
  surClic('#bnew', (b) => action(b, async () => {
    const nom = prompt('Nom du bouquet (ex. Électroménager) :'); if (!nom) return;
    const lignes = [];
    for (;;) {
      const a = prompt('Article du bouquet (nom exact, vide pour terminer) :\n' + ar.articles.map((x) => x.nom).join(', ')); if (!a) break;
      const art = ar.articles.find((x) => x.nom.toLowerCase() === a.trim().toLowerCase()); if (!art) { toast('Article inconnu'); continue; }
      const q = Number(prompt('Quantité :', '1')); if (q > 0) lignes.push({ article_id: art.id, qte: q });
    }
    if (!lignes.length) return;
    const mn = Number(prompt('Mise minimale par jour (0 = aucune) :', '0')) || 0, mx = Number(prompt('Mise maximale par jour (0 = aucune) :', '0')) || 0;
    await apiOk('bouquet_enregistrer', { guid: uuid(), bouquet: { nom, lignes, mise_min: mn, mise_max: mx } }); toast('Bouquet créé'); rafraichir();
  }));
  surClic('[data-bm]', (el) => action(el, async () => {
    const b = r.bouquets.find((x) => x.id === el.dataset.bm);
    const mn = Number(prompt('Mise minimale par jour :', String(b.mise_min))) || 0, mx = Number(prompt('Mise maximale par jour (0 = aucune) :', String(b.mise_max))) || 0;
    await apiOk('bouquet_enregistrer', { bouquet: { id: b.id, nom: b.nom, mise_min: mn, mise_max: mx, actif: b.actif ? 'OUI' : 'NON', lignes: b.lignes.filter((x) => x.qte > 0).map((x) => ({ article_id: x.article_id, qte: x.qte })) } }); rafraichir();
  }));
  surClic('[data-ba]', (el) => action(el, async () => {
    const b = r.bouquets.find((x) => x.id === el.dataset.ba);
    await apiOk('bouquet_enregistrer', { bouquet: { id: b.id, nom: b.nom, mise_min: b.mise_min, mise_max: b.mise_max, actif: b.actif ? 'NON' : 'OUI', lignes: b.lignes.filter((x) => x.qte > 0).map((x) => ({ article_id: x.article_id, qte: x.qte })) } }); rafraichir();
  }));
}

async function adogbeLivraisons(actif, bar, lier) {
  const [r, ar, mg] = await Promise.all([apiOk('adogbe_livraisons'), apiOk('articles'), apiOk('adogbe_migrations')]);
  if (!actif()) return;
  const blocMig = mg.contrats.length ? `<div class="carte"><h3>Contrats repris à régulariser</h3><p class="doux">Ces contrats viennent de l'ancienne application : indiquez les vrais articles du bouquet (le total doit être égal au prix du contrat) avant de livrer.</p>${mg.contrats.map((x) => `<div class="ligne"><span>${esc(x.client)} · ${esc(x.bouquet)}<div class="doux">carte ${esc(x.carte_id)} · ${x.pcn} mises · contrat ${fmt(x.prix_contrat)} ${SYMB}</div></div>${role() === 'ADMIN' ? `<button class="btn second" data-mig="${esc(x.carte_id)}" data-px="${x.prix_contrat}">Régulariser</button>` : ''}</div>`).join('')}</div>` : '';
  afficher(bar + blocMig + (r.a_livrer.length ? r.a_livrer.map((x) => `<div class="carte"><div class="ligne"><b>${esc(x.client)}</b><span class="badge">${x.bloque ? 'Stock insuffisant' : (x.partielle ? 'Partielle' : 'À livrer')}</span></div>
    <div class="doux">${esc(x.bouquet)} · carte ${esc(x.carte_id)} · ${fmt(x.prix)} ${SYMB} payés</div>
    ${x.lignes.map((l) => `<div class="ligne"><span>${l.reste} × ${esc(l.article)}</span><span>stock ${l.stock}</span></div>`).join('')}
    ${x.code ? `<div class="doux">Code de confirmation à donner au client : <b>${esc(x.code)}</b></div>` : ''}
    ${x.migration ? '<div class="doux">Contrat repris : à régulariser avant la livraison.</div>' : `<button class="btn plein" data-lv="${esc(x.carte_id)}">Livrer le bouquet</button>`}
    ${estRole('ADMIN', 'CHEF') && !x.partielle ? `<button class="btn second" data-ab="${esc(x.carte_id)}">Le client prend ses sous, avec pénalité</button>` : ''}</div>`).join('') : '<div class="carte"><p>Aucun bouquet à livrer.</p></div>') +
    (r.en_cours.length ? `<div class="carte"><h3>Contrats en cours</h3>${r.en_cours.map((x) => `<div class="ligne"><span>${esc(x.client)} · ${esc(x.bouquet)}</span><span>${x.pcn}/${x.nb}${x.retard ? ' · retard ' + fmt(x.retard) + ' ' + SYMB + '' : ''}</span></div>${estRole('ADMIN', 'CHEF') ? `<div class="liste-boutons"><button class="btn second" data-ab="${esc(x.carte_id)}">Abandon</button></div>` : ''}`).join('')}</div>` : '') +
    (r.livrees.length ? `<div class="carte"><h3>Livrés</h3>${r.livrees.map((x) => `<div class="ligne"><span>${esc(x.client)} · ${esc(x.bouquet)}<div class="doux">${dateFr(x.livre_le)} · reçu par ${esc(x.recu_par)} · marge ${fmt(x.marge)} ${SYMB}${x.photo ? ' · photo' : ''}</div></span>${estRole('ADMIN') ? `<button class="btn danger" data-la="${esc(x.id)}">Annuler</button>` : ''}</div>`).join('')}</div>` : ''));
  lier();
  surClic('[data-lv]', (el) => aller('adogbe_livrer', { carte_id: el.dataset.lv }));
  surClic('[data-mig]', (el) => action(el, async () => {
    const prix = Number(el.dataset.px), lignes = [];
    let total = 0;
    while (total !== prix) {
      const liste = ar.articles.filter((a) => a.actif !== false).map((a, i) => `${i + 1}. ${a.nom} (${fmt(a.prix_vente || 0)} ${SYMB})`).join('\n');
      const n = Number(prompt(`Article du bouquet (reste ${fmt(prix - total)} ${SYMB} à répartir) :\n${liste}\nNuméro (vide = annuler) :`)); if (!(n >= 1)) return;
      const a = ar.articles.filter((x) => x.actif !== false)[n - 1]; if (!a) return;
      const q = Number(prompt('Quantité de ' + a.nom + ' :', '1')); if (!(q > 0)) return;
      const pv = Number(prompt('Prix de vente unitaire retenu pour ' + a.nom + ' (F) :', String(a.prix_vente || 0))); if (!(pv > 0)) return;
      lignes.push({ article_id: a.id, qte: q, prix_vente: pv }); total += q * pv;
      if (total > prix) { toast('Total dépassé de ' + fmt(total - prix) + ' ' + SYMB + ' : recommencez'); return; }
    }
    await apiOk('adogbe_migration_remplacer', { carte_id: el.dataset.mig, lignes }); toast('Contrat régularisé'); rafraichir();
  }));
  surClic('[data-ab]', (el) => aller('adogbe_abandon', { carte_id: el.dataset.ab }));
  surClic('[data-la]', (el) => action(el, async () => {
    const m = prompt('Motif de l\'annulation (récupération du bouquet) :'); if (!m) return;
    await apiOk('adogbe_annuler_livraison', { id: el.dataset.la, motif: m }); toast('Livraison annulée, stock réintégré'); rafraichir();
  }));
}

async function adogbePreparer(actif, bar, lier, p) {
  const vue = p.vue || 'bouquet', avenir = p.avenir !== false, horizon = p.horizon;
  const r = await apiOk('adogbe_a_preparer', { inclure_a_venir: avenir, horizon });
  if (!actif()) return;
  const stat = (x) => (x === 'PRET' ? 'Prêt' : 'À venir');
  const titreListe = { bouquet: 'Par bouquet', produit: 'Par produit', client: 'Par client' }[vue];
  let corps;
  if (vue === 'bouquet') corps = `<table style="width:100%;border-collapse:collapse" border="1" cellpadding="4"><tr><th>Bouquet</th><th>Prêts</th><th>À venir</th><th>Total</th><th>Contenu à préparer</th></tr>${r.par_bouquet.map((b) => `<tr><td><b>${esc(b.bouquet)}</b></td><td align="right">${b.pret}</td><td align="right">${b.a_venir}</td><td align="right"><b>${b.nb}</b></td><td>${b.lignes.map((l) => `${l.qte} × ${esc(l.article)}`).join('<br>')}</td></tr>`).join('')}</table>`;
  else if (vue === 'produit') corps = `<table style="width:100%;border-collapse:collapse" border="1" cellpadding="4"><tr><th>Produit</th><th>Prêts</th><th>À venir</th><th>À livrer</th><th>En stock</th><th>Manque</th></tr>${r.par_produit.map((x) => `<tr><td><b>${esc(x.article)}</b></td><td align="right">${x.pret}</td><td align="right">${x.a_venir}</td><td align="right"><b>${x.a_livrer}</b></td><td align="right">${x.stock}</td><td align="right">${x.manque ? '<b>' + x.manque + '</b>' : '0'}</td></tr>`).join('')}</table>`;
  else corps = `<table style="width:100%;border-collapse:collapse" border="1" cellpadding="4"><tr><th>Client</th><th>Téléphone</th><th>Bouquet</th><th>Produits</th><th>État</th>${r.par_client.some((x) => x.code) ? '<th>Code</th>' : ''}<th>Signature</th></tr>${r.par_client.map((x) => `<tr><td><b>${esc(x.client)}</b><div style="font-size:10px">${esc(x.collecteur)}</div></td><td>${esc(x.telephone || '')}</td><td>${esc(x.bouquet)}</td><td>${x.lignes.map((l) => `${l.qte} × ${esc(l.article)}`).join('<br>')}</td><td>${stat(x.statut)}${x.statut === 'A_VENIR' ? '<div style="font-size:10px">fin ' + dateFr(x.date_fin) + '</div>' : ''}</td>${r.par_client.some((y) => y.code) ? `<td>${esc(x.code || '')}</td>` : ''}<td style="min-width:70px"></td></tr>`).join('')}</table>`;
  const entete = `${r.agence.nom || ''} — Livraisons adogbè à préparer (${titreListe.toLowerCase()}) au ${dateFr(r.date)}${r.inclure_a_venir ? ' · cartes qui se terminent dans ' + r.horizon + ' jours incluses' : ' · livraisons prêtes seulement'}`;
  afficher(bar + `<div class="carte"><div class="liste-boutons">${['bouquet', 'produit', 'client'].map((v) => `<button class="btn${vue === v ? ' plein' : ' second'}" data-v2="${v}">${{ bouquet: 'Par bouquet', produit: 'Par produit', client: 'Par client' }[v]}</button>`).join('')}</div>
    <label style="display:block"><input type="checkbox" id="pav" style="width:auto" ${avenir ? 'checked' : ''}> Inclure les cartes qui se terminent bientôt</label>
    <label>Horizon (jours)</label><input id="phz" inputmode="numeric" value="${r.horizon}">
    <button class="btn second" id="pmaj">Actualiser</button> <button class="btn plein" id="pimp">Imprimer / PDF</button></div>
    <div class="carte"><b>${esc(entete)}</b><div class="tableau-large">${r.nb ? corps : '<p>Aucune livraison à préparer.</p>'}</div></div>`);
  lier();
  surClic('[data-v2]', (el) => aller('adogbe', { onglet: 'preparer', vue: el.dataset.v2, avenir, horizon: r.horizon }, true));
  surClic('#pmaj', () => aller('adogbe', { onglet: 'preparer', vue, avenir: $('#pav').checked, horizon: Number($('#phz').value) || 0 }, true));
  surClic('#pimp', () => {
    const z = $('#impression'); z.className = 'f-a4';
    z.innerHTML = `<div class="rel-imp"><h2 style="text-align:center;font-size:15px">${esc(entete)}</h2>${corps}</div>`;
    let st = $('#style-page'); if (!st) { st = document.createElement('style'); st.id = 'style-page'; document.head.appendChild(st); }
    st.textContent = `@page { size: A4 ${vue === 'client' ? 'landscape' : 'portrait'}; margin: 10mm; }`;
    setTimeout(() => window.print(), 80);
  });
}

async function adogbeMarges(actif, bar, lier) {
  const r = await apiOk('adogbe_marges');
  if (!actif()) return;
  afficher(bar + `<div class="carte"><div class="doux">Seuil d'alerte : marge sous ${r.seuil} %. Rouge : le coût CUMP dépasse le prix fixé.</div></div>` + (r.liste.length ? r.liste.map((x) => `<div class="carte"><div class="ligne"><b>${esc(x.nom)}</b><span class="badge">${esc(LIB_MARGE[x.etat])}</span></div>
    <div class="ligne"><span>${x.type === 'BOUQUET' ? 'Bouquet' : 'Article'} · prix fixé ${fmt(x.prix)} ${SYMB}</span><b>coût ${fmt(x.cout)} ${SYMB}</b></div><div class="doux">Marge ${fmt(x.marge)} ${SYMB} (${x.marge_pct} %)</div></div>`).join('') : '<div class="carte"><p>Tous les prix couvrent le coût.</p></div>'));
  lier();
}

async function adogbeAbandons(actif, bar, lier) {
  const r = await apiOk('adogbe_abandons');
  if (!actif()) return;
  const carte = (x, bout) => `<div class="carte"><div class="ligne"><b>${esc(x.client)}</b><span class="badge">${esc({ PROPOSE: 'À valider', VALIDE: 'Validé', REFUSE: 'Refusé', ANNULE: 'Annulé' }[x.statut] || x.statut)}</span></div>
    <div class="doux">${esc(x.bouquet)} · carte ${esc(x.carte_id)} · proposé par ${esc(x.propose_par)} le ${dateFr(x.propose_le)}</div>
    <div class="ligne"><span>Versé ${fmt(x.cotise)} ${SYMB} · pénalité ${fmt(x.penalite)} ${SYMB}</span><b>à rendre ${fmt(x.remboursement)} ${SYMB}</b></div>
    <div class="doux">Motif : ${esc(x.motif)}${x.motif_decision ? ' · décision : ' + esc(x.motif_decision) : ''}</div>${blocAnnuler('Annuler cet abandon', x.ops)}${bout || ''}</div>`;
  afficher(bar + (r.en_attente.length ? '<div class="carte"><h3>Abandons à valider</h3></div>' + r.en_attente.map((x) => carte(x, estRole('ADMIN') ? `<div class="liste-boutons"><button class="btn plein" data-oui="${esc(x.id)}">Valider</button><button class="btn danger" data-non="${esc(x.id)}">Refuser</button></div>` : '')).join('') : '<div class="carte"><p>Aucun abandon en attente.</p></div>') +
    (r.historique.length ? '<div class="carte"><h3>Historique</h3></div>' + r.historique.map((x) => carte(x)).join('') : ''));
  lier(); lierAnnuler();
  surClic('[data-oui]', (el) => action(el, async () => { if (!enLigneRequis()) return; const v = await apiOk('adogbe_abandon_decider', { id: el.dataset.oui, decision: 'APPROUVER' }); toast(v.message); rafraichir(); }));
  surClic('[data-non]', (el) => action(el, async () => {
    const m = prompt('Motif du refus :'); if (!m) return;
    const v = await apiOk('adogbe_abandon_decider', { id: el.dataset.non, decision: 'REJETER', motif: m }); toast(v.message); rafraichir();
  }));
}

VUES.adogbe_livrer = (p) => {
  const actif = ecranActif();
  titre('Livrer un bouquet');
  afficher('<div class="carte"><div class="doux">Chargement…</div></div>');
  (async () => {
    const [r, ar] = await Promise.all([apiOk('adogbe_livraisons'), apiOk('articles')]);
    if (!actif()) return;
    const x = r.a_livrer.find((y) => y.carte_id === p.carte_id);
    if (!x) { afficher('<div class="alerte">Cette carte n\'est plus à livrer.</div>'); return; }
    const cfg = r.config || {}, manque = x.lignes.filter((l) => l.stock < l.reste);
    afficher(`<div class="carte"><b>${esc(x.client)}</b> · ${esc(x.bouquet)}<div class="doux">carte ${esc(x.carte_id)} · ${fmt(x.prix)} ${SYMB} payés</div>
      ${x.lignes.map((l) => `<div class="ligne"><span>${l.reste} × ${esc(l.article)}</span><span>stock ${l.stock}</span></div>`).join('')}</div>
      ${manque.length ? `<div class="carte"><h3>Stock insuffisant</h3>${manque.map((l) => `<label>${esc(l.article)} : stock ${l.stock} pour ${l.reste}</label>
        <select data-sol="${esc(l.article_id)}"><option value="PARTIEL">Livrer le reste plus tard</option><option value="REMPLACE">Remplacer par un équivalent</option><option value="REMBOURSE">Rembourser (${fmt(l.prix_vente)} ${SYMB} l'unité)</option></select>
        <select data-rem="${esc(l.article_id)}" hidden>${ar.articles.map((a) => `<option value="${esc(a.id)}">${esc(a.nom)} (stock ${a.stock})</option>`).join('')}</select>`).join('')}</div>` : ''}
      <div class="carte"><label>Nom de la personne qui reçoit le bouquet (signature du bon)</label><input id="lrp" value="${esc(x.client)}">
      ${cfg.code ? '<label>Code de confirmation donné par le client (6 chiffres)</label><input id="lco" inputmode="numeric" maxlength="6" autocomplete="off">' : ''}
      ${cfg.photo ? champPhoto('liv', 'Photo du bouquet remis (ou du bon signé)', cfg.photo_obligatoire) : ''}
      <button class="btn plein" id="lok">Confirmer la livraison</button></div>`);
    brancherPhotos();
    document.querySelectorAll('[data-sol]').forEach((el) => el.addEventListener('change', () => { document.querySelector(`[data-rem="${el.dataset.sol}"]`).hidden = el.value !== 'REMPLACE'; }));
    surClic('#lok', (b) => action(b, async () => {
      if (!enLigneRequis()) return;
      const par = $('#lrp').value.trim(); if (!par) { toast('Nom de la personne qui reçoit obligatoire'); return; }
      if (cfg.photo_obligatoire && !PH.tmp.liv) { toast('La photo de la livraison est obligatoire'); return; }
      const lignes = manque.map((l) => ({ article_id: l.article_id, solution: document.querySelector(`[data-sol="${l.article_id}"]`).value, remplacement_id: document.querySelector(`[data-rem="${l.article_id}"]`).value }));
      const v = await apiOk('adogbe_livrer', { guid: uuid(), carte_id: x.carte_id, recu_par: par, lignes, code: cfg.code ? $('#lco').value : undefined, photo: PH.tmp.liv || undefined });
      delete PH.tmp.liv; toast(v.message + (v.photo === false ? ' (photo non enregistrée)' : ''), 5000); aller('adogbe', { onglet: 'livraisons' }, true);
    }));
  })().catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
};

VUES.adogbe_abandon = (p) => {
  const actif = ecranActif();
  titre('Abandon d\'un bouquet');
  afficher('<div class="carte"><div class="doux">Calcul…</div></div>');
  apiOk('adogbe_abandon_apercu', { carte_id: p.carte_id }).then((r) => {
    if (!actif()) return;
    if (r.calcul && r.calcul.pcn >= r.calcul.nb) titre('Le client prend ses sous');
    if (!r.calcul) { afficher(`<div class="alerte">${esc(r.obstacle || 'Carte introuvable')}</div>`); return; }
    const c = r.calcul, g = r.regle;
    const regle = (g.type === 'FIXE' ? fmt(g.valeur) + ' ' + SYMB + '' : g.valeur + ' % de ' + fmt(c.base) + ' ' + SYMB + '') + ' · commission ' + (g.commission === 'REMBOURSEE' ? 'rendue' : 'gardée par l\'agence');
    afficher(`<div class="carte"><b>${esc(r.client)}</b> · ${esc(r.bouquet)}<div class="doux">carte ${esc(r.carte_id)} · ${c.pcn}/${c.nb} mises payées · fin prévue le ${dateFr(c.date_fin)}</div></div>
      <div class="carte"><h3>Ce que le client récupère</h3>
      <div class="ligne"><span>Versé sur le contrat</span><b style="white-space:nowrap">${fmt(c.cotise)} ${SYMB}</b></div>
      <div class="ligne"><span>Commission de l'agence</span><b style="white-space:nowrap">${fmt(c.commission)} ${SYMB}</b></div>
      <div class="ligne"><span>Somme nette du client</span><b style="white-space:nowrap">${fmt(c.net)} ${SYMB}</b></div>
      <div class="ligne"><span>Pénalité (${esc(regle)})</span><b style="white-space:nowrap">- ${fmt(c.penalite)} ${SYMB}</b></div>
      ${c.commission_rendue ? `<div class="ligne"><span>Commission rendue</span><b style="white-space:nowrap">+ ${fmt(c.commission_rendue)} ${SYMB}</b></div>` : ''}
      <div class="ligne"><span><b>À rendre au client</b></span><b id="abrb" style="white-space:nowrap">${fmt(c.remboursement)} ${SYMB}</b></div></div>
      ${!r.possible ? `<div class="alerte">${esc(r.obstacle)}</div>` : r.en_attente ? `<div class="alerte">Un abandon est déjà proposé par ${esc(r.en_attente.propose_par)} : à valider dans l'onglet Abandons.</div>` : `<div class="carte"><label>Motif de l'abandon (obligatoire)</label><input id="abm">
      <button class="btn plein" id="abok">${estRole('ADMIN') ? 'Valider l\'abandon et rembourser' : 'Proposer l\'abandon à l\'administrateur'}</button></div>`}`);
    surClic('#abok', (b) => action(b, async () => {
      if (!enLigneRequis()) return;
      const m = $('#abm').value.trim(); if (!m) { toast('Motif obligatoire'); return; }
      const v = await apiOk('adogbe_abandon_proposer', { guid: uuid(), carte_id: r.carte_id, motif: m });
      await synchroniser(true); toast(v.message, 5000); aller('adogbe', { onglet: 'abandons' }, true);
    }));
  }).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
};

VUES.adogbe = (p) => {
  const actif = ecranActif(), onglet = (p && p.onglet) || 'articles';
  titre('Adogbè : stock et achats');
  afficher('<div class="carte"><div class="doux">Chargement…</div></div>');
  const bar = ongletsAdogbe(onglet);
  const lier = () => surClic('[data-o]', (el) => aller('adogbe', { onglet: el.dataset.o }, true));
  if (onglet === 'bouquets') adogbeBouquets(actif, bar, lier).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
  else if (onglet === 'livraisons') adogbeLivraisons(actif, bar, lier).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
  else if (onglet === 'preparer') adogbePreparer(actif, bar, lier, p || {}).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
  else if (onglet === 'abandons') adogbeAbandons(actif, bar, lier).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
  else if (onglet === 'marges') adogbeMarges(actif, bar, lier).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
  else if (onglet === 'articles') {
    apiOk('articles').then((r) => {
      if (!actif()) return;
      const cat = ((D().agence || {}).adogbe || {}).catalogue || { prix_mode: 'CUMP_LOCAL', local_autorise: true };
      afficher(bar + `<div class="carte">${cat.local_autorise ? '<button class="btn plein" id="anew">Nouvel article</button>' : ''}<div class="doux">Valeur du stock : ${fmt(r.valeur_totale)} ${SYMB}</div></div>` +
        r.articles.map((x) => `<div class="carte"><div class="ligne"><b>${esc(x.nom)}${x.groupe ? ' <span class="badge">Groupe</span>' : ''}</b><span class="badge">${x.sous_minimum ? 'Stock bas' : (x.actif ? 'OK' : 'Inactif')}</span></div>
        <div class="ligne"><span>Stock ${x.stock} ${esc(x.unite)}${x.stock_min ? ' (minimum ' + x.stock_min + ')' : ''}</span><b>CUMP ${fmt(x.cump)} ${SYMB}</b></div>
        <div class="doux">Valeur ${fmt(x.valeur)} ${SYMB} · prix fixé ${x.prix_vente ? fmt(x.prix_vente) + ' ' + SYMB + '' : 'non fixé'}${x.groupe && cat.prix_mode === 'PRIX_GROUPE' ? ' (par le groupe)' : ''}</div>${x.groupe && cat.prix_mode === 'PRIX_GROUPE' ? '' : `<button class="btn second" data-pv="${esc(x.id)}">Fixer le prix</button>`}</div>`).join(''));
      lier();
      surClic('[data-pv]', (el) => action(el, async () => {
        const x = r.articles.find((a) => a.id === el.dataset.pv);
        const pv = Number(prompt('Prix de vente fixé de ' + x.nom + ' (F) :', String(x.prix_vente))); if (!(pv >= 0)) return;
        await apiOk('article_enregistrer', { article: { id: x.id, nom: x.nom, unite: x.unite, stock_min: x.stock_min, prix_vente: pv, actif: x.actif ? 'OUI' : 'NON' } }); toast('Prix enregistré'); rafraichir();
      }));
      surClic('#anew', (b) => action(b, async () => {
        const nom = prompt('Nom de l\'article :'); if (!nom) return;
        const unite = prompt('Unité (sac, bidon, pièce…) :', 'pièce') || 'pièce';
        const mini = Number(prompt('Stock minimal pour alerte (0 = aucune) :', '0')) || 0;
        const pv = Number(prompt('Prix de vente fixé (F, 0 = pas encore) :', '0')) || 0;
        await apiOk('article_enregistrer', { guid: uuid(), article: { nom, unite, stock_min: mini, prix_vente: pv } }); toast('Article créé'); rafraichir();
      }));
    }).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
  } else if (onglet === 'commandes') {
    Promise.all([apiOk('commandes'), apiOk('articles')]).then(([r, ar]) => {
      if (!actif()) return;
      afficher(bar + `<div class="carte"><button class="btn plein" id="cnew">Nouvelle commande</button></div>` +
        (r.commandes.length ? r.commandes.map((c) => `<div class="carte"><div class="ligne"><b>${esc(c.fournisseur)}</b><span class="badge">${esc(LIB_CMD[c.statut] || c.statut)}</span></div>
        <div class="doux">${dateFr(c.cree_le)} · total ${fmt(c.total)} ${SYMB}</div>${ligneFinance(c)}${c.nb_pieces ? `<div class="doux">Facture jointe : ${c.nb_pieces} pièce${c.nb_pieces > 1 ? 's' : ''}</div>` : ''}${(c.reglements || []).map((x) => `<button class="btn" data-pj="${esc(x.guid)}" data-pt="${esc(c.fournisseur)}">Pièces du règlement ${fmt(x.montant)} (${x.nb_pieces || 0})</button>`).join('')}
        ${c.lignes.map((l) => `<div class="ligne"><span>${esc(l.article)} · ${l.recu}/${l.qte} reçu(s)</span><span>${fmt(l.prix_achat)} ${SYMB}</span></div>`).join('')}
        <div class="liste-boutons">${c.statut !== 'RECUE' ? `<button class="btn" data-rc="${esc(c.id)}">Réceptionner</button>` : ''}${c.statut === 'COMMANDEE' ? `<button class="btn danger" data-ca="${esc(c.id)}">Annuler</button>` : ''}${c.du - c.paye - c.en_attente > 0 ? `<button class="btn second" data-rg="${esc(c.id)}">Régler</button>` : ''}${c.receptions && c.receptions.length ? `<button class="btn second" data-fa="${esc(c.id)}">Frais après coup</button>` : ''}</div></div>`).join('') : '<div class="carte"><p>Aucune commande.</p></div>'));
      lier();
      surClic('#cnew', (b) => action(b, async () => {
        const fourn = prompt('Fournisseur :'); if (!fourn) return;
        const lignes = [];
        for (;;) {
          const nom = prompt('Article à commander (nom exact, vide pour terminer) :\n' + ar.articles.map((x) => x.nom).join(', '));
          if (!nom) break;
          const art = ar.articles.find((x) => x.nom.toLowerCase() === nom.trim().toLowerCase()); if (!art) { toast('Article inconnu'); continue; }
          const qte = Number(prompt('Quantité :')), prix = Number(prompt('Prix d\'achat unitaire (F) :'));
          if (qte > 0 && prix >= 0) lignes.push({ article_id: art.id, qte, prix_achat: prix });
        }
        if (!lignes.length) return;
        await apiOk('commande_creer', { guid: uuid(), fournisseur: fourn, lignes }); toast('Commande créée'); rafraichir();
      }));
      surClic('[data-rc]', (el) => action(el, async () => {
        const c = r.commandes.find((x) => x.id === el.dataset.rc), lignes = [];
        for (const l of c.lignes.filter((x) => x.reste > 0)) {
          const q = Number(prompt(`${l.article} : quantité reçue (reste ${l.reste}) :`, String(l.reste))) || 0; if (q > 0) lignes.push({ ligne_id: l.id, qte: q });
        }
        if (!lignes.length) return;
        const frais = Number(prompt('Frais d\'approche de cette réception (transport, manutention…) en ' + SYMB + ' :', '0')) || 0;
        const paye = Number(prompt('Montant payé maintenant au fournisseur en ' + SYMB + ' (0 = rien, le reste sera une dette) :', '0')) || 0;
        const rr = await apiOk('commande_recevoir', { guid: uuid(), id: c.id, frais_approche: frais, lignes, paiement: paye > 0 ? { montant: paye } : undefined }); toast(rr.message || 'Réception enregistrée, CUMP recalculé', 7000); rafraichir();
      }));
      surClic('[data-rg]', (el) => action(el, async () => { if (await reglerCommande(r.commandes.find((x) => x.id === el.dataset.rg))) rafraichir(); }));
      surClic('button[data-pj]', (el) => aller('pieces', { guid: el.dataset.pj, titre: el.dataset.pt }));
      surClic('[data-fa]', (el) => action(el, async () => {
        const c = r.commandes.find((x) => x.id === el.dataset.fa); let rec = c.receptions[c.receptions.length - 1];
        if (c.receptions.length > 1) { const k = Number(prompt('Quelle réception ? (1 à ' + c.receptions.length + ')\n' + c.receptions.map((x, i) => (i + 1) + ' : ' + dateFr(x.date)).join('\n'), String(c.receptions.length))) || 0; rec = c.receptions[k - 1]; }
        if (!rec) return;
        const f = Number(prompt('Frais d\'approche à ajouter à cette réception en ' + SYMB + ' :')) || 0; if (f <= 0) return;
        const rr = await apiOk('commande_frais_ajouter', { guid: uuid(), reception_id: rec.id, frais: f }); toast(rr.message, 8000); rafraichir();
      }));
      surClic('[data-ca]', (el) => action(el, async () => { if (!confirm('Annuler cette commande ?')) return; await apiOk('commande_annuler', { id: el.dataset.ca }); rafraichir(); }));
    }).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
  } else {
    apiOk('stock_mouvements').then((r) => {
      if (!actif()) return;
      afficher(bar + `<div class="carte">${r.mouvements.length ? `<table><tr><th>Date</th><th>Article</th><th>Qté</th><th>Coût</th><th>CUMP</th></tr>${r.mouvements.map((m) => `<tr><td>${dateFr(m.date)}</td><td>${esc(m.article)}<div class="doux">${esc(m.type)} · ${esc(m.ref)}</div></td><td>${m.qte}</td><td>${fmt(m.cout_unitaire)}</td><td>${fmt(m.cump_apres)}</td></tr>`).join('')}</table>` : '<p>Aucun mouvement.</p>'}</div>`);
      lier();
    }).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
  }
};

VUES.verifier_releve = () => {
  titre('Vérifier un relevé');
  afficher(`<div class="carte"><div class="doux">Collez le texte sous le QR du relevé (il commence par AGNREL, AGNRELV ou AGNRELX).</div>
    <textarea id="vct" rows="3" style="width:100%"></textarea><button class="btn plein" id="vgo">Vérifier</button><div id="vres"></div></div>`);
  surClic('#vgo', (b) => action(b, async () => {
    const r = await apiOk('releve_verifier', { contenu: $('#vct').value });
    $('#vres').innerHTML = `<div class="alerte ${r.authentique ? 'vert' : 'rouge'}">${esc(r.message)}</div>${r.authentique ? `<div class="doux">${esc(r.nom)} · du ${dateFr(r.du)} au ${dateFr(r.au)} · solde final ${fmt(r.solde_final)} ${SYMB} · ${r.nb} opération(s)</div>` : ''}`;
  }));
};

/* ---------- Contrôles et sécurité (v2.6) ---------- */
VUES.cartes_validation = () => {
  const actif = ecranActif();
  titre('Cartes à valider');
  afficher('<div class="carte"><div class="doux">Chargement…</div></div>');
  apiOk('cartes_a_valider').then((r) => {
    if (!actif()) return;
    const ligne = (k) => `<div class="carte" data-k="${esc(k.id)}"><b>${esc(k.client)}</b> · ${esc(k.produit)}
      <div class="doux">Mise ${fmt(k.mise_tontine)} ${SYMB}${k.mise_epargne ? ' + épargne ' + fmt(k.mise_epargne) + ' ' + SYMB + '' : ''} · créée par ${esc(k.demande_par)} le ${dateFr(String(k.cree_le).slice(0, 10))}</div>
      <div class="doux">Déjà encaissé : ${fmt(k.encaisse)} ${SYMB} (${k.nb_operations} opération(s))</div>
      ${k.peut_valider ? `<label>Motif (obligatoire pour rejeter)<input type="text" data-m="${esc(k.id)}"></label>
      <button class="btn" data-ok="${esc(k.id)}">Valider</button> <button class="btn second" data-no="${esc(k.id)}">Rejeter</button>` : '<div class="doux">En attente de la décision du chef ou de l\'administrateur</div>'}</div>`;
    afficher((r.cartes.length ? r.cartes.map(ligne).join('') : '<div class="carte"><div class="doux">Aucune carte en attente.</div></div>')
      + (r.rejets.length ? '<div class="carte"><h3>Cartes rejetées (14 derniers jours)</h3>' + r.rejets.map((k) => `<div class="ligne"><span>${esc(k.client)} · ${esc(k.produit)}</span><b>rejetée par ${esc(k.rejetee_par)} : ${esc(k.motif)}</b></div>`).join('') + '</div>' : ''));
    const decider = (el, id, decision) => action(el, async () => {
      const m = ($(`[data-m="${id}"]`) || {}).value || '';
      const x = await apiOk('carte_valider', { carte_id: id, decision, motif: m }); toast(x.message); await synchroniser(true); aller('cartes_validation', {}, true);
    });
    surClic('[data-ok]', (el) => decider(el, el.dataset.ok, 'APPROUVER'));
    surClic('[data-no]', (el) => decider(el, el.dataset.no, 'REJETER'));
  }).catch((e) => afficher(`<div class="carte">${esc(e.message)}</div>`));
};

VUES.controles = () => {
  const actif = ecranActif();
  titre('Contrôles et sécurité');
  afficher('<div class="carte"><div class="doux">Chargement…</div></div>');
  const admin = role() === 'ADMIN';
  const LIB = { DEPENSE: 'Dépense', PRODUIT_DIVERS: 'Recette diverse', DEBOURSEMENT: 'Déboursement', RETRAIT_EPARGNE: 'Retrait d\'épargne' };
  const CLE = { DEPENSE: 'double_controle_seuil_depense', PRODUIT_DIVERS: 'double_controle_seuil_produit_divers', DEBOURSEMENT: 'double_controle_seuil_deboursement', RETRAIT_EPARGNE: 'double_controle_seuil_retrait' };
  Promise.all([apiOk('controles'), apiOk('cloture_etat')]).then(([c, cl]) => {
    if (!actif()) return;
    const off = admin ? '' : ' disabled';
    afficher(`<div class="carte"><h3>Plafond d'encaisse hors ligne</h3>
      <div class="doux">Total maximum qu'un collecteur peut avoir en attente de synchronisation (0 = aucun plafond). Exemple : plafond 200 000 ${SYMB}, 190 000 ${SYMB} en attente : une cotisation de 15 000 ${SYMB} est refusée.</div>
      <label>Plafond commun (F)<input id="plc" type="number" min="0" value="${c.plafond_commun}"${off}></label>
      ${c.collecteurs.length ? `<table><tr><th>Collecteur</th><th>Plafond propre (F, vide = commun)</th></tr>${c.collecteurs.map((x) => `<tr><td>${esc(x.nom)}</td><td><input type="number" min="0" data-hl="${esc(x.login)}" value="${x.plafond || ''}" style="width:8em"${off}></td></tr>`).join('')}</table>` : ''}
      ${admin ? '<button class="btn" id="plsave">Enregistrer les plafonds</button>' : ''}</div>
    <div class="carte"><h3>Double contrôle</h3>
      <div class="doux">Au-dessus du seuil, l'opération doit être confirmée par une autre personne (0 = désactivé). Exemple : seuil dépense 50 000 ${SYMB} : 60 000 ${SYMB} en attente, 40 000 ${SYMB} passe.</div>
      ${Object.keys(CLE).map((t) => `<label>${LIB[t]} : seuil (F)<input type="number" min="0" data-dc="${CLE[t]}" value="${c.seuils[t]}"${off}></label>`).join('')}
      <label>Cumul anti-fractionnement<select id="frac"${off}><option value="OUI"${c.fractionnement ? ' selected' : ''}>OUI</option><option value="NON"${c.fractionnement ? '' : ' selected'}>NON</option></select></label>
      <label>Fenêtre du cumul (heures)<input id="fen" type="number" min="1" value="${c.fenetre_heures}"${off}></label>
      <div class="doux">Avec le cumul, les seuils se comparent au total des opérations du même type par le même utilisateur dans la fenêtre : cinq dépenses de 12 000 ${SYMB} (seuil 50 000 ${SYMB}) → la 5e (total 60 000 ${SYMB}) part en contrôle.</div>
      ${admin ? '<button class="btn" id="dcsave">Enregistrer</button>' : ''}</div>
    <div class="carte"><h3>Clôture de période</h3>
      <div class="ligne"><span>Clôturé jusqu'au</span><b>${cl.jusqu_au ? dateFr(cl.jusqu_au) : 'rien de clôturé'}</b></div>
      ${admin ? `<label>Nouvelle date de clôture<input id="cld" type="date" value="${esc(cl.propose)}"></label>
      <label>Motif (obligatoire pour rouvrir)<input id="clm" type="text"></label>
      <button class="btn" id="clsave">Clôturer à cette date</button> <button class="btn second" id="clrouvre">Tout rouvrir</button>` : ''}
      <div class="ligne"><span>Clôture automatique</span><b>${cl.auto ? 'activée, à partir du ' + cl.auto_jour + ' du mois' : 'désactivée'}</b></div>
      ${admin ? `<label>Clôture automatique<select id="cla"><option value="NON"${cl.auto ? '' : ' selected'}>NON</option><option value="OUI"${cl.auto ? ' selected' : ''}>OUI</option></select></label>
      <label>À partir du jour (1 à 28)<input id="claj" type="number" min="1" max="28" value="${cl.auto_jour}"></label>
      <label>Rappel si bloquée (jours)<input id="clar" type="number" min="1" value="${cl.auto_rappel}"></label>
      <button class="btn second" id="clasave">Enregistrer la clôture automatique</button>` : ''}
      <div class="doux">Exemple : jour 3. Le 3 février, janvier se clôture dans la nuit s'il ne reste aucune opération en attente ; sinon les chefs et administrateurs sont alertés, puis rappelés, et la clôture se fait dès que tout est décidé. Elle ne rouvre ni ne recule jamais.</div>
      <div class="doux">Plus aucune opération ne peut être saisie, annulée ni approuvée à une date de la période close. Les opérations hors ligne non synchronisées datées dans la période seront refusées.</div>
      ${cl.historique.length ? `<table><tr><th>Date</th><th>Avant</th><th>Après</th><th>Par</th><th>Motif</th></tr>${cl.historique.map((h) => `<tr><td>${esc(h.date)}</td><td>${esc(h.avant || '—')}</td><td>${esc(h.apres || '—')}</td><td>${esc(h.par)}</td><td>${esc(h.motif)}</td></tr>`).join('')}</table>` : ''}</div>
    <div class="carte"><h3>Journal infalsifiable</h3>
      <div class="ligne"><span>Opérations</span><b>${c.journal.operations}</b></div><div class="ligne"><span>Dotées d'une empreinte</span><b>${c.journal.chainees}</b></div>
      <div class="doux">Détecte toute modification faite directement dans le classeur sur le montant, la date, le type, l'utilisateur, le client ou la carte. Le statut et le motif ne sont pas couverts.</div>
      <button class="btn" id="jv">Vérifier le journal</button>${admin ? ' <button class="btn second" id="jr">Rattacher les anciennes opérations</button>' : ''}<div id="jres"></div></div>`);
    const post = (btn, act, data, msg) => action(btn, async () => { const r = await apiOk(act, data); await synchroniser(true); toast(msg || 'Enregistré'); rafraichir(); return r; });
    surClic('#plsave', (b) => action(b, async () => {
      await apiOk('parametre_enregistrer', { cle: 'plafond_hors_ligne', valeur: String(Math.max(0, Math.floor(Number($('#plc').value) || 0))) });
      for (const i of document.querySelectorAll('[data-hl]')) await apiOk('plafond_hors_ligne_enregistrer', { login: i.dataset.hl, valeur: i.value });
      await synchroniser(true); toast('Plafonds enregistrés'); rafraichir();
    }));
    surClic('#dcsave', (b) => action(b, async () => {
      for (const i of document.querySelectorAll('[data-dc]')) await apiOk('parametre_enregistrer', { cle: i.dataset.dc, valeur: String(Math.max(0, Math.floor(Number(i.value) || 0))) });
      await apiOk('parametre_enregistrer', { cle: 'fractionnement_controle', valeur: $('#frac').value });
      await apiOk('parametre_enregistrer', { cle: 'fractionnement_fenetre_heures', valeur: String(Math.max(1, Math.floor(Number($('#fen').value) || 24))) });
      await synchroniser(true); toast('Seuils enregistrés'); rafraichir();
    }));
    const cloturer = (b, jusqu, forcer) => action(b, async () => {
      const r = await api('cloture_enregistrer', { jusqu_au: jusqu, motif: $('#clm').value, forcer });
      if (!r.ok && r.avertissement) { if (confirm(r.erreur + '\n\nClôturer quand même ?')) return cloturer(null, jusqu, true); return; }
      if (!r.ok) throw new Error(r.erreur);
      toast('Clôture enregistrée'); rafraichir();
    });
    surClic('#clasave', (b) => action(b, async () => {
      await apiOk('parametre_enregistrer', { cle: 'cloture_auto', valeur: $('#cla').value });
      await apiOk('parametre_enregistrer', { cle: 'cloture_auto_jour', valeur: $('#claj').value });
      await apiOk('parametre_enregistrer', { cle: 'cloture_auto_rappel_jours', valeur: $('#clar').value });
      await synchroniser(true); toast('Clôture automatique enregistrée'); rafraichir();
    }));
    surClic('#clsave', (b) => { if (!$('#cld').value) return toast('Choisissez une date'); if (confirm(`Clôturer jusqu'au ${dateFr($('#cld').value)} ?`)) cloturer(b, $('#cld').value, false); });
    surClic('#clrouvre', (b) => { if (confirm('Rouvrir toute la période ?')) cloturer(b, '', false); });
    const verif = (b, rat) => action(b, async () => {
      const r = await apiOk('journal_verifier', { rattacher: rat });
      $('#jres').innerHTML = r.intact ? `<div class="alerte vert">Journal intègre : ${r.verifiees} opération(s) vérifiée(s)${r.avant_chaine ? ` · ${r.avant_chaine} ancienne(s) sans empreinte` : ''}${r.rattaches ? ` · ${r.rattaches} rattachée(s)` : ''}.</div>`
        : `<div class="alerte rouge">Anomalie à l'opération n° ${r.faute.rang} (${esc(r.faute.guid)}, ${esc(r.faute.date)}) : ${esc(r.faute.raison)}.</div>`;
    });
    surClic('#jv', (b) => verif(b, false));
    surClic('#jr', (b) => { if (confirm('Rattacher les opérations sans empreinte à la chaîne ?')) verif(b, true); });
  }).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
};

/* ---------- Portefeuille à risque, recouvrement ---------- */
VUES.par = () => {
  const actif = ecranActif();
  titre('Portefeuille à risque');
  afficher('<div class="carte"><div class="doux">Chargement…</div></div>');
  apiOk('par').then((r) => {
    if (!actif()) return;
    const pc = (v) => String(v).replace('.', ',') + ' %';
    const rouge = (v) => (r.seuil_pct > 0 && v > r.seuil_pct ? ' style="color:#c0392b;font-weight:700"' : '');
    const t = r.total.tranches;
    afficher(`<div class="carte"><div class="doux">Montant en retard ÷ encours (sommes cotisées sur les cartes actives). Seuil d'alerte : ${pc(r.seuil_pct)} à 7 jours.</div>
      <div class="ligne"><span>Encours</span><b>${fmt(r.total.encours)} ${SYMB}</b></div>
      <table><tr><th>Retard</th><th class="n">Montant</th><th class="n">Cartes</th><th class="n">PAR</th></tr>
      ${r.tranches.map((k) => `<tr><td>${k} jour${k > 1 ? 's' : ''} et plus</td><td class="n">${fmt(t[k].montant)}</td><td class="n">${t[k].nb_cartes}</td><td class="n"${k === 7 ? rouge(t[k].pct) : ''}>${pc(t[k].pct)}</td></tr>`).join('')}</table></div>
      <div class="carte"><b>Par collecteur</b><div class="tableau-large"><table><tr><th>Collecteur</th><th class="n">Encours</th>${r.tranches.map((k) => `<th class="n">PAR ${k}</th>`).join('')}</tr>
      ${r.collecteurs.map((c) => `<tr><td>${esc(c.nom)}</td><td class="n">${fmt(c.encours)}</td>${r.tranches.map((k) => `<td class="n"${k === 7 ? rouge(c.tranches[k].pct) : ''}>${pc(c.tranches[k].pct)}</td>`).join('')}</tr>`).join('')}</table></div></div>
      <div class="liste-boutons"><button class="btn second" id="vrc">Voir les clients en retard</button></div>`);
    surClic('#vrc', () => aller('recouvrement'));
  }).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
};

const STATUT_RECOUV = { A_RELANCER: ['À relancer', 'rouge'], PROMESSE: ['Promesse', ''], PROMESSE_NON_TENUE: ['Promesse non tenue', 'rouge'], CONTACTE: ['Contacté', ''], INJOIGNABLE: ['Injoignable', 'rouge'] };
const TYPE_RECOUV = { APPEL: 'Appel', VISITE: 'Visite', PROMESSE: 'Promesse', INJOIGNABLE: 'Injoignable', NOTE: 'Note', ABSENT: 'Absent' };
VUES.recouvrement = (p) => {
  const actif = ecranActif();
  titre('Recouvrement');
  afficher('<div class="carte"><div class="doux">Chargement…</div></div>');
  apiOk('recouvrement').then((r) => {
    if (!actif()) return;
    const ligne = (c) => { const st = STATUT_RECOUV[c.statut] || [c.statut, '']; return `<div class="carte"><div class="ligne"><b>${esc(c.nom)}</b><span class="badge ${st[1]}">${esc(st[0])}</span></div>
      <div class="ligne"><span>Retard ${c.jours} jour(s)${c.retard_epargne ? ` (tontine ${fmt(c.retard_tontine)} ${SYMB} · épargne ${fmt(c.retard_epargne)} ${SYMB})` : ''}${c.urgent ? ' <span class="badge rouge">urgent</span>' : ''}</span><b>${fmt(c.retard)} ${SYMB}</b></div>
      <div class="doux">${esc(c.telephone || 'pas de téléphone')}${role() !== 'COLLECTEUR' ? ' · ' + esc(c.collecteur_nom || '') : ''}${c.promesse_pour && c.statut.startsWith('PROMESSE') ? ` · promis ${fmt(c.promesse_montant)} ${SYMB} pour le ${dateFr(c.promesse_pour)}` : ''}</div>
      ${c.dernieres.map((d) => `<div class="doux">${esc(d.le)} · ${esc(TYPE_RECOUV[d.type] || d.type)}${d.note ? ' : ' + esc(d.note) : ''}</div>`).join('')}
      <div class="liste-boutons">${c.telephone ? `<a class="btn second" href="tel:${esc(c.telephone)}">Appeler</a>` : ''}<button class="btn second" data-act="${esc(c.client_id)}">Noter une action</button><button class="btn second" data-fiche="${esc(c.client_id)}">Fiche</button></div>
      <div id="f_${esc(c.client_id)}"></div></div>`; };
    afficher(`<div class="carte"><div class="ligne"><span>Clients en retard</span><b>${r.clients.length}</b></div><div class="ligne"><span>Total en retard</span><b>${fmt(r.total_retard)} ${SYMB}</b></div>
      <div class="doux">Du plus gros retard au plus petit. « Urgent » : retard d'au moins ${r.jours_alerte} jours.</div></div>
      ${r.clients.map(ligne).join('') || '<p class="doux">Aucun client en retard.</p>'}`);
    surClic('[data-fiche]', (el) => aller('client', { id: el.dataset.fiche }));
    surClic('[data-act]', (el) => {
      const id = el.dataset.act, c = r.clients.find((x) => x.client_id === id), z = $('#f_' + id);
      if (z.innerHTML) { z.innerHTML = ''; return; }
      z.innerHTML = `<label>Action</label><select id="ty_${id}">${['APPEL', 'VISITE', 'PROMESSE', 'INJOIGNABLE', 'NOTE'].map((k) => `<option value="${k}">${TYPE_RECOUV[k]}</option>`).join('')}</select>
        <div id="pr_${id}" hidden><label>Promesse pour le</label><input id="pd_${id}" type="date" value="${agnAjouterJours(aujourdhui(), 1)}"><label>Montant promis (F)</label><input id="pm_${id}" class="montant" inputmode="numeric" value="${c.retard}"></div>
        <label>Note</label><input id="no_${id}" maxlength="200"><button class="btn plein" id="ok_${id}">Enregistrer</button>`;
      $('#ty_' + id).addEventListener('change', () => { $('#pr_' + id).hidden = $('#ty_' + id).value !== 'PROMESSE'; });
      surClic('#ok_' + id, (b) => action(b, async () => {
        if (!enLigneRequis()) return;
        await apiOk('recouvrement_action', { guid: uuid(), client_id: id, type: $('#ty_' + id).value, promesse_pour: $('#pd_' + id).value, promesse_montant: Number($('#pm_' + id).value) || 0, note: $('#no_' + id).value });
        toast('Action enregistrée'); rafraichir();
      }));
    });
  }).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
};

/* ---------- Statistique de performance collecteur ---------- */
const txtRetraits = (x) => (x && x.soldees ? `${x.nb} sur ${x.soldees} (${Math.round(100 * x.nb / x.soldees)} %)` : '—');
const vivante = (k) => k.statut === 'ACTIVE' || k.statut === 'CLOTUREE';
const libCarte = (k) => (k.suspendue ? 'Suspendue (demande en cours)' : libStatutCarte(k.statut));
const libStatutCarte = (s) => (s === 'CLOTUREE' ? 'Clôturée, à débourser' : s === 'RESILIEE' ? 'Résiliée avant terme' : s === 'DEBOURSEE' ? 'Déboursée' : s);
VUES.performance = (p) => {
  const actif = ecranActif();
  titre('Statistique de performance collecteur');
  periodeInit(p);
  afficher(periodeHtml(p) + '<div id="res"><p class="doux">Chargement…</p></div>');
  periodeBrancher(p);
  apiArchive('performance', { du: p.du, au: p.au, jours: p.jours || 0 }, '#res').then((r) => {
    if (!actif()) return;
    const admin = role() === 'ADMIN';
    let choix = (r.natures_commission || []).slice();
    const tous = () => !choix.length || choix.length === r.produits.length;
    const comm = (l) => (tous() ? r.produits : r.produits.filter((n) => choix.includes(n.code))).reduce((t, n) => t + (l.par_nature[n.code] || 0), 0);
    const pct = (v) => (v === null || v === undefined ? '' : String(v).replace('.', ',') + '%');
    const tableau = () => {
      const L = r.lignes, avecPropre = L.some((l) => l.objectif_propre);
      const coms = L.map(comm), totCom = coms.reduce((a, b) => a + b, 0);
      const lig = [['MONTANT COLLECTE', r.objectif_commun || '', ...L.map((l) => l.collecte), r.total.collecte]];
      if (avecPropre) lig.unshift(['OBJECTIF', r.objectif_commun || '', ...L.map((l) => l.objectif || ''), r.total.objectif || '']);
      lig.push(['TAUX DE REALISATION (%)', r.objectif_commun ? '100%' : '', ...L.map((l) => pct(l.taux_realisation)), pct(r.total.taux_realisation)],
        ['MTT MOY COLLECTE JOUR', r.jours, ...L.map((l) => l.moyenne_jour), r.total.moyenne_jour],
        ['COMMISSION', '', ...coms, totCom],
        ['RETRAITS ANTICIPES', '', ...L.map((l) => txtRetraits(l.retraits)), txtRetraits(r.total.retraits)]);
      if (r.renouvellement_actif) {
        const rn = (f) => [...L.map((l) => f(l.renouvellement)), f(r.total.renouvellement)];
        lig.push(['CARTES A RENOUVELER', '', ...rn((e) => e.a_renouveler)], ['CARTES RENOUVELEES', '', ...rn((e) => e.renouvelees)], ['NON RENOUVELEES (dont renoncees)', '', ...rn((e) => e.non_renouvelees + ' (' + e.renoncees + ')')], ['TAUX DE RENOUVELLEMENT (%)', '', ...rn((e) => pct(e.taux))]);
      }
      if (r.adogbe) lig.push(['BOUQUETS LIVRES', '', ...L.map((l) => l.livraisons.nb), r.total.livraisons.nb], ['VALEUR LIVREE', '', ...L.map((l) => l.livraisons.valeur), r.total.livraisons.valeur], ['MARGE ADOGBE', '', ...L.map((l) => l.livraisons.marge), r.total.livraisons.marge]);
      if (r.prime_taux > 0) lig.push([`PRIME (${String(r.prime_taux).replace('.', ',')} %)`, '', ...L.map((l) => l.prime), r.total.prime]);
      if (r.prime_taux > 0 && r.imputation && r.imputation !== 'NON') lig.push(['Retard imputé (F)', '', ...L.map((l) => l.retard_impute || 0), L.reduce((t, l) => t + (l.retard_impute || 0), 0)]);
      return { tete: ['DESIGNATION', 'NORME', ...L.map((l) => l.nom), 'TOTAL'], lig };
    };
    const cel = (v) => (typeof v === 'number' ? fmt(v) : esc(v));
    const html = () => { const t = tableau(); return `<table class="perf"><tr>${t.tete.map((h, i) => `<th class="${i > 1 ? 'n' : ''}">${esc(h)}</th>`).join('')}</tr>
      ${t.lig.map((l) => `<tr>${l.map((v, i) => `<td class="${i > 1 ? 'n' : ''}${i === l.length - 1 ? ' perf-total' : ''}">${i === 0 ? `<b>${esc(v)}</b>` : cel(v)}</td>`).join('')}</tr>`).join('')}</table>`; };
    const entete = `STATISTIQUE DE PERFORMANCE COLLECTEUR — du ${dateFr(r.du)} au ${dateFr(r.au)} (${r.jours} jours)`;
    const dessiner = () => { $('#tab').innerHTML = html(); };
    $('#res').innerHTML = `<div class="carte"><b>${esc(entete)}</b><div class="tableau-large" id="tab"></div>
      <div class="liste-boutons"><button class="btn second" id="pcsv">Exporter en CSV</button><button class="btn second" id="ppdf">Imprimer / PDF</button></div></div>
      ${admin || role() === 'CHEF' ? `<div class="carte"><b>Réglages</b>
        <label>Jours de la période <span class="doux">(jours travaillés calculés : ${r.jours})</span></label><input id="jr" inputmode="numeric" value="${p.jours || ''}" placeholder="automatique">
        <label>Produits comptés dans la commission</label>
        <div>${r.produits.map((n) => `<label style="display:block"><input type="checkbox" class="pn" value="${esc(n.code)}" style="width:auto" ${tous() || choix.includes(n.code) ? 'checked' : ''}> ${esc(n.libelle)}</label>`).join('')}</div>
        ${admin ? `<button class="btn second" id="pnok">Enregistrer ce choix</button>
        <label>Objectif commun de collecte (F)</label><input id="oc" inputmode="numeric" value="${r.objectif_commun || ''}">
        <label>Objectif propre à un collecteur <span class="doux">(vide = objectif commun)</span></label>
        ${r.lignes.map((l) => `<div class="ligne"><span>${esc(l.nom)}</span><input class="ob" data-lg="${esc(l.login)}" inputmode="numeric" style="width:120px" value="${l.objectif_propre ? l.objectif : ''}"></div>`).join('')}
        <label>Prime (% du montant collecté) et taux de réalisation minimal (%)</label>
        <div class="grille"><input id="pt" inputmode="decimal" value="${r.prime_taux || ''}" placeholder="0"><input id="ps" inputmode="numeric" value="${r.prime_seuil_pct}"></div>
        <button class="btn plein" id="pok">Enregistrer les objectifs et la prime</button>` : ''}</div>` : ''}`;
    dessiner();
    document.querySelectorAll('.pn').forEach((c) => c.addEventListener('change', () => { choix = [...document.querySelectorAll('.pn:checked')].map((x) => x.value); dessiner(); }));
    $('#jr') && $('#jr').addEventListener('change', () => { p.jours = Number($('#jr').value) || 0; rafraichir(); });
    surClic('#pcsv', () => { const t = tableau(); telechargerCsv(`performance_${r.du}_${r.au}.csv`, [[entete], t.tete, ...t.lig.map((l) => l.map((v) => (typeof v === 'number' ? v : v)))]); });
    surClic('#ppdf', () => {
      const z = $('#impression'); z.className = 'f-a4';
      z.innerHTML = `<div class="perf-imp"><h2 style="text-align:center;font-size:15px">${esc(entete)}</h2>${html()}</div>`;
      let st = $('#style-page'); if (!st) { st = document.createElement('style'); st.id = 'style-page'; document.head.appendChild(st); }
      st.textContent = '@page { size: A4 landscape; margin: 10mm; }';
      setTimeout(() => window.print(), 80);
    });
    surClic('#pnok', (b) => action(b, async () => { await apiOk('parametre_enregistrer', { cle: 'perf_natures_commission', valeur: tous() ? '' : choix.join(',') }); toast('Choix enregistré'); }));
    surClic('#pok', (b) => action(b, async () => {
      await apiOk('parametre_enregistrer', { cle: 'objectif_collecte', valeur: $('#oc').value || '0' });
      await apiOk('parametre_enregistrer', { cle: 'prime_taux', valeur: $('#pt').value || '0' });
      await apiOk('parametre_enregistrer', { cle: 'prime_seuil_pct', valeur: $('#ps').value || '100' });
      for (const e of document.querySelectorAll('.ob')) await apiOk('performance_objectif', { login: e.dataset.lg, valeur: e.value });
      toast('Enregistré'); rafraichir();
    }));
  }).catch((e) => { if (actif()) $('#res').innerHTML = `<div class="alerte rouge">${esc(e.message)}</div>`; });
};

/* ---------- Suivi par nature ---------- */
VUES.suivi = (p) => {
  const actif = ecranActif();
  titre('Suivi par nature');
  periodeInit(p); p.comparable = true; p.tgopt = true;
  afficher(periodeHtml(p) + '<div id="res"><p class="doux">Chargement…</p></div>');
  periodeBrancher(p);
  apiArchive('suivi', { du: p.du, au: p.au, comparer: !!p.comparer, inclure_tg: p.tg ? 'OUI' : '' }, '#res').then((r) => {
    if (!actif()) return;
    const s = r.suivi, prev = s.precedent;
    const pv = (code, champ) => { if (!prev) return ''; const x = prev.natures.find((n) => n.code === code); return `<td class="n doux">${fmt(x ? x[champ] : 0)}</td>`; };
    const lignes = (sens) => s.natures.filter((n) => n.sens === sens && (n.encaisse || n.en_cours || (prev && (prev.natures.find((x) => x.code === n.code) || {}).encaisse)))
      .map((n) => `<tr><td>${esc(n.libelle)}${n.compte ? ` <span class="doux">(${esc(n.compte)})</span>` : ''}</td>
        <td class="n cliquable" data-det="${esc(n.code)}">${fmt(n.encaisse)}</td><td class="n doux">${n.en_cours ? fmt(n.en_cours) : ''}</td>${pv(n.code, 'encaisse')}</tr>`).join('')
      || `<tr><td class="doux" colspan="${prev ? 4 : 3}">Rien sur la période</td></tr>`;
    const tete = `<tr><th>Nature</th><th class="n">Encaissé</th><th class="n">En cours</th>${prev ? '<th class="n">Période préc.</th>' : ''}</tr>`;
    const t = s.totaux;
    const cols = s.collecteurs.filter((c) => c.login || c.charges);
    $('#res').innerHTML = `
      <div class="grille">
        <div class="carte"><div class="doux">Produits encaissés</div><div class="gros">${fmt(t.produits)}</div><div class="doux">+ ${fmt(t.produits_en_cours)} en cours</div></div>
        <div class="carte"><div class="doux">Charges</div><div class="gros">${fmt(t.charges)}</div>${t.charges_en_cours ? `<div class="doux">+ ${fmt(t.charges_en_cours)} en cours</div>` : ''}</div>
        <div class="carte"><div class="doux">Résultat</div><div class="gros">${fmt(t.resultat)}</div>${prev ? `<div class="doux">préc. ${fmt(prev.totaux.resultat)}</div>` : ''}</div>
      </div>
      <h3>Produits (charges pour le client)</h3><div class="tableau-large"><table>${tete}${lignes('PRODUIT')}</table></div>
      <h3>Charges (produits pour le client : intérêts)</h3><div class="tableau-large"><table>${tete}${lignes('CHARGE')}</table></div>
      <p class="doux">En cours : commissions encore à prélever sur les cartes actives (à ce jour) ; frais et retenues pris sur un compte devenu négatif, tant que le client n'a pas remboursé. Touchez un montant pour voir le détail.</p>
      <h3>Par collecteur</h3><div class="tableau-large"><table><tr><th>Collecteur</th><th class="n">Collecté</th><th class="n">Produits</th><th class="n">En cours</th><th class="n">Charges</th>${s.repartition !== 'AGENCE' ? '<th class="n">Charges réparties</th>' : ''}<th class="n">Résultat</th></tr>
        ${cols.map((c) => `<tr><td class="cliquable" data-col="${esc(c.login)}">${esc(c.nom)}</td><td class="n">${fmt(c.collecte)}</td><td class="n">${fmt(c.produits)}</td><td class="n doux">${fmt(c.produits_en_cours)}</td>
          <td class="n">${fmt(c.charges)}</td>${s.repartition !== 'AGENCE' ? `<td class="n">${c.login ? fmt(c.charges_reparties) : '−' + fmt(s.non_imputees)}</td>` : ''}<td class="n"><b>${fmt(c.login || s.repartition === 'AGENCE' ? c.resultat : c.produits)}</b></td></tr>`).join('')
          || '<tr><td class="doux">Aucune activité</td></tr>'}</table></div>
      <p class="doux">Un produit compte pour le collecteur qui gérait le client le jour de l'opération (transferts de portefeuille compris). Charges non imputées : ${{ AGENCE: 'laissées à l\'agence', COLLECTE: 'réparties au prorata de la collecte', PRODUITS: 'réparties au prorata des produits', EGALE: 'réparties à parts égales' }[s.repartition] || s.repartition}.</p>
      ${s.tg ? `<h3>Tontines de groupe</h3><div class="carte"><div class="doux">Recettes de l'agence (hors résultat ci-dessus)</div>
        <div class="ligne"><span>Commission</span><b>${fmt(s.tg.recettes.commission)}</b></div><div class="ligne"><span>Pénalités</span><b>${fmt(s.tg.recettes.penalites)}</b></div><div class="ligne"><span>Frais d'inscription</span><b>${fmt(s.tg.recettes.frais)}</b></div><div class="ligne"><span>Total</span><b>${fmt(s.tg.recettes.total)}</b></div></div>
        <div class="carte"><div class="doux">Flux de caisse (ne sont pas des recettes)</div><div class="ligne"><span>Entrées</span><b>${fmt(s.tg.flux.entrees)}</b></div><div class="ligne"><span>Sorties (cagnottes)</span><b>${fmt(s.tg.flux.sorties)}</b></div></div>
        ${s.tg.avances && (s.tg.avances.total_avance || s.tg.avances.avance_periode) ? `<div class="carte"><div class="doux">Avances de l'agence (cotisations manquantes avancées aux bénéficiaires)</div><div class="ligne"><span>Avancé sur la période</span><b>${fmt(s.tg.avances.avance_periode)}</b></div><div class="ligne"><span>À recouvrer (en cours)</span><b>${fmt(s.tg.avances.en_cours_montant)}</b></div><div class="ligne"><span>Couvertes par une dette</span><b>${fmt(s.tg.avances.en_dette_montant)}</b></div><div class="ligne"><span>Abandonné sur la période</span><b>${fmt(s.tg.avances.abandonne_periode)}</b></div></div>` : ''}` : ''}
      <h3>Soldes</h3>
      <div class="grille">
        <div class="carte"><div class="doux">Comptes tontine des clients</div><div class="gros">${fmt(s.clients.encours_tontine)}</div></div>
        <div class="carte"><div class="doux">Comptes épargne</div><div class="gros">${fmt(s.clients.encours_epargne)}</div></div>
        <div class="carte"><div class="doux">Dettes des clients</div><div class="gros">${fmt(s.clients.dettes)}</div><div class="doux">${s.clients.clients_en_dette} client(s)</div></div>
      </div>
      <div class="tableau-large"><table><tr><th>Caisse</th><th class="n">Solde</th><th class="n">Bloqué</th><th class="n">Disponible</th></tr>
        ${s.caisses.map((c) => `<tr><td>${esc(c.nom)}<div class="doux">${ROLE_LIBELLE[c.role] || ''}</div></td><td class="n">${fmt(c.solde)}</td><td class="n doux">${c.bloque ? fmt(c.bloque) : ''}</td><td class="n">${fmt(c.disponible)}</td></tr>`).join('')}
        <tr><td><b>Total</b></td><td class="n"><b>${fmt(s.caisses.reduce((x, c) => x + c.solde, 0))}</b></td><td></td><td></td></tr></table></div>
      <button class="btn second plein" id="csv">Exporter (Excel / Google Sheets)</button>`;
    surClic('[data-det]', (el) => aller('suivi_detail', { du: p.du, au: p.au, nature: el.dataset.det, libelle: (s.natures.find((n) => n.code === el.dataset.det) || {}).libelle }));
    surClic('[data-col]', (el) => aller('suivi_detail', { du: p.du, au: p.au, collecteur: el.dataset.col, libelle: nomUtil(el.dataset.col) }));
    surClic('#csv', () => {
      const L = [['Suivi par nature', D().agence.nom || '', 'du ' + dateFr(s.du), 'au ' + dateFr(s.au)], [],
        ['Nature', 'Code', 'Sens', 'Compte comptable', 'Encaissé', 'En cours'].concat(prev ? ['Période précédente'] : [])];
      s.natures.forEach((n) => L.push([n.libelle, n.code, n.sens, n.compte, n.encaisse, n.en_cours].concat(prev ? [((prev.natures.find((x) => x.code === n.code) || {}).encaisse) || 0] : [])));
      L.push([], ['Collecteur', 'Collecté'].concat(s.natures.map((n) => n.libelle)).concat(['Charges réparties', 'Résultat']));
      s.collecteurs.forEach((c) => L.push([c.nom, c.collecte].concat(s.natures.map((n) => (c.natures[n.code] || {}).encaisse || 0)).concat([c.charges_reparties, c.resultat])));
      telechargerCsv(`suivi_${s.du}_${s.au}.csv`, L);
    });
  }).catch((e) => { $('#res').innerHTML = `<div class="alerte rouge">${esc(e.message)}</div>`; });
};

VUES.suivi_detail = (p) => {
  const actif = ecranActif();
  titre(p.libelle || 'Détail');
  afficher('<p class="doux">Chargement…</p>');
  apiArchive('suivi_detail', { du: p.du, au: p.au, nature: p.nature || '', collecteur: p.collecteur === undefined ? '*' : p.collecteur }).then((r) => {
    if (!actif()) return;
    const l = r.lignes.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const lib = (code) => code.indexOf('DEP:') === 0 ? 'Dépense ' + code.slice(4).toLowerCase() : code.replace(/_/g, ' ').toLowerCase();
    afficher(`<p class="doux">Du ${dateFr(r.du)} au ${dateFr(r.au)} · ${l.length} ligne(s)</p>
      <div class="tableau-large"><table><tr><th>Date</th><th>Client / motif</th><th class="n">Encaissé</th><th class="n">En cours</th></tr>
      ${l.map((x) => `<tr><td>${x.type === 'A_VENIR' ? '<span class="doux">à venir</span>' : dateFr(x.date)}<div class="doux">${esc(x.recu || x.carte_id || '')}</div></td>
        <td>${esc(x.client || x.motif || '')}<div class="doux">${p.nature ? esc(nomUtil(x.collecteur)) : esc(lib(x.nature))}</div></td>
        <td class="n">${x.encaisse ? fmt(x.encaisse) : ''}</td><td class="n doux">${x.en_cours ? fmt(x.en_cours) : ''}</td></tr>`).join('') || '<tr><td class="doux" colspan="4">Aucune ligne</td></tr>'}
      </table></div><button class="btn second plein" id="csv">Exporter</button>`);
    surClic('#csv', () => telechargerCsv(`detail_${p.nature || p.collecteur || 'agence'}_${r.du}_${r.au}.csv`,
      [['Date', 'Reçu', 'Carte', 'Client', 'Nature', 'Collecteur', 'Encaissé', 'En cours', 'Motif']].concat(l.map((x) => [x.date, x.recu, x.carte_id, x.client, x.nature, x.collecteur, x.encaisse, x.en_cours, x.motif]))));
  }).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
};

/* ---------- Transferts d'argent ---------- */
const STATUT_TRANSFERT = { EN_ATTENTE: ['En attente', 'orange'], VALIDE: ['Validé', ''], REJETE: ['Rejeté', 'rouge'], EXPIRE: ['Expiré', 'rouge'], ANNULE: ['Annulé', 'rouge'] };

VUES.transferts = () => {
  const actif = ecranActif();
  titre('Transferts d\'argent');
  afficher('<p class="doux">Chargement…</p>');
  apiOk('transferts').then((r) => {
    if (!actif()) return;
    const c = r.caisse, l = r.transferts;
    const aValider = l.filter((t) => t.je_peux || t.arbitrage);
    const carte = (t) => {
      const st = STATUT_TRANSFERT[t.statut] || [t.statut, ''];
      return `<div class="carte"><div class="ligne"><b>${esc(t.de_nom)} → ${esc(t.vers_nom)}</b><span class="gros">${fmt(t.montant)}</span></div>
        ${t.saisi_par ? `<div class="doux">Saisi par ${esc(t.saisi_par)} au nom de ${esc(t.de_nom)}</div>` : ''}
        <div class="doux">${dateFr(t.cree_le)} · ${esc(t.motif)} · <span class="badge ${st[1]}">${st[0]}</span>${t.en_retard ? ' <span class="badge rouge">en retard</span>' : ''}</div>
        ${t.statut === 'EN_ATTENTE' ? `<div class="doux">En attente de la validation de ${esc(t.vers_nom)}${t.ok_destinataire ? ` · reçu par ${esc(String(t.ok_destinataire).split('|')[0])}` : ''}</div>` : ''}
        ${t.motif_decision ? `<div class="doux">${esc(t.motif_decision)}${t.decide_par ? ' — ' + esc(t.decide_par) : ''}</div>` : ''}
        <div class="liste-boutons">
          ${t.je_peux ? `<button class="btn" data-ok="${esc(t.id)}">${t.je_peux === 'DESTINATAIRE' ? 'J\'ai reçu l\'argent' : 'Valider'}</button><button class="btn danger" data-ko="${esc(t.id)}">Rejeter</button>` : ''}
          ${!t.je_peux && t.arbitrage ? `<button class="btn second" data-arb="${esc(t.id)}">Arbitrer (administrateur)</button><button class="btn danger" data-ko="${esc(t.id)}" data-f="1">Rejeter</button>` : ''}
          ${t.statut === 'EN_ATTENTE' && t.de === moi().login ? `<button class="btn second" data-ann="${esc(t.id)}">Annuler</button>` : ''}
        </div></div>`;
    };
    afficher(`<div class="carte"><div class="grille"><div><div class="doux">Ma caisse</div><div class="gros">${fmt(c.solde)}</div></div>
      <div><div class="doux">Disponible</div><div class="gros">${fmt(c.disponible)}</div>${c.bloque ? `<div class="doux">${fmt(c.bloque)} bloqués (transferts en attente)</div>` : ''}</div></div>
      <p class="doux">Règle de l'agence : le destinataire valide tout transfert à la réception. Le montant reste bloqué dans la caisse de l'expéditeur jusqu'à la validation.${r.regle === 'TOUT_LE_SOLDE' ? ' Pour vous, tout le solde disponible est transféré en une fois.' : r.regle === 'SOLDE_A_LAISSER' && r.laisser ? ` Pour vous, il doit rester au moins ${fmt(r.laisser)} ${SYMB} dans la caisse.` : ''}</p>
      <button class="btn plein" id="nv">Transférer de l'argent</button></div>
      ${aValider.length ? `<h3>À valider (${aValider.length})</h3>${aValider.map(carte).join('')}` : ''}
      <h3>Historique</h3>${l.filter((t) => aValider.indexOf(t) === -1).map(carte).join('') || '<p class="doux">Aucun transfert.</p>'}`);
    surClic('#nv', () => aller('transfert_form'));
    const decider = async (id, decision, motif, forcer) => {
      const x = await apiOk('transfert_decider', { id, decision, motif, forcer: !!forcer });
      toast(x.message || 'Enregistré', 5000); await synchroniser(true); rafraichir();
    };
    surClic('[data-ok]', (el) => action(el, () => decider(el.dataset.ok, 'APPROUVER')));
    surClic('[data-ko]', (el) => action(el, async () => { const m = prompt('Motif du rejet (obligatoire) :'); if (m) await decider(el.dataset.ko, 'REJETER', m, el.dataset.f); }));
    surClic('[data-arb]', (el) => action(el, async () => { const m = prompt('Arbitrage : motif de la validation à la place des validateurs (obligatoire) :'); if (m) await decider(el.dataset.arb, 'APPROUVER', m, true); }));
    surClic('[data-ann]', (el) => action(el, async () => { if (!confirm('Annuler ce transfert ? Le montant sera débloqué.')) return; await apiOk('transfert_annuler', { id: el.dataset.ann }); toast('Transfert annulé'); rafraichir(); }));
  }).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
};

VUES.transfert_form = () => {
  titre('Transférer de l\'argent');
  if (mesEnAttente().length) { afficher('<div class="alerte">Synchronisez d\'abord vos opérations en attente : le transfert part de votre caisse à jour.</div>'); return; }
  const actif = ecranActif();
  afficher('<p class="doux">Chargement…</p>');
  apiOk('transferts').then((r) => {
    if (!actif()) return;
    const dest = (D().destinataires || []);
    const mon = { login: moi().login, nom: 'Ma caisse', disponible: Number(r.caisse.disponible) || 0 };
    const caisses = [mon].concat(r.au_nom_actif ? (r.agents || []) : []);
    const prefere = dest.find((x) => x.role === 'CAISSIER') || dest[0] || {};
    const regle = (c) => c.login === mon.login ? r.regle : 'LIBRE';
    afficher(`<div class="carte">
      ${caisses.length > 1 ? `<label>Caisse qui envoie</label><select id="cs">${caisses.map((c, i) => `<option value="${esc(c.login)}" ${i === 0 ? 'selected' : ''}>${i === 0 ? 'Ma caisse' : 'Au nom de ' + esc(c.nom) + ' (' + (ROLE_LIBELLE[c.role] || c.role) + ')'}</option>`).join('')}</select>` : ''}
      <p class="doux" id="info"></p>
      <label>Destinataire</label><select id="vers"></select>
      <label>Montant (F)</label><input id="m" class="montant" inputmode="numeric">
      <label>Motif</label><input id="mo">
      <div id="avert" class="alerte" style="display:none">Vous agissez au nom d'une autre caisse : le motif est obligatoire, la personne est prévenue, et le destinataire doit valider.</div>
      <button class="btn plein" id="ok">Envoyer</button></div>`);
    const courante = () => caisses.find((c) => c.login === ($('#cs') ? $('#cs').value : mon.login)) || mon;
    const maj = () => {
      const c = courante(), aNom = c.login !== mon.login, rg = regle(c), dispo = Number(c.disponible) || 0;
      const max = rg === 'SOLDE_A_LAISSER' && r.laisser && dispo > r.laisser ? dispo - r.laisser : dispo;
      $('#info').innerHTML = `Disponible dans ${aNom ? 'la caisse de ' + esc(c.nom) : 'votre caisse'} : <b>${fmt(dispo)} ${SYMB}</b>${rg === 'TOUT_LE_SOLDE' ? ' · tout le solde doit être transféré' : rg === 'SOLDE_A_LAISSER' && r.laisser ? ` · maximum ${fmt(max)} ${SYMB} (il doit rester ${fmt(r.laisser)} ${SYMB})` : ''}.`;
      const lg = $('#vers').value;
      $('#vers').innerHTML = dest.filter((x) => x.login !== c.login && !(aNom && x.login === mon.login)).map((x) => `<option value="${esc(x.login)}">${esc(x.nom)} (${ROLE_LIBELLE[x.role] || x.role})</option>`).join('');
      $('#vers').value = [...$('#vers').options].some((o) => o.value === lg) ? lg : ((dest.find((x) => x.role === 'CAISSIER' && x.login !== c.login) || {}).login || $('#vers').value);
      $('#m').value = dispo > 0 ? (rg === 'SOLDE_A_LAISSER' ? max : dispo) : ''; $('#m').readOnly = rg === 'TOUT_LE_SOLDE';
      $('#mo').value = aNom ? '' : `Remise de collecte du ${dateFr(aujourdhui())}`; $('#mo').placeholder = aNom ? 'Motif obligatoire' : '';
      $('#avert').style.display = aNom ? '' : 'none';
    };
    maj(); if ($('#cs')) $('#cs').addEventListener('change', maj);
    const g = uuid();
    surClic('#ok', (b) => action(b, async () => {
      const c = courante(), aNom = c.login !== mon.login;
      const x = await apiOk('transfert_envoyer', { guid: g, vers: $('#vers').value, montant: Number($('#m').value), motif: $('#mo').value, au_nom_de: aNom ? c.login : undefined });
      toast(x.message, 6000); await synchroniser(true); aller('transferts', {}, true);
    }));
  }).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
};

/* ---------- Arrêté de caisse ---------- */
const blocBloque = (bloque, detail, solde, aff) => !bloque ? '' : `<div class="doux">dont transferts non validés : ${fmt(bloque)} ${SYMB}${(detail || []).length ? '<br>' + detail.map((d) => `vers ${esc(d.nom)} : ${fmt(d.montant)} ${SYMB}`).join('<br>') : ''}</div>${aff ? `<div class="ligne"><span>Disponible</span><b>${fmt(solde - bloque)} ${SYMB}</b></div>` : ''}`;
VUES.arrete = (p) => {
  const actif = ecranActif();
  titre('Arrêté de caisse');
  if (mesEnAttente().length && !p.login) { afficher('<div class="alerte">Synchronisez d\'abord vos opérations en attente : l\'arrêté compare l\'argent compté au solde à jour.</div>'); return; }
  afficher('<p class="doux">Chargement…</p>');
  apiOk('arrete_preparer', { login: p.login || '' }).then((r) => {
    if (!actif()) return;
    const fait = r.existants.find((a) => a.statut !== 'REJETE');
    const c = r.caisse;
    afficher(`<div class="carte"><div class="ligne"><b>${esc(r.nom)}</b><span>${dateFr(r.jour)}</span></div>
      <div class="ligne"><span>Solde attendu en caisse</span><b class="gros">${fmt(c.solde)}</b></div>
      ${blocBloque(c.bloque, c.detail, c.solde, true)}</div>
      ${(r.points || []).length ? `<div class="alerte"><b>À régulariser (n'empêche pas l'arrêté)</b>${r.points.map((x) => `<div class="ligne"><span>${esc(x.titre)}${x.montant ? ' · ' + fmt(x.montant) + ' ' + SYMB : ''}</span><button class="btn second" data-pt="${x.ecran}">Voir</button></div>`).join('')}</div>` : ''}
      ${fait ? `<div class="alerte ${fait.statut === 'VALIDE' ? 'verte' : ''}">Arrêté du jour ${fait.statut === 'VALIDE' ? 'validé' : 'en attente de validation'} : compté ${fmt(fait.compte)} ${SYMB}, écart ${fmt(fait.ecart)} ${SYMB}.</div><button class="btn second" id="impa">Imprimer l'arrêté</button>`
        : `<div class="carte"><h3>Billetage</h3><p class="doux">Nombre de billets et de pièces par coupure.</p>
        <div class="tableau-large"><table>${r.coupures.map((v) => `<tr><td>${fmt(v)} ${SYMB}</td><td><input class="bil" data-c="${v}" inputmode="numeric" style="width:90px"></td><td class="n" id="t${v}"></td></tr>`).join('')}</table></div>
        <div class="ligne"><span>Total compté</span><b class="gros" id="tot">0</b></div>
        <div id="ec" class="alerte"></div>
        <label>Commentaire</label><input id="com">
        <button class="btn plein" id="ok">Enregistrer l'arrêté</button>
        <p class="doux">Écart accepté sans validation : ${fmt(r.tolere)} ${SYMB} (la caisse est alors ajustée). Au-delà, le chef d'agence décide.</p></div>`}`);
    surClic('[data-pt]', (el) => aller(el.dataset.pt, {}));
    if (fait) { surClic('#impa', () => imprimerRecu(recuArrete(fait))); return; }
    const lire = () => { const b = {}; document.querySelectorAll('.bil').forEach((e) => { b[e.dataset.c] = Math.max(0, Math.floor(Number(e.value) || 0)); }); return b; };
    const maj = () => {
      const b = lire(); let tot = 0;
      r.coupures.forEach((v) => { tot += v * (b[v] || 0); $('#t' + v).textContent = b[v] ? fmt(v * b[v]) : ''; });
      $('#tot').textContent = fmt(tot);
      const e = tot - c.solde;
      $('#ec').className = 'alerte ' + (e === 0 ? 'verte' : Math.abs(e) <= r.tolere ? '' : 'rouge');
      $('#ec').textContent = e === 0 ? 'Caisse conforme' : e < 0 ? `Manquant : ${fmt(-e)} ${SYMB}` : `Excédent : ${fmt(e)} ${SYMB}`;
    };
    document.querySelectorAll('.bil').forEach((e) => e.addEventListener('input', maj)); maj();
    surClic('#ok', (b) => action(b, async () => {
      const x = await apiOk('arrete_enregistrer', { login: p.login || '', billetage: lire(), commentaire: $('#com').value });
      toast(x.message, 6000); await synchroniser(true); rafraichir();
    }));
  }).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
};

const STATUT_ARRETE = { VALIDE: ['Validé', ''], A_VALIDER: ['À valider', 'orange'], REJETE: ['À recompter', 'rouge'] };
const DECISION_ARRETE = { AJUSTE: 'caisse ajustée', CONSTATE: 'écart constaté sans ajustement', CONFORME: 'conforme', A_RECOMPTER: 'à recompter' };
function recuArrete(a) {
  const ag = D().agence || {};
  const L = [['t', ag.nom || S.session.agence_nom]];
  if (ag.telephone_agence) L.push(['c', ag.telephone_agence]);
  if (a.statut === 'A_VALIDER') L.push(['f', 'EN ATTENTE DE VALIDATION']);
  if (a.statut === 'REJETE') L.push(['f', 'À RECOMPTER']);
  L.push(['sep'], ['c', 'ARRÊTÉ DE CAISSE'], ['l', 'Agent', a.nom], ['l', 'Date', dateFr(a.jour)], ['l', 'N°', a.id], ['sep']);
  L.push(['l', 'Solde attendu en caisse', fmt(a.attendu) + ' ' + SYMB]);
  if (a.bloque) {
    L.push(['l', ' dont transferts non validés', fmt(a.bloque) + ' ' + SYMB]);
    (a.bloque_detail || []).forEach((d) => L.push(['l', '  vers ' + d.nom, fmt(d.montant) + ' ' + SYMB]));
    L.push(['l', 'Disponible', fmt(a.attendu - a.bloque) + ' ' + SYMB]);
  }
  L.push(['sep']);
  Object.keys(a.billetage).sort((x, y) => y - x).forEach((k) => L.push(['l', `${a.billetage[k]} x ${fmt(k)}`, fmt(a.billetage[k] * k)]));
  L.push(['m', 'Total compté', fmt(a.compte) + ' ' + SYMB], ['l', 'Écart', fmt(a.ecart) + ' ' + SYMB], ['l', 'Statut', (STATUT_ARRETE[a.statut] || [a.statut])[0]]);
  if (a.decision) L.push(['l', 'Décision', DECISION_ARRETE[a.decision] || a.decision]);
  if (a.commentaire) L.push(['c', a.commentaire]);
  L.push(['sep'], ['l', 'Signature agent', '________'], ['l', 'Signature chef', '________']);
  return { guid: 'arrete-' + a.id, type: 'ARRETE', titre: 'Arrêté de caisse', lignes_libres: L, statut: a.statut, sans_statut: true, sans_qr: true, signatures: ['Signature de l\'agent', 'Signature du chef'], duplicata: false, date: a.jour, montant: a.compte };
}
VUES.arretes = () => {
  const actif = ecranActif();
  titre('Arrêtés de caisse');
  afficher('<p class="doux">Chargement…</p>');
  apiOk('arretes').then((r) => {
    if (!actif()) return;
    const chef = estRole('CHEF', 'ADMIN');
    const carte = (a) => {
      const st = STATUT_ARRETE[a.statut] || [a.statut, ''];
      return `<div class="carte"><div class="ligne"><b>${esc(a.nom)} · ${dateFr(a.jour)}</b><span class="badge ${st[1]}">${st[0]}</span></div>
        <div class="grille"><div><div class="doux">Attendu en caisse</div>${fmt(a.attendu)}</div><div><div class="doux">Compté</div>${fmt(a.compte)}</div><div><div class="doux">Écart</div><b>${fmt(a.ecart)}</b></div></div>
        ${a.bloque == null ? '' : blocBloque(a.bloque, a.bloque_detail, a.attendu, true) || '<div class="doux">Aucun transfert non validé ce jour-là</div>'}
        <div class="doux">${Object.keys(a.billetage).sort((x, y) => y - x).map((k) => `${a.billetage[k]} × ${fmt(k)}`).join(' · ')}</div>
        ${a.commentaire ? `<div>${esc(a.commentaire)}</div>` : ''}
        ${a.decision ? `<div class="doux">Décision : ${esc(DECISION_ARRETE[a.decision] || a.decision)} · ${esc(a.decide_par)}</div>` : ''}
        ${blocAnnuler('Écart ajusté', a.ops)}
        <button class="btn second" data-imp="${a.id}">Imprimer l'arrêté</button>
        ${chef && a.statut === 'A_VALIDER' && a.login !== moi().login && a.saisi_par !== moi().login ? `<div class="liste-boutons"><button class="btn" data-d="AJUSTER" data-id="${a.id}">Ajuster la caisse</button>
          <button class="btn second" data-d="CONSTATER" data-id="${a.id}">Constater</button><button class="btn danger" data-d="REJETER" data-id="${a.id}">Faire recompter</button></div>` : ''}</div>`;
    };
    const manq = r.manquants;
    afficher(`<button class="btn plein" id="nv">Faire mon arrêté du jour</button>
      ${chef ? `<div class="carte"><label>Faire l'arrêté d'un autre agent (compté devant vous)</label><select id="ag"><option value="">—</option>${(D().destinataires || []).map((x) => `<option value="${esc(x.login)}">${esc(x.nom)}</option>`).join('')}</select></div>` : ''}
      ${manq.length ? `<div class="alerte ${r.obligatoire ? 'rouge' : ''}">Arrêtés manquants : ${manq.map((m) => `${esc(nomUtil(m.login))} le ${dateFr(m.jour)}`).join(', ')}</div>` : ''}
      ${r.arretes.map(carte).join('') || '<p class="doux">Aucun arrêté.</p>'}`);
    surClic('#nv', () => aller('arrete', {})); lierAnnuler();
    surClic('[data-imp]', (el) => imprimerRecu(recuArrete(r.arretes.find((x) => x.id === el.dataset.imp))));
    const ag = $('#ag'); if (ag) ag.addEventListener('change', () => { if (ag.value) aller('arrete', { login: ag.value }); });
    surClic('[data-d]', (el) => action(el, async () => {
      const d = el.dataset.d;
      const com = d === 'AJUSTER' ? (prompt('Commentaire (facultatif) :') || '') : prompt('Commentaire (obligatoire) :');
      if (d !== 'AJUSTER' && !com) return;
      await apiOk('arrete_decider', { id: el.dataset.id, decision: d, commentaire: com }); toast('Décision enregistrée'); await synchroniser(true); rafraichir();
    }));
  }).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
};

/* ---------- Portefeuilles ---------- */
VUES.portefeuille = () => {
  const actif = ecranActif();
  titre('Portefeuilles');
  afficher('<p class="doux">Chargement…</p>');
  apiOk('portefeuille').then((r) => {
    if (!actif()) return;
    const admin = estRole('ADMIN');
    afficher(`${admin ? '<button class="btn plein" id="nv">Transférer des clients</button>' : ''}
      <h3>Clients par collecteur</h3>
      ${r.portefeuilles.sort((a, b) => a.login.localeCompare(b.login)).map((pf) => `<div class="carte"><div class="ligne"><b>${esc(nomUtil(pf.login))}</b><span>${pf.clients.length} client(s)</span></div>
        <div class="doux">${pf.clients.filter((c) => c.remplace).length ? `dont ${pf.clients.filter((c) => c.remplace).length} en remplacement` : ''}</div></div>`).join('')}
      <h3>Transferts</h3>
      ${r.transferts.map((t) => `<div class="carte"><div class="ligne"><b>${esc(t.client)}</b><span class="badge ${t.type === 'TEMPORAIRE' ? 'orange' : ''}">${t.type === 'TEMPORAIRE' ? 'Temporaire' : 'Définitif'}</span></div>
        <div class="doux">${esc(nomUtil(t.de))} → ${esc(nomUtil(t.vers))} · ${t.type === 'TEMPORAIRE' ? `du ${dateFr(t.debut)} au ${dateFr(t.fin)}` : 'le ' + dateFr(t.fait_le)} · ${esc(t.statut.toLowerCase())}</div>
        <div class="doux">${esc(t.motif)} · par ${esc(t.fait_par)}</div>
        ${admin && t.en_cours ? `<button class="btn second" data-fin="${esc(t.id)}">Terminer le remplacement</button>` : ''}</div>`).join('') || '<p class="doux">Aucun transfert.</p>'}`);
    surClic('#nv', () => aller('portefeuille_form', { permis: r.permis, portefeuilles: r.portefeuilles }));
    surClic('[data-fin]', (el) => action(el, async () => {
      if (!confirm('Terminer ce remplacement maintenant ? Le client revient à son collecteur titulaire.')) return;
      await apiOk('portefeuille_terminer', { id: el.dataset.fin }); toast('Remplacement terminé'); await synchroniser(true); rafraichir();
    }));
  }).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
};

VUES.portefeuille_form = (p) => {
  titre('Transférer des clients');
  const cols = (D().utilisateurs || []).filter((u) => u.role === 'COLLECTEUR' && u.actif !== 'NON');
  const types = p.permis === 'LES_DEUX' ? ['TEMPORAIRE', 'DEFINITIF'] : [p.permis];
  p.de = p.de || (p.portefeuilles[0] || {}).login || '';
  const pf = p.portefeuilles.find((x) => x.login === p.de) || { clients: [] };
  afficher(`<div class="carte">
    <label>Clients de</label><select id="de">${p.portefeuilles.map((x) => `<option value="${esc(x.login)}" ${x.login === p.de ? 'selected' : ''}>${esc(nomUtil(x.login))} (${x.clients.length})</option>`).join('')}</select>
    <label><input type="checkbox" id="tous" style="width:auto"> Tous ses clients</label>
    <div id="liste" style="max-height:260px;overflow:auto;border:1px solid #ddd;border-radius:8px;padding:6px">${pf.clients.map((c) => `<label style="margin:4px 0"><input type="checkbox" class="cl" value="${esc(c.id)}" style="width:auto"> ${esc(c.nom)}${c.remplace ? ' <span class="badge orange">remplacement</span>' : ''}</label>`).join('') || '<span class="doux">Aucun client</span>'}</div>
    <label>Vers</label><select id="vers">${cols.filter((u) => u.login !== p.de).map((u) => `<option value="${esc(u.login)}">${esc(u.nom)}</option>`).join('') || '<option value="">Aucun autre collecteur actif : créez-le d\'abord</option>'}</select>
    <label>Type</label><select id="type">${types.map((t) => `<option value="${t}">${t === 'TEMPORAIRE' ? 'Temporaire (remplacement, retour automatique)' : 'Définitif'}</option>`).join('')}</select>
    <div id="dates" class="grille"><div><label>Du</label><input id="debut" type="date" value="${aujourdhui()}"></div><div><label>Au (inclus)</label><input id="fin" type="date"></div></div>
    <label>Motif</label><input id="mo" placeholder="Congé, maladie, départ, réorganisation…">
    <button class="btn plein" id="ok">Transférer</button>
    <p class="doux">Le passé reste au collecteur d'origine : seuls les encaissements faits après le transfert comptent pour le nouveau collecteur.</p></div>`);
  $('#de').addEventListener('change', () => { p.de = $('#de').value; rafraichir(); });
  const majType = () => { $('#dates').hidden = $('#type').value !== 'TEMPORAIRE'; };
  $('#type').addEventListener('change', majType); majType();
  $('#tous').addEventListener('change', () => { document.querySelectorAll('.cl').forEach((e) => { e.checked = $('#tous').checked; }); });
  surClic('#ok', (b) => action(b, async () => {
    const ids = [...document.querySelectorAll('.cl')].filter((e) => e.checked).map((e) => e.value);
    const r = await apiOk('portefeuille_transferer', { type: $('#type').value, clients: $('#tous').checked ? [] : ids, tous_de: $('#tous').checked ? p.de : '',
      vers: $('#vers').value, debut: $('#debut').value, fin: $('#fin').value, motif: $('#mo').value });
    toast(`${r.transferes} client(s) transféré(s)${r.ignores.length ? ' · ignorés : ' + r.ignores.join(', ') : ''}`, 6000);
    await synchroniser(true); aller('portefeuille', {}, true);
  }));
};

/* ---------- Natures, produits divers, paramètres ---------- */
VUES.natures = () => {
  titre('Natures de produits et charges');
  const l = D().natures || [];
  const ligne = (n) => `<button class="tuile" style="width:100%;margin:6px 0" data-n="${esc(n.code)}"><b>${esc(n.libelle)} ${n.actif === 'NON' ? '<span class="badge rouge">inactive</span>' : ''}</b>
    <span>${esc(n.code)} · ${n.sens === 'CHARGE' ? 'charge pour la structure, produit pour le client' : 'produit pour la structure, charge pour le client'}${n.compte ? ' · compte ' + esc(n.compte) : ''}${n.systeme === 'OUI' ? ' · calculée par l\'application' : ''}</span></button>`;
  afficher(`<button class="btn second plein" id="nv">+ Nouvelle nature</button>
    <h3>Produits</h3>${l.filter((n) => n.sens !== 'CHARGE').map(ligne).join('')}
    <h3>Charges</h3>${l.filter((n) => n.sens === 'CHARGE').map(ligne).join('')}
    <p class="doux">Les catégories de dépenses sont aussi des charges (écran « Catégories de dépenses »). Une nature ajoutée en produit s'encaisse avec « Recette diverse ».</p>`);
  surClic('#nv', () => aller('nature', {}));
  surClic('[data-n]', (el) => aller('nature', { code: el.dataset.n }));
};

VUES.nature = (p) => {
  const n = (D().natures || []).find((x) => x.code === p.code) || { sens: 'PRODUIT', actif: 'OUI' };
  const sys = n.systeme === 'OUI';
  titre(p.code ? 'Modifier la nature' : 'Nouvelle nature');
  afficher(`<div class="carte">
    <label>Code</label><input id="code" value="${esc(n.code || '')}" ${p.code ? 'disabled' : ''} placeholder="VENTE_CARNET">
    <label>Libellé</label><input id="lib" value="${esc(n.libelle || '')}">
    <label>Sens pour la structure</label><select id="sens" ${sys ? 'disabled' : ''}><option value="PRODUIT">Produit (charge pour le client)</option><option value="CHARGE" ${n.sens === 'CHARGE' ? 'selected' : ''}>Charge (produit pour le client)</option></select>
    <label>Code comptable (facultatif)</label><input id="cpt" value="${esc(n.compte || '')}">
    ${sys ? '' : `<label>Active</label><select id="actif"><option>OUI</option><option ${n.actif === 'NON' ? 'selected' : ''}>NON</option></select>`}
    <button class="btn plein" id="ok">Enregistrer</button></div>`);
  surClic('#ok', (b) => action(b, async () => {
    await apiOk('nature_enregistrer', { nature: { code: $('#code').value, libelle: $('#lib').value, sens: $('#sens').value, compte: $('#cpt').value, actif: $('#actif') ? $('#actif').value : 'OUI' } });
    toast('Nature enregistrée'); const d = await apiOk('donnees'); S.donnees = d.donnees; await sauver('donnees'); retour();
  }));
};

VUES.produit = () => {
  titre('Recette diverse');
  const ns = D().natures_produits || [];
  afficher(`<div class="carte"><p class="doux">L'argent entre dans votre caisse et compte dans la nature choisie.</p>
    <label>Nature</label><select id="nat">${ns.map((n) => `<option value="${esc(n.code)}">${esc(n.libelle)}</option>`).join('')}</select>
    <label>Montant (F)</label><input id="m" class="montant" inputmode="numeric">
    <label>Client (facultatif)</label><select id="cl"><option value="">—</option>${D().clients.map((c) => `<option value="${esc(c.id)}">${esc(c.nom)} ${esc(c.prenom || '')}</option>`).join('')}</select>
    <label>Motif</label><input id="mo">
    <button class="btn plein" id="ok">Enregistrer et imprimer le reçu</button></div>`);
  const g = uuid();
  surClic('#ok', (b) => action(b, async () => {
    const r = await apiOk('produit_divers', { guid: g, nature: $('#nat').value, montant: Number($('#m').value), client_id: $('#cl').value, motif: $('#mo').value });
    const cl = client($('#cl').value);
    S.recus[g] = { guid: g, recu: r.operation.recu, type: 'PRODUIT_DIVERS', date: dateHeureLocale(), statut: 'VALIDE', montant: r.operation.montant,
      login: moi().login, code_collecteur: moi().code_collecteur, client: cl ? `${cl.nom} ${cl.prenom || ''}` : '—',
      extra: [['Nature', $('#nat').selectedOptions[0].textContent.slice(0, 20)], ['Motif', $('#mo').value.slice(0, 20)]] };
    await sauver('recus'); await synchroniser(true); aller('recu', { guid: g, imprimer: true }, true);
  }));
};

const LIBELLE_PARAMETRE = {
  recu_solde_epargne: 'Afficher le solde épargne sur les reçus',
  commission_rythme: 'Commission des cartes de plusieurs mois',
  pin_depart_mode: 'Code PIN de départ : mode (FIXE ou HASARD)', pin_depart_code: 'Code PIN de départ en mode FIXE (4 chiffres)',
  pin_reinit_chef: 'Code PIN client : le chef peut en générer un', pin_reinit_caissier: 'Code PIN client : le caissier peut en générer un', pin_reinit_collecteur: 'Code PIN client : le collecteur peut en générer un (son portefeuille)',
  agence_code: 'Code de l\'agence', agence_nom: 'Nom de l\'agence', agence_telephone: 'Téléphone de l\'agence', message_ticket: 'Message du reçu',
  portefeuille_strict: 'Collecteur limité à son portefeuille', collecteur_cree_clients: 'Collecteur peut créer des clients', logo_url: 'Logo (adresse de l\'image)',
  dette_prioritaire: 'La cotisation rembourse d\'abord la dette', cycles_agence: 'Cycles activés par produit', cycles_roles: 'Cycles par rôle', cycles_utilisateurs: 'Cycles par utilisateur', priorite_tontine_retard_avance: 'Retard ou avance : la tontine passe d\'abord', portefeuille_transfert: 'Transferts de portefeuille permis',
  produits_remplacement: 'Produits pendant un remplacement', repartition_charges: 'Charges non imputées', transfert_regle_collecteur: 'Transfert de caisse : règle du collecteur', transfert_regle_caissier: 'Transfert de caisse : règle du caissier', transfert_regle_chef: 'Transfert de caisse : règle du chef', transfert_regle_admin: 'Transfert de caisse : règle de l\'administrateur',
  transfert_laisser_collecteur: 'Solde à laisser : collecteur (F)', transfert_laisser_caissier: 'Solde à laisser : caissier (F)', transfert_laisser_chef: 'Solde à laisser : chef (F)', transfert_laisser_admin: 'Solde à laisser : administrateur (F)',
  transfert_au_nom_actif: 'Transfert au nom d\'une autre caisse (chef et administrateur)', transfert_alerte_heures: 'Alerte transfert en attente après (heures)',
  arrete_obligatoire: 'Arrêté de caisse obligatoire', arrete_ecart_tolere: 'Écart d\'arrêté toléré (F)', billetage_coupures: 'Coupures du billetage'
};
/* ---------- Cycles par produit (v5.5) ---------- */
VUES.cycles = (p) => {
  const actif = ecranActif();
  titre('Cycles par produit');
  afficher('<p class="doux">Chargement…</p>');
  const niveau = (p && p.niveau) || 'AGENCE', cibleDef = p && p.cible;
  apiOk('cycles_config').then((r) => {
    if (!actif()) return;
    const ROLES = ['COLLECTEUR', 'CAISSIER', 'CHEF', 'ADMIN'], LIB = { 1: '1 mois', 3: '3 mois', 6: '6 mois', 12: '12 mois' };
    const cible = niveau === 'ROLE' ? (cibleDef || ROLES[0]) : niveau === 'UTILISATEUR' ? (cibleDef || (r.liste[0] || {}).login) : '';
    const util = r.liste.find((x) => x.login === cible) || {};
    const exc = (code) => niveau === 'ROLE' ? (r.roles[String(cible).toUpperCase()] || {})[code.toUpperCase()] : niveau === 'UTILISATEUR' ? (r.utilisateurs[String(cible).toUpperCase()] || {})[code.toUpperCase()] : undefined;
    const effectif = (code) => niveau === 'AGENCE' ? r.agence[code] : niveau === 'UTILISATEUR' ? (util.voit || {})[code] || [] : (exc(code) !== undefined ? exc(code).filter((x) => r.agence[code].includes(x)) : r.agence[code]);
    const modif = r.peut_modifier;
    const sel = niveau === 'ROLE' ? `<label>Rôle</label><select id="cible">${ROLES.map((x) => `<option ${x === cible ? 'selected' : ''}>${x}</option>`).join('')}</select>`
      : niveau === 'UTILISATEUR' ? `<label>Utilisateur</label><select id="cible">${r.liste.map((x) => `<option value="${esc(x.login)}" ${x.login === cible ? 'selected' : ''}>${esc(x.nom || x.login)} (${esc(x.role)})</option>`).join('')}</select>` : '';
    const nomP = (pr) => String(pr.libelle).replace(/\s*31 jours\s*$/i, '');
    const carte = (pr) => {
      const eff = effectif(pr.code), ex = exc(pr.code) !== undefined, actifsAg = r.agence[pr.code];
      return `<div class="carte"><b>${esc(nomP(pr))}</b>${niveau !== 'AGENCE' ? `<span class="doux"> · ${ex ? 'exception' : niveau === 'ROLE' ? 'comme l\'agence' : 'comme le rôle'}</span>` : ''}
        <div style="display:flex;gap:14px;flex-wrap:wrap;margin:8px 0">${r.cycles_possibles.map((n) => {
          const permis = niveau === 'AGENCE' || actifsAg.includes(n);
          return `<label style="display:flex;gap:6px;align-items:center;white-space:nowrap;${permis ? '' : 'opacity:.4'}"><input type="checkbox" data-code="${esc(pr.code)}" data-n="${n}" ${eff.includes(n) ? 'checked' : ''} ${permis && modif ? '' : 'disabled'}> ${LIB[n]}</label>`;
        }).join('')}</div>
        <div class="doux">${eff.length ? 'Cycles : ' + eff.map((n) => LIB[n]).join(', ') : 'Produit caché'}</div>
        ${niveau !== 'AGENCE' && ex && modif ? `<button class="btn second" data-heritage="${esc(pr.code)}">${niveau === 'ROLE' ? 'Même chose que l\'agence' : 'Hérite du rôle'}</button>` : ''}</div>`;
    };
    const recap = niveau === 'UTILISATEUR' && util.login ? `<div class="alerte verte">${esc(util.nom || util.login)} voit : ${r.produits.map((pr) => { const l = (util.voit || {})[pr.code] || []; return l.length ? `${esc(nomP(pr))} ${l.map((n) => LIB[n]).join(', ')}` : ''; }).filter(Boolean).join(' · ') || 'aucun produit'}</div>` : '';
    afficher(`<div class="carte"><div style="display:flex;gap:8px">${[['AGENCE', 'Agence'], ['ROLE', 'Par rôle'], ['UTILISATEUR', 'Par utilisateur']].map(([k, l]) => `<button class="btn ${k === niveau ? '' : 'second'}" data-niv="${k}">${l}</button>`).join('')}</div>${sel}
      ${modif ? '' : '<div class="doux">Consultation seulement : seul l\'administrateur modifie.</div>'}</div>${recap}${r.produits.map(carte).join('')}`);
    surClic('[data-niv]', (el) => aller('cycles', { niveau: el.dataset.niv }, true));
    const c = $('#cible'); if (c) c.addEventListener('input', () => aller('cycles', { niveau, cible: c.value }, true));
    document.querySelectorAll('input[data-code]').forEach((i) => i.addEventListener('change', () => action(i, async () => {
      const code = i.dataset.code, n = Number(i.dataset.n), cur = effectif(code).slice();
      const nv = i.checked ? cur.concat([n]) : cur.filter((x) => x !== n);
      await apiOk('cycles_enregistrer', { niveau, cible, code, cycles: nv });
      aller('cycles', { niveau, cible }, true);
    })));
    surClic('[data-heritage]', (el) => action(el, async () => { await apiOk('cycles_enregistrer', { niveau, cible, code: el.dataset.heritage, cycles: null }); aller('cycles', { niveau, cible }, true); }));
  }).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
};

VUES.parametres = (p) => {
  p = p || {};
  const actif = ecranActif();
  titre('Paramètres de l\'agence');
  afficher('<p class="doux">Chargement…</p>');
  apiOk('parametres').then((r) => {
    if (!actif()) return;
    const L = r.parametres, RB = window.AGN_RUBRIQUES, rub = (x) => window.agnRubriqueParam(x.cle);
    const carte = (x, i, etiq) => `<div class="carte"><label>${esc(LIBELLE_PARAMETRE[x.cle] || x.cle)}</label>${etiq ? `<div class="doux">${esc(etiq)}</div>` : ''}
      ${x.choix ? `<select data-i="${i}">${x.choix.map((c) => `<option ${String(x.valeur).toUpperCase() === c ? 'selected' : ''}>${c}</option>`).join('')}</select>`
        : `<input data-i="${i}" value="${esc(x.valeur)}" ${x.nombre ? 'inputmode="numeric"' : ''}>`}
      <div class="doux">${esc(x.description)}</div></div>`;
    const lier = (zone) => zone.querySelectorAll('[data-i]').forEach((e) => e.addEventListener('change', () => action(null, async () => {
      const x = L[Number(e.dataset.i)];
      if (x.cle === 'pin_depart_mode' && e.value === 'FIXE' && !confirm('Code fixe : le même code de départ est donné à tous les nouveaux clients. Si quelqu\'un obtient un lien et ne connaît que ce code, il peut entrer tant que le client ne l\'a pas changé. Choisir le code fixe ?')) { e.value = x.valeur; return; }
      try { await apiOk('parametre_enregistrer', { cle: x.cle, valeur: e.value }); x.valeur = e.value; toast('Enregistré : ' + (LIBELLE_PARAMETRE[x.cle] || x.cle)); }
      catch (err) { e.value = x.valeur; throw err; }
      const d = await apiOk('donnees'); S.donnees = d.donnees; await sauver('donnees');
    })));
    const accueil = () => {
      titre('Paramètres de l\'agence'); p.rub = '';
      const n = (id) => L.filter((x) => rub(x).r === id).length;
      afficher((estRole('ADMIN') && D().agence && D().agence.maitre_lie ? '<div class="carte"><button class="btn second plein" id="bfraisg">Reprendre les frais du groupe</button><div class="doux">Remplit seulement les frais que l\'agence n\'a pas renseignés ; ceux déjà saisis ne sont jamais modifiés.</div></div>' : '')
        + `<div class="carte"><input id="prq" type="search" placeholder="Rechercher un paramètre (nom ou description)" value="${esc(p.q || '')}" aria-label="Rechercher un paramètre"></div><div id="prres"></div>`);
      surClic('#bfraisg', (b) => action(b, async () => { if (!enLigneRequis()) return; const v = await apiOk('frais_groupe_sync'); toast(v.message, 6000); rafraichir(); }));
      const dessiner = () => {
        const q = ($('#prq').value || '').trim().toLowerCase(); p.q = q; const zone = $('#prres');
        if (!q) {
          zone.innerHTML = '<div class="grille-rub">' + RB.filter((x) => n(x.id)).map((x) => `<button class="carte rub" data-rub="${x.id}"><b>${esc(x.titre)}</b><div class="doux">${n(x.id)} paramètre(s)</div></button>`).join('') + '</div><p class="doux">Chaque modification est enregistrée dès que vous quittez le champ.</p>';
          surClic('[data-rub]', (b) => { p.rub = b.dataset.rub; rubrique(); });
          return;
        }
        const t = L.map((x, i) => [x, i]).filter(([x]) => (x.cle + ' ' + (LIBELLE_PARAMETRE[x.cle] || '') + ' ' + x.description).toLowerCase().includes(q));
        zone.innerHTML = (t.length ? t.map(([x, i]) => carte(x, i, RB.find((y) => y.id === rub(x).r).titre)).join('') : '<p class="doux">Aucun paramètre ne correspond.</p>');
        lier(zone);
      };
      $('#prq').addEventListener('input', dessiner); dessiner();
    };
    const rubrique = () => {
      const d = RB.find((x) => x.id === p.rub); titre(d.titre);
      const liste = L.map((x, i) => [x, i, rub(x)]).filter(([, , y]) => y.r === d.id);
      const bloc = (t) => t.map(([x, i]) => carte(x, i)).join('');
      afficher('<div class="carte"><button class="btn second plein" id="prretour">← Toutes les rubriques</button></div>'
        + (d.sous ? d.sous.map((nom, k) => { const t = liste.filter(([, , y]) => y.s === k); return t.length ? `<h3 class="sous-rub">${esc(nom)}</h3>` + bloc(t) : ''; }).join('') : bloc(liste))
        + '<p class="doux">Chaque modification est enregistrée dès que vous quittez le champ.</p>');
      surClic('#prretour', () => accueil()); lier($('#vue') || document);
    };
    if (p && p.rub) rubrique(); else accueil();
  }).catch((e) => afficher(`<div class="alerte rouge">${esc(e.message)}</div>`));
};

/* ---------- Confirmations : récapitulatif journalier ---------- */
function texteConfirmation(x, agence, jour) {
  const L = [`${agence.nom || ''} – Confirmation du ${dateFr(jour)}`, `Bonjour ${x.nom},`, 'Nous confirmons vos opérations :'];
  x.operations.forEach((o) => {
    const lib = o.type === 'COTISATION' ? 'Versement' : o.type === 'DEBOURSEMENT' ? 'Paiement reçu' : (TYPE_LIBELLE[o.type] || o.type) + (o.compte && o.compte !== 'ESPECES' ? ` (compte ${cpt(o.compte)})` : '');
    L.push(`- ${o.heure} ${lib} : ${fmt(o.montant)} ${SYMB}${o.recu ? ' (reçu ' + o.recu + ')' : ''}${o.dette ? `, dont dette ${fmt(o.dette)} ${SYMB}` : ''}`);
  });
  x.cartes.forEach((k) => L.push(`Carte ${k.id} : position ${k.pcn}/${k.nb}${k.retard ? `, retard ${fmt(k.retard)} ${SYMB}` : ''}${k.dette_tontine ? `, reste à devoir ${fmt(k.dette_tontine)} ${SYMB}` : ''}`));
  if (x.solde_epargne) L.push(`Solde épargne : ${fmt(x.solde_epargne)} ${SYMB}`);
  if (x.dette_epargne) L.push(`Reste à devoir sur l'épargne : ${fmt(x.dette_epargne)} ${SYMB}`);
  L.push('Merci de votre confiance.' + (agence.telephone ? ` Info : ${agence.telephone}` : ''));
  return L.join('\n');
}

VUES.confirmations = (p) => {
  titre('Confirmations');
  const u = moi();
  p.jour = p.jour || aujourdhui();
  const cols = (D().utilisateurs || []).filter((x) => x.role === 'COLLECTEUR');
  afficher(`<div class="carte"><label>Jour</label><input id="jour" type="date" value="${p.jour}">
    ${u.envoi_confirmations ? `<label>Collecteur</label><select id="col"><option value="">Tous</option>${cols.map((x) => `<option value="${esc(x.login)}" ${p.col === x.login ? 'selected' : ''}>${esc(x.nom)}</option>`).join('')}</select>` : '<p class="doux">Vos clients seulement.</p>'}
    <p class="doux">Un message par client et par jour, avec les chiffres confirmés par le serveur. Les opérations en anomalie n'y figurent pas.</p></div>
    <div id="liste"><p class="doux">Chargement…</p></div>`);
  $('#jour').addEventListener('change', () => { p.jour = $('#jour').value; rafraichir(); });
  if ($('#col')) $('#col').addEventListener('change', () => { p.col = $('#col').value; rafraichir(); });
  apiOk('confirmations', { jour: p.jour, collecteur: p.col || '' }).then((r) => {
    const liste = r.liste;
    const marquer = async (x, canal) => {
      await apiOk('confirmation_marquer', { client_id: x.client_id, jour: r.jour, canal });
      x.envoye = { par: u.login, le: dateHeureLocale(), canal };
      dessiner();
    };
    const ouvrir = (x, canal) => {
      const t = texteConfirmation(x, r.agence, r.jour), n = numeroWhatsapp(x.telephone, x.client_id);
      window.open(canal === 'SMS' ? `sms:+${n}?body=${encodeURIComponent(t)}` : `https://wa.me/${n}?text=${encodeURIComponent(t)}`, '_blank');
      return marquer(x, canal);
    };
    const dessiner = () => {
      const restants = liste.filter((x) => !x.envoye && x.telephone);
      $('#liste').innerHTML = `<div class="carte"><div class="ligne"><b>${liste.length} client(s)</b><span>${liste.filter((x) => x.envoye).length} envoyé(s) · ${restants.length} à envoyer</span></div>
        ${restants.length ? '<div class="liste-boutons"><button class="btn" id="suivant">Envoyer le suivant (WhatsApp)</button><button class="btn second" id="suivantSms">Suivant par SMS</button></div>' : '<div class="alerte verte">Tout est envoyé.</div>'}</div>
        ${liste.map((x, i) => `<div class="carte"><div class="ligne"><b>${esc(x.nom)}</b>${x.envoye ? `<span class="badge">Envoyé (${esc(x.envoye.canal.toLowerCase())})</span>` : x.telephone ? '<span class="badge orange">À envoyer</span>' : '<span class="badge rouge">Pas de téléphone</span>'}</div>
          <div class="doux">${esc(x.telephone || '')} · ${x.operations.length} opération(s) · versé ${fmt(x.total_verse)} ${SYMB}${x.anomalies ? ` · <span class="badge rouge">${x.anomalies} en anomalie (non incluse)</span>` : ''}</div>
          <details><summary class="doux">Voir le message</summary><pre style="white-space:pre-wrap;font-size:13px">${esc(texteConfirmation(x, r.agence, r.jour))}</pre></details>
          ${x.telephone ? `<div class="liste-boutons"><button class="btn second" data-wa="${i}">WhatsApp</button><button class="btn second" data-sms="${i}">SMS</button></div>` : ''}</div>`).join('') || '<p class="doux">Aucune opération synchronisée ce jour.</p>'}`;
      surClic('[data-wa]', (el) => action(el, () => ouvrir(liste[Number(el.dataset.wa)], 'WHATSAPP')));
      surClic('[data-sms]', (el) => action(el, () => ouvrir(liste[Number(el.dataset.sms)], 'SMS')));
      surClic('#suivant', (el) => action(el, () => ouvrir(restants[0], 'WHATSAPP')));
      surClic('#suivantSms', (el) => action(el, () => ouvrir(restants[0], 'SMS')));
    };
    dessiner();
  }).catch((e) => { $('#liste').innerHTML = `<div class="alerte rouge">${esc(e.message)}</div>`; });
};

/* ---------- Vérification et réglages ---------- */
VUES.verifier = () => {
  titre('Vérifier un reçu');
  afficher(`<div class="carte"><p class="doux">Scannez le QR code du reçu avec l'appareil photo ou une application de lecture, puis collez le texte ici (il commence par AGN|).</p>
    <textarea id="qr" rows="3" placeholder="AGN|COL07-000154|2000|2026-12-01|K000001|A1B2C3D4"></textarea>
    <button class="btn plein" id="ok">Vérifier</button><div id="res"></div></div>`);
  surClic('#ok', (b) => action(b, async () => {
    const r = await apiOk('verifier_recu', { qr: $('#qr').value.trim() });
    $('#res').innerHTML = `<div class="alerte ${r.valide ? 'verte' : 'rouge'}">${esc(r.message)}${r.montant ? ` · ${fmt(r.montant)} ${SYMB} le ${dateFr(r.date)}` : ''}</div>`;
  }));
};

VUES.reglages = () => {
  titre('Réglages');
  const g = S.reglages;
  afficher(`<div class="carte"><h3>Impression des reçus</h3>
    <label>Format du reçu sur cet appareil</label><select id="imp">${Object.keys(FORMATS).map((k) => `<option value="${k}" ${(g.impression === 'navigateur' ? 't58' : g.impression) === k ? 'selected' : ''}>${FORMATS[k]}</option>`).join('')}</select>
    <label>Largeur du ticket Bluetooth (caractères)</label><select id="larg"><option ${g.largeur == 32 ? 'selected' : ''}>32</option><option ${g.largeur == 48 ? 'selected' : ''}>48</option></select>
    <label>QR imprimé sur le reçu <span class="doux">(un duplicata garde toujours son QR)</span></label>
    <div class="grille">${[['rawbt', 'RawBT'], ['t58', 'Ticket 58 mm'], ['t80', 'Ticket 80 mm'], ['a4', 'A4']].map(([k, l]) => `<label><input type="checkbox" class="qrf" data-f="${k}" style="width:auto" ${g['qr_' + k] === false ? '' : 'checked'}> ${l}</label>`).join('')}</div>
    <label><input type="checkbox" id="acc" style="width:auto" ${g.accents ? 'checked' : ''}> Imprimer les accents (page de code CP850, comme l'application WinDev Mobile)</label>
    <label>Indicatif pays pour WhatsApp</label><input id="ind" value="${esc(g.indicatif)}">
    <button class="btn plein" id="ok">Enregistrer</button>
    <button class="btn second plein" id="test">Imprimer un ticket d'essai</button></div>
    ${estRole('ADMIN') ? `<div class="carte"><h3>Logo de l'agence</h3>
    <img id="lg-ap" class="logo-conn" src="${esc(logoEffectif() || 'icon.svg')}" alt="">
    <div class="doux" id="lg-info">${LOGOS().agence ? 'Logo de l\'agence' : LOGOS().groupe ? 'Logo du groupe (l\'agence n\'a pas le sien)' : 'Logo AGN (ni l\'agence ni le groupe n\'ont le leur)'}</div>
    <label for="lg-f">Choisir une image (PNG, JPEG ou SVG ; réduite automatiquement)</label><input id="lg-f" type="file" accept="image/*">
    <button class="btn plein" id="lg-ok" disabled>Enregistrer le logo</button>
    ${LOGOS().agence ? '<button class="btn second plein" id="lg-rev">Revenir au logo du groupe</button>' : ''}
    <label>Imprimer le logo sur <span class="doux">(RawBT n'imprime pas d'image : seule la mention de pied y est imprimée)</span></label>
    <div class="grille">${FORMATS_LOGO.map(([k, l]) => `<label><input type="checkbox" class="lgf" data-f="${k}" style="width:auto" ${(LOGOS().logo_formats || ['a4']).includes(k) ? 'checked' : ''}> ${l}</label>`).join('')}</div>
    <button class="btn second plein" id="lg-fm">Enregistrer les formats</button></div>` : ''}
    <div class="carte"><h3>Mon compte</h3>
    <label>Ancien mot de passe</label><input id="a" type="password">${champsNouveauMdp('Nouveau mot de passe')}
    <button class="btn second plein" id="mdp">Changer le mot de passe</button>
    <label>Couleur de l'application (pour vous seulement)</label>
    <div class="pastilles">${Object.keys(THEMES).map((k) => `<button type="button" class="pastille ${(S.session.utilisateur.theme || 'VERT') === k ? 'actif' : ''}" data-th="${k}" style="background:${THEMES[k][1]}" aria-label="${THEMES[k][0]}" title="${THEMES[k][0]}"></button>`).join('')}</div>
    <button class="btn second plein" data-th="VERT">Revenir à la couleur par défaut (vert)</button>
    <label>Notifications sur ce téléphone</label>
    <div class="doux" id="pu-etat">…</div>
    <button class="btn second plein" id="pu-bt" hidden></button>
    </div>
    <div class="carte" id="rg-pied"><button class="btn danger plein" id="dec">Se déconnecter</button>
    <p class="doux">Terminal : ${esc(S.appareil)} · version ${VERSION_APP} · ${mesEnAttente().length} opération(s) en attente</p></div>`);
  (() => {   // v5.90 : sections repliables, tout fermé au départ, état mémorisé par utilisateur
    const cle = 'agn_reglages_sections_' + moi().login, v = $('#vue');
    const lire = () => { try { return JSON.parse(localStorage.getItem(cle)) || []; } catch (er) { return []; } };
    const noms = { 'Impression des reçus': 'recus', 'Logo de l\'agence': 'logo', 'Mon compte': 'compte' };
    const ouv = lire();
    Array.from(v.children).forEach((c) => {
      const h = c.querySelector('h3'), id = h && noms[h.textContent]; if (!id || c.id === 'rg-pied') return;
      const nom = h.textContent, o = ouv.indexOf(id) !== -1; h.remove();
      const bt = document.createElement('button'); bt.className = 'section-accueil'; bt.dataset.sr = id; bt.setAttribute('aria-expanded', String(o));
      bt.innerHTML = `<span class="chev">${o ? '▾' : '▸'}</span><b>${esc(nom)}</b>`;
      c.hidden = !o; c.id = 'sr-' + id; v.insertBefore(bt, c);
      bt.addEventListener('click', () => {
        const x = lire(), k = x.indexOf(id), ferme = k !== -1;
        if (ferme) x.splice(k, 1); else x.push(id);
        try { localStorage.setItem(cle, JSON.stringify(x)); } catch (er) { /* tant pis : tout fermé */ }
        c.hidden = ferme; bt.setAttribute('aria-expanded', String(!ferme)); bt.querySelector('.chev').textContent = ferme ? '▸' : '▾';
      });
    });
  })();
  const lire = () => { g.impression = $('#imp').value; g.largeur = Number($('#larg').value); g.accents = $('#acc').checked; g.indicatif = $('#ind').value.replace(/\D/g, ''); document.querySelectorAll('.qrf').forEach((x) => { g['qr_' + x.dataset.f] = x.checked; }); };
  surClic('#ok', (b) => action(b, async () => { lire(); await sauver('reglages'); toast('Réglages enregistrés'); }));
  surClic('#test', () => { lire(); imprimerRecu({ guid: 'test', type: 'ESSAI', date: dateHeureLocale(), recu: 'ESSAI', client: 'Test d\'impression éèàç', montant: 1234, statut: 'VALIDE', code_collecteur: moi().code_collecteur, qr: 'AGN|ESSAI|1234' }); });
  if (estRole('ADMIN')) {
    let neuf = null;
    const sauverLogos = async (corps) => {
      const r = await apiOk('identite_agence_enregistrer', corps);
      D().agence.logos = r.logos; await sauver('donnees'); majLogoEntete(); toast('Enregistré'); aller('reglages', {}, true);
    };
    $('#lg-f').addEventListener('change', async () => {
      const f = $('#lg-f').files[0]; if (!f) return;
      try { neuf = await redimLogo(f); $('#lg-ap').src = neuf; $('#lg-ok').disabled = false; } catch (e) { neuf = null; $('#lg-ok').disabled = true; toast(e.message, 5000); }
    });
    surClic('#lg-ok', (b) => action(b, () => sauverLogos({ logo: neuf })));
    surClic('#lg-rev', (b) => action(b, () => { if (!confirm('Revenir au logo du groupe ?')) return; return sauverLogos({ logo: '' }); }));
    surClic('#lg-fm', (b) => action(b, () => sauverLogos({ logo_formats: Array.from(document.querySelectorAll('.lgf')).filter((x) => x.checked).map((x) => x.dataset.f) })));
  }
  surClic('[data-th]', (b) => action(b, async () => {
    const c = b.dataset.th; S.session.utilisateur.theme = c === 'VERT' ? '' : c; await sauver('session'); appliquerTheme(c);
    try { await apiOk('theme_enregistrer', { theme: c }); toast('Couleur enregistrée'); } catch (e) { toast('Hors ligne : couleur gardée sur ce téléphone seulement'); }
    aller('reglages', {}, true);
  }));
  brancherOeil();
  surClic('#mdp', (b) => action(b, async () => { await apiOk('mot_de_passe', { ancien: $('#a').value, nouveau: nouveauMdpConfirme() }); toast('Mot de passe changé'); $('#a').value = ''; $('#n').value = ''; $('#n2').value = ''; }));
  surClic('#dec', (b) => action(b, quitterAgence));
  pushAfficher();
};

/* ---------------- Démarrage ---------------- */
/* ---------------- v5.63 : Tontine de groupe (module à part, habilitations TG_*) ---------------- */
const TG_ALERTES = [['RAPPEL', 'Rappel avant le tour'], ['RETARD', 'Retard de paiement'], ['VALIDE', 'Paiement validé'], ['REFUSE', 'Paiement refusé'], ['CAGNOTTE', 'Cagnotte versée']];
const TG_ST = { PREPARATION: 'En préparation', EN_COURS: 'En cours', TERMINEE: 'Terminée' };
const TG_PAIE = { PAYE: 'payé', PARTIEL: 'partiel', RETARD: 'en retard', A_PAYER: 'à payer' };
function tgLien(jeton) {
  const base = location.href.replace(/[#?].*$/, '').replace(/[^/]*$/, '');
  return `${base}tontine.html?a=${encodeURIComponent(S.session.agence_code)}&j=${jeton}`;
}
function tgCarteLien(nom, jeton, pin) {
  const lien = tgLien(jeton);
  return `<div class="carte" id="tglien"><b>Lien de ${esc(nom)}</b><div class="doux">À remettre au membre. Le code PIN de départ ne s'affiche qu'une fois : ${pin ? '<b>' + esc(pin) + '</b>' : 'inchangé'}.</div>
    <input readonly value="${esc(lien)}" onfocus="this.select()"><div class="liste-boutons"><button class="btn" data-tgcop>Copier le lien</button><button class="btn second" data-tgwa>Envoyer par WhatsApp</button></div></div>`;
}
VUES.tg = (p) => {
  const actif = ecranActif();
  titre('Tontines de groupe');
  afficher('<div class="carte"><div class="doux">Chargement…</div></div>');
  if (!enLigneRequis()) return;
  const rendreListe = (r, dr) => {
    afficher(`${dr.TG_CREER ? `<details class="carte"><summary><b>Nouvelle tontine</b></summary>
      <label for="tgn">Nom</label><input id="tgn"><label for="tgm">Montant d'une part (${SYMB})</label><input id="tgm" inputmode="numeric">
      <label for="tgp">Un tour tous les</label><select id="tgp">${r.pas_jours.map((x) => `<option value="${x}">${x} jour(s)</option>`).join('')}</select>
      <label for="tgd">Date du premier tour</label><input id="tgd" type="date" value="${new Date().toISOString().slice(0, 10)}"><button class="btn plein" id="tgc">Créer</button></details>` : ''}
      <button class="btn plein" data-tgtab="1">Tableau de bord</button>
      ${r.tontines.map((t) => `<button class="tuile" data-tg="${t.id}"><b>${esc(t.nom)}</b><span>${TG_ST[t.statut] || t.statut} · ${t.nb_membres} membre(s) · ${t.nb_parts} part(s) · ${fmt(t.montant_part)} ${SYMB}</span></button>`).join('') || '<p class="doux">Aucune tontine de groupe.</p>'}`);
    surClic('[data-tg]', (el) => aller('tg', { id: el.dataset.tg }));
    surClic('[data-tgtab]', () => aller('tgtab', {}));
    if ($('#tgc')) $('#tgc').onclick = (e) => action(e.target, async () => {
      const x = await apiOk('tg_creer', { nom: $('#tgn').value, montant_part: $('#tgm').value, pas_jours: $('#tgp').value, date_debut: $('#tgd').value });
      toast('Tontine créée'); aller('tg', { id: x.tontine.id });
    });
  };
  Promise.all([apiOk('tg_droits'), apiOk('tg_liste').catch((e) => ({ erreur: e.message }))]).then(([dr, r]) => {
    if (!actif()) return;
    if (r.erreur) { afficher(`<div class="alerte">${esc(r.erreur)}</div>`); return; }
    if (p && p.id) return tgDetail(p.id, dr, r, actif);
    rendreListe(r, dr.droits);
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
};
function tgDettesHtml(t, D_) {
  if (!t.dettes || !t.dettes.length) return '';
  return '<h3>Dettes d\'exclusion</h3>' + t.dettes.map((d) => `<div class="carte"><div class="ligne"><b>${esc(d.nom)}</b><span class="badge">${{ OUVERTE: 'à recouvrer', SOLDEE: 'soldée', ABANDONNEE: 'abandonnée' }[d.statut] || d.statut}</span></div>
    <div class="doux">Dette ${fmt(d.montant)} ${SYMB} · recouvré ${fmt(d.recouvre)}${d.abandonne ? ' · abandonné ' + fmt(d.abandonne) : ''} · reste <b>${fmt(d.reste)} ${SYMB}</b> · ${dateFr(d.cree_le)}</div>
    ${d.statut === 'OUVERTE' ? `<div class="liste-boutons">${D_.TG_VERSEMENT ? `<button class="btn" data-tgdr="${d.id}">Enregistrer un recouvrement</button>` : ''}${D_.TG_EXONERER ? `<button class="btn danger" data-tgda="${d.id}">Abandonner le reste</button>` : ''}</div>` : ''}</div>`).join('');
}
function tgAvancesHtml(t, D_) {
  if (!t.avances || !t.avances.length) return '';
  const r = t.avances_resume || {}, ST = { OUVERTE: 'à recouvrer', REMBOURSEE: 'remboursée', EN_DETTE: 'dans la dette', ABANDONNEE: 'abandonnée' };
  return `<h3>Avances de l'agence</h3><div class="carte"><div class="ligne"><span>En cours</span><b>${fmt(r.en_cours_montant)} ${SYMB}</b></div><div class="ligne"><span>Couvertes par une dette</span><b>${fmt(r.en_dette_montant)} ${SYMB}</b></div>
    <div class="ligne"><span>Remboursées</span><b>${fmt(r.remboursees_montant)} ${SYMB}</b></div><div class="ligne"><span>Abandonnées (charge)</span><b>${fmt(r.abandonnees_montant)} ${SYMB}</b></div></div>`
    + t.avances.map((a) => `<div class="carte"><div class="ligne"><b>${esc(a.nom)} · tour ${a.tour}</b><span class="badge">${ST[a.statut] || a.statut}</span></div>
    <div class="doux">Avancé ${fmt(a.montant)} ${SYMB} · remboursé ${fmt(a.rembourse)}${a.abandonne ? ' · abandonné ' + fmt(a.abandonne) : ''} · reste <b>${fmt(a.reste)} ${SYMB}</b> · ${dateFr(a.date)}${a.motif ? ' · ' + esc(a.motif) : ''}</div>
    ${a.statut === 'OUVERTE' && D_.TG_EXONERER ? `<div class="liste-boutons"><button class="btn danger" data-tgav="${a.id}">Abandonner l'avance</button></div>` : ''}</div>`).join('');
}
function tgRecusHtml(t) {
  const bout = (k, i, j) => `<button class="btn second" data-tgrc="${k}|${i}|0" ${j !== undefined ? `data-tgrj="${j}"` : ''}>Reçu</button>${duplicataPermis() ? `<button class="btn second" data-tgrc="${k}|${i}|1" ${j !== undefined ? `data-tgrj="${j}"` : ''}>Duplicata</button>` : ''}`;
  const adm = estRole('ADMIN'), an = (k, id, extra) => adm ? `<button class="btn danger" data-tgan="${k}|${id}${extra ? '|' + extra : ''}">Annuler</button>` : '';
  const mark = (annule, motif) => annule ? ` <span class="badge">annulé${motif ? ' : ' + esc(motif) : ''}</span>` : '';
  const v = (t.versements || []).slice(0, 15).map((x, i) => `<div class="ligne"><span>Tour ${x.tour} · ${esc(x.membre)} <span class="doux">${fmt(x.montant)} ${SYMB} · ${dateFr(x.date)}</span>${mark(x.annule, x.annule_motif)}</span><span>${bout('v', i)}${x.annule ? '' : an('v', x.id)}</span></div>`).join('');
  const c = (t.cagnottes || []).map((x, i) => `<div class="ligne"><span>Cagnotte tour ${x.tour} <span class="doux">${fmt(x.net)} ${SYMB} · ${dateFr(x.date)}</span>${mark(x.annule, x.annule_motif)}</span><span>${bout('c', i)}${x.annule ? '' : an('c', x.id)}</span></div>`).join('');
  const r = (t.dettes || []).map((d, i) => d.recouvrements.map((x, j) => `<div class="ligne"><span>Recouvrement ${esc(d.nom)} <span class="doux">${fmt(x.montant)} ${SYMB} · ${dateFr(x.date)}</span>${mark(x.annule, x.annule_motif)}</span><span>${bout('r', i, j)}${x.annule || d.statut === 'ABANDONNEE' ? '' : an('r', d.id, x.recu)}</span></div>`).join('')).join('');
  const rp = (t.remplacements || []).map((x, i) => `<div class="carte"><div class="ligne"><b>${esc(x.ancien)} → ${x.nouveaux.map((n) => esc(n.nom)).join(' + ')}</b><span class="doux">${dateFr(x.date)}</span></div><div class="doux">${esc(x.motif)}${x.rachat ? ' · rachat noté ' + fmt(x.rachat) + ' ' + SYMB : ''}${x.dette_montant ? ' · dette de l\'ancien ' + fmt(x.dette_montant) + ' ' + SYMB : ''}</div>
    <div class="liste-boutons">${x.recu_frais ? `<button class="btn second" data-tgrp="f|${i}">Reçu des frais (${fmt(x.frais)} ${SYMB})</button>` : ''}${x.recu_remb ? `<button class="btn second" data-tgrp="b|${i}">Reçu du remboursement (${fmt(x.remboursement)} ${SYMB})</button>` : ''}${x.recu_remb && !x.remb_annule ? an('b', x.id) : ''}</div>${x.remb_annule ? `<div class="doux">Remboursement annulé : ${esc(x.remb_annule_motif)}</div>` : ''}</div>`).join('');
  return (v || c || r ? `<h3>Reçus</h3><div class="carte">${v}${c}${r}</div>` : '') + (rp ? `<h3>Remplacements</h3>${rp}` : '');
}
/** Reçu d'une tontine de groupe (versement, cagnotte ou recouvrement) : même impression et même QR vérifiable que les autres reçus. */
function recuTG(t, k, x, dup, j) {
  const a = D().agence || {}, L = [];
  L.push(['c', `!! ${a.message || 'Conservez ce reçu, merci !'} !!`], ['t', a.nom || S.session.agence_nom]);
  if (a.telephone_agence) L.push(['c', a.telephone_agence]);
  if (dup) L.push(['f', 'DUPLICATA']);
  const ann = k === 'r' ? x.recouvrements[j] : (k === 'b' ? { annule: x.remb_annule, annule_motif: x.remb_annule_motif } : x);
  if (ann && ann.annule) L.push(['f', 'ANNULÉ : ' + (ann.annule_motif || '')]);
  L.push(['sep']);
  let rec = x.recu, qr = x.qr, montant = x.montant, titreRecu;
  if (k === 'v') {
    titreRecu = 'TONTINE DE GROUPE : COTISATION';
    L.push(['c', titreRecu], ['l', 'Date', dateFr(x.date)], ['l', 'N° reçu', x.recu], ['l', 'Tontine', t.nom], ['l', 'Tour', String(x.tour)], ['l', 'Membre', x.membre]);
    L.push(['m', 'Montant', fmt(x.montant) + ' ' + SYMB]);
    if (x.penalite) L.push(['l', ' dont pénalité', fmt(x.penalite) + ' ' + SYMB]);
    if (x.moyen !== 'ESPECES') L.push(['l', 'Payé par', x.moyen + (x.reference ? ' réf ' + x.reference : '')]);
  } else if (k === 'c') {
    titreRecu = 'TONTINE DE GROUPE : CAGNOTTE VERSÉE'; montant = x.net;
    L.push(['c', titreRecu], ['l', 'Date', dateFr(x.date)], ['l', 'N° reçu', x.recu], ['l', 'Tontine', t.nom], ['l', 'Tour', String(x.tour)], ['l', 'Cagnotte brute', fmt(x.brut) + ' ' + SYMB]);
    if (x.commission) L.push(['l', 'Commission', fmt(x.commission) + ' ' + SYMB]);
    if (x.avance) L.push(['l', 'Dont avancé par l\'agence', fmt(x.avance) + ' ' + SYMB]);
    x.beneficiaires.forEach((b) => L.push(['l', 'Bénéficiaire ' + b.nom, fmt(b.montant) + ' ' + SYMB]));
    L.push(['m', 'Net versé', fmt(x.net) + ' ' + SYMB]);
  } else if (k === 'f' || k === 'b') {
    rec = k === 'f' ? x.recu_frais : x.recu_remb; qr = k === 'f' ? x.qr_frais : x.qr_remb; montant = k === 'f' ? x.frais : x.remboursement;
    titreRecu = k === 'f' ? 'TONTINE DE GROUPE : FRAIS DE REMPLACEMENT' : 'TONTINE DE GROUPE : REMBOURSEMENT DE L\'ANCIEN MEMBRE';
    L.push(['c', titreRecu], ['l', 'Date', dateFr(x.date)], ['l', 'N° reçu', rec], ['l', 'Tontine', t.nom], ['l', 'Ancien membre', x.ancien], ['l', 'Remplaçant', x.nouveaux.map((n) => n.nom).join(' + ')], ['m', 'Montant', fmt(montant) + ' ' + SYMB]);
    if (k === 'f' && x.moyen !== 'ESPECES') L.push(['l', 'Payé par', x.moyen]);
  } else {
    const r = x.recouvrements[j]; rec = r.recu; qr = r.qr; montant = r.montant; titreRecu = 'TONTINE DE GROUPE : RECOUVREMENT';
    L.push(['c', titreRecu], ['l', 'Date', dateFr(r.date)], ['l', 'N° reçu', r.recu], ['l', 'Tontine', t.nom], ['l', 'Dette de', x.nom], ['m', 'Montant', fmt(r.montant) + ' ' + SYMB], ['l', 'Reste à devoir', fmt(x.reste) + ' ' + SYMB]);
    if (r.moyen !== 'ESPECES') L.push(['l', 'Payé par', r.moyen]);
  }
  L.push(['l', 'Terminal', S.appareil]);
  if (qr) L.push(['qr', qr]);
  L.push(['c', 'Merci de votre confiance']);
  return { guid: 'tg-' + rec, recu: rec, type: 'TG', titre: titreRecu, lignes_libres: L, statut: 'VALIDE', sans_statut: true, qr: qr || '', sans_qr: !qr, duplicata: !!dup, montant };
}
VUES.tgtab = (p) => {
  const actif = ecranActif();
  titre('Tontines de groupe : tableau de bord');
  periodeInit(p);
  afficher(periodeHtml(p) + '<div id="res"><p class="doux">Chargement…</p></div>');
  periodeBrancher(p);
  if (!enLigneRequis()) return;
  apiOk('tg_tableau', { du: p.du, au: p.au }).then((r) => {
    if (!actif()) return;
    const c = (l, v, d) => `<div class="carte"><div class="doux">${l}</div><div class="gros">${v}</div>${d ? `<div class="doux">${d}</div>` : ''}</div>`, m = (x) => fmt(x) + ' ' + SYMB;
    $('#res').innerHTML = `<div class="grille">${c('Tontines en cours', r.general.en_cours, r.general.en_preparation + ' en préparation · ' + r.general.terminees + ' terminée(s)')}${c('Membres actifs', r.general.membres_actifs)}
      ${c('Retards', m(r.periode.retard_montant), r.periode.retard_nb + ' membre(s)')}${c('Cagnottes à verser', m(r.periode.cagnottes_a_verser_net), r.periode.cagnottes_a_verser_nb + ' tour(s)')}</div>
      <h3>Sur la période</h3><div class="carte"><div class="ligne"><span>Cotisations attendues (tours de la période)</span><b>${m(r.periode.attendu)}</b></div>
        <div class="ligne"><span>Cotisations reçues (${r.periode.versements_nb} versement(s))</span><b>${m(r.periode.recu_cotisations)}</b></div>
        <div class="ligne"><span>Cagnottes versées (${r.periode.cagnottes_versees_nb})</span><b>${m(r.periode.cagnottes_versees_net)}</b></div></div>
      <h3>Recettes de l'agence</h3><div class="carte"><div class="ligne"><span>Commission</span><b>${m(r.recettes.commission)}</b></div><div class="ligne"><span>Pénalités de retard</span><b>${m(r.recettes.penalites)}</b></div>
        <div class="ligne"><span>Frais d'inscription</span><b>${m(r.recettes.frais)}</b></div><div class="ligne"><span><b>Total</b></span><b>${m(r.recettes.total)}</b></div></div>
      <h3>Flux de caisse <span class="doux">(pas des recettes)</span></h3><div class="carte"><div class="ligne"><span>Entrées</span><b>${m(r.flux.entrees)}</b></div><div class="ligne"><span>Sorties (cagnottes)</span><b>${m(r.flux.sorties)}</b></div><div class="ligne"><span>Solde du flux</span><b>${m(r.flux.net)}</b></div></div>
      ${r.avances ? `<h3>Avances de l'agence</h3><div class="carte"><div class="ligne"><span>En cours (${r.avances.en_cours_nb})</span><b>${m(r.avances.en_cours_montant)}</b></div><div class="ligne"><span>Couvertes par une dette</span><b>${m(r.avances.en_dette_montant)}</b></div><div class="ligne"><span>Avancé sur la période</span><b>${m(r.avances.avance_periode)}</b></div><div class="ligne"><span>Abandonné sur la période</span><b>${m(r.avances.abandonne_periode)}</b></div></div>` : ''}
      <h3>Dettes d'exclusion</h3><div class="carte"><div class="ligne"><span>À recouvrer (${r.dettes.ouvertes_nb})</span><b>${m(r.dettes.ouvertes_montant)}</b></div><div class="ligne"><span>Recouvré sur la période</span><b>${m(r.dettes.recouvre_periode)}</b></div></div>
      <h3>Par tontine</h3><div class="tableau-large"><table><tr><th>Tontine</th><th class="n">Membres</th><th class="n">Tours servis</th><th class="n">Retards</th><th class="n">À verser</th></tr>
        ${r.tontines.map((t) => `<tr><td class="cliquable" data-tgo="${t.id}">${esc(t.nom)}<div class="doux">${TG_ST[t.statut] || t.statut}</div></td><td class="n">${t.membres}</td><td class="n">${t.tours_servis}/${t.tours}</td><td class="n">${fmt(t.retard_montant)}</td><td class="n">${fmt(t.a_verser_net)}</td></tr>`).join('') || '<tr><td class="doux">Aucune tontine</td></tr>'}</table></div>
      <button class="btn second plein" id="csv">Exporter (Excel / Google Sheets)</button>`;
    surClic('[data-tgo]', (el) => aller('tg', { id: el.dataset.tgo }));
    surClic('#csv', () => telechargerCsv(`tontines_groupe_${r.du}_${r.au}.csv`, [['Tontines de groupe', D().agence.nom || '', 'du ' + dateFr(r.du), 'au ' + dateFr(r.au)], [],
      ['Commission', r.recettes.commission], ['Pénalités', r.recettes.penalites], ['Frais d\'inscription', r.recettes.frais], ['Total recettes', r.recettes.total], [], ['Entrées de caisse', r.flux.entrees], ['Sorties de caisse (cagnottes)', r.flux.sorties], [],
      ['Dettes à recouvrer', r.dettes.ouvertes_montant], [], ['Tontine', 'Statut', 'Membres', 'Tours servis', 'Tours', 'Retards', 'À verser']].concat(r.tontines.map((t) => [t.nom, t.statut, t.membres, t.tours_servis, t.tours, t.retard_montant, t.a_verser_net]))));
  }).catch((e) => { if (actif()) $('#res').innerHTML = `<div class="alerte rouge">${esc(e.message)}</div>`; });
};
function tgDetail(id, dr, liste, actif, lienInfo) {
  const D_ = dr.droits;
  apiOk('tg_detail', { tontine_id: id }).then((r) => {
    if (!actif()) return;
    const t = r.tontine, nom = (mid) => { const m = t.membres.find((x) => x.id === mid); return m ? m.nom : mid; };
    titre(t.nom);
    const act = t.membres.filter((m) => m.statut === 'ACTIF');
    const reglages = D_.TG_CREER ? `<details class="carte"><summary><b>Règles de la tontine</b></summary>
      <label for="rg_nom">Nom</label><input id="rg_nom" value="${esc(t.nom)}">
      <label for="rg_mp">Montant d'une part (${SYMB})</label><input id="rg_mp" inputmode="numeric" value="${t.montant_part}" ${t.statut !== 'PREPARATION' ? 'disabled' : ''}>
      <label for="rg_pas">Un tour tous les</label><select id="rg_pas" ${t.statut !== 'PREPARATION' ? 'disabled' : ''}>${dr.pas_jours.map((x) => `<option value="${x}" ${x === t.pas_jours ? 'selected' : ''}>${x} jour(s)</option>`).join('')}</select>
      <label for="rg_dd">Date du premier tour</label><input id="rg_dd" type="date" value="${t.date_debut}" ${t.statut !== 'PREPARATION' ? 'disabled' : ''}>
      <label><input type="checkbox" id="rg_dim" style="width:auto" ${t.dimanches_exclus ? 'checked' : ''} ${t.statut !== 'PREPARATION' ? 'disabled' : ''}> Exclure les dimanches</label>
      <label for="rg_fi">Frais d'inscription par membre (${SYMB})</label><input id="rg_fi" inputmode="numeric" value="${t.frais_inscription}" ${t.statut !== 'PREPARATION' ? 'disabled' : ''}>
      <label for="rg_co">Commission sur chaque cagnotte (%)</label><input id="rg_co" inputmode="decimal" value="${t.commission_pct}">
      <label for="rg_pt">Pénalité de retard</label><select id="rg_pt"><option value="AUCUNE" ${t.penalite_type === 'AUCUNE' ? 'selected' : ''}>Aucune</option><option value="FIXE" ${t.penalite_type === 'FIXE' ? 'selected' : ''}>Montant fixe</option><option value="POURCENT" ${t.penalite_type === 'POURCENT' ? 'selected' : ''}>Pourcentage du montant en retard</option></select>
      <label for="rg_pv">Valeur de la pénalité (${SYMB} ou %)</label><input id="rg_pv" inputmode="decimal" value="${t.penalite_valeur}">
      <label><input type="checkbox" id="rg_pr" style="width:auto" ${t.penalite_repete ? 'checked' : ''}> Pénalité répétée à chaque tour de retard</label>
      <label for="rg_gr">Délai de grâce (jours)</label><input id="rg_gr" inputmode="numeric" value="${t.grace_jours}">
      <label for="rg_cr">Versement de la cagnotte</label><select id="rg_cr"><option value="TOUS_PAYES" ${t.cagnotte_regle === 'TOUS_PAYES' ? 'selected' : ''}>Quand tous ont payé</option><option value="DATE_TOUR" ${t.cagnotte_regle === 'DATE_TOUR' ? 'selected' : ''}>À la date du tour</option></select>
      <label><input type="checkbox" id="rg_av" style="width:auto" ${t.avance_agence ? 'checked' : ''}> L'agence avance les cotisations manquantes : à la date du tour, la cagnotte est versée en entier et la différence est enregistrée comme avance, à recouvrer sur le membre.</label>
      <label for="rg_vi">Qui voit l'état du tour</label><select id="rg_vi"><option value="TOUS" ${t.visibilite === 'TOUS' ? 'selected' : ''}>Tous les membres</option><option value="RESPONSABLE" ${t.visibilite === 'RESPONSABLE' ? 'selected' : ''}>Le responsable et l'agence seulement</option></select>
      <label><input type="checkbox" id="rg_an" style="width:auto" ${t.anonyme ? 'checked' : ''}> Membres anonymes (numéros, bénéficiaire masqué)</label>
      <label>Alertes WhatsApp / SMS aux membres (si les alertes sont activées par l'agence)</label>${TG_ALERTES.map(([k, l]) => `<label><input type="checkbox" class="rg_al" value="${k}" style="width:auto" ${t.alertes.includes(k) ? 'checked' : ''}> ${l}</label>`).join('')}
      <label for="rg_dp">Départs permis (REMPLACEMENT, EXCLUSION, DEPART)</label><input id="rg_dp" value="${esc(t.depart_permis.join(','))}">
      <label for="rm_re">Remplacement : règlement entre l'ancien et le remplaçant</label><select id="rm_re"><option value="AUCUN" ${t.remp.reglement === 'AUCUN' ? 'selected' : ''}>Aucun (rien dans l'application)</option><option value="RACHAT" ${t.remp.reglement === 'RACHAT' ? 'selected' : ''}>Rachat noté pour mémoire</option><option value="REMBOURSEMENT" ${t.remp.reglement === 'REMBOURSEMENT' ? 'selected' : ''}>L'agence rembourse l'ancien</option></select>
      <label for="rm_ap">Remplacement : ancien qui a déjà reçu sa cagnotte</label><select id="rm_ap"><option value="REFUSE" ${t.remp.apres_cagnotte === 'REFUSE' ? 'selected' : ''}>Refusé (départ ou exclusion)</option><option value="AUTORISE" ${t.remp.apres_cagnotte === 'AUTORISE' ? 'selected' : ''}>Autorisé, avec dette de l'ancien</option></select>
      <label for="rm_pe">Remplacement : pénalités de retard déjà dues</label><select id="rm_pe"><option value="REPRISE" ${t.remp.penalites === 'REPRISE' ? 'selected' : ''}>Reprises par le remplaçant</option><option value="EFFACE" ${t.remp.penalites === 'EFFACE' ? 'selected' : ''}>Effacées par l'agence</option><option value="ANCIEN" ${t.remp.penalites === 'ANCIEN' ? 'selected' : ''}>Dette de l'ancien membre</option></select>
      <label for="rm_ft">Remplacement : frais</label><select id="rm_ft"><option value="AUCUN" ${t.remp.frais_type === 'AUCUN' ? 'selected' : ''}>Aucun</option><option value="FIXE" ${t.remp.frais_type === 'FIXE' ? 'selected' : ''}>Montant fixe</option><option value="POURCENT" ${t.remp.frais_type === 'POURCENT' ? 'selected' : ''}>% d'une part</option></select>
      <label for="rm_fv">Valeur des frais (${SYMB} fixe, ou % d'une part)</label><input id="rm_fv" inputmode="decimal" value="${t.remp.frais_valeur}">
      <label for="rm_sc">Remplacement : part scindée ou cumulée</label><select id="rm_sc"><option value="OUI" ${t.remp.scission === 'OUI' ? 'selected' : ''}>Permise</option><option value="NON" ${t.remp.scission === 'NON' ? 'selected' : ''}>Interdite</option></select>
      <label for="rm_nu">Remplacement : numéro d'anonymat</label><select id="rm_nu"><option value="GARDE" ${t.remp.numero === 'GARDE' ? 'selected' : ''}>Le remplaçant garde le numéro</option><option value="NOUVEAU" ${t.remp.numero === 'NOUVEAU' ? 'selected' : ''}>Nouveau numéro</option></select>
      <button class="btn plein" id="rgok">Enregistrer les règles</button></details>` : '';
    const membres = `<h3>Membres (${act.length})</h3>` + t.membres.filter((m) => m.statut !== 'RETIRE').map((m) => `<div class="carte"><div class="ligne"><b>${esc(m.nom)}</b><span class="badge">${m.statut === 'ACTIF' ? (m.part_pct === 100 ? '1 part' : m.part_pct + ' %') : m.statut.toLowerCase()}</span></div>
      <div class="doux">${esc(m.telephone || '')}${m.rang ? ' · rang souhaité ' + m.rang : ''}${t.resp_membre === m.id ? ' · <b>responsable</b>' : ''}</div>
      <div class="liste-boutons">${m.statut === 'ACTIF' && D_.TG_MEMBRES ? `<button class="btn second" data-tgl="${m.id}">Lien et code</button>` : ''}
      ${m.statut === 'ACTIF' && t.statut === 'PREPARATION' && D_.TG_MEMBRES ? `<button class="btn danger" data-tgret="${m.id}">Retirer</button>` : ''}
      ${m.statut === 'ACTIF' && t.statut === 'EN_COURS' && D_.TG_MEMBRES ? `<button class="btn second" data-tgrem="${m.id}">Remplacer</button><button class="btn danger" data-tgex="${m.id}">Exclure</button>` : ''}
      ${m.statut === 'PARTI' && D_.TG_MEMBRES && !t.dettes.some((d) => d.membre_id === m.id) ? `<button class="btn second" data-tgcd="${m.id}">Calculer la dette</button>` : ''}
      ${m.statut === 'ACTIF' && D_.TG_RESPONSABLE && t.resp_membre !== m.id ? `<button class="btn second" data-tgresp="${m.id}">Désigner responsable</button>` : ''}</div></div>`).join('')
      + (t.statut === 'PREPARATION' && D_.TG_MEMBRES ? `<details class="carte"><summary><b>Ajouter un membre</b></summary><label for="am_n">Nom</label><input id="am_n"><label for="am_t">Téléphone</label><input id="am_t" inputmode="tel">
        <label for="am_p">Part en % (100 = une part, 50 = une demi-part, 200 = deux parts)</label><input id="am_p" inputmode="decimal" value="100"><label for="am_r">Rang souhaité (facultatif)</label><input id="am_r" inputmode="numeric"><button class="btn plein" id="amok">Ajouter</button></details>` : '');
    let ordre = '';
    if (t.statut === 'PREPARATION' && D_.TG_ORDRE) {
      const o = t.ordre_propose;
      const nomU = (uid) => { const u = o.unites.find((x) => x.uid === uid); return u.parts.map((s) => nom(s.membre_id) + (s.pct < 100 ? ' (' + s.pct + ' %)' : '')).join(' + '); };
      ordre = `<h3>Ordre des bénéficiaires</h3><div class="carte"><div class="doux">Les rangs choisis sont gardés ; en cas de conflit, un tirage au sort départage, puis l'agence arbitre.</div>
        <button class="btn" id="ordc">${o ? 'Recalculer l\'ordre' : 'Calculer l\'ordre'}</button>
        ${o ? `${o.conflits.length ? `<div class="alerte">${o.conflits.length} conflit(s) tiré(s) au sort : ${o.conflits.map((c) => 'rang ' + c.rang).join(', ')}.</div>` : ''}
        ${o.ordre.map((x, i) => `<div class="ligne"><span>${i + 1}. ${esc(nomU(x.uid))} <span class="doux">(${x.origine === 'CHOIX' ? 'choisi' : x.origine === 'TIRAGE' ? 'tirage' : 'agence'})</span></span><span><button class="btn second" data-ordh="${i}" ${i === 0 ? 'disabled' : ''}>↑</button><button class="btn second" data-ordb="${i}" ${i === o.ordre.length - 1 ? 'disabled' : ''}>↓</button></span></div>`).join('')}
        <label for="ordm">Motif (consensus des membres ou décision de l'agence)</label><input id="ordm" value="${esc(t.ordre_statut === 'VALIDE' ? '' : '')}">
        <button class="btn" id="ordf">Enregistrer cet ordre</button><button class="btn plein" id="ordd">Démarrer la tontine</button>` : ''}</div>`;
    }
    const resp = D_.TG_RESPONSABLE ? `<div class="carte"><label><input type="checkbox" id="respe" style="width:auto" ${t.resp_enregistre ? 'checked' : ''}> Le responsable peut enregistrer un versement en espèces (à valider par l'agence)</label><button class="btn second" id="respok">Enregistrer</button></div>` : '';
    const valider = t.versements_a_valider.length ? `<h3>Versements à valider</h3>${t.versements_a_valider.map((v) => `<div class="carte"><div class="ligne"><b>${esc(nom(v.membre_id))}</b><span>${fmt(v.montant)} ${SYMB}</span></div>
      <div class="doux">${esc(v.moyen)}${v.reference ? ' · réf. ' + esc(v.reference) : ''} · ${v.source === 'AGENCE' ? 'agence' : v.source.toLowerCase()} · ${dateFr(v.date)}${v.penalite ? ' · dont pénalité ' + fmt(v.penalite) : ''}</div>
      ${D_.TG_VERSEMENT ? `<div class="liste-boutons"><button class="btn" data-tgv="${v.id}">Valider</button><button class="btn danger" data-tgvr="${v.id}">Rejeter</button></div>` : ''}</div>`).join('')}` : '';
    const tours = t.tours.length ? `<h3>Tours</h3>` + t.tours.map((x) => `<div class="carte"><div class="ligne"><b>Tour ${x.numero} · ${dateFr(x.date_prevue)}</b><span class="badge">${x.statut === 'SERVI' ? 'cagnotte versée' : x.complet ? 'complet' : fmt(x.paye) + ' / ' + fmt(x.attendu)}</span></div>
      <div class="doux">Bénéficiaire : ${x.beneficiaires.map((b) => esc(nom(b.membre_id)) + (b.pct < 100 ? ' (' + b.pct + ' %)' : '')).join(' + ')} · cagnotte nette ${fmt(x.cagnotte.net)} ${SYMB}</div>
      ${x.statut === 'SERVI' ? '' : x.lignes.map((l) => `<div class="ligne"><span>${esc(nom(l.membre_id))} <span class="doux">${TG_PAIE[l.statut]}${l.penalite_estimee ? ' · pénalité ' + fmt(l.penalite_estimee) : ''}</span></span><span>${fmt(l.restant)} ${SYMB}${l.restant > 0 && D_.TG_VERSEMENT ? ` <button class="btn second" data-tgpay="${x.id}|${l.membre_id}">Payer</button>` : ''}${l.penalite_estimee && D_.TG_EXONERER ? ` <button class="btn second" data-tgexo="${x.id}|${l.membre_id}">Exonérer</button>` : ''}</span></div>`).join('')}
      ${x.statut !== 'SERVI' && D_.TG_CAGNOTTE ? `<button class="btn plein" data-tgcag="${x.id}">Verser la cagnotte (${fmt(x.cagnotte.net)} ${SYMB})</button>` : ''}</div>`).join('') : '';
    afficher(`<div class="carte"><div class="ligne"><b>${TG_ST[t.statut]}</b><span>${t.nb_parts} part(s) · ${t.nb_tours || t.nb_parts} tour(s)</span></div>
      <div class="doux">${fmt(t.montant_part)} ${SYMB} par part, un tour tous les ${t.pas_jours} jour(s), premier tour le ${dateFr(t.date_debut)}</div></div>
      ${lienInfo ? tgCarteLien(lienInfo.nom, lienInfo.jeton, lienInfo.pin) : ''}${reglages}${valider}${tours}${ordre}${membres}${resp}${tgAvancesHtml(t, D_)}${tgDettesHtml(t, D_)}${tgRecusHtml(t)}`);
    const recharger = (info) => { if (info) tgDetail(id, dr, liste, actif, info); else tgDetail(id, dr, liste, actif); };
    const post = (btn, act, data, msg, info) => action(btn, async () => { const x = await apiOk(act, Object.assign({ tontine_id: id }, data)); if (msg) toast(msg); recharger(info ? info(x) : null); });
    if ($('#tglien')) { const lien = $('#tglien input').value; $('[data-tgcop]').onclick = () => { navigator.clipboard && navigator.clipboard.writeText(lien); toast('Lien copié'); }; $('[data-tgwa]').onclick = () => window.open('https://wa.me/?text=' + encodeURIComponent('Votre lien tontine : ' + lien), '_blank'); }
    if ($('#rgok')) $('#rgok').onclick = (e) => post(e.target, 'tg_modifier', { nom: $('#rg_nom').value, montant_part: $('#rg_mp').value, pas_jours: $('#rg_pas').value, date_debut: $('#rg_dd').value, dimanches_exclus: $('#rg_dim').checked ? 'OUI' : 'NON', frais_inscription: $('#rg_fi').value,
      commission_pct: $('#rg_co').value, penalite_type: $('#rg_pt').value, penalite_valeur: $('#rg_pv').value, penalite_repete: $('#rg_pr').checked ? 'OUI' : 'NON', grace_jours: $('#rg_gr').value, cagnotte_regle: $('#rg_cr').value, visibilite: $('#rg_vi').value, anonyme: $('#rg_an').checked ? 'OUI' : 'NON', depart_permis: $('#rg_dp').value, avance_agence: $('#rg_av').checked ? 'OUI' : 'NON', remp_reglement: $('#rm_re').value, remp_apres_cagnotte: $('#rm_ap').value, remp_penalites: $('#rm_pe').value, remp_frais_type: $('#rm_ft').value, remp_frais_valeur: $('#rm_fv').value, remp_scission: $('#rm_sc').value, remp_numero: $('#rm_nu').value, alertes: Array.from(document.querySelectorAll('.rg_al:checked')).map((x) => x.value).join(',') }, 'Règles enregistrées');
    if ($('#amok')) $('#amok').onclick = (e) => post(e.target, 'tg_membre_ajouter', { nom: $('#am_n').value, telephone: $('#am_t').value, part_pct: $('#am_p').value, rang: $('#am_r').value }, 'Membre ajouté', (x) => ({ nom: $('#am_n').value, jeton: x.jeton, pin: x.pin }));
    surClic('[data-tgl]', (el) => action(el, async () => { const x = await apiOk('tg_membre_lien', { membre_id: el.dataset.tgl, renouveler: !!confirm('Créer un nouveau lien et un nouveau code PIN de départ pour ce membre ?\n\nOK = nouveau lien (l\'ancien cesse de marcher)\nAnnuler = revoir le lien actuel') }); recharger({ nom: nom(el.dataset.tgl), jeton: x.jeton, pin: x.pin }); }));
    surClic('[data-tgret]', (el) => { if (confirm('Retirer ce membre de la tontine ?')) post(el, 'tg_membre_retirer', { membre_id: el.dataset.tgret }, 'Membre retiré'); });
    surClic('[data-tgex]', (el) => { const motif = (prompt('Motif (obligatoire) :') || '').trim(); if (!motif) return; const type = confirm('OK = exclusion\nAnnuler = départ après avoir reçu la cagnotte') ? 'EXCLUSION' : 'DEPART';
      if (type === 'EXCLUSION') return post(el, 'tg_membre_exclure', { membre_id: el.dataset.tgex, type, motif }, 'Enregistré');
      action(el, async () => { const a = await apiOk('tg_dette_apercu', { membre_id: el.dataset.tgex }); if (a.montant > 0 && !confirm(`Ce départ crée une dette de ${fmt(a.montant)} ${SYMB} (parts non payées des tours restants). Confirmer le départ ?`)) return;
        await apiOk('tg_membre_exclure', { tontine_id: id, membre_id: el.dataset.tgex, type, motif, confirme_dette: a.montant > 0 ? 'OUI' : '' }); toast('Enregistré'); recharger(); }); });
    surClic('[data-tgcd]', (el) => action(el, async () => { const a = await apiOk('tg_dette_apercu', { membre_id: el.dataset.tgcd }); if (!(a.montant > 0)) { toast('Ce membre ne doit rien'); return; }
      if (!confirm(`Créer une dette de ${fmt(a.montant)} ${SYMB} pour ce membre parti ?`)) return; await apiOk('tg_dette_calculer', { membre_id: el.dataset.tgcd, confirme_dette: 'OUI' }); toast('Dette créée'); recharger(); }));
    surClic('[data-tgrem]', (el) => action(el, async () => {
      const a = await apiOk('tg_remplacement_apercu', { membre_id: el.dataset.tgrem });
      if (a.refuse) { toast(a.refuse); return; }
      const R = a.remp, MM = D().agence.mobile_money_actif ? (D().agence.mobile_money_operateurs || []) : [];
      const old = $('#rpf'); if (old) old.remove();
      const f = document.createElement('div'); f.className = 'carte'; f.id = 'rpf';
      f.innerHTML = `<h3>Remplacer ${esc(nom(el.dataset.tgrem))} (${a.part_pct} %)</h3><label for="rp_mo">Motif (obligatoire)</label><input id="rp_mo">
        <label for="rp_ex">Remplaçant</label><select id="rp_ex"><option value="">Nouvelle personne (une ou plusieurs)</option>${R.scission === 'OUI' ? a.membres.map((x) => `<option value="${x.id}">Membre existant : ${esc(x.nom)} (cumule la part)</option>`).join('') : ''}</select>
        <div id="rp_nv"></div>${R.scission === 'OUI' ? '<button class="btn second" id="rp_plus" type="button">Ajouter un remplaçant (part scindée)</button>' : ''}
        ${R.reglement === 'RACHAT' ? `<label for="rp_ra">Rachat noté, pour mémoire (${SYMB})</label><input id="rp_ra" inputmode="numeric">` : ''}
        ${R.reglement === 'REMBOURSEMENT' ? `<label for="rp_rb">Remboursement de l'ancien (${SYMB}, au plus ${fmt(a.verse)})</label><input id="rp_rb" inputmode="numeric">` : ''}
        ${a.frais > 0 ? `<div class="ligne"><span>Frais de remplacement à encaisser</span><b>${fmt(a.frais)} ${SYMB}</b></div><label for="rp_my">Payé avec</label><select id="rp_my"><option value="ESPECES">Espèces</option>${MM.map((o) => `<option>${esc(o)}</option>`).join('')}</select><label for="rp_rf">Référence</label><input id="rp_rf">` : ''}
        ${a.dette > 0 ? `<div class="alerte">Dette de l'ancien membre : ${fmt(a.dette)} ${SYMB}</div>` : ''}
        <button class="btn plein" id="rp_ok">Confirmer le remplacement</button>`;
      el.closest('.carte').after(f);
      const ajout = () => { const d = document.createElement('div'); d.className = 'rp_l'; d.innerHTML = `<input class="rp_n" placeholder="Nom" aria-label="Nom du remplaçant"><input class="rp_t" placeholder="Téléphone" aria-label="Téléphone" inputmode="tel"><input class="rp_p" placeholder="Part en %" aria-label="Part reprise en %" inputmode="decimal" value="${Array.from(document.querySelectorAll('.rp_l')).length ? '' : a.part_pct}">`; $('#rp_nv').appendChild(d); };
      ajout(); if ($('#rp_plus')) $('#rp_plus').onclick = ajout;
      $('#rp_ex').onchange = () => { $('#rp_nv').style.display = $('#rp_ex').value ? 'none' : ''; if ($('#rp_plus')) $('#rp_plus').style.display = $('#rp_ex').value ? 'none' : ''; };
      $('#rp_ok').onclick = (e) => action(e.target, async () => {
        const d = { membre_id: el.dataset.tgrem, motif: $('#rp_mo').value, guid: uuid(), confirme_dette: '' };
        if ($('#rp_ex').value) d.membre_existant_id = $('#rp_ex').value; else d.remplacants = Array.from(document.querySelectorAll('.rp_l')).map((l) => ({ nom: l.querySelector('.rp_n').value, telephone: l.querySelector('.rp_t').value, part_pct: l.querySelector('.rp_p').value }));
        if ($('#rp_ra')) d.rachat = $('#rp_ra').value; if ($('#rp_rb')) d.remboursement = $('#rp_rb').value; if ($('#rp_my')) { d.moyen = $('#rp_my').value; d.reference = $('#rp_rf').value; }
        if (a.dette > 0) { if (!confirm(`Ce remplacement crée une dette de ${fmt(a.dette)} ${SYMB} pour l'ancien membre. Confirmer ?`)) return; d.confirme_dette = 'OUI'; }
        const x = await apiOk('tg_membre_remplacer', d); toast('Membre remplacé'); const r0 = (x.remplacants || [])[0]; recharger(r0 ? { nom: r0.nom, jeton: r0.jeton, pin: r0.pin } : null); });
    }));
    surClic('[data-tgresp]', (el) => post(el, 'tg_responsable', { membre_id: el.dataset.tgresp }, 'Responsable désigné'));
    if ($('#respok')) $('#respok').onclick = (e) => post(e.target, 'tg_responsable', { resp_enregistre: $('#respe').checked ? 'OUI' : 'NON' }, 'Enregistré');
    if ($('#ordc')) $('#ordc').onclick = (e) => post(e.target, 'tg_ordre_calculer', {}, 'Ordre calculé');
    const ordreUids = () => t.ordre_propose.ordre.map((x) => x.uid);
    const deplacer = (i, d) => { const l = ordreUids(); const m = l.splice(i, 1)[0]; l.splice(i + d, 0, m); return l; };
    surClic('[data-ordh]', (el) => { const motif = (prompt('Motif du changement (consensus ou décision de l\'agence) :') || '').trim(); if (motif) post(el, 'tg_ordre_fixer', { ordre: deplacer(Number(el.dataset.ordh), -1), motif }); });
    surClic('[data-ordb]', (el) => { const motif = (prompt('Motif du changement (consensus ou décision de l\'agence) :') || '').trim(); if (motif) post(el, 'tg_ordre_fixer', { ordre: deplacer(Number(el.dataset.ordb), 1), motif }); });
    if ($('#ordf')) $('#ordf').onclick = (e) => post(e.target, 'tg_ordre_fixer', { ordre: ordreUids(), motif: $('#ordm').value }, 'Ordre enregistré');
    if ($('#ordd')) $('#ordd').onclick = (e) => { if (confirm('Démarrer la tontine avec cet ordre ? Les parts et les dates ne se modifieront plus.')) post(e.target, 'tg_demarrer', {}, 'Tontine démarrée'); };
    surClic('[data-tgpay]', (el) => { const [tid, mid] = el.dataset.tgpay.split('|'); const l = t.tours.find((x) => x.id === tid).lignes.find((x) => x.membre_id === mid);
      const part = prompt(`Montant payé par ${nom(mid)} (reste ${fmt(l.restant)} ${SYMB}${l.penalite_estimee ? ', pénalité en plus' : ''}) :`, l.restant); if (part === null) return;
      const moyen = (prompt('Moyen : ESPECES, ou un opérateur mobile (' + 'WAVE, MTN, MOOV, CELTIIS' + ')', 'ESPECES') || 'ESPECES').toUpperCase(), reference = moyen === 'ESPECES' ? '' : (prompt('Référence du paiement :') || '');
      post(el, 'tg_versement', { guid: uuid(), tour_id: tid, membre_id: mid, part, moyen, reference }, 'Versement enregistré'); });
    surClic('[data-tgexo]', (el) => { const [tid, mid] = el.dataset.tgexo.split('|'); const motif = (prompt('Motif de l\'exonération (obligatoire) :') || '').trim(); if (motif) post(el, 'tg_penalite_exonerer', { tour_id: tid, membre_id: mid, motif }, 'Pénalité exonérée'); });
    surClic('[data-tgdr]', (el) => { const d = t.dettes.find((x) => x.id === el.dataset.tgdr); const mt = prompt(`Montant recouvré (reste ${fmt(d.reste)} ${SYMB}) :`, d.reste); if (mt === null) return;
      const moyen = (prompt('Moyen : ESPECES, ou un opérateur mobile', 'ESPECES') || 'ESPECES').toUpperCase(), reference = moyen === 'ESPECES' ? '' : (prompt('Référence du paiement :') || '');
      action(el, async () => { await apiOk('tg_dette_recouvrer', { id: d.id, guid: uuid(), montant: mt, moyen, reference }); toast('Recouvrement enregistré'); recharger(); }); });
    surClic('[data-tgav]', (el) => { const motif = (prompt('Motif de l\'abandon de l\'avance (obligatoire) :') || '').trim(); if (motif && confirm('Abandonner cette avance ? Une charge sera enregistrée.')) action(el, async () => { await apiOk('tg_avance_abandonner', { id: el.dataset.tgav, motif }); toast('Avance abandonnée'); recharger(); }); });
    surClic('[data-tgda]', (el) => { const motif = (prompt('Motif de l\'abandon de la dette (obligatoire) :') || '').trim(); if (motif && confirm('Abandonner le reste de cette dette ? Une charge sera enregistrée.')) action(el, async () => { await apiOk('tg_dette_abandonner', { id: el.dataset.tgda, motif }); toast('Dette abandonnée'); recharger(); }); });
    surClic('[data-tgrp]', (el) => { const [k, i] = el.dataset.tgrp.split('|'); imprimerRecu(recuTG(t, k, t.remplacements[Number(i)], false, -1)); });
    surClic('[data-tgrc]', (el) => { const [k, i, dup] = el.dataset.tgrc.split('|'); imprimerRecu(recuTG(t, k, t[k === 'v' ? 'versements' : k === 'c' ? 'cagnottes' : 'dettes'][Number(i)], dup === '1', k === 'r' ? Number(el.dataset.tgrj) : -1)); });
    surClic('[data-tgv]', (el) => post(el, 'tg_versement_valider', { id: el.dataset.tgv }, 'Versement validé'));
    surClic('[data-tgvr]', (el) => { const motif = (prompt('Motif du rejet (obligatoire, visible par le membre) :') || '').trim(); if (motif) post(el, 'tg_versement_valider', { id: el.dataset.tgvr, rejeter: true, motif }, 'Versement rejeté'); });
    surClic('[data-tgan]', (el) => {
      const [k, id, extra] = el.dataset.tgan.split('|'), nom = { v: 'ce versement', c: 'cette cagnotte', r: 'ce recouvrement', b: 'ce remboursement' }[k];
      const motif = (prompt('Motif de l\'annulation (obligatoire) :') || '').trim(); if (!motif || !confirm('Annuler ' + nom + ' ? La caisse sera corrigée par une écriture inverse.')) return;
      const act = { v: 'tg_versement_annuler', c: 'tg_cagnotte_annuler', r: 'tg_recouvrement_annuler', b: 'tg_remboursement_annuler' }[k];
      action(el, async () => { await apiOk(act, { id, guid: uuid(), motif, recu: extra }); toast('Annulé'); recharger(); }); });
    surClic('[data-tgcag]', (el) => { if (confirm('Verser la cagnotte du tour ? L\'argent sort de votre caisse.')) post(el, 'tg_cagnotte_verser', { guid: uuid(), tour_id: el.dataset.tgcag }, 'Cagnotte versée'); });
  }).catch((e) => { if (actif()) afficher(`<div class="alerte rouge">${esc(e.message)}</div>`); });
}

/* v5.76 : fin de session et inactivité, lues sur le téléphone (même hors ligne). L'horloge du téléphone décide ; le serveur refuse de toute façon une session expirée. */
let derniereAction = Date.now();
function noterAction() { derniereAction = Date.now(); }
async function fermerSessionsLocales(message) {
  const ag = S.session && S.session.token ? S.session : null;
  if (ag && navigator.onLine) { try { await Promise.race([api('deconnexion'), new Promise((_, ko) => setTimeout(ko, 3000))]); } catch (e) { /* hors ligne ou lent : on se déconnecte quand même */ } }
  if (S.session) { S.session.token = ''; await sauver('session'); }
  if (S.maitre) { S.maitre = null; await sauver('maitre'); }
  S.pile = []; aller('connexion', { message });
}
async function surveillerSessions() {
  const now = Date.now(), ag = S.session && S.session.token ? S.session : null, mt = S.maitre && S.maitre.token ? S.maitre : null;
  if (!ag && !mt) return false;
  const fini = (x) => x && Number(x.fin_ms) > 0 && now >= Number(x.fin_ms);
  if (fini(ag) || fini(mt)) { await fermerSessionsLocales('Session expirée : reconnectez-vous (avec du réseau). Vos opérations en attente sont gardées.'); return true; }
  const lim = (x) => (x && Number(x.inactivite_min) > 0 ? Number(x.inactivite_min) : 0);
  const min = [lim(ag), lim(mt)].filter(Boolean).sort((a, b) => a - b)[0];
  if (min && now - derniereAction > min * 60000) return await fermerSessionsLocales(`Déconnecté après ${min} minutes sans activité. Vos opérations en attente sont gardées.`), true;
  return false;
}

async function demarrer() {
  await DB.ouvrir();
  await charger();
  if (!S.appareil) { S.appareil = 'T-' + uuid().slice(0, 6).toUpperCase(); await sauver('appareil'); }
  $('#retour').addEventListener('click', retour);
  $('#titre').addEventListener('click', () => { if (S.session && S.session.token) { S.pile = []; aller('accueil'); } });
  $('#etat-reseau').addEventListener('click', () => synchroniser(false));
  window.addEventListener('online', () => { majEtat(); synchroniser(true); });
  window.addEventListener('offline', majEtat);
  setInterval(() => { if (mesEnAttente().length) synchroniser(true); }, 60000);
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
  ['pointerdown', 'keydown', 'touchstart', 'scroll'].forEach((e) => window.addEventListener(e, noterAction, { passive: true, capture: true }));
  setInterval(() => surveillerSessions().catch(() => {}), 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) surveillerSessions().catch(() => {}); });
  if (await surveillerSessions()) return;   // session déjà finie à l'ouverture : on part sur l'écran de connexion
  if (S.session && S.session.token) { aller('accueil'); synchroniser(true); }
  else if (S.maitre && S.maitre.token) aller('maitre');
  else aller('connexion', {});
}
demarrer().catch((e) => { document.body.innerHTML = `<p style="padding:20px">Impossible de démarrer : ${esc(e.message)}</p>`; });
