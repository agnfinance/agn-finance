/* AGN FINANCE Web — reprise de données (module partagé)
 * Utilisé tel quel par l'écran de reprise (navigateur), par le serveur Apps Script (Reprise.gs) et par les tests (Node).
 * Une « source » est une ancienne application ; chaque source a son adaptateur qui transforme ses fichiers en enregistrements
 * AGN FINANCE avec des références (« ref ») : le serveur attribue les vrais identifiants.
 * Sources gérées : CM (Contrat Manager) et WD (WinDev AGN).
 * Dépend de calcul.js (agnEtatCarte, agnEcheancier).
 */

var AGN_REPRISE_VERSION = '1.9.0';
/** Barème des frais de service de WinDev AGN (déboursement brut → frais), modifiable par chaque agence. */
var AGN_BAREME_DEFAUT = '15000:250;30000:600;45000:1050;60000:1400;75000:1800;90000:2200;120000:2900;150000:3600;160000:3800;170000:3900;*:7300';
var AGN_REPRISE_SOURCES = {
  CM: { nom: 'Contrat Manager', fichiers: ['Client', 'Collecteur', 'Caisse', 'FicheCollecteur', 'echeancecontrat', 'LigneEcheanceContrat',
    'Compte', 'DescriptionCompte', 'TypeCompte', 'Deboursement', 'Prestations'] },
  WD: { nom: 'WinDev AGN', fichiers: ['Client', 'Employe', 'Role', 'Souscription', 'LigneSouscription', 'DetailLigneSouscription', 'Echeance',
    'Compte', 'Transaction', 'TransactionEcheance', 'LigneTransaction', 'TypeCompte', 'Service', 'Agence'] }
};

/* ---------- Petits outils ---------- */

function agnRpNb(v) {
  if (v === null || v === undefined || v === '') return 0;
  var n = Number(String(v).replace(/\s/g, '').replace(',', '.'));
  return isNaN(n) ? 0 : n;
}
function agnRpTxt(v) { return v === null || v === undefined ? '' : String(v).replace(/^\s+|\s+$/g, ''); }
function agnRpDate(v) {
  var s = agnRpTxt(v);
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '';
}
function agnRpIndex(lignes, cle) {
  var m = {};
  (lignes || []).forEach(function (l) { m[agnRpTxt(l[cle])] = l; });
  return m;
}
function agnRpGroupes(lignes, cle) {
  var m = {};
  (lignes || []).forEach(function (l) { var k = agnRpTxt(l[cle]); (m[k] = m[k] || []).push(l); });
  return m;
}

/* ---------- Contrôle des fichiers ---------- */

/** Vérifie que les fichiers attendus sont là et que les colonnes essentielles existent. Renvoie la liste des problèmes. */
function agnRepriseVerifier(source, tables) {
  var attendu = source === 'WD' ? {
    Client: ['IDClient', 'Nom'], Employe: ['IDEmploye', 'Login', 'IDRole'], Role: ['IDRole', 'Description'],
    Souscription: ['IDSouscription', 'IDService', 'IDClient', 'DateDebut'],
    LigneSouscription: ['IDLigneSouscription', 'IDSouscription', 'MiseTotal', 'DateDebut', 'IDEmploye', 'Statut', 'Resiliation', 'Cloture'],
    DetailLigneSouscription: ['IDDetailLigneSouscription', 'IDLigneSouscription', 'Mise', 'Ordre', 'IDCompte'],
    Echeance: ['IDEcheance', 'IDLigneSouscription', 'DateEcheance'],
    Compte: ['IDCompte', 'IDClient', 'IDTypeCompte', 'Solde'],
    Transaction: ['IDTransaction', 'DateTransaction', 'Statut', 'Annulation', 'OrigineTransaction'],
    TransactionEcheance: ['IDTransaction', 'Montant', 'IDDetailLigneSouscription']
  } : {
    Client: ['IDClient', 'Noncli', 'prencli'], Collecteur: ['IDColleceteur', 'nomprenomc', 'LoginCaisse'],
    FicheCollecteur: ['IDClient', 'IDecheancecontrat', 'IDColleceteur', 'Designationprest', 'Montantcotise', 'PCN', 'etatcarte', 'Cloture', 'Carnet'],
    echeancecontrat: ['IDecheancecontrat', 'datedebutech', 'nombrep'],
    LigneEcheanceContrat: ['IDecheancecontrat', 'IDCompte', 'montantperiod'],
    Compte: ['IDCompte', 'IDClient', 'IDTypeCompte', 'SoldeCompte', 'Statut']
  };
  var pb = [];
  Object.keys(attendu).forEach(function (f) {
    var lignes = tables[f];
    if (!lignes || !lignes.length) { pb.push('Fichier manquant ou vide : ' + f); return; }
    attendu[f].forEach(function (c) { if (!(c in lignes[0])) pb.push('Colonne manquante dans ' + f + ' : ' + c); });
  });
  return pb;
}

/* ---------- Agence source (v4.4) ---------- */

/**
 * Agences présentes dans les fichiers de l'ancienne application.
 * Un client appartient à l'agence de ses comptes (Compte.IDClient / Compte.IDAgence) ; en WinDev, la souscription porte aussi son agence.
 * Un collecteur appartient à l'agence de sa caisse (Contrat Manager) ou de sa fiche employé (WinDev).
 * Renvoie [{ id, nom, clients, cartes, collecteurs }], triées par identifiant. Une seule agence : rien à choisir.
 */
function agnRepriseAgences(source, tables) {
  var T = tables, ag = {};
  var wd = source === 'WD';
  var get = function (id) { id = agnRpTxt(id); return ag[id] || (ag[id] = { id: id, nom: '', clients: {}, cartes: 0, collecteurs: {} }); };
  (T.Agence || []).forEach(function (a) { var id = agnRpTxt(a.IDAgence); if (id && id !== '0') get(id).nom = agnRpTxt(a.NomAgence || a.Nom || a.Designation); });
  (T.Compte || []).forEach(function (c) {
    var cl = agnRpTxt(c.IDClient), a = agnRpTxt(c.IDAgence);
    if (a && a !== '0' && cl && cl !== '0') get(a).clients[cl] = 1;
  });
  if (wd) {
    (T.Souscription || []).forEach(function (so) {
      var a = agnRpTxt(so.IDAgence), cl = agnRpTxt(so.IDClient);
      if (a && a !== '0') { var g = get(a); if (cl && cl !== '0') g.clients[cl] = 1; }
    });
    (T.Employe || []).forEach(function (e) { var a = agnRpTxt(e.IDAgence); if (a && a !== '0') get(a).collecteurs[agnRpTxt(e.IDEmploye)] = 1; });
    var agDeClient = {};
    Object.keys(ag).forEach(function (a) { Object.keys(ag[a].clients).forEach(function (c) { agDeClient[c] = agDeClient[c] || a; }); });
    (T.Souscription || []).forEach(function (so) { var a = agDeClient[agnRpTxt(so.IDClient)]; if (a) ag[a].cartes++; });
  } else {
    (T.Caisse || []).forEach(function (c) {
      var a = agnRpTxt(c.IDAgence), col = agnRpTxt(c.IDColleceteur);
      if (a && a !== '0' && col && col !== '0') get(a).collecteurs[col] = 1;
    });
    var agCl = {};
    Object.keys(ag).forEach(function (a) { Object.keys(ag[a].clients).forEach(function (c) { agCl[c] = agCl[c] || a; }); });
    (T.FicheCollecteur || []).forEach(function (f) { var a = agCl[agnRpTxt(f.IDClient)]; if (a) ag[a].cartes++; });
  }
  var rattaches = {};
  Object.keys(ag).forEach(function (a) { Object.keys(ag[a].clients).forEach(function (c) { rattaches[c] = 1; }); });
  var liste = Object.keys(ag).sort(function (x, y) { return Number(x) - Number(y) || (x < y ? -1 : 1); }).map(function (id) {
    var g = ag[id];
    return { id: id, nom: g.nom, clients: Object.keys(g.clients).length, cartes: g.cartes, collecteurs: Object.keys(g.collecteurs).length };
  });
  liste.sans_agence = (T.Client || []).filter(function (c) { return !rattaches[agnRpTxt(c.IDClient)]; }).length;
  return liste;
}

