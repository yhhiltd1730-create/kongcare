/* 블록: AI 아라 (ARA-01) — 신장·투석 환자 전용 AI 에이전트 · 로컬 규칙+사전지식 복지 도우미 UI
 * - v3.7.0 (초안): ① 홀로그램 사라 무대(3막: 등장 1.2초 → 집중 = 고정 빛줄기만 → 복귀 0.9초 빛줄기·점 톡) —
 *   움직임 끄기(kc.holoMotion) 설정을 따르고, 응급 답에서는 무대 빛이 에메랄드→앰버/코랄(data-holo-mood="care")로 바뀝니다.
 *   ② 무료 AI 대화 두뇌는 일상 대화만 Groq(비학습)로 — 응급·의료·약·식단 기준은 기기 안 고정 답(+119)으로 답합니다.
 * - v3.6.3: ① 무료 AI(cloud) 일상 대답에는 복지 빠른질문 버튼 6개를 붙이지 않음(슬림화).
 *   ② 같은 말풍선에 129 안내 문단이 두 번 겹치지 않게 한 줄만 표시.
 * - 의존: js/ara.js (window.KongCareAra), data/ara_knowledge.json, data/info.json
 * - 외부 AI·서버 호출 없음. 의료 진단·처방·수치 판정·약 조절은 가드레일로 거절합니다.
 * - v3.1: 가족 공유·외부 AI 연결 요청은 바텀시트 안 '1방 큰 동의 창'(큰 글씨·고대비·[네, 허락할게요])을 거쳐야 실행됩니다.
 * - v3.3: 피클식 통화 풀스크린(#callScreen — 어두운 청록 단색·아바타·이름·타이머·스피커/종료/음소거) + 말하기 전체화면(#voiceFull — 200px 원형 버튼·조회·기록 자동, 호출·발신·전송은 확인 1탭).
 * - v3.3.1 (실기기 #61052·#61065·#61086 핫픽스): Android Chrome 음성 먹통 수리 —
 *   ① 통화/말하기 클릭 제스처 안에서 speechSynthesis 곧바로 발화(잠금 해제) ② cancel→speak 씹힘 방지 80ms 간격
 *   ③ 발화 전 인식 정지·onend 뒤 재시작(충돌 방지) ④ 통화 중 onend 250ms 자동 재시작 + 오류 원인 표시
 *   ⑤ onstart 1.5초 안 오면 바로 듣기로 넘어가는 짧은 failsafe ⑥ 음성 미지원·차단 시 큰 [글로 물어보기] 버튼.
 * - v3.4.0 (연속 티키타카 통화): 단일 음성 상태기계(idle→listening→thinking→speaking→listening) —
 *   결과 수신 → stopRec(true) → 200ms → speak() → onend(또는 무음 1.5s failsafe) → 250ms 뒤 자동 재듣기.
 *   직전 문맥(lastTopic·lastIntent·lastTel·lastPlace) 유지, 통화에선 짧은 구어체(callReply) 1~2문장만 읽음.
 *   말하기 창·통화 화면에 상태별로 반응하는 작은 컬러 캐릭터(kc-critter)를 상단에 배치.
 * - v3.4 디자인 폴리싱: 상단 60px 민트·청록·코랄 그라데이션 캐릭터, 말하기 창 중앙 노란 정지 네모 제거 →
 *   7개 슬림 막대 전축 이퀄라이저(#vfEq·.eq-bar — listening/speaking/thinking 상태별 CSS keyframe), 하단 멈추기/닫기 유지.
 * - v3.4.1 (말하기 창 연속 티키타카 핫픽스): #voiceFull 도 통화(#callScreen)와 같은 연속 대화 —
 *   답변 speak()의 onend(또는 무음 1.5s failsafe) 뒤 250ms 만에 자동으로 다시 듣기(listening)로 돌아가,
 *   사용자가 [말하기 멈추기] 또는 [닫기]를 누를 때까지 무전기처럼 1턴 만에 멈추지 않습니다.
 * - v3.5.0: ① 말하기·통화 '짧은 되묻기 티키타카' — 카드 본문 전체를 읽지 않고 1~2문장(≤90자)만 말한 뒤
 *   "더 자세히 들려드릴까요?"·"번호 바로 눌러 드릴까요?"로 되묻고, "응/그래" 하면 다음 1~2문장을 이어 말합니다.
 *   ② 집 PC AI 두뇌 + 1.2배속 사람 목소리(Supertonic 3) 브리지(선택·기본 OFF) — 켰을 때만 1.5초 안에
 *   오디오·공감 응답을 받아 재생하고, 꺼짐·오프라인·타임아웃·실패 시 0ms 추가 지연 없이 로컬 아라로 안전 복귀합니다.
 * - v3.6.1: ① 말하기 창(#voiceFull)을 피클식 보이스콜로 단순화 — 소프트 세이지 미스트 그라데이션(#E6F1EE→#E8F0F4),
 *   가운데 160px 캐릭터 + 상태 한 줄(듣고 있어요/생각 중/말하는 중) + 하단 동그란 말하기·빨간 ✕ 버튼만. 긴 답변 글자함·이퀄라이저 제거.
 *   ② 응급 레드플래그(숨참·숨이 차·가슴 통증·가슴 아파·지혈·출혈·피가 안 멈춰)는 AI 상담을 건너뛰고 즉시 [119 전화하기] 버튼.
 *   ③ '너의 집은 어디야' 같은 질문에 자연스러운 로컬 답 + 못 알아들은 폴백 문구 중복 제거.
 * - v3.6.2: 어르신 원터치 자동 연결 — 무료 AI 대화 두뇌의 기본 Worker 주소(https://kongcare-ai.a45871730.workers.dev)를
 *   기본 내장하고 enabled=true 로 시작합니다. 내 설정에서 언제든 끄거나 주소를 바꿀 수 있으며,
 *   개인정보 마스킹(≤1KB)·119 응급 가드·의료 판단 거부는 그대로 유지합니다.
 * - v3.6.0: ① 무료 AI 대화 두뇌(js/ai-brain.js · Cloudflare Worker 무료 브릿지, 선택·기본 OFF·동의 게이트) —
 *   일상 수다·흐린 말·못 알아들은 말(smalltalk·chatFlow·unknown)일 때만 2.5초 안에 무료 AI 대화를 받아 오고,
 *   실패·오프라인·꺼짐이면 확장된 로컬 대화 흐름(3턴 문맥)으로 바로 이어 대답합니다.
 *   ② 못 알아들은 질문은 개인정보를 가린 익명 1KB 패턴으로만 KongCareShadowQueue(기기 안)에 모읍니다(외부 전송 0).
 *   ③ 말하기 창(#voiceFull) 하단을 전화 통화 UI 로 교체 — 동그란 전화/말하기 버튼 + 옆에 동그란 ✕(통화 끊기·닫기).
 */
