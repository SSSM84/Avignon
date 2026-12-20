// Service worker : l'appli fonctionne hors ligne (dans un coffre de véhicule, sans réseau).
// Règle reprise de MySMUR : changer CACHE à chaque modification d'un fichier de la liste.
const CACHE = 'checklist-sds84-v33';
const FICHIERS = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/arbre.js', 'js/dates.js', 'js/stockage.js', 'js/demo.js', 'js/types.js', 'js/synchro.js', 'js/photos.js', 'js/config.js', 'js/pharmacie.js', 'js/recadrage.js', 'js/bibliotheque.js', 'js/saisie.js', 'js/controles.js',
  'icons/icone.svg', 'icons/icone-192.png', 'icons/icone-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FICHIERS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((cles) => Promise.all(cles.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Réseau d'abord (pour recevoir les mises à jour), cache si hors ligne.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copie = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copie)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))));
});

// Notification « un conducteur demande l'accès » : l'appui ouvre (ou ramène) l'appli sur l'écran Accès conducteurs.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const cible = new URL((e.notification.data && e.notification.data.url) || '#acces', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((fenetres) => {
    const f = fenetres[0];
    if (f) return f.navigate(cible).then((x) => (x || f).focus()).catch(() => f.focus());
    return self.clients.openWindow(cible);
  }));
});