/** Ne garde, dans les fichiers, que les données de l'agence source choisie (les tables non listées restent entières : types, rôles, barèmes). */
function agnRepriseFiltrerAgence(source, tables, idAgence) {
  var T = tables, id = agnRpTxt(idAgence), R = {};
  Object.keys(T).forEach(function (k) { R[k] = T[k]; });
  var egal = function (v) { return agnRpTxt(v) === id; };
  var clients = {};
  (T.Compte || []).forEach(function (c) { if (egal(c.IDAgence) && agnRpTxt(c.IDClient) !== '0' && agnRpTxt(c.IDClient)) clients[agnRpTxt(c.IDClient)] = 1; });
  if (source === 'WD') {
    var sous = {};
    R.Souscription = (T.Souscription || []).filter(function (so) {
      if (!egal(so.IDAgence)) return false;
      sous[agnRpTxt(so.IDSouscription)] = 1; clients[agnRpTxt(so.IDClient)] = 1; return true;
    });
    R.Client = (T.Client || []).filter(function (c) { return clients[agnRpTxt(c.IDClient)]; });
    R.Compte = (T.Compte || []).filter(function (c) { return egal(c.IDAgence); });
    R.Employe = (T.Employe || []).filter(function (e) { return egal(e.IDAgence); });
    var lignes = {};
    R.LigneSouscription = (T.LigneSouscription || []).filter(function (l) { if (!sous[agnRpTxt(l.IDSouscription)]) return false; lignes[agnRpTxt(l.IDLigneSouscription)] = 1; return true; });
    var details = {};
    R.DetailLigneSouscription = (T.DetailLigneSouscription || []).filter(function (d) { if (!lignes[agnRpTxt(d.IDLigneSouscription)]) return false; details[agnRpTxt(d.IDDetailLigneSouscription)] = 1; return true; });
    R.Echeance = (T.Echeance || []).filter(function (e) { return lignes[agnRpTxt(e.IDLigneSouscription)]; });
    var trans = {}, te = [];
    (T.TransactionEcheance || []).forEach(function (t) { if (details[agnRpTxt(t.IDDetailLigneSouscription)]) { te.push(t); trans[agnRpTxt(t.IDTransaction)] = 1; } });
    R.TransactionEcheance = te;
    R.Transaction = (T.Transaction || []).filter(function (t) {
      var so = agnRpTxt(t.IDSouscription);
      if (trans[agnRpTxt(t.IDTransaction)] || sous[so]) { trans[agnRpTxt(t.IDTransaction)] = 1; return true; }
      return false;
    });
    if (T.LigneTransaction) R.LigneTransaction = T.LigneTransaction.filter(function (l) { return trans[agnRpTxt(l.IDTransaction)]; });
  } else {
    var cols = {};
    R.Caisse = (T.Caisse || []).filter(function (c) { if (!egal(c.IDAgence)) return false; cols[agnRpTxt(c.IDColleceteur)] = 1; return true; });
    var cartes = {};
    R.FicheCollecteur = (T.FicheCollecteur || []).filter(function (f) {
      if (!clients[agnRpTxt(f.IDClient)]) return false;
      cartes[agnRpTxt(f.IDecheancecontrat)] = 1; cols[agnRpTxt(f.IDColleceteur)] = 1; return true;
    });
    R.Client = (T.Client || []).filter(function (c) { return clients[agnRpTxt(c.IDClient)]; });
    R.Collecteur = (T.Collecteur || []).filter(function (c) { return cols[agnRpTxt(c.IDColleceteur)]; });
    R.Compte = (T.Compte || []).filter(function (c) { return egal(c.IDAgence); });
    R.echeancecontrat = (T.echeancecontrat || []).filter(function (e) { return cartes[agnRpTxt(e.IDecheancecontrat)]; });
    R.LigneEcheanceContrat = (T.LigneEcheanceContrat || []).filter(function (l) { return cartes[agnRpTxt(l.IDecheancecontrat)]; });
    R.Deboursement = (T.Deboursement || []).filter(function (d) { return cartes[agnRpTxt(d.IDecheancecontrat)]; });
  }
  return R;
}

/* ---------- Adaptateur Contrat Manager ---------- */

var AGN_CM_PRODUITS = {
  'EPARGNE TONTINE': { code: 'ET', type: 'EPARGNE_TONTINE', libelle: 'Épargne tontine', epargne: 1 },
  'TONTINE SIMPLE': { code: 'TS', type: 'TONTINE_SIMPLE', libelle: 'Tontine simple', epargne: 0 }
};

/**
 * tables : { Client:[…], Collecteur:[…], … } (valeurs en texte, dates AAAA-MM-JJ[ HH:MM:SS])
 * opt : { mode: 'EN_COURS' | 'HISTORIQUE', date_import: 'AAAA-MM-JJ' }
 */
