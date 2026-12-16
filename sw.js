// オフライン用：アプリのファイル一式を版ごとに保存し、保存したものを返す
// アプリのファイルを変えたら、必ず VERSION を上げること（上げないと iPad は古い版のまま）
const VERSION = 'v50';
const CACHE = 'minibas-scoresheet-' + VERSION;
const FILES = [
  './', './index.html', './manifest.webmanifest', './icon.svg', './css/style.css',
  './js/main.js', './js/model.js', './js/stats.js', './js/store.js', './js/sync.js',
  './js/ui/app.js', './js/ui/dom.js', './js/ui/setup.js', './js/ui/lineup.js', './js/ui/game.js',
  './js/ui/review.js', './js/ui/scoresheet.js', './js/ui/court.js', './js/ui/shotfill.js', './js/ui/analysis.js', './js/analysis.js', './js/ui/season.js', './js/season.js', './js/ui/help.js', './js/ui/eventedit.js', './js/version.js', './js/handoff.js', './js/ui/handoff.js', './js/pdf.js', './js/ui/export.js', './js/vendor/html2canvas.min.js',
];

self.addEventListener('install', e => {
  // HTTP のキャッシュを通さずに、この版のファイル一式をまとめて取ってくる
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('minibas-scoresheet-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// この版の保存分を返す（古い版と新しい版のファイルが混ざらない）。保存分になければネットから取る
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(caches.open(CACHE)
    .then(cache => cache.match(e.request, { ignoreSearch: true }))
    .then(hit => hit || fetch(e.request)));
});
