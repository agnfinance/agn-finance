/* AGN FINANCE Web — règles de calcul partagées
 * Ce fichier est utilisé tel quel :
 *  - par le serveur Google Apps Script (copié sous le nom Calcul.gs),
 *  - par l'application sur le téléphone (calcul.js),
 *  - par les tests (Node).
 * Toutes les dates sont des chaînes « AAAA-MM-JJ ». Tous les montants sont des entiers (FCFA).
 */

var AGN_CALCUL_VERSION = '1.4.0';

/* ---------- Dates ---------- */

function agnDate(s) {
  // 'AAAA-MM-JJ' -> Date à midi UTC (évite les décalages de fuseau)
  var p = String(s).slice(0, 10).split('-');
  return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2], 12));
}

function agnIso(d) {
  return d.toISOString().slice(0, 10);
}

/**
 * Blocage croissant d'un compte (v4.5). echecs = échecs de connexion depuis la dernière réussite.
 * Un blocage commence à chaque série complète d'essais : série 1 → 1er délai, série 2 → 2e délai… le dernier délai se répète.
 * Exemple : essaisMax 5, délais 1,5,15,60 : 5e échec → 1 min ; 10e → 5 min ; 15e → 15 min ; 20e et suivants → 60 min.
 * Renvoie le nombre de minutes de blocage (0 = pas de blocage à cet échec). delais : liste de nombres ou texte « 1,5,15,60 ».
 */
function agnDelaiBlocage(echecs, essaisMax, delais) {
  var liste = (Array.isArray(delais) ? delais : String(delais === undefined || delais === null ? '' : delais).split(/[,;\s]+/))
    .map(Number).filter(function (x) { return isFinite(x) && x > 0; });
  if (!liste.length) liste = [1, 5, 15, 60];
  var max = Math.max(1, Math.floor(Number(essaisMax)) || 5), n = Math.floor(Number(echecs)) || 0;
  if (n < max || n % max !== 0) return 0;
  return liste[Math.min(n / max, liste.length) - 1];
}

/**
 * Heure dans la plage de nuit ? (v4.6) debut inclus, fin exclue, la plage peut passer minuit.
 * Exemple : 22 → 8 : 23 h et 3 h sont la nuit, 8 h et 21 h non. debut = fin : jamais de nuit.
 */
function agnEstNuit(heure, debut, fin) {
  var h = Math.floor(Number(heure)), d = Math.floor(Number(debut)), f = Math.floor(Number(fin));
  if (!isFinite(h) || !isFinite(d) || !isFinite(f) || d === f) return false;
  return d < f ? (h >= d && h < f) : (h >= d || h < f);
}

function agnAjouterJours(s, n) {
  var d = agnDate(s);
  d.setUTCDate(d.getUTCDate() + n);
  return agnIso(d);
}

function agnListe(v) {
  // "0, 6" ou [0,6] ou "" -> tableau de chaînes nettoyées
  if (v === null || v === undefined || v === '') return [];
  if (Object.prototype.toString.call(v) === '[object Array]') return v.map(String);
  return String(v).split(/[,;\s]+/).filter(function (x) { return x !== ''; });
}


/**
 * Contrôle et normalisation d'un numéro de téléphone.
 * o = { pays: '229', longueur: 10, prefixe: '01' } ; longueur = chiffres du numéro national, préfixe compris.
 * Accepte espaces, points, tirets, « + », « 00 » et l'indicatif du pays. Un numéro auquel il ne manque que le préfixe
 * (ex. 8 chiffres au Bénin) est complété : corrige = true. Résultat : { ok, vide, numero, corrige, erreur }.
 */
function agnTelephone(valeur, o) {
  o = o || {};
  var pays = String(o.pays === undefined || o.pays === null ? '229' : o.pays).replace(/\D/g, '');
  var longueur = Math.floor(Number(o.longueur)) || 10;
  var prefs = String(o.prefixe === undefined || o.prefixe === null ? '01' : o.prefixe).split(',').map(function (x) { return x.replace(/\D/g, ''); }).filter(function (x) { return x; });   // plusieurs préfixes possibles (v5.55)
  var prefixe = prefs.length === 1 ? prefs[0] : '';   // complété automatiquement seulement s'il n'y en a qu'un
  var brut = String(valeur === undefined || valeur === null ? '' : valeur).trim();
  if (!brut) return { ok: true, vide: true, numero: '', corrige: false, erreur: '' };
  if (/[^\d\s.\-+()\/]/.test(brut)) return { ok: false, vide: false, numero: brut, corrige: false, erreur: 'Le numéro ne doit contenir que des chiffres' };
  var d = brut.replace(/\D/g, '');
  var sans = longueur - prefixe.length;
  var international = /^\+/.test(brut) || /^00/.test(d);
  if (/^00/.test(d)) d = d.slice(2);
  if (pays && d.indexOf(pays) === 0 && (international || d.length > longueur) && (d.length - pays.length === longueur || d.length - pays.length === sans || (o.sans_zero && d.length - pays.length === longueur - 1))) d = d.slice(pays.length);
  if (o.sans_zero && international && d.length === longueur - 1) d = '0' + d;   // Gabon : le 0 de tête saute à l'international
  var corrige = false;
  if (prefixe && d.length === sans) { d = prefixe + d; corrige = true; }
  var debutOk = !prefs.length || prefs.some(function (x) { return d.indexOf(x) === 0; });
  if (d.length === longueur && debutOk) return { ok: true, vide: false, numero: d, corrige: corrige, erreur: '' };
  // ancien format toléré pendant une transition : { longueur, prefixe, fin } — accepté tel quel jusqu'à la date de fin
  var an = o.ancien;
  if (an && an.fin && String(an.fin).slice(0, 10) >= String(o.aujourdhui || '').slice(0, 10)) {
    var ap = String(an.prefixe || '').split(',').map(function (x) { return x.replace(/\D/g, ''); }).filter(function (x) { return x; }), al = Math.floor(Number(an.longueur)) || 0;
    if (al && d.length === al && (!ap.length || ap.some(function (x) { return d.indexOf(x) === 0; }))) return { ok: true, vide: false, numero: d, corrige: false, erreur: '', ancien: true };
  }
  var aide = longueur + ' chiffres' + (prefs.length ? ' commençant par ' + prefs.join(' ou ') : '');
  return { ok: false, vide: false, numero: brut, corrige: false, erreur: 'Numéro invalide : ' + aide + ' attendus' };
}

/**
 * Échéancier d'une carte : une échéance par jour de collecte, à partir de la date de début,
 * en sautant les jours de la semaine exclus (0 = dimanche … 6 = samedi) et les dates exclues.
 */
function agnEcheancier(debut, nbEcheances, joursExclus, datesExclues, pas, decalage) {
  var jours = agnListe(joursExclus).map(Number);
  var dates = {};
  agnListe(datesExclues).forEach(function (x) { dates[x.slice(0, 10)] = true; });
  var res = [];
  var p = Math.floor(Number(pas)) || 1;
  if (p > 1) {
    // pas de p jours (7 = hebdomadaire, 31 = mensuel) : la date théorique tombe-t-elle un jour exclu, on la décale
    var dec = String(decalage || 'LENDEMAIN').toUpperCase();
    var base = agnDate(debut);
    for (var k = 0; k < nbEcheances; k++) {
      var d = new Date(base.getTime()); d.setUTCDate(d.getUTCDate() + k * p);
      var sens = (dec === 'VEILLE' && k > 0) ? -1 : 1, g = 0;
      if (dec !== 'AUCUN') {
        while ((jours.indexOf(d.getUTCDay()) !== -1 || dates[agnIso(d)]) && g < 14) { d.setUTCDate(d.getUTCDate() + sens); g++; }
      }
      res.push(agnIso(d));
    }
    return res;
  }
  var d = agnDate(debut);
  var garde = 0;
  while (res.length < nbEcheances && garde < 5000) {
    var iso = agnIso(d);
    if (jours.indexOf(d.getUTCDay()) === -1 && !dates[iso]) res.push(iso);
    d.setUTCDate(d.getUTCDate() + 1);
    garde++;
  }
  return res;
}

/* ---------- Carte ---------- */

/**
 * État d'une carte à une date donnée.
 * carte : { id, date_debut, mise_tontine, mise_epargne, statut }
 * cond  : conditions figées du contrat (nb_echeances, jours_exclus, dates_exclues, prelev_tontine, prelev_epargne)
 * ops   : opérations VALIDE de la carte (COTISATION, ANNULATION…) déjà filtrées
 */
/* v6.07 : commission prise sur un cumul de mises d'un compte ('T' tontine, 'E' épargne).
   Règle habituelle (R-014) : les premières mises. Carte ouverte avec l'option PAR_MOIS (colonne commission_rythme) : la première mise de chaque mois payé,
   un mois = 31 échéances (1, 32, 63…). Un produit qui a plus de prélèvements que de mois garde la règle habituelle, sinon il en perdrait. */
function agnCommissionParMois(carte, cond, compte) {
  var p = Number(compte === 'E' ? cond.prelev_epargne : cond.prelev_tontine) || 0;
  return String(carte.commission_rythme) === 'PAR_MOIS' && p > 1 && p <= Math.ceil((Number(cond.nb_echeances) || 0) / 31);
}
function agnCommissionPrise(carte, cond, compte, cumul) {
  var mise = Number(compte === 'E' ? carte.mise_epargne : carte.mise_tontine) || 0, max = (Number(compte === 'E' ? cond.prelev_epargne : cond.prelev_tontine) || 0) * mise;
  if (!agnCommissionParMois(carte, cond, compte) || !(mise > 0)) return Math.min(max, cumul);
  var mois = 31 * mise, n = Math.floor(cumul / mois);
  return Math.min(max, n * mise + Math.min(mise, cumul - n * mois));
}
function agnEtatCarte(carte, cond, ops, aujourdhui) {
  var n = Number(cond.nb_echeances) || 0;
  var miseT = Number(carte.mise_tontine) || 0;
  var miseE = Number(carte.mise_epargne) || 0;
  var ech = agnEcheancier(carte.date_debut, n, cond.jours_exclus, cond.dates_exclues, cond.pas_jours, cond.decalage);
  var cotT = 0, cotE = 0, fraisT = 0, rembT = 0, retT = 0;
  (ops || []).forEach(function (o) {
    if (o.statut !== 'VALIDE') return;
    if (o.type === 'COTISATION') {
      cotT += Number(o.part_tontine) || 0;
      cotE += Number(o.part_epargne) || 0;
      rembT += Number(o.dette_tontine) || 0;
    }
    // v5.10 : un règlement en espèces d'une dette de frais sur le compte tontine
    if (o.type === 'REGLEMENT_FRAIS' && String(o.compte).toUpperCase() === 'TONTINE') rembT += Number(o.montant) || 0;
    // v5.9.1 : retrait partiel sur le compte tontine de la carte (retrait d'épargne rattaché à la carte)
    if (o.type === 'RETRAIT_EPARGNE' && o.carte_id && String(o.compte).toUpperCase() === 'TONTINE') retT += Number(o.montant) || 0;
    // frais pris sur le compte tontine de la carte (et non payés en espèces)
    if (agnEstFrais(o.type) && String(o.compte).toUpperCase() === 'TONTINE') fraisT += Number(o.montant) || 0;
  });
  var totalT = n * miseT, totalE = n * miseE;
  var passees = 0;
  for (var i = 0; i < ech.length; i++) if (ech[i] <= aujourdhui) passees++;
  var attenduT = passees * miseT;
  var prelT = (Number(cond.prelev_tontine) || 0) * miseT;
  var commT = agnCommissionPrise(carte, cond, 'T', cotT), commE = agnCommissionPrise(carte, cond, 'E', cotE);
  var dateFin = ech.length ? ech[ech.length - 1] : carte.date_debut;
  var pleine = totalT + totalE > 0 && cotT >= totalT && cotE >= totalE;
  return {
    echeances: ech,
    date_fin: dateFin,
    cotise_tontine: cotT,
    cotise_epargne: cotE,
    total_tontine: totalT,
    total_epargne: totalE,
    reste_tontine: Math.max(0, totalT - cotT),
    reste_epargne: Math.max(0, totalE - cotE),
    pcn: miseT > 0 ? Math.floor(cotT / miseT) : (miseE > 0 ? Math.floor(cotE / miseE) : 0),
    echeances_passees: passees,
    retard: Math.max(0, attenduT - cotT),
    retard_epargne: Math.max(0, passees * miseE - cotE), // v5.2
    commission_tontine: commT,
    commission_epargne: commE,
    commission: commT + commE,
    deboursement_brut: Math.max(0, totalT - prelT),
    frais_tontine: fraisT,
    rembourse_tontine: rembT,
    retire_tontine: retT,
    solde_tontine: cotT - commT + rembT - fraisT - retT,
    dette_tontine: Math.max(0, -(cotT - commT + rembT - fraisT - retT)),
    a_debourser: Math.max(0, cotT - commT + rembT - fraisT - retT),
    epargne_nette: Math.max(0, cotE - commE),
    pleine: pleine,
    echue: aujourdhui > dateFin,
    terminee: pleine || aujourdhui > dateFin
  };
}

/**
 * Répartition d'un versement : la tontine passe en premier, l'épargne reçoit la suite
 * (même logique que CalculTotalMises dans WinDev), chaque part plafonnée par ce qui reste.
 */
