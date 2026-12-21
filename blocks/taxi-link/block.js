/* 블록: 콜택시 원터치 (taxi-link) — 여수 교통약자 이동지원센터(1588-0199) · 전남광역이동지원센터(1899-1110)
 * - 운영 데이터: data/taxi_link.json (app.js 가 불러 state.taxiLink 로 전달)
 * - 하는 일: 상황에 맞는 기관 추천, 출발·도착지 자동 복사, 1줄 통화 대본, tel:/sms:/공식 앱 열기,
 *   5분·10분 뒤 도착 준비 알림 타이머, 통화 메모와 이번 달 바우처 사용 기록(+1).
 * - 하지 않는 일: 자동 배차·자동 발신·자동 문자 전송·차량 임의 변경·공식 잔액 조회. 외부 전송 0.
 * - 조례(여수시 교통약자의 이동편의 증진 조례): 특별교통수단은 휠체어 이용자 우선 배차. 한도 소진 시에도
 *   자동으로 차량을 바꾸지 않고, 대안을 '우선 선택지'로 보여 주기만 합니다.
 */
(function () {
  'use strict';

  var KEY_FAVS = 'kc.taxiFavs';
  var KEY_LOG = 'kc.taxiLog';
  var KEY_REG = 'kc.taxiRegistered';
  var KEY_TIMER = 'kc.taxiArrivalTimer';
  var KEY_PICKLE = 'kc.taxiPickleConsent';

  function digits(tel) { return String(tel == null ? '' : tel).replace(/[^0-9+]/g, ''); }
  function telUri(tel) { return 'tel:' + digits(tel); }
  function isIOS() {
    var ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
    return /iPad|iPhone|iPod/.test(ua);
  }
  function smsUri(tel, body) {
    var num = digits(tel);
    var enc = encodeURIComponent(String(body || ''));
    return 'sms:' + num + (isIOS() ? '&body=' : '?body=') + enc;
  }
  /* 주민등록번호 같은 패턴은 대본·저장에서 지웁니다(민감번호 저장 거부). */
  function stripResidentNo(s) {
    return String(s == null ? '' : s).replace(/\d{6}\s*[-–]\s*\d{7}/g, '').replace(/\s+/g, ' ').trim();
  }
  function clean(s, max) { return stripResidentNo(s).slice(0, max || 120); }

  function kstParts(now) {
    var d = now instanceof Date ? now : new Date(now || Date.now());
    var parts = {};
    try {
      var fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short' });
      fmt.formatToParts(d).forEach(function (p) { parts[p.type] = p.value; });
    } catch (e) { /* ignore */ }
    var wdMap = { Mon: 'MON', Tue: 'TUE', Wed: 'WED', Thu: 'THU', Fri: 'FRI', Sat: 'SAT', Sun: 'SUN' };
    var iso = (parts.year || d.getFullYear()) + '-' + (parts.month || ('0' + (d.getMonth() + 1)).slice(-2)) + '-' + (parts.day || ('0' + d.getDate()).slice(-2));
    var hh = parts.hour === '24' ? '00' : (parts.hour || ('0' + d.getHours()).slice(-2));
    var mm = parts.minute || ('0' + d.getMinutes()).slice(-2);
    return { iso: iso, time: hh + ':' + mm, hour: Number(hh), weekday: wdMap[parts.weekday] || ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'][d.getDay()] };
  }
  function prettyDate(iso) {
    var p = String(iso || '').split('-');
    if (p.length !== 3) return String(iso || '');
    return p[0] + '년 ' + Number(p[1]) + '월 ' + Number(p[2]) + '일';
  }

  var FALLBACK_DATA = {
    operators: {
      yeosu: {
        name: '여수시 교통약자 이동지원센터', shortName: '여수 바우처·특별교통수단', primaryPhone: '1588-0199',
        hours: { voucher: '06:00~22:00', special: '24시간 연중무휴(전남광역 1899-1110 접수)' },
        apps: [{ name: '섬섬여수콜', playUrl: 'https://play.google.com/store/apps/details?id=com.anyall.cust.yeosu', iosUrl: 'https://apps.apple.com/kr/app/id6756790837' }],
        voucherPolicy: { monthlyRides: 15, monthlyKrw: 100000, hours: '06:00~22:00', balanceCheck: '전남광역이동지원센터 앱 > 바우처 잔액, 또는 1899-1110' }
      },
      jeonnam: {
        name: '전남광역이동지원센터', shortName: '전남광역(광주·시외·24시간)', primaryPhone: '1899-1110',
        hours: { special: '24시간 연중무휴' },
        apps: [{ name: '전남광역이동지원센터', playUrl: 'https://play.google.com/store/apps/details?id=com.nexict.nexthpcustomer.jeonnam', iosUrl: 'https://apps.apple.com/kr/app/id1599185550', webUrl: 'https://www.doumcall.kr' }],
        intercity: { booking: '하루 전 예약(여수 10:30~18:00, 선착순). 당일 즉시콜은 관외 가용차량의 30% 이내' }
      }
    },
    places: { hankook: { id: 'hankook', name: '여수한국병원', addr: '전남광주통합특별시 여수시 여천체육공원길 10(신기동)', tel: '061-653-2000', dialysisTel: '061-689-9045' } },
    rules: { intercityKeywords: ['광주', '전남대', '화순전남대', '순천', '광양'], nightStart: '22:00', nightEnd: '06:00' },
    scripts: {
      yeosuVoucher: '안녕하세요, 여수시 교통약자 등록자 {name}입니다. {date} {time}에 {from}에서 {to}까지 바우처택시 부탁드립니다.',
      yeosuSpecial: '안녕하세요, 여수시 교통약자 등록자 {name}입니다. {date} {time}에 {from}에서 {to}까지 특별교통수단 부탁드립니다.',
      intercity: '안녕하세요, 여수 거주 장애인콜택시 등록자 {name}입니다. {date} {time}에 여수 {from}에서 광주 {to}까지 관외 편도 예약 부탁드립니다.',
      general: '안녕하세요, 섬섬여수콜입니다. {date} {time}에 {from}에서 {to}까지 택시 부탁드립니다.'
    },
    messages: {
      noAutoDispatch: '콩케어는 배차를 대신하지 않아요. 아래 버튼을 눌러 직접 전화하거나 공식 앱을 열어 주세요.',
      wheelchairFirst: '특별교통수단은 휠체어 이용자 우선 배차예요. 대기가 길 수 있어요.',
      ordinanceNoAutoSwitch: '조례에 따라 바우처 한도가 소진돼도 차량을 자동으로 바꾸지 않아요. 아래에서 직접 골라 주세요.',
      balanceLabel: '정확한 잔액은 전남광역이동지원센터 앱 > 바우처 잔액 또는 1899-1110에서 확인하세요.',
      localRecordLabel: '이 숫자는 이 기기에 적은 내 기록이에요. 공식 잔액이 아니에요.'
    }
  };

  KongCareCore.define({
    id: 'taxi-link',
    init: function (api) {
      var $ = api.$;

      function data() {
        var st = api.getState();
        var d = st && st.taxiLink;
        if (d && d.operators) return d;
        var raw = api.store('kc.taxiLink');
        if (raw) { try { var o = JSON.parse(raw); if (o && o.operators) return o; } catch (e) { /* ignore */ } }
        return FALLBACK_DATA;
      }
      function msg(key, fallback) {
        var m = data().messages || {};
        return m[key] || fallback || '';
      }

      function isNight(hour) { return hour >= 22 || hour < 6; }

      /* 선택지 우선순위(표시 순서)만 계산합니다 — 차량을 임의로 배차하거나 차량을 바꾸지 않습니다. */
      function priorityOrder(rec, exhausted, night) {
        var r = rec || {};
        if (r.intercity) return ['intercity', 'special', 'voucher', 'general'];
        if (exhausted) return ['special', 'intercity', 'voucher', 'general'];
        if (night || r.night) return ['intercity', 'special', 'voucher', 'general'];
        return ['voucher', 'special', 'intercity', 'general'];
      }

      /* 자동 추천 규칙 — 도착지 우선 판정, 전부 기기 안 규칙 */
      function recommend(fromText, toText, now) {
        var d = data();
        var rules = d.rules || {};
        var kw = rules.intercityKeywords || [];
        var from = stripResidentNo(fromText || '');
        var to = stripResidentNo(toText || '');
        var t = kstParts(now || new Date());
        var night = isNight(t.hour);
        var toInter = kw.some(function (k) { return to.indexOf(k) >= 0; });
        var fromInter = kw.some(function (k) { return from.indexOf(k) >= 0; });
        var intercity = toInter || fromInter;
        var notes = [];
        var operator, phone, name, hours;
        var alternatives = [];
        var y = d.operators.yeosu, j = d.operators.jeonnam;
        if (intercity) {
          operator = 'jeonnam'; phone = j.primaryPhone; name = j.name; hours = (j.hours && j.hours.special) || '24시간 연중무휴';
          notes.push('출발지가 여수시일 때만 이용할 수 있어요. 운행지역은 전라남도·광주광역시 전 지역이에요.');
          notes.push((j.intercity && j.intercity.booking) || '관외(광주) 예약은 하루 전 10:30~18:00에 1899-1110(선착순)으로 예약해요.');
          alternatives.push({ operator: 'yeosu', name: y.name, phone: y.primaryPhone, label: '여수 관내 바우처(' + (y.hours && y.hours.voucher) + ')' });
        } else if (night) {
          operator = 'jeonnam'; phone = j.primaryPhone; name = j.name; hours = '24시간 연중무휴';
          notes.push('여수 콜센터(1588-0199)는 06:00~22:00 운영이에요. 밤에는 24시간 전남광역(1899-1110)으로 연결해요.');
          alternatives.push({ operator: 'yeosu', name: y.name, phone: y.primaryPhone, label: '여수 바우처(06:00~22:00)' });
        } else {
          operator = 'yeosu'; phone = y.primaryPhone; name = y.name; hours = (y.hours && y.hours.voucher) || '06:00~22:00';
          notes.push('여수 관내는 여수 교통약자 이동지원센터 1588-0199로 전화해요(바우처택시 06:00~22:00).');
          notes.push('특별교통수단(휠체어 밴)과 광주·시외는 전남광역이동지원센터 1899-1110(24시간)으로 연결해요.');
          alternatives.push({ operator: 'jeonnam', name: j.name, phone: j.primaryPhone, label: '전남광역·특별교통수단(24시간)' });
        }
        if (!from && !to) notes.push('출발지와 도착지를 넣으면 더 정확한 안내를 받을 수 있어요.');
        return { operator: operator, phone: phone, name: name, hours: hours, night: night, intercity: intercity, notes: notes, alternatives: alternatives };
      }

      /* 대본·복사·tel:/sms: 생성 */
      function buildScript(st) {
        var d = data();
        var s = st || {};
        var scripts = d.scripts || FALLBACK_DATA.scripts;
        var kind = s.kind || (s.operator === 'jeonnam' ? 'intercity' : 'voucher');
        var name = clean(s.name || '', 30) || '○○';
        var from = clean(s.from || '', 80);
        var to = clean(s.to || '', 80);
        var nowParts = kstParts(s.now || new Date());
        var date = s.date ? prettyDate(s.date) : prettyDate(nowParts.iso);
        var time = clean(s.time || '', 16) || nowParts.time;
        var tpl = scripts.yeosuVoucher;
        if (kind === 'special') tpl = scripts.yeosuSpecial;
        else if (kind === 'intercity') tpl = scripts.intercity;
        else if (kind === 'general') tpl = scripts.general;
        var text = String(tpl || '')
          .replace(/\{name\}/g, name).replace(/\{date\}/g, date).replace(/\{time\}/g, time)
          .replace(/\{from\}/g, from || '출발지').replace(/\{to\}/g, to || '도착지');
        text = stripResidentNo(text);
        var phone = (kind === 'special' || kind === 'intercity') ? (d.operators.jeonnam.primaryPhone || '1899-1110') : (d.operators.yeosu.primaryPhone || '1588-0199');
        return {
          text: text,
          copyText: (from || '출발지') + ' → ' + (to || '도착지'),
          telUri: telUri(phone),
          smsUri: smsUri(phone, text),
          phone: phone,
          kind: kind
        };
      }

      function voucherUsage(now) {
        var t = kstParts(now || new Date());
        var month = t.iso.slice(0, 7);
        var raw = api.store('kc.voucherUse');
        var obj = null;
        try { obj = raw ? JSON.parse(raw) : null; } catch (e) { obj = null; }
        if (!obj || obj.month !== month || !Array.isArray(obj.rides)) obj = { month: month, rides: [] };
        var policy = data().operators.yeosu.voucherPolicy || {};
        return { month: month, rides: obj.rides, used: obj.rides.length, limit: policy.monthlyRides || 15, krwLimit: policy.monthlyKrw || 100000 };
      }

      function roundRect(ctx, x, y, w, h, r) {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
      }
      /* 공식 앱을 열기만 합니다(딥링크 미검증 → 스토어/웹 주소만). */
      function openApp(url) {
        if (!url) return;
        var w = window.open(url, '_blank', 'noopener,noreferrer');
        if (!w) api.toast('공식 앱 주소를 새 창에서 열지 못했어요. 아래 링크를 길게 눌러 복사해 주세요.');
      }

      function getFavorites() {
        var raw = api.store(KEY_FAVS);
        try { var arr = raw ? JSON.parse(raw) : []; return Array.isArray(arr) ? arr : []; } catch (e) { return []; }
      }
      function saveFavorite(fav) {
        var list = getFavorites();
        var label = clean(fav && fav.label, 30);
        var text = clean(fav && fav.text, 120);
        if (!label || !text) return false;
        var id = (fav && fav.id) || ('fav-' + Date.now());
        list = list.filter(function (f) { return f.id !== id; });
        list.unshift({ id: id, label: label, text: text, kind: (fav && fav.kind) || 'custom' });
        api.store(KEY_FAVS, JSON.stringify(list.slice(0, 8)));
        return true;
      }
      function getLog() {
        var raw = api.store(KEY_LOG);
        try { var arr = raw ? JSON.parse(raw) : []; return Array.isArray(arr) ? arr : []; } catch (e) { return []; }
      }
      function addLog(entry) {
        var list = getLog();
        list.unshift({
          at: new Date().toISOString(),
          route: clean(entry && entry.route, 80),
          operator: (entry && entry.operator) || 'yeosu',
          kind: (entry && entry.kind) || 'voucher',
          script: clean(entry && entry.script, 200),
          memo: clean(entry && entry.memo, 120),
          via: 'self'
        });
        api.store(KEY_LOG, JSON.stringify(list.slice(0, 30)));
      }

      function setArrivalTimer(minutes) {
        var mins = Number(minutes) === 10 ? 10 : 5;
        var until = Date.now() + mins * 60000;
        api.store(KEY_TIMER, JSON.stringify({ until: until, minutes: mins }));
        api.toast(mins + '분 뒤 도착 준비 알림을 맞췄어요. 앱을 닫으면 울리지 않으니 캘린더 알림도 함께 등록하세요.');
        return until;
      }
      function checkArrivalTimer() {
        var raw = api.store(KEY_TIMER);
        if (!raw) return null;
        try {
          var t = JSON.parse(raw);
          if (t && t.until && Date.now() >= t.until) {
            api.store(KEY_TIMER, null);
            api.toast('차량이 도착할 시간이에요. 복지카드를 챙기고 출발 준비를 해 주세요.');
            return t;
          }
        } catch (e) { /* ignore */ }
        return null;
      }

      /* 동선: open(opts) → 시트 안에 출발·도착·선택 카드·대본·버튼 */
      function open(opts) {
        var o = opts || {};
        var d = data();
        var y = d.operators.yeosu, j = d.operators.jeonnam;
        var nowParts = kstParts(new Date());
        var state = {
          from: clean(o.fromText || o.from || '', 120),
          to: clean(o.toText || o.to || '', 120),
          date: o.date || nowParts.iso,
          time: o.time || nowParts.time,
          name: clean(o.name || '', 30),
          kind: o.kind || null,
          reason: o.reason || 'home'
        };
        var usage = voucherUsage();
        var exhausted = usage.used >= usage.limit;
        var rec = recommend(state.from, state.to, new Date());
        var order = priorityOrder(rec, exhausted, rec.night);
        if (!state.kind) {
          if (o.kind) state.kind = o.kind;
          else state.kind = order[0]; /* 우선 선택지 표시일 뿐, 자동 배차나 차량 변경이 아님 */
        }
        /* v3.3: 이번 달 바우처 기록이 한도에 닿았으면 바우처를 기본 선택으로 두지 않고 우선 선택지(특별교통수단·광역)를 먼저 보여 줍니다. 자동 배차나 차량 변경이 아니라 선택지 표시만 바꿉니다. */
        if (exhausted && state.kind === 'voucher') state.kind = order[0];

        var nodes = [];
        var head = api.el('div', { class: 'taxi-head' }, [
          api.el('p', { class: 'taxi-reason', text: o.reason === 'dialysis' ? '투석 가는 길·귀가 콜택시' : (o.reason === 'transplant' ? '이식일정·대학병원 이동 콜택시' : '콜택시 원터치') }),
          api.el('h3', { class: 'taxi-title', text: '어디서 어디로 갈까요?' })
        ]);
        nodes.push(head);

        var fromInput = api.el('input', { id: 'taxiFrom', class: 'text-input', type: 'text', maxlength: '120', value: state.from, placeholder: '출발지 (예: 여수한국병원)', attrs: { autocomplete: 'off' } });
        var toInput = api.el('input', { id: 'taxiTo', class: 'text-input', type: 'text', maxlength: '120', value: state.to, placeholder: '도착지 (예: 여수시 쌍봉동)', attrs: { autocomplete: 'off' } });
        nodes.push(api.el('div', { class: 'field-grid stack' }, [
          api.el('div', { class: 'field' }, [api.el('label', { for: 'taxiFrom', text: '출발지' }), fromInput]),
          api.el('div', { class: 'field' }, [api.el('label', { for: 'taxiTo', text: '도착지' }), toInput])
        ]));

        var recBox = api.el('div', { class: 'taxi-rec', id: 'taxiRec', attrs: { 'aria-live': 'polite' } });
        nodes.push(recBox);

        var opBox = api.el('div', { class: 'taxi-op-list', id: 'taxiOpList' });
        nodes.push(api.el('div', { class: 'sec-mini', text: '지금 상황에 맞는 선택지 (직접 고르기 · 자동 배차 없음)' }));
        nodes.push(opBox);

        var scriptBox = api.el('div', { class: 'taxi-script', id: 'taxiScript', attrs: { 'aria-live': 'polite' } });
        nodes.push(api.el('div', { class: 'sec-mini', text: '상담원에게 읽는 1줄 대본' }));
        nodes.push(scriptBox);
        nodes.push(api.el('p', { class: 'taxi-note', id: 'taxiNotes' }));

        var copyBtn = api.el('button', { type: 'button', class: 'btn ghost', id: 'taxiCopyAddr', dataset: { taxiAct: 'copy-addr' } }, '📋 주소 복사');
        var ttsBtn = api.el('button', { type: 'button', class: 'btn ghost', id: 'taxiTts', dataset: { taxiAct: 'tts' } }, '🔊 소리로 듣기');
        var callBtn = api.el('a', { class: 'btn taxi-call', id: 'taxiCallBtn', href: '#' }, '📞 전화하기');
        var smsBtn = api.el('a', { class: 'btn ghost', id: 'taxiSmsBtn', href: '#' }, '💬 문자로 접수 (문자 앱 열기)');
        nodes.push(api.el('div', { class: 'btn-row' }, [callBtn]));
        nodes.push(api.el('div', { class: 'btn-row two-col' }, [copyBtn, smsBtn]));
        nodes.push(api.el('div', { class: 'btn-row two-col' }, [
          ttsBtn,
          api.el('button', { type: 'button', class: 'btn ghost', id: 'taxiTimer5', dataset: { taxiAct: 'timer5' } }, '⏰ 5분 뒤 도착 준비')
        ]));
        nodes.push(api.el('div', { class: 'btn-row two-col' }, [
          api.el('button', { type: 'button', class: 'btn ghost', id: 'taxiTimer10', dataset: { taxiAct: 'timer10' } }, '⏰ 10분 뒤 도착 준비'),
          api.el('button', { type: 'button', class: 'btn ghost', id: 'taxiRecordRide', dataset: { taxiAct: 'record-ride' } }, '이번 달 바우처 사용 +1')
        ]));
        nodes.push(api.el('p', { class: 'taxi-warn', id: 'taxiWheelchairNote', text: msg('wheelchairFirst', '특별교통수단은 휠체어 이용자 우선 배차예요. 대기가 길 수 있어요.') }));

        var appBox = api.el('div', { class: 'btn-row two-col', id: 'taxiAppRow' });
        appBox.appendChild(api.el('button', { type: 'button', class: 'btn ghost', id: 'taxiAppYeosu', dataset: { taxiAct: 'app-yeosu' } }, '🚕 섬섬여수콜 앱 열기'));
        appBox.appendChild(api.el('button', { type: 'button', class: 'btn ghost', id: 'taxiAppJeonnam', dataset: { taxiAct: 'app-jeonnam' } }, '🚐 전남광역 앱·웹 열기'));
        nodes.push(appBox);

        var memoInput = api.el('input', { id: 'taxiMemo', class: 'text-input', type: 'text', maxlength: '120', placeholder: '예: 차량 12가3456 · 도착 13:08', attrs: { autocomplete: 'off' } });
        nodes.push(api.el('div', { class: 'field' }, [
          api.el('label', { for: 'taxiMemo', text: '통화 후 한 줄 메모 (이 기기에만 저장)' }), memoInput,
          api.el('button', { type: 'button', class: 'btn ghost', id: 'taxiMemoSave', dataset: { taxiAct: 'save-memo' } }, '메모 저장')
        ]));
        nodes.push(api.el('div', { class: 'taxi-log', id: 'taxiLog' }));

        nodes.push(api.el('p', { class: 'dev-note', text: msg('noAutoDispatch') + ' ' + msg('balanceLabel') }));
        nodes.push(api.el('div', { class: 'taxi-pickle' }, [
          api.el('button', { type: 'button', class: 'btn ghost', id: 'taxiPickleBtn', dataset: { taxiAct: 'pickle-request' } }, '🤖 피클에게 전화 맡기기 (옵션 · 기본 꺼짐)')
        ]));

        api.openSheet(o.title || '🚕 콜택시 불러주기', nodes, 'taxi');

        var root = $('#sheetBody');
        var kindOrder = order;

        function refresh() {
          state.from = clean(fromInput.value, 120);
          state.to = clean(toInput.value, 120);
          var r = recommend(state.from, state.to, new Date());
          var sc = buildScript(state);
          var phone = sc.phone;
          var op = (state.kind === 'special' || state.kind === 'intercity') ? j : y;
          recBox.replaceChildren();
          recBox.appendChild(api.el('strong', { text: '추천: ' + r.name + ' · ' + phone + ' (' + r.hours + ')' }));
          (r.notes || []).forEach(function (n) { recBox.appendChild(api.el('p', { class: 'taxi-note', text: n })); });
          if (state.kind === 'intercity' && !r.intercity) recBox.appendChild(api.el('p', { class: 'taxi-note', text: '광주·전남대 등 관외 이동은 하루 전 예약(여수 10:30~18:00, 선착순)이에요. 당일 즉시콜은 관외 가용차량의 30% 이내예요.' }));
          if (exhausted) recBox.appendChild(api.el('p', { class: 'taxi-warn', id: 'taxiExhaustBanner', text: msg('ordinanceNoAutoSwitch') + ' ' + msg('localRecordLabel') }));
          scriptBox.textContent = sc.text;
          var notesEl = $('#taxiNotes');
          if (notesEl) {
            var lines = [];
            if (state.name.trim() === '') lines.push('이름을 비우면 대본에 “○○”으로 들어가요. 이름·호수·주민번호는 넣지 않아도 돼요.');
            lines.push('결제는 승차 시 복지카드를 제시해요. 차량은 등록하신 번호로 연락해요.');
            notesEl.textContent = lines.join(' ');
          }
          callBtn.textContent = '📞 ' + phone + ' 전화하기';
          callBtn.setAttribute('href', sc.telUri);
          callBtn.setAttribute('data-tel', phone);
          smsBtn.setAttribute('href', sc.smsUri);
          if (state.kind === 'special' || state.kind === 'general') smsBtn.setAttribute('data-disabled-note', '문자 접수는 1899-1110만 가능해요(1588-0199는 전화).');
          drawOps(r);
        }

        function drawOps(r) {
          opBox.replaceChildren();
          var cards = [
            { kind: 'voucher', title: '① 여수 바우처택시', phone: y.primaryPhone, detail: '06:00~22:00 · 2026년 월 15회·10만 원 한도 · 기본 2km 500원+1km당 100원' },
            { kind: 'special', title: '② 장애인콜택시·휠체어 밴 (특별교통수단)', phone: j.primaryPhone, detail: '24시간 연중무휴 · 휠체어 이용자 우선 배차 · 여수 특장차 34대' },
            { kind: 'intercity', title: '③ 전남광역 (광주·시외)', phone: j.primaryPhone, detail: '24시간 · 출발지가 여수시일 때만 · 관외는 하루 전 10:30~18:00 예약' },
            { kind: 'general', title: '④ 일반 콜택시 (섬섬여수콜)', phone: y.primaryPhone, detail: '콜 이용료 무료 · 미터기 요금은 본인 부담' }
          ];
          var ordered = kindOrder.map(function (k) { return cards.filter(function (c) { return c.kind === k; })[0]; }).filter(Boolean);
          ordered.forEach(function (c, idx) {
            var selected = state.kind === c.kind;
            var badge = idx === 0 && (exhausted || r.intercity || r.night) ? '우선 선택지' : '';
            var btn = api.el('button', {
              type: 'button', class: 'taxi-op' + (selected ? ' selected' : ''), dataset: { taxiKind: c.kind },
              attrs: { 'aria-pressed': selected ? 'true' : 'false' }
            }, [
              api.el('span', { class: 'taxi-op-top' }, [
                api.el('strong', { text: c.title }),
                badge ? api.el('span', { class: 'taxi-badge', text: badge }) : null
              ]),
              api.el('span', { class: 'taxi-op-phone', text: c.phone }),
              api.el('span', { class: 'taxi-op-detail', text: c.detail }),
              c.kind === 'special' ? api.el('span', { class: 'taxi-op-warn', text: msg('wheelchairFirst') }) : null
            ]);
            btn.addEventListener('click', function () { state.kind = c.kind; refresh(); });
            opBox.appendChild(btn);
          });
        }

        function computeOrder(initialKind, r, isExhausted, usageNow) {
          return priorityOrder(r, isExhausted, r && r.night);
        }

        fromInput.addEventListener('input', refresh);
        toInput.addEventListener('input', refresh);
        root.__taxiHandler = function (e) {
          var b = e.target.closest ? e.target.closest('[data-taxi-act]') : null;
          if (!b) return;
          var act = b.getAttribute('data-taxi-act');
          if (act === 'copy-addr') {
            var sc = buildScript(state);
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(sc.copyText).then(function () { api.toast('주소를 복사했습니다: ' + sc.copyText); }, function () { api.toast('복사 권한이 없어요. 대본의 출발·도착지를 길게 눌러 복사해 주세요.'); });
            } else { api.toast('이 브라우저는 자동 복사를 지원하지 않아요. 대본의 출발·도착지를 길게 눌러 복사해 주세요.'); }
          } else if (act === 'tts') {
            try {
              if (window.speechSynthesis && window.SpeechSynthesisUtterance) {
                window.speechSynthesis.cancel();
                var u = new window.SpeechSynthesisUtterance(buildScript(state).text);
                u.lang = 'ko-KR'; u.rate = 0.86;
                window.speechSynthesis.speak(u);
                api.toast('대본을 읽어 드려요. 소리를 켜 주세요.');
              } else { api.toast('이 브라우저는 소리 읽기를 지원하지 않아요.'); }
            } catch (err) { api.toast('소리 읽기를 시작하지 못했어요.'); }
          } else if (act === 'timer5') { setArrivalTimer(5); }
          else if (act === 'timer10') { setArrivalTimer(10); }
          else if (act === 'record-ride') { recordRide('voucher'); refresh(); }
          else if (act === 'save-memo') {
            var memo = clean(memoInput.value, 120);
            addLog({ route: state.from + '>' + state.to, operator: (state.kind === 'special' || state.kind === 'intercity') ? 'jeonnam' : 'yeosu', kind: state.kind, script: buildScript(state).text, memo: memo });
            memoInput.value = '';
            api.toast('통화 메모를 이 기기에 저장했어요.');
            drawLog();
          } else if (act === 'app-yeosu') {
            var ya = (y.apps && y.apps[0]) || {};
            openApp(isIOS() ? ya.iosUrl : ya.playUrl);
          } else if (act === 'app-jeonnam') {
            var ja = (j.apps && j.apps[0]) || {};
            openApp(isIOS() ? ja.iosUrl : (ja.webUrl || ja.playUrl));
          } else if (act === 'pickle-request') {
            showPickleConsent();
          }
        };
        if (!root.__taxiBound) {
          root.__taxiBound = true;
          root.addEventListener('click', function (e) { if (root.__taxiHandler) root.__taxiHandler(e); });
        }

        function drawLog() {
          var box = $('#taxiLog');
          if (!box) return;
          box.replaceChildren();
          var list = getLog();
          if (!list.length) return;
          box.appendChild(api.el('div', { class: 'sec-mini', text: '최근 통화 메모' }));
          list.slice(0, 3).forEach(function (it) {
            box.appendChild(api.el('p', { class: 'taxi-log-row', text: (it.route || '-') + (it.memo ? ' · ' + it.memo : '') }));
          });
        }

        function showPickleConsent() {
          var wrap = api.el('div', { class: 'ara-consent', dataset: { consentKind: 'pickle-call' } });
          wrap.appendChild(api.el('h3', { class: 'consent-heading', text: '피클이 대신 전화해도 될까요?' }));
          wrap.appendChild(api.el('p', { class: 'consent-why', text: '피클 통화 대행은 아직 시험 전이라 기본으로 꺼 두었어요. 허락하셔도 지금은 자동으로 전화하지 않고, 직접 전화 버튼을 보여 드려요.' }));
          wrap.appendChild(api.el('p', { class: 'consent-detail', text: '공유하게 될 내용(허락 시): 출발지·도착지·시각·대본. 공유하지 않음: 주민번호·복지카드 번호·진단명.' }));
          var allow = api.el('button', { type: 'button', class: 'consent-allow', id: 'taxiPickleAllow', text: '네, 허락할게요' });
          var deny = api.el('button', { type: 'button', class: 'consent-deny', text: '아니요, 나중에요' });
          wrap.appendChild(api.el('div', { class: 'consent-actions' }, [allow, deny]));
          recBox.replaceChildren(wrap);
          recBox.scrollIntoView && recBox.scrollIntoView({ block: 'nearest' });
          deny.addEventListener('click', function () { recBox.replaceChildren(); api.toast('괜찮아요. 아무것도 보내지 않았어요.'); });
          allow.addEventListener('click', function () {
            api.store(KEY_PICKLE, JSON.stringify({ granted: true, at: new Date().toISOString() }));
            recBox.replaceChildren();
            var sc = buildScript(state);
            recBox.appendChild(api.el('p', { class: 'taxi-warn', text: '허락을 저장했어요. 피클 전화 대행은 아직 시험 전이라 꺼져 있어요. 아래 전화 버튼으로 직접 연결해 주세요.' }));
            recBox.appendChild(api.el('a', { class: 'btn taxi-call', href: sc.telUri }, '📞 내가 직접 전화하기 ' + sc.phone));
          });
        }

        function recordRide(kind) {
          var u = voucherUsage();
          var raw = api.store('kc.voucherUse');
          var obj = null;
          try { obj = raw ? JSON.parse(raw) : null; } catch (e) { obj = null; }
          if (!obj || obj.month !== u.month || !Array.isArray(obj.rides)) obj = { month: u.month, rides: [] };
          obj.rides.push({ at: new Date().toISOString(), kind: kind || 'voucher' });
          api.store('kc.voucherUse', JSON.stringify(obj));
          api.toast('이번 달 바우처 사용 기록을 +1 했어요 (내 기록 기준).');
        }

        drawLog();
        refresh();
        return { state: state, refresh: refresh };
      }

      /* 홈·교통 탭에 붙는 원터치 진입 패널 */
      function buildRoots() {
        var root = document.getElementById('taxiLinkRoot');
        if (root && !root.getAttribute('data-built')) {
          root.setAttribute('data-built', '1');
          root.appendChild(api.el('div', { class: 'panel taxi-quick-panel' }, [
            api.el('h2', null, [api.icon('i-taxi'), ' 콜택시 원터치 — 여수·전남광역']),
            api.el('p', { class: 'small', text: '여수 관내는 1588-0199(06:00~22:00), 광주·시외와 밤에는 24시간 전남광역 1899-1110이에요. 주소 복사·1줄 대본·전화·공식 앱 열기를 한 화면에서 도와드려요. 자동 배차는 하지 않아요.' }),
            api.el('div', { class: 'btn-row two-col' }, [
              api.el('button', { type: 'button', class: 'btn', id: 'taxiOpenQuick', dataset: { taxiAct: 'open-sheet' } }, [api.icon('i-taxi', 'ico-sm'), ' 콜택시 불러주기']),
              api.el('button', { type: 'button', class: 'btn ghost', id: 'taxiOpenPrefill', dataset: { taxiAct: 'open-sheet' } }, [api.icon('i-clock', 'ico-sm'), ' 내 일정으로 불러오기'])
            ]),
            api.el('p', { class: 'dev-note', text: '조례에 따라 특별교통수단은 휠체어 이용자 우선 배차이고, 바우처 한도가 소진돼도 차량을 자동으로 바꾸지 않아요.' })
          ]));
          root.addEventListener('click', function (e) {
            var b = e.target.closest ? e.target.closest('[data-taxi-act="open-sheet"]') : null;
            if (!b) return;
            var profile = null;
            try { profile = JSON.parse(api.store('kc.dialysisProfile') || 'null'); } catch (err) { profile = null; }
            if (b.id === 'taxiOpenPrefill' && profile) {
              open({ fromText: profile.homeText || '', toText: profile.hospitalText || '여수한국병원', name: profile.registrantName || '', reason: 'home' });
            } else {
              open({ reason: 'home' });
            }
          });
        }
        var homeBtn = document.getElementById('taxiHomeQuickBtn');
        if (homeBtn && !homeBtn.getAttribute('data-built')) {
          homeBtn.setAttribute('data-built', '1');
          homeBtn.addEventListener('click', function () { open({ reason: 'home' }); });
        }
      }

      buildRoots();
      api.on('tab:changed', buildRoots);
      api.on('data:changed', buildRoots);

      var ctl = {
        open: open,
        openPrefill: function (opts) { return open(opts || {}); },
        recommend: recommend,
        priorityOrder: priorityOrder,
        buildScript: buildScript,
        getFavorites: getFavorites,
        saveFavorite: saveFavorite,
        voucherUsage: voucherUsage,
        requestPickleCall: function (opts) { return open(opts || {}); },
        setArrivalTimer: setArrivalTimer,
        checkArrivalTimer: checkArrivalTimer,
        telUri: telUri,
        smsUri: smsUri,
        clean: clean,
        disable: function () { /* 열린 시트만 닫고 저장 기록은 남깁니다 */ }
      };
      if (typeof window !== 'undefined') window.KongCareTaxi = ctl;
      return ctl;
    }
  });
})();
