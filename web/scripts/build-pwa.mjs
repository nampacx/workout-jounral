import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

const dist = new URL('../dist/', import.meta.url);

const manifest = {
  name: 'Workout Journal',
  short_name: 'Workouts',
  description: 'Plan and track workouts, including offline workout sessions.',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  theme_color: '#111827',
  background_color: '#111827',
  icons: [
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: '/icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
};

await writeFile(new URL('manifest.webmanifest', dist), `${JSON.stringify(manifest, null, 2)}\n`);

async function filesUnder(path) {
  const entries = await readdir(path, { withFileTypes: true });
  const files = await Promise.all(entries.map(async (entry) => {
    const full = join(path, entry.name);
    return entry.isDirectory() ? filesUnder(full) : [full];
  }));
  return files.flat();
}

const excluded = new Set(['sw.js', 'staticwebapp.config.template.json']);
const precacheFiles = (await filesUnder(dist.pathname))
  .filter((file) => !excluded.has(relative(dist.pathname, file)))
  .sort();
const digest = createHash('sha256');
for (const file of precacheFiles) {
  digest.update(relative(dist.pathname, file));
  digest.update(await readFile(file));
}
const version = digest.digest('hex').slice(0, 16);
const precache = precacheFiles.map((file) => `/${relative(dist.pathname, file).replaceAll('\\', '/')}`);

const serviceWorker = `const CACHE = 'workout-journal-${version}';
const PRECACHE = ${JSON.stringify(precache)};
const PRECACHE_SET = new Set(PRECACHE);

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((key) => key.startsWith('workout-journal-') && key !== CACHE).map((key) => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin ||
      url.pathname.startsWith('/api/') || url.pathname.startsWith('/.auth/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match('/index.html')));
    return;
  }

  if (PRECACHE_SET.has(url.pathname)) {
    event.respondWith(caches.match(request, { ignoreSearch: true })
      .then((cached) => cached ?? fetch(request)));
  }
});
`;

await writeFile(new URL('sw.js', dist), serviceWorker);