function agnRepartir(montant, miseT, miseE, resteT, resteE) {
  montant = Math.floor(Number(montant) || 0);
  miseT = Number(miseT) || 0; miseE = Number(miseE) || 0;
  var m = 0, r = 0, solde = montant;
  var garde = 0;
  while (solde > 0 && garde < 100000) {
    garde++;
    if (miseT <= 0) { r += solde; solde = 0; break; }
    var m1 = Math.min(miseT, solde);
    m += m1; solde -= m1;
    if (m1 === miseT && miseE > 0) {
      var m2 = Math.min(miseE, solde);
      r += m2; solde -= m2;
    }
  }
  var t = Math.min(m, resteT);
  var e = Math.min(montant - t, resteE);
  return { tontine: t, epargne: e, excedent: montant - t - e };
}

/**
 * Commission encaissée par chaque cotisation : les premières mises versées couvrent les prélèvements
 * du produit (ex. 1 prélèvement = la 1re mise), compte par compte (tontine, épargne).
 * Retourne { guid: montant de commission } pour les cotisations VALIDE de la carte.
 */
function agnCommissionsParOp(carte, cond, ops) {
  var d = agnCommissionsDetail(carte, cond, ops), res = {};
  Object.keys(d).forEach(function (g) { res[g] = d[g].t + d[g].e; });
  return res;
}

/** Même calcul, compte par compte : { guid: { t: commission tontine, e: commission épargne } }. */
function agnCommissionsDetail(carte, cond, ops) {
  var cumT = 0, cumE = 0, res = {};
  (ops || []).filter(function (o) { return o.type === 'COTISATION' && o.statut === 'VALIDE'; })
    .sort(function (a, b) { return String(a.date_terrain).localeCompare(String(b.date_terrain)) || String(a.guid).localeCompare(String(b.guid)); })
    .forEach(function (o) {
      var t = Number(o.part_tontine) || 0, e = Number(o.part_epargne) || 0;
      var cT = agnCommissionPrise(carte, cond, 'T', cumT + t) - agnCommissionPrise(carte, cond, 'T', cumT), cE = agnCommissionPrise(carte, cond, 'E', cumE + e) - agnCommissionPrise(carte, cond, 'E', cumE);
      cumT += t; cumE += e;
      res[o.guid] = { t: cT, e: cE };
    });
  return res;
}

/* ---------- v6.02 : opérations annulées ----------
   Une opération annulée garde sa place à sa date ; son annulation est un mouvement contraire (montants en négatif) à la date de l'annulation.
   Les opérations annulées avant la v6.02 n'ont pas de date d'annulation : elles restent ignorées. */
function agnComptee(o) { return o.statut === 'VALIDE' || (o.statut === 'ANNULEE' && !!o.annule_le); }
function agnReprise(o) { return String(o.guid).indexOf('IMP-') === 0; }
/** [{ o, date, s }] dans l'ordre : s = 1 à la date de l'opération, -1 à la date de son annulation. */
function agnEvenements(ops) {
  var l = [];
  (ops || []).forEach(function (o) {
    if (!agnComptee(o)) return;
    var d = String(o.date_terrain), x = String(o.annule_le || '');
    l.push({ o: o, date: d, s: 1 });
    if (o.statut === 'ANNULEE') l.push({ o: o, date: x < d ? d : x, s: -1 });
  });
  return l.sort(function (a, b) { return a.date.localeCompare(b.date) || b.s - a.s; });
}
/** Commissions datées : [{ o, date, t, e, annul, suite }]. annul = commission du versement annulé ; suite = commission reprise ce jour-là sur les autres versements. */
function agnCommissionsJournal(carte, cond, ops) {
  var cT = 0, cE = 0, de = {}, res = [];
  agnEvenements((ops || []).filter(function (o) { return o.type === 'COTISATION'; })).sort(function (a, b) {
    return a.date.localeCompare(b.date) || b.s - a.s || String(a.o.guid).localeCompare(String(b.o.guid));
  }).forEach(function (ev) {
    var t = Number(ev.o.part_tontine) || 0, e = Number(ev.o.part_epargne) || 0, aT = agnCommissionPrise(carte, cond, 'T', cT), aE = agnCommissionPrise(carte, cond, 'E', cE);
    cT += ev.s * t; cE += ev.s * e;
    var dT = agnCommissionPrise(carte, cond, 'T', cT) - aT, dE = agnCommissionPrise(carte, cond, 'E', cE) - aE;
    if (ev.s > 0) { de[ev.o.guid] = { t: dT, e: dE }; res.push({ o: ev.o, date: ev.date, t: dT, e: dE }); return; }
    var x = de[ev.o.guid];
    res.push({ o: ev.o, date: ev.date, t: -x.t, e: -x.e, annul: true });
    if (dT + x.t || dE + x.e) res.push({ o: ev.o, date: ev.date, t: dT + x.t, e: dE + x.e, suite: true });
  });
  return res;
}

/* ---------- Liste de frais d'un produit (v5.10, R-042 et R-043) ---------- */

/** Les frais d'un produit : ouverture, carnet, ou toute autre ligne de la liste (FRAIS_LIGNE). */
function agnEstFrais(t) { return t === 'FRAIS_OUVERTURE' || t === 'FRAIS_CARNET' || t === 'FRAIS_LIGNE'; }
/** Type d'opération d'une ligne de frais : OUVERTURE et CARNET gardent leurs types historiques. */
function agnTypeFrais(code) { return code === 'OUVERTURE' ? 'FRAIS_OUVERTURE' : (code === 'CARNET' ? 'FRAIS_CARNET' : 'FRAIS_LIGNE'); }

/**
 * Vérifie et normalise une liste de frais (texte JSON ou tableau). Chaque ligne :
 * code, libelle, montant (> 0), mode EXIGIBLE | DETTE, condition CLIENT | CARNET | CONTRAT | CARTE, compte TONTINE | EPARGNE | FRAIS_AGENCE.
 * Une dette est inscrite sur un compte du client : TONTINE ou EPARGNE. OUVERTURE = une fois par client, CARNET = une fois par carnet.
 * Retour : { ok, liste, erreur }
 */
function agnFraisNormaliser(brut) {
  var l = brut;
  if (typeof l === 'string') { if (!String(l).trim()) return { ok: true, liste: [] }; try { l = JSON.parse(l); } catch (e) { return { ok: false, erreur: 'Liste de frais illisible' }; } }
  if (!l) return { ok: true, liste: [] };
  if (!Array.isArray(l) || l.length > 8) return { ok: false, erreur: 'La liste de frais compte au plus 8 lignes' };
  var vus = {}, res = [];
  for (var i = 0; i < l.length; i++) {
    var x = l[i] || {}, code = String(x.code || '').trim().toUpperCase();
    if (!/^[A-Z0-9_]{2,12}$/.test(code)) return { ok: false, erreur: 'Frais n° ' + (i + 1) + ' : code invalide (2 à 12 lettres, chiffres ou _)' };
    if (vus[code]) return { ok: false, erreur: 'Frais ' + code + ' en double' };
    vus[code] = 1;
    var montant = Math.floor(Number(x.montant));
    if (!(montant > 0)) return { ok: false, erreur: 'Frais ' + code + ' : montant invalide' };
    var mode = String(x.mode || 'EXIGIBLE').toUpperCase(), cond = String(x.condition || 'CLIENT').toUpperCase(), compte = String(x.compte || 'FRAIS_AGENCE').toUpperCase();
    if (['EXIGIBLE', 'DETTE'].indexOf(mode) === -1) return { ok: false, erreur: 'Frais ' + code + ' : mode inconnu' };
    if (['CLIENT', 'CARNET', 'CONTRAT', 'CARTE'].indexOf(cond) === -1) return { ok: false, erreur: 'Frais ' + code + ' : condition inconnue' };
    if (['TONTINE', 'EPARGNE', 'FRAIS_AGENCE'].indexOf(compte) === -1) return { ok: false, erreur: 'Frais ' + code + ' : compte inconnu' };
    if (code === 'OUVERTURE' && cond !== 'CLIENT') return { ok: false, erreur: 'Les frais d\'ouverture se paient une seule fois par client' };
    if (code === 'CARNET' && cond !== 'CARNET') return { ok: false, erreur: 'Les frais de carnet se paient une fois par carnet' };
    if (mode === 'DETTE' && compte === 'FRAIS_AGENCE') return { ok: false, erreur: 'Frais ' + code + ' : une dette s\'inscrit sur le compte tontine ou épargne du client' };
    res.push({ code: code, libelle: String(x.libelle || code).trim().slice(0, 40) || code, montant: montant, mode: mode, condition: cond, compte: compte });
  }
  return { ok: true, liste: res };
}

/**
 * Prélèvement des frais sur un versement (même calcul sur le téléphone et sur le serveur).
 * lignes (dans l'ordre de la liste) : { code, libelle, mode, compte, montant, restant (EXIGIBLE : ce qui reste dû), a_inscrire (DETTE : pas encore inscrite) }
 * Les frais exigibles sont pris en priorité, avant la tontine et l'épargne, jusqu'à extinction ; les dettes sont inscrites sans rien prélever.
 * Retour : { reste (le montant qui va aux mises), prises: [{code, montant, complete}], dettes: [{code, montant, compte}] }
 */
function agnFraisPrelever(lignes, montant) {
  var dispo = Math.max(0, Math.floor(Number(montant) || 0)), prises = [], dettes = [];
  (lignes || []).forEach(function (l) {
    if (l.mode === 'DETTE') { if (l.a_inscrire) dettes.push({ code: l.code, montant: Number(l.montant) || 0, compte: l.compte }); return; }
    var r = Math.max(0, Math.floor(Number(l.restant) || 0));
    if (!r || !dispo) return;
    var p = Math.min(r, dispo); dispo -= p;
    prises.push({ code: l.code, montant: p, complete: p === r });
  });
  return { reste: dispo, prises: prises, dettes: dettes };
}

/**
 * Préparation d'une cotisation (même calcul sur le téléphone et sur le serveur) :
 * 1. frais dus pris sur un compte (TONTINE ou EPARGNE) selon la politique de l'agence : le compte est débité,
 *    même s'il n'a pas assez d'argent (il devient négatif : le client a une dette) ;
 * 2. si la dette passe en premier (paramètre de l'agence), le versement rembourse d'abord la dette
 *    (compte tontine de la carte, puis compte épargne du client) ;
 * 3. le reste est réparti sur les mises (tontine d'abord, puis épargne).
 * p = { montant, miseT, miseE, resteT, resteE, soldeT, soldeE, frais: {montant, compte} | null, dettePrioritaire, prioriteTontine (F, v5.1) }
 */
function agnPreparerCotisation(p) {
  var m = Math.floor(Number(p.montant) || 0);
  var f = p.frais && String(p.frais.compte).toUpperCase() !== 'ESPECES' ? p.frais : null;
  var fm = f ? Math.floor(Number(f.montant) || 0) : 0;
  var soldeT = (Number(p.soldeT) || 0) - (f && String(f.compte).toUpperCase() === 'TONTINE' ? fm : 0);
  var soldeE = (Number(p.soldeE) || 0) - (f && String(f.compte).toUpperCase() === 'EPARGNE' ? fm : 0);
  var detteT = Math.max(0, -soldeT), detteE = Math.max(0, -soldeE);
  var pdT = 0, pdE = 0;
  if (p.dettePrioritaire) {
    pdT = Math.min(m, detteT);
    pdE = Math.min(m - pdT, detteE);
  }
  // v5.1 : client en retard ou avec une avance en cours : la tontine passe d'abord (jusqu'à p.prioriteTontine F), puis répartition normale
  var reste = m - pdT - pdE, prio = Math.max(0, Math.min(reste, Math.floor(Number(p.prioriteTontine) || 0), Number(p.resteT) || 0));
  var rep = agnRepartir(reste - prio, p.miseT, p.miseE, (Number(p.resteT) || 0) - prio, p.resteE);
  rep.tontine += prio;
  return { frais_montant: fm, frais_compte: f ? String(f.compte).toUpperCase() : '', dette_tontine: pdT, dette_epargne: pdE,
    tontine: rep.tontine, epargne: rep.epargne, excedent: rep.excedent,
    dette_restante_tontine: detteT - pdT, dette_restante_epargne: detteE - pdE };
}

/** Vérifie une mise par rapport aux bornes (0 = pas de limite). */
function agnMiseValide(mise, min, max) {
  mise = Number(mise); min = Number(min) || 0; max = Number(max) || 0;
  if (!(mise >= 0)) return false;
  if (min && mise < min) return false;
  if (max && mise > max) return false;
  return true;
}

/* ---------- Barème par tranches ---------- */

/** bareme : "15000:250;30000:600;*:7300" -> frais pour une base donnée */
function agnBareme(bareme, base) {
  var tranches = String(bareme || '').split(';').map(function (t) { return t.split(':'); })
    .filter(function (t) { return t.length === 2; });
  for (var i = 0; i < tranches.length; i++) {
    if (tranches[i][0] === '*' || base <= Number(tranches[i][0])) return Number(tranches[i][1]) || 0;
  }
  return 0;
}

/* ---------- Frais de service au déboursement ---------- */

/**
 * Frais de service retenus au déboursement, selon les conditions du produit :
 *  frais_service_type  : AUCUN | FIXE | POURCENT | BAREME
 *  frais_service_valeur: montant (FIXE), taux en % (POURCENT, arrondi au multiple de 5 comme ArrondMultiple(…, 5) dans WinDev),
 *                        ou barème « 15000:250;30000:600;*:7300 » (BAREME)
 *  frais_service_base  : VERSE (montant net versé au client, par défaut) | BRUT (déboursement brut de la carte)
 *                        | NET_WINDEV (déboursement brut − net cotisé, formule DeboursementNet de WinDev)
 */