function agnRepriseCM(tables, opt) {
  opt = opt || {};
  var historique = opt.mode === 'HISTORIQUE';
  var dateImport = opt.date_import || '';
  var T = tables;
  var res = {
    source: 'CM', mode: historique ? 'HISTORIQUE' : 'EN_COURS',
    utilisateurs: [], clients: [], conditions: [], contrats: [], carnets: [], cartes: [], operations: [], avances: [], comptes: [],
    exclus: { cartes_resiliees: 0, cartes_cloturees: 0, cartes_expirees: 0, cartes_produit_non_gere: {}, contrats: 0 },
    avertissements: [], resume: {}, date_import: dateImport, aujourdhui: dateImport || '2099-12-31'
  };

  // v4.0 : une prestation dont le champ « Adogbe » est vrai (1, OUI, VRAI, TRUE) est de l'adogbè
  var prestAdogbe = {}, nomsAdogbe = {};
  (T.Prestations || []).forEach(function (pr) {
    if (!/^(1|oui|vrai|true)$/i.test(agnRpTxt(pr.Adogbe || pr['Adogbè']))) return;
    prestAdogbe[agnRpTxt(pr.IDprestations)] = 1; nomsAdogbe[agnRpTxt(pr.Designationprest).toUpperCase()] = 1;
  });
  var comptes = agnRpIndex(T.Compte, 'IDCompte');
  var lignesParCarte = agnRpGroupes(T.LigneEcheanceContrat, 'IDecheancecontrat');
  var echeances = agnRpIndex(T.echeancecontrat, 'IDecheancecontrat');
  var collecteurs = agnRpIndex(T.Collecteur, 'IDColleceteur');
  var loginDe = function (idCol) {
    var c = collecteurs[agnRpTxt(idCol)];
    return c ? agnRpTxt(c.LoginCaisse).toLowerCase() : '';
  };

  /* --- Utilisateurs : collecteurs de l'ancienne application (mot de passe provisoire attribué par le serveur) --- */
  var vus = {};
  (T.Collecteur || []).forEach(function (c) {
    var id = agnRpTxt(c.IDColleceteur);
    if (!id || id === '0') return;
    var login = agnRpTxt(c.LoginCaisse).toLowerCase().replace(/\s+/g, '');
    if (!login) login = 'col' + id;
    if (vus[login]) { res.avertissements.push('Identifiant en double ignoré : ' + login + ' (collecteur ' + id + ')'); return; }
    vus[login] = 1;
    res.utilisateurs.push({ ref: 'CM:U' + id, login: login, nom: agnRpTxt(c.nomprenomc), role: 'COLLECTEUR',
      telephone: agnRpTxt(c.Contact), code_collecteur: 'C' + id, actif: agnRpTxt(c.PROfilactif) === '1' ? 'OUI' : 'NON' });
  });

  /* --- Cartes (une ligne de FicheCollecteur = une carte) --- */
  var fiches = (T.FicheCollecteur || []).filter(function (f) { return agnRpTxt(f.IDClient) !== '0' && agnRpTxt(f.IDecheancecontrat) !== '0'; });
  var avancesParCarte = agnRpGroupes((T.Deboursement || []).filter(function (d) {
    return agnRpTxt(d.TypePosition) === '1' && agnRpTxt(d.Decaisse) === '1' && agnRpTxt(d.Dannule) !== '1' && agnRpTxt(d.Dinvalider || d.DInvalider) !== '1';
  }), 'IDecheancecontrat');

  var conditions = {}, contrats = {}, carnets = {}, cartesParClient = {}, nbCartesCarnet = {};
  var collecteurClient = {};

  fiches.forEach(function (f) {
    var idCarte = agnRpTxt(f.IDecheancecontrat), idClient = agnRpTxt(f.IDClient);
    var adogbe = !!(prestAdogbe[agnRpTxt(f.IDprestations)] || nomsAdogbe[agnRpTxt(f.Designationprest).toUpperCase()]);
    var prod = adogbe ? { code: 'ADO', type: 'ADOGBE', libelle: 'Adogbè', epargne: false } : AGN_CM_PRODUITS[agnRpTxt(f.Designationprest).toUpperCase()];
    var e = echeances[idCarte] || {};
    var resilie = agnRpTxt(f.etatcarte) === '1' || agnRpTxt(e.etatcarte) === '1';
    var cloture = agnRpTxt(f.Cloture) === '1' || agnRpTxt(e.Cloture) === '1';
    var expire = agnRpTxt(f.Expire) === '1' || agnRpTxt(e.Expire) === '1';

    if (!prod) {
      var nom = agnRpTxt(f.Designationprest) || '(sans produit)';
      res.exclus.cartes_produit_non_gere[nom] = (res.exclus.cartes_produit_non_gere[nom] || 0) + 1;
      return;
    }
    var statut = 'ACTIVE';
    if (resilie) statut = 'RESILIEE'; else if (expire) statut = 'EXPIREE'; else if (cloture) statut = 'CLOTUREE';
    if (!historique && statut !== 'ACTIVE') {
      if (statut === 'RESILIEE') res.exclus.cartes_resiliees++;
      else if (statut === 'EXPIREE') res.exclus.cartes_expirees++;
      else res.exclus.cartes_cloturees++;
      return;
    }
    var avance = (avancesParCarte[idCarte] || [])[0];
    if (statut === 'CLOTUREE' && avance) statut = 'DEBOURSEE';

    // mises : une ligne par compte (type 1 ou 5 = tontine, type 2 = épargne)
    var miseT = 0, miseE = 0;
    (lignesParCarte[idCarte] || []).forEach(function (l) {
      var cpt = comptes[agnRpTxt(l.IDCompte)];
      var t = cpt ? agnRpTxt(cpt.IDTypeCompte) : '';
      if (t === '2') miseE += agnRpNb(l.montantperiod); else miseT += agnRpNb(l.montantperiod);
    });
    if (!miseT && !miseE) { // repli : la fiche porte la mise totale
      if (prod.epargne) miseT = agnRpNb(f.montantperiod); else miseT = agnRpNb(f.montantperiod);
    }
    if (!prod.epargne) { miseT += miseE; miseE = 0; }

    var nb = agnRpNb(f.nombrep) || agnRpNb(e.nombrep) || (adogbe ? 372 : 31);
    var commissions = adogbe ? Math.max(1, Math.round(nb / 31)) : 1;
    var debut = agnRpDate(f.datedebutech) || agnRpDate(e.datedebutech);
    if (!debut) { res.avertissements.push('Carte ' + idCarte + ' ignorée : date de début absente'); return; }

    // condition (une par produit et nombre d'échéances)
    var codeCond = 'CM' + prod.code + nb;
    if (adogbe && !conditions[codeCond]) {
      conditions[codeCond] = { code: codeCond, libelle: 'Adogbè ' + nb + ' jours (reprise Contrat Manager)', type_produit: 'ADOGBE', nb_echeances: nb,
        jours_exclus: '0', dates_exclues: '', prelev_tontine: commissions, prelev_epargne: 0, moment_prelevement: 'FIN',
        mise_min_tontine: 0, mise_max_tontine: 0, mise_min_epargne: 0, mise_max_epargne: 0, regime_frais: 'AUCUN', montant_frais: 0,
        cartes_par_carnet: 1, multi_cartes: 'NON', penalite_type: 'AUCUNE', penalite_valeur: 0, frais_service_type: 'AUCUN', frais_service_valeur: '',
        frais_service_base: 'VERSE', frais_paiement: 'ESPECES', retenues_compte: 'TONTINE', date_effet: '2021-01-01', actif: 'OUI', pas_jours: 1, decalage: '' };
    }
    if (!conditions[codeCond]) {
      conditions[codeCond] = { code: codeCond, libelle: prod.libelle + ' ' + nb + ' jours (reprise Contrat Manager)', type_produit: prod.type, nb_echeances: nb,
        jours_exclus: '0', dates_exclues: '', prelev_tontine: 1, prelev_epargne: prod.epargne ? 1 : 0, moment_prelevement: 'FIN',
        mise_min_tontine: 0, mise_max_tontine: 0, mise_min_epargne: 0, mise_max_epargne: 0, regime_frais: 'CARNET', montant_frais: prod.epargne ? 500 : 200,
        cartes_par_carnet: 14, multi_cartes: 'OUI', penalite_type: 'AUCUNE', penalite_valeur: 0, frais_service_type: prod.epargne ? 'BAREME' : 'AUCUN', frais_service_valeur: prod.epargne ? AGN_BAREME_DEFAUT : '',
        frais_service_base: prod.epargne ? 'BRUT' : 'VERSE', frais_paiement: 'ESPECES', retenues_compte: 'TONTINE', date_effet: '2021-01-01', actif: 'OUI' };
    }
    var refContrat = 'CM:K' + idClient + ':' + codeCond + (adogbe ? ':S' + idCarte : '');
    if (!contrats[refContrat]) {
      contrats[refContrat] = { ref: refContrat, client_ref: 'CM:C' + idClient, condition_code: codeCond, statut: 'ACTIF', cree_le: debut };
      if (adogbe) {
        // le bouquet choisi par le client figure dans la colonne « typeContrat » de la fiche (ex. « E1- 2 POULETS+5 KG DE RIZ… »)
        contrats[refContrat].adogbe = { bouquet_nom: agnRpTxt(f.typeContrat) || 'Adogbè', mise: miseT, nb: nb, commissions: commissions, prix_contrat: miseT * (nb - commissions) };
        res.adogbe = (res.adogbe || 0) + 1;
      }
    }
    var numCarnet = agnRpTxt(f.Carnet) || '0';
    var refCarnet = refContrat + ':N' + numCarnet;
    if (!carnets[refCarnet]) {
      carnets[refCarnet] = { ref: refCarnet, contrat_ref: refContrat, client_ref: 'CM:C' + idClient, numero: Number(numCarnet) || 0, nb_cartes: adogbe ? 1 : 14,
        statut: 'OUVERT', ouvert_le: debut, frais_paye_le: debut };
      nbCartesCarnet[refCarnet] = 0;
    }
    nbCartesCarnet[refCarnet]++;

    // cotisations cumulées : tontine d'abord, puis épargne (même règle que la collecte)
    var pcn = agnRpNb(f.PCN), cotise = agnRpNb(f.Montantcotise);
    var partT = Math.min(cotise, pcn * miseT), partE = Math.min(cotise - partT, pcn * miseE);
    if (partT + partE < cotise) { partT += cotise - partT - partE; res.avertissements.push('Carte ' + idCarte + ' : montant cotisé (' + cotise + ') différent de PCN × mise, l\'écart est placé sur la tontine'); }
    var fin = agnEcheancier(debut, nb, '0', '');
    var ref = 'CM:R' + idCarte;
    var login = loginDe(f.IDColleceteur) || loginDe(e.IDColleceteur);
    res.cartes.push({ ref: ref, carnet_ref: refCarnet, contrat_ref: refContrat, client_ref: 'CM:C' + idClient, numero: nbCartesCarnet[refCarnet],
      date_debut: debut, date_fin: fin.length ? fin[fin.length - 1] : debut, mise_tontine: miseT, mise_epargne: miseE, statut: statut,
      cree_le: debut, _collecteur: login, _codeCond: codeCond, _commissions: commissions });
    (cartesParClient[idClient] = cartesParClient[idClient] || []).push(res.cartes[res.cartes.length - 1]);
    if (login) collecteurClient[idClient] = login;

    if (cotise > 0) {
      res.operations.push({ ref: 'CM:O' + idCarte, guid: 'IMP-CM-' + idCarte, date_terrain: agnRpDate(f.DernierPaiement) || debut, type: 'COTISATION',
        utilisateur: 'import', caisse: '', sens: 1, client_ref: 'CM:C' + idClient, carte_ref: ref, montant: cotise, part_tontine: partT, part_epargne: partE,
        statut: 'VALIDE', motif: 'Reprise Contrat Manager : cotisations cumulées à la date de reprise (le détail jour par jour n\'existe pas dans les fichiers)',
        code: 'IMPORTE', compte: '', dette_tontine: 0, dette_epargne: 0 });
    }
    if (avance) {
      res.avances.push({ ref: 'CM:A' + agnRpTxt(avance.IDdeboursement), carte_ref: ref, client_ref: 'CM:C' + idClient, date: agnRpDate(avance.datedebours),
        montant_brut: agnRpNb(avance.montantdebours), montant_net: agnRpNb(avance.deboursementnet), frais_service: agnRpNb(avance.fraiservice),
        valide_par: agnRpTxt(avance.ValidePar), decaisse_par: agnRpTxt(avance.DecaisserPar), date_decaissement: agnRpDate(avance.Datedecaissement),
        mise_compte: agnRpNb(avance.Misecompte), cotise_a_la_date: agnRpNb(avance.Montantcotise) });
    }
  });

  Object.keys(conditions).forEach(function (k) { res.conditions.push(conditions[k]); });
  Object.keys(contrats).forEach(function (k) { res.contrats.push(contrats[k]); });
  Object.keys(carnets).forEach(function (k) { res.carnets.push(carnets[k]); });

  /* --- Clients --- */
  (T.Client || []).forEach(function (c) {
    var id = agnRpTxt(c.IDClient);
    if (!id || id === '0') return;
    var cartes = cartesParClient[id] || [];
    var adresse = [c.adrescli, c.Quartiercli, c.LieuActivite].map(agnRpTxt).filter(function (x) { return x; }).join(', ');
    var premiere = cartes.reduce(function (m, k) { return !m || k.date_debut < m ? k.date_debut : m; }, '');
    res.clients.push({ ref: 'CM:C' + id, nom: agnRpTxt(c.Noncli), prenom: agnRpTxt(c.prencli), telephone: agnRpTxt(c.Tel1cli), adresse: adresse,
      collecteur: collecteurClient[id] || '', cree_le: premiere || dateImport, cree_par: 'import', actif: 'OUI', frais_ouverture_le: premiere || dateImport });
  });
  // contrats sans carte importée : jamais créés (contrats dont toutes les cartes sont exclues)
  var contratsAvecCarte = {};
  res.cartes.forEach(function (k) { contratsAvecCarte[k.contrat_ref] = 1; });
  res.contrats = res.contrats.filter(function (k) { return contratsAvecCarte[k.ref]; });
  res.carnets = res.carnets.filter(function (k) { return contratsAvecCarte[k.contrat_ref]; });

  /* --- Soldes de comptes de la source --- */
  var typesCompte = agnRpIndex(T.TypeCompte, 'IDTypeCompte');
  var descr = agnRpIndex(T.DescriptionCompte, 'IDDescriptionCompte');
  (T.Compte || []).forEach(function (c) {
    var solde = agnRpNb(c.SoldeCompte);
    var interne = agnRpTxt(c.Statut) === '2' || agnRpTxt(c.IDClient) === '0';
    var type = agnRpTxt(c.IDTypeCompte);
    if (interne) {
      var d = descr[agnRpTxt(c.IDDescriptionCompte)] || {};
      res.comptes.push({ ref: 'CM:P' + agnRpTxt(c.IDCompte), nature: 'INTERNE', client_ref: '', type_source: '', libelle: agnRpTxt(d.DescriptionNom) || ('Compte ' + agnRpTxt(c.IDCompte)),
        classe: agnRpTxt(d.ClasseCompte), solde_source: solde });
      return;
    }
    var t = typesCompte[type] || {};
    res.comptes.push({ ref: 'CM:P' + agnRpTxt(c.IDCompte), nature: 'CLIENT', client_ref: 'CM:C' + agnRpTxt(c.IDClient), type_source: type,
      libelle: agnRpTxt(t.DescriptionCompte) || ('Type ' + type), classe: '', solde_source: solde,
      rapprochement: type === '1' || type === '4' || type === '5' ? 'TONTINE' : (type === '2' ? 'EPARGNE' : 'AUTRE') });
  });
  (T.Caisse || []).forEach(function (c) {
    res.comptes.push({ ref: 'CM:S' + agnRpTxt(c.IDCaisse), nature: 'CAISSE', client_ref: '', type_source: agnRpTxt(c.Profil), libelle: 'Caisse ' + agnRpTxt(c.LoginCaisse) + ' — ' + agnRpTxt(c.nomPrenomomc),
      classe: '', solde_source: agnRpNb(c.SoldeCaisse), login: agnRpTxt(c.LoginCaisse).toLowerCase() });
  });

  agnRepriseSoldesOuverture(res);

  res.resume = {
    utilisateurs: res.utilisateurs.length, clients: res.clients.length, conditions: res.conditions.length, contrats: res.contrats.length,
    carnets: res.carnets.length, cartes: res.cartes.length, operations: res.operations.length, avances: res.avances.length, comptes: res.comptes.length
  };
  return res;
}


