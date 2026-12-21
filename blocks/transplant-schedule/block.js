/* 블록: 이식대기 · 대학병원 정기일정 (transplant-schedule)
 * - 전남대학교병원(장기이식센터 062-220-5094) 등 병원과 다음 검사일을 저장하면
 *   D-7 / D-1 / D-day 카드와 .ics 캘린더 등록, 준비 서류 체크, 광주 이동 수단 안내를 보여 줍니다.
 * - 저장: kc.transplantSchedule · kc.transplantChecks (이 기기에만). 외부 전송 0.
 * - taxi-link 블록과는 단방향 연결: 콜택시 대본이 필요할 때만 KongCareTaxi.openPrefill 을 부릅니다.
 *   taxi-link 가 없어도 이 블록은 혼자 동작합니다.
 */
(function () {
  'use strict';

  var KEY_SCHEDULE = 'kc.transplantSchedule';
  var KEY_CHECKS = 'kc.transplantChecks';
  var PREP_DOCS = [
    '신분증 · 복지카드',
    '장애인증명서(최근 1개월, 해당 시)',
    '진료의뢰서 · 예약확인증',
    '이전 검사 결과지(있으면)',
    '복용 중인 약 목록(진료실 1장 요약)'
  ];

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function kstParts(now) {
    var d = now instanceof Date ? now : new Date(now || Date.now());
    var parts = {};
    try {
      var fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
      fmt.formatToParts(d).forEach(function (p) { parts[p.type] = p.value; });
    } catch (e) { /* ignore */ }
    return { iso: (parts.year || d.getFullYear()) + '-' + (parts.month || pad2(d.getMonth() + 1)) + '-' + (parts.day || pad2(d.getDate())), time: (parts.hour === '24' ? '00' : (parts.hour || pad2(d.getHours()))) + ':' + (parts.minute || pad2(d.getMinutes())) };
  }
  function clean(s, max) { return String(s == null ? '' : s).replace(/\d{6}\s*[-–]\s*\d{7}/g, '').replace(/\s+/g, ' ').trim().slice(0, max || 120); }
  function daysUntil(dateISO, now) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateISO || ''))) return null;
    var k = kstParts(now || new Date());
    var t0 = Date.UTC(Number(k.iso.slice(0, 4)), Number(k.iso.slice(5, 7)) - 1, Number(k.iso.slice(8, 10)));
    var t1 = Date.UTC(Number(dateISO.slice(0, 4)), Number(dateISO.slice(5, 7)) - 1, Number(dateISO.slice(8, 10)));
    return Math.round((t1 - t0) / 86400000);
  }
  function prettyDate(iso) { var p = String(iso || '').split('-'); return p.length === 3 ? (Number(p[1]) + '월 ' + Number(p[2]) + '일') : String(iso || ''); }
  function telUri(tel) { return 'tel:' + String(tel || '').replace(/[^0-9+]/g, ''); }

  KongCareCore.define({
    id: 'transplant-schedule',
    init: function (api) {
      var $ = api.$;

      function places() {
        var st = api.getState();
        var d = (st && st.taxiLink) || null;
        if (!d) { try { d = JSON.parse(api.store('kc.taxiLink') || 'null'); } catch (e) { d = null; } }
        var p = (d && d.places) || {};
        var cnuh = p.cnuh || { name: '전남대학교병원', addr: '전남광주통합특별시 동구 제봉로 42(학동)', tel: '062-1899-0000', transplantCenterTel: '062-220-5094' };
        var hwasun = p['cnuh-hwasun'] || { name: '화순전남대학교병원' };
        var hankook = p.hankook || { name: '여수한국병원' };
        return [
          { id: 'cnuh', name: cnuh.name, addr: cnuh.addr || '', tel: cnuh.tel || '', transplantTel: cnuh.transplantCenterTel || '062-220-5094', intercity: true },
          { id: 'cnuh-hwasun', name: hwasun.name, intercity: true },
          { id: 'hankook', name: hankook.name, addr: hankook.addr || '', tel: hankook.dialysisTel || hankook.tel || '', intercity: false }
        ];
      }
      function compareList() {
        var d = null;
        try { d = JSON.parse(api.store('kc.taxiLink') || 'null'); } catch (e) { d = null; }
        if (d && Array.isArray(d.intercityCompare)) return d.intercityCompare;
        return [
          { id: 'intercity-call', title: '관외 장애인콜택시 (1899-1110)', detail: '출발지가 여수시일 때만, 광주 전역 이동. 하루 전 10:30~18:00 예약(선착순).' },
          { id: 'ktx', title: 'KTX·열차 장애인 할인', detail: '장애 정도가 심한 장애인 50% + 보호자 1인 50% 할인.' },
          { id: 'bus', title: '고속·시외버스', detail: '운수사·노선별 할인 여부가 달라요. 예매 전 운수사·터미널에 확인하세요.' },
          { id: 'car', title: '자차 이용', detail: '고속도로 통행료 50% 감면, 자동차세 면제.' }
        ];
      }
      function getSchedule() {
        var raw = api.store(KEY_SCHEDULE);
        try { var arr = raw ? JSON.parse(raw) : []; return Array.isArray(arr) ? arr : []; } catch (e) { return []; }
      }
      function saveSchedule(list) { api.store(KEY_SCHEDULE, JSON.stringify((list || []).slice(0, 30))); }
      function addSchedule(row) {
        var list = getSchedule();
        var place = clean(row && row.place, 60);
        var date = String((row && row.date) || '');
        if (!place || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
        var item = {
          id: 'tp-' + Date.now(),
          place: place,
          placeId: clean(row.placeId, 30) || 'custom',
          date: date,
          time: /^\d{2}:\d{2}$/.test(String(row.time || '')) ? String(row.time) : '09:30',
          kind: clean(row.kind, 20) || '정기검사',
          note: clean(row.note, 120)
        };
        list.push(item);
        list.sort(function (a, b) { return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0); });
        saveSchedule(list);
        return item;
      }
      function removeSchedule(id) {
        saveSchedule(getSchedule().filter(function (x) { return x.id !== id; }));
      }
      function getChecks() {
        try { return JSON.parse(api.store(KEY_CHECKS) || '{}') || {}; } catch (e) { return {}; }
      }
      function setCheck(key, on) {
        var obj = getChecks();
        if (on) obj[key] = true; else delete obj[key];
        api.store(KEY_CHECKS, JSON.stringify(obj));
      }

      function icsDate(iso) { return String(iso).replace(/-/g, ''); }
      function addMin(hhmm, mins) {
        var p = String(hhmm || '09:30').split(':');
        var t = (Number(p[0]) * 60 + Number(p[1] || 0) + mins) % 1440;
        return pad2(Math.floor(t / 60)) + pad2(t % 60) + '00';
      }
      function buildIcsFor(item) {
        var stamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
        var start = icsDate(item.date) + 'T' + String(item.time || '09:30').replace(':', '') + '00';
        var end = icsDate(item.date) + 'T' + addMin(item.time || '09:30', 60);
        var isInter = item.placeId === 'cnuh' || item.placeId === 'cnuh-hwasun';
        var desc = isInter
          ? '이식대기·대학병원 일정 — 관외 콜택시는 하루 전 10:30~18:00에 1899-1110으로 예약. 콩케어 https://kongcare.vercel.app/?taxi=auto'
          : '이식대기·대학병원 일정 — 콩케어 https://kongcare.vercel.app/?taxi=auto';
        return [
          'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//KongCare//Transplant Schedule//KO', 'CALSCALE:GREGORIAN',
          'BEGIN:VEVENT', 'UID:' + item.id + '@kongcare.vercel.app', 'DTSTAMP:' + stamp,
          'DTSTART;TZID=Asia/Seoul:' + start, 'DTEND;TZID=Asia/Seoul:' + end,
          'SUMMARY:' + (item.kind || '검사') + ' — ' + item.place,
          'DESCRIPTION:' + desc,
          'BEGIN:VALARM', 'TRIGGER:-P7D', 'ACTION:DISPLAY', 'DESCRIPTION:검사일 7일 전 — 교통편 확인', 'END:VALARM',
          'BEGIN:VALARM', 'TRIGGER:-P1D', 'ACTION:DISPLAY', 'DESCRIPTION:검사일 전날 — 오늘 10:30~18:00 관외예약', 'END:VALARM',
          'BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', 'DESCRIPTION:검사일 — 준비물 챙겨 출발', 'END:VALARM',
          'END:VEVENT', 'END:VCALENDAR', ''
        ].join('\r\n');
      }
      function exportIcs(item) {
        var ics = buildIcsFor(item);
        try {
          var blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
          var url = URL.createObjectURL(blob);
          var a = document.createElement('a');
          a.href = url; a.download = 'kongcare-transplant-' + item.date + '.ics';
          document.body.appendChild(a); a.click();
          setTimeout(function () { try { document.body.removeChild(a); URL.revokeObjectURL(url); } catch (e) { /* ignore */ } }, 500);
          api.toast('일정을 캘린더 파일(.ics)로 만들었어요.');
        } catch (e) { api.toast('캘린더 파일을 만들지 못했어요.'); }
        return ics;
      }

      function openTaxiFor(item) {
        var taxi = window.KongCareTaxi;
        if (!taxi || typeof taxi.openPrefill !== 'function') { api.toast('콜택시 블록이 꺼져 있어요. 내 설정 → 자세한 설정 → 블록 관리에서 켤 수 있어요.'); return; }
        var profile = null;
        try { profile = JSON.parse(api.store('kc.dialysisProfile') || 'null'); } catch (e) { profile = null; }
        var isInter = item.placeId === 'cnuh' || item.placeId === 'cnuh-hwasun';
        taxi.openPrefill({
          fromText: (profile && profile.homeText) || '여수 출발',
          toText: item.place,
          date: item.date, time: item.time,
          kind: isInter ? 'intercity' : 'voucher',
          name: (profile && profile.registrantName) || '',
          reason: 'transplant'
        });
      }

      function ddayInfo(days) {
        if (days === null) return { label: 'D-?', cls: '' };
        if (days < 0) return { label: '지난 일정', cls: 'past' };
        if (days === 0) return { label: 'D-DAY', cls: 'today' };
        if (days === 1) return { label: 'D-1', cls: 'soon' };
        if (days === 7) return { label: 'D-7', cls: 'week' };
        return { label: 'D-' + days, cls: '' };
      }

      function render() {
        var root = document.getElementById('transplantScheduleRoot');
        if (!root) return;
        var list = getSchedule();
        var pl = places();
        var checks = getChecks();
        api.clearNode(root);

        var panel = api.el('div', { class: 'panel tp-panel' });
        panel.appendChild(api.el('h2', null, [api.icon('i-cal'), ' 이식대기 · 대학병원 정기일정']));
        panel.appendChild(api.el('p', { class: 'small', text: '전남대학교병원 장기이식센터 등 병원과 다음 검사일을 저장하면 D-7·D-1·D-day 카드로 교통편·준비 서류·관외예약 시각을 챙겨 드려요. 일정은 이 기기에만 저장돼요.' }));
        var center = pl[0];
        panel.appendChild(api.el('p', { class: 'tp-center' }, [
          '장기이식센터 ', api.el('a', { class: 'tp-tel', href: telUri(center.transplantTel), dataset: { tpTel: center.transplantTel } }, ['📞 ' + center.transplantTel + ' (전남대병원)']),
          ' · 대표 ', api.el('a', { class: 'tp-tel-sub', href: telUri(center.tel) }, [center.tel]), ' · ' + center.addr
        ]));

        /* 추가 폼 */
        var placeSel = api.el('select', { id: 'tpPlace', class: 'select-input' });
        pl.forEach(function (p) { placeSel.appendChild(api.el('option', { value: p.id, text: p.name + (p.intercity ? ' (광주·관외)' : ' (여수)') })); });
        placeSel.appendChild(api.el('option', { value: 'custom', text: '직접 입력' }));
        var customIn = api.el('input', { id: 'tpPlaceCustom', class: 'text-input', type: 'text', maxlength: '60', placeholder: '병원 이름 직접 입력', attrs: { autocomplete: 'off' } });
        var dateIn = api.el('input', { id: 'tpDate', class: 'text-input', type: 'date' });
        var timeIn = api.el('input', { id: 'tpTime', class: 'text-input', type: 'time', value: '09:30' });
        var kindSel = api.el('select', { id: 'tpKind', class: 'select-input' }, [
          api.el('option', { value: '정기검사', text: '정기검사' }),
          api.el('option', { value: '외래진료', text: '외래진료' }),
          api.el('option', { value: '이식 상담', text: '이식 상담' }),
          api.el('option', { value: '기타', text: '기타' })
        ]);
        var noteIn = api.el('input', { id: 'tpNote', class: 'text-input', type: 'text', maxlength: '120', placeholder: '예: 혈액검사·이식외래', attrs: { autocomplete: 'off' } });
        var addBtn = api.el('button', { type: 'button', class: 'btn', id: 'tpAdd', text: '일정 저장' });
        var formBox = api.el('div', { class: 'tp-form' }, [
          api.el('div', { class: 'field-grid' }, [
            api.el('div', { class: 'field' }, [api.el('label', { for: 'tpPlace', text: '병원' }), placeSel]),
            api.el('div', { class: 'field' }, [api.el('label', { for: 'tpPlaceCustom', text: '직접 입력 (병원을 직접 입력할 때)' }), customIn])
          ]),
          api.el('div', { class: 'field-grid' }, [
            api.el('div', { class: 'field' }, [api.el('label', { for: 'tpDate', text: '검사·진료 날짜' }), dateIn]),
            api.el('div', { class: 'field' }, [api.el('label', { for: 'tpTime', text: '시각' }), timeIn])
          ]),
          api.el('div', { class: 'field-grid' }, [
            api.el('div', { class: 'field' }, [api.el('label', { for: 'tpKind', text: '종류' }), kindSel]),
            api.el('div', { class: 'field' }, [api.el('label', { for: 'tpNote', text: '메모 (선택)' }), noteIn])
          ]),
          addBtn
        ]);
        panel.appendChild(api.el('div', { class: 'btn-row' }, [
          api.el('button', { type: 'button', class: 'btn ghost', id: 'tpFormToggle', text: '＋ 다음 검사일 추가' })
        ]));
        panel.appendChild(formBox);

        /* 일정 카드 */
        var listBox = api.el('div', { class: 'tp-list', id: 'tpList' });
        if (!list.length) {
          listBox.appendChild(api.el('p', { class: 'calc-empty', text: '아직 저장된 검사 일정이 없어요. [＋ 다음 검사일 추가]로 등록하면 D-7·D-1·D-day 카드가 자동으로 바뀌어요.' }));
        }
        list.forEach(function (item) {
          var days = daysUntil(item.date, new Date());
          var dd = ddayInfo(days);
          var card = api.el('article', { class: 'tp-item ' + dd.cls, dataset: { tpId: item.id, tpDays: days === null ? '' : String(days) } });
          card.appendChild(api.el('div', { class: 'tp-top' }, [
            api.el('span', { class: 'tp-dday', text: dd.label }),
            api.el('div', { class: 'tp-titles' }, [
              api.el('strong', { text: item.place }),
              api.el('span', { class: 'tp-sub', text: item.date + ' ' + item.time + ' · ' + (item.kind || '검사') + (item.note ? ' · ' + item.note : '') })
            ]),
            api.el('button', { type: 'button', class: 'record-del', dataset: { tpDelete: item.id }, attrs: { 'aria-label': item.place + ' 일정 삭제' }, text: '삭제' })
          ]));

          var isInter = item.placeId === 'cnuh' || item.placeId === 'cnuh-hwasun';
          var banner = '';
          if (days === 7) banner = '검사일 7일 전이에요 — 교통편(관외 콜택시 예약)과 준비물을 확인하세요.';
          else if (days === 1) banner = '내일 검사일이에요 — 오늘 10:30~18:00에 1899-1110으로 관외예약을 준비하세요(하루 전 선착순).';
          else if (days === 0) banner = '오늘 검사일이에요 — 지금 콜택시를 부르고 준비물을 챙기세요.';
          else if (days !== null && days < 0) banner = '지난 일정이에요. 다음 일정을 새로 등록해 주세요.';
          if (banner) card.appendChild(api.el('p', { class: 'tp-banner', text: banner }));

          var callLabel = days === 1 ? '📞 1899-1110 관외예약 대본 준비' : (days === 0 ? '🚕 지금 콜택시 부르기' : (isInter ? '🚕 관외 콜택시 대본 준비' : '🚕 콜택시 대본 준비'));
          var callBtn = api.el('button', { type: 'button', class: 'btn' + ((days === 1 || days === 0) ? '' : ' ghost'), dataset: { tpCall: item.id } }, [api.icon('i-taxi', 'ico-sm'), ' ' + callLabel]);
          callBtn.addEventListener('click', function () { openTaxiFor(item); });
          var icsBtn = api.el('button', { type: 'button', class: 'btn ghost', dataset: { tpIcs: item.id } }, [api.icon('i-cal', 'ico-sm'), ' 캘린더에 넣기 (.ics)']);
          icsBtn.addEventListener('click', function () { exportIcs(item); });
          card.appendChild(api.el('div', { class: 'btn-row two-col' }, [callBtn, icsBtn]));

          if (isInter) {
            card.appendChild(api.el('p', { class: 'tp-note', text: '광주 관외: 출발지가 여수시일 때만 이용 가능. 하루 전 예약(여수 10:30~18:00, 선착순). 당일 즉시콜은 관외 가용차량의 30% 이내. 장기이식센터 062-220-5094.' }));
          }
          card.appendChild(api.el('div', { class: 'sec-mini', text: '준비 서류 체크' }));
          PREP_DOCS.forEach(function (doc, i) {
            var key = item.id + '#' + i;
            var cid = 'tpchk-' + item.id + '-' + i;
            var cb = api.el('input', { type: 'checkbox', id: cid, dataset: { tpCheck: key } });
            if (checks[key]) cb.checked = true;
            card.appendChild(api.el('label', { class: 'check-line', for: cid }, [cb, api.el('span', { text: doc })]));
          });
          listBox.appendChild(card);
        });
        panel.appendChild(listBox);

        /* 광주 이동 수단 비교 */
        panel.appendChild(api.el('div', { class: 'sec-mini', text: '광주 대학병원 가는 길 — 이동 수단 비교' }));
        var cmp = api.el('div', { class: 'tp-compare', id: 'tpCompare' });
        compareList().forEach(function (c) {
          cmp.appendChild(api.el('div', { class: 'tp-cmp-row' }, [api.el('strong', { text: c.title }), api.el('span', { text: c.detail })]));
        });
        panel.appendChild(cmp);
        panel.appendChild(api.el('p', { class: 'dev-note', text: '이식 일정과 준비물 체크는 이 기기에만 저장돼요. 콜택시는 자동으로 부르지 않고, 대본·전화 버튼만 준비해 드려요.' }));

        root.appendChild(panel);

        formBox.hidden = list.length > 0;
        var toggle = panel.querySelector('#tpFormToggle');
        if (toggle) toggle.addEventListener('click', function () { formBox.hidden = !formBox.hidden; });
        addBtn.addEventListener('click', function () {
          var placeId = placeSel.value;
          var placeName;
          if (placeId === 'custom') placeName = clean(customIn.value, 60);
          else {
            var found = pl.filter(function (p) { return p.id === placeId; })[0];
            placeName = found ? found.name : '';
          }
          var added = addSchedule({ place: placeName, placeId: placeId, date: dateIn.value, time: timeIn.value, kind: kindSel.value, note: noteIn.value });
          if (!added) { api.toast('병원 이름과 날짜를 넣어 주세요.'); return; }
          render();
          api.toast('검사 일정을 저장했어요. D-7·D-1·D-day 카드로 챙겨 드릴게요.');
        });

        panel.addEventListener('click', function (e) {
          var del = e.target.closest ? e.target.closest('[data-tp-delete]') : null;
          if (del) { removeSchedule(del.getAttribute('data-tp-delete')); render(); api.toast('일정을 지웠어요.'); }
        });
        panel.addEventListener('change', function (e) {
          var cb = e.target.closest ? e.target.closest('[data-tp-check]') : null;
          if (cb) setCheck(cb.getAttribute('data-tp-check'), cb.checked);
        });
      }

      render();
      api.on('data:changed', function () { render(); });
      api.on('tab:changed', function () { render(); });

      var apiObj = {
        getSchedule: getSchedule,
        addSchedule: addSchedule,
        removeSchedule: removeSchedule,
        daysUntil: daysUntil,
        buildIcsFor: buildIcsFor,
        exportIcs: exportIcs,
        render: render,
        disable: function () { /* 저장 일정은 남겨 둡니다 */ }
      };
      if (typeof window !== 'undefined') window.KongCareTransplant = apiObj;
      return apiObj;
    }
  });
})();
