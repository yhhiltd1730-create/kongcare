/* 블록: 약국·복약 기록 — 사용자가 직접 적는 복약 수첩 (기기 내 localStorage 전용)
 * 경계: 약 이름·용량·복용법을 추천·조절하지 않습니다. 변경·중단은 의사·약사에게 확인하라고 안내만 합니다.
 */
(function () {
  'use strict';

  KongCareCore.define({
    id: 'medication',
    init: function (api) {
      var LS_KEY = 'kc.meds';
      var meds = [];

      function load() {
        var raw = api.store(LS_KEY);
        if (!raw) { meds = []; return; }
        try {
          var arr = JSON.parse(raw);
          meds = Array.isArray(arr) ? arr.filter(function (m) { return m && typeof m.name === 'string'; }) : [];
        } catch (e) { meds = []; }
      }
      function save() {
        api.store(LS_KEY, JSON.stringify(meds.slice(0, 40)));
      }
      function makeId() { return 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

      function addMed(name, dose, times, note) {
        var n = String(name || '').trim();
        if (!n) { api.toast('약 이름을 먼저 적어 주세요'); return false; }
        meds.unshift({
          id: makeId(),
          name: n.slice(0, 40),
          dose: String(dose || '').trim().slice(0, 24),
          times: String(times || '').trim().slice(0, 40),
          note: String(note || '').trim().slice(0, 60)
        });
        if (meds.length > 40) meds = meds.slice(0, 40);
        save();
        api.emit('records:changed', { block: 'medication' });
        render();
        return true;
      }
      function removeMed(id) {
        meds = meds.filter(function (m) { return m.id !== id; });
        save();
        api.emit('records:changed', { block: 'medication' });
        render();
      }
      function clearAll() {
        meds = [];
        save();
        api.emit('records:changed', { block: 'medication' });
        render();
      }

      function buildUI(root) {
        api.clearNode(root);
        var head = api.el('div', { class: 'panel' }, [
          api.el('h2', null, [api.icon('i-pill'), ' 약국·복약 기록']),
          api.el('p', { class: 'small', text: '병원에서 받은 처방전·약봉투를 보고 복용 중인 약을 직접 적어 두는 수첩이에요. 약 이름·용량 추천이나 조절은 하지 않아요. 약을 끊거나 바꾸는 일은 꼭 담당 의료진·약사에게 확인하세요.' })
        ]);
        root.appendChild(head);

        var form = api.el('div', { class: 'calc-card' }, [
          api.el('h3', { text: '복용 중인 약 추가' }),
          api.el('div', { class: 'field-grid' }, [
            api.el('div', { class: 'field full' }, [
              api.el('label', { for: 'medName', text: '약 이름 (필수)' }),
              api.el('input', { id: 'medName', class: 'text-input', type: 'text', maxlength: '40', placeholder: '예: 처방받은 약 이름 그대로', attrs: { autocomplete: 'off' } })
            ]),
            api.el('div', { class: 'field' }, [
              api.el('label', { for: 'medDose', text: '1회 양 (선택)' }),
              api.el('input', { id: 'medDose', class: 'text-input', type: 'text', maxlength: '24', placeholder: '예: 1정', attrs: { autocomplete: 'off' } })
            ]),
            api.el('div', { class: 'field' }, [
              api.el('label', { for: 'medTimes', text: '복용 시각 (선택)' }),
              api.el('input', { id: 'medTimes', class: 'text-input', type: 'text', maxlength: '40', placeholder: '예: 아침·저녁 식후', attrs: { autocomplete: 'off' } })
            ]),
            api.el('div', { class: 'field full' }, [
              api.el('label', { for: 'medNote', text: '메모 (선택)' }),
              api.el('input', { id: 'medNote', class: 'text-input', type: 'text', maxlength: '60', placeholder: '예: 물과 함께 · 약봉투에 적힌 대로', attrs: { autocomplete: 'off' } })
            ])
          ]),
          api.el('div', { class: 'calc-run-row' }, [
            api.el('button', { id: 'medAdd', type: 'button', class: 'btn' }, [api.icon('i-plus'), ' 약 추가'])
          ])
        ]);
        root.appendChild(form);

        var listCard = api.el('div', { class: 'panel' }, [
          api.el('h2', null, [api.icon('i-pill'), ' 내 복약 목록 ', api.el('span', { id: 'medCount', class: 'count-chip', text: '0개' })]),
          api.el('div', { id: 'medList', class: 'record-list' })
        ]);
        root.appendChild(listCard);

        root.appendChild(api.el('div', { class: 'calc-privacy' }, [
          api.icon('i-lock'),
          api.el('div', null, [
            api.el('b', { text: '이 기기 브라우저에만 저장해요. ' }),
            document.createTextNode('외부 서버로 보내지 않고, 병원·약국과 자동으로 연동하지도 않아요. 병원에서 보여 줄 때만 ‘병원 → 진료실 1장’으로 직접 띄워 주세요.')
          ])
        ]));
        root.appendChild(api.el('div', { class: 'btn-row' }, [
          api.el('button', { id: 'medClear', type: 'button', class: 'btn ghost' }, '복약 기록 모두 지우기')
        ]));
        root.appendChild(api.el('div', { class: 'calc-disclaimer' }, [
          api.el('b', { text: '안내: ' }),
          document.createTextNode('이 목록은 사용자가 직접 적은 기록이며, 앱은 약물 용량을 추천·조절하거나 복약을 판단하지 않아요. 약을 끊거나 바꾸기 전에 담당 의료진·약사에게 확인하세요.')
        ]));

        root.querySelector('#medAdd').addEventListener('click', function () {
          var name = root.querySelector('#medName').value;
          var dose = root.querySelector('#medDose').value;
          var times = root.querySelector('#medTimes').value;
          var note = root.querySelector('#medNote').value;
          if (addMed(name, dose, times, note)) {
            root.querySelector('#medName').value = '';
            root.querySelector('#medDose').value = '';
            root.querySelector('#medTimes').value = '';
            root.querySelector('#medNote').value = '';
            api.toast('복약 기록에 추가했어요');
            var nm = root.querySelector('#medName');
            if (nm) nm.focus();
          }
        });
        root.querySelector('#medClear').addEventListener('click', function () {
          if (!meds.length) { api.toast('지울 복약 기록이 없어요'); return; }
          clearAll();
          api.toast('복약 기록을 모두 지웠어요');
        });
      }

      function render() {
        var root = document.getElementById('medsBlock');
        if (!root) return;
        if (!root.getAttribute('data-built')) {
          buildUI(root);
          root.setAttribute('data-built', '1');
        }
        var list = root.querySelector('#medList');
        var count = root.querySelector('#medCount');
        if (count) count.textContent = meds.length + '개';
        if (!list) return;
        api.clearNode(list);
        if (!meds.length) {
          list.appendChild(api.el('p', { class: 'calc-empty', text: '아직 적어 둔 약이 없어요. 처방전이나 약봉투를 보고 위에서 추가해 보세요.' }));
          return;
        }
        meds.forEach(function (m) {
          var info = [m.dose, m.times].filter(Boolean).join(' · ');
          var card = api.el('div', { class: 'record-item' }, [
            api.el('div', { class: 'record-main' }, [
              api.el('strong', { text: m.name }),
              info ? api.el('span', { class: 'record-sub', text: info }) : null,
              m.note ? api.el('span', { class: 'record-note', text: m.note }) : null
            ]),
            api.el('button', { type: 'button', class: 'record-del', dataset: { medDelete: m.id }, attrs: { 'aria-label': m.name + ' 삭제' } }, [api.icon('i-trash', 'ico-sm'), '삭제'])
          ]);
          list.appendChild(card);
        });
        api.$all('[data-med-delete]', list).forEach(function (btn) {
          btn.addEventListener('click', function () { removeMed(btn.getAttribute('data-med-delete')); });
        });
      }

      load();
      render();

      api.on('hospital:subtab', function (sub) { if (sub === 'meds') render(); });

      return {
        getSummary: function () {
          return meds.map(function (m) {
            return { name: m.name, dose: m.dose, times: m.times, note: m.note };
          });
        },
        add: addMed,
        remove: removeMed,
        clearAll: clearAll,
        disable: function () { /* 데이터는 기기에 남겨 두고 화면만 숨깁니다 */ }
      };
    }
  });
})();