/* ---------- Adaptateur WinDev AGN ---------- */

/** Date d'un export WinDev : texte AAAA-MM-JJ…, AAAAMMJJ, ou numéro de série Excel (avec heure décimale). */
function agnWdDate(v) {
  var s = agnRpTxt(v);
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  if (/^\d{8}$/.test(s)) return s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8);
  var n = Number(s.replace(',', '.'));
  if (!isNaN(n) && n > 20000 && n < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000).toISOString().slice(0, 10);
  return '';
}
var AGN_WD_SERVICES = { '4': AGN_CM_PRODUITS['EPARGNE TONTINE'], '7': AGN_CM_PRODUITS['TONTINE SIMPLE'] };

/**
 * Adaptateur WinDev AGN. Contrairement à Contrat Manager, le détail des paiements existe (une opération par paiement et par carte).
 * Les paiements annulés (et leur annulation) sont écartés ; les annulations non exécutées (statut 5) sont ignorées.
 */
function agnRepriseWD(tables, opt) {
  opt = opt || {};
  var historique = opt.mode === 'HISTORIQUE';
  var dateImport = opt.date_import || '';
  var T = tables;
  var servicesAdogbe = {};
  (opt.services_adogbe || []).forEach(function (x) { var t = agnRpTxt(x); if (t) servicesAdogbe[t] = 1; });
  var servicesSource = agnRpIndex(T.Service, 'IDService');
  // v4.0 : un service dont le champ « Catalogue » est vrai est de l'adogbè (en plus des identifiants saisis à la main)
  (T.Service || []).forEach(function (sv) { if (/^(1|oui|vrai|true)$/i.test(agnRpTxt(sv.Catalogue))) servicesAdogbe[agnRpTxt(sv.IDService)] = 1; });
  var res = {
    source: 'WD', mode: historique ? 'HISTORIQUE' : 'EN_COURS',
    utilisateurs: [], clients: [], conditions: [], contrats: [], carnets: [], cartes: [], operations: [], avances: [], comptes: [],
    exclus: { cartes_resiliees: 0, cartes_cloturees: 0, cartes_expirees: 0, cartes_produit_non_gere: {}, contrats: 0, paiements_annules: 0 },
    avertissements: [], resume: {}, date_import: dateImport, aujourdhui: dateImport || '2099-12-31'
  };
  var comptes = agnRpIndex(T.Compte, 'IDCompte');
  var employes = agnRpIndex(T.Employe, 'IDEmploye');
  var roles = agnRpIndex(T.Role, 'IDRole');
  var contratsSource = agnRpIndex(T.Souscription, 'IDSouscription');
  var detailsParCarte = agnRpGroupes(T.DetailLigneSouscription, 'IDLigneSouscription');
  var echParCarte = agnRpGroupes(T.Echeance, 'IDLigneSouscription');
  var detailsIdx = agnRpIndex(T.DetailLigneSouscription, 'IDDetailLigneSouscription');
  var transactions = agnRpIndex(T.Transaction, 'IDTransaction');
  var loginDe = function (idEmp) {
    var e = employes[agnRpTxt(idEmp)];
    return e ? agnRpTxt(e.Login).toLowerCase().replace(/\s+/g, '') : '';
  };

  /* --- Utilisateurs --- */
  var roleAgn = { COLLECTEUR: 'COLLECTEUR', CAISSIER: 'CAISSIER', SUPER: 'CHEF' };
  var vus = {};
  (T.Employe || []).forEach(function (e) {
    var id = agnRpTxt(e.IDEmploye);
    if (!id || id === '0') return;
    var login = loginDe(id) || ('emp' + id);
    if (vus[login]) { res.avertissements.push('Identifiant en double ignoré : ' + login + ' (employé ' + id + ')'); return; }
    vus[login] = 1;
    var r = roles[agnRpTxt(e.IDRole)] || {};
    var role = roleAgn[agnRpTxt(r.Description).toUpperCase()] || 'COLLECTEUR';
    res.utilisateurs.push({ ref: 'WD:U' + id, login: login, nom: (agnRpTxt(e.Nom) + ' ' + agnRpTxt(e.Prenom)).replace(/^\s+|\s+$/g, '') || login, role: role,
      telephone: agnRpTxt(e.Telephone), code_collecteur: 'W' + id, actif: 'OUI' });
  });

  /* --- Paiements retenus --- */
  var annules = {};
  (T.Transaction || []).forEach(function (t) {
    if (agnRpTxt(t.Annulation) === '1' && agnRpTxt(t.Statut) === '2') { annules[agnRpTxt(t.IDTransaction)] = 1; annules[agnRpTxt(t.OrigineTransaction)] = 1; }
  });
  var paiements = {}; // transaction → carte → { t, e, date }
  (T.TransactionEcheance || []).forEach(function (te) {
    var idTx = agnRpTxt(te.IDTransaction), tx = transactions[idTx];
    if (!tx || agnRpTxt(tx.Statut) !== '2' || agnRpTxt(tx.Annulation) === '1') return;
    if (annules[idTx]) { res.exclus.paiements_annules++; return; }
    var d = detailsIdx[agnRpTxt(te.IDDetailLigneSouscription)];
    if (!d) return;
    var carte = agnRpTxt(d.IDLigneSouscription);
    var cpt = comptes[agnRpTxt(d.IDCompte)];
    var epargne = cpt && agnRpTxt(cpt.IDTypeCompte) === '2';
    var p = (paiements[carte] = paiements[carte] || {})[idTx] = (paiements[carte] || {})[idTx] || { t: 0, e: 0, date: agnWdDate(tx.DateTransaction), tx: idTx };
    if (epargne) p.e += agnRpNb(te.Montant); else p.t += agnRpNb(te.Montant);
  });

  /* --- Cartes --- */
  var conditions = {}, contrats = {}, carnets = {}, cartesParClient = {}, nbCartesCarnet = {}, collecteurClient = {};
  var cartesParId = {};
  (T.LigneSouscription || []).forEach(function (lg) {
    var idCarte = agnRpTxt(lg.IDLigneSouscription);
    var sous = contratsSource[agnRpTxt(lg.IDSouscription)] || {};
    var idClient = agnRpTxt(sous.IDClient);
    var adogbe = !!servicesAdogbe[agnRpTxt(sous.IDService)];
    var prod = adogbe ? { code: 'ADO', type: 'ADOGBE', libelle: 'Adogbè', epargne: false } : AGN_WD_SERVICES[agnRpTxt(sous.IDService)];
    if (!idClient) { res.avertissements.push('Carte ' + idCarte + ' ignorée : contrat introuvable'); return; }
    if (!prod) {
      var nom = 'service ' + agnRpTxt(sous.IDService);
      res.exclus.cartes_produit_non_gere[nom] = (res.exclus.cartes_produit_non_gere[nom] || 0) + 1;
      return;
    }
    var resilie = agnRpTxt(lg.Resiliation) === '1' || agnRpTxt(sous.Resiliation) === '1';
    var cloture = agnRpTxt(lg.Cloture) === '1' || agnRpTxt(sous.Cloture) === '1';
    var statut = resilie ? 'RESILIEE' : (cloture ? 'CLOTUREE' : 'ACTIVE');
    if (!historique && statut !== 'ACTIVE') {
      if (statut === 'RESILIEE') res.exclus.cartes_resiliees++; else res.exclus.cartes_cloturees++;
      return;
    }
    var miseT = 0, miseE = 0;
    (detailsParCarte[idCarte] || []).forEach(function (d) {
      var cpt = comptes[agnRpTxt(d.IDCompte)];
      if (cpt && agnRpTxt(cpt.IDTypeCompte) === '2') miseE += agnRpNb(d.Mise); else miseT += agnRpNb(d.Mise);
    });
    if (!miseT && !miseE) miseT = agnRpNb(lg.MiseTotal);
    if (!prod.epargne) { miseT += miseE; miseE = 0; }
    var debut = agnWdDate(lg.DateDebut) || agnWdDate(sous.DateDebut);
    if (!debut) { res.avertissements.push('Carte ' + idCarte + ' ignorée : date de début absente'); return; }
    var nb = (echParCarte[idCarte] || []).length || (adogbe ? 372 : 31);
    var commissions = adogbe ? Math.max(1, Math.round(nb / 31)) : 1;
    var codeCond = 'WD' + prod.code + nb;
    if (adogbe && !conditions[codeCond]) {
      conditions[codeCond] = { code: codeCond, libelle: 'Adogbè ' + nb + ' jours (reprise WinDev AGN)', type_produit: 'ADOGBE', nb_echeances: nb,
        jours_exclus: '0', dates_exclues: '', prelev_tontine: commissions, prelev_epargne: 0, moment_prelevement: 'FIN',
        mise_min_tontine: 0, mise_max_tontine: 0, mise_min_epargne: 0, mise_max_epargne: 0, regime_frais: 'AUCUN', montant_frais: 0,
        cartes_par_carnet: 1, multi_cartes: 'NON', penalite_type: 'AUCUNE', penalite_valeur: 0, frais_service_type: 'AUCUN', frais_service_valeur: '',
        frais_service_base: 'VERSE', frais_paiement: 'ESPECES', retenues_compte: 'TONTINE', date_effet: '2021-01-01', actif: 'OUI', pas_jours: 1, decalage: '' };
    }
    if (!conditions[codeCond]) {
      conditions[codeCond] = { code: codeCond, libelle: prod.libelle + ' ' + nb + ' jours (reprise WinDev AGN)', type_produit: prod.type, nb_echeances: nb,
        jours_exclus: '0', dates_exclues: '', prelev_tontine: 1, prelev_epargne: prod.epargne ? 1 : 0, moment_prelevement: 'FIN',
        mise_min_tontine: 0, mise_max_tontine: 0, mise_min_epargne: 0, mise_max_epargne: 0, regime_frais: 'CARNET', montant_frais: prod.epargne ? 500 : 200,
        cartes_par_carnet: 14, multi_cartes: 'OUI', penalite_type: 'AUCUNE', penalite_valeur: 0, frais_service_type: prod.epargne ? 'BAREME' : 'AUCUN', frais_service_valeur: prod.epargne ? AGN_BAREME_DEFAUT : '',
        frais_service_base: prod.epargne ? 'BRUT' : 'VERSE', frais_paiement: 'ESPECES', retenues_compte: 'TONTINE', date_effet: '2021-01-01', actif: 'OUI' };
    }
    var refContrat = 'WD:K' + idClient + ':' + codeCond + (adogbe ? ':S' + agnRpTxt(lg.IDSouscription) : '');
    if (!contrats[refContrat]) {
      contrats[refContrat] = { ref: refContrat, client_ref: 'WD:C' + idClient, condition_code: codeCond, statut: 'ACTIF', cree_le: debut };
      if (adogbe) {
        var sv = servicesSource[agnRpTxt(sous.IDService)] || {};
        var nomBq = agnRpTxt(sv.Libelle || sv.Designation || sv.Description || sv.Nom) || 'Adogbè';
        contrats[refContrat].adogbe = { bouquet_nom: nomBq, mise: miseT, nb: nb, commissions: commissions, prix_contrat: miseT * (nb - commissions) };
        res.adogbe = (res.adogbe || 0) + 1;
      }
    }
    var refCarnet = refContrat + ':N' + agnRpTxt(lg.IDSouscription);
    if (!carnets[refCarnet]) {
      carnets[refCarnet] = { ref: refCarnet, contrat_ref: refContrat, client_ref: 'WD:C' + idClient, numero: Number(agnRpTxt(lg.IDSouscription)) || 0, nb_cartes: adogbe ? 1 : 14,
        statut: 'OUVERT', ouvert_le: debut, frais_paye_le: debut };
      nbCartesCarnet[refCarnet] = 0;
    }
    nbCartesCarnet[refCarnet]++;
    var fin = agnEcheancier(debut, nb, '0', '');
    var ref = 'WD:R' + idCarte;
    var login = loginDe(lg.IDEmploye) || loginDe(sous.IDEmploye);
    var carte = { ref: ref, carnet_ref: refCarnet, contrat_ref: refContrat, client_ref: 'WD:C' + idClient, numero: nbCartesCarnet[refCarnet],
      date_debut: debut, date_fin: fin.length ? fin[fin.length - 1] : debut, mise_tontine: miseT, mise_epargne: miseE, statut: statut,
      cree_le: debut, _collecteur: login, _codeCond: codeCond, _commissions: commissions };
    res.cartes.push(carte); cartesParId[idCarte] = carte;
    (cartesParClient[idClient] = cartesParClient[idClient] || []).push(carte);
    if (login) collecteurClient[idClient] = login;

    // un paiement = une opération (tontine d'abord, puis épargne)
    var ps = paiements[idCarte] || {};
    Object.keys(ps).forEach(function (idTx) {
      var p = ps[idTx];
      if (!p.t && !p.e) return;
      res.operations.push({ ref: 'WD:O' + idTx + '-' + idCarte, guid: 'IMP-WD-' + idTx + '-' + idCarte, date_terrain: p.date || debut, type: 'COTISATION',
        utilisateur: 'import', caisse: '', sens: 1, client_ref: 'WD:C' + idClient, carte_ref: ref, montant: p.t + p.e, part_tontine: p.t, part_epargne: p.e,
        statut: 'VALIDE', motif: 'Reprise WinDev AGN : paiement n°' + idTx, code: 'IMPORTE', compte: '', dette_tontine: 0, dette_epargne: 0 });
    });
  });

  /* --- Avances : demandes de déboursement (ligne CREDIT) et décaissements --- */
  var lignesTx = agnRpGroupes(T.LigneTransaction, 'IDTransaction');
  var decaissements = {};
  (T.Transaction || []).forEach(function (t) {
    if (/^DECAISSEMENT/i.test(agnRpTxt(t.Description)) && agnRpTxt(t.Statut) === '2' && agnRpTxt(t.Annulation) !== '1' && !annules[agnRpTxt(t.IDTransaction)]) {
      decaissements[agnRpTxt(t.IDSouscription) + '|' + agnRpTxt(t.IdCarte)] = t;
    }
  });
  (T.Transaction || []).forEach(function (t) {
    if (!/^DEMANDE DE DEBOURSEMENT/i.test(agnRpTxt(t.Description)) || agnRpTxt(t.Statut) !== '2' || annules[agnRpTxt(t.IDTransaction)]) return;
    var carte = cartesParId[agnRpTxt(t.IdCarte)];
    if (!carte) return;
    var lignes = lignesTx[agnRpTxt(t.IDTransaction)] || [];
    var credit = 0, frais = 0;
    lignes.forEach(function (l) {
      if (agnRpTxt(l.Description).toUpperCase() === 'CREDIT') credit += agnRpNb(l.Montant);
      if (/FRAIS DE SERVICE/i.test(agnRpTxt(l.Description))) frais += agnRpNb(l.Montant);
    });
    var dec = decaissements[agnRpTxt(t.IDSouscription) + '|' + agnRpTxt(t.IdCarte)];
    res.avances.push({ ref: 'WD:A' + agnRpTxt(t.IDTransaction), carte_ref: carte.ref, client_ref: carte.client_ref, date: agnWdDate(t.DateTransaction),
      montant_brut: credit, montant_net: credit - frais, frais_service: frais, valide_par: loginDe(t.IDEmploye),
      decaisse_par: dec ? loginDe(dec.IDEmploye) : '', date_decaissement: dec ? agnWdDate(dec.DateTransaction) : '', mise_compte: carte.mise_tontine, cotise_a_la_date: 0 });
    if (carte.statut === 'CLOTUREE' && dec) carte.statut = 'DEBOURSEE';
  });

  Object.keys(conditions).forEach(function (k) { res.conditions.push(conditions[k]); });
  var contratsAvecCarte = {};
  res.cartes.forEach(function (k) { contratsAvecCarte[k.contrat_ref] = 1; });
  Object.keys(contrats).forEach(function (k) { if (contratsAvecCarte[k]) res.contrats.push(contrats[k]); });
  Object.keys(carnets).forEach(function (k) { if (contratsAvecCarte[carnets[k].contrat_ref]) res.carnets.push(carnets[k]); });

  /* --- Clients --- */
  (T.Client || []).forEach(function (c) {
    var id = agnRpTxt(c.IDClient);
    if (!id || id === '0') return;
    var cartes = cartesParClient[id] || [];
    var adresse = [c.Adresse, c.Ville].map(agnRpTxt).filter(function (x) { return x; }).join(', ');
    var premiere = cartes.reduce(function (m, k) { return !m || k.date_debut < m ? k.date_debut : m; }, '');
    res.clients.push({ ref: 'WD:C' + id, nom: agnRpTxt(c.Nom), prenom: agnRpTxt(c['Prénom'] || c.Prenom), telephone: agnRpTxt(c['Téléphone'] || c.Telephone || c.Mobile),
      adresse: adresse, collecteur: collecteurClient[id] || '', cree_le: premiere || dateImport, cree_par: 'import', actif: 'OUI', frais_ouverture_le: premiere || dateImport });
  });

  /* --- Soldes des comptes de la source et caisses (une par employé) --- */
  var typesCompte = agnRpIndex(T.TypeCompte, 'IDTypeCompte');
  (T.Compte || []).forEach(function (c) {
    var type = agnRpTxt(c.IDTypeCompte), t = typesCompte[type] || {};
    res.comptes.push({ ref: 'WD:P' + agnRpTxt(c.IDCompte), nature: 'CLIENT', client_ref: 'WD:C' + agnRpTxt(c.IDClient), type_source: type,
      libelle: agnRpTxt(t.Description) || ('Type ' + type), classe: '', solde_source: agnRpNb(c.Solde),
      rapprochement: type === '1' || type === '3' ? 'TONTINE' : (type === '2' ? 'EPARGNE' : 'AUTRE') });
  });
  (T.Employe || []).forEach(function (e) {
    var id = agnRpTxt(e.IDEmploye);
    if (!id || id === '0') return;
    res.comptes.push({ ref: 'WD:S' + id, nature: 'CAISSE', client_ref: '', type_source: agnRpTxt(e.IDRole), libelle: 'Caisse ' + agnRpTxt(e.Login) + ' — ' + agnRpTxt(e.Nom) + ' ' + agnRpTxt(e.Prenom),
      classe: '', solde_source: agnRpNb(e.Solde), login: loginDe(id) });
  });

  agnRepriseSoldesOuverture(res);
  res.resume = { utilisateurs: res.utilisateurs.length, clients: res.clients.length, conditions: res.conditions.length, contrats: res.contrats.length,
    carnets: res.carnets.length, cartes: res.cartes.length, operations: res.operations.length, avances: res.avances.length, comptes: res.comptes.length };
  return res;
}