function agnFraisService(cond, etat) {
  var type = String(cond.frais_service_type || 'AUCUN').toUpperCase();
  if (type === 'AUCUN' || type === '') return 0;
  var baseType = String(cond.frais_service_base || 'VERSE').toUpperCase();
  var base = baseType === 'BRUT' ? etat.deboursement_brut
    : baseType === 'NET_WINDEV' ? Math.max(0, etat.deboursement_brut - etat.a_debourser) : etat.a_debourser;
  var v = cond.frais_service_valeur;
  var f = 0;
  if (type === 'FIXE') f = Number(v) || 0;
  else if (type === 'POURCENT') f = Math.round(base * (Number(v) || 0) / 100 / 5) * 5;
  else if (type === 'BAREME') f = base > 0 ? agnBareme(v, base) : 0;
  return Math.max(0, Math.round(f));
}


/* ---------- Périodes ---------- */

/** Période connue contenant la date ref : JOUR, SEMAINE (lundi → dimanche), MOIS, TRIMESTRE, ANNEE. */
function agnPeriode(type, ref) {
  var d = agnDate(ref), y = d.getUTCFullYear(), m = d.getUTCMonth();
  var iso = function (yy, mm, jj) { return agnIso(new Date(Date.UTC(yy, mm, jj, 12))); };
  type = String(type || 'MOIS').toUpperCase();
  if (type === 'JOUR') return { du: agnIso(d), au: agnIso(d) };
  if (type === 'SEMAINE') { var lundi = agnAjouterJours(agnIso(d), -((d.getUTCDay() + 6) % 7)); return { du: lundi, au: agnAjouterJours(lundi, 6) }; }
  if (type === 'TRIMESTRE') { var q = Math.floor(m / 3) * 3; return { du: iso(y, q, 1), au: iso(y, q + 3, 0) }; }
  if (type === 'ANNEE') return { du: iso(y, 0, 1), au: iso(y, 11, 31) };
  return { du: iso(y, m, 1), au: iso(y, m + 1, 0) };
}

/** Période précédente de même nature (mois précédent, trimestre précédent…) ou de même durée juste avant. */
function agnPeriodePrecedente(du, au) {
  var types = ['JOUR', 'SEMAINE', 'MOIS', 'TRIMESTRE', 'ANNEE'];
  for (var i = 0; i < types.length; i++) {
    var p = agnPeriode(types[i], du);
    if (p.du === du && p.au === au) return agnPeriode(types[i], agnAjouterJours(du, -1));
  }
  var n = Math.round((agnDate(au) - agnDate(du)) / 86400000);
  return { du: agnAjouterJours(du, -n - 1), au: agnAjouterJours(du, -1) };
}

/* ---------- Caisse ---------- */

/** Billetage : coupures "10000,5000,…" et nombre de billets/pièces par coupure -> total compté. */
function agnBilletage(coupures, nombres) {
  return agnListe(coupures).reduce(function (s, c) { return s + Number(c) * Math.max(0, Math.floor(Number((nombres || {})[c]) || 0)); }, 0);
}

/* ---------- Portefeuille ---------- */

/**
 * Collecteur qui gère un client à un moment donné, d'après l'historique des transferts de portefeuille.
 * transferts : lignes { type: DEFINITIF | TEMPORAIRE, de, vers, debut, fin, statut, fait_le } de ce client.
 * modeTemp   : REMPLACANT (le remplaçant gère pendant un transfert temporaire) | TITULAIRE.
 */
function agnGestionnaire(collecteurActuel, transferts, quand, modeTemp) {
  quand = String(quand || '');
  var jour = quand.slice(0, 10);
  var tr = (transferts || []).filter(function (t) { return String(t.statut).toUpperCase() !== 'ANNULE'; });
  if (String(modeTemp || 'REMPLACANT').toUpperCase() !== 'TITULAIRE') {
    var temp = tr.filter(function (t) {
      return String(t.type).toUpperCase() === 'TEMPORAIRE' && String(t.debut).slice(0, 10) <= jour && jour <= String(t.fin).slice(0, 10);
    }).sort(function (a, b) { return String(a.fait_le).localeCompare(String(b.fait_le)); });
    if (temp.length) return String(temp[temp.length - 1].vers);
  }
  var def = tr.filter(function (t) { return String(t.type).toUpperCase() === 'DEFINITIF'; })
    .sort(function (a, b) { return String(a.fait_le).localeCompare(String(b.fait_le)); });
  if (!def.length) return String(collecteurActuel || '');
  if (quand < String(def[0].fait_le)) return String(def[0].de || '');
  var r = def[0].vers;
  def.forEach(function (t) { if (String(t.fait_le) <= quand) r = t.vers; });
  return String(r || '');
}

/* ---------- Suivi par nature ---------- */

var AGN_NATURES_SYSTEME = [
  ['COM_TONTINE', 'Commissions tontine', 'PRODUIT'],
  ['COM_EPARGNE', 'Commissions épargne', 'PRODUIT'],
  ['FRAIS_OUVERTURE', 'Frais d\'ouverture', 'PRODUIT'],
  ['FRAIS_CARNET', 'Frais de carnet', 'PRODUIT'],
  ['FRAIS_LIGNE', 'Autres frais du produit', 'PRODUIT'],
  ['FRAIS_SERVICE', 'Frais de service', 'PRODUIT'],
  ['PENALITE', 'Pénalités', 'PRODUIT'],
  ['EXCEDENT_CAISSE', 'Excédents de caisse', 'PRODUIT'],
  ['FRAIS_RETRAIT', 'Frais de retrait d\'épargne', 'PRODUIT'],
  ['PENALITE_PLAN', 'Pénalités de retrait anticipé (plans d\'épargne)', 'PRODUIT'],
  ['FRAIS_CREDIT', 'Frais de crédit sur carte', 'PRODUIT'],
  ['FRAIS_PRET', 'Frais de dossier des prêts', 'PRODUIT'],
  ['INTERETS_PRET', 'Intérêts des prêts', 'PRODUIT'],
  ['PENALITE_PRET', 'Pénalités de retard des prêts', 'PRODUIT'],
  ['VENTE_ADOGBE', 'Ventes de bouquets adogbè', 'PRODUIT'],
  ['COUT_ADOGBE', 'Coût des bouquets livrés (CUMP)', 'CHARGE'],
  ['PENALITE_ADOGBE', 'Pénalités d\'abandon de bouquet adogbè', 'PRODUIT'],
  ['COMMISSION_RENDUE', 'Commissions rendues (abandon adogbè)', 'CHARGE'],
  ['INTERETS_EPARGNE', 'Intérêts sur dépôts', 'CHARGE'],
  ['MANQUANT_CAISSE', 'Manquants de caisse', 'CHARGE']
];

/** Pénalité et frais de service d'un déboursement (colonnes de la v1.3, sinon lus dans le motif des versions précédentes). */
function agnRetenuesDeboursement(o) {
  var pen = Number(o.penalite) || 0, fs = Number(o.frais_service) || 0, ret = Number(o.retenue) || 0;
  if (ret && !pen && !fs) {
    var m1 = String(o.motif || '').match(/pénalité (\d+)/), m2 = String(o.motif || '').match(/frais de service (\d+)/);
    pen = m1 ? Number(m1[1]) : 0; fs = m2 ? Number(m2[1]) : 0;
    if (!pen && !fs) fs = ret;
  }
  return { penalite: pen, frais_service: fs };
}

/** Opération qui ferme une carte (la dette restante passe sur l'épargne). */
function agnFermeture(o) { return agnComptee(o) && ((o.type === 'DEBOURSEMENT' && String(o.avance) !== 'OUI') || o.type === 'LIVRAISON_ADOGBE' || o.type === 'ABANDON_ADOGBE'); }

/**
 * v6.02 : frais, pénalités et frais de service pris sur un compte d'un client, suivis dans le temps.
 * Le compte est rejoué jour après jour ; quand il est négatif, la dette rembourse d'abord les frais les plus anciens.
 * Retour : [{ cle, paye, cours, reste, suites: [{ date, montant }] }] — paye / cours : à l'inscription ; reste : non payé à la date « au » ; suites : paiements (ou reprises) datés.
 */
function agnFraisSurCompte(ops, cartes, condDe, closes, au) {
  var surCompte = function (x) { return agnEstFrais(x.type) && /^(TONTINE|EPARGNE)$/i.test(String(x.compte)); };
  if (!ops.some(function (x) { return agnComptee(x) && (surCompte(x) || (x.type === 'DEBOURSEMENT' && (Number(x.report_dette) || (Number(x.retenue) && String(x.compte).toUpperCase() === 'EPARGNE')))); })) return [];
  var K = {}, solde = 0, items = [], suivi = {}, evs = agnEvenements(ops);
  cartes.forEach(function (k) {
    var c = condDe[k.contrat_id] || {};
    K[k.id] = { T: 0, E: 0, autre: 0, items: [], ferme: !!closes[k.id], k: k, c: c };
  });
  var bouge = function (liste, s, it) { if (s > 0) { liste.push(it); return; } for (var i = 0; i < liste.length; i++) if (liste[i].id === it.id) { liste.splice(i, 1); return; } };
  var frais = function (liste, s, cle, montant, date, touche) {
    if (!montant) return;
    bouge(liste, s, { id: cle, cle: cle, montant: montant, date: date });
    if (s > 0) suivi[cle] = { cle: cle, montant: montant, paye: 0, cours: 0, reste: 0, suites: [], neuf: true, vu: 0 }; else touche[cle] = true;
  };
  for (var i = 0; i < evs.length;) {
    var jour = evs[i].date, annules = {};
    for (; i < evs.length && evs[i].date === jour; i++) {   // un versement et ses frais portent la même heure : ils comptent ensemble
      var x = evs[i].o, s = evs[i].s, n = function (c) { return s * (Number(x[c]) || 0); }, cpt = String(x.compte).toUpperCase(), k = K[x.carte_id];
      if (x.type === 'COTISATION') { if (k) { k.T += n('part_tontine'); k.E += n('part_epargne'); k.autre += n('dette_tontine'); } solde += n('dette_epargne'); }
      else if (x.type === 'REGLEMENT_FRAIS') { if (cpt === 'EPARGNE') solde += n('montant'); else if (k) k.autre += n('montant'); }
      else if (x.type === 'INTERET_EPARGNE' || x.type === 'VERSEMENT_PLAN' || x.type === 'SOLDE_OUVERTURE' || x.type === 'REPORT_ARCHIVE') solde += n('montant');
      else if (x.type === 'REMBOURSEMENT_AVANCE') solde -= n('montant') + n('retenue');
      else if (x.type === 'RETRAIT_EPARGNE') { if (x.carte_id && cpt === 'TONTINE') { if (k) k.autre -= n('montant'); } else solde -= n('montant') + n('retenue'); }
      else if (surCompte(x)) {
        if (cpt === 'EPARGNE') { solde -= n('montant'); frais(items, s, x.guid, Number(x.montant) || 0, x.date_terrain, annules); }
        else if (k) { k.autre -= n('montant'); frais(k.items, s, x.guid, Number(x.montant) || 0, x.date_terrain, annules); }
      } else if (x.type === 'DEBOURSEMENT') {
        solde += n('dette_epargne') + n('tontine_vers_epargne') - n('epargne_restituee');
        if (cpt === 'EPARGNE') {
          var r = agnRetenuesDeboursement(x); solde -= n('retenue');
          frais(items, s, x.guid + ':PEN', r.penalite, x.date_terrain, annules); frais(items, s, x.guid + ':FS', r.frais_service, x.date_terrain, annules);
        }
        if (Number(x.report_dette)) { solde -= n('report_dette'); bouge(items, s, { id: x.guid + ':REP', montant: Number(x.report_dette), date: x.date_terrain, sous: k ? k.items : [] }); }
      }
      if (k && agnFermeture(x)) k.ferme = s > 0;
    }
    var du = {}, E = solde, allouer = function (dette, liste) {   // les frais les plus récents restent dus en dernier
      liste.slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); }).forEach(function (it) {
        var p = Math.min(dette, it.montant); dette -= p;
        if (it.sous) allouer(p, it.sous); else du[it.cle] = (du[it.cle] || 0) + p;
      });
    };
    Object.keys(K).forEach(function (id) { var c = K[id]; E += c.E - agnCommissionPrise(c.k, c.c, 'E', c.E); if (!c.ferme) allouer(Math.max(0, -(c.T - agnCommissionPrise(c.k, c.c, 'T', c.T) + c.autre)), c.items); });
    if (E < 0) allouer(-E, items);
    Object.keys(suivi).forEach(function (cle) {
      var f = suivi[cle]; if (f.fini) return;
      var reste = Math.min(f.montant, du[cle] || 0), paye = f.montant - reste;
      if (annules[cle]) { if (f.vu !== f.paye) f.suites.push({ date: jour, montant: f.paye - f.vu }); f.fini = true; if (jour.slice(0, 10) <= au) f.reste = 0; return; }
      if (f.neuf) { f.neuf = false; f.paye = paye; f.cours = reste; } else if (paye !== f.vu) f.suites.push({ date: jour, montant: paye - f.vu });
      f.vu = paye; if (jour.slice(0, 10) <= au) f.reste = reste;
    });
  }
  return Object.keys(suivi).map(function (c) { return suivi[c]; });
}

/**
 * Produits et charges par nature sur une période, encaissés ou en cours, pour l'agence et par collecteur.
 * d = { ops, cartes, condDe: { contrat_id: conditions figées }, clients, transferts, categories, natures, collecteurs: [logins] }
 * o = { du, au, aujourdhui, repartition: AGENCE|COLLECTE|PRODUITS|EGALE, modeTemp, detail, client_id }
 * En cours : commissions encore à prélever sur les cartes actives (à ce jour) ; frais, pénalités et frais de service
 * pris sur un compte devenu négatif, tant que la dette n'est pas remboursée. Le produit est daté du jour du paiement (v6.02) :
 * un mois passé ne change plus. Une annulation est comptée en négatif, à sa date.
 */
