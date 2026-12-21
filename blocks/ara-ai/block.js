/* 블록: AI 아라 (ARA-01) — 로컬 규칙+사전지식 복지 도우미 UI
 * - 의존: js/ara.js (window.KongCareAra), data/ara_knowledge.json, data/info.json
 * - 외부 AI·서버 호출 없음. 의료 진단·처방·수치 판정·약 조절은 가드레일로 거절합니다.
 * - v3.1: 가족 공유·외부 AI 연결 요청은 바텀시트 안 '1방 큰 동의 창'(큰 글씨·고대비·[네, 허락할게요])을 거쳐야 실행됩니다.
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
      var speakFailsafe = null;

      /* ===== v3.2 음성 대화(Web Speech API · ko-KR) — 말한 내용을 바로 아라 질문으로 처리하고 TTS로 읽어 줍니다
         [📞 아라 통화]는 아라가 뿅 튀어나와 연속 음성 인식 + TTS 답변으로 전화 통화하듯 이어지는 모드입니다. ===== */
      function voiceSupported() {
        return typeof window !== 'undefined' && !!(window.SpeechRecognition || window.webkitSpeechRecognition);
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
        var text = buildSpeechText(resp);
        if (!text) { if (typeof onDone === 'function') onDone(); return false; }
        var synth = window.speechSynthesis;
        if (!synth || typeof window.SpeechSynthesisUtterance !== 'function') { if (typeof onDone === 'function') onDone(); return false; }
        try {
          synth.cancel();
          var u = new window.SpeechSynthesisUtterance(text);
          u.lang = 'ko-KR'; u.rate = 0.86; u.pitch = 1;
          var done = false;
          var finish = function () { if (done) return; done = true; if (typeof onDone === 'function') onDone(); };
          u.onend = finish; u.onerror = finish;
          synth.speak(u);
          return true;
        } catch (e) { if (typeof onDone === 'function') onDone(); return false; }
      }
      function afterVoiceSpeech() {
        if (!callMode || !araOpen || voiceListening) return;
        setTimeout(function () {
          if (callMode && araOpen && !voiceListening) startVoice();
        }, 280);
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
        card.appendChild(api.el('p', { class: 'consent-detail', text: '음성 인식은 브라우저·기기의 음성 인식 기능을 사용해요. 콩케어는 녹음 파일을 저장하거나 외부로 보내지 않아요. 민감한 내용은 글로 입력해 주세요. 브라우저가 마이크 권한을 물어보면 허용해 주세요.' }));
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
          var g = pendingGreeting; pendingGreeting = '';
          if (g) {
            if (callMode) appendVoiceNotice('이제 말씀하세요. ' + assistantName() + '가 듣고 답을 읽어 드리고, 이어서 다시 들을게요. 통화를 끝내려면 [통화 중…]을 누르세요.');
            speakAndListen(g);
          } else startVoice();
        });
        deny.addEventListener('click', function () {
          if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
          callMode = false; pendingGreeting = '';
          updateVoiceUI(false);
          appendVoiceNotice('괜찮아요. 질문 단추를 누르거나 입력창에 글로 물어보세요.');
          var inp = $('#araInput'); if (inp && inp.focus) { try { inp.focus(); } catch (e) { /* ignore */ } }
        });
      }
      function showVoiceFallback(code) {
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
      function handleVoiceResult(text) {
        var q = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
        if (!q) return false;
        if (!araOpen) open(null);
        send(q, { viaVoice: true });
        return true;
      }
      function stopVoice(abort) {
        try { if (voiceRec && typeof voiceRec.stop === 'function') { if (abort && voiceRec.abort) voiceRec.abort(); else voiceRec.stop(); } } catch (e) { /* ignore */ }
        voiceListening = false; voiceRec = null;
        updateVoiceUI(false);
      }
      function startVoice() {
        if (!voiceSupported()) { showVoiceFallback('unsupported'); return false; }
        if (!hasVoiceConsent()) { if (!araOpen) open(null); showVoiceConsent(); return false; }
        if (voiceListening) { stopVoice(false); return false; }
        try {
          var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
          var rec = new SR();
          rec.lang = 'ko-KR'; rec.interimResults = false; rec.continuous = !!callMode; rec.maxAlternatives = 1;
          voiceRec = rec; voiceListening = true; updateVoiceUI(true);
          rec.onresult = function (ev) {
            var text = '';
            try { text = ev.results[ev.resultIndex][0].transcript; } catch (e) { text = ''; }
            voiceListening = false; voiceRec = null; updateVoiceUI(false);
            try { if (rec && typeof rec.stop === 'function') rec.stop(); } catch (e) { /* ignore */ }
            handleVoiceResult(text);
          };
          rec.onerror = function (ev) {
            voiceListening = false; voiceRec = null; updateVoiceUI(false);
            var code = ev && ev.error;
            if (code === 'not-allowed' || code === 'service-not-allowed') showVoiceFallback('denied');
            else if (code === 'no-speech') {
              api.toast('말씀이 들리지 않았어요. 다시 눌러 말씀해 주세요.');
              if (callMode && araOpen) setTimeout(function () { if (callMode && araOpen && !voiceListening) startVoice(); }, 600);
            } else if (code !== 'aborted') showVoiceFallback('error');
          };
          rec.onend = function () { voiceListening = false; voiceRec = null; updateVoiceUI(false); };
          rec.start();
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
        var names = { home: '홈', medical: '의료비 혜택', living: '생활비 요금 감면', transport: '교통·차량', care: '돌봄·건강', calc: '내 지원금 계산기', family: '가족·보호자 모드', app: '설치·공유·앱 정보' };
        if (tab === 'hospital') return { visit: '진료실 1장 요약', meds: '복약 기록', trends: '식단·생활기록 추이' }[sub] || '병원·내 기록';
        return names[tab] || '콩케어';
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
      function speakAndListen(greetText) {
        var go = function () {
          if (speakFailsafe) { clearTimeout(speakFailsafe); speakFailsafe = null; }
          if (!voiceListening && araOpen) startVoice();
        };
        var synth = window.speechSynthesis;
        if (synth && typeof window.SpeechSynthesisUtterance === 'function') {
          try {
            synth.cancel();
            var u = new window.SpeechSynthesisUtterance(greetText);
            u.lang = 'ko-KR'; u.rate = 0.86; u.pitch = 1;
            var done = false;
            var fin = function () { if (done) return; done = true; go(); };
            u.onend = fin; u.onerror = fin;
            speakFailsafe = setTimeout(fin, 8000);
            synth.speak(u);
            return true;
          } catch (e) { /* fall through */ }
        }
        go();
        return true;
      }
      function beginVoice() {
        if (!araOpen) open(null);
        if (voiceListening) { stopVoice(false); return false; }
        var g = contextGreeting();
        appendGreeting(g.text);
        if (!voiceSupported()) { showVoiceFallback('unsupported'); return false; }
        if (!hasVoiceConsent()) { pendingGreeting = g.text; showVoiceConsent(); return false; }
        speakAndListen(g.text);
        return true;
      }
      function onVoiceButton() {
        callMode = false;
        updateVoiceUI(false);
        return beginVoice();
      }
      function toggleCallMode() {
        if (callMode) {
          callMode = false;
          stopVoice(true);
          updateVoiceUI(false);
          api.toast('통화 모드를 끝냈어요');
          return false;
        }
        callMode = true;
        updateVoiceUI(false);
        appendVoiceNotice(assistantName() + ' 통화를 시작할게요. 말씀하시면 ' + assistantName() + '가 듣고 답을 읽어 드리고, 이어서 다시 들을게요. 끝내려면 [통화 중…]을 누르세요.');
        return beginVoice();
      }

      function initEngine() {
        var st = api.getState();
        if (typeof KongCareAra === 'undefined' || !st || !st.info) { engine = null; return; }
        var knowledge = st.knowledge || { items: {}, guardrails: { medical: [] }, global: {}, suggestedQuestions: [] };
        engine = KongCareAra.createEngine(knowledge, st.info);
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
        if (resp.note) bubble.appendChild(api.el('p', { class: 'b-note', text: resp.note }));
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
              api.el('button', { type: 'button', class: 'consent-allow', dataset: { act: 'consent-open-app' } }, '설치·정보 화면에서 보기')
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
                  api.toast('복지 계산기 블록이 꺼져 있어요. 앱 정보 → 블록 관리에서 켤 수 있어요.');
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
        appendUserBubble(q);
        var resp = engine.ask(q, { lastItemId: lastItemId });
        localizeResp(resp);
        if (resp.itemId) lastItemId = resp.itemId;
        appendAraBubble(resp);
        setChips(resp.chips || []);
        if (typeof api.emit === 'function') {
          api.emit('ara:opened', { itemId: resp.itemId || null, consent: resp.consent || null });
        }
        if (opts && opts.viaVoice) {
          var spoke = speakResponse(resp, afterVoiceSpeech);
          if (!spoke) afterVoiceSpeech();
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
        callMode = false;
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

      // 이벤트 바인딩
      $('#araBtn').addEventListener('click', function () { open(null); });
      var dv = $('#araDockVoice'); if (dv) dv.addEventListener('click', onVoiceButton);
      var dc = $('#araDockCall'); if (dc) dc.addEventListener('click', toggleCallMode);
      var scb = $('#araCallBtn'); if (scb) scb.addEventListener('click', toggleCallMode);
      var avbtn = $('#araVoiceBtn'); if (avbtn) avbtn.addEventListener('click', onVoiceButton);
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
      $('#araClose').addEventListener('click', close);
      $('#araBack').addEventListener('click', function (e) { if (e.target === $('#araBack')) close(); });
      $('#araForm').addEventListener('submit', function (e) {
        e.preventDefault();
        var inp = $('#araInput');
        var val = inp ? inp.value : '';
        if (!String(val).trim()) return;
        if (inp) inp.value = '';
        send(val);
      });

      api.on('data:changed', function () { initEngine(); });
      api.on('assistant:renamed', function () { updateVoiceUI(voiceListening); });
      initEngine();

      return {
        open: open,
        close: close,
        send: send,
        isOpen: isOpen,
        startVoice: startVoice,
        stopVoice: stopVoice,
        toggleCallMode: toggleCallMode,
        isCallMode: function () { return callMode; },
        contextGreeting: contextGreeting,
        screenName: screenName,
        voiceSupported: voiceSupported,
        hasVoiceConsent: hasVoiceConsent,
        canUseVoice: canUseVoice,
        handleVoiceResult: handleVoiceResult,
        buildSpeechText: buildSpeechText,
        speakResponse: speakResponse,
        grantVoiceConsent: grantVoiceConsent,
        disable: function () { close(); },
        getLastItemId: function () { return lastItemId; }
      };
    }
  });
})();
