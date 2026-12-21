/* 콩케어 플러스 v3.5.0 — 집 PC AI 두뇌 + 1.2배속 사람 목소리(Supertonic 3) 브리지 클라이언트
 * -------------------------------------------------------------------------
 * 의존성 0. 프로토타입(prototypes/kongcare-voice-bridge)의 클라이언트 어댑터를 그대로 탑재했습니다.
 * 기본은 꺼짐(kc.voiceBridge.enabled=false)이고, 사용자가 내 설정에서 켜고 주소를 적은 때만
 * 블록(blocks/ara-ai/block.js)이 이 어댑터로 말하기·통화 턴을 보냅니다.
 *
 * 동작 (PROTOCOL.md §2와 1:1):
 *   1) POST {baseUrl}/talk — AbortController 로 timeoutMs(기본 1500ms) 안에 응답이
 *      끝나지 않으면 즉시 중단한다.
 *   2) 성공: { source:'bridge', replyText, audioBlobUrl, ... } 반환 → 앱이 재생.
 *   3) 실패(타임아웃·네트워크·HTTP 오류·JSON 오류·오디오 없음·서킷 열림·오프라인):
 *      hooks.localFallback(text) 로 콩케어 내장 70KB대 아라(js/ara.js +
 *      data/ara_knowledge.json) 응답을 받고, hooks.speakFallback(reply) 로
 *      기기 기본 TTS(speechSynthesis ko-KR)를 재생한다. 절대 reject하지 않고
 *      source:'local' 로 끊김 없이 이어 간다.
 *   4) 연속 failThreshold(3)회 실패 시 회로를 cooldownMs(60s) 동안 열어
 *      불필요한 1.5초 대기를 없앤다. 쿨다운 뒤 한 번만 다시 시도(half-open).
 *
 * 프라이버시: text(최대 512자)와 최근 history(최대 4개, 각 512자)만 보낸다.
 * 사용자 id·전화번호·기록·진단명 등은 보내지 않는다.
 */