/* ---------- Rapprochement et soldes d'ouverture ---------- */

/** Solde tontine et épargne d'un client tels que l'application les calcule (mêmes formules que le serveur). */
function agnRepriseSoldesClient(cartes, operations, aujourdhui) {
  var tontine = 0, epargne = 0;
  cartes.forEach(function (k) {
    var ops = operations.filter(function (o) { return o.carte_ref === k.ref; });
    var cond = { nb_echeances: k._nb || agnRepriseNbEch(k), jours_exclus: '0', dates_exclues: '', prelev_tontine: k._commissions || 1, prelev_epargne: Number(k.mise_epargne) > 0 ? 1 : 0 };
    var st = agnEtatCarte({ id: k.ref, date_debut: k.date_debut, mise_tontine: k.mise_tontine, mise_epargne: k.mise_epargne, statut: k.statut }, cond, ops, aujourdhui);
    if (k.statut === 'ACTIVE') tontine += st.solde_tontine;
    epargne += st.cotise_epargne - st.commission_epargne;
  });
  operations.forEach(function (o) {
    if (o.type === 'COTISATION' && o.statut === 'VALIDE') epargne += Number(o.dette_epargne) || 0;
  });
  return { tontine: tontine, epargne: epargne };
}
function agnRepriseNbEch(k) {
  var m = String(k._codeCond || '').match(/(\d+)$/);
  return m ? Number(m[1]) : 31;
}

