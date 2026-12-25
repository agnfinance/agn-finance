/* Politique de sécurité du contenu (CSP) — v4.7.
 * Interrupteur : AGN_CONFIG.csp_active ('OUI' pour l'appliquer ; vide ou 'NON' = aucune CSP, comportement de la v4.6).
 * Ce fichier doit être chargé juste après config.js, avant tous les autres scripts.
 * Les violations sont gardées dans window.AGN_CSP_VIOLATIONS (et dans localStorage 'agn_csp') et signalées par un bandeau. */
(function () {
  var cfg = window.AGN_CONFIG || {};
  window.AGN_CSP_VIOLATIONS = [];
  if (String(cfg.csp_active || 'NON').toUpperCase() !== 'OUI') return;
  function origine(u) { try { return new URL(u, location.href).origin; } catch (e) { return ''; } }
  var cibles = ['https://script.google.com', 'https://script.googleusercontent.com'];
  [cfg.maitre_url].concat((cfg.agences || []).map(function (a) { return a.url; }), cfg.csp_hotes_autorises || []).forEach(function (u) {
    var o = u ? origine(u) : '';
    if (o && o !== 'null' && cibles.indexOf(o) === -1) cibles.push(o);
  });
  var politique = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "connect-src 'self' https://fcm.googleapis.com https://fcmregistrations.googleapis.com https://firebaseinstallations.googleapis.com " + cibles.join(' '),
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'"
  ].join('; ');
  document.addEventListener('securitypolicyviolation', function (e) {
    var v = { directive: e.violatedDirective, cible: e.blockedURI, page: location.pathname, le: new Date().toISOString() };
    window.AGN_CSP_VIOLATIONS.push(v);
    try { localStorage.setItem('agn_csp', JSON.stringify(window.AGN_CSP_VIOLATIONS.slice(-50))); } catch (x) {}
    var b = document.getElementById('bandeau-csp');
    if (!b && document.body) {
      b = document.createElement('div'); b.id = 'bandeau-csp';
      b.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:99999;background:#b00020;color:#fff;font:12px sans-serif;padding:6px 10px';
      document.body.appendChild(b);
    }
    if (b) b.textContent = 'CSP : ' + window.AGN_CSP_VIOLATIONS.length + ' blocage(s). Dernier : ' + v.directive + ' → ' + v.cible;
  });
  var m = document.createElement('meta');
  m.httpEquiv = 'Content-Security-Policy'; m.content = politique;
  document.head.appendChild(m);
})();
