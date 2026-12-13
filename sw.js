/* 콩케어 Service Worker
 * - 앱 껍데기(index.html)와 정보 데이터(data/*.json)를 미리 저장해 오프라인에서도 열립니다.
 * - 화면 이동(index.html)과 정보 파일은 네트워크를 먼저 보고, 실패하면 저장된 사본을 씁니다.
 * - 아이콘·QR 라이브러리처럼 잘 안 바뀌는 파일은 저장된 것을 먼저 씁니다.
 * - 새 버전은 앱 화면에서 "지금 적용"을 누르면 바로 활성화됩니다(SKIP_WAITING).
 */
const VERSION = '2.0.0';
const CACHE = 'kongcare-' + VERSION;

// 어느 경로에 배포되어도(루트·하위 폴더) 동작하도록 등록 범위 기준 상대 경로를 씁니다.
const SCOPE = self.registration.scope;
const relative = [
  'index.html',
  'manifest.webmanifest',
  'version.json',
  'data/info.json',
  'data/news.json',
  'vendor/qrcode.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon-180.png',
  'icons/favicon-32.png'
];
const PRECACHE = relative.map(function (p) { return new URL(p, SCOPE).href; });

const NETWORK_TIMEOUT = 3500;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // 하나가 실패해도 설치는 끝나도록 개별적으로 담습니다.
    await Promise.all(PRECACHE.map((url) =>
      cache.add(new Request(url, { cache: 'reload' })).catch(() => {})
    ));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') self.skipWaiting();
  if (data.type === 'PING') {
    event.source && event.source.postMessage({ type: 'PONG', version: VERSION });
  }
});

function isNavigation(request) {
  return request.mode === 'navigate' ||
    (request.headers.get('accept') || '').includes('text/html');
}

function cacheablePath(pathname) {
  return pathname.startsWith('/data/') || pathname === '/version.json';
}

async function networkFirst(request, fallbackUrl) {
  const cache = await caches.open(CACHE);
  try {
    const response = await Promise.race([
      fetch(request, { cache: 'no-store' }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), NETWORK_TIMEOUT))
    ]);
    if (response && response.ok) {
      cache.put(request, response.clone()).catch(() => {});
      return response;
    }
    throw new Error('bad status ' + (response && response.status));
  } catch (err) {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    if (fallbackUrl) {
      const fallback = await cache.match(fallbackUrl);
      if (fallback) return fallback;
    }
    return new Response('오프라인 상태입니다. 잠시 뒤 다시 시도해 주세요.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response && response.ok) cache.put(request, response.clone()).catch(() => {});
    return response;
  } catch (err) {
    return new Response('', { status: 504 });
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // 외부 공식 사이트 링크는 브라우저가 직접 엽니다.

  if (isNavigation(request)) {
    event.respondWith(networkFirst(request, new URL('index.html', SCOPE).href));
    return;
  }
  if (cacheablePath(url.pathname)) {
    event.respondWith(networkFirst(request));
    return;
  }
  event.respondWith(cacheFirst(request));
});