/**
 * Ajoute à chaque client une opération de solde d'ouverture pour que ses comptes tontine et épargne
 * soient égaux à ceux de l'ancienne application ; remplit solde_pwa et ecart de chaque compte rapprochable.
 */
function agnRepriseSoldesOuverture(res) {
  var auj = res.aujourdhui || '2099-12-31';
  var cartesParClient = {}, opsParClient = {};
  res.cartes.forEach(function (k) { (cartesParClient[k.client_ref] = cartesParClient[k.client_ref] || []).push(k); });
  res.operations.forEach(function (o) { (opsParClient[o.client_ref] = opsParClient[o.client_ref] || []).push(o); });
  var source = {};
  res.comptes.forEach(function (c) {
    if (c.nature !== 'CLIENT') return;
    var s = source[c.client_ref] = source[c.client_ref] || { tontine: 0, epargne: 0, avec: false };
    if (c.rapprochement === 'TONTINE') { s.tontine += c.solde_source; s.avec = true; }
    if (c.rapprochement === 'EPARGNE') { s.epargne += c.solde_source; s.avec = true; }
  });
  var P = res.source || 'CM', nomSource = (AGN_REPRISE_SOURCES[P] || {}).nom || P;
  var numClient = function (ref) { return ref.replace(/^[A-Z]+:C/, ''); };
  res.ouvertures = { nb: 0, somme_abs_tontine: 0, somme_abs_epargne: 0, sans_carte: [] };
  Object.keys(source).forEach(function (cl) {
    var s = source[cl];
    var cartes = cartesParClient[cl] || [];
    var base = agnRepriseSoldesClient(cartes, opsParClient[cl] || [], auj);
    var adjT = s.tontine - base.tontine, adjE = s.epargne - base.epargne;
    var portee = { tontine: base.tontine, epargne: base.epargne, ajuste: false };
    if (adjT !== 0 || adjE !== 0) {
      var porteuse = cartes.filter(function (k) { return k.statut === 'ACTIVE'; }).slice(-1)[0] || (adjT === 0 ? cartes.slice(-1)[0] : null);
      if (porteuse) {
        res.operations.push({ ref: P + ':Z' + numClient(cl), guid: 'IMP-' + P + '-SO-' + numClient(cl), date_terrain: res.date_import || '', type: 'COTISATION', utilisateur: 'import',
          caisse: '', sens: 1, client_ref: cl, carte_ref: porteuse.ref, montant: 0, part_tontine: 0, part_epargne: 0, statut: 'VALIDE',
          motif: 'Reprise ' + nomSource + ' : solde d\'ouverture (avances, frais et régularisations déjà passés dans l\'ancienne application)',
          code: 'IMPORTE', compte: '', dette_tontine: adjT, dette_epargne: adjE });
        (opsParClient[cl] = opsParClient[cl] || []).push(res.operations[res.operations.length - 1]);
        res.ouvertures.nb++; res.ouvertures.somme_abs_tontine += Math.abs(adjT); res.ouvertures.somme_abs_epargne += Math.abs(adjE);
        portee.ajuste = true;
      } else {
        res.ouvertures.sans_carte.push({ client_ref: cl, tontine: s.tontine, epargne: s.epargne });
      }
    }
    var apres = agnRepriseSoldesClient(cartes, opsParClient[cl] || [], auj);
    s.pwa = apres;
  });
  // solde_pwa par compte : le solde tontine PWA regroupe les comptes types 1 et 5 ; on le range sur le premier compte rapprochable
  var deja = {};
  res.comptes.forEach(function (c) {
    if (c.nature !== 'CLIENT' || c.rapprochement === 'AUTRE') return;
    var s = source[c.client_ref];
    var cle = c.client_ref + '|' + c.rapprochement;
    if (deja[cle]) { c.solde_pwa = ''; c.ecart = ''; return; }
    deja[cle] = 1;
    var pwa = s && s.pwa ? (c.rapprochement === 'TONTINE' ? s.pwa.tontine : s.pwa.epargne) : 0;
    var attendu = c.rapprochement === 'TONTINE' ? s.tontine : s.epargne;
    c.solde_groupe = attendu; // total du groupe rapproché (tontine = types 1 + 5) ; solde_source reste celui du compte
    c.solde_pwa = pwa; c.ecart = pwa - attendu;
  });
}

