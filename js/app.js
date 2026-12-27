/* 콩케어 플러스 v3.7.0 — 앱 셸 (5탭·오늘 카드·오늘의 복지·일자리 소식·내 설정·목소리 3종·사람 목소리 브리지·키보드 대응·검색·PWA 설치·자동 업데이트·아라 UI·자가계산기 UI·가족/보호자 모드·화면 안내)
 * - 의존성 없는 Vanilla JS. 모든 텍스트는 textContent 로만 그립니다.
 * - 자가계산기 입력값은 저장하지 않습니다.
 * - v3.4.0: [피클 비서에게 바로 부탁하기] 원터치 연동(문구 복사 → pickle:// → 1.2초 뒤 안내 시트),
 *   아라 음성 상태기계 이벤트 반영, 국민연금 장애연금(1355) 카드, 은은한 청록·민트 팔레트.
 * - v3.4.1: Service Worker 업데이트 시 홈 화면 앱·브라우저 화면 통일 — controllerchange 또는
 *   KC_SW_UPDATED 알림을 받으면 sessionStorage 1회 가드로 자동 새로고침(무한 루프 방지).
 */
(function () {
  'use strict';

  var INSTALL_URL = 'https://kongcare.vercel.app/?install=1';
  var FAMILY_URL = INSTALL_URL + '&role=family';
  var VERSION_URL = 'version.json';
  var APP_VERSION = '3.7.0';
  /* v3.3.1: 3.3.0에서 이미 본 3줄 고지는 패치 업로드 때 다시 띄우지 않습니다 */
  var NOTICE_VERSION = '3.3.0';
  var CHROME_INTENT_URL = 'intent://kongcare.vercel.app/#Intent;scheme=https;package=com.android.chrome;end';
  var LS = {
    font: 'kc.font', contrast: 'kc.contrast', info: 'kc.info', news: 'kc.news', jobs: 'kc.jobs',
    rules: 'kc.rules', araKnowledge: 'kc.ara', infoVer: 'kc.infoVer',
    taxiLink: 'kc.taxiLink', townContacts: 'kc.townContacts',
    installClosed: 'kc.installBarClosed', tab: 'kc.tab', aiConnect: 'kc.aiConnect',
    hospitals: 'kc.hospitals', hosp: 'kc.hosp', hospBadge: 'kc.hospBadge',
    familyContacts: 'kc.familyContacts', familyConsent: 'kc.familyConsent', medsToday: 'kc.medsToday',
    familyDocsCheck: 'kc.familyDocsCheck', guardianMode: 'kc.guardianMode',
    guideAuto: 'kc.guideAuto', guideMode: 'kc.guideMode', guideFold: 'kc.guideFold',
    betaFeedback: 'kc.betaFeedback', assistantName: 'kc.assistantName',
    noticeVer: 'kc.noticeVer', voicePreset: 'kc.voicePreset', todayCheck: 'kc.todayCheck', moneySub: 'kc.moneySub',
    voiceBridge: 'kc.voiceBridge', bridgeConsent: 'kc.bridgeConsent',
    aiBrain: 'kc.aiBrain', aiBrainConsent: 'kc.aiBrainConsent', holoMotion: 'kc.holoMotion'
  };
  /* v3.3: 하단 5탭 — 오늘 · 돈·복지 · 차 부르기 · 병원·약 · 내 설정 (+ 탭 밖 가족 화면) */
  var TAB_ORDER = ['home', 'money', 'go', 'hospital', 'settings', 'family'];
  var TAB_ALIAS = { today: 'home', medical: 'money', living: 'money', calc: 'money', transport: 'go', call: 'go', care: 'money', app: 'settings' };
  var MONEY_SUBS = ['medical', 'living', 'calc'];
  var TAB_TITLES = { home: '오늘', money: '돈·복지', go: '차 부르기', hospital: '병원·약', settings: '내 설정', family: '가족·보호자' };
  var WARM_LINE = '일상을 돕는 도우미이니, 진료나 혜택 확정은 병원 선생님·주민센터(129)와 함께 확인해 주세요.';
  var CAT_PAGES = { medical: 'list-medical', living: 'list-living', transport: 'list-transport', care: 'list-care', health: 'list-health' };
  var CAT_ICON = { medical: 'i-hospital', living: 'i-bolt', transport: 'i-car', care: 'i-heart', health: 'i-drop' };
  var ITEM_ICON = {
    'special-case': 'i-hospital', 'copay-cap': 'i-coins', 'disaster-medical': 'i-lifebuoy',
    'rare-disease': 'i-dna', 'yeosu-kidney': 'i-drop', 'transplant': 'i-heart',
    'electricity': 'i-bolt', 'gas': 'i-bolt', 'water': 'i-drop', 'telecom': 'i-install',
    'energy-voucher': 'i-bolt', 'toll': 'i-car', 'vehicle-tax': 'i-car', 'rail': 'i-car',
    'yeosu-transport': 'i-car', 'register': 'i-shield', 'pension': 'i-coins', 'nps-disability': 'i-coins',
    'activity': 'i-heart', 'emergency': 'i-lifebuoy', 'diet': 'i-drop'
  };
  var SVG_NS = 'http://www.w3.org/2000/svg';

  var state = {
    info: null, news: null, jobs: null, rules: null, knowledge: null, version: null, hospitals: null,
    taxiLink: null, townContacts: null,
    activeTab: 'home', hospitalSub: 'visit', sheetMode: null, deferredPrompt: null,
    qrUrl: '', qrLabel: '',
    hospId: null, guardian: false, guideCtx: null, guideSheetOpen: false, guideJumps: [],
    lastFamilyTel: '', pickerFallback: false, lastItemId: null, moneySub: 'medical',
    voiceReady: false, voicePreset: 'slow-clear'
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
    $all('#setQuick [data-setfont]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-setfont') === f.id ? 'true' : 'false');
    });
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
    var setBtn = $('#contrastBtn');
    if (setBtn && setBtn.classList.contains('btn')) {
      var last = setBtn.lastChild;
      if (last && last.nodeType === 3) last.textContent = on ? ' 고대비 화면 끄기' : ' 고대비 화면 켜기';
    }
    store(LS.contrast, on ? 'high' : 'normal');
  }

  /* v3.3: 돈·복지 안의 갈래(의료비·이식 / 생활비·연금 / 지원금 계산) 전환 */
  function selectMoneySub(sub) {
    if (MONEY_SUBS.indexOf(sub) < 0) sub = 'medical';
    state.moneySub = sub;
    store(LS.moneySub, sub);
    $all('#moneyTabs [data-moneysub]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-moneysub') === sub ? 'true' : 'false');
    });
    MONEY_SUBS.forEach(function (s) {
      var p = document.getElementById('page-' + s);
      if (p) p.setAttribute('data-active', s === sub ? '1' : '0');
    });
  }
  function resolveTab(id) {
    if (TAB_ORDER.indexOf(id) >= 0) return id;
    if (TAB_ALIAS[id]) return TAB_ALIAS[id];
    return 'home';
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
    var raw = id;
    id = resolveTab(id);
    state.activeTab = id;
    $all('.page').forEach(function (p) {
      var on = p.id === 'page-' + id;
      if (on) p.setAttribute('data-active', '1'); else p.removeAttribute('data-active');
      p.setAttribute('aria-hidden', on ? 'false' : 'true');
    });
    $all('.tabbar button[role="tab"]').forEach(function (b) {
      b.setAttribute('aria-selected', b.getAttribute('data-tab') === id ? 'true' : 'false');
    });
    if (id === 'money') {
      selectMoneySub(MONEY_SUBS.indexOf(raw) >= 0 ? raw : (state.moneySub || 'medical'));
    }
    store(LS.tab, id);
    syncHashParam(id, opts);
    if (!(opts && opts.silent)) {
      window.scrollTo({ top: 0, behavior: (opts && opts.instant) ? 'auto' : 'smooth' });
    }
    var gid = (id === 'money' && MONEY_SUBS.indexOf(raw) >= 0 && raw !== 'money') ? raw : id;
    if (id === 'hospital') {
      syncHospitalSub(opts);
    } else {
      applyGuide(guideForTab(gid), { autoOpen: !(opts && (opts.silent || opts.noAutoGuide)) });
    }
    if (id === 'family') renderFamilyPage();
    if (id === 'settings') { renderGuideSettings(); renderSettings(); }
    if (id === 'home') renderTodayCard();
    if (window.KongCareCore) {
      KongCareCore.emit('tab:changed', id);
      if (raw && raw !== id) KongCareCore.emit('tab:changed', raw);
    }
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
  function isNoticeOpen() {
    var b = $('#noticeBack');
    return !!b && b.getAttribute('data-open') === '1';
  }
  function isSeniorOpen() {
    var elx = document.getElementById('seniorBack');
    return !!(elx && elx.getAttribute('data-open') === '1');
  }
  function lockBody() {
    document.body.style.overflow = (isAraOpen() || isSheetOpen('#sheetBack') || isSeniorOpen() || state.guideSheetOpen) ? 'hidden' : '';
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
    var wasMode = state.sheetMode;
    back.setAttribute('data-open', '0');
    back.setAttribute('aria-hidden', 'true');
    state.sheetMode = null;
    lockBody();
    if (wasMode === 'howto' || wasMode === 'family-invite' || wasMode === 'family-share') {
      applyGuide(guideForTab(state.activeTab), { autoOpen: false });
    }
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

  /* ===== v3.4: [피클 비서에게 바로 부탁하기] 원터치 연동 (#61374) — 2중 안전장치 =====
     ① 요청 문구 클립보드 복사 → ② pickle:// 앱 열기 시도 → ③ 1.2초 뒤에도 페이지에 있으면 안내 시트(먹통 0). */
  var PICKLE_SCHEME = 'pickle://';
  var PICKLE_FALLBACK_MS = 1200;
  var lastPickleText = '';
  var pickleFallbackTimer = null;
  function pickleStoreLink() {
    return 'https://play.google.com/store/search?q=%ED%94%BC%ED%81%B4%20%EA%B0%9C%EC%9D%B8%20%EB%B9%84%EC%84%9C&c=apps';
  }
  function tryOpenPickleApp(text) {
    window.__kcLastPickleTry = { url: PICKLE_SCHEME, text: text, at: Date.now() };
    try {
      var a = document.createElement('a');
      a.href = PICKLE_SCHEME;
      a.setAttribute('data-pickle-launch', '1');
      a.setAttribute('aria-hidden', 'true');
      a.tabIndex = -1;
      a.style.position = 'fixed'; a.style.left = '-9999px'; a.style.top = '0';
      document.body.appendChild(a);
      try { a.click(); } catch (e1) { /* ignore */ }
      setTimeout(function () { try { if (a.parentNode) a.parentNode.removeChild(a); } catch (e2) { /* ignore */ } }, 80);
    } catch (e) { /* ignore */ }
  }
  function openPickleFallbackSheet(text) {
    var nodes = [];
    nodes.push(el('p', { class: 'pickle-fallback-msg', text: '피클 앱이 열리지 않았나요? 아래에서 피클 설치하거나 요청 문구를 붙여 넣어 바로 부탁할 수 있어요!' }));
    nodes.push(el('div', { class: 'pickle-request-box' }, [
      el('span', { class: 'pr-label', text: '요청 문구 (복사해 두었어요)' }),
      el('p', { id: 'pickleRequestText', text: text })
    ]));
    nodes.push(el('div', { class: 'btn-row' }, [
      el('button', { type: 'button', class: 'btn', dataset: { pickleAct: 'recopy' } }, '요청 문구 다시 복사')
    ]));
    nodes.push(el('div', { class: 'btn-row' }, [
      el('a', { class: 'btn ghost pickle-store-link', id: 'pickleStoreLink', href: pickleStoreLink(), target: '_blank', rel: 'noopener noreferrer' }, '피클 설치 — Play 스토어에서 찾기 ↗')
    ]));
    nodes.push(el('p', { class: 'dev-note', text: '앱이 설치되어 있으면 [피클 비서에게 바로 부탁하기]를 다시 눌러 주세요. 복사된 문구를 피클 앱 입력칸에 붙여 넣어도 바로 부탁할 수 있어요.' }));
    openSheet('피클 앱이 열리지 않았나요?', nodes, 'pickle-fallback');
  }
  function requestPickleAssistant(btn) {
    var text = (btn && btn.getAttribute('data-pickle-text')) || '';
    lastPickleText = text;
    if (pickleFallbackTimer) { clearTimeout(pickleFallbackTimer); pickleFallbackTimer = null; }
    copyText(text, '요청 문구를 복사했어요');
    tryOpenPickleApp(text);
    pickleFallbackTimer = setTimeout(function () {
      pickleFallbackTimer = null;
      if (document.visibilityState === 'hidden') return; /* 앱이 열려 화면을 벗어났으면 안내하지 않음 */
      openPickleFallbackSheet(text);
    }, PICKLE_FALLBACK_MS);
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
  var swHadController = false, swReloadTimer = null, swSeenVersion = '';
  /* v3.4.1: 새 서비스 워커가 활성화되면 같은 화면을 딱 한 번만 자동 새로고침합니다.
     sessionStorage 에 버전별 1회 기록을 남겨 무한 새로고침 루프를 막습니다. */
  function reloadOnceForSwUpdate(version) {
    if (reloading) return;
    var ver = String(version || swSeenVersion || 'update');
    var key = 'kc.swReloaded.' + ver;
    try {
      if (sessionStorage.getItem(key) === '1') return;
      sessionStorage.setItem(key, '1');
    } catch (e) {
      return; /* 저장소를 못 쓰면 루프 위험을 막기 위해 자동 새로고침하지 않습니다 */
    }
    reloading = true;
    try { window.__kcSwReloadedFor = ver; } catch (e2) { /* ignore */ }
    location.reload();
  }
  function scheduleSwAutoReload(version) {
    if (version) swSeenVersion = String(version);
    if (!swHadController && !window.__kcUpdateApplying) return; /* 첫 설치(claim)에는 새로고침하지 않음 */
    if (swReloadTimer) clearTimeout(swReloadTimer);
    swReloadTimer = setTimeout(function () {
      swReloadTimer = null;
      reloadOnceForSwUpdate(swSeenVersion || 'update');
    }, 120);
  }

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
    swHadController = !!navigator.serviceWorker.controller;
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
      // 첫 설치(claim) 때는 새로고침하지 않습니다.
      if (window.__kcUpdateApplying) {
        reloading = true;
        location.reload();
        return;
      }
      // v3.4.1: 구버전 SW를 쓰던 화면이 새 SW로 바뀌면(업데이트) sessionStorage 1회 가드로 자동 새로고침
      scheduleSwAutoReload(swSeenVersion || 'controllerchange');
    });
    // v3.4.1: 새 SW 의 activate 알림(버전 포함) → 한 번만 자동 새로고침해 항상 최신 화면으로 통일
    navigator.serviceWorker.addEventListener('message', function (ev) {
      var data = ev && ev.data ? ev.data : {};
      if (data.type === 'KC_SW_UPDATED') {
        swSeenVersion = String(data.version || 'update');
        scheduleSwAutoReload(swSeenVersion);
      } else if (data.type === 'PONG' && data.version && String(data.version) !== APP_VERSION) {
        scheduleSwAutoReload(data.version);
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
      fetchJSON('data/ara_knowledge.json', LS.araKnowledge),
      fetchJSON('data/hospitals.json', LS.hospitals),
      fetchJSON('data/taxi_link.json', LS.taxiLink),
      fetchJSON('data/town_contacts.json', LS.townContacts),
      fetchJSON('data/yeosu_jobs.json', LS.jobs)
    ]);
    state.info = res[0] || getAllCached(LS.info) || fallbackInfo();
    state.news = res[1] || getAllCached(LS.news) || { updatedAt: '', news: [], changeLog: [] };
    state.rules = res[2] || getAllCached(LS.rules) || null;
    state.knowledge = res[3] || getAllCached(LS.araKnowledge) || null;
    state.hospitals = res[4] || getAllCached(LS.hospitals) || fallbackHospitals();
    state.taxiLink = res[5] || getAllCached(LS.taxiLink) || null;
    state.townContacts = res[6] || getAllCached(LS.townContacts) || null;
    state.jobs = res[7] || getAllCached(LS.jobs) || fallbackJobs();
    if (state.info && state.info.meta && state.info.meta.dataVersion) store(LS.infoVer, String(state.info.meta.dataVersion));
  }
  function fallbackHospitals() {
    return {
      schemaVersion: '1.0.0', updatedAt: '-',
      defaultBadge: { hospitalId: 'hankook', label: '여수 한국병원 시범 테스트 · Beta', enabledByDefault: true },
      hospitals: {}
    };
  }
  function fallbackJobs() {
    return { updatedAt: '', open: [], types: [], offices: [], facilities: [], tips: [], limits: [], sources: [] };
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

  /* ===== v3.5: 오늘의 복지·일자리 소식 (여수시·보건복지부 공식 공고 · 원문 링크 · 개인정보 수집 0) ===== */
  function ddayUntil(iso) {
    if (!iso) return null;
    var p = String(iso).split('-');
    if (p.length !== 3) return null;
    var t = todayParts();
    var a = Date.UTC(Number(t.iso.slice(0, 4)), Number(t.iso.slice(5, 7)) - 1, Number(t.iso.slice(8, 10)));
    var b = Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    if (isNaN(b)) return null;
    return Math.round((b - a) / 86400000);
  }
  function ddayText(d) { return d === 0 ? '오늘 마감' : (d > 0 ? ('D-' + d) : '마감 지남'); }

  /* ===== v3.5.1: 전화번호 추출·전화 연결(tel:) ===== */
  function telDigits(t) { return String(t || '').replace(/[^0-9+]/g, ''); }
  function collectTels(item, scan) {
    var out = [], seen = {};
    function add(t) {
      var s = String(t || '').trim();
      var d = telDigits(s);
      if (d.length < 8 || seen[d]) return;
      seen[d] = true;
      out.push(s);
    }
    if (item && item.tel) add(item.tel);
    if (scan) {
      var hay = [item && item.org, item && item.title, item && item.summary, item && item.note, item && item.money].filter(Boolean).join(' ');
      var m = hay.match(/(?:0\d{1,2}-\d{3,4}-\d{4}|1\d{3}-\d{4})/g) || [];
      m.forEach(add);
    }
    return out;
  }
  function telBtn(tel) {
    return el('a', { class: 'yj-call', href: 'tel:' + telDigits(tel) }, [icon('i-phone', 'ico-sm'), '전화 걸기 ' + tel]);
  }

  function newsCardNode(n) {
    var badges = el('span', { class: 'tn-badges' });
    if (n.category) badges.appendChild(el('span', { class: 'tn-badge', text: n.category }));
    if (n.region) badges.appendChild(el('span', { class: 'tn-badge', text: n.region }));
    var d = ddayUntil(n.deadline);
    if (d !== null && d >= 0 && d <= 14) badges.appendChild(el('span', { class: 'tn-badge deadline', text: '~' + String(n.deadline).slice(5).replace('-', '.') + ' ' + ddayText(d) }));
    var nid = n.id || n.url || '';
    var acts = el('div', { class: 'n-act' }, [
      el('button', { type: 'button', dataset: { newsAct: 'guide', newsId: nid } }, [icon('i-phone', 'ico-sm'), '안내·전화']),
      el('a', { href: n.url, target: '_blank', rel: 'noopener noreferrer' }, ['원문 보기 ↗']),
      el('button', { type: 'button', dataset: { qr: n.url, qrLabel: n.title || '' } }, [icon('i-qr', 'ico-sm'), 'QR'])
    ]);
    return el('article', { class: 'news', dataset: { newsId: nid } }, [
      el('div', { class: 'n-top' }, [badges, el('span', { class: 'n-src', text: n.source || '' }), el('span', { text: n.date || '' })]),
      el('h3', { text: n.title || '' }),
      n.money ? el('p', { text: n.money }) : null,
      n.summary ? el('p', { class: 'n-summary', text: n.summary }) : null,
      acts
    ]);
  }
  function renderTodayNewsStrip() {
    var strip = $('#todayNewsStrip'), txt = $('#todayNewsText'), dd = $('#todayNewsDday');
    var news = state.news;
    if (!strip || !news) return;
    var banner = news.banner || {};
    var urgent = (news.urgent || []).filter(function (u) { return u && u.title; });
    var label = banner.text || (urgent[0] && urgent[0].title) || ((news.news || [])[0] && news.news[0].title) || '';
    if (txt) txt.textContent = label;
    var soonest = null;
    urgent.forEach(function (u) { var d = ddayUntil(u.deadline); if (d !== null && d >= 0 && (soonest === null || d < soonest)) soonest = d; });
    (news.news || []).forEach(function (n) { var d = ddayUntil(n.deadline); if (d !== null && d >= 0 && (soonest === null || d < soonest)) soonest = d; });
    if (dd) {
      if (soonest !== null && soonest <= 14) { dd.hidden = false; dd.textContent = ddayText(soonest); }
      else { dd.hidden = true; dd.textContent = ''; }
    }
    strip.hidden = !label;
  }
  function renderNews() {
    var news = state.news;
    if (!news) return;
    var list = $('#newsList');
    if (list) {
      clearNode(list);
      (news.news || []).slice(0, 8).forEach(function (n) { list.appendChild(newsCardNode(n)); });
    }
    var mlist = $('#moneyNewsList');
    if (mlist) {
      clearNode(mlist);
      (news.news || []).forEach(function (n) { mlist.appendChild(newsCardNode(n)); });
    }
    var ubox = $('#urgentJobList');
    if (ubox) {
      clearNode(ubox);
      (news.urgent || []).forEach(function (u) {
        var d = ddayUntil(u.deadline);
        var badge = (d !== null && d >= 0) ? (ddayText(d) + ' · ' + String(u.deadline).slice(5).replace('-', '.') + ' 마감') : '마감 임박';
        ubox.appendChild(el('a', { class: 'tn-urgent-item', href: u.url, target: '_blank', rel: 'noopener noreferrer', dataset: { newsKind: 'urgent', newsId: u.id || u.url || '' } }, [
          el('span', { class: 'tu-top' }, [el('span', { class: 'tu-dday', text: badge }), el('span', { text: u.source || '공식 공고' })]),
          el('span', { class: 'tu-title', text: u.title || '' }),
          el('span', { class: 'tu-org', text: [u.org, u.note].filter(Boolean).join(' · ') }),
          el('span', { class: 'tu-tap', text: '누르면 안내 · 전화 연결 →' })
        ]));
      });
    }
    var up = $('#newsUpdated');
    var up2 = $('#todayNewsUpdated');
    if (news.updatedAt) {
      var dt = new Date(news.updatedAt);
      var lab = isNaN(dt.getTime()) ? '' : (dt.getMonth() + 1) + '월 ' + dt.getDate() + '일 기준';
      if (up) up.textContent = lab;
      if (up2) up2.textContent = lab;
    }
    var log = $('#changeLog'), ul = $('#changeList');
    if (log && ul && news.changeLog && news.changeLog.length) {
      clearNode(ul);
      news.changeLog.forEach(function (c) { ul.appendChild(el('li', { text: c })); });
      log.hidden = false;
    }
    renderTodayNewsStrip();
  }

  /* ===== v3.5.1: 안내 시트 — 카드를 누르면 안내 + 전화 연결(tel:) ===== */
  function openNewsSheet(item) {
    var n = item || {};
    var nodes = [];
    var top = el('div', { class: 'ns-badges' });
    if (n.category) top.appendChild(el('span', { class: 'tn-badge', text: n.category }));
    if (n.region) top.appendChild(el('span', { class: 'tn-badge', text: n.region }));
    var d = ddayUntil(n.deadline);
    if (d !== null && d >= 0) top.appendChild(el('span', { class: 'tn-badge deadline', text: '~' + String(n.deadline).slice(5).replace('-', '.') + ' ' + ddayText(d) }));
    if (n.source || n.date) top.appendChild(el('span', { class: 'ns-src', text: [n.source, n.date].filter(Boolean).join(' · ') }));
    nodes.push(top);
    nodes.push(el('h3', { class: 'ns-title', text: n.title || '' }));
    if (n.money) nodes.push(el('p', { class: 'ns-money', text: n.money }));
    var txt = n.summary || n.note || '';
    if (txt) nodes.push(el('p', { class: 'ns-summary', text: txt }));
    if (n.org) nodes.push(el('p', { class: 'ns-summary', text: '문의: ' + n.org }));
    if (n.address) nodes.push(el('p', { class: 'ns-summary', text: '주소: ' + n.address }));
    var tels = collectTels(n, true);
    if (tels.length) {
      nodes.push(el('p', { class: 'ns-label', text: '전화 연결' }));
      var pb = el('div', { class: 'ns-phones' });
      tels.forEach(function (t) { pb.appendChild(telBtn(t)); });
      nodes.push(pb);
    }
    nodes.push(el('div', { class: 'btn-row' }, [
      n.url ? el('a', { class: 'btn', href: n.url, target: '_blank', rel: 'noopener noreferrer' }, ['원문 보기 ↗']) : null,
      n.url ? el('button', { class: 'btn ghost', type: 'button', dataset: { qr: n.url, qrLabel: n.title || '' } }, [icon('i-qr', 'ico-sm'), ' QR']) : null
    ]));
    nodes.push(el('p', { class: 'small', text: '신청에 필요한 개인정보는 해당 기관에만 제출해요. 콩케어는 입력받지 않아요.' }));
    openSheet(n.category ? (n.category + ' 안내') : '복지·일자리 안내', nodes, 'news-detail');
  }

  function openJobSheet(job, kind) {
    var j = job || {};
    var nodes = [];
    if (kind === 'open') {
      var d = ddayUntil(j.deadline);
      var top = el('div', { class: 'ns-badges' });
      top.appendChild(el('span', { class: 'tn-badge deadline', text: (d !== null && d >= 0) ? (ddayText(d) + ' · ' + String(j.deadline).slice(5).replace('-', '.') + ' 마감') : '공고 확인' }));
      if (j.org) top.appendChild(el('span', { class: 'tn-badge', text: j.org }));
      nodes.push(top);
      nodes.push(el('h3', { class: 'ns-title', text: j.title || '' }));
      if (j.pay) nodes.push(el('p', { class: 'ns-money', text: j.pay }));
      var rows = [
        ['근무시간', j.hours], ['기간', j.period], ['대상', j.who], ['하는 일', j.job],
        ['안내', j.note], ['주소', j.address], ['출처', j.source]
      ];
      var dl = el('dl', { class: 'yj-dl' });
      rows.forEach(function (r) {
        if (!r[1]) return;
        dl.appendChild(el('dt', { text: r[0] }));
        dl.appendChild(el('dd', { text: r[1] }));
      });
      nodes.push(dl);
    } else {
      nodes.push(el('h3', { class: 'ns-title', text: j.name || '' }));
      if (j.pay) nodes.push(el('p', { class: 'ns-money', text: j.pay }));
      var dl2 = el('dl', { class: 'yj-dl' });
      [['근무시간', j.hours], ['대상·창구', j.where], ['안내', j.note]].forEach(function (r) {
        if (!r[1]) return;
        dl2.appendChild(el('dt', { text: r[0] }));
        dl2.appendChild(el('dd', { text: r[1] }));
      });
      nodes.push(dl2);
    }
    var tels = collectTels(j, false);
    if (tels.length) {
      nodes.push(el('p', { class: 'ns-label', text: '전화 연결' }));
      var pb = el('div', { class: 'ns-phones' });
      tels.forEach(function (t) { pb.appendChild(telBtn(t)); });
      nodes.push(pb);
    }
    nodes.push(el('div', { class: 'btn-row' }, [
      j.url ? el('a', { class: 'btn', href: j.url, target: '_blank', rel: 'noopener noreferrer' }, ['원문 보기 ↗']) : null,
      j.url ? el('button', { class: 'btn ghost', type: 'button', dataset: { qr: j.url, qrLabel: j.title || j.name || '' } }, [icon('i-qr', 'ico-sm'), ' QR']) : null
    ]));
    nodes.push(el('p', { class: 'small', text: '금액·기간은 기관 사정으로 달라질 수 있어요. 신청 전 해당 기관에 전화로 확인해 주세요.' }));
    openSheet(kind === 'open' ? '일자리 공고 안내' : '일자리 종류 안내', nodes, 'job-detail');
  }

  function findNews(id) {
    var list = (state.news && state.news.news) || [];
    for (var i = 0; i < list.length; i++) if ((list[i].id || list[i].url) === id) return list[i];
    return null;
  }
  function findUrgent(id) {
    var list = (state.news && state.news.urgent) || [];
    for (var i = 0; i < list.length; i++) if ((list[i].id || list[i].url) === id) return list[i];
    return null;
  }
  function findJob(kind, id) {
    var jb = state.jobs || {};
    var list = (kind === 'open' ? jb.open : jb.types) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function officeNode(o) {
    var node = el('div', { class: 'yj-office' });
    node.appendChild(el('div', { class: 'yj-office-top' }, [
      el('b', { text: o.name || '' }),
      el('span', { class: 'yj-office-role', text: o.role || '' })
    ]));
    if (o.address) node.appendChild(el('p', { class: 'yj-office-line', text: o.address }));
    if (o.note) node.appendChild(el('p', { class: 'yj-office-line', text: o.note }));
    var acts = el('div', { class: 'yj-actions' });
    if (o.tel) acts.appendChild(telBtn(o.tel));
    node.appendChild(acts);
    return node;
  }

  function renderJobs() {
    var jb = state.jobs;
    var card = $('#yeosuJobsCard');
    if (!card || !jb) return;
    var up = $('#jobsUpdated');
    if (up) up.textContent = jb.updatedAt ? (String(jb.updatedAt).slice(5, 7) + '월 ' + String(jb.updatedAt).slice(8, 10) + '일 확인') : '';
    var intro = $('#jobsIntro');
    if (intro) intro.textContent = jb.intro || '';
    var notice = $('#jobsNotice');
    if (notice) notice.textContent = jb.notice || '';
    var ob = $('#jobsOpenList');
    if (ob) {
      clearNode(ob);
      (jb.open || []).forEach(function (j) {
        var d = ddayUntil(j.deadline);
        var badge = (d !== null && d >= 0) ? (ddayText(d) + ' · ' + String(j.deadline).slice(5).replace('-', '.') + ' 마감') : '공고 확인';
        ob.appendChild(el('article', { class: 'yj-open-item', dataset: { jobKind: 'open', jobId: j.id || '' } }, [
          el('span', { class: 'tu-top' }, [el('span', { class: 'tu-dday', text: badge }), el('span', { text: j.org || '공식 공고' })]),
          el('h4', { class: 'yj-open-title', text: j.title || '' }),
          el('p', { class: 'yj-line', text: [j.hours, j.pay].filter(Boolean).join(' · ') }),
          el('p', { class: 'yj-note', text: j.note || '' }),
          el('div', { class: 'yj-actions' }, [
            j.tel ? telBtn(j.tel) : null,
            el('button', { type: 'button', class: 'yj-more-btn', dataset: { jobKind: 'open', jobId: j.id || '' } }, '안내 보기')
          ])
        ]));
      });
    }
    var tb = $('#jobsTypeList');
    if (tb) {
      clearNode(tb);
      (jb.types || []).forEach(function (t) {
        tb.appendChild(el('button', { type: 'button', class: 'yj-type', dataset: { jobKind: 'type', jobId: t.id || '' } }, [
          el('span', { class: 'yj-type-name', text: t.name || '' }),
          el('span', { class: 'yj-type-line', text: [t.hours, t.pay].filter(Boolean).join(' · ') }),
          el('span', { class: 'yj-type-go', text: '안내·전화 →' })
        ]));
      });
    }
    var fb = $('#jobsOfficeList');
    if (fb) {
      clearNode(fb);
      (jb.offices || []).forEach(function (o) { fb.appendChild(officeNode(o)); });
    }
    var fbr = $('#jobsFacilityList');
    if (fbr) {
      clearNode(fbr);
      (jb.facilities || []).forEach(function (f) {
        fbr.appendChild(el('div', { class: 'yj-office' }, [
          el('div', { class: 'yj-office-top' }, [el('b', { text: f.name || '' }), el('span', { class: 'yj-office-role', text: f.product || '' })]),
          f.address ? el('p', { class: 'yj-office-line', text: f.address }) : null,
          el('div', { class: 'yj-actions' }, [f.tel ? telBtn(f.tel) : null])
        ]));
      });
    }
    var tipBox = $('#jobsTipsList');
    if (tipBox) {
      clearNode(tipBox);
      var tips = jb.tips || [];
      if (tips.length) {
        tipBox.appendChild(el('h4', { class: 'yj-mini', text: '투석 환우 일자리 팁' }));
        var ul = el('ul', { class: 'yj-list' });
        tips.forEach(function (t) { ul.appendChild(el('li', { text: t })); });
        tipBox.appendChild(ul);
      }
      var limits = jb.limits || [];
      if (limits.length) {
        tipBox.appendChild(el('h4', { class: 'yj-mini', text: '참여 제한' }));
        var ul2 = el('ul', { class: 'yj-list' });
        limits.forEach(function (t) { ul2.appendChild(el('li', { text: t })); });
        tipBox.appendChild(ul2);
      }
    }
    var sb = $('#jobsSourceList');
    if (sb) {
      clearNode(sb);
      var srcs = jb.sources || [];
      if (srcs.length) {
        sb.appendChild(el('p', { class: 'ns-label', text: '공식 출처' }));
        srcs.forEach(function (s) {
          sb.appendChild(el('a', { class: 'yj-src-link', href: s.url, target: '_blank', rel: 'noopener noreferrer', text: s.label || s.url }));
        });
      }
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
    renderJobs();
    renderRuleInfo();
  }

  /* ===== 9. 검색 ===== */
  function search(term) {
    var q = String(term || '').trim().toLowerCase();
    var results = $('#searchResults'), body = $('#moneyBody'), count = $('#searchCount'), list = $('#searchList');
    if (!q) {
      if (results) results.hidden = true;
      if (body) body.hidden = false;
      return;
    }
    var info = state.info;
    var items = (info && info.items) ? info.items.filter(function (it) {
      var hay = [it.title, it.summary, it.where, it.money, it.source, (it.tags || []).join(' '), (it.checklist || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    }) : [];
    if (body) body.hidden = true;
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
  /* v3.3.1 긴급 복구(#61065): 아라 블록 초기화가 밀리거나 실패해도 통화·마이크 버튼이 죽은 채로 남지 않습니다.
     블록 스크립트를 한 번 더 불러오고, 컨트롤러가 생기면 원래 버튼 동작을 실행합니다. */
  function recoverAraBlock() {
    return new Promise(function (resolve) {
      if (!window.KongCareCore) { resolve(null); return; }
      var ctl = getAraController();
      if (ctl) { resolve(ctl); return; }
      try { KongCareCore.setEnabled('ara-ai', true); } catch (e) { /* ignore */ }
      ctl = getAraController();
      if (ctl) { resolve(ctl); return; }
      var existing = document.querySelector('script[data-block-src="blocks/ara-ai/block.js"]');
      var done = function () {
        try { KongCareCore.setEnabled('ara-ai', true); } catch (e2) { /* ignore */ }
        resolve(getAraController());
      };
      if (existing) { try { existing.parentNode.removeChild(existing); } catch (eR) { /* ignore */ } }
      try {
        var s = document.createElement('script');
        s.src = 'blocks/ara-ai/block.js';
        s.async = true;
        s.setAttribute('data-block-src', 'blocks/ara-ai/block.js');
        s.onload = done;
        s.onerror = function () { try { if (s.parentNode) s.parentNode.removeChild(s); } catch (eX) { /* ignore */ } resolve(null); };
        document.head.appendChild(s);
      } catch (e3) { resolve(null); }
    });
  }
  function onAraFallbackAction(kind) {
    var ctl = getAraController();
    if (ctl) {
      if (kind === 'call' && typeof ctl.toggleCallMode === 'function') { ctl.toggleCallMode(); return; }
      if (kind === 'voice' && typeof ctl.openVoiceFull === 'function') { ctl.openVoiceFull(); return; }
      return;
    }
    toast('아라를 준비하고 있어요…');
    recoverAraBlock().then(function (c) {
      if (c) {
        if (kind === 'call' && typeof c.toggleCallMode === 'function') c.toggleCallMode();
        else if (kind === 'voice' && typeof c.openVoiceFull === 'function') c.openVoiceFull();
        return;
      }
      toast('통화를 열지 못했어요. 화면을 새로고침(↻)한 뒤 다시 눌러 주세요.');
    });
  }
  /* ===== v3.3.1 카카오톡·인앱 브라우저 감지 → 큰 크롬 전환 안내 바 ===== */
  function detectInAppBrowser() {
    var ua = String(navigator.userAgent || '');
    if (/KAKAOTALK/i.test(ua)) return 'kakaotalk';
    if (/(Instagram|FBAN|FBAV|Line\/|NAVER\(inapp|DaumApps|everytime|TikTok|musical_ly)/i.test(ua)) return 'inapp';
    if (/Android/i.test(ua) && /; wv\)/.test(ua)) return 'inapp';
    return '';
  }
  function setupInAppBanner() {
    var kind = detectInAppBrowser();
    var bar = $('#inappBar');
    if (!kind || !bar) return;
    var t = $('#inappBarTitle'), g = $('#inappBarGuide'), btn = $('#inappChromeBtn');
    if (kind === 'kakaotalk') {
      if (t) t.textContent = '카카오톡 창에서는 말소리가 안 나올 수 있어요.';
      if (g) g.textContent = '아래처럼 크롬으로 열어 주세요! (오른쪽 아래 ⋮ → 다른 브라우저로 열기)';
    } else {
      if (t) t.textContent = '지금 앱 안 브라우저에서는 말소리·마이크가 안 될 수 있어요.';
      if (g) g.textContent = '크롬으로 열어 주세요! (오른쪽 위 ⋮ → 브라우저에서 열기)';
    }
    if (btn) {
      if (/Android/i.test(navigator.userAgent)) { btn.setAttribute('href', CHROME_INTENT_URL); btn.hidden = false; }
      else btn.hidden = true;
    }
    bar.hidden = false;
    document.documentElement.setAttribute('data-inapp', kind);
    var closeBtn = $('#inappBarClose');
    if (closeBtn) closeBtn.addEventListener('click', function () { bar.hidden = true; });
  }
  function isAraOpen() {
    var c = getAraController();
    return !!(c && typeof c.isOpen === 'function' && c.isOpen());
  }
  function openAra(itemId) {
    var c = getAraController();
    if (!c || !window.KongCareCore || !KongCareCore.isEnabled('ara-ai')) {
      toast('‘AI 아라’ 블록이 꺼져 있어요. 내 설정 → 자세한 설정 → 블록 관리에서 켤 수 있어요.');
      return false;
    }
    if (itemId) state.lastItemId = itemId;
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
    $all('#page-hospital .sub-tabs [data-subtab]').forEach(function (b) {
      var on = b.getAttribute('data-subtab') === sub;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $all('#page-hospital .subpage').forEach(function (p) {
      var on = p.getAttribute('data-subpage') === sub;
      if (on) p.setAttribute('data-active', '1'); else p.removeAttribute('data-active');
    });
    if (window.KongCareCore) KongCareCore.emit('hospital:subtab', sub);
    var gkey = sub === 'meds' ? 'hospitalMeds' : (sub === 'trends' ? 'hospitalTrends' : 'hospitalVisit');
    applyGuide(GUIDES[gkey], { autoOpen: !!(opts && opts.autoGuide) && !(opts && opts.silent) });
  }
  function syncHospitalSub(opts) {
    $all('#page-hospital .sub-tabs [data-subtab]').forEach(function (b) {
      var hidden = !isHospitalSubAvailable(b.getAttribute('data-subtab'));
      b.style.display = hidden ? 'none' : '';
    });
    var allowAuto = !!(opts && !opts.silent && !opts.noAutoGuide && !opts.silentGuide);
    selectHospitalSub(state.hospitalSub || 'visit', { silent: true, autoGuide: allowAuto });
  }
  function ensureValidView() {
    if (!window.KongCareCore) return;
    var calcOn = KongCareCore.isEnabled('welfare-calc');
    var cb = $('#moneysub-calc');
    if (cb) cb.style.display = calcOn ? '' : 'none';
    if (!calcOn && state.activeTab === 'money' && state.moneySub === 'calc') selectMoneySub('living');
    var araOn = KongCareCore.isEnabled('ara-ai');
    ['#araDockCall', '#araDockVoice', '#araDockPlus'].forEach(function (sel) {
      var n = $(sel); if (n) n.style.display = araOn ? '' : 'none';
    });
    var inp = $('#araDockInput');
    if (inp) inp.disabled = !araOn;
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
  function speakText(text, btn, statusEl) {
    var synth = window.speechSynthesis;
    if (!synth || typeof window.SpeechSynthesisUtterance !== 'function') {
      toast('이 브라우저는 소리 읽기를 지원하지 않아요. 큰 글씨를 천천히 읽어 주세요.');
      return false;
    }
    var utter = new window.SpeechSynthesisUtterance(text);
    if (window.KongCareVoice && typeof window.KongCareVoice.apply === 'function') {
      window.KongCareVoice.apply(utter);
    } else {
      utter.lang = 'ko-KR';
      utter.rate = 0.9;
      utter.pitch = 1;
    }
    var reset = function () {
      if (statusEl) statusEl.textContent = '';
      if (btn) btn.classList.remove('speaking');
    };
    utter.onend = reset;
    utter.onerror = reset;
    if (statusEl) statusEl.textContent = '읽는 중이에요… 소리를 켜 주세요';
    if (btn) btn.classList.add('speaking');
    try {
      /* v3.3.1 Android Chrome: cancel 직후 바로 speak 하면 씹힘 → 필요할 때만 cancel + 80ms 간격, 안 바쁘면 클릭 제스처 안에서 바로 발화 */
      var busy = false;
      try { busy = !!(synth.speaking || synth.pending); } catch (e0) { busy = false; }
      if (busy) {
        try { synth.cancel(); } catch (e1) { /* ignore */ }
        setTimeout(function () { try { synth.speak(utter); } catch (e2) { reset(); } }, 80);
      } else {
        synth.speak(utter);
      }
    } catch (e) { reset(); toast('소리 읽기를 시작하지 못했어요'); return false; }
    return true;
  }
  function seniorSpeak(text, btnId) {
    return speakText(text, $('#' + btnId), $('#seniorSpeaking'));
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

  /* ===== 11-A. 화면 안내 (지금 화면 설명 + 1·2·3 순번 + 소리로 듣기 + 자동 읽기 + 질문 + 번호 이동) ===== */
  var GUIDES = {
    home: {
      title: '오늘',
      desc: '콩케어 플러스 첫 화면이에요. 맨 위 [오늘 한 장 카드]에 투석일·이식 D-day·오늘 할 일과 [집에 가자] [병원 전화] [가족] 버튼이 모여 있어요.',
      steps: [
        '맨 위 오늘 카드에서 오늘 할 일을 눌러 체크하면 바로 저장돼요.',
        '[집에 가자] [병원 전화] [가족] 버튼은 한 번에 바로 이어져요.',
        '아래 하단 바에 말로 물어보거나 [📞] 통화 버튼을 누르면 아라가 대답해요.'
      ],
      jumps: [
        { label: '내 지원금 계산기', target: 'calc' },
        { label: '의료비 혜택 보기', target: 'medical' },
        { label: '병원 진료실 1장 요약', target: 'hospital-visit' },
        { label: '가족 초대·보호자 모드', target: 'family' }
      ]
    },
    money: {
      title: '돈·복지',
      desc: '의료비·생활비·연금(국민연금 장애연금 1355 포함)·지원금 찾기·내 동네를 한 곳에 모았어요. 위의 세 버튼으로 갈래를 바꿔요.',
      steps: [
        '[의료비·이식]에서 산정특례와 여수시 신장장애인 의료비를 챙겨요.',
        '[생활비·연금]에서 전기·가스·통신 감면과 장애인연금·국민연금 장애연금(1355)을 확인해요.',
        '[지원금 찾기]를 누르면 내가 받을 수 있는 지원금을 이 기기 안에서만 모의 계산해요.'
      ],
      jumps: [
        { label: '내 지원금 계산기', target: 'calc' },
        { label: '생활비 요금 감면 보기', target: 'living' },
        { label: '병원 진료실 1장 요약', target: 'hospital-visit' },
        { label: '가족 초대·보호자 모드', target: 'family' }
      ]
    },
    go: {
      title: '차 부르기',
      desc: '차 부르기·외출 — 콜택시·투석 귀가 패턴·기차·통행료까지 외출 준비를 한 곳에 모았어요. 피클 비서에게 바로 부탁하기도 1탭으로 쓸 수 있어요.',
      steps: [
        '투석 가는 날·끝나는 시각에 맞춰 귀가 콜택시를 미리 준비해요.',
        '[콜택시 불러주기] 카드에서 번호·대본·도착 준비를 확인해요.',
        '기차 50% 할인·통행료 감면 카드도 여기 있어요.'
      ],
      jumps: [
        { label: '오늘 화면으로', target: 'home' },
        { label: '내 지원금 계산기', target: 'calc' },
        { label: '가족 초대·보호자 모드', target: 'family' }
      ]
    },
    medical: {
      title: '의료비 혜택',
      desc: '투석·이식 병원비 지원을 순서대로 챙겨요. 산정특례 → 여수시 신장장애인 의료비 순서예요.',
      steps: [
        '카드를 누르면 아라가 쉬운 말로 설명해 드려요.',
        '챙길 서류와 신청처는 카드 아래 [아라에게 묻기]로 이어서 물어보세요.',
        '[공식 안내]와 QR로 기관 누리집을 바로 열 수 있어요.'
      ],
      jumps: [
        { label: '내 지원금 계산기', target: 'calc' },
        { label: '병원 진료실 1장 요약', target: 'hospital-visit' },
        { label: '가족 초대·보호자 모드', target: 'family' }
      ]
    },
    living: {
      title: '생활비 요금 감면',
      desc: '전기·가스·수도·통신·에너지바우처 감면을 모았어요. 신청하지 않으면 그냥 나가는 돈이에요.',
      steps: [
        '받을 수 있는 감면 카드를 눌러 설명을 들어 보세요.',
        '신청처와 챙길 서류를 카드 아래 질문 단추로 확인해요.',
        '마감이 있는 에너지바우처는 마감일을 꼭 확인하세요.'
      ],
      jumps: [
        { label: '내 지원금 계산기', target: 'calc' },
        { label: '의료비 혜택 보기', target: 'medical' },
        { label: '가족 초대·보호자 모드', target: 'family' }
      ]
    },
    transport: {
      title: '교통 · 차량',
      desc: '병원 가는 길과 차량 유지비, 여수 이동 지원을 모았어요.',
      steps: [
        '통행료·자동차세 감면 카드를 눌러 설명을 들어 보세요.',
        '기차 50% 할인은 예매 전에 확인하세요.',
        '여수 특별교통수단·바우처택시 이용 방법도 카드에 있어요.'
      ],
      jumps: [
        { label: '의료비 혜택 보기', target: 'medical' },
        { label: '내 지원금 계산기', target: 'calc' },
        { label: '가족 초대·보호자 모드', target: 'family' }
      ]
    },
    care: {
      title: '돌봄 · 연금',
      desc: '매일 챙기는 투석 생활과 매달 들어오는 연금·서비스를 모았어요.',
      steps: [
        '투석 식사 관리·장애인 등록 카드를 눌러 보세요.',
        '장애인연금·활동지원은 신청처가 달라요. 카드 아래 질문 단추로 확인해요.',
        '갑자기 생활이 어려우면 긴급복지 카드를 보세요.'
      ],
      jumps: [
        { label: '내 지원금 계산기', target: 'calc' },
        { label: '의료비 혜택 보기', target: 'medical' },
        { label: '병원 진료실 1장 요약', target: 'hospital-visit' }
      ]
    },
    hospitalVisit: {
      title: '진료실 1장 요약',
      desc: '진료실에서 의사·간호사에게 그대로 보여 주는 1장 요약이에요.',
      steps: [
        '투석 일정과 오늘 물어볼 것을 직접 적어요.',
        '아래 1장 요약에 복용 약·생활기록이 자동으로 정리돼요.',
        '[오프라인 QR]이나 [인쇄 카드]로도 보여 줄 수 있어요.'
      ],
      jumps: [
        { label: '내 지원금 계산기', target: 'calc' },
        { label: '의료비 혜택 보기', target: 'medical' },
        { label: '가족 초대·보호자 모드', target: 'family' }
      ]
    },
    hospitalMeds: {
      title: '복약 기록',
      desc: '처방전·약봉투를 보고 복용 중인 약을 직접 적는 수첩이에요.',
      steps: [
        '약 이름·1회 양·복용 시각·메모를 적고 [약 추가]를 눌러요.',
        '약을 끊거나 바꾸기 전에 꼭 담당 의료진·약사에게 확인해요.',
        '기록은 이 기기에만 저장되고 진료실 1장 요약에 자동으로 들어가요.'
      ],
      jumps: [
        { label: '진료실 1장 요약', target: 'hospital-visit' },
        { label: '복지 계산기', target: 'calc' },
        { label: '가족 초대', target: 'family-invite' }
      ]
    },
    hospitalTrends: {
      title: '식단·생활기록 추이',
      desc: '체중·혈압·혈당·수분·식사 메모를 적고 변화 그래프만 보여 줘요.',
      steps: [
        '날짜와 기록을 넣고 [기록 추가]를 눌러요.',
        '그래프는 입력값의 변화만 보여 주고 판정·위험 경고는 하지 않아요.',
        '수치가 걱정되면 담당 의료진에게 확인하세요.'
      ],
      jumps: [
        { label: '진료실 1장 요약', target: 'hospital-visit' },
        { label: '복약 기록', target: 'hospital-meds' },
        { label: '복지 계산기', target: 'calc' }
      ]
    },
    calc: {
      title: '내 지원금 계산기',
      desc: '2026~2027 공개 기준으로 9개 지원을 이 기기 안에서만 모의 계산해요.',
      steps: [
        '1단계: 기준 연도와 가구원 수를 고릅니다.',
        '2단계: 월 소득·재산·부채와 장애 정도를 적습니다.',
        '[계산하기]를 누르면 충족·경계·초과와 다음 단계가 나와요.'
      ],
      jumps: [
        { label: '의료비 혜택 보기', target: 'medical' },
        { label: '병원 진료실 1장 요약', target: 'hospital-visit' },
        { label: '가족 초대·보호자 모드', target: 'family' }
      ]
    },
    family: {
      title: '가족 · 보호자 모드',
      desc: '자녀가 부모님 조건으로 대리 계산과 서류를 챙기는 화면이에요.',
      steps: [
        '[가족·보호자 모드]를 켭니다.',
        '[폰 연락처에서 자녀 고르기]나 이름·번호로 가족을 저장해요.',
        '[가족에게 문자로 보내기]로 초대 링크를 보내요.'
      ],
      jumps: [
        { label: '가족 초대 화면', target: 'family-invite' },
        { label: '내 지원금 계산기', target: 'calc' },
        { label: '병원 진료실 1장 요약', target: 'hospital-visit' }
      ]
    },
    familyInvite: {
      title: '가족 초대 화면',
      desc: '자녀에게 보낼 초대 문자와 링크를 만드는 화면이에요.',
      steps: [
        '[폰 연락처에서 자녀 고르기]를 누르거나 이름·번호를 직접 적어 저장해요.',
        '[문자로 초대 보내기]를 누르면 문자 앱에 링크가 미리 채워져요.',
        '자녀가 링크를 열면 가족·보호자 모드로 시작해요.'
      ],
      jumps: [
        { label: '가족·보호자 모드', target: 'family' },
        { label: '내 지원금 계산기', target: 'calc' },
        { label: '의료비 혜택 보기', target: 'medical' }
      ]
    },
    familyShare: {
      title: '오늘 상태 보내기',
      desc: '진단명·병원 기록은 빼고 투석 요일·오늘 복약 체크·복지 서류만 보내요.',
      steps: [
        '[네, 허락할게요]를 눌러요.',
        '보낼 가족을 골라 [오늘 상태 문자]를 눌러요.',
        'QR이나 [카톡 등으로 공유]로도 보낼 수 있어요.'
      ],
      jumps: [
        { label: '가족 초대 화면', target: 'family-invite' },
        { label: '내 지원금 계산기', target: 'calc' },
        { label: '병원 진료실 1장 요약', target: 'hospital-visit' }
      ]
    },
    settings: {
      title: '내 설정',
      desc: '글자 크기·고대비, 초기 세팅, 비서 이름·목소리, 가족 초대, 이용 안내, 불편한 점 말하기·설치를 내 설정 한 곳에서 바꿔요.',
      steps: [
        '[빠른 조정]에서 글자 크기와 고대비를 바로 바꿔요.',
        '[초기 세팅]에 자택·병원·투석 요일·동네를 한 번만 적어 두세요.',
        '[비서 이름·목소리]에서 목소리 3가지를 골라 샘플을 들어 보세요.'
      ],
      jumps: [
        { label: '오늘 화면으로', target: 'home' },
        { label: '내 지원금 계산기', target: 'calc' },
        { label: '가족 초대·보호자 모드', target: 'family' }
      ]
    },
    araGeneral: {
      title: '아라에게 묻기',
      desc: '아라는 콩케어 안의 AI 보조 도우미예요. 기기 안 복지 정보로만 쉽게 답해요.',
      steps: [
        '궁금한 것을 입력하거나 아래 질문 단추를 눌러요.',
        '서류·신청처·마감을 이어서 물어볼 수 있어요.',
        '의료 진단·약 용량은 의료진에게 확인해요.'
      ],
      jumps: [
        { label: '내 지원금 계산기', target: 'calc' },
        { label: '의료비 혜택 보기', target: 'medical' },
        { label: '가족 초대·보호자 모드', target: 'family-invite' }
      ]
    },
    consentFamily: {
      title: '가족에게 보내기 — 허락 창',
      desc: '보내기 전에 왜 필요한지 쉬운 말로 설명하고 허락을 여쭤요.',
      steps: [
        '설명을 읽고 [네, 허락할게요]를 눌러요.',
        '보낼 가족의 [초대 링크 문자] 또는 [오늘 상태 문자]를 눌러요.',
        '문자 앱에서 내가 마저 보내기를 눌러요.'
      ],
      jumps: [
        { label: '가족·보호자 모드', target: 'family' },
        { label: '가족 초대 화면', target: 'family-invite' },
        { label: '내 지원금 계산기', target: 'calc' }
      ]
    },
    consentAi: {
      title: 'AI 연결 — 허락 창',
      desc: '피클·폰 AI 연결은 공식 스토어 안내만 열어요. 콩케어 기록은 자동으로 보내지 않아요.',
      steps: [
        '설명을 읽고 [네, 허락할게요]를 눌러요.',
        '공식 스토어 링크에서 직접 설치·연결을 확인해요.',
        '연결을 바꾸고 싶으면 내 설정 → 자세한 설정의 ‘AI 연결’에서 다시 골라요.'
      ],
      jumps: [
        { label: '내 설정의 AI 연결 칸', target: 'settings' },
        { label: '가족 초대·보호자 모드', target: 'family' },
        { label: '내 지원금 계산기', target: 'calc' }
      ]
    },
    howto: {
      title: '사용 방법',
      desc: '아라가 무엇인지, 카드를 누르면 어떻게 도와주는지 쉬운 말로 알려 드려요.',
      steps: [
        '혜택 카드를 누르면 아라가 툭 나와 쉽게 설명해요.',
        '질문 단추나 입력창으로 서류·신청처·마감을 이어서 물어봐요.',
        '소리로 듣기를 누르면 큰 글씨 안내를 읽어 줘요.'
      ],
      jumps: [
        { label: '내 지원금 계산기', target: 'calc' },
        { label: '의료비 혜택 보기', target: 'medical' },
        { label: '가족 초대 화면', target: 'family-invite' }
      ]
    }
  };

  function findInfoItem(itemId) {
    var items = (state.info && state.info.items) || [];
    for (var i = 0; i < items.length; i++) if (items[i].id === itemId) return items[i];
    return null;
  }
  function guideForTab(id) {
    if (id === 'hospital') return GUIDES.hospitalVisit;
    if (id === 'app' || id === 'settings') return GUIDES.settings;
    if (id === 'go' || id === 'transport') return GUIDES.go;
    return GUIDES[id] || GUIDES.home;
  }
  function guideForItem(itemId) {
    var it = findInfoItem(itemId);
    var title = it ? it.title : '혜택 카드';
    return {
      title: '혜택 카드 — ' + title,
      desc: '이 카드의 설명을 아라가 쉬운 말로 바꿔 드렸어요. ' + (it && it.money ? '받는 금액: ' + it.money : '서류와 신청처를 함께 확인해 보세요.'),
      steps: [
        '위 설명을 읽고 받는 금액과 신청처를 확인하세요.',
        '‘챙길 서류’ 목록을 보고 준비물을 챙기세요.',
        '아래 질문 단추로 서류·마감·자격을 이어서 물어보세요.'
      ],
      jumps: [
        { label: '내 지원금 계산기', target: 'calc' },
        { label: '가족 초대·보호자 모드', target: 'family-invite' },
        { label: '의료비 목록', target: 'medical' }
      ]
    };
  }
  function guideForConsent(consent) {
    if (consent && consent.kind === 'ai-connect') return GUIDES.consentAi;
    return GUIDES.consentFamily;
  }
  function isGuideAuto() { return store(LS.guideAuto) === '1'; }
  function isGuideMode() { return store(LS.guideMode) !== '0'; }
  function guideSpeechText(ctx) {
    var lines = ['지금 여신 화면은 ' + (ctx.title || '') + '입니다. ' + (ctx.desc || '')];
    (ctx.steps || []).forEach(function (s, i) { lines.push((i + 1) + '번. ' + s); });
    return lines.join(' ');
  }
  function fillStepList(ol, steps) {
    if (!ol) return;
    clearNode(ol);
    (steps || []).forEach(function (s, i) {
      ol.appendChild(el('li', null, [
        el('span', { class: 'step-num', 'aria-hidden': 'true', text: String(i + 1) }),
        el('span', { class: 'step-txt', text: s })
      ]));
    });
  }
  function renderGuideBar(ctx) {
    if (!ctx) return;
    var t = $('#guideBarTitle'); if (t) t.textContent = ctx.title || '';
    var d = $('#guideBarDesc'); if (d) d.textContent = ctx.desc || '';
    fillStepList($('#guideBarSteps'), ctx.steps);
    /* v3.3.0 1회전 수리: 안내 바는 기본 접힘(1줄 제목) — 첫 화면을 오늘 카드가 차지하도록 */
    var folded = store(LS.guideFold) !== '0';
    var fold = $('#guideBarFold');
    if (fold) {
      fold.setAttribute('aria-expanded', folded ? 'false' : 'true');
      fold.textContent = folded ? '펼치기' : '접기';
    }
    var body = $('#guideBarBody');
    if (body) body.hidden = folded;
    $all('#guideAuto, #guideSheetAuto, #araGuideAuto').forEach(function (c) { c.checked = isGuideAuto(); });
  }
  function renderAraGuideStrip(ctx) {
    if (!ctx) return;
    var t = $('#araGuideTitle'); if (t) t.textContent = ctx.title || '';
    fillStepList($('#araGuideSteps'), ctx.steps);
  }
  function renderGuideSheet(ctx) {
    ctx = ctx || state.guideCtx || GUIDES.home;
    state.guideJumps = ctx.jumps || [];
    var scr = $('#guideSheetScreen'); if (scr) scr.textContent = ctx.title || '';
    var desc = $('#guideSheetDesc'); if (desc) desc.textContent = ctx.desc || '';
    fillStepList($('#guideSheetSteps'), ctx.steps);
    var list = $('#guideJumpList');
    if (list) {
      clearNode(list);
      state.guideJumps.forEach(function (j, i) {
        list.appendChild(el('button', {
          type: 'button', class: 'guide-jump-btn', dataset: { jumpTarget: j.target },
          attrs: { 'aria-label': (i + 1) + '번 ' + j.label + '으로 이동' }
        }, [
          el('span', { class: 'jump-num', 'aria-hidden': 'true', text: String(i + 1) }),
          el('span', { class: 'jump-label', text: j.label })
        ]));
      });
    }
    var jb = $('#guideJumpBox'); if (jb) jb.hidden = !state.guideJumps.length;
    $all('#guideAuto, #guideSheetAuto, #araGuideAuto').forEach(function (c) { c.checked = isGuideAuto(); });
  }
  function openGuideSheet() {
    var back = $('#guideBack');
    if (!back) return;
    renderGuideSheet(state.guideCtx || GUIDES.home);
    state.guideSheetOpen = true;
    back.setAttribute('data-open', '1');
    back.setAttribute('aria-hidden', 'false');
    lockBody();
    var closeBtn = $('#guideCloseX');
    if (closeBtn) { try { closeBtn.focus(); } catch (e) { /* ignore */ } }
  }
  function closeGuideSheet() {
    var back = $('#guideBack');
    if (!back) return;
    state.guideSheetOpen = false;
    back.setAttribute('data-open', '0');
    back.setAttribute('aria-hidden', 'true');
    lockBody();
  }
  function applyGuide(ctx, opts) {
    if (!ctx) return;
    state.guideCtx = ctx;
    renderGuideBar(ctx);
    renderAraGuideStrip(ctx);
    if (state.guideSheetOpen) renderGuideSheet(ctx);
    if (opts && opts.autoOpen && isGuideMode()) openGuideSheet();
    if (isGuideAuto()) speakText(guideSpeechText(ctx), null, null);
  }
  function speakCurrentGuide(btn) {
    var ctx = state.guideCtx || GUIDES.home;
    return speakText(guideSpeechText(ctx), btn || null, null);
  }
  function runJump(target) {
    if (!target) return false;
    if (target === 'family-invite') { closeGuideSheet(); openFamilyInviteSheet(); return true; }
    if (target === 'family-share') { closeGuideSheet(); openFamilyShareSheet(); return true; }
    if (target === 'howto') { closeGuideSheet(); openHowto(); return true; }
    var wasOpen = state.guideSheetOpen;
    if (target === 'hospital-visit' || target === 'hospital-meds' || target === 'hospital-trends') {
      setTab('hospital', { noAutoGuide: true });
      var sub = target === 'hospital-meds' ? 'meds' : (target === 'hospital-trends' ? 'trends' : 'visit');
      selectHospitalSub(sub, { silent: true, autoGuide: false });
    } else {
      setTab(target, { noAutoGuide: true });
    }
    if (wasOpen) renderGuideSheet(state.guideCtx); else openGuideSheet();
    if (isGuideAuto()) speakCurrentGuide(null);
    return true;
  }
  function handleGuideNumber(raw) {
    var m = String(raw == null ? '' : raw).trim().match(/^([1-9])\s*번?$/);
    if (!m) return false;
    var jumps = (state.guideCtx && state.guideCtx.jumps) || [];
    var idx = Number(m[1]) - 1;
    if (idx < 0 || idx >= jumps.length) return false;
    if (isAraOpen()) closeAra();
    runJump(jumps[idx].target);
    return true;
  }
  function askAraFromGuide(q) {
    var text = String(q || '').trim();
    if (!text) return;
    if (handleGuideNumber(text)) return;
    closeGuideSheet();
    if (!openAra(null)) return;
    var c = getAraController();
    if (c && typeof c.send === 'function') c.send(text);
  }
  function setGuideMode(on) {
    store(LS.guideMode, on ? '1' : '0');
    renderGuideSettings();
    if (on) { openGuideSheet(); } else { closeGuideSheet(); }
    toast(on ? '화면 안내 시트를 켰어요' : '화면 안내 시트를 숨겼어요');
  }
  function renderGuideSettings() {
    var cb = $('#guideModeToggle');
    if (cb) cb.checked = isGuideMode();
    $all('#guideAuto, #guideSheetAuto, #araGuideAuto').forEach(function (c) { c.checked = isGuideAuto(); });
  }
  function onAraOpened(d) {
    if (!d) return;
    if (d.consent) { applyGuide(guideForConsent(d.consent), { autoOpen: false }); return; }
    if (d.itemId) { applyGuide(guideForItem(d.itemId), { autoOpen: false }); return; }
    applyGuide(GUIDES.araGeneral, { autoOpen: false });
  }

  /* ===== 11-B. 가족·보호자 모드 · 초대/오늘 상태 공유 · 1방 큰 동의 창 ===== */
  function KF() { return (typeof KongCareFamily !== 'undefined') ? KongCareFamily : null; }
  function todayISO() { return KF() ? KF().todayISO() : new Date().toISOString().slice(0, 10); }
  function readFamilyContacts() {
    var K = KF(); if (!K) return [];
    return K.parseContacts(store(LS.familyContacts));
  }
  function writeFamilyContacts(list) {
    store(LS.familyContacts, JSON.stringify((list || []).slice(0, 10)));
  }
  function saveFamilyContact(contact) {
    var K = KF(); if (!K) return null;
    var c = K.normalizeContact(contact, '가족');
    if (!c) return null;
    writeFamilyContacts(K.mergeContact(readFamilyContacts(), c));
    return c;
  }
  function readConsentRaw() { return store(LS.familyConsent); }
  function grantConsent(kind) {
    var K = KF(); if (!K) return false;
    store(LS.familyConsent, JSON.stringify(K.grantConsent(readConsentRaw(), kind)));
    return K.hasConsent(kind, store(LS.familyConsent));
  }
  function getMedListForFamily() {
    if (!window.KongCareCore || !KongCareCore.isEnabled('medication')) return [];
    var c = KongCareCore.getController('medication');
    var items = (c && typeof c.getSummary === 'function') ? c.getSummary() : [];
    return (items || []).map(function (m) { return { name: String(m.name || '') }; });
  }
  function readMedsToday() {
    var raw = store(LS.medsToday);
    var today = todayISO();
    if (!raw) return { date: today, checked: [] };
    try {
      var o = JSON.parse(raw);
      if (o && typeof o === 'object') {
        if (o.date === today && Array.isArray(o.checked)) return { date: today, checked: o.checked.map(String) };
      }
    } catch (e) { /* ignore */ }
    return { date: today, checked: [] };
  }
  function writeMedsToday(obj) {
    store(LS.medsToday, JSON.stringify({ date: obj.date, checked: obj.checked || [] }));
  }
  function gatherShareInput() {
    var K = KF();
    var calcCtl = (window.KongCareCore && KongCareCore.getController) ? KongCareCore.getController('welfare-calc') : null;
    var lastResult = (calcCtl && typeof calcCtl.getLastResult === 'function') ? calcCtl.getLastResult() : null;
    var docs = K ? K.collectDocs({ lastResult: lastResult, knowledge: state.knowledge, info: state.info }) : [];
    return {
      dateISO: todayISO(),
      dialysisText: String(store('kc.dialysis') || ''),
      meds: getMedListForFamily(),
      medsTodayRaw: store(LS.medsToday),
      docs: docs
    };
  }
  function buildShareSummaryText() {
    var K = KF();
    return K ? K.buildShareSummary(gatherShareInput()) : '';
  }
  function shareTextViaNative(text, title) {
    if (navigator.share) {
      navigator.share({ title: title || '콩케어', text: text }).catch(function () { copyText(text, '복사했습니다. 카톡에 붙여넣으세요.'); });
    } else {
      copyText(text, '복사했습니다. 카톡에 붙여넣으세요.');
    }
  }
  function pickContactClick() {
    var K = KF();
    if (!K || !K.hasContactPicker(navigator)) {
      state.pickerFallback = true;
      toast('이 브라우저는 연락처를 바로 고르지 못해요. 직접 적거나 문자 앱에서 골라 주세요.');
      if (state.sheetMode === 'family-invite') renderFamilyInviteSheet(); else renderFamilyPage();
      return;
    }
    K.pickContact(navigator).then(function (contact) {
      if (!contact) { toast('연락처를 고르지 않았어요. 아래에 직접 적어도 돼요.'); return; }
      saveFamilyContact(contact);
      state.lastFamilyTel = contact.tel;
      state.pickerFallback = false;
      toast(contact.name + ' 연락처를 저장했어요');
      if (state.sheetMode === 'family-invite') renderFamilyInviteSheet(); else renderFamilyPage();
    });
  }
  function familyTargetNodes(opts) {
    opts = opts || {};
    var K = KF();
    if (!K) return [];
    var contacts = readFamilyContacts();
    var hint = opts.hint || null;
    if (hint) {
      contacts = contacts.slice().sort(function (a, b) {
        var ah = a.name.indexOf(hint) >= 0 ? 0 : 1;
        var bh = b.name.indexOf(hint) >= 0 ? 0 : 1;
        return ah - bh;
      });
    }
    var mode = opts.mode || 'both';
    var shareInput = gatherShareInput();
    var out = [];
    var wrap = el('div', { class: 'family-targets' });
    contacts.forEach(function (c) {
      var card = el('div', { class: 'family-target', dataset: { familyTel: c.tel } }, [
        el('div', { class: 'ft-head' }, [
          el('strong', { class: 'ft-name', text: c.name }),
          el('span', { class: 'ft-tel', text: K.prettyTel(c.tel) })
        ])
      ]);
      if (mode === 'both' || mode === 'invite') {
        card.appendChild(el('a', { class: 'btn-target', href: K.inviteSmsUri(c.tel), attrs: { 'aria-label': c.name + '에게 초대 링크 문자 보내기' } }, [icon('i-send', 'ico-sm'), c.name + '에게 초대 링크 문자']));
      }
      if (mode === 'both' || mode === 'share') {
        card.appendChild(el('a', { class: 'btn-target primary', href: K.shareSmsUri(c.tel, shareInput), attrs: { 'aria-label': c.name + '에게 오늘 상태 문자 보내기' } }, [icon('i-send', 'ico-sm'), c.name + '에게 오늘 상태 문자']));
      }
      wrap.appendChild(card);
    });
    if (!contacts.length) {
      wrap.appendChild(el('p', { class: 'calc-empty', text: '저장된 가족 연락처가 없어요. [폰 연락처에서 자녀 고르기]나 아래 이름·번호 입력으로 저장해 주세요.' }));
      var uri = mode === 'share' ? K.shareSmsUri('', shareInput) : K.inviteSmsUri('');
      wrap.appendChild(el('a', { class: 'btn-target', href: uri }, [icon('i-phone', 'ico-sm'), '문자 앱에서 직접 고르기']));
    }
    out.push(wrap);
    var actRow = el('div', { class: 'btn-row two-col' });
    actRow.appendChild(el('button', { type: 'button', class: 'btn ghost', dataset: { act: mode === 'invite' ? 'share-invite' : 'share-summary' } }, [icon('i-send', 'ico-sm'), '카톡 등으로 공유']));
    actRow.appendChild(el('button', { type: 'button', class: 'btn ghost', dataset: { act: 'open-family' } }, [icon('i-people', 'ico-sm'), '가족 연락처 관리']));
    out.push(actRow);
    return out;
  }
  function openFamilyInviteSheet() {
    state.pickerFallback = false;
    state.lastFamilyTel = '';
    applyGuide(GUIDES.familyInvite, { autoOpen: false });
    renderFamilyInviteSheet();
  }
  function renderFamilyInviteSheet() {
    var K = KF(); if (!K) return;
    var contacts = readFamilyContacts();
    var inviteMsg = K.buildInviteMessage();
    var nodes = [];
    nodes.push(el('div', { class: 'family-msg-preview', id: 'familyInvitePreview', text: inviteMsg }));
    nodes.push(el('div', { class: 'btn-row' }, [
      el('button', { type: 'button', class: 'btn', id: 'pickContactBtn', dataset: { act: 'pick-contact' } }, [icon('i-phone', 'ico-sm'), '폰 연락처에서 자녀 고르기'])
    ]));
    var hasPick = K.hasContactPicker(navigator);
    if (!hasPick || state.pickerFallback) {
      nodes.push(el('div', { class: 'family-fallback', id: 'pickerFallback' }, [
        el('p', { class: 'f-hint', text: '이 브라우저는 연락처를 바로 고르기 어려워요. 아래에 이름·번호를 직접 적거나 [문자 앱에서 고르기]를 눌러 주세요.' }),
        el('a', { class: 'btn-target', href: K.inviteSmsUri(''), attrs: { 'aria-label': '문자 앱에서 직접 고르기' } }, [icon('i-phone', 'ico-sm'), '문자 앱에서 고르기'])
      ]));
    }
    nodes.push(el('div', { class: 'sec-mini', text: '저장된 가족 단축 카드' }));
    if (contacts.length) {
      var list = el('div', { class: 'family-targets', id: 'familyPickList' });
      contacts.forEach(function (c) {
        list.appendChild(el('div', { class: 'family-target', dataset: { familyTel: c.tel } }, [
          el('div', { class: 'ft-head' }, [
            el('strong', { class: 'ft-name', text: c.name }),
            el('span', { class: 'ft-tel', text: K.prettyTel(c.tel) })
          ]),
          el('a', { class: 'btn-target primary', href: K.inviteSmsUri(c.tel), attrs: { 'aria-label': c.name + '에게 초대 문자 보내기' } }, [icon('i-send', 'ico-sm'), c.name + '에게 문자로 초대 보내기'])
        ]));
      });
      nodes.push(list);
    } else {
      nodes.push(el('p', { class: 'calc-empty', id: 'familyPickEmpty', text: '아직 저장된 가족이 없어요. 위에서 연락처를 고르거나 아래에 이름·번호를 적어 저장해 주세요.' }));
      nodes.push(el('a', { class: 'btn-target', href: K.inviteSmsUri(''), attrs: { 'aria-label': '문자 앱에서 직접 고르기' } }, [icon('i-phone', 'ico-sm'), '문자 앱에서 고르기']));
    }
    var quickRow = el('div', { class: 'quick-add-row' });
    ['아들', '딸', '배우자', '며느리', '사위'].forEach(function (nm) {
      quickRow.appendChild(el('button', { type: 'button', class: 'quick-name-btn', dataset: { quickName: nm } }, nm));
    });
    nodes.push(el('div', { class: 'family-direct-form' }, [
      el('div', { class: 'field-grid stack' }, [
        el('div', { class: 'field' }, [
          el('label', { for: 'famName', text: '이름 (예: 아들, 딸, 배우자)' }),
          el('input', { id: 'famName', class: 'text-input', type: 'text', maxlength: '20', placeholder: '예: 아들', attrs: { autocomplete: 'off' } })
        ]),
        el('div', { class: 'field' }, [
          el('label', { for: 'famTel', text: '전화번호' }),
          el('input', { id: 'famTel', class: 'text-input', type: 'tel', inputmode: 'tel', maxlength: '20', placeholder: '예: 010-1234-5678', attrs: { autocomplete: 'off' } })
        ])
      ]),
      quickRow,
      el('div', { class: 'btn-row' }, [
        el('button', { type: 'button', class: 'btn ghost', id: 'famSave', dataset: { act: 'family-save-direct' } }, [icon('i-plus', 'ico-sm'), '저장하고 문자 쓰기'])
      ])
    ]));
    if (state.lastFamilyTel) {
      var lastC = contacts.filter(function (c) { return c.tel === state.lastFamilyTel; })[0];
      var lbl = lastC ? lastC.name : K.prettyTel(state.lastFamilyTel);
      nodes.push(el('a', { class: 'btn-target primary', id: 'famDirectSms', href: K.inviteSmsUri(state.lastFamilyTel), attrs: { 'aria-label': lbl + '에게 초대 문자 보내기' } }, [icon('i-send', 'ico-sm'), lbl + '님께 문자로 초대 보내기 (' + K.prettyTel(state.lastFamilyTel) + ')']));
    }
    nodes.push(el('div', { class: 'qr-wrap', id: 'familyInviteQr' }, [qrNode(FAMILY_URL)]));
    nodes.push(el('p', { class: 'qr-cap', text: '자녀가 이 QR을 직접 찍어도 가족·보호자 모드로 열려요.' }));
    nodes.push(el('div', { class: 'url-box', id: 'familyInviteUrl', text: FAMILY_URL }));
    nodes.push(el('div', { class: 'btn-row two-col' }, [
      el('button', { type: 'button', class: 'btn ghost', dataset: { act: 'share-invite' } }, [icon('i-send', 'ico-sm'), '카톡 등으로 공유']),
      el('button', { type: 'button', class: 'btn ghost', dataset: { act: 'copy-invite' } }, '초대 문구 복사')
    ]));
    nodes.push(el('p', { class: 'dev-note', text: '보내는 건 내가 문자 앱에서 마저 누를 때만 이뤄져요. 저장한 가족 연락처는 이 기기에만 있어요.' }));
    openSheet('가족에게 문자로 보내기', nodes, 'family-invite');
  }
  function openFamilyShareSheet() {
    applyGuide(GUIDES.familyShare, { autoOpen: false });
    renderFamilyShareConsent();
  }
  function renderFamilyShareConsent() {
    var K = KF(); if (!K) return;
    var consent = K.consentInfo('family-send', null);
    var card = buildConsentCard(consent, {
      onAllow: function () { grantConsent('family-send'); toast('허락했어요'); renderFamilyShareReady(); },
      onDeny: function (c) {
        clearNode(c);
        c.appendChild(el('h3', { class: 'consent-heading', text: '괜찮아요. 보내지 않았어요' }));
        c.appendChild(el('p', { class: 'consent-why', text: '허락하지 않으면 아무것도 보내지 않아요.' }));
        toast('보내지 않았어요');
      }
    });
    openSheet('가족에게 오늘 상태 보내기', [
      el('div', { class: 'family-consent-wrap', id: 'familyShareConsent' }, [card]),
      el('p', { class: 'dev-note', text: '진단명·병원 기록·복약 이름은 빼고, 투석 요일·오늘 복약 체크·복지 서류 목록만 보내요.' })
    ], 'family-share');
  }
  function renderFamilyShareReady() {
    var K = KF(); if (!K) return;
    var summary = K.buildShareSummary(gatherShareInput());
    var nodes = [];
    nodes.push(el('div', { class: 'family-msg-preview', id: 'familySharePreview', text: summary }));
    nodes.push(el('div', { class: 'qr-wrap', id: 'familyShareQr' }, [qrNode(summary)]));
    nodes.push(el('p', { class: 'qr-cap', text: '오프라인 QR — 화면을 보여 주면 가족 폰에서 스캔해 읽을 수 있어요(서버 없음).' }));
    nodes.push(el('div', { class: 'btn-row two-col' }, [
      el('button', { type: 'button', class: 'btn', dataset: { act: 'share-summary' } }, [icon('i-send', 'ico-sm'), '카톡 등으로 공유']),
      el('button', { type: 'button', class: 'btn ghost', dataset: { act: 'copy-summary' } }, '요약 복사')
    ]));
    nodes.push(el('div', { class: 'sec-mini', text: '문자로 보낼 가족' }));
    familyTargetNodes({ mode: 'share' }).forEach(function (n) { nodes.push(n); });
    nodes.push(el('p', { class: 'dev-note', text: '민감한 진단명·병원 기록은 담지 않았어요. 문자 보내기는 문자 앱에서 내가 마저 눌러요.' }));
    openSheet('가족에게 오늘 상태 보내기', nodes, 'family-share');
  }
  function buildConsentCard(consent, handlers) {
    var h = handlers || {};
    var card = el('div', { class: 'ara-consent', dataset: { consentKind: consent.kind } });
    card.appendChild(el('h3', { class: 'consent-heading', text: consent.heading || '허락할까요?' }));
    card.appendChild(el('p', { class: 'consent-why', text: consent.why || '' }));
    card.appendChild(el('p', { class: 'consent-detail', text: consent.detail || '' }));
    var allow = el('button', { type: 'button', class: 'consent-allow' }, [consent.allowLabel || '네, 허락할게요']);
    var deny = el('button', { type: 'button', class: 'consent-deny' }, [consent.denyLabel || '아니요, 나중에요']);
    allow.addEventListener('click', function () { if (typeof h.onAllow === 'function') h.onAllow(card); });
    deny.addEventListener('click', function () { if (typeof h.onDeny === 'function') h.onDeny(card); });
    card.appendChild(el('div', { class: 'consent-actions' }, [allow, deny]));
    return card;
  }
  function renderFamilyContactsPanel() {
    var K = KF(); if (!K) return;
    var box = $('#familyContactsList');
    if (box) {
      clearNode(box);
      var contacts = readFamilyContacts();
      if (!contacts.length) {
        box.appendChild(el('p', { class: 'calc-empty', text: '아직 저장한 가족이 없어요. [폰 연락처에서 자녀 고르기]나 아래 이름·번호로 추가해 보세요.' }));
      } else {
        var shareInput = gatherShareInput();
        contacts.forEach(function (c) {
          box.appendChild(el('div', { class: 'family-target', dataset: { familyTel: c.tel } }, [
            el('div', { class: 'ft-head' }, [
              el('strong', { class: 'ft-name', text: c.name }),
              el('span', { class: 'ft-tel', text: K.prettyTel(c.tel) }),
              el('button', { type: 'button', class: 'record-del', dataset: { familyDelete: c.tel }, attrs: { 'aria-label': c.name + ' 연락처 삭제' } }, [icon('i-trash', 'ico-sm'), '삭제'])
            ]),
            el('a', { class: 'btn-target', href: K.inviteSmsUri(c.tel) }, [icon('i-send', 'ico-sm'), c.name + '에게 초대 링크 문자']),
            el('a', { class: 'btn-target primary', href: K.shareSmsUri(c.tel, shareInput) }, [icon('i-send', 'ico-sm'), c.name + '에게 오늘 상태 문자'])
          ]));
        });
      }
    }
    var fb2 = $('#familyPickFallback2');
    if (fb2) fb2.hidden = K.hasContactPicker(navigator) && !state.pickerFallback;
    var qn = $('#familyQuickNames');
    if (qn && !qn.getAttribute('data-built')) {
      qn.setAttribute('data-built', '1');
      ['아들', '딸', '배우자', '며느리', '사위', '손자'].forEach(function (nm) {
        qn.appendChild(el('button', { type: 'button', class: 'quick-name-btn', dataset: { quickName: nm } }, nm));
      });
    }
  }
  function renderFamilyMedsCheck() {
    var box = $('#familyMedsCheck');
    if (!box) return;
    clearNode(box);
    var meds = getMedListForFamily();
    if (!meds.length) {
      box.appendChild(el('p', { class: 'calc-empty', text: '아직 복약 기록이 없어요. [병원 → 복약 기록]에서 약을 추가하면 여기에서 오늘 체크를 할 수 있어요.' }));
      return;
    }
    var today = readMedsToday();
    meds.forEach(function (m) {
      var id = 'medToday-' + m.name.replace(/[^0-9A-Za-z가-힣]/g, '_');
      var cb = el('input', { type: 'checkbox', id: id, dataset: { medToday: m.name } });
      if (today.checked.indexOf(m.name) >= 0) cb.checked = true;
      box.appendChild(el('label', { class: 'check-line med-check-row', for: id }, [cb, el('span', { text: m.name + ' — 오늘 챙겼어요' })]));
    });
  }
  function renderFamilyPage() {
    var K = KF(); if (!K) return;
    $all('#guardianToggle, #guardianToggleHome').forEach(function (c) { c.checked = !!state.guardian; });
    var st = $('#guardianModeState');
    if (st) st.textContent = state.guardian ? '보호자 모드 켜짐 — 부모님 조건으로 대리 계산·서류 체크리스트를 챙겨요.' : '보호자 모드 꺼짐 — 켜면 대리 계산·서류 체크리스트가 열려요.';
    renderFamilyContactsPanel();
    renderFamilyMedsCheck();
  }
  function renderGuardianChecklist() {
    var sec = $('#guardianChecklist');
    var note = $('#guardianCalcNote');
    if (note) note.hidden = !state.guardian;
    if (!sec) return;
    if (!state.guardian) { sec.hidden = true; return; }
    var K = KF();
    var calcCtl = (window.KongCareCore && KongCareCore.getController) ? KongCareCore.getController('welfare-calc') : null;
    var lastResult = (calcCtl && typeof calcCtl.getLastResult === 'function') ? calcCtl.getLastResult() : null;
    var groups = K ? K.buildDocsChecklist(lastResult, state.knowledge) : [];
    var body = $('#guardianChecklistBody');
    if (!body) return;
    clearNode(body);
    if (!groups.length) { sec.hidden = true; return; }
    var checks = {};
    try {
      var raw = store(LS.familyDocsCheck);
      checks = raw ? (JSON.parse(raw) || {}) : {};
    } catch (e) { checks = {}; }
    groups.forEach(function (g) {
      var card = el('div', { class: 'guardian-docs-group', dataset: { program: g.programId } });
      card.appendChild(el('h3', null, [
        el('span', { text: g.title }),
        el('span', { class: 'status-chip ' + g.status, text: g.statusLabel || g.status })
      ]));
      g.docs.forEach(function (doc, i) {
        var id = 'gdoc-' + g.programId + '-' + i;
        var cb = el('input', { type: 'checkbox', id: id, dataset: { gdoc: doc } });
        if (checks[doc]) cb.checked = true;
        card.appendChild(el('label', { class: 'check-line', for: id }, [cb, el('span', { text: doc })]));
      });
      body.appendChild(card);
    });
    sec.hidden = false;
  }
  function applyGuardianUI() {
    var on = !!state.guardian;
    document.body.setAttribute('data-guardian', on ? 'on' : 'off');
    var banner = $('#guardianBanner'); if (banner) banner.hidden = !on;
    $all('#guardianToggle, #guardianToggleHome').forEach(function (c) { c.checked = on; });
    var gst = $('#guardianModeState');
    if (gst) gst.textContent = on ? '보호자 모드 켜짐 — 부모님 조건으로 대리 계산·서류 체크리스트를 챙겨요.' : '보호자 모드 꺼짐 — 켜면 대리 계산·서류 체크리스트가 열려요.';
    renderGuardianChecklist();
  }
  function setGuardianMode(on, opts) {
    state.guardian = !!on;
    store(LS.guardianMode, state.guardian ? '1' : '0');
    applyGuardianUI();
    if (!(opts && opts.silent)) toast(state.guardian ? '가족·보호자 모드를 켰어요' : '가족·보호자 모드를 껐어요');
  }

  /* ===== 11-C. 병원별 맞춤 안내 + 여수 한국병원 시범 테스트(Beta) 배지 ===== */
  function currentHospital() {
    var h = state.hospitals && state.hospitals.hospitals;
    if (!state.hospId || !h || !h[state.hospId]) return null;
    return h[state.hospId];
  }
  function renderHospitals() {
    var hosp = state.hospitals || fallbackHospitals();
    var badge = hosp.defaultBadge || { label: '여수 한국병원 시범 테스트 · Beta' };
    var cur = currentHospital();
    var label = (cur && cur.badge) ? cur.badge : (badge.label || '여수 한국병원 시범 테스트 · Beta');
    var showBadge = store(LS.hospBadge) !== '0';
    var elBadge = $('#betaBadge');
    if (elBadge) {
      elBadge.hidden = !showBadge;
      var bt = $('#betaBadgeText'); if (bt) bt.textContent = label;
    }
    var prev = $('#hospBadgePreview'); if (prev) prev.textContent = badge.label || label;
    var tg = $('#hospBadgeToggle'); if (tg) tg.checked = showBadge;
    var codeNow = $('#hospCodeNow');
    if (codeNow) codeNow.textContent = (state.hospId && cur) ? ('?hosp=' + state.hospId + ' — ' + cur.name) : '없음 (전국 공용)';
    var block = $('#hospBlock');
    if (block) {
      clearNode(block);
      if (cur) {
        var head = el('div', { class: 'hosp-block-head' }, [
          el('h2', null, [icon('i-hospital'), ' ', cur.name, ' ', el('span', { class: 'beta-chip', text: cur.badge || 'Beta' })]),
          el('p', { class: 'small', text: cur.summary || '' })
        ]);
        block.appendChild(head);
        var fieldsBox = el('div', { class: 'hosp-fields' });
        Object.keys(cur.fields || {}).forEach(function (key) {
          var f = cur.fields[key];
          var ok = f.status === 'confirmed';
          var row = el('div', { class: 'hosp-field', dataset: { status: f.status } }, [
            el('span', { class: 'hf-label', text: f.label || key }),
            el('span', { class: 'hf-status ' + (ok ? 'ok' : 'pending'), text: ok ? '확인됨' : '확인 필요' }),
            el('span', { class: 'hf-value', text: (ok && f.value) ? f.value : (f.note || '확인 후 채워 주세요') })
          ]);
          fieldsBox.appendChild(row);
        });
        block.appendChild(fieldsBox);
        if (cur.guide && cur.guide.length) {
          var ol = el('ol', { class: 'guide-steps hosp-guide' });
          cur.guide.forEach(function (g, i) {
            ol.appendChild(el('li', null, [el('span', { class: 'step-num', 'aria-hidden': 'true', text: String(i + 1) }), el('span', { class: 'step-txt', text: g })]));
          });
          block.appendChild(ol);
        }
        block.appendChild(el('p', { class: 'dev-note', text: '확인된 공개 정보와 확인 전 자리(플레이스홀더)를 나눠 표시해요. 지어낸 번호·주소는 넣지 않아요.' }));
        block.hidden = false;
      } else {
        block.hidden = true;
      }
    }
    var pb = $('#hospPanelBody');
    if (pb) {
      clearNode(pb);
      pb.appendChild(el('p', { class: 'small', text: cur ? ('지금 ?hosp=' + cur.id + ' 로 열렸어요. 병원별 맞춤 안내는 홈 화면 위쪽에 표시돼요.') : '지금은 ?hosp 병원 코드 없이 열려 있어요. 기본 앱은 전국 공용이에요.' }));
    }
  }
  function setHospitalFromUrlParam(raw) {
    var id = String(raw || '').trim().toLowerCase();
    var h = state.hospitals && state.hospitals.hospitals;
    if (id && h && h[id]) {
      state.hospId = id;
      store(LS.hosp, id);
    } else {
      state.hospId = null;
    }
    renderHospitals();
  }

  /* ===== 11-D. 사용 방법 쉽게 보기 (아라가 뭐예요? + TTS) ===== */
  var HOWTO_SCRIPT = '콩케어 플러스 사용 방법입니다. 아라는 콩케어 안의 AI 보조 도우미예요. 인터넷으로 보내지 않고 이 기기 안에 있는 복지 정보로만 쉽게 설명해요. 첫째, 혜택 카드를 누르면 아라가 쉬운 말로 설명해 드려요. 둘째, 서류와 신청처, 금액, 마감은 질문 단추로 이어서 물어보세요. 셋째, 궁금한 건 입력창에 적어서 물어보면 돼요. 넷째, 소리로 듣고 싶으면 소리로 듣기를 누르세요.';
  function openHowto() {
    applyGuide(GUIDES.howto, { autoOpen: false });
    var nodes = [];
    nodes.push(el('div', { class: 'howto-hero' }, [
      el('h3', { text: '아라가 뭐예요?' }),
      el('p', { text: '아라는 콩케어 플러스 안의 AI 보조 도우미예요. 인터넷이나 외부 AI로 보내지 않고, 이 기기 안에 있는 복지 정보로만 쉽게 설명해 드려요.' })
    ]));
    nodes.push(el('div', { class: 'guide-steps-label', text: '이렇게 하시면 돼요' }));
    var ol = el('ol', { class: 'guide-steps', id: 'howtoSteps' });
    [
      '혜택 카드를 손가락으로 누르면 아라가 툭 나와 쉬운 말로 설명해요.',
      '서류·신청처·금액·마감은 카드 아래 질문 단추로 이어서 물어보세요.',
      '궁금한 건 아래 입력창에 글로 적어도 돼요.',
      '소리로 듣고 싶으면 [소리로 듣기]를 누르세요. 화면을 바꿀 때마다 자동으로 읽게 할 수도 있어요.'
    ].forEach(function (s, i) {
      ol.appendChild(el('li', null, [el('span', { class: 'step-num', 'aria-hidden': 'true', text: String(i + 1) }), el('span', { class: 'step-txt', text: s })]));
    });
    nodes.push(ol);
    nodes.push(el('div', { class: 'btn-row' }, [
      el('button', { type: 'button', class: 'btn', id: 'howtoTts' }, [icon('i-volume', 'ico-sm'), '소리로 듣기 — 사용 방법 읽어주기']),
      el('button', { type: 'button', class: 'btn ghost', id: 'howtoAsk', dataset: { act: 'howto-ask' } }, [icon('i-chat', 'ico-sm'), '아라에게 직접 물어보기']),
      el('button', { type: 'button', class: 'btn ghost', id: 'howtoGuide', dataset: { act: 'guide-show' } }, [icon('i-book', 'ico-sm'), '지금 화면 안내 보기'])
    ]));
    nodes.push(el('p', { class: 'dev-note', text: '아라는 의료 진단·처방·수치 판정·약 용량 조절을 하지 않아요. 복지 서류·신청처·마감과 앱 사용법을 안내해요.' }));
    openSheet('콩케어 플러스 사용 방법', nodes, 'howto');
    var tts = document.getElementById('howtoTts');
    if (tts) tts.addEventListener('click', function () { speakText(HOWTO_SCRIPT, tts, null); });
  }

  /* ===== v3.2: 아라 목적지·콜택시·투석 패턴·이식일정·내 동네 연결 ===== */
  function getBlockCtl(id) {
    return (window.KongCareCore && KongCareCore.getController) ? KongCareCore.getController(id) : null;
  }
  function blockEnabled(id) {
    return !window.KongCareCore || KongCareCore.isEnabled(id);
  }
  function openTaxi(opts) {
    if (!blockEnabled('taxi-link')) { toast('‘콜택시 원터치’ 블록이 꺼져 있어요. 내 설정 → 자세한 설정 → 블록 관리에서 켤 수 있어요.'); return false; }
    var c = getBlockCtl('taxi-link');
    if (!c || typeof c.open !== 'function') { toast('콜택시 블록을 아직 준비하지 못했어요.'); return false; }
    c.open(opts || {});
    return true;
  }
  function openTaxiHome() {
    if (!blockEnabled('dialysis-taxi')) { toast('‘투석 귀가 콜택시 패턴’ 블록이 꺼져 있어요.'); return false; }
    var dc = getBlockCtl('dialysis-taxi');
    if (dc && typeof dc.goHome === 'function') { dc.goHome(); return true; }
    return openTaxi({ reason: 'home' });
  }
  function openDialysis() {
    setTab('go');
    if (!blockEnabled('dialysis-taxi')) { toast('‘투석 귀가 콜택시 패턴’ 블록이 꺼져 있어요. 내 설정 → 자세한 설정 → 블록 관리에서 켤 수 있어요.'); return false; }
    var dc = getBlockCtl('dialysis-taxi');
    if (dc && typeof dc.focusProfileForm === 'function') dc.focusProfileForm();
    var anchor = document.getElementById('dialysisTaxiRoot');
    if (anchor && anchor.scrollIntoView) { try { anchor.scrollIntoView({ block: 'start' }); } catch (e) { /* ignore */ } }
    toast('투석 요일·시작 시각을 한 번만 저장해 두세요');
    return true;
  }
  function openTown() {
    setTab('money');
    if (!blockEnabled('town-contacts')) { toast('‘내 동네 전화’ 블록이 꺼져 있어요.'); return false; }
    var tc = getBlockCtl('town-contacts');
    if (tc && typeof tc.open === 'function') { tc.open(); return true; }
    return false;
  }
  function openTaxiDest(dest) {
    var d = dest || {};
    if (d.type === 'home') return openTaxiHome();
    if (d.type === 'town') {
      /* 저장된 동네 주민센터가 있으면 저장된 이름을 우선 사용 */
      var savedTown = null;
      try { savedTown = JSON.parse(store('kc.town') || 'null'); } catch (e) { savedTown = null; }
      var toTown = d.label || (savedTown && savedTown.officeName) || '쌍봉동 주민센터';
      return openTaxi({ fromText: homeTextOf(), toText: toTown, kind: 'voucher', name: nameOf(), reason: 'ara' });
    }
    if (!d.type && !d.label) return openTaxi({ reason: 'ara' });
    var kind = d.type === 'cnuh' ? 'intercity' : 'voucher';
    return openTaxi({ fromText: homeTextOf(), toText: d.label || '', kind: kind, name: nameOf(), reason: 'ara' });
  }
  function homeTextOf() {
    try { var p = JSON.parse(store('kc.dialysisProfile') || 'null'); return (p && p.homeText) || '집'; } catch (e) { return '집'; }
  }
  function nameOf() {
    try { var p = JSON.parse(store('kc.dialysisProfile') || 'null'); return (p && p.registrantName) || ''; } catch (e) { return ''; }
  }

  /* ===== v3.2: 비서 이름 바꾸기 (kc.assistantName · 비면 기본 '아라') ===== */
  function getAssistantName() {
    var n = String(store(LS.assistantName) || '').replace(/\s+/g, ' ').trim().slice(0, 12);
    return n || '아라';
  }
  function applyAssistantName() {
    var name = getAssistantName();
    var t = $('#araTitleName'); if (t) t.textContent = name;
    var setNow = $('#setNameNow'); if (setNow) setNow.textContent = name;
    var callName = $('#callName'); if (callName) callName.textContent = name;
    var inp = $('#araDockInput');
    if (inp) { inp.setAttribute('aria-label', name + '에게 물어보기 (입력)'); }
    var mic = $('#araDockVoice');
    if (mic && mic.getAttribute('aria-pressed') !== 'true') mic.setAttribute('aria-label', name + '에게 말로 물어보기');
    var call = $('#araDockCall'); if (call) call.setAttribute('aria-label', name + '와 음성 통화');
    var vbtn = $('#araVoiceBtn'); if (vbtn && vbtn.getAttribute('aria-pressed') !== 'true') vbtn.setAttribute('aria-label', name + '에게 말로 물어보기');
    var cbtn = $('#araCallBtn'); if (cbtn) cbtn.setAttribute('aria-label', name + '와 음성 통화');
    var dock = $('#araDock'); if (dock) dock.setAttribute('aria-label', name + '에게 물어보기');
    var vfTitle = $('#voiceFullTitle'); if (vfTitle) vfTitle.textContent = name + '에게 말로 물어보기';
    return name;
  }
  function openAssistantRenameSheet() {
    var cur = getAssistantName();
    var inp = el('input', { id: 'assistantNameInput', class: 'text-input', type: 'text', maxlength: '12', value: cur, placeholder: '예: 아라, 콩이 (비우면 기본 아라)', attrs: { autocomplete: 'off', 'aria-label': '비서 이름' } });
    var nodes = [
      el('p', { class: 'small', text: '비서 이름을 바꾸면 아라 시트 헤더·인사말·말풍선·하단 바 안내가 모두 바뀐 이름으로 표시돼요. 이름은 이 기기에만 저장되고(외부 전송 없음), 비워 두면 기본 이름 ‘아라’로 돌아가요.' }),
      el('div', { class: 'field' }, [el('label', { for: 'assistantNameInput', text: '비서 이름 (최대 12자)' }), inp]),
      el('div', { class: 'btn-row two-col' }, [
        el('button', { type: 'button', class: 'btn', id: 'assistantNameSave', dataset: { renameAct: 'save' }, text: '이 이름으로 저장' }),
        el('button', { type: 'button', class: 'btn ghost', id: 'assistantNameReset', dataset: { renameAct: 'reset' }, text: '기본 이름 아라로' })
      ]),
      el('p', { class: 'dev-note', text: '기본값: 아라(ARA-01). 빈칸으로 저장해도 기본 이름이 유지돼요.' })
    ];
    openSheet('비서 이름 바꾸기', nodes, 'rename-assistant');
    var root = $('#sheetBody');
    var save = $('#assistantNameSave');
    if (save) save.addEventListener('click', function () {
      var v = String(inp.value || '').replace(/\s+/g, ' ').trim().slice(0, 12);
      if (v) store(LS.assistantName, v); else store(LS.assistantName, null);
      var nm = applyAssistantName();
      apiNameChangedHook();
      closeSheet();
      toast('비서 이름을 ‘' + nm + '’로 저장했어요');
    });
    var reset = $('#assistantNameReset');
    if (reset) reset.addEventListener('click', function () {
      store(LS.assistantName, null);
      applyAssistantName();
      apiNameChangedHook();
      closeSheet();
      toast('기본 이름 ‘아라’로 돌아왔어요');
    });
    function apiNameChangedHook() {
      if (window.KongCareCore) KongCareCore.emit('assistant:renamed', { name: getAssistantName() });
    }
  }

  /* ===== v3.2: 불편한 점 말하기 — 로컬 저장(kc.betaFeedback) + 문자/공유/복사만(외부 서버 전송 0) ===== */
  var betaVoiceRec = null, betaVoiceListening = false;
  function readBetaFeedback() {
    try { var a = JSON.parse(store(LS.betaFeedback) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function writeBetaFeedback(list) { store(LS.betaFeedback, JSON.stringify((list || []).slice(-50))); }
  function betaVoiceConsented() {
    try { var o = JSON.parse(store('kc.voiceConsent') || 'null'); return !!(o && o.granted === true); } catch (e) { return false; }
  }
  function openBetaFeedback() {
    var nodes = [];
    nodes.push(el('p', { class: 'small', text: '쓰시면서 불편했던 점이나 바라는 기능을 적어 주세요. 적은 내용은 이 기기에만 저장되고, 보내는 건 [문자/공유로 바로 보내기]를 내가 누를 때만 이뤄져요. 외부 서버로 자동 전송하지 않아요.' }));
    nodes.push(el('p', { class: 'beta-note-text', text: '현재 무료 Beta(시험) 버전입니다. 쓰시면서 불편한 점이나 바라는 기능을 알려주시면 계속 개선합니다.' }));
    var catRow = el('div', { class: 'quick-add-row', id: 'betaCatRow' });
    ['불편해요', '바라는 기능', '오류가 있어요', '좋아요'].forEach(function (c) {
      catRow.appendChild(el('button', { type: 'button', class: 'quick-name-btn', dataset: { betaCat: c }, attrs: { 'aria-pressed': 'false' }, text: c }));
    });
    nodes.push(catRow);
    var ta = el('textarea', { id: 'betaFeedbackText', class: 'text-input textarea', rows: '4', maxlength: '600', placeholder: '예: 투석 타이머를 10분 전에도 알려 줬으면 좋겠어요', attrs: { 'aria-label': '불편한 점 또는 바라는 기능' } });
    nodes.push(el('div', { class: 'field' }, [el('label', { for: 'betaFeedbackText', text: '불편한 점 / 바라는 기능' }), ta]));
    var consentBox = el('div', { class: 'family-fallback', id: 'betaVoiceConsent', hidden: 'hidden' }, [
      el('p', { class: 'f-hint', text: '처음 한 번만 허락을 여쭤요. 휴대폰 기본 음성 인식 기능이 말씀을 글자로 바꿔 위 칸에 넣어요. 콩케어는 녹음 파일을 저장하거나 외부로 보내지 않아요. 브라우저가 마이크 권한을 물어보면 허용해 주세요.' }),
      el('div', { class: 'btn-row two-col' }, [
        el('button', { type: 'button', class: 'btn', id: 'betaVoiceAllow', dataset: { betaAct: 'voice-allow' }, text: '네, 말해볼게요' }),
        el('button', { type: 'button', class: 'btn ghost', id: 'betaVoiceDeny', dataset: { betaAct: 'voice-deny' }, text: '아니요, 글로 적을게요' })
      ])
    ]);
    nodes.push(el('div', { class: 'btn-row two-col' }, [
      el('button', { type: 'button', class: 'btn ghost', id: 'betaVoiceBtn', dataset: { betaAct: 'voice' }, attrs: { 'aria-pressed': 'false' } }, [el('span', { 'aria-hidden': 'true', text: '🎤' }), ' 말로 남기기']),
      el('button', { type: 'button', class: 'btn ghost', id: 'betaShareBtn', dataset: { betaAct: 'share' } }, [el('span', { 'aria-hidden': 'true', text: '💬' }), ' 문자/공유로 바로 보내기'])
    ]));
    nodes.push(consentBox);
    nodes.push(el('p', { class: 'dia-small', id: 'betaVoiceStatus', attrs: { 'aria-live': 'polite' } }));
    nodes.push(el('div', { class: 'btn-row' }, [
      el('button', { type: 'button', class: 'btn', id: 'betaSaveBtn', dataset: { betaAct: 'save' }, text: '이 기기에 저장' })
    ]));
    nodes.push(el('p', { class: 'dev-note', text: '보내기 전에 문자·카톡·공유 창에서 내가 한 번 더 누르면 돼요. 공유가 안 되면 내용을 복사해 드려요. 외부 서버로 자동 전송하지 않아요.' }));
    nodes.push(el('p', { class: 'family-msg-preview', id: 'betaSharePreview', text: '보낼 내용 미리보기: (위 칸에 적으면 여기에 나타나요)' }));
    nodes.push(el('div', { class: 'sec-mini', text: '이 기기에 남긴 내 의견' }));
    nodes.push(el('div', { class: 'beta-list', id: 'betaFeedbackList' }));
    openSheet('불편한 점 말하기', nodes, 'beta-feedback');

    var selectedCat = '';
    function status(msg) { var st = $('#betaVoiceStatus'); if (st) st.textContent = msg || ''; }
    function preview() {
      var pv = $('#betaSharePreview');
      if (!pv) return;
      var t = ta.value.trim();
      pv.textContent = t ? ('보낼 내용: 콩케어 불편한 점' + (selectedCat ? ' [' + selectedCat + ']' : '') + ' — ' + t) : '보낼 내용 미리보기: (위 칸에 적으면 여기에 나타나요)';
    }
    function renderList() {
      var box = $('#betaFeedbackList');
      if (!box) return;
      clearNode(box);
      var list = readBetaFeedback();
      if (!list.length) { box.appendChild(el('p', { class: 'calc-empty', text: '아직 남긴 의견이 없어요.' })); return; }
      list.slice().reverse().slice(0, 8).forEach(function (it) {
        var row = el('div', { class: 'beta-row' }, [
          el('span', { class: 'beta-row-txt', text: (it.cat ? '[' + it.cat + '] ' : '') + it.text }),
          el('button', { type: 'button', class: 'record-del', dataset: { betaDel: it.id }, attrs: { 'aria-label': '의견 삭제' }, text: '삭제' })
        ]);
        var del = row.querySelector('[data-beta-del]');
        if (del) del.addEventListener('click', function () {
          writeBetaFeedback(readBetaFeedback().filter(function (x) { return x.id !== it.id; }));
          renderList();
          toast('의견을 지웠어요.');
        });
        box.appendChild(row);
      });
    }
    function stopBetaVoice() {
      try { if (betaVoiceRec && betaVoiceRec.stop) betaVoiceRec.stop(); } catch (e) { /* ignore */ }
      betaVoiceListening = false;
      var b = $('#betaVoiceBtn'); if (b) { b.setAttribute('aria-pressed', 'false'); b.textContent = '🎤 말로 남기기'; }
    }
    function startBetaVoice() {
      var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) { status('이 브라우저는 말로 남기기를 지원하지 않아요. 위 칸에 글로 적어 주세요.'); toast('이 브라우저는 말로 남기기를 지원하지 않아요'); return; }
      try {
        var rec = new SR(); rec.lang = 'ko-KR'; rec.interimResults = false; rec.continuous = false; rec.maxAlternatives = 1;
        betaVoiceRec = rec; betaVoiceListening = true;
        var b = $('#betaVoiceBtn'); if (b) { b.setAttribute('aria-pressed', 'true'); b.textContent = '🎤 듣는 중… (눌러 멈춤)'; }
        status('듣고 있어요… 불편했던 점을 말씀해 주세요.');
        rec.onresult = function (ev) {
          var text = ''; try { text = ev.results[ev.resultIndex][0].transcript; } catch (e) { text = ''; }
          text = String(text || '').replace(/\s+/g, ' ').trim();
          if (text) { ta.value = (ta.value ? ta.value + ' ' : '') + text; preview(); status('말씀하신 내용을 위 칸에 넣었어요. 고쳐도 돼요.'); }
          betaVoiceListening = false;
        };
        rec.onerror = function (ev) {
          var code = ev && ev.error;
          betaVoiceListening = false;
          if (code === 'not-allowed' || code === 'service-not-allowed') status('마이크 권한이 거부됐어요. 위 칸에 글로 적어 주세요.');
          else if (code === 'no-speech') status('말씀이 들리지 않았어요. 다시 눌러 말씀하시거나 글로 적어 주세요.');
          else if (code !== 'aborted') status('말을 알아듣지 못했어요. 위 칸에 글로 적어 주세요.');
        };
        rec.onend = function () { betaVoiceListening = false; var bb = $('#betaVoiceBtn'); if (bb) { bb.setAttribute('aria-pressed', 'false'); bb.textContent = '🎤 말로 남기기'; } };
        rec.start();
      } catch (e) { betaVoiceListening = false; status('말로 남기기를 시작하지 못했어요. 위 칸에 글로 적어 주세요.'); }
    }
    function shareBeta() {
      var text = ta.value.trim();
      if (!text) { toast('먼저 위 칸에 불편한 점이나 바라는 기능을 적어 주세요'); return; }
      var msg = '콩케어 불편한 점' + (selectedCat ? ' [' + selectedCat + ']' : '') + ': ' + text;
      var copyFallback = function () { copyText(msg, '의견을 복사했어요. 문자·카톡에 붙여넣어 보내 주세요.'); };
      if (navigator.share) {
        navigator.share({ title: '콩케어 불편한 점', text: msg }).catch(copyFallback);
      } else { copyFallback(); }
    }
    catRow.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-beta-cat]') : null; if (!b) return;
      var c = b.getAttribute('data-beta-cat');
      selectedCat = (selectedCat === c) ? '' : c;
      catRow.querySelectorAll('[data-beta-cat]').forEach(function (x) {
        var on = x.getAttribute('data-beta-cat') === selectedCat;
        x.setAttribute('aria-pressed', on ? 'true' : 'false');
        x.classList.toggle('on', on);
      });
      preview();
    });
    ta.addEventListener('input', preview);
    nodes = null;
    var sheetRoot = $('#sheetBody');
    var onBetaClick = function (e) {
      var b = e.target.closest ? e.target.closest('[data-beta-act]') : null;
      if (!b) return;
      var act = b.getAttribute('data-beta-act');
      if (act === 'voice') {
        if (betaVoiceListening) { stopBetaVoice(); return; }
        var SR0 = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SR0) { status('이 브라우저는 말로 남기기를 지원하지 않아요. 위 칸에 글로 적어 주세요.'); toast('이 브라우저는 말로 남기기를 지원하지 않아요'); return; }
        if (!betaVoiceConsented()) { consentBox.hidden = false; return; }
        startBetaVoice();
      } else if (act === 'voice-allow') {
        store('kc.voiceConsent', JSON.stringify({ granted: true, at: new Date().toISOString() }));
        consentBox.hidden = true;
        startBetaVoice();
      } else if (act === 'voice-deny') {
        consentBox.hidden = true;
        status('괜찮아요. 위 칸에 글로 적어 주세요.');
        try { ta.focus(); } catch (err) { /* ignore */ }
      } else if (act === 'save') {
        var t = ta.value.trim();
        if (!t) { toast('먼저 위 칸에 불편한 점이나 바라는 기능을 적어 주세요'); return; }
        var list = readBetaFeedback();
        list.push({ id: 'bf-' + Date.now(), at: new Date().toISOString(), cat: selectedCat, text: t.slice(0, 600) });
        writeBetaFeedback(list);
        renderList();
        toast('불편한 점을 이 기기에 저장했어요.');
      } else if (act === 'share') {
        shareBeta();
      }
    };
    sheetRoot.__betaHandler = onBetaClick;
    if (!sheetRoot.__betaBound) {
      sheetRoot.__betaBound = true;
      sheetRoot.addEventListener('click', function (e) { if (sheetRoot.__betaHandler) sheetRoot.__betaHandler(e); });
    }
    renderList();
  }

  /* ===== v3.2: [+ ] 메뉴 — 사진·서류 첨부(기기 내 보관 kc.photoNotes), 콜택시, 불편한 점 ===== */
  function closeDockMenu() {
    var menu = $('#araDockMenu');
    if (menu) menu.hidden = true;
    var plus = $('#araDockPlus');
    if (plus) plus.setAttribute('aria-expanded', 'false');
  }
  function readPhotoNotes() {
    try { var a = JSON.parse(store('kc.photoNotes') || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function handlePhotoFile(file) {
    if (!file) return;
    if (String(file.type || '').indexOf('image/') !== 0) { toast('사진 파일만 첨부할 수 있어요.'); return; }
    if (file.size > 15 * 1024 * 1024) { toast('사진이 너무 커요(15MB 이하로 골라 주세요).'); return; }
    var reader = new FileReader();
    reader.onload = function () {
      var dataUrl = String(reader.result || '');
      function storeIt(thumb) {
        var note = { id: 'ph-' + Date.now(), at: new Date().toISOString(), name: String(file.name || '사진').slice(0, 80), size: file.size, thumb: thumb, memo: '' };
        var list = readPhotoNotes();
        list.push(note);
        var dropped = list.length > 12;
        var saved = store('kc.photoNotes', JSON.stringify(list.slice(-12)));
        if (saved === null) {
          toast('저장 공간이 부족해 사진을 넣지 못했어요. 오래된 사진을 지우고 다시 해 주세요.');
          return;
        }
        openPhotoSheet(note.id);
        toast(dropped ? '사진은 12장까지 보관돼요. 가장 오래된 사진 1장을 지우고 새 사진을 저장했어요.' : '사진을 이 기기에만 저장했어요 (외부 전송 0).');
      }
      try {
        var img = new Image();
        img.onload = function () {
          try {
            var max = 720, w = img.width, h = img.height, scale = Math.min(1, max / Math.max(w, h));
            var cv = document.createElement('canvas');
            cv.width = Math.max(1, Math.round(w * scale)); cv.height = Math.max(1, Math.round(h * scale));
            var ctx = cv.getContext('2d'); ctx.drawImage(img, 0, 0, cv.width, cv.height);
            storeIt(cv.toDataURL('image/jpeg', 0.72));
          } catch (e) { storeIt(dataUrl); }
        };
        img.onerror = function () { storeIt(dataUrl); };
        img.src = dataUrl;
      } catch (e) { storeIt(dataUrl); }
    };
    reader.onerror = function () { toast('사진을 읽지 못했어요.'); };
    reader.readAsDataURL(file);
  }
  function openPhotoSheet(focusId) {
    var notes = readPhotoNotes();
    var nodes = [];
    nodes.push(el('div', { class: 'photo-notice' }, [
      el('strong', { text: '사진·서류 첨부 — 기기 내 보관' }),
      el('p', { text: '사진은 외부 서버로 전송되지 않고 이 기기(kc.photoNotes)에만 저장돼요. 지금은 보관만 하고 사진 속 글자를 자동으로 읽어 주지는 않아요. 최대 12장까지 보관해요.' })
    ]));
    var latest = notes.filter(function (n) { return n.id === focusId; })[0] || notes[notes.length - 1];
    if (latest) {
      nodes.push(el('div', { class: 'photo-preview' }, [el('img', { id: 'photoPreviewImg', src: latest.thumb, alt: '첨부한 사진 미리보기' })]));
      nodes.push(el('p', { class: 'photo-meta', id: 'photoMeta', text: latest.name + ' · ' + String(latest.at || '').slice(0, 16).replace('T', ' ') }));
      nodes.push(el('div', { class: 'field' }, [
        el('label', { for: 'photoMemo', text: '사진 메모 (선택 · 이 기기에만 저장)' }),
        el('textarea', { id: 'photoMemo', class: 'text-input textarea', rows: '2', maxlength: '200', placeholder: '예: 12월 검사 결과지' }, latest.memo || '')
      ]));
      nodes.push(el('div', { class: 'btn-row two-col' }, [
        el('button', { type: 'button', class: 'btn', id: 'photoSaveBtn', dataset: { photoSave: latest.id }, text: '메모 저장' }),
        el('label', { class: 'btn ghost', for: 'araPhotoMore' }, [el('span', { 'aria-hidden': 'true', text: '📷' }), ' 사진 더 첨부'])
      ]));
      nodes.push(el('input', { id: 'araPhotoMore', class: 'ara-photo-input', type: 'file', accept: 'image/*', attrs: { 'aria-label': '사진 더 첨부하기' } }));
    }
    nodes.push(el('div', { class: 'sec-mini', text: '이 기기에 저장된 사진·서류 (' + notes.length + '장)' }));
    var list = el('div', { class: 'photo-list', id: 'photoNoteList' });
    notes.slice().reverse().forEach(function (n) {
      var row = el('div', { class: 'photo-row', dataset: { photoId: n.id } }, [
        el('img', { class: 'photo-thumb', src: n.thumb, alt: n.name }),
        el('div', { class: 'photo-row-txt' }, [el('strong', { text: n.name }), el('span', { text: n.memo || '메모 없음' })]),
        el('button', { type: 'button', class: 'record-del', dataset: { photoDel: n.id }, attrs: { 'aria-label': n.name + ' 삭제' }, text: '삭제' })
      ]);
      var del = row.querySelector('[data-photo-del]');
      if (del) del.addEventListener('click', function () {
        store('kc.photoNotes', JSON.stringify(readPhotoNotes().filter(function (x) { return x.id !== n.id; })));
        openPhotoSheet();
        toast('사진을 지웠어요.');
      });
      list.appendChild(row);
    });
    if (!notes.length) list.appendChild(el('p', { class: 'calc-empty', text: '저장된 사진·서류가 없어요. [+ ] → 사진·서류 첨부로 추가해 주세요.' }));
    nodes.push(list);
    nodes.push(el('p', { class: 'dev-note', text: '외부 서버 전송 없음 · 비용 0원. 사진은 이 기기 브라우저 저장공간에만 있고, 브라우저 저장 공간을 비우면 지워져요.' }));
    openSheet('사진·서류 첨부 (기기 내 보관)', nodes, 'photo-attach');
    var saveBtn = $('#photoSaveBtn');
    if (saveBtn) saveBtn.addEventListener('click', function () {
      var memoEl = $('#photoMemo');
      var id = saveBtn.getAttribute('data-photo-save');
      var listNow = readPhotoNotes().map(function (x) { if (x.id === id) x.memo = String(memoEl ? memoEl.value : '').trim().slice(0, 200); return x; });
      if (store('kc.photoNotes', JSON.stringify(listNow)) === null) { toast('저장 공간이 부족해 메모를 넣지 못했어요.'); return; }
      toast('사진 메모를 저장했어요.');
      openPhotoSheet(id);
    });
    var more = $('#araPhotoMore');
    if (more) more.addEventListener('change', function () { var f = this.files && this.files[0]; this.value = ''; if (f) handlePhotoFile(f); });
  }

  /* ===== v3.3: 오늘 한 장 카드 (킬러 2) — 투석일·이식 D-day·오늘 할 일 + 원터치 3버튼 ===== */
  var DAY_KOR = { SUN: '일', MON: '월', TUE: '화', WED: '수', THU: '목', FRI: '금', SAT: '토' };
  var DAY_WD = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  var DAY_CHOICES = [
    { k: 'MON', l: '월' }, { k: 'TUE', l: '화' }, { k: 'WED', l: '수' }, { k: 'THU', l: '목' },
    { k: 'FRI', l: '금' }, { k: 'SAT', l: '토' }, { k: 'SUN', l: '일' }
  ];
  var TODAY_TASKS = [
    { id: 'med', label: '오늘 약 챙기기' },
    { id: 'weight', label: '투석 전·후 체중 재기' },
    { id: 'docs', label: '이번 주 서류 챙기기' }
  ];
  function todayParts() {
    var now = new Date();
    return {
      iso: now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate()),
      wd: DAY_WD[now.getDay()],
      kor: DAY_KOR[DAY_WD[now.getDay()]],
      dayIndex: now.getDay()
    };
  }
  function prettyHHMM(hhmm) {
    var p = String(hhmm || '09:00').split(':');
    var h = Number(p[0] || 9); var m = p[1] || '00';
    var ampm = h < 12 ? '오전' : '오후';
    var hh = h % 12; if (hh === 0) hh = 12;
    return ampm + ' ' + hh + ':' + m;
  }
  function addMins(hhmm, mins) {
    var p = String(hhmm || '09:00').split(':');
    var total = ((Number(p[0] || 0) * 60 + Number(p[1] || 0) + Number(mins || 240)) % 1440 + 1440) % 1440;
    return pad2(Math.floor(total / 60)) + ':' + pad2(total % 60);
  }
  function readDialysisProfile() {
    try { return JSON.parse(store('kc.dialysisProfile') || 'null') || {}; } catch (e) { return {}; }
  }
  function readTodayCheck() {
    var t = todayParts();
    try {
      var o = JSON.parse(store(LS.todayCheck) || 'null');
      if (o && o.date === t.iso && Array.isArray(o.done)) return o;
    } catch (e) { /* ignore */ }
    return { date: t.iso, done: [] };
  }
  function dialysisTodayInfo(p, t) {
    var days = Array.isArray(p.days) ? p.days : [];
    var startTime = p.startTime || '09:00';
    var dur = Number(p.durationMin) || 240;
    if (!days.length) {
      return { isToday: false, days: 0, headline: '오늘도 편안한 하루 보내세요', sub: '내 설정 > 초기 세팅에서 투석 요일을 적어 두면 다음 투석일을 알려 드려요.' };
    }
    var listTxt = days.map(function (k) { return DAY_KOR[k] || k; }).join('·');
    if (days.indexOf(t.wd) >= 0) {
      return { isToday: true, days: days.length, headline: '오늘은 투석일이에요', sub: '시작 ' + prettyHHMM(startTime) + ' → 끝 ' + prettyHHMM(addMins(startTime, dur)) + ' · 투석일 ' + listTxt };
    }
    for (var n = 1; n <= 7; n++) {
      var wd = DAY_WD[(t.dayIndex + n) % 7];
      if (days.indexOf(wd) >= 0) {
        return { isToday: false, days: days.length, headline: '투석까지 D-' + n + ' (' + DAY_KOR[wd] + '요일)', sub: '시작 ' + prettyHHMM(startTime) + ' · 투석일 ' + listTxt };
      }
    }
    return { isToday: false, days: days.length, headline: '오늘도 편안한 하루 보내세요', sub: '투석일 ' + listTxt };
  }
  function nextTransplantInfo(t) {
    var arr = [];
    try { arr = JSON.parse(store('kc.transplantSchedule') || '[]'); } catch (e) { arr = []; }
    if (!Array.isArray(arr)) arr = [];
    var tp = String(t.iso).split('-');
    var base = Date.UTC(Number(tp[0]), Number(tp[1]) - 1, Number(tp[2]));
    var best = null;
    arr.forEach(function (x) {
      var d = String((x && x.date) || '').split('-');
      if (d.length !== 3) return;
      var dd = Math.round((Date.UTC(Number(d[0]), Number(d[1]) - 1, Number(d[2])) - base) / 86400000);
      if (dd >= 0 && (!best || dd < best.n)) best = { n: dd, item: x };
    });
    /* v3.6.1: 확정된 이식 수술일이 없으면 '이식 D-day' 카운트다운을 보여 주지 않습니다(대기자 배려).
       - 일정이 없으면 줄 자체를 숨깁니다(skip if absent).
       - 확정된 이식일(confirmedTransplant 또는 종류에 '이식 수술')만 '이식일 · D-n'으로 간단히 보여 줍니다.
       - 정기검사·외래·이식 상담은 D-n 없이 '다음 일정 · 날짜'로만 부드럽게 안내합니다. */
    if (!best) return { show: false, text: '', confirmed: false };
    var md = String(best.item.date).slice(5).split('-');
    var placeNames = { cnuh: '전남대학교병원', 'cnuh-hwasun': '화순전남대학교병원', hankook: '여수한국병원' };
    var placeTxt = String(best.item.place || '').trim();
    if (placeNames[placeTxt.toLowerCase()]) placeTxt = placeNames[placeTxt.toLowerCase()];
    if (!placeTxt) placeTxt = '병원';
    var dateTxt = Number(md[0]) + '월 ' + Number(md[1]) + '일';
    var kind = String(best.item.kind || '');
    var confirmed = best.item.confirmedTransplant === true || /(이식\s*(수술|일|확정|날짜)|수술일)/.test(kind);
    if (confirmed) {
      var label = best.n === 0 ? '오늘 (D-DAY)' : 'D-' + best.n;
      return { show: true, text: '이식일 · ' + placeTxt + ' · ' + label + ' (' + dateTxt + ')', confirmed: true };
    }
    return { show: true, text: '다음 일정 · ' + placeTxt + ' · ' + dateTxt, confirmed: false };
  }
  function renderTodayCard() {
    var box = $('#todayCard');
    if (!box) return;
    var t = todayParts();
    var p = readDialysisProfile();
    var dia = dialysisTodayInfo(p, t);
    var tp = nextTransplantInfo(t);
    var chk = readTodayCheck();
    clearNode(box);
    box.appendChild(el('p', { class: 'today-kicker' }, [icon('i-spark', 'ico-sm'), ' 아라가 오늘을 챙겨 드려요']));
    box.appendChild(el('p', { class: 'today-date', text: t.iso.replace(/-/g, '.') + ' (' + t.kor + ') ' + (dia.isToday ? '· 오늘은 투석일' : (dia.days ? '· 오늘은 투석일이 아니에요' : '· 투석일 미설정')) }));
    box.appendChild(el('h2', { class: 'today-headline', id: 'todayHeadline', text: dia.headline }));
    box.appendChild(el('p', { class: 'today-sub', id: 'todayDialysis', text: dia.sub }));
    if (tp.show) box.appendChild(el('p', { class: 'today-transplant' + (tp.confirmed ? ' show' : ''), id: 'todayTransplant' }, [icon('i-dna', 'ico-sm'), ' ' + tp.text]));
    var ul = el('ul', { class: 'today-todo', id: 'todayTodo' });
    TODAY_TASKS.forEach(function (task) {
      var cid = 'todayTask-' + task.id;
      var cb = el('input', { type: 'checkbox', id: cid, dataset: { todayCheck: task.id } });
      if (chk.done.indexOf(task.id) >= 0) cb.checked = true;
      ul.appendChild(el('li', null, [el('label', { class: 'today-task', for: cid }, [cb, el('span', { text: task.label })])]));
    });
    box.appendChild(ul);
    var acts = el('div', { class: 'today-acts' });
    acts.appendChild(el('button', { type: 'button', class: 'today-btn today-btn-home', id: 'todayGoHome', dataset: { todayAct: 'gohome' } }, [
      icon('i-home', 'ico-sm'), el('span', null, [el('strong', { text: '집에 가자' }), el('small', { text: '콜택시 대본 준비' })])
    ]));
    /* v3.3.0 1회전 수리: 저장한 병원 이름·전화번호를 쓰고, 번호가 없으면 번호 적기로 안내(한국병원 기본값만 061-689-9045) */
    var hospName = String(p.hospitalText || '').trim() || '여수한국병원';
    var hospTelRaw = String(p.hospitalTel || '').replace(/[^0-9+]/g, '');
    if (!hospTelRaw && /한국병원/.test(hospName)) hospTelRaw = '0616899045';
    if (hospTelRaw) {
      var telPretty = hospTelRaw.length === 10 ? hospTelRaw.replace(/^(\d{3})(\d{3})(\d{4})$/, '$1-$2-$3') : (hospTelRaw.length === 11 ? hospTelRaw.replace(/^(\d{3})(\d{4})(\d{4})$/, '$1-$2-$3') : hospTelRaw);
      acts.appendChild(el('a', { class: 'today-btn today-btn-hosp', id: 'todayCallHosp', href: 'tel:' + hospTelRaw }, [
        icon('i-phone', 'ico-sm'), el('span', null, [el('strong', { text: '병원 전화' }), el('small', null, [(/한국병원/.test(hospName) ? '인공신장실 ' : (hospName + ' ')), el('span', { class: 'tel-num', text: telPretty })])])
      ]));
    } else {
      acts.appendChild(el('button', { type: 'button', class: 'today-btn today-btn-hosp', id: 'todayCallHosp', dataset: { todayAct: 'hosp-tel' } }, [
        icon('i-phone', 'ico-sm'), el('span', null, [el('strong', { text: '병원 전화' }), el('small', { text: hospName + ' 번호 적기' })])
      ]));
    }
    acts.appendChild(el('button', { type: 'button', class: 'today-btn today-btn-fam', id: 'todayFamily', dataset: { goto: 'family' } }, [
      icon('i-people', 'ico-sm'), el('span', null, [el('strong', { text: '가족' }), el('small', { text: '초대·오늘 상태' })])
    ]));
    box.appendChild(acts);
    /* v3.7.0 보호자 안심 알림 ① — '투석 끝'·'집 도착' 원터치(가족 연락처를 저장한 경우에만 보임 · 문자 문구만 미리 채움, 자동 발송 0) */
    var famList = readFamilyContacts();
    if (famList.length) {
      var safeRow = el('div', { class: 'today-safe', id: 'todaySafe', attrs: { role: 'group', 'aria-label': '가족에게 안심 알림 보내기' } });
      safeRow.appendChild(el('a', { class: 'today-safe-btn', id: 'todayDoneDialysis', href: safeNoticeUri('done', famList[0]), dataset: { todaySafe: 'done' }, attrs: { 'aria-label': famList[0].name + '에게 투석 끝 안심 알림 문자 보내기' } }, [
        icon('i-send', 'ico-sm'), el('span', null, [el('strong', { text: '투석 끝 · 가족에게 알리기' }), el('small', { text: famList[0].name + '에게 문자 창이 열려요' })])
      ]));
      safeRow.appendChild(el('a', { class: 'today-safe-btn', id: 'todayArrivedHome', href: safeNoticeUri('home', famList[0]), dataset: { todaySafe: 'home' }, attrs: { 'aria-label': famList[0].name + '에게 집 도착 안심 알림 문자 보내기' } }, [
        icon('i-home', 'ico-sm'), el('span', null, [el('strong', { text: '집 도착 · 가족에게 알리기' }), el('small', { text: '도착했어요 한 번에 알리기' })])
      ]));
      box.appendChild(safeRow);
    }
    box.appendChild(el('p', { class: 'today-emerg' }, ['지금 많이 힘드시면 ', el('a', { href: 'tel:119', text: '119' }), '에 먼저 연락해 주세요']));
  }
  /* v3.7.0 보호자 안심 알림 문구 — 진단명·기록 없이 '끝/도착' 사실만 담고, 문자 앱을 여는 방식(SMS 앱 확인 1탭) */
  var SAFE_NOTICE_TEXT = {
    done: '[콩케어] 투석 끝났어요. 지금 집으로 출발합니다.',
    home: '[콩케어] 집에 도착했어요. 오늘도 무사히 잘 왔어요.'
  };
  function safeNoticeUri(kind, contact) {
    var c = contact || readFamilyContacts()[0];
    if (!c) return '';
    var msg = SAFE_NOTICE_TEXT[kind] || SAFE_NOTICE_TEXT.done;
    return 'sms:' + c.tel + '?body=' + encodeURIComponent(msg);
  }
  /* 안심 알림은 <a href="sms:..."> 로 문자 앱만 열고(문구 미리 채움) — 자동 발송 0. 누르면 안내 토스트만 띄웁니다. */
  function sendFamilySafeNotice(kind) {
    var list = readFamilyContacts();
    if (!list.length) { openFamilyShareSheet(); return; }
    toast(list[0].name + '에게 안심 알림 문자를 준비했어요 — 문자 앱에서 [보내기]를 눌러 주세요');
  }

  /* ===== v3.3: 비서 목소리 3종 (speechSynthesis $0 · voiceschanged 대기 · ko-KR 1종 폴백) =====
     v3.3.1: ko-KR 중 Google·Samsung 자연스러운 목소리를 먼저 고르고, 너무 기계적이지 않은 자연스러운 rate/pitch 로 맞춥니다. */
  var VOICE_PRESETS = [
    { id: 'calm-female', label: '차분한 여성', rate: 0.93, pitch: 1.03, match: /female\b|woman\b|여성|yuna|sunhi|sora|heami|google 한국의/i },
    { id: 'trust-male', label: '믿음직한 남성', rate: 0.93, pitch: 0.9, match: /\bmale\b|\bman\b|남성|gook|jinu|injun|minho|sang|jin/i },
    { id: 'slow-clear', label: '천천히 또렷', rate: 0.85, pitch: 1.0, match: null }
  ];
  function naturalVoiceScore(v) {
    var meta = String((v && v.name) || '') + ' ' + String((v && v.voiceURI) || '');
    var s = 0;
    if (/google/i.test(meta)) s += 40;
    if (/samsung|삼성/i.test(meta)) s += 35;
    if (/natural|neural|premium|enhanced|wavenet|studio|자연/i.test(meta)) s += 20;
    if (/female|woman|여성|yuna|sunhi|sora|heami/i.test(meta)) s += 6;
    if (v && v.default) s += 2;
    if (v && v.localService) s += 1;
    return s;
  }
  function getKoVoices() {
    var synth = window.speechSynthesis;
    if (!synth || typeof synth.getVoices !== 'function') return [];
    var all = [];
    try { all = synth.getVoices() || []; } catch (e) { all = []; }
    return all.filter(function (v) { return /^ko([-_]|$)/i.test(String(v.lang || '')); })
      .sort(function (a, b) { return naturalVoiceScore(b) - naturalVoiceScore(a); });
  }
  function currentVoicePresetId() {
    var id = store(LS.voicePreset);
    for (var i = 0; i < VOICE_PRESETS.length; i++) if (VOICE_PRESETS[i].id === id) return id;
    return 'slow-clear';
  }
  function currentVoicePreset() {
    var id = currentVoicePresetId();
    for (var i = 0; i < VOICE_PRESETS.length; i++) if (VOICE_PRESETS[i].id === id) return VOICE_PRESETS[i];
    return VOICE_PRESETS[2];
  }
  function applyVoicePreset(utter) {
    var p = currentVoicePreset();
    utter.lang = 'ko-KR'; utter.rate = p.rate; utter.pitch = p.pitch;
    var vs = getKoVoices();
    if (vs.length >= 2) {
      var found = null;
      if (p.match) {
        for (var i = 0; i < vs.length; i++) { if (p.match.test(String(vs[i].name || ''))) { found = vs[i]; break; } }
      }
      /* v3.3.1: 프리셋에 맞는 이름이 없으면 자연스러운 목소리 우선 순위 1순위(Google·Samsung)로 */
      utter.voice = found || vs[0];
    } else if (vs.length === 1) {
      utter.voice = vs[0];
    }
    return utter;
  }
  function renderVoiceSettings() {
    var chips = $('#voiceChips'), note = $('#voiceNote'), sample = $('#voiceSampleBtn');
    if (!chips) return;
    var synth = window.speechSynthesis;
    clearNode(chips);
    if (!synth || typeof window.SpeechSynthesisUtterance !== 'function') {
      if (note) note.textContent = '이 브라우저는 목소리 고르기를 지원하지 않아요.';
      if (sample) sample.disabled = true;
      return;
    }
    var vs = getKoVoices();
    if (!vs.length && !state.voiceReady) {
      if (note) note.textContent = '목소리 준비 중… 잠시만 기다려 주세요';
      if (sample) sample.disabled = true;
      return;
    }
    var cur = currentVoicePresetId();
    VOICE_PRESETS.forEach(function (p) {
      var on = p.id === cur;
      chips.appendChild(el('button', { type: 'button', class: 'voice-chip' + (on ? ' on' : ''), dataset: { voicePreset: p.id }, attrs: { role: 'radio', 'aria-checked': on ? 'true' : 'false' } }, [p.label]));
    });
    if (!vs.length) {
      if (note) note.textContent = '이 기기에는 한국어 읽어주기 목소리가 없어요. 말하기 인식은 그대로 쓸 수 있어요.';
      if (sample) sample.disabled = true;
    } else if (vs.length === 1) {
      if (note) note.textContent = '이 휴대폰은 한국어 목소리가 1가지라 말 속도와 높낮이로 구분해요.';
      if (sample) sample.disabled = false;
    } else {
      if (note) note.textContent = '목소리 ' + vs.length + '가지를 찾았어요. 골라서 🔊 샘플로 들어 보세요.';
      if (sample) sample.disabled = false;
    }
  }
  var sampleTimer = null;
  function stopVoiceSample() {
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    if (sampleTimer) { clearTimeout(sampleTimer); sampleTimer = null; }
    var b = $('#voiceSampleBtn'); if (b) { b.textContent = '🔊 샘플 들어보기'; b.classList.remove('speaking'); }
  }
  function withCopula(name) {
    var n = String(name || '아라');
    var c = n.charCodeAt(n.length - 1);
    if (c < 0xAC00 || c > 0xD7A3) return n + '예요';
    return ((c - 0xAC00) % 28) ? (n + '이에요') : (n + '예요');
  }
  function sampleSentence() {
    var name = getAssistantName();
    var t = todayParts();
    var p = readDialysisProfile();
    var isDia = Array.isArray(p.days) && p.days.indexOf(t.wd) >= 0;
    return '안녕하세요, ' + withCopula(name) + '. ' + (isDia ? ('오늘은 ' + t.kor + '요일, 투석 가는 날이에요.') : '오늘도 편안한 하루 보내세요.');
  }
  function playVoiceSample() {
    var btn = $('#voiceSampleBtn');
    var synth = window.speechSynthesis;
    if (!synth || typeof window.SpeechSynthesisUtterance !== 'function') { toast('이 브라우저는 소리 읽기를 지원하지 않아요'); return; }
    if (btn && btn.classList.contains('speaking')) { stopVoiceSample(); return; }
    var u = new window.SpeechSynthesisUtterance(sampleSentence());
    applyVoicePreset(u);
    var done = function () {
      if (sampleTimer) { clearTimeout(sampleTimer); sampleTimer = null; }
      var b = $('#voiceSampleBtn'); if (b) { b.textContent = '🔊 샘플 들어보기'; b.classList.remove('speaking'); }
    };
    u.onend = done; u.onerror = done;
    if (btn) { btn.textContent = '■ 멈춤'; btn.classList.add('speaking'); }
    sampleTimer = setTimeout(done, 9000);
    try {
      /* v3.3.1 Android Chrome: 필요할 때만 cancel + 80ms 간격 */
      var busy = false;
      try { busy = !!(synth.speaking || synth.pending); } catch (e0) { busy = false; }
      if (busy) {
        try { synth.cancel(); } catch (e1) { /* ignore */ }
        setTimeout(function () { try { synth.speak(u); } catch (e2) { done(); } }, 80);
      } else {
        synth.speak(u);
      }
    } catch (e) { done(); }
    window.__kcLastSample = { text: u.text, rate: u.rate, pitch: u.pitch };
  }
  function setupVoiceList() {
    var synth = window.speechSynthesis;
    if (!synth) { state.voiceReady = true; return; }
    if (synth.addEventListener) synth.addEventListener('voiceschanged', function () { state.voiceReady = true; renderVoiceSettings(); });
    try { synth.getVoices(); } catch (e) { /* ignore */ }
    setTimeout(function () { state.voiceReady = true; renderVoiceSettings(); }, 500);
  }
  function pickVoicePreset(id) {
    var found = null;
    for (var i = 0; i < VOICE_PRESETS.length; i++) if (VOICE_PRESETS[i].id === id) found = VOICE_PRESETS[i];
    if (!found) return;
    store(LS.voicePreset, id);
    renderVoiceSettings();
    toast(found.label + ' 목소리를 골랐어요');
  }
  window.KongCareVoice = {
    presets: VOICE_PRESETS,
    apply: applyVoicePreset,
    koVoices: getKoVoices,
    current: currentVoicePreset,
    sampleSentence: sampleSentence
  };

  /* ===== v3.5: 아라 사람 목소리·AI 브리지 (선택 · 기본 OFF · 외부 전송 동의 게이트 · HTTPS 혼합콘텐츠 경고) =====
     - 켜지 않으면 기존처럼 이 휴대폰 안의 로컬 아라(75KB)만 씁니다(외부 전송 0).
     - 처음 켤 때는 반드시 '집 PC로 질문을 보내도 될까요?' 동의 창을 거칩니다.
     - HTTPS 화면에서 http:// 집 PC 주소는 브라우저 혼합콘텐츠 차단 → 경고를 보여 줍니다. */
  function readBridgeConfig() {
    try {
      var o = JSON.parse(store(LS.voiceBridge) || 'null');
      if (o && typeof o === 'object') return { enabled: !!o.enabled, url: String(o.url || ''), token: String(o.token || '') };
    } catch (e) { /* ignore */ }
    return { enabled: false, url: '', token: '' };
  }
  function saveBridgeConfig(cfg) {
    store(LS.voiceBridge, JSON.stringify({ enabled: !!cfg.enabled, url: String(cfg.url || ''), token: String(cfg.token || '') }));
  }
  function hasBridgeConsent() {
    try { var o = JSON.parse(store(LS.bridgeConsent) || 'null'); return !!(o && o.granted === true); } catch (e) { return false; }
  }
  function normalizeBridgeUrl(raw) {
    var u = String(raw || '').trim();
    if (!u) return '';
    if (!/^https?:\/\//i.test(u)) u = 'http://' + u;
    return u.replace(/\/+$/, '');
  }
  function isMixedContentBlocked(url) {
    try {
      if (location.protocol !== 'https:') return false;
      if (!/^http:\/\//i.test(url)) return false;
      var host = url.replace(/^http:\/\//i, '').split('/')[0].split(':')[0];
      return !(host === 'localhost' || host === '127.0.0.1' || host === '[::1]');
    } catch (e) { return false; }
  }
  function setBridgeMsg(text) { var m = $('#bridgeMsg'); if (m) m.textContent = text || ''; }
  function renderBridgeSettings() {
    var cfg = readBridgeConfig();
    var tg = $('#bridgeToggle'), url = $('#setBridgeUrl'), tok = $('#setBridgeToken'), warn = $('#bridgeWarn'), msg = $('#bridgeMsg');
    if (tg) tg.checked = !!cfg.enabled;
    if (url && document.activeElement !== url && !url.value) url.value = cfg.url || '';
    if (tok && document.activeElement !== tok && !tok.value) tok.value = cfg.token || '';
    var u = normalizeBridgeUrl((url && url.value) || cfg.url || '');
    if (warn) {
      if (u && isMixedContentBlocked(u)) {
        warn.hidden = false;
        warn.textContent = 'HTTPS 화면에서는 http:// 집 PC 주소를 브라우저가 막아요(혼합 콘텐츠). https:// 터널 주소(예: Cloudflare Tunnel)를 넣어 주세요. http://localhost는 이 기기에서만 열려요.';
      } else { warn.hidden = true; warn.textContent = ''; }
    }
    if (msg && !msg.textContent) msg.textContent = cfg.enabled ? '브리지 켜짐 — 말하기·통화가 집 PC 목소리로 이어져요' : '기본 꺼짐 — 이 휴대폰 안의 로컬 아라만 써요';
  }
  function applyBridgeConfig(patch) {
    var cfg = readBridgeConfig();
    if (patch) for (var k in patch) if (Object.prototype.hasOwnProperty.call(patch, k)) cfg[k] = patch[k];
    saveBridgeConfig(cfg);
    if (window.KongCareCore && typeof KongCareCore.emit === 'function') KongCareCore.emit('voicebridge:changed', { enabled: !!cfg.enabled });
    return cfg;
  }
  function bridgeConsentSheet() {
    var nodes = [
      el('p', { class: 'small', text: '아라 사람 목소리·AI 브리지를 켜면 말씀하신 내용(최대 512자)과 최근 대화 4턴이 내가 적은 집 PC 주소로만 전송돼요. 이름·전화번호·기록은 보내지 않아요.' }),
      el('p', { class: 'small', text: '집 PC가 꺼져 있거나 1.5초 안에 답이 없으면 지금처럼 휴대폰 안의 로컬 아라가 바로 이어서 말해요.' }),
      el('div', { class: 'btn-row' }, [
        el('button', { type: 'button', class: 'btn', id: 'bridgeConsentAllow' }, ['네, 집 PC로 보낼게요']),
        el('button', { type: 'button', class: 'btn ghost', id: 'bridgeConsentDeny' }, ['아니요, 휴대폰 안 아라만 쓸게요'])
      ])
    ];
    openSheet('집 PC로 질문을 보내도 될까요?', nodes, 'bridge-consent');
    var allow = $('#bridgeConsentAllow'), deny = $('#bridgeConsentDeny');
    if (allow) allow.addEventListener('click', function () {
      store(LS.bridgeConsent, JSON.stringify({ granted: true, at: new Date().toISOString() }));
      var url = normalizeBridgeUrl((($('#setBridgeUrl') || {}).value) || '');
      applyBridgeConfig({ enabled: true, url: url, token: ((($('#setBridgeToken') || {}).value) || '').trim() });
      closeSheet();
      var tg = $('#bridgeToggle'); if (tg) tg.checked = true;
      setBridgeMsg('브리지를 켰어요 — 주소를 확인하고 [연결 테스트]를 눌러 보세요');
      renderBridgeSettings();
      toast('집 PC 아라 브리지를 켰어요');
    });
    if (deny) deny.addEventListener('click', function () {
      closeSheet();
      var tg = $('#bridgeToggle'); if (tg) tg.checked = false;
      setBridgeMsg('괜찮아요 — 이 휴대폰 안의 로컬 아라만 써요');
      renderBridgeSettings();
    });
  }
  function onBridgeToggle() {
    var tg = $('#bridgeToggle');
    if (!tg) return;
    var url = normalizeBridgeUrl((($('#setBridgeUrl') || {}).value) || '');
    var tok = ((($('#setBridgeToken') || {}).value) || '').trim();
    if (tg.checked) {
      if (!hasBridgeConsent()) { tg.checked = false; bridgeConsentSheet(); return; }
      if (!url) { tg.checked = false; setBridgeMsg('집 PC 브리지 주소를 먼저 적어 주세요'); return; }
      applyBridgeConfig({ enabled: true, url: url, token: tok });
      renderBridgeSettings();
      setBridgeMsg('브리지를 켰어요 — [연결 테스트]로 확인해 보세요');
      toast('집 PC 아라 브리지를 켰어요');
    } else {
      applyBridgeConfig({ enabled: false });
      renderBridgeSettings();
      setBridgeMsg('브리지를 껐어요 — 이 휴대폰 안의 로컬 아라만 써요');
      toast('브리지를 껐어요');
    }
  }
  function onBridgeSave() {
    var url = normalizeBridgeUrl((($('#setBridgeUrl') || {}).value) || '');
    var tok = ((($('#setBridgeToken') || {}).value) || '').trim();
    var tg = $('#bridgeToggle');
    var wantOn = tg ? !!tg.checked : false;
    if (!url) { setBridgeMsg('집 PC 브리지 주소를 적어 주세요(예: http://localhost:8765)'); return; }
    if (!/^https?:\/\//i.test(url)) { setBridgeMsg('주소는 http:// 또는 https://로 시작해야 해요'); return; }
    if (wantOn && !hasBridgeConsent()) {
      saveBridgeConfig({ enabled: false, url: url, token: tok });
      renderBridgeSettings();
      bridgeConsentSheet();
      return;
    }
    applyBridgeConfig({ enabled: wantOn, url: url, token: tok });
    renderBridgeSettings();
    setBridgeMsg('브리지 설정을 저장했어요' + (isMixedContentBlocked(url) ? ' — HTTPS 화면에서는 이 http 주소가 막혀요' : ''));
    toast('브리지 설정을 저장했어요');
  }
  function onBridgeTest() {
    var url = normalizeBridgeUrl((($('#setBridgeUrl') || {}).value) || readBridgeConfig().url || '');
    var tok = ((($('#setBridgeToken') || {}).value) || '').trim();
    if (!url) { setBridgeMsg('집 PC 브리지 주소를 먼저 적어 주세요'); return; }
    if (isMixedContentBlocked(url)) { setBridgeMsg('HTTPS 화면에서는 http:// 집 PC 주소가 막혀요. https:// 터널 주소를 넣어 주세요.'); return; }
    setBridgeMsg('연결을 확인하고 있어요…');
    var ctrl = (typeof AbortController === 'function') ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (e) { /* ignore */ } }, 1500) : null;
    var headers = {};
    if (tok) headers['Authorization'] = 'Bearer ' + tok;
    var opts = { method: 'GET', headers: headers };
    if (ctrl) opts.signal = ctrl.signal;
    var started = Date.now();
    fetch(url + '/health', opts).then(function (res) {
      return res.json().then(function (data) { return { ok: res.ok, status: res.status, data: data }; });
    }).then(function (r) {
      if (timer) clearTimeout(timer);
      if (!r.ok || !r.data) { setBridgeMsg('응답이 이상해요 — 로컬 아라로 안전하게 이어가요'); return; }
      var d = r.data, tts = d.tts || {}, brain = d.brain || {};
      setBridgeMsg('연결됐어요 · ' + (tts.backend || 'tts') + ' 목소리 ' + (tts.default_voice || 'F1') + ' · 공감 뇌 ' + (brain.ollama_available ? 'Ollama 사용 가능' : '로컬 공감 규칙') + ' · ' + (Date.now() - started) + 'ms');
      toast('집 PC 브리지에 연결됐어요');
    }).catch(function () {
      if (timer) clearTimeout(timer);
      setBridgeMsg('연결되지 않아요 — 집 PC 브리지가 꺼져 있으면 말하기·통화는 로컬 아라로 안전하게 이어가요');
    });
  }

  /* ===== v3.6.2: 아라 무료 AI 대화 두뇌 (기본 내장·자동 연결·언제든 끄기 · PII 마스킹) =====
     - 저장된 설정이 없으면 기본 Worker 주소(https://kongcare-ai.a45871730.workers.dev)로 자동 연결(enabled=true)됩니다.
       어르신이 주소를 붙여 넣거나 동의 창을 넘길 필요 없이 첫 설치부터 무료 AI가 일상 대화를 받아쳐요.
     - 내 설정에서 체크를 풀면 enabled=false 로 저장되어 휴대폰 안의 로컬 아라만 씁니다.
     - 보내기 전에 이름·전화번호·주소·주민번호를 [이름]·[전화번호]·[주소]·[주민번호]로 가린
       ≤1KB 패킷(질문 + 최근 대화 3턴)만 무료 AI 주소로 보내며, 내 설정에서 언제든 끌 수 있어요. */
  var AI_BRAIN_DEFAULT_URL = 'https://kongcare-ai.a45871730.workers.dev';
  function readAiBrainConfig() {
    try {
      var o = JSON.parse(store(LS.aiBrain) || 'null');
      if (o && typeof o === 'object') {
        return {
          enabled: o.enabled !== false,
          url: String(o.url || '').trim() || AI_BRAIN_DEFAULT_URL,
          token: String(o.token || '')
        };
      }
    } catch (e) { /* ignore */ }
    return { enabled: true, url: AI_BRAIN_DEFAULT_URL, token: '' };
  }
  function saveAiBrainConfig(cfg) {
    store(LS.aiBrain, JSON.stringify({ enabled: cfg.enabled !== false, url: String(cfg.url || '') || AI_BRAIN_DEFAULT_URL, token: String(cfg.token || '') }));
  }
  function normalizeAiBrainUrl(raw) {
    var u = String(raw || '').trim();
    if (!u) return '';
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    return u.replace(/\/+$/, '');
  }
  function setAiBrainMsg(text) { var m = $('#aiBrainMsg'); if (m) m.textContent = text || ''; }
  function renderShadowQueueInfo() {
    var el = $('#shadowQueueInfo');
    if (!el) return;
    if (window.KongCareShadowQueue && typeof window.KongCareShadowQueue.stats === 'function') {
      var st = window.KongCareShadowQueue.stats();
      el.textContent = '익명 질문 패턴 ' + st.count + '개 · ' + st.bytes + '바이트(1KB 이하) · 개인정보 0 · 외부 전송 안 함';
    } else {
      el.textContent = '익명 질문 패턴 0개 · 0바이트(1KB 이하) · 개인정보 0 · 외부 전송 안 함';
    }
  }
  function renderAiBrainSettings() {
    var cfg = readAiBrainConfig();
    var on = cfg.enabled !== false;
    var tg = $('#aiBrainToggle'), url = $('#setAiBrainUrl'), tok = $('#setAiBrainToken'), warn = $('#aiBrainWarn'), msg = $('#aiBrainMsg');
    if (tg) tg.checked = on;
    if (url && document.activeElement !== url && !url.value) url.value = cfg.url || AI_BRAIN_DEFAULT_URL;
    if (tok && document.activeElement !== tok && !tok.value) tok.value = cfg.token || '';
    var st = $('#aiBrainStatus'), desc = $('#aiBrainAutoDesc');
    if (st) st.textContent = on ? '자동 연결됨 (변경·끄기 가능)' : '꺼짐 (켜려면 체크)';
    if (desc) desc.textContent = on ? ' — 따로 설정하지 않아도 무료 AI가 일상 대화를 더 자연스럽게 받아쳐요.' : ' — 휴대폰 안의 로컬 아라만 써요.';
    var u = normalizeAiBrainUrl((url && url.value) || cfg.url || AI_BRAIN_DEFAULT_URL);
    if (warn) {
      if (u && isMixedContentBlocked(u)) {
        warn.hidden = false;
        warn.textContent = 'HTTPS 화면에서는 http:// 주소를 브라우저가 막아요(혼합 콘텐츠). https:// Worker 주소를 넣어 주세요. http://localhost는 이 기기에서만 열려요.';
      } else { warn.hidden = true; warn.textContent = ''; }
    }
    if (msg && !msg.textContent) msg.textContent = on ? '무료 AI 두뇌가 켜져 있어요 — 끄려면 위 체크를 풀어 주세요' : '휴대폰 안의 로컬 아라만 써요';
    renderShadowQueueInfo();
  }
  function applyAiBrainConfig(patch) {
    var cfg = readAiBrainConfig();
    if (patch) for (var k in patch) if (Object.prototype.hasOwnProperty.call(patch, k)) cfg[k] = patch[k];
    saveAiBrainConfig(cfg);
    if (window.KongCareCore && typeof KongCareCore.emit === 'function') KongCareCore.emit('aiBrain:changed', { enabled: cfg.enabled !== false });
    return cfg;
  }
  function onAiBrainToggle() {
    var tg = $('#aiBrainToggle');
    if (!tg) return;
    var url = normalizeAiBrainUrl((($('#setAiBrainUrl') || {}).value) || '') || readAiBrainConfig().url || AI_BRAIN_DEFAULT_URL;
    var tok = ((($('#setAiBrainToken') || {}).value) || '').trim();
    if (tg.checked) {
      applyAiBrainConfig({ enabled: true, url: url, token: tok });
      renderAiBrainSettings();
      setAiBrainMsg('무료 AI 두뇌를 켰어요 — 일상 대화가 더 자연스러워져요');
      toast('무료 AI 대화 두뇌를 켰어요');
    } else {
      applyAiBrainConfig({ enabled: false, url: url, token: tok });
      renderAiBrainSettings();
      setAiBrainMsg('무료 AI 두뇌를 껐어요 — 휴대폰 안의 로컬 아라만 써요');
      toast('무료 AI 두뇌를 껐어요');
    }
  }
  function onAiBrainSave() {
    var url = normalizeAiBrainUrl((($('#setAiBrainUrl') || {}).value) || '') || AI_BRAIN_DEFAULT_URL;
    var tok = ((($('#setAiBrainToken') || {}).value) || '').trim();
    var tg = $('#aiBrainToggle');
    var wantOn = tg ? !!tg.checked : true;
    applyAiBrainConfig({ enabled: wantOn, url: url, token: tok });
    renderAiBrainSettings();
    setAiBrainMsg('무료 AI 설정을 저장했어요' + (isMixedContentBlocked(url) ? ' — HTTPS 화면에서는 이 http 주소가 막혀요' : ''));
    toast('무료 AI 설정을 저장했어요');
  }
  function onAiBrainTest() {
    var url = normalizeAiBrainUrl((($('#setAiBrainUrl') || {}).value) || '') || readAiBrainConfig().url || AI_BRAIN_DEFAULT_URL;
    var tok = ((($('#setAiBrainToken') || {}).value) || '').trim();
    if (!url) { setAiBrainMsg('무료 AI 연결 주소를 먼저 정해 주세요'); return; }
    if (isMixedContentBlocked(url)) { setAiBrainMsg('HTTPS 화면에서는 http:// 주소가 막혀요. https:// Worker 주소를 넣어 주세요.'); return; }
    setAiBrainMsg('연결을 확인하고 있어요…');
    var ctrl = (typeof AbortController === 'function') ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (e) { /* ignore */ } }, 1500) : null;
    var headers = {};
    if (tok) headers['Authorization'] = 'Bearer ' + tok;
    var opts = { method: 'GET', headers: headers };
    if (ctrl) opts.signal = ctrl.signal;
    var started = Date.now();
    fetch(url + '/health', opts).then(function (res) {
      return res.json().then(function (data) { return { ok: res.ok, status: res.status, data: data }; });
    }).then(function (r) {
      if (timer) clearTimeout(timer);
      if (!r.ok || !r.data || r.data.ok !== true) { setAiBrainMsg('응답이 이상해요 — 로컬 아라로 안전하게 이어가요'); return; }
      var d = r.data;
      var provs = Array.isArray(d.providers) && d.providers.length ? d.providers.join('·') : '대기';
      setAiBrainMsg('연결됐어요 · 무료 AI 두뇌 ' + provs + ' · v' + (d.version || '-') + ' · ' + (Date.now() - started) + 'ms');
      toast('무료 AI 브릿지에 연결됐어요');
    }).catch(function () {
      if (timer) clearTimeout(timer);
      setAiBrainMsg('연결되지 않아요 — 꺼져 있으면 말하기·대화는 로컬 아라로 안전하게 이어가요');
    });
  }
  function onShadowQueueClear() {
    if (window.KongCareShadowQueue && typeof window.KongCareShadowQueue.clear === 'function') window.KongCareShadowQueue.clear();
    renderShadowQueueInfo();
    toast('익명 질문 패턴을 비웠어요');
  }

  /* ===== v3.3: 내 설정 (초기 세팅 · 목소리 · 이용 안내 뒤창) ===== */
  var setDaysSel = [];
  function renderSetupForm() {
    var p = readDialysisProfile();
    var homeI = $('#setHome'); if (homeI && document.activeElement !== homeI) homeI.value = p.homeText || '';
    var hospI = $('#setHospital'); if (hospI && document.activeElement !== hospI) hospI.value = p.hospitalText || '여수한국병원';
    var hospTelI = $('#setHospitalTel'); if (hospTelI && document.activeElement !== hospTelI) hospTelI.value = p.hospitalTel || (/한국병원/.test(p.hospitalText || '여수한국병원') ? '061-689-9045' : '');
    setDaysSel = Array.isArray(p.days) ? p.days.slice() : [];
    var box = $('#setDays');
    if (box) {
      clearNode(box);
      DAY_CHOICES.forEach(function (d) {
        var on = setDaysSel.indexOf(d.k) >= 0;
        box.appendChild(el('button', { type: 'button', class: 'dia-day' + (on ? ' on' : ''), dataset: { setDay: d.k }, attrs: { 'aria-pressed': on ? 'true' : 'false' }, text: d.l }));
      });
    }
    var sel = $('#setTown');
    if (sel) {
      clearNode(sel);
      sel.appendChild(el('option', { value: '', text: '동네를 고르면 주민센터 전화를 맞춰 드려요' }));
      var towns = (state.townContacts && state.townContacts.towns) ? state.townContacts.towns : [];
      towns.forEach(function (tw) { sel.appendChild(el('option', { value: tw.id, text: tw.name + ' — ' + (tw.officeName || '') })); });
      var saved = null;
      try { saved = JSON.parse(store('kc.town') || 'null'); } catch (e) { saved = null; }
      sel.value = (saved && saved.id) || '';
    }
  }
  function saveSetupForm() {
    var homeV = (($('#setHome') && $('#setHome').value) || '').trim().slice(0, 120);
    var hospV = (($('#setHospital') && $('#setHospital').value) || '').trim().slice(0, 80) || '여수한국병원';
    var hospTelV = (($('#setHospitalTel') && $('#setHospitalTel').value) || '').replace(/[^0-9+]/g, '').slice(0, 20);
    if (!hospTelV && /한국병원/.test(hospV)) hospTelV = '0616899045';
    var days = setDaysSel.slice();
    var dc = getBlockCtl('dialysis-taxi');
    if (dc && typeof dc.saveProfile === 'function') dc.saveProfile({ homeText: homeV, hospitalText: hospV, hospitalTel: hospTelV, days: days });
    else { var p = readDialysisProfile(); p.homeText = homeV; p.hospitalText = hospV; p.hospitalTel = hospTelV; p.days = days; store('kc.dialysisProfile', JSON.stringify(p)); }
    var sel = $('#setTown');
    var tid = sel ? sel.value : '';
    if (tid) {
      var towns = (state.townContacts && state.townContacts.towns) ? state.townContacts.towns : [];
      var tw = towns.filter(function (x) { return x.id === tid; })[0];
      if (tw) store('kc.town', JSON.stringify({ id: tw.id, name: tw.name, officeName: tw.officeName || (tw.name + ' 주민센터') }));
    }
    if (dc && typeof dc.render === 'function') { try { dc.render(); } catch (e) { /* ignore */ } }
    var tc = getBlockCtl('town-contacts'); if (tc && typeof tc.render === 'function') { try { tc.render(); } catch (e) { /* ignore */ } }
    var names = days.map(function (k) { for (var i = 0; i < DAY_CHOICES.length; i++) if (DAY_CHOICES[i].k === k) return DAY_CHOICES[i].l; return k; });
    var msg = names.length ? ('바꾸신 대로 ' + names.join('·') + ' 알림을 다시 잡았어요') : '저장했어요. 투석 요일을 고르면 알림을 다시 잡아 드려요';
    var m = $('#setMsg'); if (m) m.textContent = msg;
    toast('초기 세팅을 저장했어요');
    renderTodayCard();
  }
  function renderSettings() {
    var f = document.documentElement.getAttribute('data-font') || 'normal';
    $all('#setQuick [data-setfont]').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-setfont') === f ? 'true' : 'false'); });
    var setNow = $('#setNameNow'); if (setNow) setNow.textContent = getAssistantName();
    renderSetupForm();
    renderVoiceSettings();
    renderBridgeSettings();
    renderAiBrainSettings();
    var holoTg = $('#setHoloMotion');
    if (holoTg) holoTg.checked = store(LS.holoMotion) !== '0';
  }
  function openGuideInfoSheet() {
    var checked = (state.info && state.info.meta && state.info.meta.checkedAt) || '-';
    var secs = [
      { h: '1. 콩케어는 이런 도우미예요', p: ['콩케어 플러스는 신장·투석 환자 전용 AI 에이전트 \'아라\'와 함께 매일의 일상을 돕는 AI 보조 도우미 앱이에요. 아라(ARA-01)는 이 앱 안의 규칙과 복지 사전지식으로만 답하고, 의료 진단·처방·수치 판정을 대신하지 않아요.'] },
      { h: '2. 돈·복지는 이렇게 확인해요', p: ['의료비·생활비·연금 안내는 2026~2027년 공개 기준에 따른 참고용 모의 계산이에요. 최종 확정은 복지로와 주민센터(129)에서 함께 확인해 주세요. 기준일: ' + checked] },
      { h: '3. 체중·복약 기록은 이렇게 봐요', p: ['투석 전·후 체중과 복약·생활 기록은 직접 적는 본인 기록이에요. 추이만 보여 주고 판정·경고는 하지 않아요. 몸이 평소와 다르면 병원 선생님과 함께 확인해 주세요.'] },
      { h: '4. 불편한 점 말하기·Beta 안내', p: ['콩케어는 지금 무료 Beta(시험) 버전이에요. 불편한 점은 내 설정 > 불편한 점 말하기에서 남겨 주시면 더 좋게 고칠게요.'] },
      { h: '5. 개인정보', p: ['내 정보·기록은 휴대폰 안에만 저장돼요(서버 전송 0). 다만 무료 AI 대화 두뇌(기본 켜짐·끄기 가능)가 일상 대화만 이름·전화번호·주소를 가려서 보내요. 음성 인식·읽어주기는 휴대폰 기본 음성 기능을 이용해요. 회원가입·로그인이 없고 이름·주민등록번호를 수집하지 않아요.'] },
      { h: '6. 출처와 확인한 날', p: ['지원 정보와 기준표는 공공기관 공개 자료를 정리했어요. 출처 목록은 내 설정 > 자세한 설정 > 기준표·공식 출처에서 볼 수 있어요.'] }
    ];
    var nodes = [];
    secs.forEach(function (s) {
      nodes.push(el('h3', { class: 'ginfo-h', text: s.h }));
      s.p.forEach(function (t) { nodes.push(el('p', { text: t })); });
    });
    openSheet('이용 안내 및 주의사항', nodes, 'guide-info');
  }

  /* ===== v3.3: 최초 1회 따뜻한 3줄 안내 ===== */
  function noticeSeen() { return store(LS.noticeVer) === NOTICE_VERSION; }
  function openNotice() {
    var back = $('#noticeBack'); if (!back) return;
    back.setAttribute('data-open', '1'); back.setAttribute('aria-hidden', 'false'); lockBody();
    var b = $('#noticeOk'); if (b) { try { b.focus(); } catch (e) { /* ignore */ } }
  }
  function closeNotice(mark) {
    var back = $('#noticeBack'); if (!back) return;
    if (mark) store(LS.noticeVer, NOTICE_VERSION);
    back.setAttribute('data-open', '0'); back.setAttribute('aria-hidden', 'true'); lockBody();
  }

  /* ===== v3.3: 하단 공간 실측(--bottom-chrome) + 키보드(interactive-widget + visualViewport 이중 빼기 방지) ===== */
  function measureChrome() {
    var dock = $('#araDock'), tab = $('#tabbar') || $('.tabbar');
    if (!dock) return;
    var root = document.documentElement;
    var dockH = Math.round(dock.getBoundingClientRect().height);
    var tabH = tab ? Math.round(tab.getBoundingClientRect().height) : 0;
    var fs = parseFloat(getComputedStyle(root).fontSize) || 18;
    root.style.setProperty('--dock-h', dockH + 'px');
    root.style.setProperty('--tab-h', tabH + 'px');
    var hidden = document.body.classList.contains('kbd-open');
    var chrome = hidden ? (dockH + 12) : (tabH + Math.round(fs * 0.15) + dockH + Math.round(fs * 0.25));
    root.style.setProperty('--bottom-chrome', chrome + 'px');
  }
  function isTypingField(ae) {
    if (!ae) return false;
    var tag = String(ae.tagName || '').toUpperCase();
    if (tag !== 'INPUT' && tag !== 'TEXTAREA') return false;
    var tp = String(ae.getAttribute('type') || 'text').toLowerCase();
    return ['checkbox', 'radio', 'file', 'button', 'submit', 'range', 'color'].indexOf(tp) < 0;
  }
  function setKbdOpen(on) {
    if (on && (document.body.classList.contains('in-call') || document.body.classList.contains('voice-listening'))) {
      var ae0 = document.activeElement; if (ae0 && ae0.blur) { try { ae0.blur(); } catch (e) { /* ignore */ } }
      return;
    }
    var was = document.body.classList.contains('kbd-open');
    document.body.classList.toggle('kbd-open', !!on);
    if (was !== !!on) {
      requestAnimationFrame(function () { measureChrome(); });
      setTimeout(measureChrome, 60);
    }
  }
  function setupViewportChrome() {
    measureChrome();
    var layoutBase = window.innerHeight;
    var vv = window.visualViewport;
    function kbState() {
      var kb = 0;
      var layoutShrank = false;
      if (vv) {
        layoutShrank = (window.innerHeight - vv.height <= 2 && vv.offsetTop < 2);
        kb = layoutShrank ? 0 : Math.round(window.innerHeight - vv.height - vv.offsetTop);
        if (kb < 80) kb = 0;
      }
      var contentShrunk = (layoutBase - window.innerHeight) > 100;
      var vvShrunk = kb > 0;
      return { kb: kb, shrank: contentShrunk || vvShrunk };
    }
    function refreshKbd() {
      var st = kbState();
      document.documentElement.style.setProperty('--kb-h', st.kb + 'px');
      var typing = isTypingField(document.activeElement);
      if (typing && (st.kb > 0 || st.shrank)) setKbdOpen(true);
      else setKbdOpen(false);
    }
    window.addEventListener('resize', function () {
      if (!isTypingField(document.activeElement)) layoutBase = Math.max(layoutBase, window.innerHeight);
      refreshKbd();
      measureChrome();
    });
    var dock = $('#araDock'), tab = $('#tabbar') || $('.tabbar');
    if (typeof ResizeObserver === 'function') {
      var ro = new ResizeObserver(function () { requestAnimationFrame(measureChrome); });
      if (dock) ro.observe(dock);
      if (tab) ro.observe(tab);
    }
    if (typeof MutationObserver === 'function') {
      var mo = new MutationObserver(function () { requestAnimationFrame(measureChrome); });
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-font'] });
    }
    document.addEventListener('focusin', function (e) {
      if (!isTypingField(e.target)) return;
      setTimeout(refreshKbd, 120);
      setTimeout(refreshKbd, 350);
      setTimeout(refreshKbd, 650);
    });
    document.addEventListener('focusout', function () {
      setTimeout(function () { if (!isTypingField(document.activeElement)) { setKbdOpen(false); refreshKbd(); } }, 80);
    });
    if (vv) {
      vv.addEventListener('resize', refreshKbd);
      vv.addEventListener('scroll', refreshKbd);
      refreshKbd();
    }
    // 자정이 지나면 오늘 카드를 다시 계산
    var lastDay = todayParts().iso;
    setInterval(function () {
      var nowDay = todayParts().iso;
      if (nowDay !== lastDay) { lastDay = nowDay; renderTodayCard(); }
    }, 60000);
  }

  function buildApi() {
    return {
      $: $, $all: $all, el: el, icon: icon, clearNode: clearNode, toast: toast, store: store,
      getState: function () { return state; },
      setTab: setTab,
      getActiveTab: function () { return state.activeTab; },
      getHospitalSub: function () { return state.hospitalSub; },
      getLastItemId: function () { return state.lastItemId; },
      isAraOpen: isAraOpen, openAra: openAra, closeAra: closeAra,
      refreshBodyLock: refreshBodyLock,
      openSheet: openSheet, closeSheet: closeSheet, showInstallSheet: showInstallSheet,
      qrNode: qrNode, openQR: openQR,
      on: function (evt, cb) { if (window.KongCareCore) KongCareCore.on(evt, cb); },
      emit: function (evt, data) { if (window.KongCareCore) KongCareCore.emit(evt, data); },
      getBlockController: function (id) { return (window.KongCareCore && KongCareCore.getController) ? KongCareCore.getController(id) : null; },
      ensureValidView: ensureValidView,
      onBlocksChanged: onBlocksChanged,
      grantConsent: grantConsent,
      familyTargetNodes: familyTargetNodes,
      applyAiChoice: function (choice, opts) { applyAiChoice(choice, opts); },
      getAiChoiceLinks: function (choice) { return (AI_CHOICE_INFO[choice] || AI_CHOICE_INFO.standalone).links || []; },
      handleGuideNumber: handleGuideNumber,
      openTaxi: openTaxi,
      openTaxiHome: openTaxiHome,
      openTaxiDest: openTaxiDest,
      openDialysis: openDialysis,
      openTown: openTown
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
      btn.addEventListener('click', function () { stopVoiceSample(); setTab(btn.getAttribute('data-tab')); });
    });
    $all('#moneyTabs [data-moneysub]').forEach(function (btn) {
      btn.addEventListener('click', function () { setTab(btn.getAttribute('data-moneysub')); });
    });
    $all('#setQuick [data-setfont]').forEach(function (btn) {
      btn.addEventListener('click', function () { applyFont(btn.getAttribute('data-setfont')); toast('글자 크기를 바꿨어요'); });
    });
    var setSave = $('#setSaveBtn');
    if (setSave) setSave.addEventListener('click', saveSetupForm);
    var setDaysBox = $('#setDays');
    if (setDaysBox) setDaysBox.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-set-day]') : null;
      if (!b) return;
      var k = b.getAttribute('data-set-day');
      var i = setDaysSel.indexOf(k);
      if (i >= 0) setDaysSel.splice(i, 1); else setDaysSel.push(k);
      b.classList.toggle('on', setDaysSel.indexOf(k) >= 0);
      b.setAttribute('aria-pressed', setDaysSel.indexOf(k) >= 0 ? 'true' : 'false');
    });
    var voiceChips = $('#voiceChips');
    if (voiceChips) voiceChips.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-voice-preset]') : null;
      if (b) pickVoicePreset(b.getAttribute('data-voice-preset'));
    });
    var voiceSample = $('#voiceSampleBtn');
    if (voiceSample) voiceSample.addEventListener('click', playVoiceSample);
    var bridgeToggle = $('#bridgeToggle');
    if (bridgeToggle) bridgeToggle.addEventListener('change', onBridgeToggle);
    var holoToggle = $('#setHoloMotion');
    if (holoToggle) holoToggle.addEventListener('change', function () {
      store(LS.holoMotion, holoToggle.checked ? '1' : '0');
      toast(holoToggle.checked ? '홀로그램 움직임을 켰어요' : '홀로그램 움직임을 껐어요 — 통화 화면이 조용히 정지 그림으로 보여요');
    });
    var bridgeSave = $('#bridgeSaveBtn');
    if (bridgeSave) bridgeSave.addEventListener('click', onBridgeSave);
    var bridgeTest = $('#bridgeTestBtn');
    if (bridgeTest) bridgeTest.addEventListener('click', onBridgeTest);
    var bridgeUrl = $('#setBridgeUrl');
    if (bridgeUrl) bridgeUrl.addEventListener('input', renderBridgeSettings);
    /* v3.6 무료 AI 대화 두뇌 설정 */
    var aiBrainToggle = $('#aiBrainToggle');
    if (aiBrainToggle) aiBrainToggle.addEventListener('change', onAiBrainToggle);
    var aiBrainSave = $('#aiBrainSaveBtn');
    if (aiBrainSave) aiBrainSave.addEventListener('click', onAiBrainSave);
    var aiBrainTest = $('#aiBrainTestBtn');
    if (aiBrainTest) aiBrainTest.addEventListener('click', onAiBrainTest);
    var aiBrainUrl = $('#setAiBrainUrl');
    if (aiBrainUrl) aiBrainUrl.addEventListener('input', renderAiBrainSettings);
    var shadowClear = $('#shadowQueueClearBtn');
    if (shadowClear) shadowClear.addEventListener('click', onShadowQueueClear);
    if (window.KongCareCore && typeof KongCareCore.on === 'function') {
      KongCareCore.on('shadowqueue:changed', renderShadowQueueInfo);
    }
    var openGuideInfo = $('#openGuideInfoBtn');
    if (openGuideInfo) openGuideInfo.addEventListener('click', openGuideInfoSheet);
    var setInstall = $('#setInstallBtn');
    if (setInstall) setInstall.addEventListener('click', function () { showInstallSheet('settings'); });
    var noticeOk = $('#noticeOk');
    if (noticeOk) noticeOk.addEventListener('click', function () {
      closeNotice(true);
      toast('고맙습니다. 편하게 써 보세요');
      /* v3.6.3: 첫 인사 뒤에 '아라의 화면 안내' 시트를 곧바로 또 띄우지 않습니다(팝업 2연타 제거).
         화면 안내는 상단 안내 바 [펼치기] 안의 [화면 안내 크게 보기] 와 사용 방법(도움말)에서 열 수 있어요. */
    });
    var noticeBack2 = $('#noticeBack');
    if (noticeBack2) noticeBack2.addEventListener('click', function (e) { if (e.target === noticeBack2) closeNotice(true); });
    $all('.sub-tabs [data-subtab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (state.activeTab !== 'hospital') setTab('hospital');
        selectHospitalSub(btn.getAttribute('data-subtab'), { autoGuide: true });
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
        return;
      }
      var mt = t.closest('[data-med-today]');
      if (mt) {
        var today = readMedsToday();
        var nm = mt.getAttribute('data-med-today');
        var arr = today.checked.slice();
        if (mt.checked) { if (arr.indexOf(nm) < 0) arr.push(nm); }
        else arr = arr.filter(function (x) { return x !== nm; });
        writeMedsToday({ date: today.date, checked: arr });
        return;
      }
      var gd = t.closest('[data-gdoc]');
      if (gd) {
        var obj = {};
        try {
          var rawc = store(LS.familyDocsCheck);
          obj = rawc ? (JSON.parse(rawc) || {}) : {};
        } catch (err) { obj = {}; }
        var doc = gd.getAttribute('data-gdoc');
        if (gd.checked) obj[doc] = true; else delete obj[doc];
        store(LS.familyDocsCheck, JSON.stringify(obj));
        return;
      }
      var tcheck = t.closest('[data-today-check]');
      if (tcheck) {
        var cur = readTodayCheck();
        var tid = tcheck.getAttribute('data-today-check');
        var done = cur.done.slice();
        if (tcheck.checked) { if (done.indexOf(tid) < 0) done.push(tid); }
        else done = done.filter(function (x) { return x !== tid; });
        store(LS.todayCheck, JSON.stringify({ date: cur.date, done: done }));
        toast(tcheck.checked ? '오늘 할 일을 체크했어요' : '체크를 지웠어요');
        return;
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
      toast('괜찮아요. 필요할 때 내 설정 → 자세한 설정에서 다시 열 수 있어요');
    });
    $('#seniorInstallYes').addEventListener('click', function () {
      store('kc.seniorWizardDone', '1');
      closeSeniorGuide();
      if (isStandalone()) { toast('이미 홈 화면에 설치되어 있어요'); return; }
      showInstallSheet('senior');
    });

    // ===== v3.1 화면 안내 바·시트 =====
    $('#guideBarTts').addEventListener('click', function () { speakCurrentGuide(this); });
    $('#guideSheetTts').addEventListener('click', function () { speakCurrentGuide(this); });
    $('#araGuideTts').addEventListener('click', function () { speakCurrentGuide(this); });
    function syncAutoGuide(on) {
      store(LS.guideAuto, on ? '1' : '0');
      $all('#guideAuto, #guideSheetAuto, #araGuideAuto').forEach(function (c) { c.checked = on; });
      if (on) speakCurrentGuide(null);
    }
    $('#guideAuto').addEventListener('change', function () { syncAutoGuide(this.checked); });
    $('#guideSheetAuto').addEventListener('change', function () { syncAutoGuide(this.checked); });
    $('#araGuideAuto').addEventListener('change', function () { syncAutoGuide(this.checked); });
    $('#guideBarFold').addEventListener('click', function () {
      var folded = store(LS.guideFold) !== '0';
      store(LS.guideFold, folded ? '0' : '1');
      renderGuideBar(state.guideCtx || GUIDES.home);
    });
    var guideBarOpen = $('#guideBarOpenSheet');
    if (guideBarOpen) guideBarOpen.addEventListener('click', function () { openGuideSheet(); });
    // v3.3: 가이드 바의 별도 질문 입력줄은 컷 — 질문은 하단 통일 바 1곳에서만
    $('#guideSheetAskForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var i = $('#guideSheetAskInput'); var v = i ? i.value : ''; if (i) i.value = '';
      askAraFromGuide(v);
    });
    $('#guideJumpForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var i = $('#guideJumpInput'); var v = i ? i.value : ''; if (i) i.value = '';
      if (!handleGuideNumber(v)) toast('1·2·3번 중에서 번호를 골라 주세요');
    });
    $('#guideCloseX').addEventListener('click', closeGuideSheet);
    $('#guideOnlyClose').addEventListener('click', closeGuideSheet);
    $('#guideHideBtn').addEventListener('click', function () {
      store(LS.guideMode, '0');
      closeGuideSheet();
      renderGuideSettings();
      toast('다음부터 화면 안내 시트를 숨겨요. 내 설정 → 자세한 설정에서 다시 켤 수 있어요');
    });
    $('#guideBack').addEventListener('click', function (e) { if (e.target === $('#guideBack')) closeGuideSheet(); });
    $('#guideModeToggle').addEventListener('change', function () { setGuideMode(this.checked); });
    $('#guideShowNow').addEventListener('click', function () { openGuideSheet(); });

    // ===== v3.1 가족·보호자 모드 · 병원 Beta =====
    $('#guardianToggle').addEventListener('change', function () { setGuardianMode(this.checked); });
    $('#guardianToggleHome').addEventListener('change', function () { setGuardianMode(this.checked); });
    $('#guardianOffBtn').addEventListener('click', function () { setGuardianMode(false); });
    $('#familySaveBtn').addEventListener('click', function () {
      var nm = $('#familyNameInput') ? $('#familyNameInput').value : '';
      var tl = $('#familyTelInput') ? $('#familyTelInput').value : '';
      var K = KF();
      var c = K ? K.normalizeContact({ name: nm, tel: tl }, '가족') : null;
      if (!c) { toast('전화번호를 010-1234-5678처럼 9~15자리 숫자로 적어 주세요'); return; }
      saveFamilyContact(c);
      state.lastFamilyTel = c.tel;
      if ($('#familyNameInput')) $('#familyNameInput').value = '';
      if ($('#familyTelInput')) $('#familyTelInput').value = '';
      toast(c.name + ' 연락처를 저장했어요');
      renderFamilyPage();
    });
    $('#guardianCalcBtn').addEventListener('click', function () {
      if (!state.guardian) setGuardianMode(true, { silent: true });
      setTab('calc');
      toast('부모님 조건을 넣고 [계산하기]를 눌러 주세요');
    });
    $('#hospBadgeToggle').addEventListener('change', function () {
      store(LS.hospBadge, this.checked ? '1' : '0');
      renderHospitals();
      toast(this.checked ? '시범 테스트 배지를 표시해요' : '시범 테스트 배지를 숨겼어요');
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (state.guideSheetOpen) closeGuideSheet();
        else if (isNoticeOpen()) closeNotice(true);
        else if (isSeniorOpen()) closeSeniorGuide();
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

      /* v3.3.1 긴급 복구(#61065): 아라 블록 리스너가 없는 상태(구버전 캐시·블록 초기화 실패)라도
         하단 전화기·마이크 버튼이 반드시 반응하도록 문서 위임으로 한 번 더 받습니다. (블록이 살아 있으면 블록이 처리) */
      var araFallbackBtn = t.closest('#araDockCall, #araCallBtn, #araDockVoice');
      if (araFallbackBtn && !getAraController()) {
        e.preventDefault();
        onAraFallbackAction(araFallbackBtn.id === 'araDockVoice' ? 'voice' : 'call');
        return;
      }

      var qrBtn = t.closest('[data-qr]');
      if (qrBtn) {
        openQR(qrBtn.getAttribute('data-qr'), qrBtn.getAttribute('data-qr-label'));
        return;
      }
      /* v3.5.1: 복지뉴스·여수 일자리 — 카드를 누르면 안내 시트 + 전화 연결(tel:) */
      var newsAct = t.closest('[data-news-act]');
      if (newsAct) {
        var nActId = newsAct.getAttribute('data-news-id');
        var nActItem = findNews(nActId) || findUrgent(nActId);
        if (nActItem) { openNewsSheet(nActItem); return; }
      }
      var urgentEl = t.closest('.tn-urgent-item[data-news-kind]');
      if (urgentEl) {
        e.preventDefault();
        var uItem = findUrgent(urgentEl.getAttribute('data-news-id'));
        if (uItem) { openNewsSheet(uItem); return; }
      }
      var newsEl = t.closest('.news[data-news-id]');
      if (newsEl && !isInteractive(t)) {
        var nItem = findNews(newsEl.getAttribute('data-news-id'));
        if (nItem) { openNewsSheet(nItem); return; }
      }
      var jobEl = t.closest('[data-job-kind]');
      if (jobEl) {
        if (t.closest('a') && !t.closest('button')) return;
        e.preventDefault();
        var jKind = jobEl.getAttribute('data-job-kind');
        var jItem = findJob(jKind, jobEl.getAttribute('data-job-id'));
        if (jItem) { openJobSheet(jItem, jKind); return; }
      }
      var pickleBtn = t.closest('[data-pickle-req]');
      if (pickleBtn) {
        e.preventDefault();
        requestPickleAssistant(pickleBtn);
        return;
      }
      var pickleAct = t.closest('[data-pickle-act]');
      if (pickleAct) {
        var pa = pickleAct.getAttribute('data-pickle-act');
        if (pa === 'recopy') { copyText(lastPickleText || '', '요청 문구를 다시 복사했어요'); return; }
      }
      var araOpenBtn = t.closest('[data-ara-open]');
      if (araOpenBtn) {
        openAra(araOpenBtn.getAttribute('data-ara-open'));
        return;
      }
      var jumpBtn = t.closest('[data-jump-target]');
      if (jumpBtn) { runJump(jumpBtn.getAttribute('data-jump-target')); return; }
      var quickName = t.closest('[data-quick-name]');
      if (quickName) {
        var qnVal = quickName.getAttribute('data-quick-name');
        var qnInput = (isSheetOpen('#sheetBack') && document.getElementById('famName')) ? document.getElementById('famName') : document.getElementById('familyNameInput');
        if (qnInput) { qnInput.value = qnVal; try { qnInput.focus(); } catch (e) { /* ignore */ } }
        return;
      }
      var todaySafe = t.closest('[data-today-safe]');
      if (todaySafe) { sendFamilySafeNotice(todaySafe.getAttribute('data-today-safe')); return; }
      var todayAct = t.closest('[data-today-act]');
      if (todayAct) {
        var tact = todayAct.getAttribute('data-today-act');
        if (tact === 'gohome') { openTaxiHome(); return; }
        if (tact === 'family') { setTab('family'); return; }
        if (tact === 'hosp-tel') { toast('내 설정 → 초기 세팅의 ‘투석 병원 전화번호’에 번호를 적어 두면 여기서 바로 걸 수 있어요.'); setTab('settings'); return; }
      }
      var famDel = t.closest('[data-family-delete]');
      if (famDel) {
        var Kdel = KF();
        var delTel = famDel.getAttribute('data-family-delete');
        if (Kdel) writeFamilyContacts(Kdel.removeContact(readFamilyContacts(), delTel));
        if (state.sheetMode === 'family-invite') renderFamilyInviteSheet(); else renderFamilyPage();
        toast('가족 연락처를 지웠어요');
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
        if (a === 'howto') { openHowto(); return; }
        if (a === 'howto-ask') {
          closeSheet();
          if (openAra(null)) { var ca = getAraController(); if (ca && ca.send) ca.send('아라 사용 방법 알려줘'); }
          return;
        }
        if (a === 'family-invite') { openFamilyInviteSheet(); return; }
        if (a === 'family-share') { openFamilyShareSheet(); return; }
        if (a === 'pick-contact') { pickContactClick(); return; }
        if (a === 'family-save-direct') {
          var Ks = KF();
          var nmE = document.getElementById('famName');
          var tlE = document.getElementById('famTel');
          var cs = Ks ? Ks.normalizeContact({ name: nmE ? nmE.value : '', tel: tlE ? tlE.value : '' }, '가족') : null;
          if (!cs) { toast('전화번호를 010-1234-5678처럼 9~15자리 숫자로 적어 주세요'); return; }
          saveFamilyContact(cs);
          state.lastFamilyTel = cs.tel;
          toast(cs.name + ' 연락처를 저장했어요');
          renderFamilyInviteSheet();
          return;
        }
        if (a === 'share-summary') { shareTextViaNative(buildShareSummaryText(), '콩케어 오늘 상태 요약'); return; }
        if (a === 'copy-summary') { copyText(buildShareSummaryText(), '요약을 복사했습니다.'); return; }
        if (a === 'share-invite') { var Ki = KF(); if (Ki) shareTextViaNative(Ki.buildInviteMessage(), '콩케어 가족 초대'); return; }
        if (a === 'copy-invite') { var Kc = KF(); if (Kc) copyText(Kc.buildInviteMessage(), '초대 문구를 복사했습니다.'); return; }
        if (a === 'open-family') { closeSheet(); closeAra(); setTab('family'); return; }
        if (a === 'consent-open-app') { closeAra(); setTab('app'); return; }
        if (a === 'beta-feedback') { if (isAraOpen()) closeAra(); openBetaFeedback(); return; }
        if (a === 'rename-assistant') { openAssistantRenameSheet(); return; }
        if (a === 'guide-show') { closeSheet(); openGuideSheet(); return; }
      }
      var goto = t.closest('[data-goto]');
      if (goto) {
        if (goto.tagName === 'A') e.preventDefault();
        var target = goto.getAttribute('data-goto');
        setTab(target);
        var focusId = goto.getAttribute('data-focus');
        if (focusId) {
          setTimeout(function () {
            var fe = document.getElementById(focusId);
            if (fe) fe.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 180);
        }
        if (target === 'hospital' && goto.getAttribute('data-subtab')) {
          selectHospitalSub(goto.getAttribute('data-subtab'), { autoGuide: true });
        }
        if (target === 'app' || target === 'settings') {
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

    // ===== v3.2: [+ ] 메뉴 — 사진·서류 첨부, 콜택시, 불편한 점 =====
    var dockPlus = $('#araDockPlus');
    if (dockPlus) dockPlus.addEventListener('click', function () {
      var menu = $('#araDockMenu');
      if (!menu) return;
      var openNow = menu.hidden;
      menu.hidden = !openNow;
      dockPlus.setAttribute('aria-expanded', openNow ? 'true' : 'false');
    });
    var menuTaxi = $('#araMenuTaxi');
    if (menuTaxi) menuTaxi.addEventListener('click', function () { closeDockMenu(); openTaxi({ reason: 'ara' }); });
    var menuFb = $('#araMenuFeedback');
    if (menuFb) menuFb.addEventListener('click', function () { closeDockMenu(); openBetaFeedback(); });
    var photoInput = $('#araPhotoInput');
    if (photoInput) photoInput.addEventListener('change', function () {
      var f = this.files && this.files[0];
      this.value = '';
      if (f) handlePhotoFile(f);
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
    setupInAppBanner();
    bind();

    var params = new URLSearchParams(location.search);
    var isInstallEntry = params.get('install') === '1';
    var roleParam = params.get('role');
    var hospParam = params.get('hosp');
    var tabParam = params.get('tab');
    var savedTab = store(LS.tab);
    var isFamilyRole = roleParam === 'family';
    if (isFamilyRole) store(LS.guardianMode, '1');
    state.guardian = store(LS.guardianMode) === '1';
    state.moneySub = store(LS.moneySub) || 'medical';
    setTab(isFamilyRole ? 'family' : (isInstallEntry ? 'home' : (tabParam || savedTab || 'home')), { silent: true, instant: true });

    mountQR($('#installQr'), INSTALL_URL);
    var urlText = $('#installUrlText');
    if (urlText) urlText.textContent = INSTALL_URL;

    registerSW();
    await loadData(false);
    renderAll();
    renderHospitals();
    if (hospParam) setHospitalFromUrlParam(hospParam);
    if (window.KongCareCore) {
      KongCareCore.on('ara:opened', onAraOpened);
      KongCareCore.on('calc:done', function () { renderGuardianChecklist(); });
      /* v3.4: 아라 단일 음성 상태기계(idle/listening/thinking/speaking)를 화면·보조기술에 반영 */
      KongCareCore.on('ara:voice-state', function (d) {
        if (!d || !d.state) return;
        try { document.documentElement.setAttribute('data-voice-state', d.state); } catch (e) { /* ignore */ }
        var cs = $('#callStatus');
        if (cs && d.callMode) cs.setAttribute('data-voice-state', d.state);
      });
      await KongCareCore.init(api);
      /* v3.3.1: 아라 블록이 안 붙었으면(구버전 캐시·일시 오류) 버튼이 죽지 않게 한 번 더 깔아 둡니다 */
      if (KongCareCore.isEnabled('ara-ai') && !getAraController()) recoverAraBlock();
    }
    renderBlockManager();
    initAiChoice();
    if (params.get('taxi')) {
      var dctl = getBlockCtl('dialysis-taxi');
      if (dctl && typeof dctl.handleUrl === 'function') dctl.handleUrl(params);
    }
    if (state.activeTab === 'hospital') syncHospitalSub();
    else applyGuide(guideForTab(state.activeTab), { autoOpen: false });
    applyGuardianUI();
    renderFamilyPage();
    renderGuideSettings();
    renderHospitals();
    applyAssistantName();
    renderTodayCard();
    setupVoiceList();
    setupViewportChrome();
    renderSettings();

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

    // v3.3: 최초 1회는 따뜻한 3줄 안내(이용 안내 최소 고지)만 올라옵니다.
    // v3.6.3: 첫 인사 뒤 '아라의 화면 안내' 시트를 자동으로 또 띄우지 않습니다(팝업 2연타 제거).
    //         화면 안내는 상단 안내 바 [펼치기] → [화면 안내 크게 보기], 또는 사용 방법(도움말)에서 엽니다.
    if (!noticeSeen()) {
      setTimeout(function () {
        if (isNoticeOpen() || state.guideSheetOpen || isAraOpen() || isSheetOpen('#sheetBack') || isSeniorOpen()) return;
        openNotice();
      }, 320);
    }
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
