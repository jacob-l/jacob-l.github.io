const prefix = 'plain-notes-shell-'
// Bump together with #version in index.html on each release.
const release = '3'
const version = prefix + 'v' + release
const assets = ['index.html', 'style.css', 'icons.js', 'app.js', 'store.js', 'updates.js',
  'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png']
const urls = new Set(assets.map(path => new URL(path, self.registration.scope).href))

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(version)
    // Use a fresh URL for each deployment, even behind a CDN.
    const requests = [...urls].map(url => new Request(url + '?v=' + release, {cache:'reload'}))
    await cache.addAll(requests)
    const page = await cache.match(requests[0])
    if (!(await page.text()).includes('id="version">' + release + '</span>')) {
      throw new Error('Incomplete Notes release')
    }
  })())
})

self.addEventListener('message', event => {
  if (event.data === 'VERSION') event.ports[0]?.postMessage(release)
  if (event.data === 'APPLY_UPDATE') event.waitUntil(self.skipWaiting())
})

// Activate on request, or normally once all windows have closed.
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
    const hit = await cache.match(url.href, {ignoreSearch:true})
    if (hit) return hit
    const response = await fetch(event.request)
    if (response.ok) await cache.put(url.href, response.clone())
    return response
  })())
})