function agnSuivi(d, o) {
  var du = String(o.du), au = String(o.au), auj = String(o.aujourdhui || au);
  var dans = function (x) { var j = String(x.date_terrain).slice(0, 10); return j >= du && j <= au; };
  var filtreClient = o.client_id ? String(o.client_id) : '';
  var clients = {}, trPar = {}, opsCarte = {}, opsClient = {};
  (d.clients || []).forEach(function (c) { clients[c.id] = c; });
  (d.transferts || []).forEach(function (t) { (trPar[t.client_id] = trPar[t.client_id] || []).push(t); });
  (d.ops || []).forEach(function (x) {
    if (x.carte_id) (opsCarte[x.carte_id] = opsCarte[x.carte_id] || []).push(x);
    if (x.client_id) (opsClient[x.client_id] = opsClient[x.client_id] || []).push(x);
  });
  var gest = function (clientId, quand) {
    var c = clients[clientId];
    return agnGestionnaire(c ? c.collecteur : '', trPar[clientId], quand, o.modeTemp);
  };
  // natures : celles de l'agence (dont les natures système) puis une par catégorie de dépense
  var natures = [], parCode = {};
  var ajouterNature = function (code, libelle, sens, compte) {
    if (parCode[code]) return;
    parCode[code] = { code: code, libelle: libelle, sens: sens, compte: compte || '', encaisse: 0, en_cours: 0 };
    natures.push(parCode[code]);
  };
  AGN_NATURES_SYSTEME.forEach(function (n) {
    var x = (d.natures || []).filter(function (y) { return y.code === n[0]; })[0];
    ajouterNature(n[0], x && x.libelle ? x.libelle : n[1], n[2], x ? x.compte : '');
  });
  (d.natures || []).forEach(function (x) {
    if (String(x.actif || 'OUI').toUpperCase() === 'NON' && !parCode[x.code]) return;
    ajouterNature(x.code, x.libelle || x.code, String(x.sens || 'PRODUIT').toUpperCase() === 'CHARGE' ? 'CHARGE' : 'PRODUIT', x.compte);
  });
  // v5.44 : l'achat de marchandise est du stock, pas une charge (sens STOCK : ni produit ni charge, débité au compte de stock)
  (d.categories || []).forEach(function (c) { ajouterNature('DEP:' + c.code, c.libelle || c.code, c.code === 'ACHAT_FOURNISSEUR' ? 'STOCK' : 'CHARGE', c.compte); });
  var cols = {}, lignes = [];
  var col = function (login) {
    login = String(login || '');
    return cols[login] = cols[login] || { login: login, collecte: 0, natures: {}, produits: 0, produits_en_cours: 0, charges: 0, charges_en_cours: 0, charges_reparties: 0 };
  };
  // ex : { date, annul, suite, cours0 } — annul : ligne d'une annulation ; suite : effet daté du paiement d'un frais ou d'une commission reprise ; cours0 : part non payée à l'inscription
  var ajouter = function (code, login, enc, cours, x, carteId, ex) {
    ex = ex || {};
    if (!enc && !cours && !ex.cours0) return;
    var date = String(ex.date || (x ? x.date_terrain : auj));
    if (x && agnReprise(x)) { if (o.detail) lignes.push({ nature: code, guid: x.guid, date: date, repris: enc, encaisse: 0, en_cours: 0, annul: !!ex.annul, suite: !!ex.suite }); return; }   // reprise d'une ancienne application : jamais un produit
    if (x && (date.slice(0, 10) < du || date.slice(0, 10) > au)) return;
    if (!parCode[code]) ajouterNature(code, code, 'PRODUIT', '');
    var n = parCode[code];
    n.encaisse += enc; n.en_cours += cours;
    var c = col(login);
    var cn = c.natures[code] = c.natures[code] || { encaisse: 0, en_cours: 0 };
    cn.encaisse += enc; cn.en_cours += cours;
    if (n.sens === 'PRODUIT') { c.produits += enc; c.produits_en_cours += cours; } else if (n.sens !== 'STOCK') { c.charges += enc; c.charges_en_cours += cours; }
    if (o.detail) lignes.push({ nature: code, collecteur: String(login || ''), encaisse: enc, en_cours: cours, date: date,
      guid: x ? x.guid : '', recu: x ? x.recu : '', client_id: x ? x.client_id : '', carte_id: x ? x.carte_id : (carteId || ''), type: x ? x.type : 'A_VENIR',
      motif: x ? (ex.annul ? 'Annulation : ' : '') + (x.motif || '') : '', annul: !!ex.annul, suite: !!ex.suite, cours0: ex.cours0 || 0 });
  };
  // 1. commissions encaissées (période) et à venir (à ce jour) ; collecte
  var closes = {};   // cartes fermées sans opération de fermeture (anciennes données) : leur dette n'est pas suivie
  (d.cartes || []).forEach(function (k) {
    if (filtreClient && k.client_id !== filtreClient) return;
    var cond = (d.condDe || {})[k.contrat_id] || {};
    var ops = opsCarte[k.id] || [];
    agnEvenements(ops.filter(function (x) { return x.type === 'COTISATION'; })).forEach(function (ev) {
      if (dans({ date_terrain: ev.date })) col(gest(k.client_id, ev.o.date_terrain)).collecte += ev.s * (Number(ev.o.montant) || 0);
    });
    agnCommissionsJournal(k, cond, ops).forEach(function (c) {
      var g = gest(k.client_id, c.suite ? c.date : c.o.date_terrain), ex = { date: c.date, annul: c.annul, suite: c.suite };
      ajouter('COM_TONTINE', g, c.t, 0, c.o, '', ex); ajouter('COM_EPARGNE', g, c.e, 0, c.o, '', ex);
    });
    var st = agnEtatCarte(k, cond, ops, auj);
    if (k.statut === 'ACTIVE' && st.cotise_tontine + st.cotise_epargne > 0) {
      var g2 = gest(k.client_id, auj + ' 23:59:59');
      ajouter('COM_TONTINE', g2, 0, Math.max(0, (Number(cond.prelev_tontine) || 0) * (Number(k.mise_tontine) || 0) - st.commission_tontine), null, k.id);
      ajouter('COM_EPARGNE', g2, 0, Math.max(0, (Number(cond.prelev_epargne) || 0) * (Number(k.mise_epargne) || 0) - st.commission_epargne), null, k.id);
    }
    if (k.statut !== 'ACTIVE' && k.statut !== 'CLOTUREE' && !ops.some(agnFermeture)) closes[k.id] = true;
  });
  // 2. frais et retenues pris sur un compte du client : payés tout de suite si le compte les couvre, sinon le jour où la dette est remboursée (v6.02)
  var suivis = {}, parClient = {};
  (d.cartes || []).forEach(function (k) { (parClient[k.client_id] = parClient[k.client_id] || []).push(k); });
  Object.keys(opsClient).forEach(function (cid) {
    if (filtreClient && cid !== filtreClient) return;
    agnFraisSurCompte(opsClient[cid], parClient[cid] || [], d.condDe || {}, closes, au).forEach(function (f) { suivis[f.cle] = f; });
  });
  var suivre = function (code, x, cle, m, ev) {   // une ligne à l'inscription (ou à son annulation), puis une par paiement
    var f = suivis[cle] || { paye: m, cours: 0, reste: 0, suites: [] };
    ajouter(code, gest(x.client_id, x.date_terrain), ev.s * f.paye, ev.s > 0 ? f.reste : 0, x, '', { date: ev.date, annul: ev.s < 0, cours0: ev.s * f.cours });
    if (ev.s > 0) f.suites.forEach(function (z) { ajouter(code, gest(x.client_id, z.date), z.montant, 0, x, '', { date: z.date, suite: true }); });
  };
  // 3. frais, retenues, produits divers, écarts de caisse, dépenses de la période
  agnEvenements(d.ops).forEach(function (ev) {
    var x = ev.o, s = ev.s;
    if (filtreClient && x.client_id !== filtreClient) return;
    var m = Number(x.montant) || 0, qui = gest(x.client_id, x.date_terrain), ex = { date: ev.date, annul: s < 0 };
    var pose = function (code, login, montant) { ajouter(code, login, s * montant, 0, x, '', ex); };
    if (x.type === 'DEBOURSEMENT' && Number(x.frais_credit)) pose('FRAIS_CREDIT', qui, Number(x.frais_credit));
    if (x.type === 'REMBOURSEMENT_CREDIT') { if (Number(x.frais_credit)) pose('FRAIS_CREDIT', qui, Number(x.frais_credit)); return; }
    if (agnEstFrais(x.type)) suivre(x.type, x, x.guid, m, ev);
    else if (x.type === 'DEBOURSEMENT' && Number(x.retenue)) {
      var r2 = agnRetenuesDeboursement(x);
      if (String(x.compte).toUpperCase() === 'EPARGNE') { suivre('PENALITE', x, x.guid + ':PEN', r2.penalite, ev); suivre('FRAIS_SERVICE', x, x.guid + ':FS', r2.frais_service, ev); }
      else {
        // retenues prises sur le montant à débourser : ce qui dépasse ce montant n'a pas été recouvré
        var couvert = Math.min(Number(x.retenue) || 0, Number(x.part_tontine) || 0);
        var pc = Math.min(r2.penalite, couvert), cF = Math.min(r2.frais_service, Math.max(0, r2.frais_service - (couvert - pc)));
        ajouter('PENALITE', qui, s * pc, s > 0 ? r2.penalite - pc : 0, x, '', ex);
        ajouter('FRAIS_SERVICE', qui, s * (r2.frais_service - cF), s > 0 ? cF : 0, x, '', ex);
      }
    } else if (x.type === 'RETRAIT_EPARGNE') {
      var penP = Math.min(Number(x.penalite) || 0, Number(x.retenue) || 0);
      if (Number(x.retenue) - penP > 0) pose('FRAIS_RETRAIT', qui, Number(x.retenue) - penP);
      if (penP > 0) pose('PENALITE_PLAN', qui, penP);
    } else if (x.type === 'REMBOURSEMENT_AVANCE') {
      pose('FRAIS_SERVICE', qui, Number(x.retenue) || 0);   // v6.01
    } else if (x.type === 'PRET_ACCORD') {
      pose('FRAIS_PRET', qui, m);
    } else if (x.type === 'REMBOURSEMENT_PRET' || x.type === 'ANNULATION') {   // v6.03 : sur une annulation, seulement la répartition corrigée des autres remboursements du prêt
      pose('INTERETS_PRET', qui, Number(x.pret_interets) || 0);
      pose('PENALITE_PRET', qui, Number(x.pret_penalite) || 0);
    } else if (x.type === 'LIVRAISON_ADOGBE') {
      pose('VENTE_ADOGBE', qui, Math.max(0, (Number(x.part_tontine) || 0) - m));
      pose('COUT_ADOGBE', qui, Number(x.cout_adogbe) || 0);
    } else if (x.type === 'ABANDON_ADOGBE') {
      pose('PENALITE_ADOGBE', qui, Number(x.penalite) || 0);
      pose('COMMISSION_RENDUE', qui, Number(x.commission_rendue) || 0);
    } else if (filtreClient) {
      return;
    } else if (x.type === 'INTERET_EPARGNE') {
      pose('INTERETS_EPARGNE', x.imputation || '', m + (Number(x.retenue) || 0));
    } else if (x.type === 'PRODUIT_DIVERS') {
      pose(x.categorie || 'PRODUIT_DIVERS', x.imputation || '', m);
    } else if (x.type === 'ECART_CAISSE') {
      pose(Number(x.sens) > 0 ? 'EXCEDENT_CAISSE' : 'MANQUANT_CAISSE', x.caisse, m);
    } else if (x.type === 'DEPENSE') {
      pose('DEP:' + x.categorie, x.imputation || '', m);
    } else if (x.type === 'INTERETS_EPARGNE') {
      pose('INTERETS_EPARGNE', qui, m);
    }
  });
  // 4. charges non imputées : restent à l'agence ou sont réparties entre les collecteurs (paramètre)
  var nonImput = cols[''] ? cols[''].charges : 0;
  var rep = String(o.repartition || 'AGENCE').toUpperCase();
  var listeCol = (d.collecteurs || []).slice();
  Object.keys(cols).forEach(function (l) { if (l && listeCol.indexOf(l) === -1 && (cols[l].collecte || cols[l].produits)) listeCol.push(l); });
  if (nonImput && rep !== 'AGENCE' && listeCol.length) {
    var poids = listeCol.map(function (l) {
      var c = cols[l] || { collecte: 0, produits: 0 };
      return rep === 'COLLECTE' ? c.collecte : rep === 'PRODUITS' ? c.produits : 1;
    });
    var tot = poids.reduce(function (a, b) { return a + b; }, 0);
    if (!tot) { poids = listeCol.map(function () { return 1; }); tot = listeCol.length; }
    var reste = nonImput;
    listeCol.forEach(function (l, i) {
      var part = i === listeCol.length - 1 ? reste : Math.round(nonImput * poids[i] / tot);
      reste -= part; col(l).charges_reparties += part;
    });
  }
  var t = { produits: 0, produits_en_cours: 0, charges: 0, charges_en_cours: 0 };
  natures.forEach(function (n) {
    if (n.sens === 'PRODUIT') { t.produits += n.encaisse; t.produits_en_cours += n.en_cours; } else if (n.sens !== 'STOCK') { t.charges += n.encaisse; t.charges_en_cours += n.en_cours; }
  });
  t.resultat = t.produits - t.charges;
  var listeCols = Object.keys(cols).map(function (l) {
    var c = cols[l];
    c.resultat = c.produits - c.charges - c.charges_reparties;
    return c;
  }).sort(function (a, b) { return (a.login === '') - (b.login === '') || a.login.localeCompare(b.login); });
  return { du: du, au: au, natures: natures, totaux: t, collecteurs: listeCols, repartition: rep, non_imputees: nonImput, lignes: lignes };
}