/** Rapport de contrôle : écarts de soldes, comptes non rapprochés. */
function agnRepriseControle(res) {
  var rapprochables = res.comptes.filter(function (c) { return c.nature === 'CLIENT' && c.rapprochement !== 'AUTRE' && c.solde_pwa !== undefined && c.solde_pwa !== ''; });
  var ecarts = rapprochables.filter(function (c) { return c.ecart !== 0; });
  var autres = res.comptes.filter(function (c) { return c.nature === 'CLIENT' && c.rapprochement === 'AUTRE'; });
  var interne = res.comptes.filter(function (c) { return c.nature === 'INTERNE'; });
  var caisses = res.comptes.filter(function (c) { return c.nature === 'CAISSE'; });
  var somme = function (l) { return l.reduce(function (s, c) { return s + c.solde_source; }, 0); };
  return {
    comptes_rapproches: rapprochables.length, ecarts: ecarts.length, liste_ecarts: ecarts.slice(0, 50),
    sans_carte_porteuse: res.ouvertures ? res.ouvertures.sans_carte.length : 0,
    comptes_hors_perimetre: autres.length, solde_hors_perimetre: somme(autres),
    comptes_internes: interne.length, solde_internes: somme(interne), caisses: caisses.length, solde_caisses: somme(caisses),
    ouvertures: res.ouvertures ? { nb: res.ouvertures.nb, somme_abs_tontine: res.ouvertures.somme_abs_tontine, somme_abs_epargne: res.ouvertures.somme_abs_epargne } : null,
    ok: ecarts.length === 0 && (!res.ouvertures || res.ouvertures.sans_carte.length === 0)
  };
}

/* ---------- Analyse des écarts (Excel) ---------- */

