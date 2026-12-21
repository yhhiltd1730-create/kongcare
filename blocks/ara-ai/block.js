/* 블록: AI 아라 (ARA-01) — 로컬 규칙+사전지식 복지 도우미 UI
 * - 의존: js/ara.js (window.KongCareAra), data/ara_knowledge.json, data/info.json
 * - 외부 AI·서버 호출 없음. 의료 진단·처방·수치 판정·약 조절은 가드레일로 거절합니다.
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
        scrollLog();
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
              }
            }
          });
          box.appendChild(btn);
        });
      }
      function send(text) {
        var q = String(text || '').trim();
        if (!q) return;
        if (!engine) initEngine();
        if (!engine) { api.toast('아라를 준비하고 있어요.'); return; }
        appendUserBubble(q);
        var resp = engine.ask(q, { lastItemId: lastItemId });
        if (resp.itemId) lastItemId = resp.itemId;
        appendAraBubble(resp);
        setChips(resp.chips || []);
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