/* ---------- Format ---------- */

function agnMontant(n) {
  n = Math.round(Number(n) || 0);
  var s = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return (n < 0 ? '-' : '') + s;
}

function agnNumeroRecu(codeCollecteur, compteur) {
  var c = String(compteur);
  while (c.length < 6) c = '0' + c;
  return String(codeCollecteur) + '-' + c;
}

/* ---------- Code de sécurité du reçu (SHA-256, identique partout) ---------- */

function agnSha256Hex(texte) {
  function utf8(s) {
    var out = [];
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
      else if (c >= 0xd800 && c < 0xdc00 && i + 1 < s.length) {
        var c2 = s.charCodeAt(++i);
        var cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
        out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
      } else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return out;
  }
  var K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
  var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  var b = utf8(String(texte));
  var len = b.length * 8;
  b.push(0x80);
  while (b.length % 64 !== 56) b.push(0);
  for (var s = 56; s >= 0; s -= 8) b.push(s >= 32 ? Math.floor(len / Math.pow(2, s)) & 255 : (len >>> s) & 255);
  var w = new Array(64);
  for (var off = 0; off < b.length; off += 64) {
    for (var t = 0; t < 16; t++) w[t] = (b[off + 4 * t] << 24) | (b[off + 4 * t + 1] << 16) | (b[off + 4 * t + 2] << 8) | b[off + 4 * t + 3];
    for (t = 16; t < 64; t++) {
      var x = w[t - 15], y = w[t - 2];
      var s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
      var s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
    }
    var a = H[0], bb = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (t = 0; t < 64; t++) {
      var S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      var ch = (e & f) ^ (~e & g);
      var t1 = (h + S1 + ch + K[t] + w[t]) | 0;
      var S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      var maj = (a & bb) ^ (a & c) ^ (bb & c);
      var t2 = (S0 + maj) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = bb; bb = a; a = (t1 + t2) | 0;
    }
    H[0] = (H[0] + a) | 0; H[1] = (H[1] + bb) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
  }
  return H.map(function (v) { return ('00000000' + (v >>> 0).toString(16)).slice(-8); }).join('');
}

/** Code de contrôle imprimé dans le QR code du reçu (8 caractères). */
function agnCodeRecu(recu, montant, carteId, date, secret) {
  return agnSha256Hex([recu, Math.round(Number(montant) || 0), carteId || '', String(date).slice(0, 10), secret].join('|'))
    .slice(0, 8).toUpperCase();
}

/** Contenu du QR code : AGN|reçu|montant|date|code */
function agnQrRecu(recu, montant, carteId, date, secret) {
  return ['AGN', recu, Math.round(Number(montant) || 0), String(date).slice(0, 10), carteId || '', agnCodeRecu(recu, montant, carteId, date, secret)].join('|');
}

/** Hachage d'un mot de passe : SHA-256 répété 1000 fois avec un sel. */
function agnHashMotDePasse(motDePasse, sel) {
  var h = sel + '|' + motDePasse;
  for (var i = 0; i < 1000; i++) h = agnSha256Hex(h + sel);
  return h;
}

/** Hachage renforcé (v3.7) : 4 000 tours, préfixe « v2: ». Les anciens hachages (1 000 tours) restent lisibles et sont renouvelés à la connexion. */
function agnHashMotDePasseV2(motDePasse, sel) {
  var h = sel + '|' + motDePasse;
  for (var i = 0; i < 4000; i++) h = agnSha256Hex(h + sel + i);
  return 'v2:' + h;
}

/** Vérifie un mot de passe contre un hachage ancien ou v2 : { ok, renouveler }. */
function agnVerifierMotDePasse(motDePasse, sel, hash) {
  if (String(hash).indexOf('v2:') === 0) return { ok: agnHashMotDePasseV2(motDePasse, sel) === hash, renouveler: false };
  return { ok: agnHashMotDePasse(motDePasse, sel) === hash, renouveler: true };
}

/** Signature d'un message avec une clé secrète partagée (Maître ↔ entités, v2.0) : SHA-256 « enveloppe » répété. */
function agnSigner(cle, message) {
  var h = String(cle) + '|' + String(message) + '|' + String(cle);
  for (var i = 0; i < 50; i++) h = agnSha256Hex(String(cle) + h);
  return h;
}

/* ---------------- Tournée du collecteur (v1.7) ---------------- */

/** Distance en mètres entre deux positions GPS (formule de haversine). */
function agnDistance(lat1, lon1, lat2, lon2) {
  var R = 6371000, rad = Math.PI / 180;
  var dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

/** Jour de la semaine ISO : 1 = lundi … 7 = dimanche. */
function agnJourSemaine(iso) { var d = agnDate(iso).getUTCDay(); return d === 0 ? 7 : d; }

/** Ordre « du plus proche au plus proche » à partir d'une position ; les clients sans position vont à la fin (ordre alphabétique). */
function agnOrdreProche(clients, pos) {
  var avec = clients.filter(function (c) { return c.lat !== null && c.lat !== undefined && c.lon !== null && c.lon !== undefined; });
  var sans = clients.filter(function (c) { return avec.indexOf(c) === -1; })
    .sort(function (a, b) { return String(a.nom).localeCompare(String(b.nom)); });
  var res = [], reste = avec.slice();
  var cur = pos && pos.lat !== undefined && pos.lat !== null ? { lat: pos.lat, lon: pos.lon } : null;
  if (!cur && reste.length) cur = { lat: reste[0].lat, lon: reste[0].lon };
  while (reste.length) {
    var mi = 0, md = Infinity;
    for (var i = 0; i < reste.length; i++) {
      var d = agnDistance(cur.lat, cur.lon, reste[i].lat, reste[i].lon);
      if (d < md) { md = d; mi = i; }
    }
    var c = reste.splice(mi, 1)[0];
    c.distance = md;
    res.push(c);
    cur = { lat: c.lat, lon: c.lon };
  }
  return res.concat(sans);
}

/**
 * Tournée du jour d'un collecteur.
 * e = { jour, clients: [{id, nom, lat, lon, jours_passage, attendu, retard_echeances}], visites: [{client_id, jour, statut, promesse_pour, saisi}],
 *       payes: {clientId: true}, pos: {lat, lon}|null, memo: [clientId…], ordre: 'COLLECTEUR_PROPOSITION_GPS'|'MANUEL', retards_en_tete, jours_retard_alerte }
 * Retourne { lignes: [{id, nom, statut, raison, attendu, distance}], resume: {attendu, nb_a_faire, nb_payes, nb_absents, nb_promesses} }
 */
function agnTournee(e) {
  var jour = e.jour, sem = agnJourSemaine(jour);
  var alerte = Number(e.jours_retard_alerte) || 2;
  var derniere = {};
  (e.visites || []).forEach(function (v) {
    var k = v.client_id, ex = derniere[k];
    if (!ex || String(v.jour) + String(v.saisi || '') >= String(ex.jour) + String(ex.saisi || '')) derniere[k] = v;
  });
  var aFaire = [], payes = [], absents = [], futures = [];
  e.clients.forEach(function (c) {
    var v = derniere[c.id];
    var promesseFuture = v && v.statut === 'PROMESSE' && v.promesse_pour > jour;
    var promesseDue = v && v.statut === 'PROMESSE' && v.promesse_pour <= jour;
    var enRetard = Number(c.retard_echeances) >= alerte;
    var ligne = { id: c.id, nom: c.nom, lat: c.lat, lon: c.lon, attendu: Number(c.attendu) || 0, raison: 'NORMAL', statut: 'A_FAIRE', distance: null,
      promesse_pour: promesseFuture || promesseDue ? v.promesse_pour : '' };
    if (e.payes && e.payes[c.id]) { ligne.statut = 'PAYE'; payes.push(ligne); return; }
    if (promesseFuture) { ligne.statut = 'PROMESSE_FUTURE'; futures.push(ligne); return; }
    var jours = String(c.jours_passage || '').split(',').filter(function (x) { return x; });
    var jourDePassage = jours.length === 0 || jours.indexOf(String(sem)) !== -1;
    if (!jourDePassage && !enRetard && !promesseDue) return;
    if (v && v.statut === 'ABSENT' && v.jour === jour) { ligne.statut = 'ABSENT'; absents.push(ligne); return; }
    if (promesseDue) ligne.raison = 'PROMESSE';
    else if (enRetard) ligne.raison = 'RETARD';
    aFaire.push(ligne);
  });
  var ordonnees;
  var memo = e.memo || [];
  if (memo.length) {
    var rang = {};
    memo.forEach(function (id, i) { rang[id] = i; });
    var connus = aFaire.filter(function (l) { return rang[l.id] !== undefined; }).sort(function (a, b) { return rang[a.id] - rang[b.id]; });
    var nouveaux = aFaire.filter(function (l) { return rang[l.id] === undefined; });
    ordonnees = connus.concat(e.ordre === 'MANUEL' ? nouveaux.sort(function (a, b) { return String(a.nom).localeCompare(String(b.nom)); }) : agnOrdreProche(nouveaux, e.pos));
  } else if (e.ordre === 'MANUEL') {
    ordonnees = aFaire.sort(function (a, b) { return String(a.nom).localeCompare(String(b.nom)); });
  } else {
    var tete = e.retards_en_tete === false ? [] : aFaire.filter(function (l) { return l.raison !== 'NORMAL'; });
    var reste = aFaire.filter(function (l) { return tete.indexOf(l) === -1; });
    var t = agnOrdreProche(tete, e.pos);
    ordonnees = t.concat(agnOrdreProche(reste, e.pos));
  }
  var lignes = ordonnees.concat(absents, payes);
  var attendu = 0;
  ordonnees.concat(absents, payes).forEach(function (l) { attendu += l.attendu; });
  return { lignes: lignes, futures: futures,
    resume: { attendu: attendu, nb_a_faire: ordonnees.length, nb_payes: payes.length, nb_absents: absents.length, nb_promesses: futures.length } };
}

/* ---------------- Intérêts sur l'épargne et score client (v1.8) ---------------- */

/**
 * Base de calcul des intérêts d'un client sur une période [du, au] (dates AAAA-MM-JJ).
 * events = [{date, delta}] : mouvements du compte épargne. base : SOLDE_MINIMUM (plus bas solde de fin de journée) ou SOLDE_MOYEN.
 */
function agnBaseInteret(events, du, au, base, plafond) {
  var cur = 0, parJour = {}, cap = Number(plafond) > 0 ? Number(plafond) : 0;
  (events || []).forEach(function (e) {
    var j = String(e.date).slice(0, 10);
    if (j < du) cur += Number(e.delta) || 0; else if (j <= au) parJour[j] = (parJour[j] || 0) + (Number(e.delta) || 0);
  });
  var mini = Infinity, somme = 0, n = 0, fin = 0, d = du;
  while (d <= au) {
    cur += parJour[d] || 0;
    var c = cap && cur > cap ? cap : cur;   // v5.37 : le solde pris en compte est plafonné
    if (c < mini) mini = c;
    somme += c; n++; fin = c;
    d = agnAjouterJours(d, 1);
  }
  if (!n) return 0;
  var b = String(base).toUpperCase();
  return Math.max(0, b === 'SOLDE_MOYEN' ? Math.round(somme / n) : b === 'SOLDE_FIN' ? fin : mini);
}

/** v5.37 : paliers « 100000=2;500000=3;=4 » (limite=taux %, dernière limite vide = au-delà). Retourne [{jusqua (null = au-delà), taux}]. */
function agnPaliers(s) {
  var r = [];
  String(s || '').split(';').forEach(function (e) {
    e = e.trim(); if (!e) return;
    var p = e.split('='), lim = String(p[0]).trim(), t = Number(String(p[1]).replace(',', '.'));
    if (p.length !== 2 || isNaN(t) || t < 0) return;
    r.push({ jusqua: lim === '' ? null : Number(lim), taux: t });
  });
  return r;
}
/** Message d'erreur si les paliers sont mal écrits, sinon ''. */
function agnPaliersErreur(s) {
  s = String(s || '').trim(); if (!s) return '';
  var morceaux = s.split(';').map(function (e) { return e.trim(); }).filter(Boolean), pal = agnPaliers(s), prec = 0;
  if (pal.length !== morceaux.length) return 'Paliers : écrivez « limite=taux » séparés par des points-virgules, par exemple 100000=2;=4';
  for (var i = 0; i < pal.length; i++) {
    if (pal[i].jusqua === null) { if (i !== pal.length - 1) return 'Paliers : seul le dernier peut avoir une limite vide'; continue; }
    if (!(pal[i].jusqua > prec)) return 'Paliers : les limites doivent être croissantes';
    prec = pal[i].jusqua;
  }
  return '';
}

/**
 * Intérêts : p = {base, taux (% annuel), nbMois, soldeMin, retenuePct, arrondi}.
 * v5.37 (facultatif) : paliers (agnPaliers, par tranches), baseJours (360 ou 365) avec jours (jours réels de la période) ; sans eux, mois simplifié nbMois/12.
 * Arrondi au multiple le plus proche.
 */
function agnInteret(p) {
  var base = Number(p.base) || 0;
  var res = { base: base, brut: 0, retenue: 0, net: 0 };
  var pal = p.paliers && p.paliers.length ? p.paliers : null;
  if (!(base > 0) || base < (Number(p.soldeMin) || 0) || (!pal && !(Number(p.taux) > 0))) return res;
  var arr = Number(p.arrondi) > 0 ? Number(p.arrondi) : 1;
  var bj = Number(p.baseJours), facteur = (bj === 360 || bj === 365) && Number(p.jours) > 0 ? Number(p.jours) / bj : (Number(p.nbMois) || 1) / 12;
  var annuel = 0;
  if (pal) {
    var prec = 0;
    for (var i = 0; i < pal.length && base > prec; i++) {
      var haut = pal[i].jusqua === null ? Infinity : pal[i].jusqua, dernier = i === pal.length - 1;
      var fin = dernier ? base : Math.min(base, haut);
      annuel += Math.max(0, fin - prec) * pal[i].taux / 100;
      prec = haut;
    }
  } else annuel = base * Number(p.taux) / 100;
  var brut = Math.round(annuel * facteur / arr) * arr;
  var ret = Math.round(brut * (Number(p.retenuePct) || 0) / 100);
  res.brut = brut; res.retenue = ret; res.net = brut - ret;
  return res;
}

var AGN_SCORE_DEFAUT = { poids_regularite: 50, poids_carte: 5, cartes_max: 20, poids_anciennete: 10, anciennete_mois: 24, penalite_retard: 3, penalite_dette: 10,
  seuil_a: 80, seuil_b: 60, seuil_c: 40, echeances_minimum: 5 };

/**
 * Score d'un client (information seulement). p = {echeances_passees, pcn, cartes_sans_dette, anciennete_mois, retard_echeances, dette}.
 * Retourne {score (null si pas assez d'échéances), niveau, detail:[{libelle, points}]}.
 */
function agnScore(p, par) {
  var q = {};
  Object.keys(AGN_SCORE_DEFAUT).forEach(function (k) { q[k] = par && par[k] !== undefined && par[k] !== '' && !isNaN(Number(par[k])) ? Number(par[k]) : AGN_SCORE_DEFAUT[k]; });
  var ech = Number(p.echeances_passees) || 0;
  if (ech < q.echeances_minimum) return { score: null, niveau: '', detail: [], message: 'Pas encore assez d\'historique (' + ech + ' échéance(s) sur ' + q.echeances_minimum + ')' };
  var reg = Math.min(1, (Number(p.pcn) || 0) / ech);
  var detail = [];
  detail.push({ libelle: 'Régularité (' + Math.min(Number(p.pcn) || 0, ech) + ' versées sur ' + ech + ' échues)', points: Math.round(reg * q.poids_regularite) });
  var nc = Number(p.cartes_sans_dette) || 0;
  detail.push({ libelle: 'Cartes terminées sans dette (' + nc + ')', points: Math.min(q.cartes_max, nc * q.poids_carte) });
  var am = Number(p.anciennete_mois) || 0;
  detail.push({ libelle: 'Ancienneté (' + am + ' mois)', points: Math.round(Math.min(am, q.anciennete_mois) / q.anciennete_mois * q.poids_anciennete) });
  var re = Number(p.retard_echeances) || 0;
  if (re) detail.push({ libelle: 'Retard actuel (' + re + ' échéance(s))', points: -re * q.penalite_retard });
  if (Number(p.dette) > 0) detail.push({ libelle: 'Dette en cours', points: -q.penalite_dette });
  var total = detail.reduce(function (t, d) { return t + d.points; }, 0);
  total = Math.max(0, Math.min(100, total));
  return { score: total, niveau: total >= q.seuil_a ? 'A' : total >= q.seuil_b ? 'B' : total >= q.seuil_c ? 'C' : 'D', detail: detail };
}

/* ---------------- Écritures comptables (v1.9) ---------------- */

/** Lit un plan « CODE=compte;CODE=compte » en objet. */
function agnPlanComptable(texte) {
  var plan = {};
  String(texte || '').split(/[;\n]+/).forEach(function (x) {
    var i = x.indexOf('=');
    if (i > 0) plan[x.slice(0, i).trim().toUpperCase()] = x.slice(i + 1).trim();
  });
  return plan;
}

/* ---------- Horaire d'activité d'un groupe (v5.43) ---------- */
var AGN_JOURS_HORAIRE = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
/** Plage « HH:MM-HH:MM » valide (début < fin) ou vide. */
function agnPlageValide(t) {
  t = String(t || '').trim();
  if (!t) return true;
  var m = /^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/.exec(t);
  return !!m && (m[1] + m[2]) < (m[3] + m[4]);
}
/**
 * État d'un groupe à un instant. horaire : { actif: 'OUI'|'NON', j: [7 plages, lundi d'abord] } ; maintenant : 'yyyy-MM-dd HH:mm:ss'.
 * Retourne { ouvert, plage, ferme_dans_min (si ouvert et fermeture dans 15 min au plus), prochaine ('mardi 07:00', si fermé) }.
 */
function agnHoraireEtat(horaire, maintenant) {
  if (!horaire || String(horaire.actif).toUpperCase() !== 'OUI') return { ouvert: true, plage: '' };
  var j = horaire.j || [], d = agnDate(String(maintenant).slice(0, 10)), hm = String(maintenant).slice(11, 16);
  var idx = (d.getUTCDay() + 6) % 7, plage = String(j[idx] || '');
  if (plage && hm >= plage.slice(0, 5) && hm < plage.slice(6, 11)) {
    var fin = plage.slice(6, 11), min = (Number(fin.slice(0, 2)) * 60 + Number(fin.slice(3))) - (Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3)));
    return { ouvert: true, plage: plage, ferme_dans_min: min <= 15 ? min : 0, fin: fin };
  }
  for (var k = 0; k < 8; k++) {
    var i2 = (idx + k) % 7, p2 = String(j[i2] || '');
    if (p2 && (k > 0 || hm < p2.slice(0, 5))) return { ouvert: false, plage: plage, prochaine: (k === 0 ? 'aujourd\'hui' : k === 1 ? 'demain' : AGN_JOURS_HORAIRE[i2]) + ' ' + p2.slice(0, 5) };
  }
  return { ouvert: false, plage: plage, prochaine: '' };
}