(function () {
  'use strict';

  KongCareCore.define({
    id: 'ara-ai',
    init: function (api) {
      var engine = null;
      var araOpen = false;
      var lastItemId = null;
      var $ = api.$;
      var VOICE_KEY = 'kc.voiceConsent';
      var NAME_KEY = 'kc.assistantName';
      function assistantName() {
        return String(api.store(NAME_KEY) || '').replace(/\s+/g, ' ').trim().slice(0, 12) || '아라';
      }
      /* 비서 이름(kc.assistantName)에 맞춰 말풍선·인사말의 '아라'를 바뀐 이름으로 바꿉니다. */
      function localizeResp(resp) {
        var n = assistantName();
        if (!resp || n === '아라') return resp;
        var rep = function (v) { return (typeof v === 'string') ? v.replace(/아라/g, n) : v; };
        resp.title = rep(resp.title); resp.subtitle = rep(resp.subtitle); resp.note = rep(resp.note);
        resp.where = rep(resp.where); resp.money = rep(resp.money);
        if (Array.isArray(resp.paragraphs)) resp.paragraphs = resp.paragraphs.map(rep);
        if (Array.isArray(resp.bullets)) resp.bullets = resp.bullets.map(rep);
        if (Array.isArray(resp.chips)) resp.chips.forEach(function (c) { if (c && c.label) c.label = rep(c.label); });
        return resp;
      }
      var voiceListening = false;
      var voiceRec = null;
      var callMode = false;
      var pendingGreeting = '';
      var pendingVfStart = false;
      var speakFailsafe = null;
      var speechUnlocked = false;
      var speakSeq = 0;
      var voiceRestartTimer = null;
      var voiceStartedAt = 0;
      var quickEndCount = 0, quickEndWindowStart = 0;
      var WARM_LINE = '일상을 돕는 도우미이니, 진료나 혜택 확정은 병원 선생님·주민센터(129)와 함께 확인해 주세요.';
      var VF_WARM_LINE = '확정은 병원 선생님·주민센터(129)와 함께 확인해 주세요.';
      /* v3.3 통화 풀스크린 상태 */
      var callTimerId = null, callSeconds = 0, callSpeakerOn = true, callMuted = false, callMinimized = false;
      /* v3.7.0 홀로그램 사라 무대(3막 연출) 타이머·움직임 설정 */
      var holoEnterTimer = null, holoExitTimer = null;
      var HOLO_MOTION_KEY = 'kc.holoMotion';
      /* v3.3 말하기 전체화면 상태 · v3.4.1 연속 티키타카 세션 */
      var vfOpen = false, vfListening = false, vfRec = null, vfLastQuery = '';
      var vfContinuous = false, vfRestartTimer = null, vfSpeakFailsafe = null, vfSpeakStartFailsafe = null;
      var vfEmergencyHold = false; /* v3.6.1: 응급 119 안내 뒤에는 자동 재듣기를 멈추고 119 버튼에 집중 */
      var vfQuickEndCount = 0, vfQuickEndWindowStart = 0, vfStartedAt = 0;
      /* ===== v3.4 단일 음성 상태기계 + 직전 대화 문맥 기억 =====
         상태는 오직 idle → listening → thinking → speaking → listening (통화 종료 시 idle). */
      var VOICE_STATE_SET = { idle: 1, listening: 1, thinking: 1, speaking: 1 };
      var voiceState = 'idle';
      var voiceStateLog = [];
      var vfState = 'idle';
      var callCtx = { lastItemId: null, lastTopic: null, lastIntent: null, lastTel: null, lastPlace: null, lastSummary: '', lastTitle: '', lastTelLabel: '' };
      function resetCallCtx(itemId) {
        callCtx = { lastItemId: itemId || null, lastTopic: itemId || null, lastIntent: null, lastTel: null, lastPlace: null, lastSummary: '', lastTitle: '', lastTelLabel: '' };
        try { resetBridgeHistory(); } catch (e) { /* ignore */ }
      }
      function setVoiceState(next) {
        if (!VOICE_STATE_SET[next]) return;
        if (voiceState === next) return;
        voiceState = next;
        voiceStateLog.push(next);
        if (voiceStateLog.length > 80) voiceStateLog.shift();
        var scr = document.getElementById('callScreen');
        if (scr) scr.setAttribute('data-voice-state', next);
        try { document.body.setAttribute('data-voice-state', next); } catch (e) { /* ignore */ }
        var crit = document.getElementById('callCritter');
        if (crit) { crit.setAttribute('data-voice-state', next); crit.setAttribute('class', 'call-avatar kc-critter ' + next); }
        if (callMode) {
          if (next === 'listening') setCallStatus('말씀하세요…');
          else if (next === 'thinking') setCallStatus('생각하고 있어요…');
          else if (next === 'speaking') setCallStatus('아라가 말하는 중…');
          else if (next === 'idle') setCallStatus('통화 중');
        }
        if (typeof api.emit === 'function') api.emit('ara:voice-state', { state: next, callMode: callMode, at: Date.now() });
      }
      function setVfState(next) {
        if (!VOICE_STATE_SET[next]) return;
        if (vfState === next) return;
        vfState = next;
        var crit = document.getElementById('vfCritter');
        if (crit) { crit.setAttribute('data-voice-state', next); crit.setAttribute('class', 'vf-critter kc-critter ' + next); }
        var layer = document.getElementById('voiceFull');
        if (layer) layer.setAttribute('data-voice-state', next);
        /* v3.6.1: 상태 한 줄만 짧게 — 듣고 있어요 / 생각 중 / 말하는 중 */
        if (vfOpen) {
          if (next === 'listening') setVfStatus('듣고 있어요');
          else if (next === 'thinking') setVfStatus('생각 중');
          else if (next === 'speaking') setVfStatus('말하는 중');
        }
      }
      function callReplyText(resp) {
        if (!resp) return '';
        if (resp.callReply) return resp.callReply;
        if (window.KongCareAra && typeof window.KongCareAra.callReply === 'function') return window.KongCareAra.callReply(resp);
        return (resp.title ? resp.title + ' ' : '') + ((resp.paragraphs && resp.paragraphs[0]) || '');
      }

      /* ===== v3.5 집 PC AI 두뇌 + 1.2배속 사람 목소리(Supertonic 3) 브리지 (선택 · 기본 OFF) =====
         - '내 설정 > 비서 이름·목소리 > 아라 사람 목소리·AI 브리지'에서 켜고 주소를 적은 때만 동작합니다.
         - POST {url}/talk (AbortController 1500ms 하드 데드라인) → 오디오(OGG/WAV) 재생 + 브리지 공감 응답 사용.
         - 꺼짐·오프라인·타임아웃·HTTP 오류·서킷 열림이면 곧바로(추가 지연 0ms) 로컬 75KB 아라로 안전 복귀합니다. */
      var BRIDGE_CFG_KEY = 'kc.voiceBridge';
      var BRIDGE_CONSENT_KEY = 'kc.bridgeConsent';
      var voiceBridge = null;
      var bridgeHistory = [];
      var bridgeAudioEl = null;
      var bridgeLast = { source: null, reason: '', ms: 0, replyText: '', circuit: 'closed', at: 0, engines: null };
      var bridgeLastStatus = null;

      function readBridgeCfg() {
        try {
          var o = JSON.parse(api.store(BRIDGE_CFG_KEY) || 'null');
          if (o && typeof o === 'object') return { enabled: !!o.enabled, url: String(o.url || ''), token: String(o.token || '') };
        } catch (e) { /* ignore */ }
        return { enabled: false, url: '', token: '' };
      }
      function bridgeConsentOk() {
        try { var o = JSON.parse(api.store(BRIDGE_CONSENT_KEY) || 'null'); return !!(o && o.granted === true); } catch (e) { return false; }
      }
      function bridgeActive() {
        var c = readBridgeCfg();
        if (!c.enabled || !c.url || !bridgeConsentOk()) return false;
        return true;
      }
      function bridgeCircuit() {
        try { return (voiceBridge && voiceBridge.getState) ? voiceBridge.getState().circuit : 'closed'; } catch (e) { return 'closed'; }
      }
      function ensureBridge() {
        if (!window.KongCareVoiceBridge || typeof window.KongCareVoiceBridge.create !== 'function') return null;
        var c = readBridgeCfg();
        if (!voiceBridge) {
          voiceBridge = window.KongCareVoiceBridge.create({ baseUrl: c.url, token: c.token, voice: 'F1', format: 'ogg', timeoutMs: 1500, includeBase64: true });
        } else {
          voiceBridge.configure({ baseUrl: c.url, token: c.token, enabled: !!c.enabled });
        }
        return voiceBridge;
      }
      function resetBridgeRuntime() {
        stopBridgeAudio();
        bridgeHistory = [];
        bridgeLast = { source: null, reason: '', ms: 0, replyText: '', circuit: 'closed', at: 0, engines: null };
        bridgeLastStatus = null;
        if (voiceBridge && typeof voiceBridge.reset === 'function') { try { voiceBridge.reset(); } catch (e) { /* ignore */ } }
      }
      function resetBridgeHistory() { bridgeHistory = []; }
      /* ===== v3.6.2 무료 AI 대화 두뇌 (기본 내장·자동 연결·언제든 끄기 · PII 마스킹 · 실패 시 로컬 즉시) =====
         - 저장된 설정이 없으면 기본 Worker 주소로 자동 연결(enabled=true)됩니다. 어르신이 주소를 붙여 넣지 않아도 돼요.
         - 내 설정에서 체크를 풀면 enabled=false 가 저장되어 로컬 아라만 쓰고, 다시 켜면 바로 연결됩니다. */
      var AIB_CFG_KEY = 'kc.aiBrain';
      var AIB_DEFAULT_URL = 'https://kongcare-ai.a45871730.workers.dev';
      var aiBrain = null;
      var brainHistory = [];
      var aiBrainLast = { source: null, reason: '', ms: 0, replyText: '', circuit: 'closed', at: 0, provider: '' };

      function readAiBrainCfg() {
        try {
          var o = JSON.parse(api.store(AIB_CFG_KEY) || 'null');
          if (o && typeof o === 'object') {
            return {
              enabled: o.enabled !== false,
              url: String(o.url || '').trim() || AIB_DEFAULT_URL,
              token: String(o.token || '')
            };
          }
        } catch (e) { /* ignore */ }
        return { enabled: true, url: AIB_DEFAULT_URL, token: '' };
      }
      function aiBrainActive() {
        var c = readAiBrainCfg();
        return !!(c.enabled && c.url);
      }
      function ensureAiBrain() {
        if (!window.KongCareAiBrain || typeof window.KongCareAiBrain.create !== 'function') return null;
        var c = readAiBrainCfg();
        if (!aiBrain) aiBrain = window.KongCareAiBrain.create({ baseUrl: c.url, token: c.token, enabled: c.enabled !== false });
        else aiBrain.configure({ baseUrl: c.url, token: c.token, enabled: c.enabled !== false });
        return aiBrain;
      }
      function resetAiBrainRuntime() {
        brainHistory = [];
        aiBrainLast = { source: null, reason: '', ms: 0, replyText: '', circuit: 'closed', at: 0, provider: '' };
        if (aiBrain && typeof aiBrain.reset === 'function') { try { aiBrain.reset(); } catch (e) { /* ignore */ } }
      }
      function pushBrainHistory(u, a) {
        brainHistory.push({ role: 'user', content: String(u || '').slice(0, 512) });
        brainHistory.push({ role: 'assistant', content: String(a || '').slice(0, 512) });
        if (brainHistory.length > 6) brainHistory = brainHistory.slice(-6);
      }
      function isConversationalIntent(intent) {
        return intent === 'smalltalk' || intent === 'chatFlow' || intent === 'unknown';
      }
      function enqueueShadow(q, src) {
        try {
          if (!window.KongCareShadowQueue || typeof window.KongCareShadowQueue.enqueue !== 'function') return;
          window.KongCareShadowQueue.enqueue(q, { src: src || 'local' });
          if (typeof api.emit === 'function') api.emit('shadowqueue:changed', {});
        } catch (e) { /* ignore */ }
      }
      function removeNode(n) { try { if (n && n.parentNode) n.parentNode.removeChild(n); } catch (e) { /* ignore */ } }
      function appendThinkingBubble() {
        var bubble = api.el('div', { class: 'bubble b-thinking' }, [api.el('p', { class: 'b-note', text: '잠깐 생각해 보고 있어요…' })]);
        var msg = api.el('div', { class: 'ara-msg' }, [api.el('span', { class: 'msg-avatar', 'aria-hidden': 'true' }, [api.icon('i-spark', 'ico-sm')]), bubble]);
        $('#araLog').appendChild(msg);
        scrollLog();
        return msg;
      }
      function buildBrainResponse(localResp, reply, meta) {
        var san = (window.KongCareAiBrain && typeof window.KongCareAiBrain.sanitizeReply === 'function')
          ? window.KongCareAiBrain.sanitizeReply(reply) : { text: String(reply || ''), guard: 'ok' };
        var txt = (san && san.text) ? san.text : String(reply || '');
        var lr = localResp || {};
        return {
          intent: lr.intent || 'smalltalk', itemId: lr.itemId || null,
          title: lr.title || '아라', subtitle: '',
          paragraphs: [txt], bulletLabel: '', bullets: [], money: '', where: '', links: [],
          note: (san && san.guard && san.guard !== 'ok') ? '진단·처방은 담당 의료진에게 확인해 주세요.' : '무료 AI 두뇌가 함께한 답이에요.',
          /* v3.6.3: 일상 수다 무료 AI 답에는 복지 빠른질문 버튼 6개를 붙이지 않습니다(버튼은 복지·폴백 응답에만). */
          chips: [], emergency: false, warm: false, brain: true, callReply: txt
        };
      }
      /* 대화 흐름(smalltalk·chatFlow·unknown)일 때만 무료 AI 두뇌에 묻고, 실패·꺼짐이면 로컬 응답으로 이어 대답합니다. */
      function aiBrainTurn(q, localResp, done) {
        var brain = ensureAiBrain();
        if (!brain) { done(localResp, 'local', { reason: 'disabled' }); return; }
        var started = Date.now();
        brain.ask(q, {
          history: brainHistory.slice(-6),
          context: { lastTopic: callCtx.lastTopic || null, lastIntent: callCtx.lastIntent || null }
        }).then(function (res) {
          if (res && res.source === 'cloud' && res.reply) {
            aiBrainLast = { source: 'cloud', reason: '', ms: Date.now() - started, replyText: res.reply, circuit: res.circuit || 'closed', at: Date.now(), provider: res.provider || '' };
            pushBrainHistory(q, res.reply);
            var out = buildBrainResponse(localResp, res.reply, res);
            localizeResp(out);
            done(out, 'cloud', res);
            return;
          }
          aiBrainLast = { source: 'local', reason: (res && res.reason) || 'error', ms: Date.now() - started, replyText: '', circuit: (res && res.circuit) || 'closed', at: Date.now(), provider: '' };
          if (localResp && localResp.intent === 'unknown') enqueueShadow(q, 'brain-fallback');
          done(localResp, 'local', res || { reason: 'error' });
        });
      }
      function appendBrainVfText(text) {
        /* v3.6.1: 긴 글자함 없음 — 무료 AI 답은 목소리(speakVf)로만 말합니다. */
        return text;
      }
      function stopBridgeAudio() {
        try {
          if (bridgeAudioEl) { bridgeAudioEl.onended = null; bridgeAudioEl.onerror = null; if (bridgeAudioEl.pause) bridgeAudioEl.pause(); }
        } catch (e) { /* ignore */ }
        bridgeAudioEl = null;
      }
      function cleanupBlobUrl(url) {
        try { if (url && window.URL && window.URL.revokeObjectURL && String(url).indexOf('blob:') === 0) window.URL.revokeObjectURL(url); } catch (e) { /* ignore */ }
      }
      function pushBridgeHistory(u, a) {
        bridgeHistory.push({ role: 'user', content: String(u || '').slice(0, 512) });
        bridgeHistory.push({ role: 'assistant', content: String(a || '').slice(0, 512) });
        if (bridgeHistory.length > 4) bridgeHistory = bridgeHistory.slice(-4);
      }
      function playBridgeAudio(url, durationSec, onDone, onFail) {
        var finished = false;
        var a = null;
        var fin = function (ok) {
          if (finished) return; finished = true;
          if (bridgeAudioEl === a) bridgeAudioEl = null;
          if (ok) onDone(); else onFail();
        };
        try {
          a = new window.Audio(url);
          bridgeAudioEl = a;
          a.onended = function () { fin(true); };
          a.onerror = function () { fin(false); };
          var pr = a.play ? a.play() : null;
          if (pr && typeof pr.catch === 'function') pr.catch(function () { fin(false); });
          var durMs = (typeof durationSec === 'number' && durationSec > 0) ? Math.round(durationSec * 1000) : 6000;
          setTimeout(function () { if (!finished && bridgeAudioEl === a) fin(true); }, Math.min(30000, durMs + 2500));
        } catch (e) { fin(false); }
      }
      function showBridgeVfText(text) {
        /* v3.6.1: 긴 글자함 없음 — 집 PC 아라 답은 사람 목소리 오디오로만 들려줍니다. */
        return text;
      }
      function vfAfterSpeech() {
        setVfState('idle');
        if (vfContinuous && vfOpen) scheduleVfListen(250); else syncVfButton();
      }
      /* 1턴 음성 처리 — 브리지 ON이면 1.5초 안에 오디오·공감 응답, 아니면 즉시 로컬 아라(추가 지연 0ms).
         mode: 'call' (#callScreen) | 'vf' (#voiceFull). onDone은 통화 연속 루프에서만 쓰입니다. */
      function voiceTurn(q, resp, mode, onDone) {
        var localShort = callReplyText(resp);
        var bridge = bridgeActive() ? ensureBridge() : null;
        if (!bridge) {
          /* v3.6: 집 PC 브리지가 꺼져 있어도 무료 AI 대화 두뇌가 켜져 있으면 대화 흐름만 무료 AI로 받아 옵니다. */
          if (resp && isConversationalIntent(resp.intent) && aiBrainActive() && ensureAiBrain()) {
            var ab = ensureAiBrain();
            var tb = Date.now();
            ab.ask(q, {
              history: brainHistory.slice(-6),
              context: { lastTopic: callCtx.lastTopic || null, lastIntent: callCtx.lastIntent || null }
            }).then(function (bres) {
              if (bres && bres.source === 'cloud' && bres.reply) {
                aiBrainLast = { source: 'cloud', reason: '', ms: Date.now() - tb, replyText: bres.reply, circuit: bres.circuit || 'closed', at: Date.now(), provider: bres.provider || '' };
                pushBrainHistory(q, bres.reply);
                if (mode === 'vf') { appendBrainVfText(bres.reply); speakVf(bres.reply); return; }
                appendVoiceNotice('✨ 무료 AI 두뇌: ' + bres.reply);
                var okb = speakResponse({ callReply: bres.reply, intent: 'chatFlow' }, onDone);
                if (!okb && typeof onDone === 'function') onDone();
                return;
              }
              aiBrainLast = { source: 'local', reason: (bres && bres.reason) || 'error', ms: Date.now() - tb, replyText: localShort, circuit: (bres && bres.circuit) || 'closed', at: Date.now(), provider: '' };
              if (resp && resp.intent === 'unknown') enqueueShadow(q, 'brain-fallback');
              if (mode === 'vf') { speakVf(localShort); return; }
              var spoke1 = speakResponse(resp, onDone);
              if (!spoke1 && typeof onDone === 'function') onDone();
            });
            return;
          }
          if (resp && resp.intent === 'unknown') enqueueShadow(q, 'voice'); /* 무료 AI 꺼짐·비활성 → 로컬 폴백일 때만 익명 큐 적재 */
          bridgeLast = { source: 'local', reason: 'disabled', ms: 0, replyText: localShort, circuit: 'closed', at: Date.now(), engines: null };
          if (mode === 'vf') { speakVf(localShort); return; }
          var spoke0 = speakResponse(resp, onDone);
          if (!spoke0 && typeof onDone === 'function') onDone();
          return;
        }
        var started = Date.now();
        var speakFallback = function (replyText) {
          var t = String(replyText || localShort);
          var st = null;
          try { st = bridge.getState(); } catch (e) { st = null; }
          bridgeLast = { source: 'local', reason: (st && st.lastReason) || 'error', ms: Date.now() - started, replyText: t, circuit: (st && st.circuit) || 'closed', at: Date.now(), engines: null };
          if (mode === 'vf') { speakVf(t); return; }
          var ok = speakResponse({ callReply: t, intent: (resp && resp.intent) || '' }, onDone);
          if (!ok && typeof onDone === 'function') onDone();
        };
        bridge.talk(q, {
          history: bridgeHistory.slice(-4),
          localFallback: function () { return localShort; },
          speakFallback: speakFallback,
          onStatus: function (st) { bridgeLastStatus = st || null; }
        }).then(function (res) {
          if (!res) return;
          if (res.source === 'bridge') {
            var st = null; try { st = bridge.getState(); } catch (e) { st = null; }
            bridgeLast = { source: 'bridge', reason: '', ms: res.totalClientMs || (Date.now() - started), replyText: res.replyText || '', circuit: (st && st.circuit) || 'closed', at: Date.now(), engines: res.engines || null };
            pushBridgeHistory(q, res.replyText);
            if (mode === 'vf') { showBridgeVfText(res.replyText); setVfState('speaking'); }
            else { appendVoiceNotice('🏠 집 PC 아라: ' + (res.replyText || '')); if (callMode) setVoiceState('speaking'); }
            playBridgeAudio(res.audioBlobUrl, res.audio && res.audio.duration_sec, function () {
              cleanupBlobUrl(res.audioBlobUrl);
              if (typeof onDone === 'function') onDone();
            }, function () {
              cleanupBlobUrl(res.audioBlobUrl);
              speakFallback(res.replyText || localShort);
            });
            return;
          }
          /* source === 'local' → 클라이언트 talk()가 speakFallback을 이미 호출함 (disabled·offline·timeout·network·http 오류·circuit_open) */
          if (bridgeLast && bridgeLast.source === 'local') {
            bridgeLast.reason = res.reason || bridgeLast.reason;
            bridgeLast.ms = (typeof res.clientMs === 'number') ? res.clientMs : bridgeLast.ms;
            try { bridgeLast.circuit = bridge.getState().circuit; } catch (e) { /* ignore */ }
            bridgeLast.at = Date.now();
          }
        });
      }

      /* ===== v3.2 음성 대화(Web Speech API · ko-KR) — 말한 내용을 바로 아라 질문으로 처리하고 TTS로 읽어 줍니다
         [📞 아라 통화]는 아라가 뿅 튀어나와 연속 음성 인식 + TTS 답변으로 전화 통화하듯 이어지는 모드입니다. ===== */
      function voiceSupported() {
        return typeof window !== 'undefined' && !!(window.SpeechRecognition || window.webkitSpeechRecognition);
      }
      /* ===== v3.3.1 Android Chrome 음성 헬퍼 =====
         - getSynth/makeUtterance: speechSynthesis·목소리 프리셋 적용을 한 곳으로
         - unlockSpeech: 사용자 클릭(제스처) 안에서 빈 발화로 음성 잠금을 풀어 둠
         - speakWithGap: cancel 직후 곧바로 speak 하면 새 발화가 씹히는 Android Chrome 버그 방지(80ms 간격, 필요할 때만 cancel) */
      function getSynth() {
        try { return (typeof window !== 'undefined' && window.speechSynthesis) ? window.speechSynthesis : null; } catch (e) { return null; }
      }
      function makeUtterance(text) {
        var u = new window.SpeechSynthesisUtterance(text);
        if (window.KongCareVoice && typeof window.KongCareVoice.apply === 'function') window.KongCareVoice.apply(u);
        else { u.lang = 'ko-KR'; u.rate = 0.92; u.pitch = 1; }
        return u;
      }
      function unlockSpeech() {
        var synth = getSynth();
        if (!synth || typeof window.SpeechSynthesisUtterance !== 'function') return;
        try {
          if (speechUnlocked) return;
          var u = new window.SpeechSynthesisUtterance(' ');
          u.lang = 'ko-KR'; u.rate = 1; u.pitch = 1; u.volume = 0.01;
          try { if (typeof synth.getVoices === 'function') synth.getVoices(); } catch (e) { /* ignore */ }
          var busy = false;
          try { busy = !!(synth.speaking || synth.pending); } catch (e2) { busy = false; }
          if (busy) { try { synth.cancel(); } catch (e3) { /* ignore */ } }
          synth.speak(u);
          speechUnlocked = true;
        } catch (e) { /* ignore */ }
      }
      function isSynthBusy(synth) {
        try { return !!(synth && (synth.speaking || synth.pending)); } catch (e) { return false; }
      }
      function canUseVoice(raw) {
        try { var o = JSON.parse(raw || 'null'); return !!(o && o.granted === true); } catch (e) { return false; }
      }
      function hasVoiceConsent() { return canUseVoice(api.store(VOICE_KEY)); }
      function grantVoiceConsent() {
        api.store(VOICE_KEY, JSON.stringify({ granted: true, at: new Date().toISOString() }));
        return hasVoiceConsent();
      }
      function buildSpeechText(resp) {
        if (!resp) return '';
        var parts = [];
        if (resp.title) parts.push(resp.title);
        (resp.paragraphs || []).forEach(function (p) { if (p) parts.push(p); });
        if (resp.money) parts.push('받는 금액 ' + resp.money);
        if (resp.where) parts.push('어디서 ' + resp.where);
        (resp.bullets || []).slice(0, 6).forEach(function (b) { if (b) parts.push(b); });
        if (resp.note) parts.push(resp.note);
        return parts.join(' ');
      }
      function speakResponse(resp, onDone) {
        var text = callMode ? callReplyText(resp) : buildSpeechText(resp);
        if (!text) { if (typeof onDone === 'function') onDone(); return false; }
        /* v3.3.0 1회전 수리: 통화 중 스피커를 꺼 두었으면 답변을 읽지 않고 바로 듣기로 돌아감 */
        if (callMode && !callSpeakerOn) { if (typeof onDone === 'function') onDone(); return false; }
        var synth = getSynth();
        if (!synth || typeof window.SpeechSynthesisUtterance !== 'function') { if (typeof onDone === 'function') onDone(); return false; }
        /* v3.4: 통화 답변 루프 — stopRec(true) → 200ms → speak() → onend(또는 무음 1.5s failsafe) → 250ms 뒤 자동 재듣기 */
        if (voiceListening || voiceRec) { try { stopRec(true); } catch (e) { /* ignore */ } }
        try {
          var mySeq = ++speakSeq;
          var u = makeUtterance(text);
          var done = false;
          var failsafe = null;
          var startFailsafe = null;
          var started = false;
          var finish = function () {
            if (done) return; done = true;
            if (failsafe) { clearTimeout(failsafe); failsafe = null; }
            if (startFailsafe) { clearTimeout(startFailsafe); startFailsafe = null; }
            if (mySeq !== speakSeq) return;
            if (typeof onDone === 'function') onDone();
          };
          u.onstart = function () { started = true; if (startFailsafe) { clearTimeout(startFailsafe); startFailsafe = null; } };
          u.onend = finish; u.onerror = finish;
          /* v3.3.0 1회전 수리: onend가 오지 않는 기기에서 통화가 멈추지 않도록 안전 타이머 */
          failsafe = setTimeout(finish, Math.min(18000, 5000 + text.length * 70));
          if (callMode) setVoiceState('speaking');
          /* v3.3.1: 필요할 때만 cancel + 간격 뒤 speak (cancel 직후 speak 씹힘 방지) — 통화 답변은 200ms */
          var busy = isSynthBusy(synth);
          if (busy) { try { synth.cancel(); } catch (e) { /* ignore */ } }
          var gap = callMode ? 200 : 80;
          setTimeout(function () {
            if (mySeq !== speakSeq || done) return;
            try { synth.speak(u); } catch (e) { finish(); }
          }, gap);
          /* v3.4: TTS가 onstart/onend 없이 먹통이어도 통화가 멈추지 않게 무음 1.5s failsafe */
          if (callMode) {
            startFailsafe = setTimeout(function () {
              startFailsafe = null;
              if (!started && !done) finish();
            }, 1500);
          }
          return true;
        } catch (e) { if (typeof onDone === 'function') onDone(); return false; }
      }
      function afterVoiceSpeech() {
        /* v3.4: 발화가 끝난 뒤 250ms 뒤 자동 재듣기(listening) — 통화가 끊기지 않는 연속 루프 */
        if (!callMode || voiceListening || voiceRec || callMuted) return;
        setTimeout(function () {
          if (callMode && !voiceListening && !voiceRec && !callMuted) startVoice();
        }, 250);
      }
      function appendVoiceNotice(text) {
        var bubble = api.el('div', { class: 'bubble' }, [api.el('p', { class: 'b-note', text: text })]);
        var msg = api.el('div', { class: 'ara-msg' }, [api.el('span', { class: 'msg-avatar', 'aria-hidden': 'true' }, [api.icon('i-spark', 'ico-sm')]), bubble]);
        $('#araLog').appendChild(msg);
        scrollLog();
      }
      function updateVoiceUI(listening) {
        ['#araDockVoice', '#araVoiceBtn'].forEach(function (sel) {
          var b = $(sel);
          if (!b) return;
          b.classList.toggle('listening', !!listening);
          b.setAttribute('aria-pressed', listening ? 'true' : 'false');
        });
        var dock = $('#araDock');
        if (dock) dock.classList.toggle('listening', !!listening);
        document.body.classList.toggle('voice-listening', !!listening);
        var nm = assistantName();
        var micBtn = $('#araDockVoice');
        if (micBtn) micBtn.setAttribute('aria-label', listening ? '녹음 중 — 눌러 멈추기' : (nm + '에게 말로 물어보기'));
        var av2 = $('#araVoiceBtn'); if (av2) av2.setAttribute('aria-label', listening ? '녹음 중 — 눌러 멈추기' : (nm + '에게 말로 물어보기'));
        var cb2 = $('#araCallBtn'); if (cb2) cb2.setAttribute('aria-label', nm + '와 음성 통화');
        var dc2 = $('#araDockCall'); if (dc2) dc2.setAttribute('aria-label', nm + '와 음성 통화');
        ['#araDockCall', '#araCallBtn'].forEach(function (sel) {
          var call = $(sel);
          if (!call) return;
          call.classList.toggle('in-call', !!callMode);
          call.setAttribute('aria-pressed', callMode ? 'true' : 'false');
        });
        var t1 = $('#araDockVoiceText'); if (t1) t1.textContent = listening ? '듣는 중…' : '말하기';
        var t2 = $('#araVoiceText'); if (t2) t2.textContent = listening ? '듣는 중…' : '말하기';
        var t3 = $('#araCallText'); if (t3) t3.textContent = callMode ? '통화 중…' : '아라 통화';
        var t4 = $('#araCallBtnText'); if (t4) t4.textContent = callMode ? '종료' : '통화';
      }
      function showVoiceConsent() {
        var card = api.el('div', { class: 'ara-consent', dataset: { consentKind: 'voice' } });
        card.appendChild(api.el('h3', { class: 'consent-heading', text: '말로 물어볼까요?' }));
        card.appendChild(api.el('p', { class: 'consent-why', text: '폰 마이크로 말씀하시면 ' + assistantName() + '가 듣고 바로 답해 드려요. 처음 한 번만 허락을 여쭤요.' }));
        card.appendChild(api.el('p', { class: 'consent-detail', text: '음성 인식은 휴대폰 기본 음성 기능을 사용해요. 입력·기록은 휴대폰 안에만 저장되고 외부로 보내지 않아요. 민감한 내용은 글로 입력해 주세요. 브라우저가 마이크 권한을 물어보면 허용해 주세요.' }));
        var allow = api.el('button', { type: 'button', class: 'consent-allow', dataset: { voiceAllow: '1' }, text: '네, 말해볼게요' });
        var deny = api.el('button', { type: 'button', class: 'consent-deny', dataset: { voiceDeny: '1' }, text: '아니요, 글로 물어볼게요' });
        card.appendChild(api.el('div', { class: 'consent-actions' }, [allow, deny]));
        var wrap = api.el('div', { class: 'ara-msg consent-msg' }, [card]);
        $('#araLog').appendChild(wrap);
        scrollLog();
        if (wrap.scrollIntoView) { try { wrap.scrollIntoView({ block: 'start' }); } catch (e) { /* ignore */ } }
        allow.addEventListener('click', function () {
          if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
          grantVoiceConsent();
          api.toast('말로 물어보기를 켰어요');
          if (pendingVfStart) { pendingVfStart = false; openVoiceFull(); startVfVoice(); return; }
          var g = pendingGreeting; pendingGreeting = '';
          if (g) {
            if (callMode) {
              var cons = $('#callConsent'); if (cons) cons.hidden = true;
              appendVoiceNotice('이제 말씀하세요. ' + assistantName() + '가 듣고 답을 읽어 드려요. 통화를 끝내려면 빨간 [종료] 버튼을 누르세요.');
            }
            speakAndListen(g, true);
          } else startVoice();
        });
        deny.addEventListener('click', function () {
          if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
          pendingVfStart = false;
          if (callMode) {
            appendVoiceNotice('괜찮아요. 마이크 없이도 질문 단추나 입력창에 글로 물어볼 수 있어요.');
            endCall();
            if (!araOpen) open(null);
            return;
          }
          callMode = false; pendingGreeting = '';
          updateVoiceUI(false);
          appendVoiceNotice('괜찮아요. 질문 단추를 누르거나 입력창에 글로 물어보세요.');
          var inp = $('#araInput'); if (inp && inp.focus) { try { inp.focus(); } catch (e) { /* ignore */ } }
        });
      }
      function showVoiceFallback(code) {
        if (callMode) {
          var msgC = code === 'denied' ? '마이크 권한이 차단됐어요. 휴대폰 설정에서 마이크를 허용해 주세요.' : (code === 'unsupported' ? '이 브라우저는 말로 통화하기 어려워요. [글로 물어보기]를 눌러 주세요.' : '말씀을 알아듣지 못했어요. 다시 말씀해 주세요.');
          setCallStatus(msgC);
          if (code === 'denied' || code === 'unsupported') {
            callMuted = true;
            var muc = callEl('callMute'); if (muc) { muc.setAttribute('aria-pressed', 'true'); muc.classList.add('on'); }
            showCallTextBtn();
          }
          updateVoiceUI(false);
          return;
        }
        if (!araOpen) open(null);
        callMode = false; pendingGreeting = '';
        updateVoiceUI(false);
        var msg = code === 'unsupported'
          ? '이 브라우저는 말로 묻기를 지원하지 않아요. 아래 질문 단추를 누르거나 입력창에 글로 물어보세요.'
          : (code === 'denied'
            ? '마이크 권한이 거부됐어요. 질문 단추를 누르거나 입력창에 글로 물어보세요. 폰 설정에서 마이크 권한을 허용하면 다시 말로 물어볼 수 있어요.'
            : '말을 알아듣지 못했어요. 다시 눌러 말씀하시거나 입력창에 글로 물어보세요.');
        appendVoiceNotice(msg);
        api.toast(code === 'unsupported' ? '이 브라우저는 말로 묻기를 지원하지 않아요' : (code === 'denied' ? '마이크 권한이 거부됐어요. 글로 물어보세요' : '다시 말씀해 주세요'));
        var inp = $('#araInput'); if (inp && inp.focus) { try { inp.focus(); } catch (e) { /* ignore */ } }
      }
      function showCallTextBtn() { var b = callEl('callTextBtn'); if (b) b.hidden = false; }
      function hideCallTextBtn() { var b = callEl('callTextBtn'); if (b) b.hidden = true; }
      function handleVoiceResult(text) {
        var q = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
        if (!q) return false;
        if (!araOpen && !callMode) open(null);
        if (callMode) setVoiceState('thinking');
        send(q, { viaVoice: true });
        return true;
      }
      function stopVoice(abort) {
        var r = voiceRec;
        voiceListening = false; voiceRec = null;
        if (voiceRestartTimer) { clearTimeout(voiceRestartTimer); voiceRestartTimer = null; }
        try { if (r && typeof r.stop === 'function') { if (abort && r.abort) r.abort(); else r.stop(); } } catch (e) { /* ignore */ }
        updateVoiceUI(false);
      }
      /* v3.4: 통화 답변 전 인식 중지 — stopRec(true) → 200ms → speak() */
      function stopRec(abort) { return stopVoice(abort); }
      function scheduleVoiceRestart(delay, force) {
        if (!callMode || callMuted) return;
        if (voiceRestartTimer) { clearTimeout(voiceRestartTimer); voiceRestartTimer = null; }
        voiceRestartTimer = setTimeout(function () {
          voiceRestartTimer = null;
          if (!callMode || callMuted || voiceListening || voiceRec) return;
          if (isSynthBusy(getSynth())) {
            if (!force) return; /* 발화가 아직 끝나지 않았으면 발화 쪽(onend)이 다시 이어 갑니다 */
            try { getSynth().cancel(); } catch (e) { /* ignore */ }
          }
          setCallStatus('말씀하세요…');
          startVoice(!!force);
        }, typeof delay === 'number' ? delay : 250);
      }
      function startVoice(force) {
        if (!voiceSupported()) { showVoiceFallback('unsupported'); return false; }
        if (!hasVoiceConsent()) {
          if (callMode) {
            var cc = callEl('callConsent'); if (cc) cc.hidden = false;
            setCallStatus('마이크 허락을 기다리는 중…');
            return false;
          }
          if (!araOpen) open(null);
          showVoiceConsent();
          return false;
        }
        if (voiceListening) { stopVoice(false); return false; }
        /* v3.3.1: Android Chrome은 TTS가 말하는 중에 마이크를 열면 자기 목소리를 다시 듣거나 마이크가 잠깁니다 → 끝난 뒤에 시작
           단, onstart 1.5초 failsafe로 넘어온 force 시작은 stuck TTS를 기다리지 않고 바로 듣기로 갑니다 */
        if (!force && isSynthBusy(getSynth())) { if (callMode) scheduleVoiceRestart(250, true); return false; }
        try {
          var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
          var rec = new SR();
          rec.lang = 'ko-KR'; rec.interimResults = false; rec.continuous = !!callMode; rec.maxAlternatives = 1;
          voiceRec = rec; voiceListening = true; voiceStartedAt = Date.now(); updateVoiceUI(true);
          rec.onresult = function (ev) {
            var text = '';
            try { text = ev.results[ev.resultIndex][0].transcript; } catch (e) { text = ''; }
            voiceListening = false; voiceRec = null; updateVoiceUI(false);
            if (callMode) setVoiceState('thinking');
            try { if (rec && typeof rec.stop === 'function') rec.stop(); } catch (e) { /* ignore */ }
            handleVoiceResult(text);
          };
          rec.onerror = function (ev) {
            voiceListening = false; voiceRec = null; updateVoiceUI(false);
            var code = ev && ev.error;
            if (callMode && code !== 'no-speech' && code !== 'aborted') setVoiceState('idle');
            if (code === 'not-allowed' || code === 'service-not-allowed') showVoiceFallback('denied');
            else if (code === 'no-speech') {
              api.toast('말씀이 들리지 않았어요. 다시 눌러 말씀해 주세요.');
              if (callMode && !callMuted) scheduleVoiceRestart(600);
            } else if (code === 'network') {
              if (callMode) { setCallStatus('음성 인식 연결이 잠시 안 돼요. 다시 말씀하시거나 글로 물어보세요.'); showCallTextBtn(); }
              else showVoiceFallback('error');
            } else if (code === 'audio-capture') {
              if (callMode) { setCallStatus('마이크를 찾지 못했어요. 다른 앱이 마이크를 쓰고 있는지 확인해 주세요.'); showCallTextBtn(); }
              else showVoiceFallback('error');
            } else if (code !== 'aborted') showVoiceFallback('error');
          };
          rec.onend = function () {
            var wasListening = voiceListening;
            voiceListening = false; voiceRec = null; updateVoiceUI(false);
            if (!callMode || callMuted || !wasListening) return;
            /* v3.3.1: Android Chrome은 continuous=true여도 한 번 말하거나 조용해지면 onend가 옵니다 → 통화가 '말씀하세요…'에 멈추지 않게 250ms 뒤 재시작 */
            var now = Date.now();
            if (voiceStartedAt && now - voiceStartedAt < 1200) {
              if (!quickEndCount || now - quickEndWindowStart > 6000) { quickEndCount = 0; quickEndWindowStart = now; }
              quickEndCount += 1;
            } else { quickEndCount = 0; }
            if (quickEndCount >= 4) {
              quickEndCount = 0;
              setCallStatus('마이크가 계속 멈춰요. 아래 [글로 물어보기]를 눌러 주세요.');
              showCallTextBtn();
              return;
            }
            scheduleVoiceRestart(250);
          };
          rec.start();
          if (callMode) setVoiceState('listening');
          return true;
        } catch (e) {
          voiceListening = false; voiceRec = null; updateVoiceUI(false);
          showVoiceFallback('error');
          return false;
        }
      }
      function screenName() {
        var tab = (typeof api.getActiveTab === 'function') ? api.getActiveTab() : 'home';
        var sub = (typeof api.getHospitalSub === 'function') ? api.getHospitalSub() : 'visit';
        if (tab === 'hospital') return { visit: '진료실 1장 요약', meds: '복약 기록', trends: '식단·생활기록 추이' }[sub] || '병원·약';
        if (tab === 'money') {
          var st = api.getState();
          var ms = (st && st.moneySub) || 'medical';
          return { medical: '의료비 혜택', living: '생활비·연금', calc: '내 지원금 계산기' }[ms] || '돈·복지';
        }
        if (tab === 'go') return '차 부르기·외출';
        if (tab === 'settings' || tab === 'app') return '내 설정';
        if (tab === 'family') return '가족·보호자 모드';
        return '오늘';
      }
      /* 현재 활성 탭 + 마지막으로 본 항목 ID를 읽어 통화 첫 인사를 만듭니다. */
      function contextGreeting() {
        var screen = screenName();
        var itemId = (typeof api.getLastItemId === 'function' ? api.getLastItemId() : null) || lastItemId || null;
        var title = '';
        if (itemId) {
          var st = api.getState();
          var list = (st && st.info && st.info.items) || [];
          for (var i = 0; i < list.length; i++) { if (list[i].id === itemId) { title = list[i].title; break; } }
          if (!title) itemId = null;
        }
        if (itemId) lastItemId = itemId;
        var text = title
          ? ('지금 보고 계신 ' + screen + ' 화면의 “' + title + '”에 대해 설명해 드릴게요. 어떤 점이 궁금하신가요?')
          : ('지금 보고 계신 ' + screen + '에 대해 설명해 드릴게요. 어떤 점이 궁금하신가요?');
        return { screen: screen, itemId: itemId, title: title, text: text };
      }
      function appendGreeting(text) {
        var bubble = api.el('div', { class: 'bubble' }, [
          api.el('div', { class: 'b-title', text: '지금 화면 안내' }),
          api.el('p', { text: text })
        ]);
        var msg = api.el('div', { class: 'ara-msg' }, [api.el('span', { class: 'msg-avatar', 'aria-hidden': 'true' }, [api.icon('i-spark', 'ico-sm')]), bubble]);
        $('#araLog').appendChild(msg);
        scrollLog();
      }
      function speakAndListen(greetText, fromGesture) {
        var go = function (force) {
          if (speakFailsafe) { clearTimeout(speakFailsafe); speakFailsafe = null; }
          if (force) {
            /* v3.3.1: 음성이 먹통인 기기에서 무음 대기하지 않도록, 걸린 TTS를 건너뛰고 바로 듣기 시작 */
            var st = getSynth(); try { if (st && (st.speaking || st.pending)) st.cancel(); } catch (eC) { /* ignore */ }
          }
          if (!voiceListening && !voiceRec && (araOpen || callMode) && !callMuted) startVoice(!!force);
        };
        if (!callSpeakerOn) { go(); return true; }
        var synth = getSynth();
        if (synth && typeof window.SpeechSynthesisUtterance === 'function') {
          try {
            /* v3.3.1: 발화 전에 인식(마이크)을 반드시 멈춰 자기 목소리 재인식·마이크 잠금 충돌을 막습니다 */
            if (voiceListening || voiceRec) { try { stopVoice(true); } catch (e0) { /* ignore */ } }
            var mySeq = ++speakSeq;
            var u = makeUtterance(greetText);
            var started = false, done = false;
            var startShortTimer = null;
            var fin = function () {
              if (done) return; done = true;
              if (speakFailsafe) { clearTimeout(speakFailsafe); speakFailsafe = null; }
              if (startShortTimer) { clearTimeout(startShortTimer); startShortTimer = null; }
              if (mySeq !== speakSeq) return;
              go();
            };
            u.onstart = function () { started = true; if (startShortTimer) { clearTimeout(startShortTimer); startShortTimer = null; } };
            u.onend = fin; u.onerror = fin;
            if (callMode) setVoiceState('speaking');
            var busy = isSynthBusy(synth);
            if (fromGesture && !busy) {
              /* v3.3.1: 통화 버튼 클릭(사용자 제스처) 순간에 첫 인사를 곧바로 발화 → Android Chrome 무음 차단·음성 잠금 해제 */
              try { synth.speak(u); speechUnlocked = true; } catch (e1) { fin(); return true; }
            } else {
              /* cancel 직후 바로 speak 하면 씹히는 Android Chrome 버그 방지: 필요할 때만 cancel + 80ms 간격 */
              if (busy) { try { synth.cancel(); } catch (e2) { /* ignore */ } }
              setTimeout(function () {
                if (mySeq !== speakSeq || done) return;
                try { synth.speak(u); } catch (e3) { fin(); }
              }, 80);
            }
            /* v3.3.1: speechSynthesis가 안 먹혀 onstart가 1.5초 안에 안 오면 무음 대기하지 않고 바로 듣기로 넘어갑니다 */
            startShortTimer = setTimeout(function () {
              startShortTimer = null;
              if (!started && !done) {
                done = true;
                if (speakFailsafe) { clearTimeout(speakFailsafe); speakFailsafe = null; }
                if (mySeq === speakSeq) go(true);
              }
            }, 1500);
            speakFailsafe = setTimeout(fin, Math.min(18000, 5000 + greetText.length * 70));
            return true;
          } catch (e) { /* fall through */ }
        }
        go();
        return true;
      }

      /* ===== v3.3 피클식 통화 풀스크린 (어두운 청록 단색 · 아바타·이름·타이머 · 스피커/종료/음소거) ===== */
      function callEl(id) { return document.getElementById(id); }
      function setCallStatus(txt) { var s = callEl('callStatus'); if (s) s.textContent = txt; }
      /* ===== v3.7.0 홀로그램 사라 무대 제어 — 3막(enter 1.2s → focus → exit 0.9s) · 걱정 빛(data-holo-mood) · 움직임 끄기 ===== */
      function holoMotionOn() {
        try { var v = api.store(HOLO_MOTION_KEY); return !(v === '0' || v === 'false'); } catch (e) { return true; }
      }
      function setHoloAct(act) { var scr = callEl('callScreen'); if (scr) scr.setAttribute('data-holo-act', act || 'none'); }
      function setHoloMood(mood) { var scr = callEl('callScreen'); if (scr) scr.setAttribute('data-holo-mood', (mood === 'care') ? 'care' : 'calm'); }
      function clearHoloTimers() {
        if (holoEnterTimer) { clearTimeout(holoEnterTimer); holoEnterTimer = null; }
        if (holoExitTimer) { clearTimeout(holoExitTimer); holoExitTimer = null; }
      }
      function fmtCallTime(sec) { var m = Math.floor(sec / 60), s = sec % 60; return m + ':' + (s < 10 ? '0' : '') + s; }
      function startCallClock() {
        stopCallClock();
        callSeconds = 0;
        var tm = callEl('callTimer'); if (tm) tm.textContent = '0:00';
        callTimerId = setInterval(function () {
          callSeconds += 1;
          var t2 = callEl('callTimer'); if (t2) t2.textContent = fmtCallTime(callSeconds);
        }, 1000);
      }
      function stopCallClock() { if (callTimerId) { clearInterval(callTimerId); callTimerId = null; } }
      function openCallScreen() {
        var scr = callEl('callScreen'); if (!scr) return;
        var cn = callEl('callName'); if (cn) cn.textContent = assistantName();
        callMinimized = false;
        scr.setAttribute('data-open', '1'); scr.setAttribute('aria-hidden', 'false');
        document.body.classList.add('in-call');
        /* v3.7.0 홀로그램 무대: 1막 등장(움직임 켜짐) → 1.3초 뒤 2막 집중 — 움직임 끄기면 연출 없이 정지 */
        clearHoloTimers();
        scr.removeAttribute('data-closing');
        var motion = holoMotionOn();
        scr.setAttribute('data-motion', motion ? 'on' : 'off');
        setHoloMood('calm');
        if (motion) {
          setHoloAct('enter');
          holoEnterTimer = setTimeout(function () {
            holoEnterTimer = null;
            if (scr.getAttribute('data-open') === '1') setHoloAct('focus');
          }, 1300);
        } else {
          setHoloAct('focus');
        }
        setCallStatus('연결 중…');
        var sp = callEl('callSpeaker'); if (sp) { sp.setAttribute('aria-pressed', callSpeakerOn ? 'true' : 'false'); sp.classList.toggle('off', !callSpeakerOn); }
        var mu = callEl('callMute'); if (mu) { mu.setAttribute('aria-pressed', callMuted ? 'true' : 'false'); mu.classList.toggle('on', callMuted); }
        var cons = callEl('callConsent'); if (cons && hasVoiceConsent()) cons.hidden = true;
      }
      function hideCallScreenOnly() {
        var scr = callEl('callScreen'); if (!scr) return;
        var wasOpen = scr.getAttribute('data-open') === '1';
        if (holoEnterTimer) { clearTimeout(holoEnterTimer); holoEnterTimer = null; }
        scr.setAttribute('data-open', '0'); scr.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('in-call');
        /* v3.7.0 3막 복귀: 빛줄기가 받침대 안으로 빨려 들어가 점이 톡 터지며 소등(0.9초) — 움직임 끄기면 바로 닫힘 */
        if (wasOpen && holoMotionOn()) {
          scr.setAttribute('data-closing', '1');
          setHoloAct('exit');
          if (holoExitTimer) clearTimeout(holoExitTimer);
          holoExitTimer = setTimeout(function () {
            holoExitTimer = null;
            scr.removeAttribute('data-closing');
            setHoloAct('none');
          }, 900);
        } else {
          scr.removeAttribute('data-closing');
          setHoloAct('none');
        }
      }
      function minimizeCall() {
        if (!callMode) return;
        callMinimized = true;
        hideCallScreenOnly();
        api.toast('통화 화면을 접었어요. 아래 통화 버튼을 누르면 다시 열려요');
      }
      function maximizeCall() {
        if (!callMode) return;
        callMinimized = false;
        openCallScreen();
        if (callMuted) setCallStatus('음소거됨 — 다시 말하려면 [음소거]를 눌러 주세요');
        else if (voiceListening) setCallStatus('말씀하세요…');
        else setCallStatus('통화 중 — 말씀하시면 듣고 답해 드려요');
      }
      function resetVoiceStateForCall() {
        voiceState = 'idle';
        voiceStateLog = ['idle'];
        try {
          document.body.setAttribute('data-voice-state', 'idle');
          var scr = callEl('callScreen'); if (scr) scr.setAttribute('data-voice-state', 'idle');
          var crit = callEl('callCritter'); if (crit) { crit.setAttribute('data-voice-state', 'idle'); crit.setAttribute('class', 'call-avatar kc-critter idle'); }
        } catch (e) { /* ignore */ }
      }
      function endCall() {
        var was = callMode;
        callMode = false;
        pendingGreeting = '';
        speakSeq += 1;
        quickEndCount = 0; voiceStartedAt = 0;
        if (speakFailsafe) { clearTimeout(speakFailsafe); speakFailsafe = null; }
        if (voiceRestartTimer) { clearTimeout(voiceRestartTimer); voiceRestartTimer = null; }
        stopCallClock();
        stopVoice(true);
        stopBridgeAudio();
        try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
        setVoiceState('idle');
        hideCallScreenOnly();
        var cons = callEl('callConsent'); if (cons) cons.hidden = true;
        hideCallTextBtn();
        var tm = callEl('callTimer'); if (tm) tm.textContent = '0:00';
        callSeconds = 0; callMinimized = false;
        updateVoiceUI(false);
        if (was) api.toast('통화를 끝냈어요');
      }
      function startCall() {
        if (callMode) { maximizeCall(); return true; }
        callMode = true;
        callMinimized = false;
        callMuted = false;
        callSpeakerOn = true;
        quickEndCount = 0; voiceStartedAt = 0;
        resetCallCtx(lastItemId || null);
        resetVoiceStateForCall();
        hideCallTextBtn();
        openCallScreen();
        startCallClock();
        var g = contextGreeting();
        appendGreeting(g.text);
        if (!voiceSupported()) {
          /* v3.3.1: 음성 미지원 브라우저 → 큰 [글로 물어보기] 버튼으로 바로 글 입력으로 이어지게 */
          setCallStatus('이 브라우저는 말로 통화하기 어려워요. [글로 물어보기]를 누르면 입력칸에 글로 물어볼 수 있어요.');
          showCallTextBtn();
          updateVoiceUI(false);
          return true;
        }
        if (!hasVoiceConsent()) {
          unlockSpeech(); /* 클릭 제스처 안에서 음성 잠금 해제 */
          pendingGreeting = g.text;
          var cons = callEl('callConsent'); if (cons) cons.hidden = false;
          setCallStatus('마이크 허락을 기다리는 중… 아래 [네, 말해볼게요]를 눌러 주세요');
          updateVoiceUI(false);
          return true;
        }
        updateVoiceUI(false);
        setCallStatus('연결 중…');
        /* v3.3.1: 클릭 핸들러 안에서 동기적으로 첫 인사 발화(제스처 발화 = 잠금 해제) */
        speakAndListen(g.text, true);
        return true;
      }
      function toggleCallMode() {
        if (callMode) { endCall(); return false; }
        return startCall();
      }
      function toggleCallSpeaker() {
        callSpeakerOn = !callSpeakerOn;
        var sp = callEl('callSpeaker');
        if (sp) { sp.setAttribute('aria-pressed', callSpeakerOn ? 'true' : 'false'); sp.classList.toggle('off', !callSpeakerOn); }
        if (!callSpeakerOn) {
          speakSeq += 1;
          try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
          if (callMode) setCallStatus('스피커 꺼짐 — 아라 목소리가 나오지 않아요');
          if (callMode && !voiceListening && !callMuted) startVoice();
        } else if (callMode) {
          setCallStatus('스피커 켜짐');
        }
      }
      function toggleCallMute() {
        callMuted = !callMuted;
        var mu = callEl('callMute');
        if (mu) { mu.setAttribute('aria-pressed', callMuted ? 'true' : 'false'); mu.classList.toggle('on', callMuted); }
        if (callMuted) {
          stopVoice(true);
          stopBridgeAudio();
          try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
          setVoiceState('idle');
          if (callMode) setCallStatus('음소거됨 — 다시 말하려면 [음소거]를 눌러 주세요');
        } else if (callMode && !voiceListening) {
          setCallStatus('말씀하세요…');
          startVoice();
        }
      }
      function toggleCallExpand() {
        var btn = callEl('callExpand');
        var scr = callEl('callScreen');
        /* v3.3.1: 전체화면 실패·미지원이 통화 흐름을 막지 않게 조용히 넘어갑니다 */
        try {
          if (!document.fullscreenElement) {
            if (scr && typeof scr.requestFullscreen === 'function') {
              var p = scr.requestFullscreen();
              if (p && typeof p.then === 'function') {
                p.then(function () {
                  if (btn) { btn.setAttribute('aria-pressed', 'true'); btn.setAttribute('aria-label', '통화 화면 원래대로'); }
                }).catch(function () { /* 전체화면 거부돼도 통화는 그대로 */ });
              }
            }
          } else if (typeof document.exitFullscreen === 'function') {
            var p2 = document.exitFullscreen();
            if (p2 && typeof p2.then === 'function') p2.catch(function () { /* ignore */ });
            if (btn) { btn.setAttribute('aria-pressed', 'false'); btn.setAttribute('aria-label', '통화 화면 크게 보기'); }
          }
        } catch (e) { /* ignore */ }
      }

      /* ===== v3.4 말하기 전체화면 모드 + v3.4.1 연속 티키타카 =====
         (상단 컬러 캐릭터 · 중앙 7막대 전축 이퀄라이저 · 하단 멈추기/닫기 · 본문 20px · 조회·기록 자동, 호출·발신·전송은 확인 1탭)
         v3.4.1: 말하기 창도 통화와 같은 단일 상태기계(idle→listening→thinking→speaking→listening)로 돌며,
         발화가 끝나면( onend 또는 무음 1.5s failsafe ) 250ms 뒤 자동으로 다시 듣기로 돌아갑니다.
         [말하기 멈추기] 또는 [닫기]를 누를 때까지 연속 티키타카가 이어집니다. */
      function vfEl(id) { return document.getElementById(id); }
      function setVfStatus(t) { var s = vfEl('vfStatus'); if (s) s.textContent = t; }
      function setVfBig(listening) {
        var tg = vfEl('vfToggle');
        if (tg) {
          var lab = listening ? '말하기 멈추기' : '말하기 시작';
          tg.classList.toggle('listening', !!listening);
          tg.setAttribute('aria-pressed', listening ? 'true' : 'false');
          tg.setAttribute('aria-label', listening ? '듣는 중 — 말하기 멈추기' : '말하기 시작');
          tg.setAttribute('title', listening ? '듣는 중 — 말하기 멈추기' : '말하기 시작');
          var lsp = vfEl('vfToggleLabel');
          if (lsp) lsp.textContent = lab;
        }
      }
      function vfSessionActive() { return !!(vfOpen && vfContinuous); }
      function syncVfButton() { setVfBig(vfSessionActive()); }
      function clearVfTimers() {
        if (vfRestartTimer) { clearTimeout(vfRestartTimer); vfRestartTimer = null; }
        if (vfSpeakFailsafe) { clearTimeout(vfSpeakFailsafe); vfSpeakFailsafe = null; }
        if (vfSpeakStartFailsafe) { clearTimeout(vfSpeakStartFailsafe); vfSpeakStartFailsafe = null; }
      }
      function cancelVfSpeech() {
        try {
          var sy = getSynth();
          if (sy && (sy.speaking || sy.pending)) sy.cancel();
        } catch (e) { /* ignore */ }
      }
      function stopVfVoice(abort) {
        try { if (vfRec && typeof vfRec.stop === 'function') { if (abort && vfRec.abort) vfRec.abort(); else vfRec.stop(); } } catch (e) { /* ignore */ }
        vfListening = false; vfRec = null;
        setVfState('idle');
      }
      /* [말하기 멈추기]·[닫기]·권한 거부 시 — 예약된 재듣기·발화·세션을 모두 안전하게 끝냅니다. */
      function endVfSession(msg) {
        vfContinuous = false;
        vfQuickEndCount = 0; vfStartedAt = 0;
        clearVfTimers();
        speakSeq += 1;
        cancelVfSpeech();
        stopBridgeAudio();
        stopVfVoice(true);
        setVfBig(false);
        if (typeof msg === 'string' && msg) setVfStatus(msg);
      }
      function scheduleVfListen(delay) {
        if (!vfOpen || !vfContinuous) return;
        if (vfRestartTimer) { clearTimeout(vfRestartTimer); vfRestartTimer = null; }
        vfRestartTimer = setTimeout(function () {
          vfRestartTimer = null;
          if (!vfOpen || !vfContinuous || vfListening || vfRec) return;
          var sy = getSynth();
          if (sy && isSynthBusy(sy)) { try { sy.cancel(); } catch (e) { /* ignore */ } }
          startVfListening();
        }, typeof delay === 'number' ? delay : 250);
      }
      function openVoiceFull() {
        var layer = vfEl('voiceFull'); if (!layer) return;
        vfContinuous = false;
        vfQuickEndCount = 0; vfStartedAt = 0;
        clearVfTimers();
        stopVfVoice(true);
        vfOpen = true;
        layer.setAttribute('data-open', '1'); layer.setAttribute('aria-hidden', 'false');
        document.body.classList.add('vf-open');
        try { if (!(history.state && history.state.kcVoiceFull)) history.pushState({ kcVoiceFull: true }, ''); } catch (e) { /* ignore */ }
        hideVfEmergency();
        hideVfConfirm();
        setVfStatus('아래 버튼을 누르고 말씀해 주세요');
        setVfBig(false);
        vfState = '';
        setVfState('idle');
        var b = vfEl('vfToggle'); if (b) { try { b.focus(); } catch (e) { /* ignore */ } }
      }
      function closeVoiceFull(skipHistory) {
        if (!vfOpen) return;
        vfContinuous = false;
        clearVfTimers();
        speakSeq += 1;
        cancelVfSpeech();
        stopBridgeAudio();
        vfOpen = false;
        stopVfVoice(true);
        setVfBig(false);
        var layer = vfEl('voiceFull'); if (layer) { layer.setAttribute('data-open', '0'); layer.setAttribute('aria-hidden', 'true'); }
        document.body.classList.remove('vf-open');
        if (!skipHistory) { try { if (history.state && history.state.kcVoiceFull) history.back(); } catch (e) { /* ignore */ } }
      }
      /* [말하기 시작] ↔ [말하기 멈추기] 토글 — 세션이 살아 있으면(듣기·생각·말하기) 언제든 멈출 수 있습니다. */
      function startVfVoice() {
        unlockSpeech(); /* 클릭 제스처 안에서 음성 잠금 해제 */
        if (vfContinuous) {
          endVfSession('멈췄어요. 다시 말하려면 버튼을 눌러 주세요');
          return;
        }
        if (!voiceSupported()) { setVfStatus('이 브라우저는 말로 묻기를 지원하지 않아요. 하단 입력칸에 글로 물어봐 주세요.'); return; }
        if (!hasVoiceConsent()) {
          closeVoiceFull(true);
          if (!araOpen) open(null);
          pendingVfStart = true; pendingGreeting = '';
          showVoiceConsent();
          return;
        }
        if (isSynthBusy(getSynth())) { setVfStatus('아라가 말하는 중이에요… 끝나면 다시 눌러 주세요'); return; }
        vfContinuous = true;
        resetBridgeHistory();
        syncVfButton();
        startVfListening();
      }
      /* 실제 인식 1회 시작 — 결과가 오면 thinking → showVfResult → speakVf → (onend/failsafe) → 250ms → 다시 여기로 */
      function startVfListening() {
        if (!vfOpen || !vfContinuous) return false;
        vfEmergencyHold = false;
        if (vfListening || vfRec) return false;
        if (!voiceSupported()) {
          vfContinuous = false; syncVfButton(); setVfState('idle');
          setVfStatus('이 브라우저는 말로 묻기를 지원하지 않아요. 하단 입력칸에 글로 물어봐 주세요.');
          return false;
        }
        if (!hasVoiceConsent()) {
          endVfSession('마이크 허락이 필요해요. 다시 눌러 허락해 주세요');
          return false;
        }
        try {
          var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
          var rec = new SR();
          rec.lang = 'ko-KR'; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
          vfRec = rec; vfListening = true; vfStartedAt = Date.now();
          syncVfButton();
          setVfState('listening');
          setVfStatus('듣고 있어요');
          rec.onresult = function (ev) {
            if (vfRec !== rec) return;
            var text = '';
            try {
              for (var i = 0; i < ev.results.length; i++) text += ev.results[i][0].transcript;
            } catch (e) { text = ''; }
            text = String(text || '').replace(/\s+/g, ' ').trim();
            var last = null;
            try { last = ev.results[ev.results.length - 1]; } catch (e) { last = null; }
            if (last && last.isFinal) {
              vfListening = false; vfRec = null; vfQuickEndCount = 0;
              setVfState('thinking');
              try { rec.stop(); } catch (e) { /* ignore */ }
              handleVfResult(text);
            }
          };
          rec.onerror = function (ev) {
            if (vfRec !== rec) return; /* 이미 결과 처리·중지된 인식기의 늦은 오류는 무시 */
            vfListening = false; vfRec = null;
            var code = ev && ev.error;
            if (code === 'aborted') { syncVfButton(); if (!vfContinuous) setVfState('idle'); return; }
            if (code === 'no-speech') {
              setVfStatus('말씀이 들리지 않았어요. 다시 말씀해 주세요.');
              setVfState('idle');
              if (vfContinuous) scheduleVfListen(600); else syncVfButton();
              return;
            }
            /* 권한 거부·네트워크·장치 오류 → 연속 세션을 안전하게 멈춤 */
            vfContinuous = false;
            clearVfTimers();
            syncVfButton();
            setVfState('idle');
            if (code === 'not-allowed' || code === 'service-not-allowed') setVfStatus('마이크 권한이 거부됐어요. 하단 입력칸에 글로 물어봐 주세요.');
            else if (code === 'audio-capture') setVfStatus('마이크를 찾지 못했어요. 다른 앱이 마이크를 쓰고 있는지 확인해 주세요.');
            else if (code === 'network') setVfStatus('음성 인식 연결이 잠시 안 돼요. 다시 말씀하시거나 글로 물어봐 주세요.');
            else setVfStatus('말씀을 알아듣지 못했어요. 다시 눌러 주세요.');
          };
          rec.onend = function () {
            if (vfRec !== rec) return; /* 결과 처리·중지로 이미 vfRec 을 비운 경우 */
            var was = vfListening;
            vfListening = false; vfRec = null;
            if (!was) return;
            setVfState('idle');
            if (vfContinuous && vfOpen) {
              /* Android Chrome 은 조용해지면 onend 가 옵니다 → 통화처럼 250ms 뒤 자동 재듣기.
                 다만 1.2초 안에 연속 4번 바로 끝나면(마이크 이상) 무한 재시작을 멈추고 안내합니다. */
              var now = Date.now();
              if (vfStartedAt && now - vfStartedAt < 1200) {
                if (!vfQuickEndCount || now - vfQuickEndWindowStart > 6000) { vfQuickEndCount = 0; vfQuickEndWindowStart = now; }
                vfQuickEndCount += 1;
              } else { vfQuickEndCount = 0; }
              if (vfQuickEndCount >= 4) {
                endVfSession('마이크가 계속 멈춰요. 잠시 뒤 다시 눌러 주세요.');
                return;
              }
              setVfStatus('말씀을 기다리고 있어요…');
              scheduleVfListen(250);
            } else {
              syncVfButton();
            }
          };
          rec.start();
          return true;
        } catch (e) {
          vfListening = false; vfRec = null;
          vfContinuous = false;
          syncVfButton(); setVfState('idle');
          setVfStatus('말하기를 시작하지 못했어요. 다시 눌러 주세요.');
          return false;
        }
      }
      function handleVfResult(text) {
        var q = String(text || '').trim();
        if (!q) {
          setVfStatus('말씀이 들리지 않았어요. 다시 말씀해 주세요.');
          setVfState('idle');
          if (vfContinuous) scheduleVfListen(250); else syncVfButton();
          return;
        }
        vfLastQuery = q;
        /* v3.6.1 응급 레드플래그(숨참·가슴 통증·지혈·출혈·피가 안 멈춰) — AI 상담을 건너뛰고 즉시 119 버튼을 띄웁니다. */
        if (isEmergencyRedFlag(q)) {
          setVfState('thinking');
          showVfResult({ intent: 'emergency', emergency: true, paragraphs: [VF_EMERGENCY_SPEECH], callReply: VF_EMERGENCY_SPEECH, chips: [] }, q);
          return;
        }
        if (!engine) initEngine();
        if (!engine) {
          setVfStatus('아라를 준비하고 있어요. 잠시 뒤 다시 해 주세요.');
          setVfState('idle');
          if (vfContinuous) scheduleVfListen(600);
          return;
        }
        setVfState('thinking');
        callCtx.lastItemId = lastItemId || callCtx.lastItemId || null;
        var resp = engine.ask(q, callCtx);
        localizeResp(resp);
        if (resp.itemId) { lastItemId = resp.itemId; callCtx.lastItemId = resp.itemId; }
        if (typeof api.emit === 'function') api.emit('ara:opened', { itemId: resp.itemId || null, consent: resp.consent || null });
        showVfResult(resp, q);
      }
      function speakVf(text) {
        var synth = getSynth();
        if (!synth || typeof window.SpeechSynthesisUtterance !== 'function' || !text) {
          setVfState('idle');
          if (vfEmergencyHold && vfOpen) { vfContinuous = false; setVfStatus('지금 바로 119에 전화해 주세요'); syncVfButton(); return; }
          if (vfContinuous && vfOpen) scheduleVfListen(250); else syncVfButton();
          return;
        }
        if (vfSpeakFailsafe) { clearTimeout(vfSpeakFailsafe); vfSpeakFailsafe = null; }
        if (vfSpeakStartFailsafe) { clearTimeout(vfSpeakStartFailsafe); vfSpeakStartFailsafe = null; }
        try {
          /* v3.3.1: 발화 전에 인식 정지 + 필요할 때만 cancel + 80ms 간격 */
          if (vfListening || vfRec) { vfListening = false; vfRec = null; }
          var mySeq = ++speakSeq;
          var u = makeUtterance(text);
          var busy = isSynthBusy(synth);
          if (busy) { try { synth.cancel(); } catch (e1) { /* ignore */ } }
          setVfState('speaking');
          var done = false, started = false;
          var finish = function () {
            if (done) return; done = true;
            if (vfSpeakFailsafe) { clearTimeout(vfSpeakFailsafe); vfSpeakFailsafe = null; }
            if (vfSpeakStartFailsafe) { clearTimeout(vfSpeakStartFailsafe); vfSpeakStartFailsafe = null; }
            if (mySeq !== speakSeq) return;
            setVfState('idle');
            /* v3.6.1: 응급 119 안내 뒤에는 119 버튼에 집중하도록 자동 재듣기를 멈추고 안내 문구를 유지합니다. */
            if (vfEmergencyHold && vfOpen) { vfContinuous = false; setVfStatus('지금 바로 119에 전화해 주세요'); syncVfButton(); return; }
            /* v3.4.1: 답변 speak()가 끝나면(onend 또는 failsafe) idle로 죽지 않고 250ms 뒤 자동 재듣기 */
            if (vfContinuous && vfOpen) scheduleVfListen(250); else syncVfButton();
          };
          u.onstart = function () { started = true; if (vfSpeakStartFailsafe) { clearTimeout(vfSpeakStartFailsafe); vfSpeakStartFailsafe = null; } };
          u.onend = finish; u.onerror = finish;
          vfSpeakFailsafe = setTimeout(finish, Math.min(18000, 5000 + String(text).length * 70));
          vfSpeakStartFailsafe = setTimeout(function () {
            vfSpeakStartFailsafe = null;
            if (!started && !done) finish();
          }, 1500);
          setTimeout(function () {
            if (mySeq !== speakSeq || done) return;
            try { synth.speak(u); } catch (e2) { finish(); }
          }, 80);
        } catch (e) {
          setVfState('idle');
          if (vfEmergencyHold && vfOpen) { vfContinuous = false; setVfStatus('지금 바로 119에 전화해 주세요'); syncVfButton(); return; }
          if (vfContinuous && vfOpen) scheduleVfListen(250); else syncVfButton();
        }
      }
      /* ===== v3.6.1 응급 119 즉시 카드 + 확인 1탭 박스 (긴 답변 글자함 vfResult 대체) =====
         - 응급 레드플래그: 숨참·숨이 차·가슴 통증·가슴 아파·지혈·출혈·피가 안 멈춰. AI 상담을 건너뛰고 119 버튼을 바로 띄웁니다.
           (안내 문구는 투석실 의료진 검수를 권장합니다.) */
      var VF_EMERGENCY_SPEECH = '지금 바로 119에 전화하세요. 숨이 차거나 가슴이 아프고 피가 멈추지 않으면 혼자 계시지 말고 바로 119에 전화해 주세요.';
      /* 2026-12-22 보강: '숨이 너무 차요'처럼 사이에 부사(너무·많이·자꾸…)가 끼어도 잡는다('숨이 안 차요' 같은 부정은 제외).
         '숨이 가빠요·가쁩·막혀요·숨쉬기 힘들어요' 추가. worker·ara.js·ai-brain.js와 같은 정규식. */
      var EMERGENCY_REDFLAG_RE = /(숨이?\s*(?:(?!안\s|못\s)[가-힣]{1,5}\s+){0,2}(?:차|참)|숨이?\s*가[파빠프쁘쁩]|숨이?\s*막[혀히]|숨\s*쉬기?가?\s*힘들|가슴\s*(이\s*)?(통증|아[파프])|지혈|출혈|피가?\s*(?:안|못)\s*(?:멈|멎)|쓰러[졌지]|의식이?\s*없|호흡\s*곤란)/;
      function isEmergencyRedFlag(text) {
        var q = String(text == null ? '' : text);
        if (EMERGENCY_REDFLAG_RE.test(q)) return true;
        return !!(window.KongCareAra && typeof window.KongCareAra.isEmergencyText === 'function' && window.KongCareAra.isEmergencyText(q));
      }
      function hideVfConfirm() {
        var box = vfEl('vfConfirmBox');
        if (box) { box.hidden = true; api.clearNode(box); }
      }
      function hideVfEmergency() {
        var box = vfEl('vfEmergency');
        if (box) box.hidden = true;
        vfEmergencyHold = false;
      }
      function showVfEmergency() {
        hideVfConfirm();
        var box = vfEl('vfEmergency');
        if (box) box.hidden = false;
        var call = vfEl('vfEmergencyCall');
        if (call) call.setAttribute('href', 'tel:119');
        setVfStatus('지금 바로 119에 전화해 주세요');
      }
      function showVfResult(resp, q) {
        var q2 = String(q || '');
        var emergency = !!(resp && resp.emergency) || isEmergencyRedFlag(q2);
        if (emergency) {
          showVfEmergency();
          vfEmergencyHold = true;
          vfContinuous = false;
          syncVfButton();
          var emText = (resp && resp.paragraphs && resp.paragraphs[0]) ? resp.paragraphs[0] : VF_EMERGENCY_SPEECH;
          try {
            voiceTurn(q2, { intent: 'emergency', emergency: true, callReply: emText, paragraphs: [emText] }, 'vf', vfAfterSpeech);
          } catch (e) {
            setVfState('idle');
            if (vfContinuous && vfOpen) scheduleVfListen(250);
          }
          return;
        }
        hideVfEmergency();
        hideVfConfirm();
        var box = vfEl('vfConfirmBox');
        var telChip = null, taxiChip = null, homeChip = null;
        (resp.chips || []).forEach(function (c) {
          if (!c) return;
          if (c.kind === 'tel' && !telChip) telChip = c;
          if (c.kind === 'action' && c.action === 'open-taxi' && !taxiChip) taxiChip = c;
          if (c.kind === 'action' && c.action === 'go-home' && !homeChip) homeChip = c;
        });
        if ((resp.consent || telChip || homeChip || taxiChip) && box) {
          /* 호출·발신·전송은 자동 실행 0 — 한 줄 안내 + 확인 버튼 1탭만 보여 줍니다. */
          box.hidden = false;
          var sayLine = callReplyText(resp);
          if (sayLine) box.appendChild(api.el('p', { class: 'vf-res-say', text: sayLine }));
          box.appendChild(api.el('p', { class: 'vf-hint', text: '조회와 기록은 바로 보여 드렸어요. 전화·호출·보내시려면 아래 확인 버튼을 한 번만 눌러 주세요.' }));
          if (resp.consent) {
            var b1 = api.el('button', { type: 'button', class: 'btn vf-confirm', id: 'vfConfirm', text: '네, 보낼게요' });
            b1.addEventListener('click', function () {
              closeVoiceFull(true);
              if (!araOpen) open(null);
              send(q);
            });
            box.appendChild(b1);
          } else if (telChip) {
            box.appendChild(api.el('a', { class: 'btn vf-confirm', id: 'vfConfirm', href: 'tel:' + String(telChip.tel).replace(/[^0-9+]/g, '') }, ['네, ' + telChip.label + ' 전화할게요']));
          } else if (homeChip) {
            var b2 = api.el('button', { type: 'button', class: 'btn vf-confirm', id: 'vfConfirm', text: '네, 집에 가자 준비할게요' });
            b2.addEventListener('click', function () { closeVoiceFull(true); close(); api.openTaxiHome(); });
            box.appendChild(b2);
          } else if (taxiChip) {
            var b3 = api.el('button', { type: 'button', class: 'btn vf-confirm', id: 'vfConfirm', text: '네, 콜택시 준비할게요' });
            b3.addEventListener('click', function () { closeVoiceFull(true); close(); api.openTaxiDest(taxiChip.dest || {}); });
            box.appendChild(b3);
          }
          setVfState('idle');
          /* 확인 버튼을 보여 준 뒤에도 말하기 창은 끊기지 않고 다시 듣기로 돌아갑니다 */
          if (vfContinuous && vfOpen) scheduleVfListen(250);
          return;
        }
        /* 일반 안내는 긴 글자함 없이 목소리로만 1~2문장(≤90자) 말합니다 — 브리지 ON이면 집 PC 목소리·응답. */
        try {
          voiceTurn(q, resp, 'vf', vfAfterSpeech);
        } catch (e) {
          setVfState('idle');
          if (vfContinuous && vfOpen) scheduleVfListen(250);
        }
      }

      function onVoiceButton() {
        unlockSpeech(); /* 클릭 제스처 안에서 음성 잠금 해제 */
        openVoiceFull();
        return true;
      }

      function initEngine() {
        var st = api.getState();
        if (typeof KongCareAra === 'undefined' || !st || !st.info) { engine = null; return; }
        var knowledge = st.knowledge || { items: {}, guardrails: { medical: [] }, global: {}, suggestedQuestions: [] };
        engine = KongCareAra.createEngine(knowledge, st.info, { assistantName: assistantName() });
      }

      function scrollLog() {
        var sc = $('#araScroll');
        if (sc) sc.scrollTop = sc.scrollHeight;
      }
      function appendUserBubble(text) {
        var msg = api.el('div', { class: 'ara-msg user' }, [api.el('div', { class: 'bubble', text: text })]);
        $('#araLog').appendChild(msg);
        scrollLog();
      }
      function appendAraBubble(resp) {
        if (!(resp && resp.emergency)) setHoloMood('calm'); /* v3.7.0: 평소 답에서는 에메랄드 빛으로 되돌림 */
        var bubble = api.el('div', { class: 'bubble' });
        if (resp.title) bubble.appendChild(api.el('div', { class: 'b-title', text: resp.title }));
        if (resp.subtitle) bubble.appendChild(api.el('p', { class: 'b-sub', text: resp.subtitle }));
        (resp.paragraphs || []).forEach(function (p) { if (p) bubble.appendChild(api.el('p', { text: p })); });
        if (resp.money) {
          bubble.appendChild(api.el('div', { class: 'b-money' }, [api.el('span', { text: '받는 금액' }), api.el('strong', { text: resp.money })]));
        }
        if (resp.where) {
          bubble.appendChild(api.el('div', { class: 'b-where' }, [api.el('span', { text: '어디서' }), api.el('div', { text: resp.where })]));
        }
        if (resp.bulletLabel) bubble.appendChild(api.el('div', { class: 'b-label', text: resp.bulletLabel }));
        if (resp.bullets && resp.bullets.length) {
          var ul = api.el('ul', { class: 'b-list' });
          resp.bullets.forEach(function (b) { ul.appendChild(api.el('li', null, [api.icon('i-check'), api.el('span', { text: b })])); });
          bubble.appendChild(ul);
        }
        /* v3.6.3: 129 안내가 note 와 따뜻한 1줄에 겹쳐 두 문단으로 보이지 않게 한 줄만 표시합니다. */
        var noteText = String(resp.note || '').trim();
        var warmText = resp.warm ? WARM_LINE : '';
        if (noteText && warmText && /(129\s*[·,]\s*주민센터|주민센터\s*\(129\)|일상을 돕는 도우미이니)/.test(noteText)) warmText = '';
        if (noteText) bubble.appendChild(api.el('p', { class: 'b-note', text: noteText }));
        if (warmText) bubble.appendChild(api.el('p', { class: 'b-warm', text: warmText }));
        if (resp.links && resp.links.length) {
          var linksWrap = api.el('div', { class: 'b-links' });
          resp.links.forEach(function (l) {
            linksWrap.appendChild(api.el('div', { class: 'b-links-row' }, [
              api.el('a', { class: 'b-link', href: l.url, target: '_blank', rel: 'noopener noreferrer' }, [
                api.el('span', { text: l.label }), api.el('span', { class: 'go', 'aria-hidden': 'true', text: '↗' })
              ]),
              api.el('button', { type: 'button', class: 'b-qr', dataset: { qr: l.url, qrLabel: l.label }, attrs: { 'aria-label': l.label + ' QR 코드 보기' } }, 'QR')
            ]));
          });
          bubble.appendChild(linksWrap);
        }
        var msg = api.el('div', { class: 'ara-msg' + (resp.emergency ? ' emergency' : '') }, [
          api.el('span', { class: 'msg-avatar', 'aria-hidden': 'true' }, [api.icon('i-spark', 'ico-sm')]),
          bubble
        ]);
        $('#araLog').appendChild(msg);
        if (resp.consent) {
          var cmsg = buildConsentMsg(resp.consent);
          $('#araLog').appendChild(cmsg);
          scrollLog();
          // 큰 동의 창은 제목부터 보이게 윗부분을 맞춰 스크롤
          if (cmsg.scrollIntoView) { try { cmsg.scrollIntoView({ block: 'start' }); } catch (e) { /* ignore */ } }
          return;
        }
        scrollLog();
      }

      /* v3.6.1 응급 119 즉시 카드 — 숨참·가슴 통증·지혈 안 되는 출혈 등 위험 신호가 들어오면 AI 상담 대신 바로 119 버튼을 띄웁니다.
         (안내 문구는 투석실 의료진 검수를 권장합니다.) */
      function appendEmergencyCard(resp) {
        setHoloMood('care'); /* v3.7.0: 응급 답에서는 홀로그램 무대 빛이 에메랄드→앰버/코랄 */
        var text = (resp && resp.paragraphs && resp.paragraphs[0]) ? resp.paragraphs[0] : '지금 바로 119에 전화하거나 응급실로 가세요. 혼자 계시면 문을 열어 두고 기다리세요.';
        var card = api.el('div', { class: 'ara-emerg-card', attrs: { role: 'alert' } });
        card.appendChild(api.el('p', { class: 'ara-emerg-title', text: '지금 바로 119에 전화해 주세요' }));
        card.appendChild(api.el('p', { class: 'ara-emerg-text', text: text }));
        card.appendChild(api.el('a', { class: 'ara-emerg-call', attrs: { href: 'tel:119' } }, ['119 전화하기']));
        var msg = api.el('div', { class: 'ara-msg emergency' }, [card]);
        var log = $('#araLog');
        if (log) { log.appendChild(msg); scrollLog(); }
        return msg;
      }

      /* ===== 1방 큰 동의 창 — 큰 글씨·고대비, [네, 허락할게요] 1클릭으로만 실행 ===== */
      function buildConsentMsg(consent) {
        var card = api.el('div', { class: 'ara-consent', dataset: { consentKind: consent.kind } });
        var heading = api.el('h3', { class: 'consent-heading', text: consent.heading || '허락할까요?' });
        var why = api.el('p', { class: 'consent-why', text: consent.why || '' });
        var detail = api.el('p', { class: 'consent-detail', text: consent.detail || '' });
        var allow = api.el('button', { type: 'button', class: 'consent-allow', attrs: { 'aria-label': consent.allowLabel || '네, 허락할게요' } }, [consent.allowLabel || '네, 허락할게요']);
        var deny = api.el('button', { type: 'button', class: 'consent-deny' }, [consent.denyLabel || '아니요, 나중에요']);
        card.appendChild(heading);
        card.appendChild(why);
        card.appendChild(detail);
        card.appendChild(api.el('div', { class: 'consent-actions' }, [allow, deny]));

        function finish(ok) {
          api.clearNode(card);
          if (!ok) {
            card.appendChild(api.el('h3', { class: 'consent-heading', text: '괜찮아요. 보내지 않았어요' }));
            card.appendChild(api.el('p', { class: 'consent-why', text: '허락하지 않으면 아무것도 보내거나 연결하지 않아요. 필요할 때 다시 물어보세요.' }));
            api.toast('보내지 않았어요');
            return;
          }
          var granted = api.grantConsent(consent.kind);
          if (!granted) {
            card.appendChild(api.el('h3', { class: 'consent-heading', text: '허락을 저장하지 못했어요' }));
            card.appendChild(api.el('p', { class: 'consent-why', text: '브라우저 저장 공간이 막혀 있으면 보낼 수 없어요.' }));
            return;
          }
          api.toast('허락했어요');
          if (consent.kind === 'ai-connect') {
            var choice = consent.targetHint || 'pickle';
            api.applyAiChoice(choice, { silent: true });
            card.appendChild(api.el('h3', { class: 'consent-heading', text: '허락했어요' }));
            card.appendChild(api.el('p', { class: 'consent-why', text: '아래 공식 스토어에서 직접 확인해 주세요. 콩케어는 대신 설치하거나 기록을 보내지 않아요.' }));
            var links = api.getAiChoiceLinks(choice) || [];
            var box = api.el('div', { class: 'consent-store-links' });
            links.forEach(function (l) {
              box.appendChild(api.el('a', { class: 'consent-store-link', href: l.href, target: '_blank', rel: 'noopener noreferrer' }, [l.label, ' ↗']));
            });
            card.appendChild(box);
            card.appendChild(api.el('div', { class: 'consent-actions' }, [
              api.el('button', { type: 'button', class: 'consent-allow', dataset: { act: 'consent-open-app' } }, '내 설정에서 보기')
            ]));
          } else {
            card.appendChild(api.el('h3', { class: 'consent-heading', text: '허락했어요' }));
            card.appendChild(api.el('p', { class: 'consent-why', text: '아래에서 보낼 사람을 누르면 문자 앱이 열리며 문구가 미리 채워져요. 보내기는 문자 앱에서 내가 마저 눌러요.' }));
            var targets = api.familyTargetNodes({ mode: 'both', hint: consent.targetHint });
            (targets || []).forEach(function (n) { card.appendChild(n); });
            card.appendChild(api.el('p', { class: 'consent-detail', text: '민감한 진단명·병원 기록은 담지 않았어요. 투석 요일·오늘 복약 체크·복지 서류 목록만 보내요.' }));
          }
        }
        allow.addEventListener('click', function () { finish(true); });
        deny.addEventListener('click', function () { finish(false); });
        return api.el('div', { class: 'ara-msg consent-msg' }, [card]);
      }

      function setChips(chips) {
        var box = $('#araChips');
        if (!box) return;
        api.clearNode(box);
        (chips || []).forEach(function (c) {
          if (!c || c.action === 'show-links') return;
          if (c.kind === 'tel') {
            box.appendChild(api.el('a', { class: 'ara-chip tel', href: 'tel:' + String(c.tel).replace(/[^0-9+]/g, '') }, [api.icon('i-phone', 'ico-sm'), c.label]));
            return;
          }
          var cls = 'ara-chip' + (c.kind === 'action' && c.action === 'open-calc' ? ' primary' : '');
          var btn = api.el('button', { type: 'button', class: cls, dataset: { chipKind: c.kind || 'ask' } }, [c.label]);
          btn.addEventListener('click', function () {
            if (c.kind === 'ask') { send(c.text || c.label); return; }
            if (c.kind === 'action') {
              if (c.action === 'open-calc') {
                close();
                if (KongCareCore.isEnabled('welfare-calc')) {
                  api.setTab('calc');
                  api.toast('계산기에 값을 넣고 계산해 보세요');
                } else {
                  api.toast('복지 계산기 블록이 꺼져 있어요. 내 설정 → 자세한 설정 → 블록 관리에서 켤 수 있어요.');
                }
              } else if (c.action === 'open-install') {
                close();
                api.showInstallSheet('ara');
              } else if (c.action === 'contact') {
                send('상담 전화번호 알려줘');
              } else if (c.action === 'open-item' && c.itemId) {
                open(c.itemId);
              } else if (c.action === 'open-family') {
                close();
                api.setTab('family');
              } else if (c.action === 'open-taxi') {
                close();
                api.openTaxiDest(c.dest || {});
              } else if (c.action === 'go-home') {
                close();
                api.openTaxiHome();
              } else if (c.action === 'open-dialysis') {
                close();
                api.openDialysis();
              } else if (c.action === 'open-town') {
                close();
                api.openTown();
              }
            }
          });
          box.appendChild(btn);
        });
      }
      function send(text, opts) {
        var q = String(text || '').trim();
        if (!q) return null;
        // 숫자(1·2·3)만 입력하면 화면 안내의 '다음 창' 번호로 인식해 바로 이동합니다.
        if (/^[1-9]\s*번?$/.test(q) && typeof api.handleGuideNumber === 'function') {
          if (api.handleGuideNumber(q)) return null;
        }
        if (!engine) initEngine();
        if (!engine) { api.toast('아라를 준비하고 있어요.'); return null; }
        callCtx.lastItemId = lastItemId || callCtx.lastItemId || null;
        var resp = engine.ask(q, callCtx);
        localizeResp(resp);
        if (resp.itemId) { lastItemId = resp.itemId; callCtx.lastItemId = resp.itemId; }
        /* v3.6: 글 대화에서 대화 흐름(smalltalk·chatFlow·unknown)이고 무료 AI 두뇌가 켜져 있으면
           무료 AI 답을 먼저 시도하고, 실패하면 이미 계산해 둔 로컬 응답을 그대로 보여 줍니다. */
        if (!(opts && opts.viaVoice) && aiBrainActive() && isConversationalIntent(resp.intent)) {
          appendUserBubble(q);
          var thinkNode = appendThinkingBubble();
          if (typeof api.emit === 'function') api.emit('ara:opened', { itemId: resp.itemId || null, consent: null });
          aiBrainTurn(q, resp, function (outResp, source, meta) {
            removeNode(thinkNode);
            if (source !== 'cloud' && resp.intent === 'unknown' && !(meta && meta.reason === 'disabled')) {
              /* aiBrainTurn 이 이미 큐에 넣었으므로 중복 방지 */
            }
            appendAraBubble(outResp);
            setChips(outResp.chips || []);
            scrollLog();
          });
          return resp;
        }
        if (resp.intent === 'unknown' && !(opts && opts.viaVoice)) enqueueShadow(q, 'local'); /* 음성은 voiceTurn 이 폴백일 때만 적재 */
        appendUserBubble(q);
        appendAraBubble(resp);
        if (resp.emergency) appendEmergencyCard(resp); /* v3.6.1: 응급 레드플래그 → AI 상담 대신 즉시 119 버튼 */
        setChips(resp.chips || []);
        if (typeof api.emit === 'function') {
          api.emit('ara:opened', { itemId: resp.itemId || null, consent: resp.consent || null });
        }
        if (opts && opts.viaVoice) {
          if (callMode) {
            /* v3.5 통화: 짧은 되묻기 + (켰을 때만) 집 PC 사람 목소리 브리지, 실패 시 0ms 로컬 복귀 */
            voiceTurn(q, resp, 'call', afterVoiceSpeech);
          } else {
            var spoke = speakResponse(resp, afterVoiceSpeech);
            if (!spoke) afterVoiceSpeech();
          }
        }
        return resp;
      }
      function open(itemId) {
        if (!engine) initEngine();
        if (!engine) { api.toast('아라를 준비하고 있어요. 잠시 뒤 다시 눌러 주세요.'); return; }
        araOpen = true;
        var back = $('#araBack');
        back.setAttribute('data-open', '1');
        back.setAttribute('aria-hidden', 'false');
        api.refreshBodyLock();
        var log = $('#araLog');
        if (itemId) {
          lastItemId = itemId;
          callCtx.lastItemId = itemId; callCtx.lastTopic = itemId;
          var resp = engine.openForItem(itemId);
          localizeResp(resp);
          api.clearNode(log);
          if (resp) {
            appendAraBubble(resp);
            setChips(resp.chips || []);
            var sc0 = $('#araScroll'); if (sc0) sc0.scrollTop = 0;
          }
        } else if (!log.children.length) {
          lastItemId = null;
          var hello = engine.ask('안녕', { lastItemId: null });
          localizeResp(hello);
          appendAraBubble(hello);
          setChips(hello.chips || []);
        }
        if (typeof api.emit === 'function') api.emit('ara:opened', { itemId: itemId || null, consent: null });
        var closeBtn = $('#araClose');
        if (closeBtn) closeBtn.focus();
      }
      function close() {
        araOpen = false;
        if (callMode) endCall();
        if (vfOpen) closeVoiceFull(true);
        if (voiceListening) stopVoice(true);
        updateVoiceUI(false);
        var back = $('#araBack');
        if (back) {
          back.setAttribute('aria-hidden', 'true');
          back.setAttribute('data-open', '0');
        }
        api.refreshBodyLock();
      }
      function isOpen() { return araOpen; }

      /* ===== v3.4 절전 복귀 — 화면이 다시 보이면 멈춘 인식·발화를 정리하고 200ms 뒤 자동 재듣기 ===== */
      function recoverVoiceOnResume() {
        if (!callMode || callMuted) return false;
        if (voiceListening || voiceRec) { try { stopRec(true); } catch (e) { /* ignore */ } }
        if (isSynthBusy(getSynth())) {
          speakSeq += 1;
          try { getSynth().cancel(); } catch (e2) { /* ignore */ }
        }
        if (voiceRestartTimer) { clearTimeout(voiceRestartTimer); voiceRestartTimer = null; }
        if (voiceState !== 'listening') setVoiceState('idle');
        setTimeout(function () {
          if (!callMode || callMuted) return;
          if (!voiceListening && !voiceRec) startVoice(true);
        }, 200);
        return true;
      }
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState !== 'visible') return;
        if (callMode) { try { recoverVoiceOnResume(); } catch (e) { /* ignore */ } }
        if (vfOpen && vfContinuous) {
          /* v3.4.1: 말하기 창 절전 복귀 — 멈춘 인식·발화를 정리하고 250ms 뒤 자동 재듣기 */
          try { if (vfRec && typeof vfRec.abort === 'function') vfRec.abort(); } catch (e4) { /* ignore */ }
          vfListening = false; vfRec = null;
          clearVfTimers();
          speakSeq += 1;
          cancelVfSpeech();
          setVfState('idle');
          scheduleVfListen(250);
        }
      });

      // 이벤트 바인딩 (v3.3.1: 요소 하나가 비어도 통화 버튼까지 바인딩이 끊기지 않게 안전 부착)
      function onEl(sel, ev, fn) { var node = $(sel); if (node && typeof node.addEventListener === 'function') node.addEventListener(ev, fn); return node; }
      var abtn = $('#araBtn'); if (abtn) abtn.addEventListener('click', function () { open(null); });
      onEl('#araDockVoice', 'click', onVoiceButton);
      onEl('#araDockCall', 'click', toggleCallMode);
      onEl('#araCallBtn', 'click', toggleCallMode);
      onEl('#araVoiceBtn', 'click', onVoiceButton);
      /* v3.3 통화 풀스크린 버튼 */
      onEl('#callEnd', 'click', endCall);
      onEl('#callMin', 'click', minimizeCall);
      onEl('#callExpand', 'click', toggleCallExpand);
      onEl('#callSpeaker', 'click', toggleCallSpeaker);
      onEl('#callMute', 'click', toggleCallMute);
      onEl('#callTextBtn', 'click', function () {
        endCall();
        if (!araOpen) open(null);
        var inp = $('#araInput'); if (inp && inp.focus) { try { inp.focus(); } catch (e) { /* ignore */ } }
      });
      onEl('#callConsentAllow', 'click', function () {
        grantVoiceConsent();
        var cons = $('#callConsent'); if (cons) cons.hidden = true;
        var g = pendingGreeting; pendingGreeting = '';
        api.toast('말로 통화를 시작해요');
        if (g) speakAndListen(g, true); else startVoice();
      });
      onEl('#callConsentDeny', 'click', function () {
        var cons = $('#callConsent'); if (cons) cons.hidden = true;
        appendVoiceNotice('괜찮아요. 마이크 없이도 질문 단추나 입력창에 글로 물어볼 수 있어요.');
        endCall();
        if (!araOpen) open(null);
        api.toast('괜찮아요. 입력칸에 글로 물어보세요');
      });
      /* v3.3 말하기 전체화면 버튼 */
      onEl('#vfToggle', 'click', startVfVoice);
      onEl('#vfDone', 'click', function () { closeVoiceFull(); });
      window.addEventListener('popstate', function () { if (vfOpen) closeVoiceFull(true); });
      document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape') return;
        if (vfOpen) { closeVoiceFull(); return; }
        if (callMode && !callMinimized) minimizeCall();
      });
      var gToggle = $('#araGuideToggle');
      if (gToggle) gToggle.addEventListener('click', function () {
        var body = $('#araGuideBody');
        if (!body) return;
        var openNow = body.hidden;
        body.hidden = !openNow;
        gToggle.setAttribute('aria-expanded', openNow ? 'true' : 'false');
        gToggle.textContent = openNow ? '접기' : '펼치기';
      });
      var dockForm = $('#araDockForm');
      if (dockForm) dockForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var di = $('#araDockInput');
        var val = di ? di.value : '';
        if (!String(val).trim()) { if (di && di.focus) { try { di.focus(); } catch (err) { /* ignore */ } } return; }
        if (di) di.value = '';
        if (!araOpen) open(null);
        send(val);
      });
      onEl('#araClose', 'click', close);
      onEl('#araBack', 'click', function (e) { if (e.target === $('#araBack')) close(); });
      onEl('#araForm', 'submit', function (e) {
        e.preventDefault();
        var inp = $('#araInput');
        var val = inp ? inp.value : '';
        if (!String(val).trim()) return;
        if (inp) inp.value = '';
        send(val);
      });

      api.on('data:changed', function () { initEngine(); });
      api.on('assistant:renamed', function () { initEngine(); updateVoiceUI(voiceListening); });
      api.on('voicebridge:changed', function () { resetBridgeRuntime(); if (bridgeActive()) ensureBridge(); });
      api.on('aiBrain:changed', function () { resetAiBrainRuntime(); if (aiBrainActive()) ensureAiBrain(); });
      initEngine();

      return {
        open: open,
        close: close,
        send: send,
        isOpen: isOpen,
        startVoice: startVoice,
        stopVoice: stopVoice,
        toggleCallMode: toggleCallMode,
        startCall: startCall,
        endCall: endCall,
        openCallScreen: openCallScreen,
        minimizeCall: minimizeCall,
        openVoiceFull: openVoiceFull,
        closeVoiceFull: closeVoiceFull,
        startVfVoice: startVfVoice,
        handleVfResult: handleVfResult,
        isCallMode: function () { return callMode; },
        isVoiceFullOpen: function () { return vfOpen; },
        isVfContinuous: function () { return vfContinuous; },
        getVfState: function () { return vfState; },
        contextGreeting: contextGreeting,
        screenName: screenName,
        voiceSupported: voiceSupported,
        hasVoiceConsent: hasVoiceConsent,
        canUseVoice: canUseVoice,
        handleVoiceResult: handleVoiceResult,
        buildSpeechText: buildSpeechText,
        speakResponse: speakResponse,
        grantVoiceConsent: grantVoiceConsent,
        disable: function () { close(); endCall(); closeVoiceFull(true); },
        getLastItemId: function () { return lastItemId; },
        getVoiceState: function () { return voiceState; },
        getVoiceStateLog: function () { return voiceStateLog.slice(); },
        getCallContext: function () { return { lastTopic: callCtx.lastTopic || null, lastIntent: callCtx.lastIntent || null, lastTel: callCtx.lastTel || null, lastPlace: callCtx.lastPlace || null, lastItemId: callCtx.lastItemId || null, pendingDetail: callCtx.pendingDetail ? ((callCtx.pendingDetail.chunks || []).length - (callCtx.pendingDetail.index || 0)) : 0 }; },
        getBridgeState: function () {
          var st = null; try { st = voiceBridge && voiceBridge.getState ? voiceBridge.getState() : null; } catch (e) { st = null; }
          return { active: bridgeActive(), last: bridgeLast, circuit: st ? st.circuit : 'closed', failures: st ? st.failures : 0, lastStatus: bridgeLastStatus };
        },
        resetBridge: function () { resetBridgeRuntime(); },
        getAiBrainState: function () {
          var st = null; try { st = aiBrain && aiBrain.getState ? aiBrain.getState() : null; } catch (e) { st = null; }
          var sq = (window.KongCareShadowQueue && typeof window.KongCareShadowQueue.stats === 'function') ? window.KongCareShadowQueue.stats() : null;
          return { active: aiBrainActive(), last: aiBrainLast, circuit: st ? st.circuit : 'closed', failures: st ? st.failures : 0, shadow: sq };
        },
        resetAiBrain: function () { resetAiBrainRuntime(); },
        getBrainHistory: function () { return brainHistory.slice(); },
        recoverVoiceOnResume: recoverVoiceOnResume,
        stopRec: stopRec,
        callReplyOf: function (resp) { return callReplyText(resp); }
      };
    }
  });
})();
