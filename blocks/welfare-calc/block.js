/* 블록: 복지 계산기 (100% 기기 내 로컬 계산)
 * - 의존: js/calculator.js (window.KongCareCalc), data/welfare_rules.json
 * - 입력값은 메모리에만 있고 저장·전송하지 않습니다.
 */
(function () {
  'use strict';

  KongCareCore.define({
    id: 'welfare-calc',
    init: function (api) {
      var $ = api.$;
      var year = '2026';
      var hh = 1;
      var lastResult = null;

      function toWonFromManwon(str) {
        var n = Number(String(str == null ? '' : str).replace(/[^0-9.-]/g, ''));
        if (!isFinite(n) || n < 0) n = 0;
        return Math.round(n * 10000);
      }
      function checkedRadio(name, fallback) {
        var elx = document.querySelector('input[name="' + name + '"]:checked');
        return elx ? elx.value : fallback;
      }
      function getRules() {
        var st = api.getState();
        return st ? st.rules : null;
      }
      function updateYearUI() {
        var rules = getRules();
        api.$all('[data-calc-year]').forEach(function (b) {
          b.setAttribute('aria-pressed', b.getAttribute('data-calc-year') === year ? 'true' : 'false');
        });
        var note = $('#yearNote');
        if (note) {
          if (rules && rules.years && rules.years[year]) note.textContent = rules.years[year].statusNote || '';
          else note.textContent = '기준표를 불러오는 중…';
        }
        var hhVal = $('#hhVal');
        if (hhVal) hhVal.textContent = hh + '명';
      }
      function collectInput() {
        return {
          year: year,
          householdSize: hh,
          region: $('#calcRegion') ? $('#calcRegion').value : 'other',
          monthlyIncome: toWonFromManwon($('#calcIncome') ? $('#calcIncome').value : 0),
          housingValue: toWonFromManwon($('#calcHousing') ? $('#calcHousing').value : 0),
          otherAssets: toWonFromManwon($('#calcOther') ? $('#calcOther').value : 0),
          financialAssets: toWonFromManwon($('#calcFinancial') ? $('#calcFinancial').value : 0),
          debt: toWonFromManwon($('#calcDebt') ? $('#calcDebt').value : 0),
          severity: checkedRadio('calcSeverity', 'severe'),
          hasSpouse: checkedRadio('calcSpouse', 'no') === 'yes',
          incomeIsEarned: $('#calcEarned') ? $('#calcEarned').checked : false,
          onBasicLivelihood: checkedRadio('calcOnBasic', 'unknown')
        };
      }
      function resultFigText(r) {
        if (r.limit !== null && r.limit !== undefined && r.recognized !== null && r.recognized !== undefined) {
          return '기준 ' + KongCareCalc.formatWon(r.limit) + ' · ' + r.basisLabel + ' ' + KongCareCalc.formatWon(r.recognized);
        }
        if (r.limit !== null && r.limit !== undefined) return '기준 ' + KongCareCalc.formatWon(r.limit);
        if (r.recognized !== null && r.recognized !== undefined) return r.basisLabel + ' ' + KongCareCalc.formatWon(r.recognized);
        return r.basisLabel || '';
      }
      function renderResult(result) {
        lastResult = result;
        var ph = $('#calcPlaceholder');
        if (ph) ph.hidden = true;
        var section = $('#calcResult');
        if (section) section.hidden = false;
        var fmt = KongCareCalc.formatWon;

        var sum = $('#calcSummary');
        api.clearNode(sum);
        sum.appendChild(api.el('h3', { text: '모의 계산 결과 · ' + result.yearLabel + (result.yearStatus === 'partial' ? ' (일부 잠정)' : '') }));
        var counts = api.el('div', { class: 'sum-counts' });
        var labelMap = { pass: '충족 가능성', borderline: '경계', over: '초과', check: '확인 필요', na: '해당 없음' };
        ['pass', 'borderline', 'check', 'over', 'na'].forEach(function (k) {
          if (result.counts[k] > 0) counts.appendChild(api.el('span', { class: 'sum-pill ' + k, text: labelMap[k] + ' ' + result.counts[k] }));
        });
        sum.appendChild(counts);

        var basic = result.breakdown.basic;
        var pension = result.breakdown.pension;
        var line = api.el('p', { class: 'sum-line' });
        line.appendChild(document.createTextNode('기준 중위소득(' + result.input.householdSize + '인) '));
        line.appendChild(api.el('b', { text: fmt(result.median) }));
        line.appendChild(document.createTextNode(' · 기초생활 소득인정액 '));
        line.appendChild(api.el('b', { text: fmt(basic.recognized) }));
        sum.appendChild(line);

        var brk = '월 소득 ' + fmt(basic.incomeEval) + ' + 재산 환산 ' + fmt(basic.propertyIncome) +
          ' (주거 ' + fmt(basic.housingIncome) + ' + 일반 ' + fmt(basic.generalIncome) + ' + 금융 ' + fmt(basic.financialIncome) + ')';
        if (result.input.severity === 'severe') brk += ' · 장애인연금 소득인정액 ' + fmt(pension.recognized);
        if (result.provisionalCount > 0) brk += ' · 일부 항목은 2027년 고시 전 값으로 잠정 계산했어요(표시됨).';
        sum.appendChild(api.el('p', { class: 'sum-break', text: brk }));

        var list = $('#calcResults');
        api.clearNode(list);
        result.results.forEach(function (r) {
          var card = api.el('article', { class: 'result-card', dataset: { status: r.status, program: r.programId } });
          card.appendChild(api.el('div', { class: 'rc-top' }, [
            api.el('h4', { text: r.title }),
            api.el('span', { class: 'status-chip ' + r.status, text: r.statusLabel })
          ]));
          var fig = resultFigText(r);
          if (fig) card.appendChild(api.el('p', { class: 'rc-fig', text: fig }));
          (r.reasons || []).forEach(function (reason) { card.appendChild(api.el('p', { class: 'rc-reason', text: reason })); });
          if (r.estimate) card.appendChild(api.el('p', { class: 'rc-estimate', text: r.estimate }));
          if (r.note) card.appendChild(api.el('p', { class: 'rc-note', text: r.note }));
          if (r.nextSteps && r.nextSteps.length) {
            var ul = api.el('ul', { class: 'rc-next' });
            r.nextSteps.forEach(function (s) { ul.appendChild(api.el('li', { text: s })); });
            card.appendChild(ul);
          }
          var foot = api.el('div', { class: 'rc-foot' });
          foot.appendChild(api.el('span', { class: 'rc-src', text: '출처: ' + (r.source || '-') }));
          if (r.provisional) foot.appendChild(api.el('span', { class: 'prov-badge', text: '2027 고시 전 잠정 기준' }));
          card.appendChild(foot);
          list.appendChild(card);
        });

        var disc = $('#calcDisclaimer');
        api.clearNode(disc);
        disc.appendChild(api.el('b', { text: '참고용 모의 계산입니다. ' }));
        disc.appendChild(document.createTextNode(result.disclaimer || ''));
        if (result.localOnlyNotice) disc.appendChild(document.createTextNode(' ' + result.localOnlyNotice));
      }
      function run(silentScroll) {
        var rules = getRules();
        if (!rules) { api.toast('기준표를 아직 불러오지 못했어요. 연결 후 다시 시도해 주세요.'); return null; }
        try {
          var result = KongCareCalc.evaluate(collectInput(), rules);
          renderResult(result);
          api.emit('calc:done', result);
          if (!silentScroll) {
            var sec = $('#calcResult');
            if (sec && sec.scrollIntoView) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
          return result;
        } catch (e) {
          api.toast('계산 중 문제가 생겼어요: ' + (e && e.message ? e.message : '알 수 없는 오류'));
          return null;
        }
      }
      function reset() {
        var form = $('#calcForm');
        if (form) form.reset();
        year = '2026';
        hh = 1;
        lastResult = null;
        $('#calcResult').hidden = true;
        $('#calcPlaceholder').hidden = false;
        api.clearNode($('#calcSummary'));
        api.clearNode($('#calcResults'));
        api.clearNode($('#calcDisclaimer'));
        updateYearUI();
      }

      // 이벤트
      api.$all('[data-calc-year]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          year = btn.getAttribute('data-calc-year');
          updateYearUI();
          if (lastResult !== null) run(true);
        });
      });
      $('#hhMinus').addEventListener('click', function () { hh = Math.max(1, hh - 1); updateYearUI(); });
      $('#hhPlus').addEventListener('click', function () { hh = Math.min(8, hh + 1); updateYearUI(); });
      ['#calcIncome', '#calcHousing', '#calcOther', '#calcFinancial', '#calcDebt'].forEach(function (sel) {
        var inp = $(sel);
        if (!inp) return;
        inp.addEventListener('input', function () {
          var cleaned = inp.value.replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, '');
          if (cleaned.length > 9) cleaned = cleaned.slice(0, 9);
          inp.value = cleaned;
        });
        inp.addEventListener('focus', function () { inp.select(); });
      });
      $('#calcForm').addEventListener('submit', function (e) { e.preventDefault(); run(false); });
      $('#calcReset').addEventListener('click', reset);
      $('#calcAskAra').addEventListener('click', function () { api.openAra(null); });

      api.on('data:changed', function () { updateYearUI(); if (lastResult !== null) run(true); });
      api.on('tab:changed', function (tab) { if (tab === 'calc') updateYearUI(); });

      updateYearUI();

      return {
        run: run,
        reset: reset,
        getYear: function () { return year; },
        getLastResult: function () { return lastResult; }
      };
    }
  });
})();
