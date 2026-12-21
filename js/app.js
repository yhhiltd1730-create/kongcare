/* 콩케어 v3.0 — 앱 셸 (탭·검색·PWA 설치·자동 업데이트·아라 UI·자가계산기 UI)
 * - 의존성 없는 Vanilla JS. 모든 텍스트는 textContent 로만 그립니다.
 * - 자가계산기 입력값은 저장하지 않습니다.
 */
(function () {
  'use strict';

  var INSTALL_URL = 'https://kongcare.vercel.app/?install=1';
  var VERSION_URL = 'version.json';
  var APP_VERSION = '3.0.0';
  var LS = {
    font: 'kc.font', contrast: 'kc.contrast', info: 'kc.info', news: 'kc.news',
    rules: 'kc.rules', araKnowledge: 'kc.ara', infoVer: 'kc.infoVer',
    installClosed: 'kc.installBarClosed', tab: 'kc.tab'
  };
  var TAB_ORDER = ['home', 'medical', 'living', 'transport', 'care', 'calc', 'app'];
  var CAT_PAGES = { medical: 'list-medical', living: 'list-living', transport: 'list-transport', care: 'list-care', health: 'list-health' };
  var CAT_ICON = { medical: 'i-hospital', living: 'i-bolt', transport: 'i-car', care: 'i-heart', health: 'i-drop' };
  var ITEM_ICON = {
    'special-case': 'i-hospital', 'copay-cap': 'i-coins', 'disaster-medical': 'i-lifebuoy',
    'rare-disease': 'i-dna', 'yeosu-kidney': 'i-drop', 'transplant': 'i-heart',
    'electricity': 'i-bolt', 'gas': 'i-bolt', 'water': 'i-drop', 'telecom': 'i-install',
    'energy-voucher': 'i-bolt', 'toll': 'i-car', 'vehicle-tax': 'i-car', 'rail': 'i-car',
    'yeosu-transport': 'i-car', 'register': 'i-shield', 'pension': 'i-coins',
    'activity': 'i-heart', 'emergency': 'i-lifebuoy', 'diet': 'i-drop'
  };
  var SVG_NS = 'http://www.w3.org/2000/svg';

  var state = {
    info: null, news: null, rules: null, knowledge: null, version: null,
    ara: null, araOpen: false, lastItemId: null,
    activeTab: 'home', sheetMode: null, deferredPrompt: null,
    qrUrl: '', qrLabel: '',
    calcYear: '2026', hh: 1, calcResult: null
  };

  /* ===== DOM 도우미 (textContent·createElement 만 사용) ===== */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function clearNode(node) { while (node && node.firstChild) node.removeChild(node.firstChild); }
  function appendChildren(node, children) {
    if (children === null || children === undefined || children === false) return node;
    var arr = Array.isArray(children) ? children : [children];
    arr.forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      if (typeof c === 'string' || typeof c === 'number') node.appendChild(document.createTextNode(String(c)));
      else if (c.nodeType) node.appendChild(c);
    });
    return node;
  }
  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined) return;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k === 'dataset') {
          Object.keys(v).forEach(function (d) { if (v[d] !== null && v[d] !== undefined) node.setAttribute('data-' + d.replace(/[A-Z]/g, function (m) { return '-' + m.toLowerCase(); }), v[d]); });
        } else if (k === 'attrs') {
          Object.keys(v).forEach(function (a) { if (v[a] !== null && v[a] !== undefined) node.setAttribute(a, v[a]); });
        } else node.setAttribute(k, v);
      });
    }
    appendChildren(node, children);
    return node;
  }
  function icon(id, cls) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'ico' + (cls ? ' ' + cls : ''));
    svg.setAttribute('aria-hidden', 'true');
    var use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', '#' + id);
    svg.appendChild(use);
    return svg;
  }
  function store(key, value) {
    try {
      if (value === undefined) return localStorage.getItem(key);
      if (value === null) { localStorage.removeItem(key); return null; }
      localStorage.setItem(key, value); return value;
    } catch (e) { return null; }
  }
  var toastTimer = null;
  function toast(msg) {
    var t = $('#toast');
    if (!t) return;
    t.textContent = msg;
    t.setAttribute('data-show', '1');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.removeAttribute('data-show'); }, 2800);
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  /* ===== 1. 글자 크기 · 고대비 ===== */
  var FONTS = [
    { id: 'normal', label: '보통', mark: '+', text: '글자 크기 바꾸기: 보통 (누르면 크게)' },
    { id: 'large', label: '크게', mark: '++', text: '글자 크기: 크게 (누르면 아주 크게)' },
    { id: 'xlarge', label: '아주 크게', mark: '+++', text: '글자 크기: 아주 크게 (누르면 보통으로)' }
  ];
  function applyFont(id) {
    var f = FONTS.filter(function (x) { return x.id === id; })[0] || FONTS[0];
    document.documentElement.setAttribute('data-font', f.id);
    var btn = $('#fontBtn');
    if (btn) { btn.setAttribute('aria-label', f.text); btn.setAttribute('title', f.text); }
    var mark = $('#fontMark');
    if (mark) mark.textContent = f.mark;
    store(LS.font, f.id);
  }
  function cycleFont() {
    var cur = document.documentElement.getAttribute('data-font') || 'normal';
    var i = FONTS.map(function (f) { return f.id; }).indexOf(cur);
    applyFont(FONTS[(i + 1) % FONTS.length].id);
  }
  function applyContrast(on) {
    document.documentElement.setAttribute('data-contrast', on ? 'high' : 'normal');
    var btn = $('#contrastBtn');
    if (btn) {
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.setAttribute('aria-label', on ? '고대비 화면 끄기' : '고대비 화면 켜기');
      btn.setAttribute('title', on ? '고대비 화면 끄기' : '고대비 화면 켜기');
    }
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', on ? '#000000' : '#0b4a63');
    store(LS.contrast, on ? 'high' : 'normal');
  }

  /* ===== 2. 탭 이동 ===== */
  function syncHashParam(id, opts) {
    if (opts && opts.silent) return;
    try {
      var next = id === 'home' ? location.pathname : '?tab=' + id;
      if (location.search.indexOf('install=1') >= 0 && id === 'home') next = location.pathname + '?install=1';
      history.replaceState(null, '', next);
    } catch (e) { /* file:// 등에서는 무시 */ }
  }
  function setTab(id, opts) {
    if (TAB_ORDER.indexOf(id) < 0) id = 'home';
    state.activeTab = id;
    $all('.page').forEach(function (p) {
      var on = p.id === 'page-' + id;
      if (on) p.setAttribute('data-active', '1'); else p.removeAttribute('data-active');
      p.setAttribute('aria-hidden', on ? 'false' : 'true');
    });
    $all('.tabbar button[role="tab"]').forEach(function (b) {
      b.setAttribute('aria-selected', b.getAttribute('data-tab') === id ? 'true' : 'false');
    });
    store(LS.tab, id);
    syncHashParam(id, opts);
    if (!(opts && opts.silent)) {
      window.scrollTo({ top: 0, behavior: (opts && opts.instant) ? 'auto' : 'smooth' });
    }
    if (id === 'calc') updateCalcYearUI();
  }

  /* ===== 3. QR (문자열 대신 DOMParser 로 SVG 노드화) ===== */
  function qrNode(text) {
    if (typeof qrcode !== 'function') {
      return el('p', { class: 'qr-cap', text: 'QR을 만들지 못했어요. 주소를 직접 입력해 주세요.' });
    }
    try {
      var qr = qrcode(0, 'M');
      qr.addData(text);
      qr.make();
      var tag = qr.createSvgTag({ cellSize: 4, margin: 6, scalable: true });
      var doc = new DOMParser().parseFromString(tag, 'image/svg+xml');
      var svg = doc.documentElement;
      if (!svg || svg.nodeName.toLowerCase() !== 'svg') throw new Error('bad svg');
      svg.setAttribute('role', 'img');
      svg.setAttribute('aria-label', 'QR 코드');
      return document.importNode(svg, true);
    } catch (e) {
      return el('p', { class: 'qr-cap', text: 'QR을 만들지 못했어요. 주소를 직접 입력해 주세요.' });
    }
  }
  function mountQR(target, text) {
    if (!target) return;
    clearNode(target);
    target.appendChild(qrNode(text));
  }

  /* ===== 4. 바텀시트 (QR·설치 안내) ===== */
  function isSheetOpen(id) {
    var b = $(id || '#sheetBack');
    return !!b && b.getAttribute('data-open') === '1';
  }
  function lockBody() {
    document.body.style.overflow = (state.araOpen || isSheetOpen('#sheetBack')) ? 'hidden' : '';
  }
  function openSheet(title, nodes, mode) {
    state.sheetMode = mode || null;
    var titleEl = $('#sheetTitle');
    if (titleEl) titleEl.textContent = title;
    var body = $('#sheetBody');
    clearNode(body);
    appendChildren(body, nodes);
    var back = $('#sheetBack');
    back.setAttribute('data-open', '1');
    back.setAttribute('aria-hidden', 'false');
    lockBody();
    var close = $('#sheetClose');
    if (close) close.focus();
  }
  function closeSheet() {
    var back = $('#sheetBack');
    if (!back) return;
    back.setAttribute('data-open', '0');
    back.setAttribute('aria-hidden', 'true');
    state.sheetMode = null;
    lockBody();
  }
  function openQR(url, label) {
    state.qrUrl = url; state.qrLabel = label || '';
    var wrap = el('div', { class: 'qr-wrap' }, [qrNode(url)]);
    var cap = el('p', { class: 'qr-cap', text: label || '' });
    var urlBox = el('div', { class: 'url-box', text: url });
    var rows = el('div', { class: 'btn-row' }, [
      el('a', { class: 'btn ghost', href: url, target: '_blank', rel: 'noopener noreferrer' }, ['링크로 바로 열기 ↗']),
      el('button', { class: 'btn ghost', type: 'button', dataset: { act: 'copy-qr' } }, '주소 복사하기'),
      el('button', { class: 'btn ghost', type: 'button', dataset: { act: 'print-qr' } }, 'QR 인쇄하기'),
      el('button', { class: 'btn ghost', type: 'button', dataset: { act: 'share-qr' } }, '다른 사람에게 보내기')
    ]);
    var note = el('p', { class: 'dev-note', text: '휴대폰 카메라나 QR 앱으로 찍으면 이 링크가 열립니다.' });
    openSheet('QR 코드로 열기', [wrap, cap, urlBox, rows, note], 'qr');
  }
  function printQR(url, label) {
    var mount = $('#printQrMount');
    if (mount) { clearNode(mount); mount.appendChild(qrNode(url)); }
    var h = $('#printArea h1');
    if (h) h.textContent = '콩케어 — ' + (label || '설치');
    var p = $('#printArea p');
    if (p) p.textContent = url;
    window.print();
  }
  function copyText(text, okMsg) {
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', '');
      ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast(okMsg || '복사했습니다.'); }
      catch (e) { window.prompt('아래 주소를 복사해 주세요', text); }
      document.body.removeChild(ta);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(okMsg || '복사했습니다.'); }, fallback);
    } else { fallback(); }
  }
  function shareLink(url, text) {
    if (navigator.share) {
      navigator.share({ title: '콩케어', text: text || '콩케어 — 신장장애인 생활지원 안내', url: url })
        .catch(function () { copyText(url, '주소를 복사했습니다. 카톡에 붙여넣으세요.'); });
    } else {
      copyText(url, '주소를 복사했습니다. 카톡에 붙여넣으세요.');
    }
  }

  /* ===== 5. 설치 ===== */
  function isStandalone() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  }
  function isIOS() {
    var ua = navigator.userAgent || '';
    return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }
  function isAndroid() { return /Android/.test(navigator.userAgent || ''); }

  function installStepsNodes() {
    var list = [];
    function step(num, text) {
      return el('div', { class: 'step' }, [el('span', { class: 'num', text: String(num) }), el('div', { class: 'body' }, [text])]);
    }
    if (isIOS()) {
      list.push(el('p', { class: 'dev-note', style: 'font-size:.9rem;color:var(--ink)', text: '아이폰(사파리)에서는 아래 세 단계면 끝납니다.' }));
      list.push(step(1, '화면 아래쪽 가운데의 공유 버튼(□에 화살표 ↑)을 누릅니다.'));
      list.push(step(2, '목록을 조금 내려 “홈 화면에 추가”를 누릅니다.'));
      list.push(step(3, '오른쪽 위 “추가”를 누르면 홈 화면에 콩케어 아이콘이 생깁니다.'));
      list.push(el('p', { class: 'dev-note', text: '카카오톡 안에서 열렸다면 오른쪽 위 ⋯ → “다른 브라우저로 열기”로 사파리에서 연 뒤 위 순서대로 하세요.' }));
      return list;
    }
    if (isAndroid()) {
      list.push(el('p', { class: 'dev-note', text: '안드로이드(크롬)에서는 아래 순서로 설치합니다.' }));
      list.push(step(1, '아래 “지금 설치하기” 버튼을 누릅니다. 버튼이 안 보이면 크롬 오른쪽 위 ⋮를 누릅니다.'));
      list.push(step(2, '“앱 설치” 또는 “홈 화면에 추가”를 누릅니다.'));
      list.push(step(3, '“설치”를 누르면 홈 화면에 콩케어가 생깁니다.'));
      list.push(el('p', { class: 'dev-note', text: '설치 후에는 주소창 없이 앱처럼 열립니다.' }));
      return list;
    }
    list.push(step(1, '휴대폰 카메라로 위 QR을 찍습니다.'));
    list.push(step(2, '열린 화면에서 설치 안내를 따라 홈 화면에 추가합니다.'));
    list.push(el('p', { class: 'dev-note', text: '지금 쓰는 기기에서는 브라우저 메뉴의 “홈 화면에 추가”로 설치할 수 있습니다.' }));
    return list;
  }

  function showInstallSheet(reason) {
    var canPrompt = !!state.deferredPrompt;
    var installed = isStandalone();
    var head = installed ? '이미 설치되어 있습니다' : (reason === 'qr' ? 'QR로 들어오셨습니다 — 설치 안내' : '콩케어 설치하기');
    var nodes = [];
    nodes.push(el('div', { class: 'qr-wrap' }, [qrNode(INSTALL_URL)]));
    nodes.push(el('div', { class: 'url-box', text: INSTALL_URL }));
    if (installed) {
      nodes.push(el('p', { class: 'qr-cap', text: '홈 화면의 콩케어 아이콘으로 열면 됩니다. 다른 분께는 아래 QR을 보여 주세요.' }));
    } else {
      if (canPrompt) {
        nodes.push(el('div', { class: 'btn-row' }, [
          el('button', { class: 'btn', type: 'button', dataset: { act: 'install-prompt' } }, '지금 설치하기')
        ]));
      } else {
        nodes.push(el('p', { class: 'dev-note', style: 'font-size:.88rem;color:var(--ink)', text: '설치 버튼이 곧 나타납니다. 잠시 뒤에도 안 보이면 아래 순서대로 해 주세요.' }));
      }
      nodes = nodes.concat(installStepsNodes());
    }
    nodes.push(el('div', { class: 'btn-row' }, [
      el('button', { class: 'btn ghost', type: 'button', dataset: { act: 'copy-install' } }, '설치 주소 복사'),
      el('button', { class: 'btn ghost', type: 'button', dataset: { act: 'share-install' } }, '다른 사람에게 보내기')
    ]));
    openSheet(head, nodes, reason || 'menu');
  }

  async function doInstallPrompt() {
    if (!state.deferredPrompt) { showInstallSheet('menu'); return; }
    var ev = state.deferredPrompt;
    state.deferredPrompt = null;
    try {
      ev.prompt();
      var choice = await ev.userChoice;
      if (choice && choice.outcome === 'accepted') {
        toast('설치를 시작했습니다');
        hideInstallBar();
      } else {
        toast('설치를 취소했습니다. 나중에 다시 설치할 수 있어요.');
      }
    } catch (e) {
      toast('설치 창을 열지 못했어요. 브라우저 메뉴에서 “앱 설치”를 눌러 주세요.');
    }
  }
  function hideInstallBar() {
    var bar = $('#installBar');
    if (bar) bar.removeAttribute('data-show');
    store(LS.installClosed, String(Date.now() + 3 * 24 * 60 * 60 * 1000));
  }
  function showInstallBarOnce() {
    if (isStandalone()) return;
    var until = Number(store(LS.installClosed) || 0);
    if (until && Date.now() < until) return;
    var bar = $('#installBar');
    if (bar) bar.setAttribute('data-show', '1');
  }

  /* ===== 6. 자동 업데이트 (sw.js + version.json) ===== */
  var swReg = null, reloading = false, autoApplyTimer = null;

  function showUpdateBar() {
    var b = $('#updateBar');
    if (!b) return;
    b.setAttribute('data-show', '1');
    var timer = $('#updateTimer');
    if (timer) timer.textContent = '잠시 후 자동으로 적용됩니다';
    if (autoApplyTimer) clearTimeout(autoApplyTimer);
    autoApplyTimer = setTimeout(autoApplyIfIdle, 20000);
  }
  function hideUpdateBar() {
    var b = $('#updateBar');
    if (b) b.removeAttribute('data-show');
    if (autoApplyTimer) { clearTimeout(autoApplyTimer); autoApplyTimer = null; }
  }
  function autoApplyIfIdle() {
    if (!swReg || !swReg.waiting) return;
    if (state.araOpen || isSheetOpen('#sheetBack')) {
      autoApplyTimer = setTimeout(autoApplyIfIdle, 10000);
      return;
    }
    applyUpdate();
  }
  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
    navigator.serviceWorker.register('sw.js', { scope: './', updateViaCache: 'none' }).then(function (reg) {
      swReg = reg;
      if (reg.waiting && navigator.serviceWorker.controller) showUpdateBar();
      reg.addEventListener('updatefound', function () {
        var nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', function () {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) showUpdateBar();
        });
      });
      reg.update().catch(function () {});
    }).catch(function () { /* 등록 실패해도 앱은 그대로 동작합니다 */ });

    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (reloading) return;
      if (!navigator.serviceWorker.controller) return;
      // 첫 설치(claim) 때는 새로고침하지 않고, 업데이트 적용 중일 때만 새로고침합니다.
      if (window.__kcUpdateApplying) {
        reloading = true;
        location.reload();
      }
    });
  }
  function applyUpdate() {
    if (swReg && swReg.waiting) {
      window.__kcUpdateApplying = true;
      swReg.waiting.postMessage({ type: 'SKIP_WAITING' });
      setTimeout(function () { if (!reloading) { reloading = true; location.reload(); } }, 2500);
      hideUpdateBar();
      toast('새 버전을 적용하는 중입니다…');
    } else {
      location.reload();
    }
  }
  async function checkForDataUpdate(isManual) {
    try {
      var res = await fetch(VERSION_URL + '?t=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var v = await res.json();
      state.version = v;
      var current = (state.info && state.info.meta && state.info.meta.dataVersion) ? String(state.info.meta.dataVersion) : '';
      var changed = !!(v.dataVersion && String(v.dataVersion) !== current);
      if (changed) {
        await loadData(true);
        initAra();
        renderAll();
        updateCalcYearUI();
        if (!(state.calcResult === null)) runCalc(true);
        toast('새 정보를 반영했습니다 (' + v.dataVersion + ')');
      } else if (isManual) {
        toast('이미 최신 정보입니다 (' + (v.dataVersion || '-') + ')');
      }
      var appEl = $('#metaApp');
      if (appEl && v.appVersion) appEl.textContent = v.appVersion + (String(v.appVersion) === APP_VERSION ? ' (최신)' : ' (새 버전 준비됨)');
      if (swReg && swReg.waiting) showUpdateBar();
      return v;
    } catch (e) {
      if (isManual) toast('업데이트를 확인하지 못했어요. 연결되면 자동으로 확인합니다.');
      return null;
    }
  }

  /* ===== 7. 데이터 ===== */
  async function fetchJSON(url, cacheKey) {
    try {
      var res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var data = await res.json();
      if (cacheKey) store(cacheKey, JSON.stringify(data));
      return data;
    } catch (e) {
      var cached = cacheKey ? store(cacheKey) : null;
      if (cached) { try { return JSON.parse(cached); } catch (err) { /* ignore */ } }
      return null;
    }
  }
  async function loadData(force) {
    if (state.info && !force) return;
    var res = await Promise.all([
      fetchJSON('data/info.json', LS.info),
      fetchJSON('data/news.json', LS.news),
      fetchJSON('data/welfare_rules.json', LS.rules),
      fetchJSON('data/ara_knowledge.json', LS.araKnowledge)
    ]);
    state.info = res[0] || getAllCached(LS.info) || fallbackInfo();
    state.news = res[1] || getAllCached(LS.news) || { updatedAt: '', news: [], changeLog: [] };
    state.rules = res[2] || getAllCached(LS.rules) || null;
    state.knowledge = res[3] || getAllCached(LS.araKnowledge) || null;
    if (state.info && state.info.meta && state.info.meta.dataVersion) store(LS.infoVer, String(state.info.meta.dataVersion));
  }
  function getAllCached(key) {
    var raw = store(key);
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (e) { return null; }
  }
  function fallbackInfo() {
    return {
      meta: { dataVersion: '-', checkedAt: '-', region: '여수시·전라남도' },
      categories: [],
      quick: [
        { label: '보건복지상담 129', tel: '129', desc: '복지·의료비 상담' },
        { label: '응급 119', tel: '119', desc: '응급 상황' }
      ],
      items: []
    };
  }

  /* ===== 8. 그리기 ===== */
  function badgeClass(b) {
    if (!b) return '';
    if (b.indexOf('🚨') >= 0 || b.indexOf('마감') >= 0) return 'urgent';
    if (b.indexOf('💰') >= 0 || b.indexOf('⭐') >= 0) return 'money';
    return '';
  }
  function deadlineDays(iso) {
    if (!iso) return null;
    var parts = String(iso).split('-');
    if (parts.length !== 3) return null;
    var now = new Date();
    var t0 = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    var t1 = Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    if (isNaN(t1)) return null;
    return Math.round((t1 - t0) / 86400000);
  }
  function docsCount(itemId) {
    if (!state.knowledge || !state.knowledge.items || !state.knowledge.items[itemId]) return 0;
    var docs = state.knowledge.items[itemId].docs;
    return Array.isArray(docs) ? docs.length : 0;
  }
  function itemCard(it) {
    var links = it.links || [];
    var first = links[0] || null;
    var docs = docsCount(it.id);
    var meta1 = docs > 0
      ? el('span', null, [icon('i-book', 'ico-sm'), '서류 ' + docs + '가지'])
      : el('span', null, [icon('i-chat', 'ico-sm'), '아라에게 물어보기']);
    var meta2 = el('span', null, [icon('i-check', 'ico-sm'), '확인 ' + (it.checkedAt || '-')]);
    var actions = [
      el('button', { type: 'button', class: 'pill primary', dataset: { araOpen: it.id }, attrs: { 'aria-label': it.title + ' 아라에게 묻기' } }, [icon('i-chat', 'ico-sm'), '아라에게 묻기'])
    ];
    if (first) {
      actions.push(el('a', { class: 'pill', href: first.url, target: '_blank', rel: 'noopener noreferrer' }, ['공식 안내', icon('i-external', 'ico-sm')]));
      actions.push(el('button', { type: 'button', class: 'pill qr', dataset: { qr: first.url, qrLabel: first.label }, attrs: { 'aria-label': first.label + ' QR 코드 보기', title: 'QR 코드 보기' } }, [icon('i-qr', 'ico-sm')]));
    }
    return el('article', {
      class: 'card', id: 'item-' + it.id, tabindex: '0', role: 'button',
      dataset: { cat: it.cat, itemId: it.id },
      attrs: { 'aria-label': it.title + ' — 누르거나 길게 누르면 아라가 설명해요' }
    }, [
      el('div', { class: 'card-top' }, [
        el('span', { class: 'item-icon', 'aria-hidden': 'true' }, [icon(ITEM_ICON[it.id] || CAT_ICON[it.cat] || 'i-info', 'ico-lg')]),
        el('div', { class: 'card-titles' }, [
          el('h3', { class: 'card-title', text: it.title }),
          it.badge ? el('span', { class: 'badge ' + badgeClass(it.badge), text: it.badge }) : null
        ]),
        icon('i-chev', 'ico-sm chev')
      ]),
      it.summary ? el('p', { class: 'card-sum', text: it.summary }) : null,
      it.money ? el('div', { class: 'money' }, [el('span', { class: 'm-label', text: '받는 금액' }), el('strong', { text: it.money })]) : null,
      el('div', { class: 'card-meta' }, [meta1, meta2]),
      el('div', { class: 'card-actions' }, actions)
    ]);
  }

  function renderItems() {
    var info = state.info;
    if (!info || !info.items) return;
    var byCat = {};
    info.items.forEach(function (it) { (byCat[it.cat] = byCat[it.cat] || []).push(it); });
    Object.keys(CAT_PAGES).forEach(function (cat) {
      var target = document.getElementById(CAT_PAGES[cat]);
      if (!target) return;
      clearNode(target);
      (byCat[cat] || []).forEach(function (it) { target.appendChild(itemCard(it)); });
    });
    ['medical', 'living', 'transport', 'care'].forEach(function (cat) {
      var c = $('#count-' + cat);
      if (c) c.textContent = (byCat[cat] || []).length + '개';
    });

    var picks = ['special-case', 'yeosu-kidney', 'pension', 'energy-voucher']
      .map(function (id) { return info.items.filter(function (i) { return i.id === id; })[0]; })
      .filter(Boolean);
    var hl = $('#homeHighlights');
    if (hl) {
      clearNode(hl);
      picks.forEach(function (it) { hl.appendChild(itemCard(it)); });
    }

    var stamp = $('#checkedStamp');
    if (stamp) {
      clearNode(stamp);
      stamp.appendChild(icon('i-check', 'ico-sm'));
      stamp.appendChild(document.createTextNode(' 확인 기준일 ' + (info.meta && info.meta.checkedAt ? info.meta.checkedAt : '-') +
        (info.meta && info.meta.region ? ' · ' + info.meta.region : '')));
    }

    var urgent = info.items.filter(function (i) { return i.id === 'energy-voucher'; })[0];
    var uBox = $('#urgentBox');
    if (urgent && uBox) {
      var d = deadlineDays(urgent.deadline);
      var dday = $('#urgentDday');
      if (dday) {
        if (d === null) dday.textContent = 'D-?';
        else if (d < 0) dday.textContent = '마감';
        else if (d === 0) dday.textContent = 'D-DAY';
        else dday.textContent = 'D-' + d;
      }
      $('#urgentTitle').textContent = urgent.title;
      var desc = urgent.money || '';
      if (d !== null) {
        if (d < 0) desc += ' — 신청 기간이 지났어요. 다음 공고를 확인하세요.';
        else if (d === 0) desc += ' — 오늘까지 신청해야 합니다!';
        else desc += ' — 마감까지 ' + d + '일 남았어요(마감일 ' + urgent.deadline + ').';
      }
      $('#urgentDesc').textContent = desc;
      var link = $('#urgentLink');
      link.href = urgent.links && urgent.links[0] ? urgent.links[0].url : '#';
      var go = $('#urgentGo');
      go.setAttribute('data-target', urgent.id);
      uBox.hidden = d !== null && d < 0;
    } else if (uBox) {
      uBox.hidden = true;
    }

    var mData = $('#metaData');
    if (mData) mData.textContent = (info.meta && info.meta.dataVersion) ? info.meta.dataVersion : '-';
    var mChecked = $('#metaChecked');
    if (mChecked) mChecked.textContent = (info.meta && info.meta.checkedAt) ? info.meta.checkedAt : '-';
  }

  function renderQuick() {
    var info = state.info;
    var quick = (info && info.quick) ? info.quick : [];
    var target = $('#quickCalls');
    if (!target) return;
    clearNode(target);
    quick.forEach(function (q) {
      var href = q.tel ? 'tel:' + String(q.tel).replace(/[^0-9+]/g, '') : (q.url || '#');
      target.appendChild(el('a', { href: href }, [
        el('span', { class: 'q-label' }, [icon('i-phone', 'ico-sm'), q.label]),
        el('span', { class: 'q-tel', text: q.tel || '바로가기' }),
        el('span', { class: 'q-desc', text: q.desc || '' })
      ]));
    });
  }

  function renderNews() {
    var news = state.news;
    var list = $('#newsList');
    if (!list || !news) return;
    clearNode(list);
    (news.news || []).forEach(function (n) {
      var acts = el('div', { class: 'n-act' }, [
        el('a', { href: n.url, target: '_blank', rel: 'noopener noreferrer' }, ['자세히 보기 ↗']),
        el('button', { type: 'button', dataset: { qr: n.url, qrLabel: n.title || '' } }, [icon('i-qr', 'ico-sm'), 'QR'])
      ]);
      list.appendChild(el('article', { class: 'news' }, [
        el('div', { class: 'n-top' }, [el('span', { class: 'n-src', text: n.source || '' }), el('span', { text: n.date || '' })]),
        el('h3', { text: n.title || '' }),
        n.money ? el('p', { text: n.money }) : null,
        acts
      ]));
    });
    var up = $('#newsUpdated');
    if (up && news.updatedAt) {
      var dt = new Date(news.updatedAt);
      up.textContent = isNaN(dt.getTime()) ? '' : (dt.getMonth() + 1) + '월 ' + dt.getDate() + '일 기준';
    }
    var log = $('#changeLog'), ul = $('#changeList');
    if (log && ul && news.changeLog && news.changeLog.length) {
      clearNode(ul);
      news.changeLog.forEach(function (c) { ul.appendChild(el('li', { text: c })); });
      log.hidden = false;
    }
  }

  function renderRuleInfo() {
    var r = state.rules;
    if (!r) return;
    var disc = $('#ruleDisclaimer');
    if (disc) disc.textContent = r.disclaimer || '';
    var box = $('#ruleSources');
    if (box) {
      clearNode(box);
      var year = (r.years && r.years[state.calcYear]) ? r.years[state.calcYear] : null;
      var sources = year && year.sources ? year.sources : [];
      if (sources.length) {
        box.appendChild(el('p', { style: 'margin:0 0 .35rem;font-weight:800;color:var(--ink-2)', text: year.label + ' 출처 (' + (r.updatedAt || '') + ' 확인)' }));
        var ul = el('ul', { style: 'margin:0;padding-left:1.1rem' });
        sources.forEach(function (s) {
          ul.appendChild(el('li', null, [el('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer', text: s.label })]));
        });
        box.appendChild(ul);
      }
    }
    var metaRules = $('#metaRules');
    if (metaRules) metaRules.textContent = (r.schemaVersion || '-') + ' · ' + (r.updatedAt || '-');
  }

  function renderAll() {
    renderQuick();
    renderItems();
    renderNews();
    renderRuleInfo();
  }

  /* ===== 9. 검색 ===== */
  function search(term) {
    var q = String(term || '').trim().toLowerCase();
    var results = $('#searchResults'), home = $('#homeBody'), count = $('#searchCount'), list = $('#searchList');
    if (!q) {
      if (results) results.hidden = true;
      if (home) home.hidden = false;
      return;
    }
    var info = state.info;
    var items = (info && info.items) ? info.items.filter(function (it) {
      var hay = [it.title, it.summary, it.where, it.money, it.source, (it.tags || []).join(' '), (it.checklist || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    }) : [];
    if (home) home.hidden = true;
    if (results) results.hidden = false;
    if (count) count.textContent = items.length + '개 찾음';
    if (list) {
      clearNode(list);
      if (items.length) {
        items.forEach(function (it) { list.appendChild(itemCard(it)); });
      } else {
        list.appendChild(el('div', { class: 'card' }, [
          el('p', { class: 'card-sum', text: '“' + term + '”에 해당하는 항목을 찾지 못했어요. 보건복지상담센터 129로 물어보셔도 됩니다.' })
        ]));
      }
    }
  }

  /* ===== 10. 아라(ARA-01) UI ===== */
  function initAra() {
    if (typeof KongCareAra === 'undefined' || !state.info) { state.ara = null; return; }
    var knowledge = state.knowledge || { items: {}, guardrails: { medical: [] }, global: {}, suggestedQuestions: [] };
    state.ara = KongCareAra.createEngine(knowledge, state.info);
  }
  function scrollAraLog() {
    var log = $('#araLog');
    if (log) log.scrollTop = log.scrollHeight;
  }
  function appendUserBubble(text) {
    var msg = el('div', { class: 'ara-msg user' }, [el('div', { class: 'bubble', text: text })]);
    $('#araLog').appendChild(msg);
    scrollAraLog();
  }
  function appendAraBubble(resp) {
    var bubble = el('div', { class: 'bubble' });
    if (resp.title) bubble.appendChild(el('div', { class: 'b-title', text: resp.title }));
    if (resp.subtitle) bubble.appendChild(el('p', { class: 'b-sub', text: resp.subtitle }));
    (resp.paragraphs || []).forEach(function (p) { if (p) bubble.appendChild(el('p', { text: p })); });
    if (resp.money) {
      bubble.appendChild(el('div', { class: 'b-money' }, [el('span', { text: '받는 금액' }), el('strong', { text: resp.money })]));
    }
    if (resp.where) {
      bubble.appendChild(el('div', { class: 'b-where' }, [el('span', { text: '어디서' }), el('div', { text: resp.where })]));
    }
    if (resp.bulletLabel) bubble.appendChild(el('div', { class: 'b-label', text: resp.bulletLabel }));
    if (resp.bullets && resp.bullets.length) {
      var ul = el('ul', { class: 'b-list' });
      resp.bullets.forEach(function (b) { ul.appendChild(el('li', null, [icon('i-check'), el('span', { text: b })])); });
      bubble.appendChild(ul);
    }
    if (resp.note) bubble.appendChild(el('p', { class: 'b-note', text: resp.note }));
    if (resp.links && resp.links.length) {
      var linksWrap = el('div', { class: 'b-links' });
      resp.links.forEach(function (l) {
        linksWrap.appendChild(el('div', { class: 'b-links-row' }, [
          el('a', { class: 'b-link', href: l.url, target: '_blank', rel: 'noopener noreferrer' }, [
            el('span', { text: l.label }), el('span', { class: 'go', 'aria-hidden': 'true', text: '↗' })
          ]),
          el('button', { type: 'button', class: 'b-qr', dataset: { qr: l.url, qrLabel: l.label }, attrs: { 'aria-label': l.label + ' QR 코드 보기' } }, 'QR')
        ]));
      });
      bubble.appendChild(linksWrap);
    }
    var msg = el('div', { class: 'ara-msg' + (resp.emergency ? ' emergency' : '') }, [
      el('span', { class: 'msg-avatar', 'aria-hidden': 'true' }, [icon('i-spark', 'ico-sm')]),
      bubble
    ]);
    $('#araLog').appendChild(msg);
    scrollAraLog();
  }
  function sendAra(text) {
    var q = String(text || '').trim();
    if (!q || !state.ara) return;
    appendUserBubble(q);
    var resp = state.ara.ask(q, { lastItemId: state.lastItemId });
    if (resp.itemId) state.lastItemId = resp.itemId;
    appendAraBubble(resp);
    setAraChips(resp.chips || []);
  }
  function setAraChips(chips) {
    var box = $('#araChips');
    if (!box) return;
    clearNode(box);
    (chips || []).forEach(function (c) {
      if (!c || c.action === 'show-links' || c.kind === 'action' && c.action === 'show-links') return;
      var btn;
      if (c.kind === 'tel') {
        btn = el('a', { class: 'ara-chip tel', href: 'tel:' + String(c.tel).replace(/[^0-9+]/g, '') }, [icon('i-phone', 'ico-sm'), c.label]);
        box.appendChild(btn);
        return;
      }
      var cls = 'ara-chip' + (c.kind === 'action' && c.action === 'open-calc' ? ' primary' : '');
      btn = el('button', { type: 'button', class: cls, dataset: { chipKind: c.kind || 'ask' } }, [c.label]);
      btn.addEventListener('click', function () {
        if (c.kind === 'ask') { sendAra(c.text || c.label); return; }
        if (c.kind === 'action') {
          if (c.action === 'open-calc') {
            closeAra();
            setTab('calc');
            toast('계산기에 값을 넣고 계산해 보세요');
          } else if (c.action === 'open-install') {
            closeAra();
            showInstallSheet('ara');
          } else if (c.action === 'contact') {
            sendAra('상담 전화번호 알려줘');
          } else if (c.action === 'open-item' && c.itemId) {
            openAra(c.itemId);
          }
        }
      });
      box.appendChild(btn);
    });
  }
  function openAra(itemId) {
    if (!state.ara) { toast('아라를 준비하고 있어요. 잠시 뒤 다시 눌러 주세요.'); return; }
    state.araOpen = true;
    var back = $('#araBack');
    back.setAttribute('data-open', '1');
    back.setAttribute('aria-hidden', 'false');
    lockBody();
    var log = $('#araLog');
    if (itemId) {
      state.lastItemId = itemId;
      var resp = state.ara.openForItem(itemId);
      clearNode(log);
      if (resp) {
        appendAraBubble(resp);
        setAraChips(resp.chips || []);
        log.scrollTop = 0;
      }
    } else if (!log.children.length) {
      state.lastItemId = null;
      var hello = state.ara.ask('안녕', { lastItemId: null });
      appendAraBubble(hello);
      setAraChips(hello.chips || []);
    }
    var close = $('#araClose');
    if (close) close.focus();
  }
  function closeAra() {
    state.araOpen = false;
    var back = $('#araBack');
    if (back) {
      back.setAttribute('aria-hidden', 'true');
      back.setAttribute('data-open', '0');
    }
    lockBody();
  }

  /* ===== 11. 자가계산기 UI ===== */
  function toWonFromManwon(str) {
    var n = Number(String(str == null ? '' : str).replace(/[^0-9.-]/g, ''));
    if (!isFinite(n) || n < 0) n = 0;
    return Math.round(n * 10000);
  }
  function checkedRadio(name, fallback) {
    var elx = document.querySelector('input[name="' + name + '"]:checked');
    return elx ? elx.value : fallback;
  }
  function updateCalcYearUI() {
    var rules = state.rules;
    var year = state.calcYear;
    $all('[data-calc-year]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-calc-year') === year ? 'true' : 'false');
    });
    var note = $('#yearNote');
    if (note) {
      if (rules && rules.years && rules.years[year]) {
        note.textContent = rules.years[year].statusNote || '';
      } else {
        note.textContent = '기준표를 불러오는 중…';
      }
    }
    var hhVal = $('#hhVal');
    if (hhVal) hhVal.textContent = state.hh + '명';
    renderRuleInfo();
  }
  function collectCalcInput() {
    return {
      year: state.calcYear,
      householdSize: state.hh,
      region: $('#calcRegion') ? $('#calcRegion').value : 'other',
      monthlyIncome: toWonFromManwon($('#calcIncome') ? $('#calcIncome').value : 0),
      housingValue: toWonFromManwon($('#calcHousing') ? $('#calcHousing').value : 0),
      otherAssets: toWonFromManwon($('#calcOther') ? $('#calcOther').value : 0),
      financialAssets: toWonFromManwon($('#calcFinancial') ? $('#calcFinancial').value : 0),
      debt: toWonFromManwon($('#calcDebt') ? $('#calcDebt').value : 0),
      severity: checkedRadio('calcSeverity', 'severe'),
      hasSpouse: checkedRadio('calcSpouse', 'no') === 'yes',
      incomeIsEarned: $('#calcEarned') ? $('#calcEarned').checked : false,
      onBasicLivelihood: checkedRadio('calcOnBasic', 'unknown')
    };
  }
  function resultFigText(r) {
    if (r.limit !== null && r.limit !== undefined && r.recognized !== null && r.recognized !== undefined) {
      return '기준 ' + KongCareCalc.formatWon(r.limit) + ' · ' + r.basisLabel + ' ' + KongCareCalc.formatWon(r.recognized);
    }
    if (r.limit !== null && r.limit !== undefined) return '기준 ' + KongCareCalc.formatWon(r.limit);
    if (r.recognized !== null && r.recognized !== undefined) return r.basisLabel + ' ' + KongCareCalc.formatWon(r.recognized);
    return r.basisLabel || '';
  }
  function renderCalcResult(result) {
    state.calcResult = result;
    var ph = $('#calcPlaceholder');
    if (ph) ph.hidden = true;
    var section = $('#calcResult');
    if (section) section.hidden = false;
    var fmt = KongCareCalc.formatWon;

    var sum = $('#calcSummary');
    clearNode(sum);
    sum.appendChild(el('h3', { text: '모의 계산 결과 · ' + result.yearLabel + (result.yearStatus === 'partial' ? ' (일부 잠정)' : '') }));
    var counts = el('div', { class: 'sum-counts' });
    var labelMap = { pass: '충족 가능성', borderline: '경계', over: '초과', check: '확인 필요', na: '해당 없음' };
    ['pass', 'borderline', 'check', 'over', 'na'].forEach(function (k) {
      if (result.counts[k] > 0) counts.appendChild(el('span', { class: 'sum-pill ' + k, text: labelMap[k] + ' ' + result.counts[k] }));
    });
    sum.appendChild(counts);

    var basic = result.breakdown.basic;
    var pension = result.breakdown.pension;
    var sizeText = result.input.householdSize + '인';
    var line = el('p', { class: 'sum-line' });
    line.appendChild(document.createTextNode('기준 중위소득(' + sizeText + ') '));
    line.appendChild(el('b', { text: fmt(result.median) }));
    line.appendChild(document.createTextNode(' · 기초생활 소득인정액 '));
    line.appendChild(el('b', { text: fmt(basic.recognized) }));
    sum.appendChild(line);

    var brk = '월 소득 ' + fmt(basic.incomeEval) + ' + 재산 환산 ' + fmt(basic.propertyIncome) +
      ' (주거 ' + fmt(basic.housingIncome) + ' + 일반 ' + fmt(basic.generalIncome) + ' + 금융 ' + fmt(basic.financialIncome) + ')';
    if (result.input.severity === 'severe') {
      brk += ' · 장애인연금 소득인정액 ' + fmt(pension.recognized);
    }
    if (result.provisionalCount > 0) {
      brk += ' · 일부 항목은 2027년 고시 전 값으로 잠정 계산했어요(표시됨).';
    }
    sum.appendChild(el('p', { class: 'sum-break', text: brk }));

    var list = $('#calcResults');
    clearNode(list);
    result.results.forEach(function (r) {
      var card = el('article', { class: 'result-card', dataset: { status: r.status, program: r.programId } });
      card.appendChild(el('div', { class: 'rc-top' }, [
        el('h4', { text: r.title }),
        el('span', { class: 'status-chip ' + r.status, text: r.statusLabel })
      ]));
      var fig = resultFigText(r);
      if (fig) card.appendChild(el('p', { class: 'rc-fig', text: fig }));
      (r.reasons || []).forEach(function (reason) { card.appendChild(el('p', { class: 'rc-reason', text: reason })); });
      if (r.estimate) card.appendChild(el('p', { class: 'rc-estimate', text: r.estimate }));
      if (r.note) card.appendChild(el('p', { class: 'rc-note', text: r.note }));
      if (r.nextSteps && r.nextSteps.length) {
        var ul = el('ul', { class: 'rc-next' });
        r.nextSteps.forEach(function (s) { ul.appendChild(el('li', { text: s })); });
        card.appendChild(ul);
      }
      var foot = el('div', { class: 'rc-foot' });
      foot.appendChild(el('span', { class: 'rc-src', text: '출처: ' + (r.source || '-') }));
      if (r.provisional) foot.appendChild(el('span', { class: 'prov-badge', text: '2027 고시 전 잠정 기준' }));
      card.appendChild(foot);
      list.appendChild(card);
    });

    var disc = $('#calcDisclaimer');
    clearNode(disc);
    disc.appendChild(el('b', { text: '참고용 모의 계산입니다. ' }));
    disc.appendChild(document.createTextNode(result.disclaimer || ''));
    if (result.localOnlyNotice) disc.appendChild(document.createTextNode(' ' + result.localOnlyNotice));
  }
  function runCalc(silentScroll) {
    if (!state.rules) { toast('기준표를 아직 불러오지 못했어요. 연결 후 다시 시도해 주세요.'); return null; }
    try {
      var input = collectCalcInput();
      var result = KongCareCalc.evaluate(input, state.rules);
      renderCalcResult(result);
      if (!silentScroll) {
        var sec = $('#calcResult');
        if (sec && sec.scrollIntoView) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      return result;
    } catch (e) {
      toast('계산 중 문제가 생겼어요: ' + (e && e.message ? e.message : '알 수 없는 오류'));
      return null;
    }
  }
  function resetCalc() {
    var form = $('#calcForm');
    if (form) form.reset();
    state.calcYear = '2026';
    state.hh = 1;
    state.calcResult = null;
    $('#calcResult').hidden = true;
    $('#calcPlaceholder').hidden = false;
    clearNode($('#calcSummary'));
    clearNode($('#calcResults'));
    clearNode($('#calcDisclaimer'));
    updateCalcYearUI();
  }

  /* ===== 12. 이벤트 ===== */
  var pressTimer = null, pressTarget = null, pressStart = null, suppressCardClickUntil = 0;
  function clearPress() {
    if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
    pressTarget = null; pressStart = null;
  }
  function isInteractive(target) {
    return !!(target && target.closest && target.closest('a,button,input,label,select,textarea'));
  }
  function bind() {
    $('#fontBtn').addEventListener('click', cycleFont);
    $('#contrastBtn').addEventListener('click', function () {
      applyContrast(document.documentElement.getAttribute('data-contrast') !== 'high');
    });
    $('#araBtn').addEventListener('click', function () { openAra(null); });
    $all('.tabbar button[role="tab"]').forEach(function (btn) {
      btn.addEventListener('click', function () { setTab(btn.getAttribute('data-tab')); });
    });
    $('#araClose').addEventListener('click', closeAra);
    $('#araBack').addEventListener('click', function (e) { if (e.target === $('#araBack')) closeAra(); });
    $('#araForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var inp = $('#araInput');
      var val = inp ? inp.value : '';
      if (!String(val).trim()) return;
      if (inp) inp.value = '';
      sendAra(val);
    });
    $('#sheetClose').addEventListener('click', closeSheet);
    $('#sheetBack').addEventListener('click', function (e) { if (e.target === $('#sheetBack')) closeSheet(); });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (state.araOpen) closeAra();
        else if (isSheetOpen('#sheetBack')) closeSheet();
        return;
      }
      if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.classList && e.target.classList.contains('card')) {
        e.preventDefault();
        var iid = e.target.getAttribute('data-item-id');
        if (iid) openAra(iid);
      }
    });

    // 카드 길게 누르기(0.55초) → 아라
    document.addEventListener('pointerdown', function (e) {
      var card = e.target.closest && e.target.closest('.card');
      if (!card || isInteractive(e.target)) return;
      clearPress();
      pressTarget = card.getAttribute('data-item-id');
      pressStart = { x: e.clientX, y: e.clientY };
      pressTimer = setTimeout(function () {
        if (!pressTarget) return;
        suppressCardClickUntil = Date.now() + 900;
        if (navigator.vibrate) { try { navigator.vibrate(12); } catch (err) { /* ignore */ } }
        var id = pressTarget;
        clearPress();
        openAra(id);
      }, 550);
    });
    document.addEventListener('pointerup', clearPress);
    document.addEventListener('pointercancel', clearPress);
    document.addEventListener('pointermove', function (e) {
      if (!pressTimer || !pressStart) return;
      if (Math.abs(e.clientX - pressStart.x) > 10 || Math.abs(e.clientY - pressStart.y) > 10) clearPress();
    });

    // 위임 클릭
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;

      var qrBtn = t.closest('[data-qr]');
      if (qrBtn) {
        openQR(qrBtn.getAttribute('data-qr'), qrBtn.getAttribute('data-qr-label'));
        return;
      }
      var araOpenBtn = t.closest('[data-ara-open]');
      if (araOpenBtn) {
        openAra(araOpenBtn.getAttribute('data-ara-open'));
        return;
      }
      var actEl = t.closest('[data-act]');
      if (actEl) {
        var a = actEl.getAttribute('data-act');
        if (a === 'open-ara') { openAra(null); return; }
        if (a === 'copy-qr') { copyText(state.qrUrl, '주소를 복사했습니다.'); return; }
        if (a === 'print-qr') { printQR(state.qrUrl || INSTALL_URL, state.qrLabel); return; }
        if (a === 'share-qr') { shareLink(state.qrUrl, state.qrLabel); return; }
        if (a === 'install-prompt') { doInstallPrompt(); return; }
        if (a === 'copy-install') { copyText(INSTALL_URL, '설치 주소를 복사했습니다.'); return; }
        if (a === 'share-install') { shareLink(INSTALL_URL, '콩케어 설치 링크'); return; }
        if (a === 'install-sheet') { showInstallSheet('home-card'); return; }
        if (a === 'goto-tab') { setTab(actEl.getAttribute('data-target')); return; }
      }
      var goto = t.closest('[data-goto]');
      if (goto) {
        if (goto.tagName === 'A') e.preventDefault();
        var target = goto.getAttribute('data-goto');
        setTab(target);
        if (target === 'app') {
          var st2 = $('#installState');
          if (st2 && isStandalone()) st2.textContent = '이미 홈 화면에 설치되어 있습니다. 다른 분께는 아래 QR을 보여 주세요.';
        }
        return;
      }
      var card = t.closest('.card');
      if (card) {
        if (isInteractive(t)) return;
        if (Date.now() < suppressCardClickUntil) return;
        var id = card.getAttribute('data-item-id');
        if (id) openAra(id);
      }
    });

    $('#updateApply').addEventListener('click', applyUpdate);
    $('#installBarBtn').addEventListener('click', function () { showInstallSheet('banner'); });
    $('#installBarClose').addEventListener('click', hideInstallBar);

    $('#installNow').addEventListener('click', function () {
      if (state.deferredPrompt) doInstallPrompt();
      else if (isIOS()) openSheet('아이폰 설치 안내', installStepsNodes());
      else showInstallSheet('menu');
    });
    $('#iosGuide').addEventListener('click', function () { openSheet('설치 방법', installStepsNodes()); });
    $('#shareApp').addEventListener('click', function () { shareLink(INSTALL_URL, '콩케어 — 신장장애인 생활지원 안내'); });
    $('#printQr').addEventListener('click', function () { printQR(INSTALL_URL, '설치'); });
    $('#checkUpdate').addEventListener('click', function () {
      if (swReg) { swReg.update().catch(function () {}); }
      checkForDataUpdate(true);
    });

    var q = $('#q');
    var timer = null;
    q.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(function () { search(q.value); }, 150);
    });
    q.addEventListener('keydown', function (e) { if (e.key === 'Return' || e.key === 'Enter') { e.preventDefault(); search(q.value); } });
    $('#qClear').addEventListener('click', function () { q.value = ''; search(''); q.focus(); });

    $('#urgentGo').addEventListener('click', function () {
      var id = this.getAttribute('data-target');
      setTab('living');
      setTimeout(function () {
        var target = document.getElementById('item-' + id);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 140);
    });

    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      state.deferredPrompt = e;
      var st = $('#installState');
      if (st) st.textContent = '설치 버튼을 누르면 바로 홈 화면에 추가할 수 있습니다.';
      if (isSheetOpen('#sheetBack') && state.sheetMode) {
        var keepScroll = $('#sheet') ? $('#sheet').scrollTop : 0;
        showInstallSheet(state.sheetMode);
        if ($('#sheet')) $('#sheet').scrollTop = keepScroll;
      }
      showInstallBarOnce();
    });
    window.addEventListener('appinstalled', function () {
      hideInstallBar();
      closeSheet();
      var st = $('#installState');
      if (st) st.textContent = '설치가 끝났습니다. 홈 화면의 콩케어 아이콘으로 열어 주세요.';
    });

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') {
        if (swReg) swReg.update().catch(function () {});
        if (navigator.onLine) checkForDataUpdate(false);
      } else if (swReg && swReg.waiting && window.__kcUpdateApplying) {
        // 자동 적용 대기 중 백그라운드로 가면 바로 적용
      }
    });

    /* --- 계산기 이벤트 --- */
    $all('[data-calc-year]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.calcYear = btn.getAttribute('data-calc-year');
        updateCalcYearUI();
        if (state.calcResult !== null) runCalc(true);
      });
    });
    $('#hhMinus').addEventListener('click', function () {
      state.hh = Math.max(1, state.hh - 1);
      updateCalcYearUI();
    });
    $('#hhPlus').addEventListener('click', function () {
      state.hh = Math.min(8, state.hh + 1);
      updateCalcYearUI();
    });
    ['#calcIncome', '#calcHousing', '#calcOther', '#calcFinancial', '#calcDebt'].forEach(function (sel) {
      var inp = $(sel);
      if (!inp) return;
      inp.addEventListener('input', function () {
        var cleaned = inp.value.replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, '');
        if (cleaned.length > 9) cleaned = cleaned.slice(0, 9);
        inp.value = cleaned;
      });
      inp.addEventListener('focus', function () { inp.select(); });
    });
    $('#calcForm').addEventListener('submit', function (e) {
      e.preventDefault();
      runCalc(false);
    });
    $('#calcReset').addEventListener('click', resetCalc);
    $('#calcAskAra').addEventListener('click', function () { openAra(null); });

    // 저장된 탭이 해시로 열렸을 때 뒤로가기 대응
    window.addEventListener('popstate', function () {
      var params = new URLSearchParams(location.search);
      setTab(params.get('tab') || 'home', { silent: true, instant: true });
    });
  }

  /* ===== 13. 시작 ===== */
  async function boot() {
    applyFont(store(LS.font) || 'normal');
    applyContrast(store(LS.contrast) === 'high');
    bind();

    var params = new URLSearchParams(location.search);
    var isInstallEntry = params.get('install') === '1';
    var tabParam = params.get('tab');
    var savedTab = store(LS.tab);
    setTab(isInstallEntry ? 'home' : (tabParam || savedTab || 'home'), { silent: true, instant: true });

    mountQR($('#installQr'), INSTALL_URL);
    var urlText = $('#installUrlText');
    if (urlText) urlText.textContent = INSTALL_URL;

    registerSW();
    await loadData(false);
    initAra();
    renderAll();
    updateCalcYearUI();

    var appEl = $('#metaApp');
    if (appEl) appEl.textContent = APP_VERSION + ' (최신)';

    if (isStandalone()) {
      var st = $('#installState');
      if (st) st.textContent = '이미 홈 화면에 설치되어 있습니다. 다른 분께는 아래 QR을 보여 주세요.';
      var nowBtn = $('#installNow');
      if (nowBtn) nowBtn.textContent = '설치된 앱 정보 보기';
    }

    if (isInstallEntry) {
      showInstallSheet('qr');
    } else if (!isStandalone()) {
      setTimeout(showInstallBarOnce, 1500);
    }

    if (navigator.onLine) checkForDataUpdate(false);

    window.__KONGCARE_READY__ = true;
    document.documentElement.setAttribute('data-ready', '1');
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