(function (root) {
  'use strict';

  var DEFAULTS = {
    baseUrl: '',                 // 예: 'https://kongcare-voice.example.trycloudflare.com'
    token: '',                   // KCB_BRIDGE_TOKEN (있을 때만 Authorization 헤더)
    voice: 'F1',
    format: 'wav',
    includeBase64: true,
    timeoutMs: 1500,             // 브리지 전체 응답(헤더+본문) 하드 데드라인
    audioTimeoutMs: 1500,        // base64 미사용 시 /audio/<id> 다운로드 데드라인
    failThreshold: 3,
    cooldownMs: 60000,
    maxChars: 512,               // 서버와 동일한 512자 상한
    historyTurns: 4,
    enabled: true
  };

  function nowMs() {
    return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  }

  function isAbortError(err) {
    var s = String((err && (err.name + ' ' + err.message)) || '');
    return /abort/i.test(s);
  }

  function makeError(code, message) {
    var e = new Error(message || code);
    e.code = code;
    return e;
  }

  function create(options) {
    var cfg = {};
    for (var k in DEFAULTS) if (Object.prototype.hasOwnProperty.call(DEFAULTS, k)) cfg[k] = DEFAULTS[k];
    if (options) for (var k2 in options) if (Object.prototype.hasOwnProperty.call(options, k2) && options[k2] !== undefined) cfg[k2] = options[k2];

    var state = {
      circuit: 'closed',   // closed | open | half-open
      failures: 0,
      openedAt: 0,
      lastSource: null,
      lastReason: null,
      lastTimings: null,
      lastError: null
    };
    var activeController = null;

    function reset() {
      state.circuit = 'closed';
      state.failures = 0;
      state.openedAt = 0;
      state.lastError = null;
      state.lastReason = null;
      state.lastSource = null;
      state.lastTimings = null;
    }

    function configure(patch) {
      if (!patch) return;
      for (var key in patch) if (Object.prototype.hasOwnProperty.call(patch, key) && patch[key] !== undefined) cfg[key] = patch[key];
    }

    function recordSuccess() {
      state.failures = 0;
      state.circuit = 'closed';
      state.openedAt = 0;
      state.lastError = null;
    }

    function recordFailure(code) {
      state.failures += 1;
      state.lastError = code || 'error';
      if (state.failures >= cfg.failThreshold) {
        state.circuit = 'open';
        state.openedAt = nowMs();
      }
    }

    function circuitAllows() {
      if (state.circuit === 'closed') return true;
      var t = nowMs();
      if (state.circuit === 'open' && (t - state.openedAt) >= cfg.cooldownMs) {
        state.circuit = 'half-open';
        return true; // single trial
      }
      return state.circuit === 'half-open' ? true : false;
    }

    function buildUrl(path) {
      var b = String(cfg.baseUrl || '').replace(/\/+$/, '');
      return b + path;
    }

    function authHeaders(extra) {
      var h = extra || {};
      if (cfg.token) h['Authorization'] = 'Bearer ' + cfg.token;
      return h;
    }

    /* fetch + 텍스트 본문 수신까지 하나의 AbortController 타이머로 묶는다. */
    function fetchTextWithTimeout(url, init, ms) {
      var controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      var timer = null;
      var timedOut = false;
      var opts = init || {};
      opts.method = opts.method || 'GET';
      if (controller) {
        opts.signal = controller.signal;
        activeController = controller;
        timer = setTimeout(function () {
          timedOut = true;
          try { controller.abort(); } catch (e) { /* ignore */ }
        }, ms);
      }
      return fetch(url, opts).then(function (res) {
        return res.text().then(function (txt) {
          return { status: res.status, ok: res.ok, text: txt, headers: res.headers };
        });
      }).then(function (out) {
        if (timer) clearTimeout(timer);
        if (controller && activeController === controller) activeController = null;
        return out;
      }, function (err) {
        if (timer) clearTimeout(timer);
        if (controller && activeController === controller) activeController = null;
        if (timedOut || isAbortError(err)) throw makeError('timeout', 'bridge timeout');
        throw makeError('network', 'bridge network error');
      });
    }

    function fetchBlobWithTimeout(url, init, ms) {
      var controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      var timer = null;
      var timedOut = false;
      var opts = init || {};
      if (controller) {
        opts.signal = controller.signal;
        activeController = controller;
        timer = setTimeout(function () { timedOut = true; try { controller.abort(); } catch (e) { /* ignore */ } }, ms);
      }
      return fetch(url, opts).then(function (res) {
        return res.blob().then(function (blob) { return { status: res.status, ok: res.ok, blob: blob }; });
      }).then(function (out) {
        if (timer) clearTimeout(timer);
        if (controller && activeController === controller) activeController = null;
        return out;
      }, function (err) {
        if (timer) clearTimeout(timer);
        if (controller && activeController === controller) activeController = null;
        if (timedOut || isAbortError(err)) throw makeError('timeout', 'bridge audio timeout');
        throw makeError('network', 'bridge audio network');
      });
    }

    function base64ToBlobUrl(b64, mime) {
      var bin = atob(String(b64));
      var len = bin.length;
      var bytes = new Uint8Array(len);
      for (var i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
      var blob = new Blob([bytes], { type: mime || 'audio/wav' });
      return URL.createObjectURL(blob);
    }

    function callLocal(text, hooks, reason, extra) {
      var res = null;
      try {
        if (hooks && typeof hooks.localFallback === 'function') {
          res = hooks.localFallback(text);
        }
      } catch (e) {
        res = null;
      }
      function finish(localRes) {
        var reply = '';
        if (typeof localRes === 'string') reply = localRes;
        else if (localRes) reply = localRes.callReply || localRes.reply || (Array.isArray(localRes.paragraphs) ? localRes.paragraphs.join(' ') : '') || '';
        reply = String(reply || '').replace(/\s+/g, ' ').trim();
        if (hooks && typeof hooks.speakFallback === 'function') {
          try { hooks.speakFallback(reply, localRes); } catch (e2) { /* ignore */ }
        }
        state.lastSource = 'local';
        state.lastReason = reason;
        state.lastTimings = null;
        if (hooks && typeof hooks.onStatus === 'function') {
          try { hooks.onStatus({ source: 'local', reason: reason, circuit: state.circuit }); } catch (e3) { /* ignore */ }
        }
        var out = { source: 'local', reason: reason, replyText: reply, localResponse: localRes };
        if (extra) for (var kk in extra) if (Object.prototype.hasOwnProperty.call(extra, kk)) out[kk] = extra[kk];
        return out;
      }
      if (res && typeof res.then === 'function') return res.then(finish, function () { return finish(null); });
      return finish(res);
    }

    function talk(text, hooks) {
      hooks = hooks || {};
      var t = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
      if (!t) return Promise.resolve(callLocal(t, hooks, 'empty'));
      if (t.length > cfg.maxChars) return Promise.resolve(callLocal(t.slice(0), hooks, 'too_long'));
      if (!cfg.enabled || !cfg.baseUrl) return Promise.resolve(callLocal(t, hooks, 'disabled'));
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve(callLocal(t, hooks, 'offline'));
      if (!circuitAllows()) return Promise.resolve(callLocal(t, hooks, 'circuit_open'));

      var history = Array.isArray(hooks.history) ? hooks.history.slice(-cfg.historyTurns) : [];
      var cleanHistory = [];
      for (var i = 0; i < history.length; i++) {
        var h = history[i];
        if (!h || (h.role !== 'user' && h.role !== 'assistant') || typeof h.content !== 'string') continue;
        var c = h.content.replace(/\s+/g, ' ').trim().slice(0, cfg.maxChars);
        if (c) cleanHistory.push({ role: h.role, content: c });
      }
      var payload = {
        text: t,
        voice: cfg.voice,
        format: cfg.format,
        want: 'json',
        include_base64: !!cfg.includeBase64,
        budget_ms: Math.max(300, Math.min(3000, cfg.timeoutMs - 100)),
        history: cleanHistory
      };
      var started = nowMs();
      var init = {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload)
      };
      return fetchTextWithTimeout(buildUrl('/talk'), init, cfg.timeoutMs).then(function (resp) {
        if (!resp.ok) throw makeError('http_' + resp.status, 'bridge http ' + resp.status);
        var data = null;
        try { data = JSON.parse(resp.text); } catch (e) { throw makeError('bad_json', 'bridge json'); }
        if (!data || data.ok !== true || typeof data.reply_text !== 'string' || !data.reply_text.trim()) {
          throw makeError('bad_response', 'bridge response');
        }
        var audio = data.audio || {};
        var b64 = audio.base64 || '';
        if (b64) {
          var mime = audio.mime || 'audio/wav';
          var url = base64ToBlobUrl(b64, mime);
          recordSuccess();
          state.lastSource = 'bridge';
          state.lastReason = '';
          state.lastTimings = data.timings_ms || null;
          if (hooks && typeof hooks.onStatus === 'function') {
            try { hooks.onStatus({ source: 'bridge', timings: data.timings_ms, engines: data.engines, circuit: state.circuit }); } catch (e4) { /* ignore */ }
          }
          return {
            source: 'bridge',
            reason: '',
            replyText: data.reply_text,
            audioBlobUrl: url,
            audio: audio,
            timings: data.timings_ms || null,
            engines: data.engines || null,
            totalClientMs: Math.round(nowMs() - started)
          };
        }
        if (audio.url) {
          return fetchBlobWithTimeout(buildUrl(audio.url), { method: 'GET', headers: authHeaders({}) }, cfg.audioTimeoutMs).then(function (ares) {
            if (!ares.ok) throw makeError('audio_' + ares.status, 'bridge audio');
            var url = URL.createObjectURL(ares.blob);
            recordSuccess();
            state.lastSource = 'bridge';
            state.lastReason = '';
            state.lastTimings = data.timings_ms || null;
            if (hooks && typeof hooks.onStatus === 'function') {
              try { hooks.onStatus({ source: 'bridge', timings: data.timings_ms, engines: data.engines, circuit: state.circuit }); } catch (e5) { /* ignore */ }
            }
            return {
              source: 'bridge', reason: '', replyText: data.reply_text,
              audioBlobUrl: url, audio: audio, timings: data.timings_ms || null,
              engines: data.engines || null, totalClientMs: Math.round(nowMs() - started)
            };
          });
        }
        throw makeError('no_audio', 'bridge returned no audio');
      }).catch(function (err) {
        var code = (err && err.code) ? err.code : 'error';
        recordFailure(code);
        return callLocal(t, hooks, code, { clientMs: Math.round(nowMs() - started), circuit: state.circuit });
      });
    }

    function health(timeoutMs) {
      if (!cfg.baseUrl) return Promise.resolve(null);
      return fetchTextWithTimeout(buildUrl('/health'), { method: 'GET' }, timeoutMs || 1000).then(function (resp) {
        if (!resp.ok) return null;
        try { return JSON.parse(resp.text); } catch (e) { return null; }
      }).catch(function () { return null; });
    }

    function abortActive() {
      if (activeController) {
        try { activeController.abort(); } catch (e) { /* ignore */ }
        activeController = null;
      }
    }

    return {
      talk: talk,
      health: health,
      reset: reset,
      configure: configure,
      abortActive: abortActive,
      getState: function () {
        return {
          circuit: state.circuit, failures: state.failures, openedAt: state.openedAt,
          lastSource: state.lastSource, lastReason: state.lastReason,
          lastTimings: state.lastTimings, lastError: state.lastError,
          config: { baseUrl: cfg.baseUrl, timeoutMs: cfg.timeoutMs, enabled: cfg.enabled, voice: cfg.voice }
        };
      }
    };
  }

  root.KongCareVoiceBridge = { create: create, DEFAULTS: DEFAULTS };
})(typeof window !== 'undefined' ? window : globalThis);
