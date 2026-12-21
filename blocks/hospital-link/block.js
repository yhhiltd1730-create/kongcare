/* 블록: 병원 간편 연계 — 진료실 제시용 1장 요약 / 오프라인 QR / 인쇄 카드
 * - 병원 서버·EMR 연동이 아닙니다. 사용자가 이 기기에 직접 적은 기록(투석 일정·복용 약·생활기록·메모)을
 *   진료실에서 의사·간호사에게 바로 보여 줄 수 있게 한 장으로 정리만 합니다. 외부 전송 0.
 * - 의료 진단·처방·수치 판정이 아닙니다.
 */
(function () {
  'use strict';

  KongCareCore.define({
    id: 'hospital-link',
    init: function (api) {
      var KEY_DIALYSIS = 'kc.dialysis';
      var KEY_MEMO = 'kc.visitMemo';

      function getDialysis() { return String(api.store(KEY_DIALYSIS) || ''); }
      function getMemo() { return String(api.store(KEY_MEMO) || ''); }
      function setDialysis(v) { api.store(KEY_DIALYSIS, String(v || '').slice(0, 120)); }
      function setMemo(v) { api.store(KEY_MEMO, String(v || '').slice(0, 300)); }

      function todayISO() {
        var d = new Date();
        function p(n) { return (n < 10 ? '0' : '') + n; }
        return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
      }
      function fmtNum(n) {
        if (n === null || n === undefined) return '';
        return (Math.round(Number(n) * 10) / 10).toString();
      }
      function getMedList() {
        if (!KongCareCore.isEnabled('medication')) return { disabled: true, items: [] };
        var c = api.getBlockController('medication');
        var items = (c && typeof c.getSummary === 'function') ? c.getSummary() : [];
        return { disabled: false, items: items || [] };
      }
      function getLifeList() {
        if (!KongCareCore.isEnabled('lifestyle-trends')) return { disabled: true, items: [] };
        var c = api.getBlockController('lifestyle-trends');
        var items = (c && typeof c.getSummary === 'function') ? c.getSummary() : [];
        var sorted = (items || []).slice().sort(function (a, b) {
          if (a.date === b.date) return 0;
          return a.date < b.date ? 1 : -1;
        });
        return { disabled: false, items: sorted };
      }
      function lifeLine(r) {
        var bits = [];
        if (typeof r.weight === 'number') bits.push('체중 ' + fmtNum(r.weight) + 'kg');
        if (typeof r.sys === 'number' || typeof r.dia === 'number') bits.push('혈압 ' + (r.sys !== null && r.sys !== undefined ? r.sys : '-') + '/' + (r.dia !== null && r.dia !== undefined ? r.dia : '-'));
        if (typeof r.glucose === 'number') bits.push('혈당 ' + fmtNum(r.glucose));
        if (typeof r.fluid === 'number') bits.push('수분 ' + fmtNum(r.fluid) + 'mL');
        return r.date + ' · ' + (bits.length ? bits.join(' · ') : '메모만') + (r.meal ? ' · ' + r.meal : '');
      }
      function medLine(m) {
        var info = [m.dose, m.times].filter(Boolean).join(' · ');
        return m.name + (info ? ' (' + info + ')' : '') + (m.note ? ' — ' + m.note : '');
      }

      function buildCompactText() {
        var lines = [];
        lines.push('[콩케어 진료 제시용 요약 ' + todayISO() + ']');
        lines.push('※ 본인 입력 기록 정리 · 의학적 판단 아님 · 병원 서버 전송 없음');
        lines.push('투석 일정: ' + (getDialysis() || '미입력'));
        var meds = getMedList();
        if (meds.disabled) lines.push('복용 약: (복약 기록 블록 꺼짐)');
        else if (!meds.items.length) lines.push('복용 약: 입력 없음');
        else lines.push('복용 약: ' + meds.items.slice(0, 6).map(medLine).join(' / '));
        var life = getLifeList();
        if (life.disabled) lines.push('최근 생활기록: (생활기록 블록 꺼짐)');
        else if (!life.items.length) lines.push('최근 생활기록: 입력 없음');
        else {
          lines.push('최근 생활기록(변화만, 판정 아님):');
          life.items.slice(0, 3).forEach(function (r) { lines.push(' - ' + lifeLine(r).slice(0, 80)); });
        }
        var memo = getMemo();
        if (memo) lines.push('물어볼 것: ' + memo.replace(/\s+/g, ' ').slice(0, 100));
        return lines.join('\n');
      }

      function renderSummary() {
        var root = document.getElementById('hospitalBlock');
        if (!root) return;
        var q = function (sel) { return root.querySelector(sel); };
        var dateEl = q('#visitDate');
        if (dateEl) dateEl.textContent = todayISO();
        var dialOut = q('#visitDialysis');
        if (dialOut) dialOut.textContent = getDialysis() || '아직 입력하지 않았어요. 위 칸에 적으면 여기에 바로 나타납니다.';
        var memoOut = q('#visitMemoOut');
        if (memoOut) memoOut.textContent = getMemo() || '아직 적어 둔 내용이 없어요.';

        var medsBox = q('#visitMeds');
        if (medsBox) {
          api.clearNode(medsBox);
          var meds = getMedList();
          if (meds.disabled) medsBox.appendChild(api.el('p', { class: 'calc-empty', text: '복약 기록 블록이 꺼져 있어요.' }));
          else if (!meds.items.length) medsBox.appendChild(api.el('p', { class: 'visit-empty', text: '입력된 약이 없어요. ‘복약 기록’에서 직접 추가할 수 있어요.' }));
          else {
            var ul = api.el('ul', { class: 'visit-list' });
            meds.items.slice(0, 10).forEach(function (m) { ul.appendChild(api.el('li', { text: medLine(m) })); });
            medsBox.appendChild(ul);
          }
        }
        var trendsBox = q('#visitTrends');
        if (trendsBox) {
          api.clearNode(trendsBox);
          var life = getLifeList();
          if (life.disabled) trendsBox.appendChild(api.el('p', { class: 'calc-empty', text: '식단·생활기록 추이 블록이 꺼져 있어요.' }));
          else if (!life.items.length) trendsBox.appendChild(api.el('p', { class: 'visit-empty', text: '입력된 생활기록이 없어요. ‘생활 추이’에서 적을 수 있어요.' }));
          else {
            var ul2 = api.el('ul', { class: 'visit-list' });
            life.items.slice(0, 5).forEach(function (r) { ul2.appendChild(api.el('li', { text: lifeLine(r) })); });
            trendsBox.appendChild(ul2);
            trendsBox.appendChild(api.el('p', { class: 'visit-mini', text: '※ 입력값을 날짜순으로 정리한 것이며 의학적 판정·위험 경고가 아니에요.' }));
          }
        }
      }

      function buildUI(root) {
        api.clearNode(root);

        root.appendChild(api.el('div', { class: 'panel' }, [
          api.el('h2', null, [api.icon('i-clipboard'), ' 병원 간편 연계 — 진료실 1장 요약']),
          api.el('p', { class: 'small', text: '병원 서버·EMR과 연동하지 않아요. 내 폰에 직접 적어 둔 투석 일정·복용 약·생활기록을 진료실에서 의사·간호사에게 화면·QR·인쇄 카드로 바로 보여 주는 방식이에요.' }),
          api.el('div', { class: 'calc-privacy' }, [
            api.icon('i-lock'),
            api.el('div', null, [
              api.el('b', { text: '모든 내용은 이 기기 브라우저에만 저장해요. ' }),
              document.createTextNode('외부 서버로 전송하지 않아요. QR은 화면에 담긴 요약 글자를 오프라인으로 보여 주는 것뿐이에요.')
            ])
          ])
        ]));

        var edit = api.el('div', { class: 'calc-card' }, [
          api.el('h3', { text: '1장에 넣을 내용 (내가 직접 적기)' }),
          api.el('div', { class: 'field-grid stack' }, [
            api.el('div', { class: 'field' }, [
              api.el('label', { for: 'dialysisInput', text: '투석 일정' }),
              api.el('input', { id: 'dialysisInput', class: 'text-input', type: 'text', maxlength: '120', value: getDialysis(), placeholder: '예: 화·목·토 오전 (본인 일정대로 적어 주세요)', attrs: { autocomplete: 'off' } }),
              api.el('span', { class: 'f-hint', text: '정해진 대로 자유롭게 적어 주세요. 예시는 참고일 뿐이에요.' })
            ]),
            api.el('div', { class: 'field' }, [
              api.el('label', { for: 'visitMemoInput', text: '오늘 의료진에게 물어볼 것' }),
              api.el('textarea', { id: 'visitMemoInput', class: 'text-input textarea', rows: '3', maxlength: '300', placeholder: '예: 이번 주 투석 후 피곤한 점, 물 조절 범위가 궁금해요' }, getMemo())
            ])
          ])
        ]);
        root.appendChild(edit);

        var sheetCard = api.el('div', { class: 'visit-sheet', id: 'visitSheetCard' }, [
          api.el('div', { class: 'visit-head' }, [
            api.el('div', null, [
              api.el('h3', { text: '진료실 제시용 1장 요약' }),
              api.el('p', { class: 'visit-date' }, ['날짜 ', api.el('span', { id: 'visitDate', text: todayISO() }), ' · 콩케어 본인 입력 기록'])
            ]),
            api.el('span', { class: 'visit-tag', text: '본인 입력 · 참고용' })
          ]),
          api.el('section', { class: 'visit-sec' }, [
            api.el('h4', null, [api.icon('i-drop', 'ico-sm'), ' 투석 일정']),
            api.el('p', { id: 'visitDialysis' })
          ]),
          api.el('section', { class: 'visit-sec' }, [
            api.el('h4', null, [api.icon('i-pill', 'ico-sm'), ' 복용 중인 약 (본인 입력)']),
            api.el('div', { id: 'visitMeds' })
          ]),
          api.el('section', { class: 'visit-sec' }, [
            api.el('h4', null, [api.icon('i-trend', 'ico-sm'), ' 최근 생활기록 (입력값 정리)']),
            api.el('div', { id: 'visitTrends' })
          ]),
          api.el('section', { class: 'visit-sec' }, [
            api.el('h4', null, [api.icon('i-chat', 'ico-sm'), ' 오늘 물어볼 것']),
            api.el('p', { id: 'visitMemoOut' })
          ]),
          api.el('p', { class: 'visit-foot', text: '이 요약은 사용자가 직접 적은 기록을 정리한 참고 자료입니다. 의료 진단·처방·수치 판정이 아니며, 병원 서버로 전송되지 않습니다.' })
        ]);
        root.appendChild(api.el('div', { class: 'visit-sheet-wrap' }, [sheetCard]));

        root.appendChild(api.el('div', { class: 'btn-row two-col' }, [
          api.el('button', { id: 'visitQr', type: 'button', class: 'btn' }, [api.icon('i-qr'), ' 오프라인 QR로 보여주기']),
          api.el('button', { id: 'visitPrint', type: 'button', class: 'btn ghost' }, [api.icon('i-print'), ' 인쇄 카드 열기'])
        ]));
        root.appendChild(api.el('p', { class: 'dev-note', text: '진료실에서 이 화면을 그대로 보여 주거나, ‘오프라인 QR’을 띄워 간호사 화면에서 스캔하게 할 수 있어요. 인쇄 카드는 종이로 뽑아 가져갈 때 씁니다.' }));

        root.querySelector('#dialysisInput').addEventListener('input', function () {
          setDialysis(this.value);
          renderSummary();
        });
        root.querySelector('#visitMemoInput').addEventListener('input', function () {
          setMemo(this.value);
          renderSummary();
        });
        root.querySelector('#visitQr').addEventListener('click', function () {
          var text = buildCompactText();
          var nodes = [
            api.el('div', { class: 'qr-wrap' }, [api.qrNode(text)]),
            api.el('p', { class: 'qr-cap', text: '병원 화면에서 스캔하면 아래 요약 텍스트가 열립니다. 인터넷·서버 없이 오프라인으로 보여 주는 QR이에요.' }),
            api.el('pre', { class: 'visit-qr-text', text: text }),
            api.el('div', { class: 'calc-privacy' }, [
              api.icon('i-lock'),
              api.el('div', null, [api.el('b', { text: '외부 전송 없음. ' }), document.createTextNode('이 QR은 이 기기 화면 안에서만 만들어지고 어디로도 보내지 않아요.')])
            ])
          ];
          api.openSheet('오프라인 진료 요약 QR', nodes, 'visit-qr');
        });
        root.querySelector('#visitPrint').addEventListener('click', function () {
          var area = document.getElementById('printVisitArea');
          if (area) {
            api.clearNode(area);
            area.appendChild(sheetCard.cloneNode(true));
            // clone 의 id 중복 제거
            api.$all('[id]', area).forEach(function (n) { n.removeAttribute('id'); });
          }
          document.body.classList.add('print-visit');
          try { window.print(); } catch (e) { /* 인쇄 미지원 환경 */ }
          setTimeout(function () {
            if (document.body.classList.contains('print-visit')) {
              document.body.classList.remove('print-visit');
            }
          }, 30000);
        });
        function cleanupPrint() {
          document.body.classList.remove('print-visit');
          var area = document.getElementById('printVisitArea');
          if (area) api.clearNode(area);
        }
        window.addEventListener('afterprint', cleanupPrint);
      }

      function refresh() {
        var root = document.getElementById('hospitalBlock');
        if (!root) return;
        if (!root.getAttribute('data-built')) {
          buildUI(root);
          root.setAttribute('data-built', '1');
        }
        renderSummary();
      }

      api.on('records:changed', function () { renderSummary(); });
      api.on('blocks:changed', function () { renderSummary(); });
      api.on('hospital:subtab', function (sub) { if (sub === 'visit') refresh(); });
      refresh();

      return {
        refresh: refresh,
        buildCompactText: buildCompactText,
        cleanupPrint: function () {
          document.body.classList.remove('print-visit');
          var area = document.getElementById('printVisitArea');
          if (area) api.clearNode(area);
        },
        disable: function () { /* 기록은 기기에 남겨 둡니다 */ }
      };
    }
  });
})();
