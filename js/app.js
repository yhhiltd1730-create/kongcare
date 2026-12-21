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
    installClosed: 'kc.installBarClosed', tab: 'kc.tab', aiConnect: 'kc.aiConnect'
  };
  var TAB_ORDER = ['home', 'medical', 'living', 'transport', 'care', 'hospital', 'calc', 'app'];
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
    activeTab: 'home', hospitalSub: 'visit', sheetMode: null, deferredPrompt: null,
    qrUrl: '', qrLabel: ''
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
    if (id === 'hospital') syncHospitalSub();
    if (window.KongCareCore) KongCareCore.emit('tab:changed', id);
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
  function isSeniorOpen() {
    var elx = document.getElementById('seniorBack');
    return !!(elx && elx.getAttribute('data-open') === '1');
  }
  function lockBody() {
    document.body.style.overflow = (isAraOpen() || isSheetOpen('#sheetBack') || isSeniorOpen()) ? 'hidden' : '';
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
    if (isAraOpen() || isSheetOpen('#sheetBack')) {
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
        renderAll();
        renderRuleInfo();
        if (window.KongCareCore) KongCareCore.emit('data:changed', { manual: !!isManual });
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
      var years = Object.keys(r.years || {}).sort();
      var seen = {};
      years.forEach(function (yk) {
        var yr = r.years[yk];
        var sources = (yr && yr.sources) ? yr.sources : [];
        if (!sources.length) return;
        box.appendChild(el('p', { style: 'margin:.35rem 0 .25rem;font-weight:800;color:var(--ink-2)', text: (yr.label || yk) + ' 출처 (' + (r.updatedAt || '') + ' 확인)' }));
        var ul = el('ul', { style: 'margin:0;padding-left:1.1rem' });
        sources.forEach(function (sr) {
          var key = sr.url || sr.label;
          if (seen[key]) return;
          seen[key] = true;
          ul.appendChild(el('li', null, [el('a', { href: sr.url, target: '_blank', rel: 'noopener noreferrer', text: sr.label })]));
        });
        box.appendChild(ul);
      });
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

  /* ===== 10. 블록(레고) 연동 — 아라·계산기·병원·복약·추이 ===== */
  function getAraController() {
    return (window.KongCareCore && KongCareCore.getController) ? KongCareCore.getController('ara-ai') : null;
  }
  function isAraOpen() {
    var c = getAraController();
    return !!(c && typeof c.isOpen === 'function' && c.isOpen());
  }
  function openAra(itemId) {
    var c = getAraController();
    if (!c || !window.KongCareCore || !KongCareCore.isEnabled('ara-ai')) {
      toast('‘AI 아라’ 블록이 꺼져 있어요. 앱 정보 → 블록 관리에서 켤 수 있어요.');
      return false;
    }
    c.open(itemId);
    return true;
  }
  function closeAra() {
    var c = getAraController();
    if (c && typeof c.close === 'function') c.close();
  }
  function refreshBodyLock() { lockBody(); }

  function isHospitalSubAvailable(sub) {
    if (!window.KongCareCore) return true;
    if (sub === 'meds') return KongCareCore.isEnabled('medication');
    if (sub === 'trends') return KongCareCore.isEnabled('lifestyle-trends');
    if (sub === 'visit') return KongCareCore.isEnabled('hospital-link');
    return false;
  }
  function selectHospitalSub(sub, opts) {
    if (['visit', 'meds', 'trends'].indexOf(sub) < 0) sub = 'visit';
    if (!isHospitalSubAvailable(sub)) {
      if (!(opts && opts.silent)) {
        toast(sub === 'visit' ? '병원 간편 연계 블록이 꺼져 있어요.' : (sub === 'meds' ? '복약 기록 블록이 꺼져 있어요.' : '생활 추이 블록이 꺼져 있어요.'));
      }
      if (!isHospitalSubAvailable('visit')) {
        if (!(opts && opts.silent)) { setTab('home'); return; }
      }
      sub = 'visit';
    }
    state.hospitalSub = sub;
    $all('.sub-tabs [data-subtab]').forEach(function (b) {
      var on = b.getAttribute('data-subtab') === sub;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $all('.subpage').forEach(function (p) {
      var on = p.getAttribute('data-subpage') === sub;
      if (on) p.setAttribute('data-active', '1'); else p.removeAttribute('data-active');
    });
    if (window.KongCareCore) KongCareCore.emit('hospital:subtab', sub);
  }
  function syncHospitalSub() {
    $all('.sub-tabs [data-subtab]').forEach(function (b) {
      var hidden = !isHospitalSubAvailable(b.getAttribute('data-subtab'));
      b.style.display = hidden ? 'none' : '';
    });
    selectHospitalSub(state.hospitalSub || 'visit', { silent: true });
  }
  function ensureValidView() {
    if (!window.KongCareCore) return;
    if (state.activeTab === 'calc' && !KongCareCore.isEnabled('welfare-calc')) {
      setTab('home');
      return;
    }
    if (state.activeTab === 'hospital') {
      if (!KongCareCore.isEnabled('hospital-link')) { setTab('home'); return; }
      if (state.hospitalSub === 'meds' && !KongCareCore.isEnabled('medication')) selectHospitalSub('visit', { silent: true });
      if (state.hospitalSub === 'trends' && !KongCareCore.isEnabled('lifestyle-trends')) selectHospitalSub('visit', { silent: true });
      syncHospitalSub();
    }
  }

  function renderBlockManager() {
    var box = $('#blockManager');
    if (!box || !window.KongCareCore) return;
    clearNode(box);
    var blocks = KongCareCore.getBlocks();
    if (!blocks.length) {
      box.appendChild(el('p', { class: 'calc-empty', text: '블록 목록을 불러오지 못했어요.' }));
      return;
    }
    blocks.forEach(function (b) {
      var inputId = 'block-toggle-' + b.id;
      var cb = el('input', { type: 'checkbox', id: inputId, dataset: { blockToggle: b.id }, attrs: { role: 'switch', 'aria-label': b.name + ' 블록 켜기/끄기' } });
      if (b.enabled) cb.checked = true;
      var caps = (b.caps || []).slice(0, 4).map(function (c) {
        return el('span', { class: 'block-cap', text: c });
      });
      box.appendChild(el('div', { class: 'block-row' }, [
        el('span', { class: 'block-ic', 'aria-hidden': 'true' }, [icon(b.icon || 'i-info')]),
        el('div', { class: 'block-info' }, [
          el('label', { class: 'block-name', for: inputId }, [b.name, el('small', { text: 'v' + (b.version || '-') + ' · ' + b.id })]),
          el('p', { class: 'block-desc', text: b.summary || '' }),
          el('div', null, caps)
        ]),
        el('label', { class: 'switch', attrs: { 'aria-label': b.name + ' 블록 켜기/끄기' } }, [cb, el('span', { class: 'slider', 'aria-hidden': 'true' })])
      ]));
    });
  }

  function onBlocksChanged() {
    renderBlockManager();
    renderRuleInfo();
  }

  /* ===== 선택형 외부 AI 연결 동의 (사용자가 고른 항목만 공식 스토어/안내 링크 표시) ===== */
  var AI_CHOICE_INFO = {
    standalone: {
      detail: '지금은 콩케어만 단독으로 사용해요. 외부 AI·서버로 보내는 기록과 대화가 없어요.',
      links: []
    },
    pickle: {
      detail: '① 피클(개인 비서)을 함께 쓰기로 골랐어요. 아래 공식 스토어에서 피클 앱을 확인한 뒤, 피클 앱 안의 연결 화면에서 내가 직접 동의해야 연결돼요. 콩케어는 이 선택만으로 어떤 기록도 피클이나 외부로 보내지 않고, 앱을 대신 설치하지도 않아요.',
      links: [
        { label: '공식 스토어(Android)에서 ‘피클’ 찾기', href: 'https://play.google.com/store/search?q=%ED%94%BC%ED%81%B4%20%EA%B0%9C%EC%9D%B8%20%EB%B9%84%EC%84%9C&c=apps' },
        { label: '공식 스토어(iPhone)에서 ‘피클’ 찾기', href: 'https://apps.apple.com/kr/search?term=%ED%94%BC%ED%81%B4%20%EA%B0%9C%EC%9D%B8%20%EB%B9%84%EC%84%9C' }
      ]
    },
    carrier: {
      detail: '② 폰 기본·통신사 AI(모두의 AI·에이닷 등)를 함께 쓰기로 골랐어요. 아래 공식 스토어에서 앱이 있는지 직접 확인하거나, 폰 설정의 기본 음성 비서를 그대로 쓰세요. 콩케어는 자동 설치·연결·전송을 하지 않아요.',
      links: [
        { label: '공식 스토어(Android)에서 ‘모두의 AI’ 찾기', href: 'https://play.google.com/store/search?q=%EB%AA%A8%EB%91%90%EC%9D%98%20AI&c=apps' },
        { label: '공식 스토어(iPhone)에서 ‘모두의 AI’ 찾기', href: 'https://apps.apple.com/kr/search?term=%EB%AA%A8%EB%91%90%EC%9D%98%20AI' }
      ]
    }
  };
  function renderAiChoice(choice) {
    if (!AI_CHOICE_INFO[choice]) choice = 'standalone';
    var info = AI_CHOICE_INFO[choice];
    var detail = $('#aiChoiceDetail');
    if (detail) detail.textContent = info.detail;
    var links = $('#aiChoiceLinks');
    if (links) {
      clearNode(links);
      info.links.forEach(function (l) {
        links.appendChild(el('a', { class: 'btn ghost', href: l.href, target: '_blank', rel: 'noopener noreferrer' }, [
          el('span', { text: l.label }),
          el('span', { class: 'go', 'aria-hidden': 'true', text: '↗' })
        ]));
      });
      if (info.links.length) {
        links.appendChild(el('p', { class: 'f-hint', text: '공식 스토어 검색 페이지로 새 창에서 열립니다 · 설치와 연결은 사용자가 직접 결정해요.' }));
      }
    }
    // 어르신 친화 큰 글씨 안내에도 같은 선택·안내 반영
    var sDetail = $('#seniorAiDetail');
    if (sDetail) sDetail.textContent = info.links.length ? info.detail : '콩케어만 단독으로 사용해요. 외부 AI로 보내는 기록이 없어요.';
    var sLinks = $('#seniorAiLinks');
    if (sLinks) {
      clearNode(sLinks);
      info.links.forEach(function (l) {
        sLinks.appendChild(el('a', { class: 'senior-link', href: l.href, target: '_blank', rel: 'noopener noreferrer' }, [l.label + ' ↗']));
      });
    }
    $all('input[name="aiChoice"], input[name="aiChoiceSenior"]').forEach(function (radio) {
      if (radio.value === choice) radio.checked = true;
    });
  }
  function loadAiChoice() {
    try {
      var raw = store(LS.aiConnect);
      if (!raw) return 'standalone';
      var obj = JSON.parse(raw);
      return (obj && AI_CHOICE_INFO[obj.choice]) ? obj.choice : 'standalone';
    } catch (e) { return 'standalone'; }
  }
  function saveAiChoice(choice) {
    try { store(LS.aiConnect, JSON.stringify({ choice: choice, savedAt: new Date().toISOString(), consented: choice !== 'standalone' })); } catch (e) { /* ignore */ }
  }
  function applyAiChoice(choice, opts) {
    if (!AI_CHOICE_INFO[choice]) choice = 'standalone';
    saveAiChoice(choice);
    renderAiChoice(choice);
    if (!(opts && opts.silent)) {
      toast(choice === 'standalone' ? '콩케어만 단독으로 사용해요' : '선택을 저장했어요 · 공식 스토어에서 직접 확인하세요');
    }
  }
  function initAiChoice() {
    var current = loadAiChoice();
    $all('input[name="aiChoice"], input[name="aiChoiceSenior"]').forEach(function (radio) {
      radio.addEventListener('change', function () {
        if (!radio.checked) return;
        applyAiChoice(radio.value);
      });
    });
    renderAiChoice(current);
  }

  /* ===== 어르신 친화 큰 글씨·고대비·소리 안내 (설치·AI 연결) ===== */
  var SENIOR_SCRIPT_INSTALL = '콩케어 플러스 설치 안내입니다. 폰 홈 화면에 넣으면 앱처럼 한 번에 열려요. 예, 바로 설치 화면 열기를 누르면 설치 화면이 크게 열립니다. 혼자 하기 어려우면 직접 할게요 건너뛰기를 누르세요. 웹 앱이라 자동으로 설치되지는 않아요.';
  var SENIOR_SCRIPT_AI = '서류와 자료 정리를 도와주는 AI를 함께 연결할 수 있어요. 피클, 폰 기본이나 통신사 AI, 또는 콩케어만 단독으로 쓸 수 있어요. 아무것도 고르지 않으면 콩케어만 단독으로 쓰게 돼요. 고른 다음에도 내가 직접 눌러야 연결돼요.';
  var seniorLastFocus = null;
  function seniorSpeak(text, btnId) {
    var status = $('#seniorSpeaking');
    var btn = $('#' + btnId);
    var synth = window.speechSynthesis;
    if (!synth || typeof window.SpeechSynthesisUtterance !== 'function') {
      toast('이 브라우저는 소리 읽기를 지원하지 않아요. 큰 글씨를 천천히 읽어 주세요.');
      return false;
    }
    try { synth.cancel(); } catch (e) { /* ignore */ }
    var utter = new window.SpeechSynthesisUtterance(text);
    utter.lang = 'ko-KR';
    utter.rate = 0.86;
    utter.pitch = 1;
    var reset = function () {
      if (status) status.textContent = '';
      if (btn) btn.classList.remove('speaking');
    };
    utter.onend = reset;
    utter.onerror = reset;
    if (status) status.textContent = '읽는 중이에요… 소리를 켜 주세요';
    if (btn) btn.classList.add('speaking');
    try { synth.speak(utter); } catch (e) { reset(); toast('소리 읽기를 시작하지 못했어요'); return false; }
    return true;
  }
  function openSeniorGuide(focusAi) {
    seniorLastFocus = document.activeElement;
    var back = $('#seniorBack');
    if (!back) return;
    renderAiChoice(loadAiChoice());
    back.setAttribute('data-open', '1');
    back.setAttribute('aria-hidden', 'false');
    lockBody();
    if (focusAi) {
      var sec = $('#seniorTtsAi');
      if (sec && sec.scrollIntoView) sec.scrollIntoView({ block: 'start' });
    }
    var closeBtn = $('#seniorClose');
    if (closeBtn) closeBtn.focus();
  }
  function closeSeniorGuide() {
    var back = $('#seniorBack');
    if (!back) return;
    if (window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ } }
    var speaking = $all('#seniorBack .senior-tts.speaking');
    speaking.forEach(function (b) { b.classList.remove('speaking'); });
    var status = $('#seniorSpeaking');
    if (status) status.textContent = '';
    back.setAttribute('data-open', '0');
    back.setAttribute('aria-hidden', 'true');
    lockBody();
    if (seniorLastFocus && seniorLastFocus.focus) { try { seniorLastFocus.focus(); } catch (e) { /* ignore */ } }
  }

  function buildApi() {
    return {
      $: $, $all: $all, el: el, icon: icon, clearNode: clearNode, toast: toast, store: store,
      getState: function () { return state; },
      setTab: setTab,
      getActiveTab: function () { return state.activeTab; },
      isAraOpen: isAraOpen, openAra: openAra, closeAra: closeAra,
      refreshBodyLock: refreshBodyLock,
      openSheet: openSheet, closeSheet: closeSheet, showInstallSheet: showInstallSheet,
      qrNode: qrNode, openQR: openQR,
      on: function (evt, cb) { if (window.KongCareCore) KongCareCore.on(evt, cb); },
      emit: function (evt, data) { if (window.KongCareCore) KongCareCore.emit(evt, data); },
      getBlockController: function (id) { return (window.KongCareCore && KongCareCore.getController) ? KongCareCore.getController(id) : null; },
      ensureValidView: ensureValidView,
      onBlocksChanged: onBlocksChanged
    };
  }

  var api = null;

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
    $all('.tabbar button[role="tab"]').forEach(function (btn) {
      btn.addEventListener('click', function () { setTab(btn.getAttribute('data-tab')); });
    });
    $all('.sub-tabs [data-subtab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (state.activeTab !== 'hospital') setTab('hospital');
        selectHospitalSub(btn.getAttribute('data-subtab'));
      });
    });
    document.addEventListener('change', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var toggle = t.closest('[data-block-toggle]');
      if (toggle && window.KongCareCore) {
        var id = toggle.getAttribute('data-block-toggle');
        var on = !!toggle.checked;
        KongCareCore.setEnabled(id, on, api);
        renderBlockManager();
        toast(on ? '블록을 켰어요' : '블록을 껐어요');
      }
    });
    $('#sheetClose').addEventListener('click', closeSheet);
    $('#sheetBack').addEventListener('click', function (e) { if (e.target === $('#sheetBack')) closeSheet(); });
    $('#seniorClose').addEventListener('click', closeSeniorGuide);
    $('#seniorBack').addEventListener('click', function (e) { if (e.target === $('#seniorBack')) closeSeniorGuide(); });
    $('#seniorTtsInstall').addEventListener('click', function () { seniorSpeak(SENIOR_SCRIPT_INSTALL, 'seniorTtsInstall'); });
    $('#seniorTtsAi').addEventListener('click', function () { seniorSpeak(SENIOR_SCRIPT_AI, 'seniorTtsAi'); });
    $('#seniorSkip').addEventListener('click', function () {
      store('kc.seniorWizardDone', '1');
      closeSeniorGuide();
      toast('괜찮아요. 필요할 때 앱 정보에서 다시 열 수 있어요');
    });
    $('#seniorInstallYes').addEventListener('click', function () {
      store('kc.seniorWizardDone', '1');
      closeSeniorGuide();
      if (isStandalone()) { toast('이미 홈 화면에 설치되어 있어요'); return; }
      showInstallSheet('senior');
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (isSeniorOpen()) closeSeniorGuide();
        else if (isAraOpen()) closeAra();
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
        if (a === 'senior-guide') { openSeniorGuide(false); return; }
        if (a === 'goto-tab') { setTab(actEl.getAttribute('data-target')); return; }
      }
      var goto = t.closest('[data-goto]');
      if (goto) {
        if (goto.tagName === 'A') e.preventDefault();
        var target = goto.getAttribute('data-goto');
        setTab(target);
        if (target === 'hospital' && goto.getAttribute('data-subtab')) {
          selectHospitalSub(goto.getAttribute('data-subtab'));
        }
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

    // 저장된 탭이 해시로 열렸을 때 뒤로가기 대응
    window.addEventListener('popstate', function () {
      var params = new URLSearchParams(location.search);
      setTab(params.get('tab') || 'home', { silent: true, instant: true });
    });
  }

  /* ===== 13. 시작 ===== */
  async function boot() {
    if (window.KongCareCore) api = buildApi();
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
    renderAll();
    if (window.KongCareCore) await KongCareCore.init(api);
    renderBlockManager();
    initAiChoice();
    if (state.activeTab === 'hospital') syncHospitalSub();
    if (state.activeTab === 'calc') selectHospitalSub(state.hospitalSub, { silent: true });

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
