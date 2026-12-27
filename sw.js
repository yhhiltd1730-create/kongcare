/* 콩케어 v3.7.0 Service Worker
 * - 앱 껍데기·스타일·스크립트·정보·기준표·아라 지식을 미리 저장해 오프라인에서도 열립니다.
 * - 화면 이동(index.html)과 데이터(data/*.json, version.json)와 코드(js/·blocks/·assets/)는 네트워크를 먼저 보고, 실패하면 저장된 사본을 씁니다.
 *   (v3.3.1: 구버전 캐시 JS가 새 HTML과 섞여 통화 버튼이 죽는 현상을 막기 위해 스크립트도 네트워크 우선으로 바꿈)
 * - 아이콘·vendor 는 저장본을 먼저 주고 뒤에서 조용히 새 파일로 바꿉니다(stale-while-revalidate).
 * - v3.5.0: js/voice-bridge.js 프리캐시 추가(집 PC 사람 목소리 브리지 클라이언트 — 기본 꺼짐).
 * - v3.5.1: data/yeosu_jobs.json 프리캐시 추가(여수시 장애인 일자리·공식 창구 전화).
 * - v3.7.0 (초안): 홀로그램 사라 무대(3막·4상태·움직임 끄기)·일상 대화만 Groq(비학습)·기억 메모 폰 밖 전송 0·보호자 안심 알림(투석 끝/집 도착) + 캐시 kongcare-v3.7.0.
 * - v3.6.2: 무료 AI 대화 두뇌 기본 내장·자동 연결(기본 Worker 주소 내장·기본 켜짐·내 설정에서 끄기/변경).
 * - v3.6.1: 말하기 창 피클식 보이스콜(소프트 세이지 미스트)·응급 119 즉시 버튼·무료 AI 두뇌 90자·gemini-flash-lite-latest·max_tokens 보강.
 * - v3.6.0: js/ai-brain.js 프리캐시 추가(무료 AI 대화 두뇌 클라이언트·개인정보 마스킹·익명 1KB 질문 패턴 큐).
 * - v3.4.1: install 에서 곧바로 self.skipWaiting(), activate 에서 현재 캐시(kongcare-v3.4.1) 외
 *   모든 구 kongcare-* 캐시를 삭제 + self.clients.claim() + 열려 있는 창에 KC_SW_UPDATED 알림.
 *   앱(app.js)은 controllerchange/알림을 받으면 sessionStorage 1회 가드로 자동 새로고침해
 *   홈 화면 앱과 브라우저가 항상 같은 최신 화면으로 통일됩니다.
 */
const VERSION = '3.7.0';
const CACHE = 'kongcare-v3.7.0';

// 어느 경로에 배포되어도(루트·하위 폴더) 동작하도록 등록 범위 기준 상대 경로를 씁니다.
const SCOPE = self.registration.scope;
const relative = [
  'index.html',
  'manifest.webmanifest',
  'version.json',
  'assets/styles.css',
  'js/core.js',
  'js/family.js',
  'js/app.js',
  'js/ara.js',
  'js/ai-brain.js',
  'js/voice-bridge.js',
  'js/calculator.js',
  'blocks/manifest.json',
  'blocks/welfare-calc/block.js',
  'blocks/ara-ai/block.js',
  'blocks/hospital-link/block.js',
  'blocks/medication/block.js',
  'blocks/lifestyle-trends/block.js',
  'blocks/taxi-link/block.js',
  'blocks/dialysis-taxi/block.js',
  'blocks/transplant-schedule/block.js',
  'blocks/town-contacts/block.js',
  'data/info.json',
  'data/news.json',
  'data/yeosu_jobs.json',
  'data/welfare_rules.json',
  'data/ara_knowledge.json',
  'data/hospitals.json',
  'data/taxi_link.json',
  'data/town_contacts.json',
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
    // v3.4.1: 새 서비스 워커가 구버전을 기다리지 않고 곧바로 활성화(홈 화면 앱·브라우저 화면 통일)
    try { await self.skipWaiting(); } catch (e) { /* ignore */ }
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    // v3.4.1: 현재 캐시 외 모든 구 kongcare-* 캐시 삭제 (다른 앱의 캐시는 건드리지 않음)
    const stale = keys.filter((k) => k !== CACHE && k.indexOf('kongcare-') === 0);
    await Promise.all(stale.map((k) => caches.delete(k)));
    await self.clients.claim();
    // v3.4.1: 열려 있는 창에 업데이트 알림 → 앱이 1회 자동 새로고침
    let clients = [];
    try { clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true }); } catch (e) { clients = []; }
    clients.forEach((c) => {
      try { c.postMessage({ type: 'KC_SW_UPDATED', version: VERSION, cache: CACHE }); } catch (e) { /* ignore */ }
    });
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

function isDataPath(pathname) {
  return pathname.includes('/data/') || pathname.endsWith('/version.json') || pathname.endsWith('version.json');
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

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  const network = fetch(request).then((response) => {
    if (response && response.ok) cache.put(request, response.clone()).catch(() => {});
    return response;
  }).catch(() => null);
  if (cached) return cached;
  const response = await network;
  if (response) return response;
  return new Response('', { status: 504 });
}

function isCodePath(pathname) {
  return pathname.includes('/js/') || pathname.includes('/blocks/') || pathname.includes('/assets/') ||
    /\.(js|css)$/.test(pathname);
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
  if (isDataPath(url.pathname) || isCodePath(url.pathname)) {
    event.respondWith(networkFirst(request));
    return;
  }
  event.respondWith(staleWhileRevalidate(request));
});
