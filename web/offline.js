// Keep a usable last-known page if Wallpaper Engine starts before the local host.
const name = 'orbit-page-v1'
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(name)
  await cache.add('/')
  await self.skipWaiting()
})()))
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))
self.addEventListener('fetch', event => {
  if (event.request.url !== self.location.origin + '/' || event.request.method !== 'GET') return
  event.respondWith((async () => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 3500)
    try {
      const response = await fetch(event.request, {signal: controller.signal, cache: 'no-store'})
      if (response.ok) {
        const page = new Response(await response.arrayBuffer(), {headers: response.headers})
        const copy = page.clone()
        event.waitUntil(caches.open(name).then(cache => cache.put('/', copy)).catch(() => {}))
        return page
      }
    } catch {} finally { clearTimeout(timer) }
    return (await caches.match('/', {cacheName: name})) || Response.error()
  })())
})
