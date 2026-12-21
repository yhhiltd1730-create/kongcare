/* 블록: 식단·생활기록 추이 — 사용자 입력 기록 + 입력값 변화 그래프 (기기 내 localStorage 전용)
 * 경계(식약처 2026-02 웰니스 판단기준·한국 AI기본법):
 * - 혈압·혈당·체중 등 생체 수치를 판정·위험 경고·목표 판정하지 않습니다.
 * - 약물 용량 조절·복약 지시·질병 진단 안내를 하지 않습니다.
 * - 입력값의 변화(추이)와 사용자가 적은 생활 메모만 정리합니다.
 */
(function () {
  'use strict';

  KongCareCore.define({
    id: 'lifestyle-trends',
    init: function (api) {
      var LS_KEY = 'kc.lifestyle';
      var records = [];
      var metric = 'weight';
      var METRICS = [
        { id: 'weight', label: '체중', unit: 'kg', field: 'weight' },
        { id: 'sys', label: '수축기 혈압', unit: 'mmHg', field: 'sys' },
        { id: 'glucose', label: '혈당', unit: 'mg/dL', field: 'glucose' },
        { id: 'fluid', label: '수분', unit: 'mL', field: 'fluid' }
      ];

      function load() {
        var raw = api.store(LS_KEY);
        if (!raw) { records = []; return; }
        try {
          var arr = JSON.parse(raw);
          records = Array.isArray(arr) ? arr.filter(function (r) { return r && typeof r.date === 'string'; }) : [];
        } catch (e) { records = []; }
      }
      function save() { api.store(LS_KEY, JSON.stringify(records.slice(0, 120))); }
      function makeId() { return 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
      function todayISO() {
        var d = new Date();
        function p(n) { return (n < 10 ? '0' : '') + n; }
        return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
      }
      function numOrNull(v) {
        var s = String(v == null ? '' : v).replace(/,/g, '').trim();
        if (!s) return null;
        var n = Number(s);
        return isFinite(n) && n >= 0 ? n : NaN;
      }
      function sortedAsc() {
        return records.slice().sort(function (a, b) {
          if (a.date === b.date) return String(a.id).localeCompare(String(b.id));
          return a.date < b.date ? -1 : 1;
        });
      }
      function fmtNum(n) {
        if (n === null || n === undefined) return '';
        return (Math.round(n * 10) / 10).toString();
      }

      function addRecord(data) {
        if (!data.date) { api.toast('날짜를 골라 주세요'); return false; }
        var keys = ['weight', 'sys', 'dia', 'glucose', 'fluid'];
        var rec = { id: makeId(), date: data.date, meal: String(data.meal || '').trim().slice(0, 120) };
        var any = false;
        for (var i = 0; i < keys.length; i++) {
          var k = keys[i];
          var v = numOrNull(data[k]);
          if (v !== null && isNaN(v)) { api.toast('숫자로 적어 주세요 (' + k + ')'); return false; }
          rec[k] = v;
          if (v !== null) any = true;
        }
        if (!any && !rec.meal) { api.toast('체중·혈압·혈당·수분·식사 메모 중 하나는 적어 주세요'); return false; }
        records.unshift(rec);
        if (records.length > 120) records = records.slice(0, 120);
        save();
        api.emit('records:changed', { block: 'lifestyle-trends' });
        render();
        return true;
      }
      function removeRecord(id) {
        records = records.filter(function (r) { return r.id !== id; });
        save();
        api.emit('records:changed', { block: 'lifestyle-trends' });
        render();
      }
      function clearAll() {
        records = [];
        save();
        api.emit('records:changed', { block: 'lifestyle-trends' });
        render();
      }

      function svgEl(tag, attrs) {
        var node = document.createElementNS('http://www.w3.org/2000/svg', tag);
        Object.keys(attrs || {}).forEach(function (k) { node.setAttribute(k, attrs[k]); });
        return node;
      }
      function drawChart(container) {
        api.clearNode(container);
        var def = METRICS.filter(function (m) { return m.id === metric; })[0] || METRICS[0];
        var pts = sortedAsc().filter(function (r) { return typeof r[def.field] === 'number'; }).slice(-10);
        var cap = api.el('p', { class: 'chart-cap', text: '입력값의 변화만 그린 그래프예요. 정상·위험 판단이나 의학적 기준선이 아니에요.' });
        if (pts.length < 2) {
          container.appendChild(api.el('p', { class: 'calc-empty', text: def.label + ' 기록이 2개 이상이면 변화 그래프가 그려져요. (현재 ' + pts.length + '개)' }));
          container.appendChild(cap);
          return;
        }
        var W = 320, H = 170, padL = 40, padR = 12, padT = 14, padB = 30;
        var vals = pts.map(function (r) { return r[def.field]; });
        var min = Math.min.apply(null, vals);
        var max = Math.max.apply(null, vals);
        if (min === max) { min = min - 1; max = max + 1; }
        var span = max - min;
        var innerW = W - padL - padR;
        var innerH = H - padT - padB;
        function x(i) { return padL + (pts.length === 1 ? innerW / 2 : (innerW * i) / (pts.length - 1)); }
        function y(v) { return padT + innerH - ((v - min) / span) * innerH; }

        var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'trend-svg', role: 'img', 'aria-label': def.label + ' 입력값 변화 그래프' });
        // 가로 기준선(장식)
        [0, 0.5, 1].forEach(function (t) {
          var yy = padT + innerH * t;
          svg.appendChild(svgEl('line', { x1: padL, x2: W - padR, y1: yy, y2: yy, class: 'trend-grid' }));
        });
        // y 라벨 (최솟값·최댓값만, 판단 없음)
        var labMax = svgEl('text', { x: padL - 6, y: padT + 4, 'text-anchor': 'end', class: 'trend-label' });
        labMax.textContent = fmtNum(max);
        svg.appendChild(labMax);
        var labMin = svgEl('text', { x: padL - 6, y: padT + innerH + 4, 'text-anchor': 'end', class: 'trend-label' });
        labMin.textContent = fmtNum(min);
        svg.appendChild(labMin);
        // 꺾은선
        var points = pts.map(function (r, i) { return x(i).toFixed(1) + ',' + y(r[def.field]).toFixed(1); }).join(' ');
        svg.appendChild(svgEl('polyline', { points: points, class: 'trend-line', fill: 'none' }));
        pts.forEach(function (r, i) {
          svg.appendChild(svgEl('circle', { cx: x(i).toFixed(1), cy: y(r[def.field]).toFixed(1), r: 4, class: 'trend-dot' }));
        });
        // x 라벨: 처음·마지막 날짜
        var first = svgEl('text', { x: padL, y: H - 8, 'text-anchor': 'start', class: 'trend-label' });
        first.textContent = pts[0].date.slice(5).replace('-', '/');
        svg.appendChild(first);
        var last = svgEl('text', { x: W - padR, y: H - 8, 'text-anchor': 'end', class: 'trend-label' });
        last.textContent = pts[pts.length - 1].date.slice(5).replace('-', '/');
        svg.appendChild(last);

        container.appendChild(svg);
        var firstVal = pts[0][def.field], lastVal = pts[pts.length - 1][def.field];
        var diff = Math.round((lastVal - firstVal) * 10) / 10;
        var diffText = (diff > 0 ? '+' : '') + fmtNum(diff);
        container.appendChild(api.el('p', { class: 'chart-delta', text: '기록된 ' + def.label + ' 값: ' + fmtNum(firstVal) + ' → ' + fmtNum(lastVal) + ' ' + def.unit + ' (입력값의 단순 차이 ' + diffText + ', ' + pts.length + '건)' }));
        container.appendChild(cap);
      }

      function buildUI(root) {
        api.clearNode(root);
        root.appendChild(api.el('div', { class: 'panel' }, [
          api.el('h2', null, [api.icon('i-trend'), ' 식단·생활기록 추이']),
          api.el('p', { class: 'small', text: '매일 잰 체중, 혈압, 혈당, 수분, 식사 메모를 직접 적고 입력값의 변화만 보는 기록장이에요. 앱은 수치를 판정하거나 위험을 경고하지 않고, 약물 용량도 조절하지 않아요.' })
        ]));

        root.appendChild(api.el('div', { class: 'calc-privacy' }, [
          api.icon('i-lock'),
          api.el('div', null, [
            api.el('b', { text: '이 기기 브라우저에만 저장해요. ' }),
            document.createTextNode('외부 서버·병원·AI로 보내지 않아요. 이 화면은 식약처 2026-02 웰니스 판단기준과 AI 기본법 취지에 맞춰 추이 정리만 제공합니다.')
          ])
        ]));

        var form = api.el('div', { class: 'calc-card' }, [
          api.el('h3', { text: '오늘 기록 추가' }),
          api.el('div', { class: 'field-grid' }, [
            api.el('div', { class: 'field' }, [
              api.el('label', { for: 'lifeDate', text: '날짜' }),
              api.el('input', { id: 'lifeDate', class: 'text-input', type: 'date', value: todayISO() })
            ]),
            api.el('div', { class: 'field' }, [
              api.el('label', { for: 'lifeWeight', text: '체중 (kg)' }),
              api.el('input', { id: 'lifeWeight', class: 'text-input', type: 'text', inputmode: 'decimal', placeholder: '예: 62.5', attrs: { autocomplete: 'off' } })
            ]),
            api.el('div', { class: 'field' }, [
              api.el('label', { for: 'lifeSys', text: '수축기 혈압 (mmHg)' }),
              api.el('input', { id: 'lifeSys', class: 'text-input', type: 'text', inputmode: 'numeric', placeholder: '예: 130', attrs: { autocomplete: 'off' } })
            ]),
            api.el('div', { class: 'field' }, [
              api.el('label', { for: 'lifeDia', text: '이완기 혈압 (mmHg)' }),
              api.el('input', { id: 'lifeDia', class: 'text-input', type: 'text', inputmode: 'numeric', placeholder: '예: 80', attrs: { autocomplete: 'off' } })
            ]),
            api.el('div', { class: 'field' }, [
              api.el('label', { for: 'lifeGlucose', text: '혈당 (mg/dL)' }),
              api.el('input', { id: 'lifeGlucose', class: 'text-input', type: 'text', inputmode: 'decimal', placeholder: '예: 110', attrs: { autocomplete: 'off' } })
            ]),
            api.el('div', { class: 'field' }, [
              api.el('label', { for: 'lifeFluid', text: '수분 (mL)' }),
              api.el('input', { id: 'lifeFluid', class: 'text-input', type: 'text', inputmode: 'numeric', placeholder: '예: 800', attrs: { autocomplete: 'off' } })
            ]),
            api.el('div', { class: 'field full' }, [
              api.el('label', { for: 'lifeMeal', text: '식사·생활 메모 (선택)' }),
              api.el('input', { id: 'lifeMeal', class: 'text-input', type: 'text', maxlength: '120', placeholder: '예: 점심 국물 적게, 오후 산책', attrs: { autocomplete: 'off' } })
            ])
          ]),
          api.el('div', { class: 'calc-run-row' }, [
            api.el('button', { id: 'lifeAdd', type: 'button', class: 'btn' }, [api.icon('i-plus'), ' 기록 추가'])
          ])
        ]);
        root.appendChild(form);

        var chartPanel = api.el('div', { class: 'panel' }, [
          api.el('h2', null, [api.icon('i-trend'), ' 입력값 변화 그래프']),
          api.el('div', { class: 'segmented four', role: 'group', attrs: { 'aria-label': '그래프로 볼 항목' } }, METRICS.map(function (m) {
            return api.el('button', { type: 'button', dataset: { metric: m.id }, attrs: { 'aria-pressed': m.id === metric ? 'true' : 'false' } }, m.label);
          })),
          api.el('div', { id: 'lifeChart', class: 'trend-chart' })
        ]);
        root.appendChild(chartPanel);

        var listPanel = api.el('div', { class: 'panel' }, [
          api.el('h2', null, [api.icon('i-book'), ' 내 생활기록 ', api.el('span', { id: 'lifeCount', class: 'count-chip', text: '0건' })]),
          api.el('div', { id: 'lifeList', class: 'record-list' })
        ]);
        root.appendChild(listPanel);

        root.appendChild(api.el('div', { class: 'btn-row' }, [
          api.el('button', { id: 'lifeClear', type: 'button', class: 'btn ghost' }, '생활기록 모두 지우기')
        ]));
        root.appendChild(api.el('div', { class: 'calc-disclaimer' }, [
          api.el('b', { text: '안내: ' }),
          document.createTextNode('이 화면은 사용자가 적은 생활기록의 정리·추이(그래프)만 보여 줍니다. 의학적 판정·위험 경고·목표 판정·약물 용량 조절 안내가 아니에요. 몸 상태가 걱정되거나 수치가 달라졌다고 느껴지면 담당 의료진에게 확인하세요.')
        ]));

        root.querySelector('#lifeAdd').addEventListener('click', function () {
          var ok = addRecord({
            date: root.querySelector('#lifeDate').value,
            weight: root.querySelector('#lifeWeight').value,
            sys: root.querySelector('#lifeSys').value,
            dia: root.querySelector('#lifeDia').value,
            glucose: root.querySelector('#lifeGlucose').value,
            fluid: root.querySelector('#lifeFluid').value,
            meal: root.querySelector('#lifeMeal').value
          });
          if (ok) {
            ['#lifeWeight', '#lifeSys', '#lifeDia', '#lifeGlucose', '#lifeFluid', '#lifeMeal'].forEach(function (s) {
              var inp = root.querySelector(s); if (inp) inp.value = '';
            });
            api.toast('생활기록에 추가했어요');
          }
        });
        root.querySelector('#lifeClear').addEventListener('click', function () {
          if (!records.length) { api.toast('지울 생활기록이 없어요'); return; }
          clearAll();
          api.toast('생활기록을 모두 지웠어요');
        });
        api.$all('[data-metric]', root).forEach(function (btn) {
          btn.addEventListener('click', function () {
            metric = btn.getAttribute('data-metric');
            api.$all('[data-metric]', root).forEach(function (b) { b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'); });
            drawChart(root.querySelector('#lifeChart'));
          });
        });
      }

      function render() {
        var root = document.getElementById('trendsBlock');
        if (!root) return;
        if (!root.getAttribute('data-built')) {
          buildUI(root);
          root.setAttribute('data-built', '1');
        }
        var chart = root.querySelector('#lifeChart');
        if (chart) drawChart(chart);
        var count = root.querySelector('#lifeCount');
        if (count) count.textContent = records.length + '건';
        var list = root.querySelector('#lifeList');
        if (!list) return;
        api.clearNode(list);
        if (!records.length) {
          list.appendChild(api.el('p', { class: 'calc-empty', text: '아직 적어 둔 생활기록이 없어요. 위에서 오늘의 체중·혈압·수분·식사 메모를 적어 보세요.' }));
          return;
        }
        sortedAsc().reverse().slice(0, 30).forEach(function (r) {
          var bits = [];
          if (typeof r.weight === 'number') bits.push('체중 ' + fmtNum(r.weight) + 'kg');
          if (typeof r.sys === 'number' || typeof r.dia === 'number') bits.push('혈압 ' + (r.sys !== null && r.sys !== undefined ? r.sys : '-') + '/' + (r.dia !== null && r.dia !== undefined ? r.dia : '-'));
          if (typeof r.glucose === 'number') bits.push('혈당 ' + fmtNum(r.glucose));
          if (typeof r.fluid === 'number') bits.push('수분 ' + fmtNum(r.fluid) + 'mL');
          var card = api.el('div', { class: 'record-item' }, [
            api.el('div', { class: 'record-main' }, [
              api.el('strong', { text: r.date }),
              bits.length ? api.el('span', { class: 'record-sub', text: bits.join(' · ') }) : null,
              r.meal ? api.el('span', { class: 'record-note', text: r.meal }) : null
            ]),
            api.el('button', { type: 'button', class: 'record-del', dataset: { lifeDelete: r.id }, attrs: { 'aria-label': r.date + ' 기록 삭제' } }, [api.icon('i-trash', 'ico-sm'), '삭제'])
          ]);
          list.appendChild(card);
        });
        api.$all('[data-life-delete]', list).forEach(function (btn) {
          btn.addEventListener('click', function () { removeRecord(btn.getAttribute('data-life-delete')); });
        });
      }

      load();
      render();
      api.on('hospital:subtab', function (sub) { if (sub === 'trends') render(); });

      return {
        getSummary: function () {
          return records.map(function (r) {
            return { date: r.date, weight: r.weight, sys: r.sys, dia: r.dia, glucose: r.glucose, fluid: r.fluid, meal: r.meal };
          });
        },
        add: addRecord,
        remove: removeRecord,
        clearAll: clearAll,
        disable: function () { /* 데이터는 기기에 남겨 두고 화면만 숨깁니다 */ }
      };
    }
  });
})();
