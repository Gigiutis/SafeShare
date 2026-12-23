// This cache accepts only build assets. No runtime writes or catch-all caching.
const prefix = 'safeshare:' + self.registration.scope + ':'
const current = prefix + '__VERSION__'
const assets = ['index.html', 'app.webmanifest', 'icon-192.png', 'icon-512.png']
const url = path => new URL(path, self.registration.scope).href
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(current)
    await cache.addAll(assets.map(path => new Request(url(path), { cache: 'reload' })))
    await self.skipWaiting()
  })())
})
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== current) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return
  const href = event.request.url
  const asset = href === url('./') ? 'index.html' : assets.find(path => url(path) === href)
  if (asset) event.respondWith(caches.open(current).then(async cache =>
    (await cache.match(url(asset))) || Response.error()))
})