/* ---------- États périodiques à l'autorité de contrôle (v5.42) ---------- */
/** Correspondance par défaut : compte de l'application -> poste du plan comptable des SFD (à faire valider par le comptable). */
var AGN_CORRESPONDANCE_SFD = [   // v6.02 : numéros du SYSCOHADA révisé
  ['571', '1011', 'Billets et monnaies'], ['47122', '253', 'Comptes d\'épargne à régime spécial'], ['47121', '255', 'Autres dépôts reçus'],
  ['47123', '332', 'Créditeurs divers'], ['47124', '332', 'Créditeurs divers (frais à encaisser)'], ['47125', '332', 'Créditeurs divers (tontine de groupe)'], ['4478', '332', 'Créditeurs divers'],
  ['47112', '202', 'Crédits à court terme'], ['47113', '202', 'Crédits à court terme'], ['7712', '7021', 'Intérêts sur crédits aux membres ou clients'],
  ['7061', '70293', 'Autres commissions'], ['70616', '709', 'Autres produits d\'exploitation financière'], ['7011', '711', 'Ventes'], ['758', '72', 'Produits divers d\'exploitation'],
  ['6741', '602', 'Charges sur opérations avec les clients'], ['6011', '611', 'Achats'], ['3111', '322', 'Stocks de marchandises'],
  ['658', '623', 'Charges diverses d\'exploitation'], ['661', '64', 'Charges de personnel'],
  ['663', '64', 'Charges de personnel'], ['622', '621', 'Services extérieurs'], ['624', '621', 'Services extérieurs'], ['618', '622', 'Autres services extérieurs'],
  ['628', '622', 'Autres services extérieurs'], ['605', '611', 'Achats'], ['604', '611', 'Achats']
];

/**
 * États SFD d'une période. ecritures : journal complet depuis l'origine jusqu'à « au » (agnEcritures) ;
 * table : [{compte, poste, libelle}]. Produits et charges : période du..au ; bilan : soldes cumulés.
 * Un compte sans correspondance (plus long préfixe) va dans le poste « NC » (Non classé) avec une alerte.
 */
function agnEtatSfd(ecritures, table, du, au) {
  var map = {};
  (table || []).forEach(function (r) { if (r.compte && r.poste) map[String(r.compte).trim()] = { poste: String(r.poste).trim(), libelle: r.libelle || '' }; });
  var cherche = function (c) {
    c = String(c || '');
    for (var n = c.length; n > 0; n--) { var x = map[c.slice(0, n)]; if (x) return x; }
    return null;
  };
  var R = {}, B = {}, nc = {}, resCumul = 0, arr = function (x) { return Math.round(x * 100) / 100; };
  (ecritures || []).forEach(function (e) {
    var c = String(e.compte || ''), d = Number(e.debit) || 0, k = Number(e.credit) || 0, cl = c.charAt(0);
    var res = cl === '6' || cl === '7';
    if (res) resCumul += k - d;
    if (res && (e.date < du || e.date > au)) return;
    var m = cherche(c), poste = m ? m.poste : 'NC', lib = m ? m.libelle : 'Non classé';
    if (!m) { nc[c || '?'] = (nc[c || '?'] || 0) + (res ? (cl === '7' ? k - d : d - k) : d - k); }
    var cible = res ? R : B, o = cible[poste] = cible[poste] || { poste: poste, libelle: lib, debit: 0, credit: 0, sens: cl === '7' ? 'PRODUIT' : 'CHARGE' };
    o.debit += d; o.credit += k;
  });
  var liste = function (h) { return Object.keys(h).sort().map(function (k) { return h[k]; }); };
  var produits = [], charges = [], actif = [], passif = [], tp = 0, tc = 0, ta = 0, tpa = 0;
  liste(R).forEach(function (o) {
    var net = o.sens === 'PRODUIT' ? o.credit - o.debit : o.debit - o.credit;
    (o.sens === 'PRODUIT' ? produits : charges).push({ poste: o.poste, libelle: o.libelle, montant: arr(net) });
    if (o.sens === 'PRODUIT') tp += net; else tc += net;
  });
  liste(B).forEach(function (o) {
    var s = o.debit - o.credit;
    if (s >= 0) { actif.push({ poste: o.poste, libelle: o.libelle, montant: arr(s) }); ta += s; }
    else { passif.push({ poste: o.poste, libelle: o.libelle, montant: arr(-s) }); tpa += -s; }
  });
  if (arr(resCumul)) { if (resCumul >= 0) { passif.push({ poste: 'RES', libelle: 'Résultat cumulé', montant: arr(resCumul) }); tpa += resCumul; }
    else { actif.push({ poste: 'RES', libelle: 'Résultat cumulé (perte)', montant: arr(-resCumul) }); ta += -resCumul; } }
  var anomalies = Object.keys(nc).map(function (c) { return { compte: c, montant: arr(nc[c]), message: 'Compte ' + c + ' sans correspondance SFD : classé « Non classé »' }; });
  return { du: du, au: au, produits: produits, charges: charges, total_produits: arr(tp), total_charges: arr(tc), resultat: arr(tp - tc),
    actif: actif, passif: passif, total_actif: arr(ta), total_passif: arr(tpa), anomalies: anomalies };
}

/**
 * Journal des écritures d'une période. Les produits et charges viennent du suivi par nature (agnSuivi, lignes détaillées) :
 * la comptabilité et le suivi ne peuvent donc pas se contredire. Chaque écriture est équilibrée par construction ;
 * la contrepartie est le compte du client (tontine, épargne ou acompte de carnet).
 * ops : toutes les opérations ; lignes : suivi.lignes ; natures : suivi.natures [{code, sens, compte, libelle}].
 * ctx.attente_depuis (v6.00) : à partir de cette date, le client est débité du frais entier ; la part non payée attend dans FRAIS_A_ENCAISSER
 *   et le produit n'est compté que payé. ctx.reprise : [{date, compte, montant}] (débit positif), écritures de passage à cette méthode.
 */
