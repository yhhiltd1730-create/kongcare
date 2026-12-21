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
      var KEY_DLOG = 'kc.dialysisLog';
      var KEY_DOCPICK = 'kc.docChecklistPick';
      var DLOG_TAGS = ['어지럼', '쥐남', '가려움', '숨참', '기타'];
      var DLOG_FEEL = { ok: '괜찮음', tired: '조금 힘듦', very: '많이 힘듦' };

      function getDialysis() { return String(api.store(KEY_DIALYSIS) || ''); }
      function getMemo() { return String(api.store(KEY_MEMO) || ''); }
      function setDialysis(v) { api.store(KEY_DIALYSIS, String(v || '').slice(0, 120)); }
      function setMemo(v) { api.store(KEY_MEMO, String(v || '').slice(0, 300)); }

      /* v3.2: 투석 전/후 체중·컨디션 1탭 기록 — 판정·경고·목표선 없이 기록·산수·추이만 */
      function cleanText(s, max) { return String(s == null ? '' : s).replace(/\d{6}\s*[-–]\s*\d{7}/g, '').replace(/\s+/g, ' ').trim().slice(0, max || 120); }
      function getDialysisLog() {
        var raw = api.store(KEY_DLOG);
        try { var arr = raw ? JSON.parse(raw) : []; return Array.isArray(arr) ? arr : []; } catch (e) { return []; }
      }
      function saveDialysisLog(list) { api.store(KEY_DLOG, JSON.stringify((list || []).slice(-200))); }
      function parseWeight(v) {
        var n = Number(String(v == null ? '' : v).replace(',', '.').trim());
        if (String(v == null ? '' : v).trim() === '' || !isFinite(n)) return null;
        if (n <= 0 || n > 400) return null;
        return Math.round(n * 10) / 10;
      }
      function addDialysisLog(entry) {
        var e = entry || {};
        var pre = parseWeight(e.pre);
        var post = parseWeight(e.post);
        if (pre === null && post === null) return null;
        var feel = (e.feel && DLOG_FEEL[e.feel]) ? e.feel : '';
        var tags = Array.isArray(e.tags) ? e.tags.filter(function (t) { return DLOG_TAGS.indexOf(t) >= 0; }) : [];
        var row = {
          id: 'dl-' + Date.now(), date: /^\d{4}-\d{2}-\d{2}$/.test(String(e.date || '')) ? String(e.date) : todayISO(),
          pre: pre, post: post, feel: feel, tags: tags, memo: cleanText(e.memo, 120), at: new Date().toISOString()
        };
        var list = getDialysisLog();
        list.push(row);
        saveDialysisLog(list);
        return row;
      }
      function deltaText(row) {
        if (typeof row.pre !== 'number' || typeof row.post !== 'number') return '';
        var d = Math.round((row.post - row.pre) * 10) / 10;
        return '차이 ' + (d > 0 ? '+' : '') + fmtNum(d) + ' kg';
      }
      function dlogLine(row) {
        var bits = [];
        if (typeof row.pre === 'number') bits.push('전 ' + fmtNum(row.pre) + 'kg');
        if (typeof row.post === 'number') bits.push('후 ' + fmtNum(row.post) + 'kg');
        var txt = row.date + ' · ' + (bits.join(' → ') || '체중 미입력');
        var dt = deltaText(row);
        if (dt) txt += ' · ' + dt;
        if (row.feel && DLOG_FEEL[row.feel]) txt += ' · ' + DLOG_FEEL[row.feel];
        if (row.tags && row.tags.length) txt += ' · ' + row.tags.join('·');
        if (row.memo) txt += ' · ' + row.memo;
        return txt;
      }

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
        var dlog = getDialysisLog();
        if (dlog.length) {
          lines.push('최근 투석 전/후 기록(산수만, 판정 아님):');
          dlog.slice(-3).reverse().forEach(function (r) { lines.push(' - ' + dlogLine(r).slice(0, 90)); });
        }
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

        var dlogBox = q('#visitDialysisLog');
        if (dlogBox) {
          api.clearNode(dlogBox);
          var dlog = getDialysisLog();
          if (!dlog.length) dlogBox.appendChild(api.el('p', { class: 'visit-empty', text: '저장된 투석 전/후 기록이 없어요. 위 [투석 전/후 기록]에서 1탭으로 적을 수 있어요.' }));
          else {
            var dul = api.el('ul', { class: 'visit-list' });
            dlog.slice(-5).reverse().forEach(function (r) { dul.appendChild(api.el('li', { text: dlogLine(r) })); });
            dlogBox.appendChild(dul);
            dlogBox.appendChild(api.el('p', { class: 'visit-mini', text: '※ 본인 기록과 차이(산수)만 정리한 것이며 의학적 판정·위험 경고·목표선이 아니에요.' }));
          }
        }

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

        /* v3.2: 투석 전/후 체중·컨디션 1탭 기록 (식약처 웰니스 경계 — 판정·경고·목표선 없음) */
        var dlCard = api.el('div', { class: 'calc-card dl-card', id: 'dialysisLogCard' }, [
          api.el('h3', { text: '투석 전/후 체중·컨디션 1탭 기록 (판정 없음)' }),
          api.el('p', { class: 'small', text: '투석 전·후 체중과 오늘 기분을 적는 본인 기록이에요. 차이(산수)만 보여 주고 수치 판정·위험 경고·목표선은 하지 않아요. 식약처 웰니스·AI 기본법 경계에 따라 의학적 판단은 담당 의료진에게 맡겨요.' }),
          api.el('div', { class: 'field-grid' }, [
            api.el('div', { class: 'field' }, [api.el('label', { for: 'dlDate', text: '날짜' }), api.el('input', { id: 'dlDate', class: 'text-input', type: 'date', value: todayISO() })]),
            api.el('div', { class: 'field' }, [api.el('label', { for: 'dlPre', text: '투석 전 체중 (kg)' }), api.el('input', { id: 'dlPre', class: 'text-input', type: 'text', inputmode: 'decimal', placeholder: '예: 62.0', attrs: { autocomplete: 'off' } })]),
            api.el('div', { class: 'field' }, [api.el('label', { for: 'dlPost', text: '투석 후 체중 (kg)' }), api.el('input', { id: 'dlPost', class: 'text-input', type: 'text', inputmode: 'decimal', placeholder: '예: 60.8', attrs: { autocomplete: 'off' } })]),
            api.el('div', { class: 'field' }, [api.el('label', { for: 'dlMemo', text: '메모 (선택)' }), api.el('input', { id: 'dlMemo', class: 'text-input', type: 'text', maxlength: '120', placeholder: '예: 국물 적게 먹음', attrs: { autocomplete: 'off' } })])
          ]),
          api.el('span', { class: 'f-label', text: '오늘 어땠어요? (1탭)' }),
          api.el('div', { class: 'dl-feel-row', id: 'dlFeelRow' }, [
            api.el('button', { type: 'button', class: 'dl-chip', dataset: { dlFeel: 'ok' }, attrs: { 'aria-pressed': 'false' }, text: '괜찮음' }),
            api.el('button', { type: 'button', class: 'dl-chip', dataset: { dlFeel: 'tired' }, attrs: { 'aria-pressed': 'false' }, text: '조금 힘듦' }),
            api.el('button', { type: 'button', class: 'dl-chip', dataset: { dlFeel: 'very' }, attrs: { 'aria-pressed': 'false' }, text: '많이 힘듦' })
          ]),
          api.el('div', { class: 'dl-feel-row', id: 'dlTagRow' }, DLOG_TAGS.map(function (t) {
            return api.el('button', { type: 'button', class: 'dl-chip small', dataset: { dlTag: t }, attrs: { 'aria-pressed': 'false' }, text: t });
          })),
          api.el('div', { class: 'btn-row' }, [api.el('button', { type: 'button', class: 'btn', id: 'dlAdd', text: '오늘 투석 기록 저장 (1탭)' })]),
          api.el('p', { class: 'warm-line', id: 'dlWarmNote', attrs: { role: 'status', 'aria-live': 'polite' } }),
          api.el('div', { class: 'dl-list', id: 'dlList' }),
          api.el('p', { class: 'dev-note', text: '본인 기록 참고용 · 의학적 판단 아님. 이 기기에만 저장되고 진료실 1장 요약·오프라인 QR·인쇄 카드에 자동으로 들어가요.' })
        ]);
        root.appendChild(dlCard);

        /* v3.2: 복지 신청 서류 체크리스트 1장 인쇄 / PDF */
        var pickBox = api.el('div', { class: 'doc-pick', id: 'docPickList' });
        var stInfo = api.getState() && api.getState().info;
        var stKn = api.getState() && api.getState().knowledge;
        var infoItems = (stInfo && stInfo.items) || [];
        var pickSaved = null;
        try { pickSaved = JSON.parse(api.store(KEY_DOCPICK) || 'null'); } catch (err) { pickSaved = null; }
        var defaults = ['special-case', 'copay-cap', 'yeosu-kidney', 'energy-voucher'];
        infoItems.forEach(function (it) {
          var docs = stKn && stKn.items && stKn.items[it.id] && Array.isArray(stKn.items[it.id].docs) ? stKn.items[it.id].docs : (it.checklist || []);
          if (!docs.length) return;
          var cid = 'docpick-' + it.id;
          var cb = api.el('input', { type: 'checkbox', id: cid, dataset: { docPick: it.id } });
          if (Array.isArray(pickSaved) ? pickSaved.indexOf(it.id) >= 0 : defaults.indexOf(it.id) >= 0) cb.checked = true;
          pickBox.appendChild(api.el('label', { class: 'check-line', for: cid }, [cb, api.el('span', { text: it.title + ' (' + docs.length + '가지)' })]));
        });
        var clCard = api.el('div', { class: 'calc-card doc-card', id: 'docChecklistCard' }, [
          api.el('h3', { text: '복지 신청 서류 체크리스트 1장 (인쇄 / PDF)' }),
          api.el('p', { class: 'small', text: '신청할 복지를 고르면 챙길 서류를 ☐ 체크리스트 한 장으로 만들어요. 인쇄 창에서 종이 인쇄나 “PDF로 저장”을 고르세요. 계산기 입력값(소득·재산)은 담지 않아요.' }),
          pickBox,
          api.el('div', { class: 'btn-row two-col' }, [
            api.el('button', { type: 'button', class: 'btn', id: 'docChecklistPrint' }, [api.icon('i-print', 'ico-sm'), ' 서류 체크리스트 1장 인쇄 / PDF']),
            api.el('button', { type: 'button', class: 'btn ghost', id: 'docChecklistCopy' }, '준비물 글자 복사')
          ])
        ]);
        root.appendChild(clCard);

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
            api.el('h4', null, [api.icon('i-drop', 'ico-sm'), ' 최근 투석 전/후 체중·컨디션 (본인 기록)']),
            api.el('div', { id: 'visitDialysisLog' })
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

        /* ---- 투석 전/후 1탭 기록 ---- */
        var dlState = { feel: '', tags: [] };
        function refreshDlList() {
          var box = root.querySelector('#dlList');
          if (!box) return;
          api.clearNode(box);
          var list = getDialysisLog();
          if (!list.length) { box.appendChild(api.el('p', { class: 'calc-empty', text: '아직 저장된 기록이 없어요. 투석 전·후 체중을 넣고 [오늘 투석 기록 저장]을 눌러 주세요.' })); return; }
          list.slice(-5).reverse().forEach(function (r) {
            box.appendChild(api.el('div', { class: 'dl-row', dataset: { dlId: r.id } }, [
              api.el('span', { class: 'dl-line', text: dlogLine(r) }),
              api.el('button', { type: 'button', class: 'record-del', dataset: { dlDelete: r.id }, attrs: { 'aria-label': r.date + ' 기록 삭제' }, text: '삭제' })
            ]));
          });
        }
        root.querySelectorAll('[data-dl-feel]').forEach(function (b) {
          b.addEventListener('click', function () {
            var f = b.getAttribute('data-dl-feel');
            dlState.feel = (dlState.feel === f) ? '' : f;
            root.querySelectorAll('[data-dl-feel]').forEach(function (x) {
              var on = x.getAttribute('data-dl-feel') === dlState.feel;
              x.setAttribute('aria-pressed', on ? 'true' : 'false');
              x.classList.toggle('on', on);
            });
          });
        });
        root.querySelectorAll('[data-dl-tag]').forEach(function (b) {
          b.addEventListener('click', function () {
            var t = b.getAttribute('data-dl-tag');
            var i = dlState.tags.indexOf(t);
            if (i >= 0) dlState.tags.splice(i, 1); else dlState.tags.push(t);
            b.setAttribute('aria-pressed', dlState.tags.indexOf(t) >= 0 ? 'true' : 'false');
            b.classList.toggle('on', dlState.tags.indexOf(t) >= 0);
          });
        });
        root.querySelector('#dlAdd').addEventListener('click', function () {
          var preEl = root.querySelector('#dlPre'), postEl = root.querySelector('#dlPost'), memoEl = root.querySelector('#dlMemo'), dateEl = root.querySelector('#dlDate');
          var row = addDialysisLog({ date: dateEl ? dateEl.value : todayISO(), pre: preEl ? preEl.value : '', post: postEl ? postEl.value : '', feel: dlState.feel, tags: dlState.tags.slice(), memo: memoEl ? memoEl.value : '' });
          if (!row) { api.toast('투석 전 또는 후 체중을 숫자로 넣어 주세요(예: 62.0).'); return; }
          if (preEl) preEl.value = ''; if (postEl) postEl.value = ''; if (memoEl) memoEl.value = '';
          dlState.feel = ''; dlState.tags = [];
          root.querySelectorAll('[data-dl-feel], [data-dl-tag]').forEach(function (x) { x.setAttribute('aria-pressed', 'false'); x.classList.remove('on'); });
          refreshDlList();
          renderSummary();
          var wn = root.querySelector('#dlWarmNote');
          if (wn) wn.textContent = '오늘 기록을 저장했어요. 몸이 평소와 다르면 병원 선생님과 함께 확인해 주세요.';
          api.toast('오늘 투석 기록을 저장했어요 (이 기기에만 · 판정 없음).');
        });
        root.querySelector('#dlList').addEventListener('click', function (e) {
          var del = e.target.closest ? e.target.closest('[data-dl-delete]') : null;
          if (!del) return;
          saveDialysisLog(getDialysisLog().filter(function (r) { return r.id !== del.getAttribute('data-dl-delete'); }));
          refreshDlList();
          renderSummary();
          api.toast('기록을 지웠어요.');
        });
        refreshDlList();

        /* ---- 서류 체크리스트 1장 인쇄 / PDF ---- */
        function selectedDocItems() {
          var picks = [];
          root.querySelectorAll('[data-doc-pick]').forEach(function (cb) { if (cb.checked) picks.push(cb.getAttribute('data-doc-pick')); });
          return picks;
        }
        function buildChecklistText() {
          var picks = selectedDocItems();
          var lines = ['콩케어 복지 신청 준비물 체크리스트 — ' + todayISO(), '※ 참고용 · 최종 확인은 주민센터·129 · 입력값(소득·재산) 미포함', ''];
          infoItems.forEach(function (it) {
            if (picks.indexOf(it.id) < 0) return;
            var docs = stKn && stKn.items && stKn.items[it.id] && Array.isArray(stKn.items[it.id].docs) ? stKn.items[it.id].docs : (it.checklist || []);
            lines.push('[' + it.title + ']');
            docs.forEach(function (d) { lines.push('  ☐ ' + d); });
            if (it.where) lines.push('  신청처: ' + it.where);
            lines.push('');
          });
          lines.push('준비물 공통: 신분증 · 복지카드 · (있으면)진단서');
          lines.push('문의: 보건복지상담센터 129 · 여수시 노인장애인과 061-659-3732');
          return lines.join('\n');
        }
        function buildChecklistNode() {
          var picks = selectedDocItems();
          var wrap = api.el('div', { class: 'doc-sheet', id: 'docChecklistSheet' });
          wrap.appendChild(api.el('h3', { text: '복지 신청 준비물 체크리스트' }));
          wrap.appendChild(api.el('p', { class: 'doc-date', text: '날짜 ' + todayISO() + ' · 콩케어 · 참고용(입력값 미포함)' }));
          if (!picks.length) wrap.appendChild(api.el('p', { text: '고른 복지가 없어요. 위에서 신청할 복지를 체크해 주세요.' }));
          infoItems.forEach(function (it) {
            if (picks.indexOf(it.id) < 0) return;
            var docs = stKn && stKn.items && stKn.items[it.id] && Array.isArray(stKn.items[it.id].docs) ? stKn.items[it.id].docs : (it.checklist || []);
            var sec = api.el('section', { class: 'doc-sec' }, [api.el('h4', { text: it.title })]);
            docs.forEach(function (d) { sec.appendChild(api.el('p', { class: 'doc-line', text: '☐ ' + d })); });
            if (it.where) sec.appendChild(api.el('p', { class: 'doc-where', text: '신청처: ' + it.where }));
            wrap.appendChild(sec);
          });
          wrap.appendChild(api.el('p', { class: 'doc-foot', text: '준비물 공통: 신분증 · 복지카드 · (있으면)진단서 / 문의: 129 · 여수시 노인장애인과 061-659-3732 / 이 체크리스트는 안내용이며 최종 적용 여부는 관할 기관이 정합니다.' }));
          return wrap;
        }
        root.querySelector('#docPickList').addEventListener('change', function () {
          var picks = selectedDocItems();
          api.store(KEY_DOCPICK, JSON.stringify(picks));
        });
        root.querySelector('#docChecklistCopy').addEventListener('click', function () {
          var text = buildChecklistText();
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(function () { api.toast('준비물 체크리스트 글자를 복사했어요.'); }, function () { api.toast('복사 권한이 없어요. 인쇄/PDF 버튼을 눌러 주세요.'); });
          } else { api.toast('이 브라우저는 자동 복사를 지원하지 않아요. 인쇄/PDF 버튼을 눌러 주세요.'); }
        });
        root.querySelector('#docChecklistPrint').addEventListener('click', function () {
          var area = document.getElementById('printChecklistArea');
          if (area) { api.clearNode(area); area.appendChild(buildChecklistNode()); api.$all('[id]', area).forEach(function (n) { n.removeAttribute('id'); }); }
          document.body.classList.add('print-checklist');
          try { window.print(); } catch (e) { /* 인쇄 미지원 환경 */ }
          setTimeout(function () { if (document.body.classList.contains('print-checklist')) document.body.classList.remove('print-checklist'); }, 30000);
        });
        function cleanupChecklistPrint() {
          document.body.classList.remove('print-checklist');
          var area = document.getElementById('printChecklistArea');
          if (area) api.clearNode(area);
        }
        window.addEventListener('afterprint', cleanupChecklistPrint);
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
        getDialysisLog: getDialysisLog,
        addDialysisLog: addDialysisLog,
        dlogLine: dlogLine,
        cleanupPrint: function () {
          document.body.classList.remove('print-visit');
          document.body.classList.remove('print-checklist');
          var area = document.getElementById('printVisitArea');
          if (area) api.clearNode(area);
          var area2 = document.getElementById('printChecklistArea');
          if (area2) api.clearNode(area2);
        },
        disable: function () { /* 기록은 기기에 남겨 둡니다 */ }
      };
    }
  });
})();
