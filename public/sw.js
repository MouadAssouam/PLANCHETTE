// Self-hosted offline Service Worker for PLANCHETTE (Spec 4, Requirement 7; NEV-6, nurse item 13).
// Pre-caches the app shell, all built Vite JS/CSS chunks (injected by scripts/gen-sw-assets.mjs at build time),
// the manifest, and the self-hosted MediaPipe model + WASM files. /api/suggest stays strictly network-only.

// v2: v1 also held dev-server modules (/src/*, /@vite/*), cached for good; activating v2 deletes it.
const CACHE_NAME = 'planchette-offline-v2';

// __PRECACHE_ASSETS__ is replaced in dist/sw.js during `npm run build` with every built asset under dist/assets/.
const BUILT_ASSETS = /* __PRECACHE_ASSETS__ */ [];

const CORE_PRECACHE = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/models/face_landmarker.task',
  '/models/wasm/vision_wasm_internal.js',
  '/models/wasm/vision_wasm_internal.wasm',
  '/models/wasm/vision_wasm_module_internal.js',
  '/models/wasm/vision_wasm_module_internal.wasm',
  ...BUILT_ASSETS,
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        CORE_PRECACHE.map((url) =>
          cache.add(url).catch(() => {
            // In dev mode or partial environments, ignore optional URLs that do not exist yet.
          }),
        ),
      ),
    ).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never cache /api/suggest: AI suggestions stay strictly network-only with client 2 s local fallback (AI-3, NEV-6).
  if (url.pathname.startsWith('/api/')) return;

  // HTML navigations (including query-string demo URLs like /?mouse=1): network-first, falling back to cached /index.html.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put('/index.html', copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match('/index.html').then((hit) => hit ?? caches.match('/'))),
    );
    return;
  }

  // Everything outside the build's hashed chunks and the model files (the manifest, and every module of a dev server)
  // comes from the network, so a new version shows on the next load; the cached copy is only the offline fallback.
  const fixedName = url.pathname.startsWith('/assets/') || url.pathname.startsWith('/models/');
  if (!fixedName) {
    event.respondWith(
      fetch(req).catch(() => caches.match(url.pathname).then((hit) => hit ?? Response.error())),
    );
    return;
  }

  // Built chunks (content-hashed names) and MediaPipe models: cache-first (matching by pathname too so crossorigin
  // module scripts hit).
  event.respondWith(
    caches.match(req, { ignoreSearch: true })
      .then((hit) => hit ?? caches.match(url.pathname))
      .then((hit) => {
        if (hit) return hit;
        return fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(url.pathname, copy)).catch(() => {});
          }
          return res;
        });
      }),
  );
});
