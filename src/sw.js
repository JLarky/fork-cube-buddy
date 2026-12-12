// Vite supplies version and assets for this build. Cache names are origin-wide,
// so keep different installations on the same Pages domain independent.
const scope = self.registration.scope
const prefix = `cube-buddy:${scope}:`
const cacheName = prefix + version
const files = new Map(assets.map(([path, hash]) => [new URL(path, scope).href, hash]))

self.addEventListener('install', (event) => {
  // Install atomically. A missing file or a stale index.html during deployment
  // must not replace the working offline copy with a mixture of releases.
  const requests = Array.from(
    files,
    ([url, hash]) => new Request(url, { cache: 'reload', integrity: `sha256-${hash}` }),
  )
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(requests)))
})

// Don't skip waiting: keep the current release until its last lesson window closes.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith(prefix) && name !== cacheName) await caches.delete(name)
      }
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (request.mode === 'navigate') {
    url.search = ''
    if (url.href === scope) url.pathname += 'index.html'
  }
  if (!files.has(url.href)) return
  event.respondWith(caches.match(url.href, { cacheName }).then((hit) => hit || fetch(request)))
})
