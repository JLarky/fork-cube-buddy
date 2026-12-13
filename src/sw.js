// Vite supplies version and assets for this build. Cache names are origin-wide,
// so keep different installations on the same Pages domain independent.
const scope = self.registration.scope
const prefix = `cube-buddy:${scope}:`
const cacheName = prefix + version
const files = new Map(assets.map(([path, hash]) => [new URL(path, scope).href, hash]))
const oldCaches = async () =>
  (await caches.keys()).filter((name) => name.startsWith(prefix) && name !== cacheName)

self.addEventListener('install', (event) => {
  // Install atomically. A missing file or a stale index.html during deployment
  // must not replace the working offline copy with a mixture of releases.
  const requests = Array.from(
    files,
    ([url, hash]) => new Request(url, { cache: 'reload', integrity: `sha256-${hash}` }),
  )
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName)
      try {
        await cache.addAll(requests)
      } catch (error) {
        await caches.delete(cacheName)
        throw error
      }
      // A standalone app can stay open indefinitely. Don't wait for all
      // windows to close; each page decides when it's safe to reload.
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const previous = await oldCaches()
      // Keep one previous release for lazy assets in an ongoing lesson.
      if ((await self.clients.matchAll({ includeUncontrolled: true })).length) previous.pop()
      await Promise.all(previous.map((name) => caches.delete(name)))
      await self.clients.claim()
    })(),
  )
})

async function previousAsset(request) {
  for (const name of await oldCaches()) {
    const hit = await caches.match(request, { cacheName: name })
    if (hit) return hit
  }
  return fetch(request)
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (request.mode === 'navigate') {
    url.search = ''
    url.hash = ''
    if (url.href === scope) url.pathname += 'index.html'
  }
  if (files.has(url.href)) {
    event.respondWith(caches.match(url.href, { cacheName }).then((hit) => hit || fetch(request)))
  } else if (url.href.startsWith(scope + 'assets/')) {
    // Only the content-hashed Vite files can be shared across releases.
    event.respondWith(previousAsset(request))
  }
})