/** Analyse des écarts de soldes sur le résultat d'une lecture (avant import). Rien n'est écrit. */
function agnRepriseAnalyseEcarts(res) {
  var P = res.source || 'CM', nom = {}, collecteurs = {}, cartes = {}, ado = {}, avances = {}, adj = {}, sans = {}, src = {};
  (res.utilisateurs || []).forEach(function (u) { collecteurs[u.login] = u.nom || u.login; });
  (res.clients || []).forEach(function (c) { nom[c.ref] = c; });
  (res.cartes || []).forEach(function (k) { cartes[k.client_ref] = (cartes[k.client_ref] || 0) + 1; if (/ADO/.test(k._codeCond || '')) ado[k.client_ref] = (ado[k.client_ref] || 0) + 1; });
  (res.avances || []).forEach(function (a) { avances[a.client_ref] = (avances[a.client_ref] || 0) + (Number(a.montant_brut) || 0); });
  (res.operations || []).forEach(function (o) { if (String(o.guid || '').indexOf('IMP-' + P + '-SO-') === 0) adj[o.client_ref] = { t: Number(o.dette_tontine) || 0, e: Number(o.dette_epargne) || 0 }; });
  ((res.ouvertures || {}).sans_carte || []).forEach(function (x) { sans[x.client_ref] = x; });
  (res.comptes || []).forEach(function (c) {
    if (c.nature !== 'CLIENT') return;
    var s = src[c.client_ref] = src[c.client_ref] || { t: 0, e: 0 };
    if (c.rapprochement === 'TONTINE') s.t += c.solde_source;
    if (c.rapprochement === 'EPARGNE') s.e += c.solde_source;
  });
  var lignes = [];
  Object.keys(src).forEach(function (cl) {
    var sc = sans[cl], a = adj[cl] || { t: 0, e: 0 };
    var et = sc ? sc.tontine : a.t, ee = sc ? sc.epargne : a.e;
    if (!et && !ee) return;
    var c = nom[cl] || {};
    lignes.push({ client_ref: cl, nom: ((c.nom || '') + ' ' + (c.prenom || '')).trim(), telephone: c.telephone || '',
      collecteur: c.collecteur ? (collecteurs[c.collecteur] || c.collecteur) : '', cartes: cartes[cl] || 0, adogbe: ado[cl] || 0,
      ancien_t: src[cl].t, calcule_t: src[cl].t - et, ecart_t: et, ancien_e: src[cl].e, calcule_e: src[cl].e - ee, ecart_e: ee,
      avances: avances[cl] || 0, sans_carte: !!sc });
  });
  lignes.sort(function (x, y) { return Math.abs(y.ecart_t) + Math.abs(y.ecart_e) - Math.abs(x.ecart_t) - Math.abs(x.ecart_e); });
  return { avant_import: true, clients_rapproches: Object.keys(src).length, lignes: lignes, avances_total: (res.avances || []).reduce(function (s, a) { return s + (Number(a.montant_brut) || 0); }, 0) };
}

/**
 * Construit les feuilles de l'Excel des écarts (tableaux de lignes ; une cellule peut être { f: formule, v: valeur }).
 * analyse = résultat de agnRepriseAnalyseEcarts, ou { avant_import:false, clients_rapproches, lignes, avances_total } renvoyé par le serveur après import.
 * meta = { agence, code, environnement, source, date }
 */
function agnRepriseClasseurEcarts(analyse, meta) {
  var avant = !!analyse.avant_import, L = analyse.lignes.filter(function (x) { return !x.sans_carte; }), S = analyse.lignes.filter(function (x) { return x.sans_carte; });
  var somme = function (l, k) { return l.reduce(function (s, x) { return s + (Number(x[k]) || 0); }, 0); };
  var sa = function (l, k) { return l.reduce(function (s, x) { return s + Math.abs(Number(x[k]) || 0); }, 0); };
  var n = L.length, fin = n + 1;
  var ecarts = [['Client', 'Téléphone', 'Collecteur', 'Cartes', 'dont adogbè', 'Solde ancien tontine', 'Solde calculé tontine', 'Écart tontine', 'Solde ancien épargne', 'Solde calculé épargne', 'Écart épargne', 'Avances déjà versées', 'Écart tontine + avances']];
  L.forEach(function (x, i) {
    var r = i + 2;
    ecarts.push([x.nom || x.client_ref, x.telephone, x.collecteur || '(sans collecteur)', x.cartes, x.adogbe,
      avant ? x.ancien_t : '', avant ? x.calcule_t : '', x.ecart_t, avant ? x.ancien_e : '', avant ? x.calcule_e : '', x.ecart_e, x.avances,
      { f: 'H' + r + '+L' + r, v: x.ecart_t + x.avances }]);
  });
  var tot = function (col, k) { return { f: 'SUM(Ecarts!' + col + '2:' + col + (fin) + ')', v: somme(L, k) }; };
  var et = tot('H', 'ecart_t'), ee = tot('K', 'ecart_e'), av = tot('L', 'avances');
  var resume = [
    ['Rapprochement des soldes — ' + (avant ? 'avant import' : 'après import')], [],
    ['Agence', meta.agence || ''], ['Code', meta.code || ''], ['Environnement', meta.environnement || ''], ['Source', meta.source || ''], ['Date', meta.date || ''], [],
    ['Clients rapprochés (comptes tontine ou épargne)', analyse.clients_rapproches],
    ['Clients avec un écart et une carte active', n],
    ['Clients avec un écart sans carte active (à traiter à la main)', S.length],
    ['Clients avec une carte adogbè et un écart', avant ? L.filter(function (x) { return x.adogbe > 0; }).length : 'connu seulement avant l\'import'], [],
    ['Total des écarts tontine (ancien − calculé)', et], ['Total des écarts épargne (ancien − calculé)', ee],
    ['Somme des écarts tontine en valeur absolue', sa(L, 'ecart_t')], ['Somme des écarts épargne en valeur absolue', sa(L, 'ecart_e')],
    ['Avances déjà versées (clients de l\'onglet Ecarts)', av],
    ['Écart tontine restant après avances', { f: 'B14+B18', v: et.v + av.v }]];
  var cols = {};
  L.forEach(function (x) { var k = x.collecteur || '(sans collecteur)'; var c = cols[k] = cols[k] || { n: 0, t: 0, e: 0, av: 0 }; c.n++; c.t += x.ecart_t; c.e += x.ecart_e; c.av += x.avances; });
  var parCol = [['Collecteur', 'Clients avec écart', 'Écart tontine', 'Écart épargne', 'Avances déjà versées', 'Écart tontine + avances']];
  Object.keys(cols).sort(function (a, b) { return Math.abs(cols[b].t) - Math.abs(cols[a].t); }).forEach(function (k, i) {
    var c = cols[k]; parCol.push([k, c.n, c.t, c.e, c.av, { f: 'C' + (i + 2) + '+E' + (i + 2), v: c.t + c.av }]);
  });
  var m = parCol.length;
  parCol.push(['TOTAL', { f: 'SUM(B2:B' + m + ')', v: n }, { f: 'SUM(C2:C' + m + ')', v: et.v }, { f: 'SUM(D2:D' + m + ')', v: ee.v }, { f: 'SUM(E2:E' + m + ')', v: av.v }, { f: 'SUM(F2:F' + m + ')', v: et.v + av.v }]);
  var sansC = [['Client', 'Téléphone', 'Collecteur', 'Solde tontine', 'Solde épargne']];
  S.forEach(function (x) { sansC.push([x.nom || x.client_ref, x.telephone, x.collecteur || '(sans collecteur)', x.ecart_t, x.ecart_e]); });
  var lisez = [['Comment lire ce fichier'], [],
    ['Écart = solde de l\'ancienne application − solde que l\'application calcule à partir des cotisations reprises.'],
    ['Un écart négatif veut dire que le client a déjà reçu de l\'argent (avance, frais, régularisation) dans l\'ancienne application.'],
    ['À l\'import, une opération « solde d\'ouverture » égale à l\'écart est créée sur la carte active du client : son solde devient identique à l\'ancien.'],
    ['Les clients sans carte active gardent leur solde dans l\'onglet ComptesRepris du classeur ; ils sont listés dans l\'onglet « Sans carte active ».'],
    [avant ? 'Ce fichier a été calculé sur les fichiers chargés, avant l\'import. Rien n\'est encore écrit dans le classeur.' : 'Ce fichier est lu dans le classeur après l\'import (soldes d\'ouverture créés) ; les soldes ancien et calculé ne sont connus qu\'avant l\'import.']];
  return { 'Résumé': resume, 'Ecarts': ecarts, 'Par collecteur': parCol, 'Sans carte active': sansC, 'Lisez-moi': lisez };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { AGN_BAREME_DEFAUT: AGN_BAREME_DEFAUT, agnRepriseCM: agnRepriseCM, agnRepriseWD: agnRepriseWD, agnRepriseControle: agnRepriseControle, agnRepriseVerifier: agnRepriseVerifier, agnRepriseAgences: agnRepriseAgences, agnRepriseFiltrerAgence: agnRepriseFiltrerAgence,
    agnRepriseSoldesClient: agnRepriseSoldesClient, agnRepriseAnalyseEcarts: agnRepriseAnalyseEcarts, agnRepriseClasseurEcarts: agnRepriseClasseurEcarts, AGN_REPRISE_SOURCES: AGN_REPRISE_SOURCES, AGN_REPRISE_VERSION: AGN_REPRISE_VERSION };
}
