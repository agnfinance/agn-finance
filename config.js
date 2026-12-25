/* Configuration de l'application AGN FINANCE Web.
 * Pour chaque agence : collez l'adresse « /exec » de son script Google (Déployer > Gérer les déploiements).
 * Ajoutez une ligne par agence. Le code doit être celui inscrit dans l'onglet Parametres de l'agence.
 */
window.AGN_CONFIG = {
  // Version 2.0 : adresse « /exec » du Maître AGN. Si elle est renseignée, tout le monde utilise le même lien et le Maître trouve l'entité.
  // Laissez vide pour l'ancien fonctionnement (une liste d'agences ci-dessous).
  maitre_url: 'https://script.google.com/macros/s/AKfycbzSavUyMEnX0StYkYfM9glTmbnvFGmJDDN0XcAwk_LdEIK-Wk4ZIHEhQXzaYuilx8Y/exec',
  agences: [
    { code: 'AG01', nom: 'Agence 1', url: 'https://script.google.com/macros/s/COLLEZ_ICI_L_ADRESSE_EXEC_DE_L_AGENCE_1/exec' }
  ],
  indicatif_pays: '229', // pour les liens WhatsApp (Bénin)
  // Politique de sécurité du contenu (CSP) : 'NON' par défaut. Mettre 'OUI' sur une copie d'essai, puis en production après validation.
  // Notifications push (v5.77) : valeurs PUBLIQUES du projet Firebase (Paramètres du projet > Général > Vos applications > Configuration, et Cloud Messaging > Certificats Web Push).
  // Laissez vide : « Notifications non configurées ». La clé privée du compte de service, elle, ne va JAMAIS ici : elle se dépose dans le Maître.
  firebase: { apiKey: '', projectId: '', messagingSenderId: '', appId: '', vapidKey: '' },
  csp_active: 'NON',
  // Autres adresses à autoriser (seulement si l'agence n'est pas sur script.google.com), ex. ['https://mon-serveur.exemple']
  csp_hotes_autorises: []
};
