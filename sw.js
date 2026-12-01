/* Villa Ninita - service worker: permite abrir o app sem internet */
const CACHE = 'vn-prod-v1';
const ARQ = ['./','./index.html','./styles.css','./config.js','./app.js',
            './manifest.json','./assets/img/logo.png','./assets/img/icone.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQ)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;                        // nunca intercepta gravacao
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;              // deixa Supabase e CDN passarem
  // rede primeiro, cache como reserva: nunca fica preso numa versao antiga
  e.respondWith(
    fetch(req).then(r => {
      const copia = r.clone();
      caches.open(CACHE).then(c => c.put(req, copia)).catch(()=>{});
      return r;
    }).catch(() => caches.match(req).then(r => r || caches.match('./index.html')))
  );
});
