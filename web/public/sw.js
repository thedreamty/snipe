const SHELL_CACHE = 'snipe-shell-v2';
const MEDIA_CACHE = 'snipe-media-v1';
const SHARE_CACHE = 'snipe-share-v1';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(['/manifest.webmanifest', '/icon.svg']))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // PWA Web Share Target handler
  if (req.method === 'POST' && url.pathname === '/share-target') {
    event.respondWith(
      (async () => {
        try {
          const formData = await req.formData();
          const file = formData.get('media');
          if (file && file instanceof File) {
            const cache = await caches.open(SHARE_CACHE);
            const headers = new Headers({
              'Content-Type': file.type || 'application/octet-stream',
              'X-File-Name': encodeURIComponent(file.name || 'shared-media'),
            });
            await cache.put('/__shared_media__', new Response(file, { headers }));
          }
        } catch {
          // fall through to redirect
        }
        return Response.redirect('/?shared=1', 303);
      })()
    );
    return;
  }

  // Cache immutable media GET responses (skip Range partial requests)
  if (
    req.method === 'GET' &&
    url.pathname.startsWith('/api/media/') &&
    !req.headers.has('range')
  ) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(MEDIA_CACHE);
        const cached = await cache.match(req);
        if (cached) return cached;
        const fresh = await fetch(req);
        if (fresh.ok && fresh.status === 200) {
          cache.put(req, fresh.clone()).catch(() => {});
        }
        return fresh;
      })()
    );
    return;
  }

  if (url.pathname.startsWith('/api/')) {
    return;
  }

  event.respondWith(
    fetch(req).catch(() => caches.match(req))
  );
});
