const prefix = 'plain-notes-shell-'
const version = prefix + 'v1'
const assets = ['index.html', 'style.css', 'icons.js', 'app.js', 'store.js',
  'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png']
const urls = new Set(assets.map(path => new URL(path, self.registration.scope).href))

self.addEventListener('install', event => {
  event.waitUntil(caches.open(version).then(cache =>
    cache.addAll([...urls].map(url => new Request(url, { cache: 'reload' })))
  ))
})

// Keep the active version until all open windows have closed.
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== version)
      .map(key => caches.delete(key)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return
  const url = new URL(event.request.url)
  url.search = ''
  if (url.href === self.registration.scope) url.pathname += 'index.html'
  if (!urls.has(url.href)) return
  event.respondWith((async () => {
    const cache = await caches.open(version)
    const hit = await cache.match(url.href)
    if (hit) return hit
    const response = await fetch(event.request)
    if (response.ok) await cache.put(url.href, response.clone())
    return response
  })())
})