function agnEcritures(ops, lignes, natures, planTexte, du, au, ctx) {
  var plan = agnPlanComptable(planTexte);
  // postes absents du plan de l'agence : numéros du SYSCOHADA révisé (v6.02)
  [['CREDIT_CARTE', '47112'], ['PRET', '47113'], ['FRAIS_LIGNE', '70610'], ['PENALITE_PLAN', '70616'], ['PENALITE_ADOGBE', '70616'], ['FRAIS_CREDIT', '70618'], ['FRAIS_PRET', '70618'], ['PENALITE_PRET', '70618'], ['INTERETS_PRET', '7712'],
    ['VENTE_ADOGBE', '7011'], ['COUT_ADOGBE', '6011'], ['STOCK_ADOGBE', '3111'], ['COMMISSION_RENDUE', '6588'], ['FRAIS_A_ENCAISSER', '47124'], ['REPRISE', '47118']].forEach(function (d) { if (!plan[d[0]]) plan[d[0]] = d[1]; });
  var cpt = function (k, defaut) { return plan[k] || defaut || ''; };
  var natPar = {};
  (natures || []).forEach(function (n) { natPar[n.code] = n; });
  // lignes du suivi : à l'inscription, à l'annulation (signe rétabli : l'écriture entière est inversée plus bas), et suites datées (paiement d'un frais, commission reprise)
  var ligneOp = {}, ligneAnn = {}, coursOp = {}, coursAnn = {}, suites = [], opDe = {};
  (lignes || []).forEach(function (l) {
    if (!l.guid) return;
    var a = Number(l.encaisse) || Number(l.repris) || 0, c = Number(l.cours0) || 0;
    if (l.suite) { suites.push(l); return; }
    var L = l.annul ? ligneAnn : ligneOp, C = l.annul ? coursAnn : coursOp, sg = l.annul ? -1 : 1;
    if (a) (L[l.guid] = L[l.guid] || []).push({ nature: l.nature, encaisse: sg * a });
    if (c) C[l.guid] = (C[l.guid] || 0) + sg * c;
  });
  var compteNature = function (code) {
    var n = natPar[code];
    if (n && n.compte) return String(n.compte);
    if (plan[code]) return plan[code];
    return n && n.sens === 'CHARGE' ? cpt('CHARGE_DEFAUT') : cpt('PRODUIT_DEFAUT');
  };
  var sousRegle = {};
  (ops || []).forEach(function (o) { if (o.ref_guid) sousRegle[o.ref_guid + '|' + o.type] = true; });
  var ecr = [], anomalies = [], tdeb = 0, tcre = 0;
  var TYPES = { COTISATION: 1, ACOMPTE_CARNET: 1, FRAIS_OUVERTURE: 1, FRAIS_CARNET: 1, FRAIS_LIGNE: 1, REGLEMENT_FRAIS: 1, DEBOURSEMENT: 1, DEPENSE: 1, PRODUIT_DIVERS: 1, ECART_CAISSE: 1, RETRAIT_EPARGNE: 1, INTERET_EPARGNE: 1, CREDIT_CARTE: 1, REMBOURSEMENT_CREDIT: 1, PRET_ACCORD: 1, PRET_RETRAIT: 1, REMBOURSEMENT_PRET: 1, VERSEMENT_PLAN: 1, LIVRAISON_ADOGBE: 1, ABANDON_ADOGBE: 1, SOLDE_OUVERTURE: 1, ANNULATION: 1 };
  var depuis = String((ctx && ctx.attente_depuis) || ''), enfants = {};
  (ops || []).forEach(function (o) { opDe[o.guid] = o; if (depuis && o.ref_guid && agnEstFrais(o.type) && agnComptee(o)) (enfants[o.ref_guid] = enfants[o.ref_guid] || []).push(o); });
  var poser = function (lg, guid, recu) {
    var sd = 0, sc = 0; lg.forEach(function (l) { sd += l.debit; sc += l.credit; ecr.push(l); }); tdeb += sd; tcre += sc;
    if (Math.abs(sd - sc) > 0.005) anomalies.push({ guid: guid, recu: recu, message: 'Écriture déséquilibrée : débit ' + sd + ', crédit ' + sc });
  };
  var inverser = function (lg, annul) { if (annul) lg.forEach(function (l) { l.debit = l.debit ? -l.debit : 0; l.credit = l.credit ? -l.credit : 0; l.libelle = 'Annulation : ' + l.libelle; }); };
  agnEvenements(ops).forEach(function (ev) {
    var o = ev.o, annul = ev.s < 0, rep = agnReprise(o);
    // une donnée reprise d'une ancienne application est comptabilisée le jour de sa reprise
    var j = String(rep && !annul && o.date_serveur ? o.date_serveur : ev.date).slice(0, 10);
    var neuf = !!depuis && j >= depuis;   // v6.00
    if (!(TYPES[o.type] || (neuf && o.type === 'CONSTAT_FRAIS') || (o.type === 'REMBOURSEMENT_AVANCE' && (neuf || Number(o.retenue)))) || j < du || j > au) return;
    var mesLignes = (annul ? ligneAnn : ligneOp)[o.guid] || [], monCours = (annul ? coursAnn : coursOp)[o.guid] || 0;
    var m = Number(o.montant) || 0, piece = o.recu || String(o.guid).slice(0, 12);
    var mm = o.moyen && o.moyen !== 'ESPECES';
    var journal = mm ? 'MM' : (o.caisse ? 'CAI' : 'OD');
    var libelleBase = (o.motif ? String(o.motif).split(' | ')[0] : '') || o.type;
    var lg = [];
    var ajout = function (compte, deb, cre, libelle) {
      deb = Math.round(deb * 100) / 100; cre = Math.round(cre * 100) / 100;
      if (!deb && !cre) return;
      if (!compte) anomalies.push({ guid: o.guid, recu: piece, message: 'Compte non défini pour : ' + libelle });
      lg.push({ date: j, journal: journal, piece: piece, compte: compte, libelle: libelle, debit: deb, credit: cre });
    };
    if (rep && o.type === 'COTISATION') {   // reprise : l'argent et les commissions de l'ancienne application ne sont pas ceux de l'agence, seul le solde du client entre
      var cR = { COM_TONTINE: 0, COM_EPARGNE: 0 }; mesLignes.forEach(function (l) { cR[l.nature] += l.encaisse; });
      var rT = (Number(o.part_tontine) || 0) + (Number(o.dette_tontine) || 0) - cR.COM_TONTINE, rE = (Number(o.part_epargne) || 0) + (Number(o.dette_epargne) || 0) - cR.COM_EPARGNE;
      journal = 'OD'; var solde = function (compte, v, lib) { ajout(compte, v < 0 ? -v : 0, v > 0 ? v : 0, lib); };
      solde(cpt('REPRISE'), -(rT + rE), 'Reprise de l\'ancienne application'); solde(cpt('TONTINE'), rT, 'Tontine reprise'); solde(cpt('EPARGNE'), rE, 'Épargne reprise');
      inverser(lg, annul); poser(lg, o.guid, piece); return;
    }
    var D = 0, C = 0;
    var suivre = function (deb, cre) { D += deb; C += cre; };
    if (o.type === 'ANNULATION') {   // v6.03 : après un remboursement de prêt annulé, les suivants couvrent d'autres échéances
      var corr = 0; mesLignes.forEach(function (l) { corr += l.encaisse; }); if (!corr && !mesLignes.length) return;
      journal = 'OD'; ajout(cpt('PRET'), corr, 0, 'Capital du prêt : répartition corrigée après annulation');
      mesLignes.forEach(function (l) { ajout(compteNature(l.nature), 0, l.encaisse, (natPar[l.nature] ? natPar[l.nature].libelle : l.nature) + ' : répartition corrigée après annulation'); });
      poser(lg, o.guid, piece); return;
    }
    // trésorerie
    var sens = Number(o.sens) || 0;
    if (sens && (mm || o.caisse)) {
      var ct = mm ? cpt('MOBILE_MONEY') : cpt('CAISSE');
      ajout(ct, sens > 0 ? m : 0, sens < 0 ? m : 0, (mm ? 'Mobile money ' + o.moyen + ' ' + (o.reference || '') : 'Caisse') + ' - ' + o.type);
      suivre(sens > 0 ? m : 0, sens < 0 ? m : 0);
    }
    // produits et charges
    var pe = 0, comE = 0, comT = 0;
    mesLignes.forEach(function (l) {
      var n = natPar[l.nature], charge = n ? (n.sens === 'CHARGE' || n.sens === 'STOCK') : String(l.nature).indexOf('DEP:') === 0;
      var a = Number(l.encaisse) || 0;
      if (l.nature === 'COM_EPARGNE') comE += a; if (l.nature === 'COM_TONTINE') comT += a;
      var lib = (n ? n.libelle : l.nature) + ' - ' + o.type;
      if (o.type === 'INTERET_EPARGNE') return;   // traité plus bas (brut)
      ajout(compteNature(l.nature), charge ? a : 0, charge ? 0 : a, lib);
      suivre(charge ? a : 0, charge ? 0 : a);
    });
    if (o.type === 'DEBOURSEMENT' && Number(o.retenue_credit)) {
      var rcP = Number(o.retenue_credit) - (Number(o.frais_credit) || 0);
      ajout(cpt('CREDIT_CARTE'), 0, rcP, 'Crédit retenu au déboursement');
      suivre(0, rcP);
    }
    var cptO = String(o.compte || '').toUpperCase(), cptC = (String(o.imputation) === 'EPARGNE' || cptO === 'EPARGNE') ? cpt('EPARGNE') : cpt('TONTINE');
    var signe = function (compteS, debit, lib) { ajout(compteS, debit > 0 ? debit : 0, debit < 0 ? -debit : 0, lib); };
    // v6.00 : part des frais et retenues pas encore payée par le client (son compte est débité, le produit attend)
    if (neuf && monCours && String(o.categorie) !== 'CONSTATE' && (o.type === 'DEBOURSEMENT' ? cptO === 'EPARGNE' : agnEstFrais(o.type))) {
      ajout(cpt('FRAIS_A_ENCAISSER'), 0, monCours, 'Frais à encaisser'); suivre(0, monCours);
    }
    if (neuf && o.type === 'CONSTAT_FRAIS') {
      var mc = String(o.categorie) === 'ANNULE' ? -m : m;
      signe(cptC, mc, mc > 0 ? 'Frais constaté' : 'Frais constaté annulé'); signe(cpt('FRAIS_A_ENCAISSER'), -mc, 'Frais à encaisser');
    } else if (o.type === 'REMBOURSEMENT_AVANCE') {
      ajout(cpt('EPARGNE'), C - D, 0, 'Frais de remboursement d\'avance');   // v6.01
      if (neuf) { ajout(cpt('EPARGNE'), m, 0, 'Avance remboursée par l\'épargne'); ajout(cpt('TONTINE'), 0, m, 'Avance remboursée par l\'épargne'); }
    } else if (neuf && agnEstFrais(o.type) && String(o.categorie) === 'CONSTATE') {
      // frais déjà constaté : le paiement libère l'attente ; s'il est payé à part, l'argent passe par le compte du client
      if (D) ajout(cptC, 0, D, 'Paiement du frais constaté');
      ajout(cpt('FRAIS_A_ENCAISSER'), C, 0, 'Frais payé');
    } else if (neuf && o.type === 'DEBOURSEMENT') {
      var tot = C - D, dE = (cptO === 'EPARGNE' ? Number(o.retenue) || 0 : 0) + (Number(o.report_dette) || 0) + (Number(o.epargne_restituee) || 0) - (Number(o.dette_epargne) || 0) - (Number(o.tontine_vers_epargne) || 0);
      signe(cpt('EPARGNE'), dE, 'Mouvement du compte épargne au déboursement'); signe(cpt('TONTINE'), tot - dE, 'Tontine déboursée');
    } else if (o.type === 'SOLDE_OUVERTURE') {
      // v6.08 : montant négatif = solde envoyé à l'agence qui reprend le client, écriture inverse de la sienne
      if (m < 0) { ajout(cpt('EPARGNE'), -m, 0, 'Épargne transférée'); ajout(cpt('REPRISE'), 0, -m, 'Épargne transférée à une autre agence'); }
      else { ajout(cpt('REPRISE'), m, 0, 'Épargne reprise d\'une autre agence'); ajout(cpt('EPARGNE'), 0, m, 'Épargne reprise'); }
    } else if (o.type === 'INTERET_EPARGNE') {
      var ret = Number(o.retenue) || 0;
      ajout(compteNature('INTERETS_EPARGNE'), m + ret, 0, 'Intérêts sur dépôts');
      ajout(cpt('EPARGNE'), 0, m, 'Intérêts crédités au client');
      ajout(cpt('RETENUE_INTERETS'), 0, ret, 'Retenue sur intérêts');
      suivre(m + ret, m + ret);
    } else if (o.type === 'LIVRAISON_ADOGBE') {
      var tl = Number(o.part_tontine) || 0, cl = Number(o.cout_adogbe) || 0;
      ajout(cpt('TONTINE'), tl, 0, 'Tontine livrée en bouquet');
      ajout(cpt('STOCK_ADOGBE'), 0, cl, 'Sortie du stock adogbè au CUMP');
      suivre(tl, cl);
    } else {
      // contrepartie : comptes des clients
      var B = Math.round((D - C) * 100) / 100;      // > 0 : il manque un crédit ; < 0 : il manque un débit
      var compte = String(o.compte || '').toUpperCase();
      var parts = [];
      if (B > 0) {
        if (o.type === 'COTISATION') {
          var e = Math.max(0, (Number(o.part_epargne) || 0) - comE + (Number(o.dette_epargne) || 0));
          var reste = Math.max(0, m - (Number(o.part_tontine) || 0) - (Number(o.part_epargne) || 0) - (Number(o.dette_tontine) || 0) - (Number(o.dette_epargne) || 0));
          var ac = (sousRegle[o.guid + '|FRAIS_CARNET'] || sousRegle[o.guid + '|FRAIS_OUVERTURE'] || sousRegle[o.guid + '|FRAIS_LIGNE']) ? Math.min(reste, B) : 0;
          if (neuf && ac > 0) {   // v6.00 : le versement paie un frais déjà constaté : crédit du compte client, plus d'acompte
            var kT = 0, kE = 0;
            (enfants[o.guid] || []).forEach(function (f) { if (String(f.categorie) === 'CONSTATE') { if (String(f.imputation) === 'EPARGNE') kE += Number(f.montant) || 0; else kT += Number(f.montant) || 0; } });
            kT = Math.min(kT, ac); kE = Math.min(kE, ac - kT); ac -= kT + kE; e += kE;
          }
          var ee = Math.min(e, B - ac);
          parts.push([cpt('EPARGNE'), ee, 'Compte épargne du client'], [cpt('ACOMPTE_CARNET'), ac, 'Acompte de carnet'], [cpt('TONTINE'), B - ee - ac, 'Compte tontine du client']);
        } else if (o.type === 'ACOMPTE_CARNET') parts.push(neuf && String(o.categorie) === 'CONSTATE' ? [cpt('TONTINE'), B, 'Acompte sur le carnet constaté'] : [cpt('ACOMPTE_CARNET'), B, 'Acompte de carnet']);
        else if (o.type === 'REMBOURSEMENT_CREDIT') parts.push([cpt('CREDIT_CARTE'), B, 'Remboursement du crédit']);
        else if (o.type === 'REMBOURSEMENT_PRET') parts.push([cpt('PRET'), B, 'Capital du prêt remboursé']);
        else if (o.type === 'VERSEMENT_PLAN') parts.push([cpt('EPARGNE'), B, 'Épargne planifiée du client']);
        else parts.push([compte === 'EPARGNE' ? cpt('EPARGNE') : cpt('TONTINE'), B, 'Compte du client']);
        parts.forEach(function (x) { ajout(x[0], 0, x[1], x[2]); });
      } else if (B < 0) {
        var A = -B;
        if (agnEstFrais(o.type) && !sens && !compte.match(/TONTINE|EPARGNE/)) parts.push([cpt('ACOMPTE_CARNET'), A, 'Acompte de carnet soldé']);
        else if (o.type === 'CREDIT_CARTE') parts.push([cpt('CREDIT_CARTE'), A, 'Crédit accordé sur carte']);
        else if (o.type === 'PRET_RETRAIT') parts.push([cpt('PRET'), A, 'Prêt remis au client']);
        else if (o.type === 'PRET_ACCORD') parts.push([cpt('PRET'), A, 'Frais de dossier ajoutés au prêt']);
        else if (o.type === 'DEBOURSEMENT') {
          var rEp = compte === 'EPARGNE' ? Math.min(A, Math.max(0, (Number(o.retenue) || 0) - monCours)) : 0;
          parts.push([cpt('EPARGNE'), rEp, 'Retenues prises sur l\'épargne'], [cpt('TONTINE'), A - rEp, 'Tontine déboursée']);
        } else if (o.type === 'RETRAIT_EPARGNE') parts.push(o.carte_id && compte === 'TONTINE' ? [cpt('TONTINE'), A, 'Retrait sur le compte tontine'] : [cpt('EPARGNE'), A, 'Retrait d\'épargne']);
        else parts.push([compte === 'EPARGNE' ? cpt('EPARGNE') : cpt('TONTINE'), A, 'Compte du client']);
        parts.forEach(function (x) { ajout(x[0], x[1], 0, x[2]); });
      }
    }
    // v6.02 : l'annulation reprend l'écriture entière, montants en négatif, à sa propre date
    inverser(lg, annul);
    poser(lg, o.guid, piece);
  });
  // paiement d'un frais inscrit plus tôt, ou commission reprise après une annulation : le produit bouge ce jour-là
  suites.forEach(function (l) {
    var j = String(l.date).slice(0, 10), o = opDe[l.guid] || {}, a = Number(l.encaisse) || Number(l.repris) || 0, com = /^COM_/.test(l.nature);
    if (j < du || j > au) return;
    var n = natPar[l.nature], lib = (n ? n.libelle : l.nature) + (com ? (a > 0 ? ' - reprise après annulation' : ' - rendue après annulation') : a > 0 ? ' - payé' : ' - de nouveau dû');
    var contre = com ? cpt(l.nature === 'COM_EPARGNE' ? 'EPARGNE' : 'TONTINE') : depuis && j >= depuis ? cpt('FRAIS_A_ENCAISSER') : cpt(String(o.compte).toUpperCase() === 'EPARGNE' ? 'EPARGNE' : 'TONTINE');
    var piece = o.recu || String(l.guid).slice(0, 12), li = function (c, d, k) { return { date: j, journal: 'OD', piece: piece, compte: c, libelle: lib, debit: d, credit: k }; };
    poser([li(contre, a, 0), li(l.repris ? cpt('REPRISE') : compteNature(l.nature), 0, a)], l.guid, piece);
  });
  ecr.sort(function (a, b) { return a.date.localeCompare(b.date); });
  ((ctx && ctx.reprise) || []).forEach(function (r) {
    var l = { date: r.date, journal: 'OD', piece: 'REPRISE', compte: r.compte, libelle: 'Passage aux frais à encaisser', debit: r.montant > 0 ? r.montant : 0, credit: r.montant < 0 ? -r.montant : 0 };
    tdeb += l.debit; tcre += l.credit; ecr.push(l);
  });
  return { ecritures: ecr, anomalies: anomalies, total_debit: Math.round(tdeb * 100) / 100, total_credit: Math.round(tcre * 100) / 100, nb: ecr.length };
}


