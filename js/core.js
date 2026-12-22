/* CareBlock — 콩케어 플러스(KongCare+)의 확장형 레고 블록 레지스트리 & 로더
 * - 콩케어는 고정 앱이 아니라 코어 + 교체·조립 가능한 블록(JSON/JS) 구조입니다.
 * - blocks/manifest.json 목록을 읽어 각 블록 스크립트를 불러오고, 기기에 저장된 on/off 설정에 따라 초기화합니다.
 * - 블록은 window.KongCareCore.define({ id, init(api) }) 로 등록하고, init 결과(컨트롤러)로 서로 느슨하게 통신합니다.
 * - 네트워크는 같은 출처의 blocks/manifest.json(캐시 폴백)만 읽습니다. 외부 전송 없음.
 */
(function (root) {
  'use strict';

  var MANIFEST_URL = 'blocks/manifest.json';
  var LS_MANIFEST = 'kc.blocksManifest';
  var LS_STATE = 'kc.blocks';

  var defs = {};
  var controllers = {};
  var enabled = {};
  var manifest = null;
  var apiRef = null;
  var listeners = {};

  function safeWarn(msg) {
    if (root.console && root.console.warn) root.console.warn('[KongCareCore] ' + msg);
  }
  function lsGet(key) {
    try { return root.localStorage.getItem(key); } catch (e) { return null; }
  }
  function lsSet(key, value) {
    try { root.localStorage.setItem(key, value); return true; } catch (e) { return false; }
  }
  function define(def) {
    if (!def || !def.id) { safeWarn('define: id 없는 블록'); return; }
    defs[def.id] = def;
  }
  function on(evt, cb) {
    if (typeof cb !== 'function') return;
    (listeners[evt] = listeners[evt] || []).push(cb);
  }
  function emit(evt, data) {
    (listeners[evt] || []).forEach(function (cb) {
      try { cb(data); } catch (e) { safeWarn('listener ' + evt + ': ' + (e && e.message ? e.message : e)); }
    });
  }
  function loadScript(src) {
    return new Promise(function (resolve) {
      if (!src) { resolve(false); return; }
      if (document.querySelector('script[data-block-src="' + src + '"]')) { resolve(true); return; }
      var s = document.createElement('script');
      s.src = src;
      s.async = false;
      s.setAttribute('data-block-src', src);
      s.onload = function () { resolve(true); };
      s.onerror = function () {
        safeWarn('블록 스크립트를 불러오지 못했습니다: ' + src);
        /* v3.3.1: 실패한 script 태그를 남기면 재시도(loadScript/recoverAraBlock)가 이미 있는 것으로 오인 → 제거 */
        try { if (s.parentNode) s.parentNode.removeChild(s); } catch (e) { /* ignore */ }
        resolve(false);
      };
      document.head.appendChild(s);
    });
  }
  /* v3.3.1: manifest 요청이 멈춰 앱 전체(아라 블록 초기화)가 영영 멈추지 않도록 2.5초 타임아웃 + 기본 목록 폴백 */
  var FALLBACK_MANIFEST = {
    schemaVersion: '1.0.0',
    core: { name: 'CareBlock', version: '3.6.3' },
    blocks: [
      { id: 'welfare-calc', entry: 'blocks/welfare-calc/block.js', enabledByDefault: true },
      { id: 'ara-ai', entry: 'blocks/ara-ai/block.js', enabledByDefault: true },
      { id: 'hospital-link', entry: 'blocks/hospital-link/block.js', enabledByDefault: true },
      { id: 'medication', entry: 'blocks/medication/block.js', enabledByDefault: true },
      { id: 'lifestyle-trends', entry: 'blocks/lifestyle-trends/block.js', enabledByDefault: true },
      { id: 'taxi-link', entry: 'blocks/taxi-link/block.js', enabledByDefault: true },
      { id: 'dialysis-taxi', entry: 'blocks/dialysis-taxi/block.js', enabledByDefault: true },
      { id: 'transplant-schedule', entry: 'blocks/transplant-schedule/block.js', enabledByDefault: true },
      { id: 'town-contacts', entry: 'blocks/town-contacts/block.js', enabledByDefault: true }
    ]
  };
  async function fetchManifest() {
    try {
      var ctrl = (typeof AbortController === 'function') ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (e) { /* ignore */ } }, 2500) : null;
      var opts = { cache: 'no-store' };
      if (ctrl) opts.signal = ctrl.signal;
      var res = await root.fetch(MANIFEST_URL, opts);
      if (timer) clearTimeout(timer);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var data = await res.json();
      lsSet(LS_MANIFEST, JSON.stringify(data));
      return data;
    } catch (e) {
      var raw = lsGet(LS_MANIFEST);
      if (raw) { try { return JSON.parse(raw); } catch (err) { /* ignore */ } }
      return FALLBACK_MANIFEST;
    }
  }
  function readSavedState() {
    var raw = lsGet(LS_STATE);
    if (!raw) return {};
    try {
      var obj = JSON.parse(raw);
      return (obj && typeof obj === 'object') ? obj : {};
    } catch (e) { return {}; }
  }
  function saveState() {
    var out = {};
    Object.keys(enabled).forEach(function (id) { out[id] = !!enabled[id]; });
    lsSet(LS_STATE, JSON.stringify(out));
  }
  function initBlock(id) {
    if (controllers[id]) return controllers[id];
    var def = defs[id];
    if (!def || typeof def.init !== 'function') return null;
    try {
      var c = def.init(apiRef) || {};
      controllers[id] = c;
      return c;
    } catch (e) {
      safeWarn('블록 초기화 실패 ' + id + ': ' + (e && e.message ? e.message : e));
      return null;
    }
  }
  function applyAll() {
    if (!manifest || !document.body) return;
    (manifest.blocks || []).forEach(function (b) {
      document.body.setAttribute('data-block-' + b.id, enabled[b.id] ? 'on' : 'off');
    });
    if (apiRef && typeof apiRef.onBlocksChanged === 'function') apiRef.onBlocksChanged();
    if (apiRef && typeof apiRef.ensureValidView === 'function') apiRef.ensureValidView();
  }
  async function init(api) {
    apiRef = api;
    manifest = await fetchManifest();
    if (!manifest || !Array.isArray(manifest.blocks)) {
      manifest = { schemaVersion: '1.0.0', core: { name: '콩케어 코어', version: '3.0.0' }, blocks: [] };
      applyAll();
      return manifest;
    }
    await Promise.all(manifest.blocks.map(function (b) {
      return b.entry ? loadScript(b.entry) : Promise.resolve(false);
    }));
    var saved = readSavedState();
    manifest.blocks.forEach(function (b) {
      if (typeof saved[b.id] === 'boolean') enabled[b.id] = saved[b.id];
      else enabled[b.id] = b.enabledByDefault !== false;
    });
    manifest.blocks.forEach(function (b) {
      if (enabled[b.id]) initBlock(b.id);
    });
    applyAll();
    return manifest;
  }
  function setEnabled(id, turnOn, api) {
    if (api) apiRef = api;
    if (!manifest || !(manifest.blocks || []).some(function (b) { return b.id === id; })) return false;
    enabled[id] = !!turnOn;
    saveState();
    if (enabled[id]) initBlock(id);
    else if (controllers[id] && typeof controllers[id].disable === 'function') {
      try { controllers[id].disable(); } catch (e) { safeWarn('블록 끄기 실패 ' + id); }
    }
    applyAll();
    emit('blocks:changed', { id: id, enabled: enabled[id] });
    return enabled[id];
  }
  function isEnabled(id) { return !!enabled[id]; }
  function getController(id) { return controllers[id] || null; }
  function getManifest() { return manifest; }
  function getBlocks() {
    if (!manifest) return [];
    return (manifest.blocks || []).map(function (b) {
      return Object.assign({}, b, { enabled: !!enabled[b.id] });
    });
  }
  function isRegistered(id) { return !!defs[id]; }
  function resetAll() {
    // 시험·복구용: 저장 상태만 비움
    lsSet(LS_STATE, '{}');
  }

  root.KongCareCore = {
    define: define,
    init: init,
    on: on,
    emit: emit,
    setEnabled: setEnabled,
    isEnabled: isEnabled,
    isRegistered: isRegistered,
    getController: getController,
    getManifest: getManifest,
    getBlocks: getBlocks,
    resetAll: resetAll
  };
})(typeof window !== 'undefined' ? window : globalThis);
