/* v5.87 : classement des paramètres de l'agence par rubrique (affichage seulement ; aucun nom ni valeur ne change). */
(function (g) {
  var RUBRIQUES = [
    { id: 'flux', titre: 'Flux et validations', sous: ['Modes de circuit', 'Validations', 'Délais et relances', 'Double contrôle'] },
    { id: 'securite', titre: 'Sécurité, connexion et sessions' },
    { id: 'espace', titre: 'Espace client et abonnements' },
    { id: 'paiement', titre: 'Paiement en ligne et mobile money' },
    { id: 'alertes', titre: 'Alertes et notifications', sous: ['Alertes de gestion', 'Abonnement et rappels', 'WhatsApp', 'SMS', 'Notifications push et groupe'] },
    { id: 'recus', titre: 'Reçus, relevés et logos' },
    { id: 'numero', titre: 'Numérotation et téléphone' },
    { id: 'epargne', titre: 'Épargne, intérêts, avances et cartes', sous: ['Intérêts', 'Plans d\'épargne', 'Retraits et restitution', 'Avances et remboursements', 'Excédent, acompte et renouvellement'] },
    { id: 'credit', titre: 'Crédit et prêt' },
    { id: 'adogbe', titre: 'Adogbè et bouquets', sous: ['Activation et cycles', 'Périodicités et jours', 'Commissions et frais', 'Abandon et pénalités', 'Livraison', 'Articles et bouquets'] },
    { id: 'tg', titre: 'Tontine de groupe' },
    { id: 'terrain', titre: 'Terrain, tournée, GPS et performance', sous: ['Tournée et promesses', 'GPS', 'Saisie hors ligne', 'Retards et recouvrement', 'Performance et primes', 'Score client', 'Portefeuille et divers'] },
    { id: 'dossier', titre: 'Dossier client : KYC et photos' },
    { id: 'caisse', titre: 'Caisse, comptabilité, clôture et archivage', sous: ['Comptabilité', 'Clôture et arrêtés', 'Archivage', 'Plafonds et transferts de caisse', 'Virements entre clients', 'Licence et autres'] },
    { id: 'autres', titre: 'Autres' }
  ];
  var FLUX = {
    0: /^(deboursement_flux|annulation_flux|virement_flux|restitution_epargne_flux)$/,
    1: /^(retrait_groupe_actif|retrait_groupe_validation|retrait_validation_seuil|carte_validation_produits|carte_validation_seuil_mise|carte_attente_cotisations|renouvellement_validation|achat_validation_actif|achat_seuil_validation|paiement_qr_validation|credit_validation_agence|credit_validation_groupe_seuil|pret_validation_agence|pret_validation_groupe_seuil|deboursement_groupe_validateur|suspension_pendant_demande|annulation_jour_libre|annulation_jour_types)$/,
    2: /^(validation_delai_heures|annulation_delai_heures|deboursement_delai_heures|circuit_relance_heures|transfert_agence_relance_heures)$/,
    3: /^(double_controle_seuil_[a-z_]+|fractionnement_controle|fractionnement_fenetre_heures)$/
  };
  var REGLES = [
    ['alertes', /^(alertes?_|abo_alertes_|abo_sms_|notif|push_)/],
    ['securite', /^(blocage|nuit_|mdp_|session|inactivite|journal_integ)/],
    ['espace', /^(espace_|abo_|pin_|qr_auth)/],
    ['paiement', /^(paiement_|mobile_money|achat_mobile)/],
    ['recus', /^(recu_|logo|message_ticket|releve|autorite|agence_)/],
    ['numero', /^(carte_pref|carte_chiff|carnet_|contrat_|telephone)/],
    ['credit', /^(credit|pret_)/],
    ['tg', /^tg_/],
    ['adogbe', /^(adogbe|bouquet|cycles|perf_livraison|frais_|produits_remplacement)/],
    ['epargne', /^(interet|plan_|retrait_|remb_avance|avance_|restitution|excedent|priorite_tontine|dette_prioritaire|acompte|deboursement_pcn|renouv|carte_terminee|repartition|commission_rythme)/],
    ['terrain', /^(tournee|promesse|gps_|terrain|recouvrement|retard_|objectif|prime|perf_|par_seuil|portefeuille|collecteur_|plafond_hors|souffrance|score_|billetage)/],
    ['dossier', /^(kyc|photo|piece|facture)/],
    ['caisse', /^(compta|cloture|archiv|plafond_caisse|transfert|virement|licence|arrete)/]
  ];
  var SOUS = {
    alertes: [/^alerte_/, /^(alertes_(actif|canal|retard|rappel)|abo_alertes_)/, /^alertes_(wa|modele)/, /^(alertes_sms|abo_sms)/, /./],
    epargne: [/^interet/, /^plan_/, /^(retrait_|restitution)/, /^(avance_|remb_avance|deboursement_pcn|priorite_tontine|dette_prioritaire)/, /./],
    adogbe: [/^(adogbe_actif|adogbe_cycle|cycles|adogbe_jours_par_mois|adogbe_horizon)/, /^(adogbe_jours_exclus|adogbe_periodicites|adogbe_decalage)/, /^(adogbe_commission|adogbe_regime|adogbe_montant|adogbe_arrondi|frais_|perf_livraison)/, /^adogbe_(abandon|penalite)/, /^adogbe_(code|photo)/, /./],
    terrain: [/^(tournee|promesse)/, /^gps_/, /^(terrain|plafond_hors)/, /^(retard_|recouvrement|souffrance|par_seuil)/, /^(objectif|prime|perf_)/, /^score_/, /./],
    caisse: [/^compta/, /^(cloture|arrete)/, /^archiv/, /^(plafond_caisse|transfert)/, /^virement/, /./]
  };
  function sousRub(id, cle) {
    var t = SOUS[id]; if (!t) return -1;
    for (var k = 0; k < t.length; k++) if (t[k].test(cle)) return k;
    return t.length - 1;
  }
  function agnRubriqueParam(cle) {
    cle = String(cle);
    if (!/^(alertes?_|abo_alertes_|abo_sms_|notif|push_)/.test(cle)) {
      for (var s = 0; s < 4; s++) if (FLUX[s].test(cle)) return { r: 'flux', s: s };
    }
    for (var i = 0; i < REGLES.length; i++) if (REGLES[i][1].test(cle)) return { r: REGLES[i][0], s: sousRub(REGLES[i][0], cle) };
    return { r: 'autres', s: -1 };
  }
  g.AGN_RUBRIQUES = RUBRIQUES; g.agnRubriqueParam = agnRubriqueParam;
  if (typeof module !== 'undefined' && module.exports) module.exports = { RUBRIQUES: RUBRIQUES, agnRubriqueParam: agnRubriqueParam };
})(typeof window !== 'undefined' ? window : globalThis);
