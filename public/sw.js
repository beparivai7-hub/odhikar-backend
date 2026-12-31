// প্যানেলের খোলসটা ফোনে ধরে রাখা, যাতে অ্যাপের মতো খোলে।
// ডাটা (অর্ডার/পণ্য) সবসময় সার্ভার থেকে আসবে — ক্যাশ থেকে নয়।
const CACHE = 'eco-panel-v1';
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/manifest.webmanifest', '/icon.svg'])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.pathname.startsWith('/api/')) return; // ডাটা সরাসরি সার্ভার থেকে
  e.respondWith(
    fetch(e.request).then((r) => {
      const copy = r.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return r;
    }).catch(() => caches.match(e.request))
  );
});