/* ---------------- Prêt classique (v5.6) ---------------- */

/** Date + n mois (même quantième, ramené au dernier jour du mois si besoin). */
function agnAjouterMois(iso, n) {
  var y = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7)) - 1 + n, j = Number(iso.slice(8, 10));
  y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
  var dernier = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return agnIso(new Date(Date.UTC(y, m, Math.min(j, dernier))));
}

/**
 * Échéancier en annuités constantes. p = {montant, taux (% annuel), nb (mois), debut (AAAA-MM-JJ)}.
 * Les intérêts de chaque mois = reste dû × taux ÷ 12, arrondis au franc ; la dernière échéance solde le capital.
 */
function agnPretEcheancier(p) {
  var P = Math.max(0, Math.floor(Number(p.montant) || 0)), nb = Math.max(1, Math.floor(Number(p.nb) || 1)), taux = Number(p.taux) || 0, r = taux / 1200;
  var mens = P <= 0 ? 0 : (r > 0 ? Math.round(P * r / (1 - Math.pow(1 + r, -nb))) : Math.ceil(P / nb));
  var reste = P, lignes = [], totInt = 0;
  for (var n = 1; n <= nb; n++) {
    var interets = Math.round(reste * r), capital = mens - interets;
    if (n === nb || capital > reste || capital < 0) capital = reste;
    if (capital < 0) capital = 0;
    reste -= capital; totInt += interets;
    lignes.push({ n: n, date: agnAjouterMois(p.debut, n), capital: capital, interets: interets, total: capital + interets, reste: reste });
  }
  return { mensualite: mens, lignes: lignes, total: P + totInt, interets: totInt };
}

/** Pénalité d'une échéance en retard : mode POURCENT (de l'échéance, arrondi) ou FIXE ; AUCUNE par défaut. */
function agnPretPenalite(total, mode, valeur, arrondi) {
  mode = String(mode || 'AUCUNE').toUpperCase(); valeur = Number(valeur) || 0;
  if (mode === 'FIXE') return Math.round(valeur);
  if (mode === 'POURCENT') { var a = Number(arrondi) > 0 ? Number(arrondi) : 1; return Math.round(total * valeur / 100 / a) * a; }
  return 0;
}

/** Part d'intérêts et de capital contenue dans un cumul payé sur les échéances (intérêts d'abord, échéance par échéance). */
function agnPretRepartition(lignes, cumul) {
  var reste = Math.max(0, Number(cumul) || 0), i = 0, c = 0;
  lignes.forEach(function (l) {
    if (reste <= 0) return;
    var pi = Math.min(reste, l.interets); reste -= pi; i += pi;
    var pc = Math.min(reste, l.capital); reste -= pc; c += pc;
  });
  return { interets: i, capital: c };
}

/**
 * État d'un prêt à une date. p = {lignes, ops:[{date, montant}], auj, pen_mode, pen_valeur, arrondi}.
 * Les paiements couvrent d'abord les pénalités déjà dues, puis les échéances, de la plus ancienne à la plus récente.
 * Une pénalité est due une seule fois par échéance, si elle n'était pas soldée à sa date.
 * v6.08 : p.exos = [{date, montant}], pénalités exonérées : elles effacent ce qui reste dû ce jour-là.
 */
function agnPretEtat(p) {
  var lignes = p.lignes, auj = String(p.auj).slice(0, 10);
  var ops = (p.exos || []).map(function (o) { return { date: String(o.date).slice(0, 10), montant: Number(o.montant) || 0, exo: 1 }; })   // le même jour, avant les paiements : le montant exonéré est ce qui restait dû
    .concat((p.ops || []).map(function (o) { return { date: String(o.date).slice(0, 10), montant: Number(o.montant) || 0 }; }))
    .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (b.exo || 0) - (a.exo || 0); });
  var totalEch = lignes.reduce(function (t, l) { return t + l.total; }, 0);
  var paidEch = 0, paidPen = 0, penDue = 0, cum = 0, k = 0, penalites = [], excedent = 0;
  var penExo = 0, payer = function (op) {
    var m = op.montant;
    if (op.exo) { var x = Math.min(m, penDue - paidPen); penDue -= x; penExo += x; return; }
    var toPen = Math.min(m, penDue - paidPen); paidPen += toPen;
    var toEch = Math.min(m - toPen, totalEch - paidEch); paidEch += toEch; excedent += m - toPen - toEch;
  };
  lignes.forEach(function (l) {
    cum += l.total;
    while (k < ops.length && ops[k].date <= l.date) { payer(ops[k]); k++; }
    if (l.date < auj && paidEch < cum) {
      var pen = agnPretPenalite(l.total, p.pen_mode, p.pen_valeur, p.arrondi);
      if (pen > 0) { penDue += pen; penalites.push({ n: l.n, date: l.date, montant: pen }); }
    }
  });
  while (k < ops.length && ops[k].date <= auj) { payer(ops[k]); k++; }
  var attendu = 0, retardNb = 0, premiereImpayee = '', c2 = 0;
  lignes.forEach(function (l) {
    c2 += l.total;
    if (l.date <= auj) attendu = c2;
    if (l.date < auj && paidEch < c2) { retardNb++; if (!premiereImpayee) premiereImpayee = l.date; }
  });
  var retard = Math.max(0, attendu - paidEch);
  var prochaine = null, c3 = 0;
  for (var i = 0; i < lignes.length; i++) { c3 += lignes[i].total; if (c3 > paidEch) { prochaine = { n: lignes[i].n, date: lignes[i].date, a_payer: c3 - paidEch }; break; } }
  return { paye_echeances: paidEch, paye_penalites: paidPen, penalites_dues: penDue, penalite_restante: penDue - paidPen, penalite_exoneree: penExo, penalites: penalites, total_echeances: totalEch,
    reste_echeances: totalEch - paidEch, reste_du: totalEch - paidEch + (penDue - paidPen), attendu: attendu, retard: retard, nb_retard: retardNb, premiere_impayee: premiereImpayee,
    prochaine: prochaine, excedent: excedent, solde: totalEch - paidEch <= 0 && penDue - paidPen <= 0 };
}

/* v5.25 : devises sans centimes. Une agence travaille dans une seule devise (XOF par défaut), choisie par AGN Finance. */
var AGN_DEVISES = [
  { code: 'XOF', symbole: 'F', nom: 'FCFA ouest (XOF)' }, { code: 'XAF', symbole: 'F', nom: 'FCFA centre (XAF)' },
  { code: 'GNF', symbole: 'FG', nom: 'Franc guinéen (GNF)' }, { code: 'CDF', symbole: 'FC', nom: 'Franc congolais (CDF)' },
  { code: 'RWF', symbole: 'FRw', nom: 'Franc rwandais (RWF)' }, { code: 'BIF', symbole: 'FBu', nom: 'Franc burundais (BIF)' },
  { code: 'MGA', symbole: 'Ar', nom: 'Ariary (MGA)' }
];
function agnDevise(code) {
  for (var i = 0; i < AGN_DEVISES.length; i++) if (AGN_DEVISES[i].code === String(code || '').toUpperCase()) return AGN_DEVISES[i];
  return AGN_DEVISES[0];
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    AGN_DEVISES: AGN_DEVISES, agnDevise: agnDevise,
    agnDelaiBlocage: agnDelaiBlocage, agnEstNuit: agnEstNuit,
    agnDate: agnDate, agnIso: agnIso, agnAjouterJours: agnAjouterJours, agnListe: agnListe, agnTelephone: agnTelephone,
    agnEcheancier: agnEcheancier, agnEtatCarte: agnEtatCarte, agnRepartir: agnRepartir,
    agnMiseValide: agnMiseValide, agnBareme: agnBareme, agnFraisService: agnFraisService, agnPreparerCotisation: agnPreparerCotisation, agnMontant: agnMontant,
    agnCommissionPrise: agnCommissionPrise, agnCommissionParMois: agnCommissionParMois, agnNumeroRecu: agnNumeroRecu, agnCommissionsParOp: agnCommissionsParOp, agnComptee: agnComptee, agnEvenements: agnEvenements, agnCommissionsJournal: agnCommissionsJournal, agnFraisSurCompte: agnFraisSurCompte, agnSha256Hex: agnSha256Hex, agnCodeRecu: agnCodeRecu,
    agnEstFrais: agnEstFrais, agnTypeFrais: agnTypeFrais, agnFraisNormaliser: agnFraisNormaliser, agnFraisPrelever: agnFraisPrelever, agnQrRecu: agnQrRecu, agnHashMotDePasse: agnHashMotDePasse, agnHashMotDePasseV2: agnHashMotDePasseV2, agnVerifierMotDePasse: agnVerifierMotDePasse, agnSigner: agnSigner, agnCommissionsDetail: agnCommissionsDetail, agnPeriode: agnPeriode,
    agnPeriodePrecedente: agnPeriodePrecedente, agnBilletage: agnBilletage, agnGestionnaire: agnGestionnaire, agnSuivi: agnSuivi,
    agnRetenuesDeboursement: agnRetenuesDeboursement, agnDistance: agnDistance, agnJourSemaine: agnJourSemaine, agnOrdreProche: agnOrdreProche, agnTournee: agnTournee, agnEcritures: agnEcritures, agnPlanComptable: agnPlanComptable, agnBaseInteret: agnBaseInteret, agnInteret: agnInteret, agnScore: agnScore, agnAjouterMois: agnAjouterMois, agnPretEcheancier: agnPretEcheancier, agnPretPenalite: agnPretPenalite, agnPretRepartition: agnPretRepartition, agnPretEtat: agnPretEtat, AGN_SCORE_DEFAUT: AGN_SCORE_DEFAUT, AGN_NATURES_SYSTEME: AGN_NATURES_SYSTEME
  };
}
