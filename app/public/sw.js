// 밤장사 신호등 · 서비스 워커(A03 · 12/15) — 알림 받기 · 알림 누르면 화면 열기 · 화면 캐시
//   push              → showNotification(title, {body, tag, data:{url}, icon})
//   notificationclick → 같은 주소 창이 있으면 앞으로, 없으면 새로 열기(같은 사이트 주소만)
//   fetch             → 화면(HTML)은 네트워크 먼저(안 되면 저장본) · /fonts · 아이콘은 저장본 먼저 · /api 는 손대지 않음
const CACHE = 'nh-v2'; // 12/15 글꼴 262KB 판으로 바뀜(B02) → 옛 캐시 지움
const STATIC_RE = /^\/(fonts\/.+|icon(-\d+)?\.(png|svg))$/;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { body: event.data ? event.data.text() : '' }; }
  const title = d.title || '밤장사 신호등';
  const opts = {
    body: d.body || '',
    tag: d.tag || undefined,
    renotify: !!d.tag,
    data: { url: d.url || '/owner' },
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    lang: 'ko',
  };
  event.waitUntil(self.registration.showNotification(title, opts));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  let url = '/owner';
  try {
    const u = new URL((event.notification.data && event.notification.data.url) || '/owner', self.location.origin);
    if (u.origin === self.location.origin) url = u.href; // 다른 사이트 주소는 열지 않음
  } catch { /* 기본 주소 */ }
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (w.url === url && 'focus' in w) return w.focus();
    }
    return self.clients.openWindow(url);
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin !== self.location.origin || u.pathname.startsWith('/api/')) return;

  if (STATIC_RE.test(u.pathname)) {
    // 글꼴 · 아이콘 = 저장본 먼저
    event.respondWith((async () => {
      const c = await caches.open(CACHE);
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone());
      return res;
    })());
    return;
  }

  const isHtml = req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html');
  if (isHtml) {
    // 화면 = 네트워크 먼저(늘 새 판) · 끊기면 저장본
    event.respondWith((async () => {
      const c = await caches.open(CACHE);
      try {
        const res = await fetch(req);
        if (res.ok) c.put(req, res.clone());
        return res;
      } catch (e) {
        const hit = (await c.match(req)) || (await c.match('/'));
        if (hit) return hit;
        throw e;
      }
    })());
  }
});
