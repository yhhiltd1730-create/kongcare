/* 블록: 내 동네 전화 (town-contacts)
 * - 내 동네를 한 번 고르면 관할 행정복지센터(주민센터)·보건소·129·건강보험공단·국민연금공단·119를
 *   1탭 전화(tel:)와 1줄 말하기 대본 카드로 보여 줍니다.
 * - 데이터: data/town_contacts.json (확인된 공개 번호만. 미확인 동은 번호를 지어내지 않고 "확인 중 · 129" 폴백)
 * - 저장: kc.town (이 기기에만). 자동 발신·녹음·통화 내용 전송 없음. 외부 전송 0.
 */
(function () {
  'use strict';

  var KEY_TOWN = 'kc.town';

  function digits(tel) { return String(tel == null ? '' : tel).replace(/[^0-9+]/g, ''); }
  function telUri(tel) { return 'tel:' + digits(tel); }
  function clean(s, max) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, max || 200); }

  var FALLBACK = {
    checkedAt: '2026-12-21',
    towns: [
      { id: 'ssangbong', name: '쌍봉동', officeName: '쌍봉동 주민센터', phones: [{ label: '쌍봉동 주민센터', tel: '061-659-1570', primary: true }], verified: true },
      { id: 'soho', name: '소호동', officeName: '소호동 주민센터', phones: [], verified: false, note: '주민센터 직통번호 확인 중 · 129로 연결해 안내받을 수 있어요' },
      { id: 'singi', name: '신기동', officeName: '신기동 주민센터', phones: [], verified: false, note: '주민센터 직통번호 확인 중 · 129로 연결해 안내받을 수 있어요' }
    ],
    healthOffices: [{ id: 'yeosu-health', name: '여수시보건소', tel: '061-683-4000', kind: '보건소' }],
    national: [
      { id: '129', name: '보건복지상담센터 129', tel: '129', hours: '24시간 긴급 상담', desc: '복지·의료비 상담' },
      { id: 'nhis', name: '국민건강보험공단', tel: '1577-1000', hours: '평일 09:00~18:00', desc: '본인부담상한제·보험료' },
      { id: 'nps', name: '국민연금공단', tel: '1355', hours: '평일 09:00~18:00', desc: '장애인연금·연금 상담' }
    ],
    scripts: { office: '안녕하세요, 신장장애(투석) 환자인데 여수시 신장장애인 의료비 지원 대상인지 여쭤보려고요.', health: '안녕하세요, 신장장애(투석) 환자인데 보건소에서 챙길 수 있는 서비스가 있는지 여쭤보려고요.', '129': '안녕하세요, 신장장애(투석) 환자인데 받을 수 있는 복지 지원이 궁금해서 전화드렸어요.', nhis: '안녕하세요, 본인부담상한제 초과금 환급 대상인지 여쭤보려고요.', nps: '안녕하세요, 장애인연금 대상 조건과 신청 방법을 여쭤보려고요.', prepare: '준비물: 신분증 · 복지카드 · (있으면)진단서' }
  };

  KongCareCore.define({
    id: 'town-contacts',
    init: function (api) {
      function data() {
        var st = api.getState();
        if (st && st.townContacts && Array.isArray(st.townContacts.towns)) return st.townContacts;
        var raw = api.store('kc.townContacts');
        if (raw) { try { var o = JSON.parse(raw); if (o && Array.isArray(o.towns)) return o; } catch (e) { /* ignore */ } }
        return FALLBACK;
      }
      function getSelected() {
        var raw = api.store(KEY_TOWN);
        if (!raw) return null;
        try { var o = JSON.parse(raw); return (o && o.id) ? o : null; } catch (e) { return null; }
      }
      function select(id) {
        var d = data();
        if (id === '__none__' || !id) { api.store(KEY_TOWN, null); return null; }
        var t = (d.towns || []).filter(function (x) { return x.id === id; })[0];
        if (!t) return null;
        var saved = { id: t.id, name: t.name, officeName: t.officeName || (t.name + ' 주민센터') };
        api.store(KEY_TOWN, JSON.stringify(saved));
        return saved;
      }
      function scriptFor(kind) {
        var d = data();
        var s = d.scripts || FALLBACK.scripts;
        return s[kind] || s.office || '';
      }

      function instCard(opts) {
        var card = api.el('div', { class: 'town-card' + (opts.muted ? ' muted' : ''), dataset: { townInst: opts.kind || '' } });
        card.appendChild(api.el('strong', { class: 'town-name', text: opts.name }));
        if (opts.desc) card.appendChild(api.el('span', { class: 'town-desc', text: opts.desc }));
        if (opts.tel) {
          var call = api.el('a', { class: 'btn-target primary town-call', href: telUri(opts.tel), dataset: { townTel: opts.tel }, attrs: { 'aria-label': opts.name + ' ' + opts.tel + ' 전화하기' } }, ['📞 ' + opts.tel + ' 전화하기']);
          card.appendChild(call);
        } else {
          card.appendChild(api.el('p', { class: 'town-unverified', text: opts.note || '번호 확인 중이에요. 129(보건복지상담)로 연결해 안내받을 수 있어요.' }));
          card.appendChild(api.el('a', { class: 'btn-target town-call', href: telUri('129'), dataset: { townTel: '129' } }, ['📞 129 보건복지상담 전화하기']));
        }
        if (opts.script) {
          card.appendChild(api.el('p', { class: 'town-script', text: '💬 ' + opts.script }));
          var row = api.el('div', { class: 'btn-row two-col' });
          var copyBtn = api.el('button', { type: 'button', class: 'btn ghost', dataset: { townAct: 'copy-script' }, attrs: { 'aria-label': opts.name + ' 말하기 대본 복사' }, text: '📋 대본 복사' });
          copyBtn.addEventListener('click', function () {
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(opts.script).then(function () { api.toast('대본을 복사했습니다.'); }, function () { api.toast('복사 권한이 없어요. 화면의 대본을 길게 눌러 복사해 주세요.'); });
            } else { api.toast('이 브라우저는 자동 복사를 지원하지 않아요. 화면의 대본을 길게 눌러 복사해 주세요.'); }
          });
          var ttsBtn = api.el('button', { type: 'button', class: 'btn ghost', dataset: { townAct: 'tts' }, attrs: { 'aria-label': opts.name + ' 말하기 대본 소리로 듣기' }, text: '🔊 소리로 듣기' });
          ttsBtn.addEventListener('click', function () { speak(opts.script); });
          row.appendChild(copyBtn); row.appendChild(ttsBtn);
          card.appendChild(row);
        }
        return card;
      }
      function speak(text) {
        try {
          if (window.speechSynthesis && window.SpeechSynthesisUtterance) {
            window.speechSynthesis.cancel();
            var u = new window.SpeechSynthesisUtterance(text);
            u.lang = 'ko-KR'; u.rate = 0.86;
            window.speechSynthesis.speak(u);
            api.toast('대본을 읽어 드려요.');
          } else { api.toast('이 브라우저는 소리 읽기를 지원하지 않아요.'); }
        } catch (e) { api.toast('소리 읽기를 시작하지 못했어요.'); }
      }

      function render() {
        var root = document.getElementById('townContactsRoot');
        if (!root) return;
        var d = data();
        var sel = getSelected();
        var town = sel ? (d.towns || []).filter(function (t) { return t.id === sel.id; })[0] : null;

        api.clearNode(root);
        var panel = api.el('div', { class: 'panel town-panel' });
        panel.appendChild(api.el('h2', null, [api.icon('i-pin'), ' 내 동네 전화 — 주민센터·보건소']));
        panel.appendChild(api.el('p', { class: 'small', text: '동네를 한 번 고르면 관할 주민센터·보건소·129·건강보험공단·국민연금공단으로 1탭 전화와 말하기 대본을 보여 드려요. 번호는 확인 기준일(' + (d.checkedAt || '-') + ') 공개 안내 기준이고, 저장한 동네는 이 기기에만 있어요.' }));

        var selEl = api.el('select', { id: 'townSelect', class: 'select-input', attrs: { 'aria-label': '내 동네 선택' } });
        selEl.appendChild(api.el('option', { value: '', text: '내 동네를 골라 주세요' }));
        (d.towns || []).forEach(function (t) {
          selEl.appendChild(api.el('option', { value: t.id, text: t.name + ' — ' + (t.officeName || '주민센터') + (t.verified ? '' : ' (번호 확인 중)') }));
        });
        selEl.appendChild(api.el('option', { value: '__none__', text: '목록에 없는 동네예요 (129로 연결)' }));
        if (sel) selEl.value = sel.id;
        selEl.addEventListener('change', function () {
          select(selEl.value);
          render();
          var elx = document.getElementById('townSelect');
          if (elx) elx.focus();
          api.toast(selEl.value && selEl.value !== '__none__' ? '내 동네를 저장했어요' : '129(보건복지상담)로 안내받을 수 있어요');
        });
        panel.appendChild(api.el('div', { class: 'field' }, [api.el('label', { for: 'townSelect', text: '내 동네' }), selEl]));

        var cards = api.el('div', { class: 'town-cards', id: 'townCards' });
        if (!town) {
          cards.appendChild(api.el('p', { class: 'calc-empty', text: '아직 고른 동네가 없어요. 위에서 동네를 고르거나, 바로 129·건강보험공단·국민연금공단으로 전화할 수 있어요.' }));
        } else {
          var officePhones = town.phones || [];
          if (officePhones.length) {
            cards.appendChild(instCard({ name: town.officeName || (town.name + ' 주민센터'), desc: (town.addr || '') + ' · 복지팀에 물어보세요', tel: (officePhones[0] || {}).tel, kind: 'office', script: scriptFor('office') }));
            officePhones.slice(1).forEach(function (p) {
              cards.appendChild(instCard({ name: p.label || town.officeName, tel: p.tel, kind: 'office', muted: true }));
            });
          } else {
            cards.appendChild(instCard({ name: town.officeName || (town.name + ' 주민센터'), kind: 'office', tel: null, note: town.note || '주민센터 직통번호 확인 중 · 129로 연결해 안내받을 수 있어요', script: scriptFor('office') }));
          }
        }
        (d.healthOffices || []).forEach(function (h) {
          cards.appendChild(instCard({ name: h.name, desc: [h.kind, h.addr, h.tel].filter(Boolean).join(' · '), tel: h.tel, kind: h.id === 'dementia' ? 'dementia' : 'health', script: scriptFor(h.id === 'dementia' ? 'dementia' : 'health'), muted: h.id !== 'yeosu-health' }));
        });
        (d.national || []).forEach(function (n) {
          cards.appendChild(instCard({ name: n.name, desc: [n.hours, n.desc].filter(Boolean).join(' · '), tel: n.tel, kind: n.id, script: n.id === '119' ? '' : scriptFor(n.id) }));
        });
        cards.appendChild(instCard({ name: '🚨 응급 상황 119', desc: '바로 신고 — 대본 없이 즉시 통화', tel: '119', kind: '119', script: '' }));
        panel.appendChild(cards);
        panel.appendChild(api.el('p', { class: 'dev-note', text: (d.scripts && d.scripts.prepare ? d.scripts.prepare + ' · ' : '') + '번호가 바뀌었으면 129로 물어보세요. 콩케어는 자동으로 전화를 걸거나 통화를 녹음하지 않아요.' }));
        root.appendChild(panel);
      }

      render();
      api.on('data:changed', function () { render(); });
      api.on('tab:changed', function () { render(); });

      var apiObj = {
        getSelected: getSelected,
        select: select,
        scriptFor: scriptFor,
        telUri: telUri,
        render: render,
        open: function () { api.setTab('home'); var r = document.getElementById('townContactsRoot'); if (r && r.scrollIntoView) r.scrollIntoView({ block: 'start' }); },
        disable: function () { /* 저장한 동네는 남겨 둡니다 */ }
      };
      if (typeof window !== 'undefined') window.KongCareTown = apiObj;
      return apiObj;
    }
  });
})();
