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

      function initEngine() {
        var st = api.getState();
        if (typeof KongCareAra === 'undefined' || !st || !st.info) { engine = null; return; }
        var knowledge = st.knowledge || { items: {}, guardrails: { medical: [] }, global: {}, suggestedQuestions: [] };
        engine = KongCareAra.createEngine(knowledge, st.info);
      }

      function scrollLog() {
        var log = $('#araLog');
        if (log) log.scrollTop = log.scrollHeight;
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
              }
            }
          });
          box.appendChild(btn);
        });
      }
      function send(text) {
        var q = String(text || '').trim();
        if (!q) return;
        // 숫자(1·2·3)만 입력하면 화면 안내의 '다음 창' 번호로 인식해 바로 이동합니다.
        if (/^[1-9]\s*번?$/.test(q) && typeof api.handleGuideNumber === 'function') {
          if (api.handleGuideNumber(q)) return;
        }
        if (!engine) initEngine();
        if (!engine) { api.toast('아라를 준비하고 있어요.'); return; }
        appendUserBubble(q);
        var resp = engine.ask(q, { lastItemId: lastItemId });
        if (resp.itemId) lastItemId = resp.itemId;
        appendAraBubble(resp);
        setChips(resp.chips || []);
        if (typeof api.emit === 'function') {
          api.emit('ara:opened', { itemId: resp.itemId || null, consent: resp.consent || null });
        }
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
          api.clearNode(log);
          if (resp) {
            appendAraBubble(resp);
            setChips(resp.chips || []);
            log.scrollTop = 0;
          }
        } else if (!log.children.length) {
          lastItemId = null;
          var hello = engine.ask('안녕', { lastItemId: null });
          appendAraBubble(hello);
          setChips(hello.chips || []);
        }
        if (typeof api.emit === 'function') api.emit('ara:opened', { itemId: itemId || null, consent: null });
        var closeBtn = $('#araClose');
        if (closeBtn) closeBtn.focus();
      }
      function close() {
        araOpen = false;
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
      initEngine();

      return {
        open: open,
        close: close,
        send: send,
        isOpen: isOpen,
        disable: function () { close(); },
        getLastItemId: function () { return lastItemId; }
      };
    }
  });
})();
