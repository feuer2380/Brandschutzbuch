/* Brandschutzbuch - Offline-Modus
   Die App und ihre Bibliotheken (PDF, QR-Leser, Excel) werden am Gerät gespeichert.
   Mit Internet: immer die neueste Version vom Server (Netz zuerst, max. 4 Sekunden warten).
   Ohne Internet: die gespeicherte Version - alle Daten liegen ohnehin am Gerät. */
var CACHE = 'bsb-offline-1';
var APP = './Brandschutzbuch.html';
var LIBS = [
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jsQR/1.4.0/jsQR.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'
];
/* nur diese fremden Adressen werden gespeichert (keine Datenbank-/Server-Anfragen) */
var CDN = /^https:\/\/(cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|unpkg\.com|www\.gstatic\.com\/firebasejs)\//;

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all([APP].concat(LIBS).map(function (u) {
      return fetch(u, { cache: 'reload', mode: u.indexOf('http') === 0 ? 'cors' : 'same-origin' })
        .then(function (r) { if (r && r.ok) return c.put(u === APP ? appKey() : u, r); })['catch'](function () {});
    }));
  }));
  self.skipWaiting();
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.map(function (k) { if (k !== CACHE) return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
function appKey() { return new URL(APP, self.registration.scope).href; }
/* HTML-Seiten ohne ?v=... / ?check=... / ?cloud speichern, damit der Speicher nicht vollläuft */
function seitenKey(req) { var u = new URL(req.url); return u.origin + u.pathname; }
function mitZeitlimit(p, ms) {
  return new Promise(function (ok, nein) {
    var t = setTimeout(function () { nein(new Error('timeout')); }, ms);
    p.then(function (r) { clearTimeout(t); ok(r); }, function (er) { clearTimeout(t); nein(er); });
  });
}
self.addEventListener('message', function (e) {
  if (e.data === 'bsb-offline-status') {
    caches.open(CACHE).then(function (c) {
      return Promise.all([c.match(appKey()), c.match(LIBS[0]), c.match(LIBS[2])]);
    }).then(function (r) { if (e.source) e.source.postMessage({ bsbOffline: true, app: !!r[0], pdf: !!r[1], qr: !!r[2] }); });
  }
});
self.addEventListener('fetch', function (e) {
  var req = e.request; if (req.method !== 'GET') return;
  var url = req.url, gleich = url.indexOf(self.location.origin) === 0;
  if (gleich && /\.php(\?|$)/.test(url)) return;             /* Server-Datenbank nie aus dem Speicher */
  var seite = gleich && (req.mode === 'navigate' || /\.html?(\?|$)/.test(url));
  if (seite) {
    var key = seitenKey(req);
    e.respondWith(mitZeitlimit(fetch(req), 4000).then(function (r) {
      if (r && r.ok) { var cp = r.clone(); caches.open(CACHE).then(function (c) { c.put(key, cp); }); }
      return r;
    })['catch'](function () {
      return caches.match(key).then(function (m) { return m || caches.match(appKey()); }).then(function (m) {
        return m || new Response('<meta charset="utf-8"><p style="font:16px sans-serif;padding:20px">Kein Internet - und die App ist auf diesem Gerät noch nicht gespeichert. Bitte einmal mit Internet öffnen.</p>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      });
    }));
    return;
  }
  if (CDN.test(url) || (gleich && /\.(png|jpe?g|json|js)(\?|$)/.test(url))) {
    /* Bibliotheken: zuerst aus dem Speicher (schnell, offline), im Hintergrund auffrischen */
    e.respondWith(caches.open(CACHE).then(function (c) {
      return c.match(req, { ignoreVary: true }).then(function (m) {
        var netz = fetch(req).then(function (r) { if (r && (r.ok || r.type === 'opaque')) c.put(req, r.clone()); return r; });
        if (m) { netz['catch'](function () {}); return m; }
        return netz;
      });
    }));
  }
});
