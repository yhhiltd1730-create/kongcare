/* 블록: 투석 귀가 콜택시 패턴 (dialysis-taxi)
 * - 투석 요일·시작 시각·투석 시간(기본 4시간)을 한 번만 적어 두면
 *   ① 시작 40분 전(집→병원) ② 시작 4시간 뒤(병원→집)에 선제 카드/팝업으로 콜택시 선택·통화 대본을 제안합니다.
 * - 이번 달 바우처 사용 기록(N/15회)은 이 기기에 적은 '내 기록'이고, 공식 잔액은 전남광역 앱 > 바우처 잔액에서 확인합니다.
 * - v3.2 추가(위치 동의): [현재 위치를 우리 집으로 기억] · [현재 위치를 내 병원으로 기억] 버튼을 누를 때만
 *   navigator.geolocation.getCurrentPosition 을 1회 호출해 좌표를 이 기기(kc.dialysisProfile)에만 저장합니다.
 *   [🏠 집에 가자] 1탭은 현재 위치가 저장된 병원 500m 이내면 "저장된 병원 → 집", 아니면 "현재 위치 → 집",
 *   위치 권한이 없으면 "저장된 병원 → 집" 기본값으로 안전하게 준비합니다.
 * - 조례 준수: 바우처 한도 소진 시에도 차량을 자동으로 바꾸지 않고 우선 선택지로 표시만 합니다.
 * - 외부 서버 전송 0, 자동 발신 0, 자동 배차 0.
 */
(function () {
  'use strict';

  var KEY_PROFILE = 'kc.dialysisProfile';
  var KEY_TODAY = 'kc.dialysisToday';
  var KEY_VOUCHER = 'kc.voucherUse';
  var KEY_REG = 'kc.taxiRegistered';
  var DAYS = [
    { k: 'SUN', label: '일' }, { k: 'MON', label: '월' }, { k: 'TUE', label: '화' }, { k: 'WED', label: '수' },
    { k: 'THU', label: '목' }, { k: 'FRI', label: '금' }, { k: 'SAT', label: '토' }
  ];
  var NEAR_METERS = 500;

  function clean(s, max) {
    return String(s == null ? '' : s).replace(/\d{6}\s*[-–]\s*\d{7}/g, '').replace(/\s+/g, ' ').trim().slice(0, max || 120);
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function kstParts(now) {
    var d = now instanceof Date ? now : new Date(now || Date.now());
    var parts = {};
    try {
      var fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short' });
      fmt.formatToParts(d).forEach(function (p) { parts[p.type] = p.value; });
    } catch (e) { /* ignore */ }
    var wdMap = { Mon: 'MON', Tue: 'TUE', Wed: 'WED', Thu: 'THU', Fri: 'FRI', Sat: 'SAT', Sun: 'SUN' };
    var hh = parts.hour === '24' ? '00' : (parts.hour || pad2(d.getHours()));
    return {
      iso: (parts.year || d.getFullYear()) + '-' + (parts.month || pad2(d.getMonth() + 1)) + '-' + (parts.day || pad2(d.getDate())),
      time: hh + ':' + (parts.minute || pad2(d.getMinutes())),
      hour: Number(hh),
      weekday: wdMap[parts.weekday] || ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'][d.getDay()]
    };
  }
  function addMinutes(hhmm, mins) {
    var p = String(hhmm || '09:00').split(':');
    var total = (Number(p[0]) * 60 + Number(p[1] || 0) + Number(mins || 0)) % 1440;
    if (total < 0) total += 1440;
    return pad2(Math.floor(total / 60)) + ':' + pad2(total % 60);
  }
  function kstDateAt(dateISO, hhmm) {
    return new Date(dateISO + 'T' + hhmm + ':00+09:00');
  }
  function prettyTime(hhmm) {
    var p = String(hhmm || '').split(':');
    if (p.length !== 2) return String(hhmm || '');
    var h = Number(p[0]);
    var ampm = h < 12 ? '오전' : '오후';
    var hh = h % 12; if (hh === 0) hh = 12;
    return ampm + ' ' + hh + ':' + p[1];
  }
  function haversine(lat1, lng1, lat2, lng2) {
    var R = 6371000;
    function rad(x) { return x * Math.PI / 180; }
    var dLat = rad(lat2 - lat1), dLng = rad(lng2 - lng1);
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  }
  function prettyDate(iso) {
    var p = String(iso || '').split('-');
    if (p.length !== 3) return String(iso || '');
    return Number(p[1]) + '월 ' + Number(p[2]) + '일';
  }

  KongCareCore.define({
    id: 'dialysis-taxi',
    init: function (api) {
      var $ = api.$;
      var timers = [];

      function taxiData() {
        var st = api.getState();
        if (st && st.taxiLink && st.taxiLink.operators) return st.taxiLink;
        var raw = api.store('kc.taxiLink');
        if (raw) { try { var o = JSON.parse(raw); if (o && o.operators) return o; } catch (e) { /* ignore */ } }
        return {
          operators: { yeosu: { primaryPhone: '1588-0199', voucherPolicy: { monthlyRides: 15, monthlyKrw: 100000 } }, jeonnam: { primaryPhone: '1899-1110' } },
          places: { hankook: { id: 'hankook', name: '여수한국병원', addr: '전남광주통합특별시 여수시 여천체육공원길 10(신기동)', tel: '061-653-2000', dialysisTel: '061-689-9045' } },
          messages: { wheelchairFirst: '특별교통수단은 휠체어 이용자 우선 배차예요. 대기가 길 수 있어요.', ordinanceNoAutoSwitch: '조례에 따라 바우처 한도가 소진돼도 차량을 자동으로 바꾸지 않아요. 아래에서 직접 골라 주세요.', localRecordLabel: '이 숫자는 이 기기에 적은 내 기록이에요. 공식 잔액이 아니에요.', balanceLabel: '정확한 잔액은 전남광역이동지원센터 앱 > 바우처 잔액 또는 1899-1110에서 확인하세요.' }
        };
      }

      function defaults() {
        var d = taxiData();
        var h = (d.places && d.places.hankook) || {};
        return {
          homeText: '', homeCoord: null,
          hospitalId: 'hankook',
          hospitalText: h.name || '여수한국병원',
          hospitalAddr: h.addr || '',
          hospitalTel: h.dialysisTel || h.tel || '',
          hospitalCoord: null,
          days: [],
          startTime: '09:00',
          durationMin: 240,
          registrantName: ''
        };
      }
      function getProfile() {
        var raw = api.store(KEY_PROFILE);
        var base = defaults();
        if (!raw) return base;
        try {
          var o = JSON.parse(raw);
          if (!o || typeof o !== 'object') return base;
          var out = Object.assign({}, base, o);
          out.days = Array.isArray(out.days) ? out.days.filter(function (x) { return DAYS.some(function (d) { return d.k === x; }); }) : [];
          out.durationMin = Math.min(300, Math.max(180, Number(out.durationMin) || 240));
          return out;
        } catch (e) { return base; }
      }
      function saveProfile(p) {
        var base = getProfile();
        var out = Object.assign({}, base);
        if (p) {
          if (p.homeText !== undefined) out.homeText = clean(p.homeText, 120);
          if (p.hospitalText !== undefined) out.hospitalText = clean(p.hospitalText, 80) || base.hospitalText;
          if (p.hospitalId !== undefined) out.hospitalId = String(p.hospitalId || 'hankook');
          if (p.hospitalAddr !== undefined) out.hospitalAddr = clean(p.hospitalAddr, 160);
          if (p.hospitalTel !== undefined) out.hospitalTel = clean(p.hospitalTel, 30);
          if (p.startTime !== undefined && /^\d{2}:\d{2}$/.test(String(p.startTime))) out.startTime = String(p.startTime);
          if (p.durationMin !== undefined) out.durationMin = Math.min(300, Math.max(180, Number(p.durationMin) || 240));
          if (p.days !== undefined && Array.isArray(p.days)) out.days = p.days.filter(function (x) { return DAYS.some(function (d) { return d.k === x; }); });
          if (p.registrantName !== undefined) out.registrantName = clean(p.registrantName, 30);
          if (p.homeCoord !== undefined) out.homeCoord = sanitizeCoord(p.homeCoord);
          if (p.hospitalCoord !== undefined) out.hospitalCoord = sanitizeCoord(p.hospitalCoord);
        }
        api.store(KEY_PROFILE, JSON.stringify(out));
        return out;
      }
      function sanitizeCoord(c) {
        if (!c || typeof c !== 'object') return null;
        var lat = Number(c.lat), lng = Number(c.lng);
        if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
        return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, at: c.at || new Date().toISOString() };
      }

      function getTodayState() {
        var raw = api.store(KEY_TODAY);
        if (!raw) return null;
        try { var o = JSON.parse(raw); return (o && typeof o === 'object') ? o : null; } catch (e) { return null; }
      }
      function saveTodayState(st) { api.store(KEY_TODAY, JSON.stringify(st)); }

      function startToday(now) {
        var n = now instanceof Date ? now : new Date(now || Date.now());
        var k = kstParts(n);
        var p = getProfile();
        var endAt = addMinutes(p.startTime, p.durationMin);
        var st = {
          date: k.iso, startAt: p.startTime, endAt: endAt,
          startedAt: n.toISOString(), prompted: false, snoozedUntil: null, snoozeCount: 0
        };
        saveTodayState(st);
        renderRoot();
        return st;
      }

      function getVoucherUsage(now) {
        var k = kstParts(now || new Date());
        var month = k.iso.slice(0, 7);
        var raw = api.store(KEY_VOUCHER);
        var obj = null;
        try { obj = raw ? JSON.parse(raw) : null; } catch (e) { obj = null; }
        if (!obj || obj.month !== month || !Array.isArray(obj.rides)) obj = { month: month, rides: [] };
        var policy = taxiData().operators.yeosu.voucherPolicy || {};
        return { month: month, rides: obj.rides, used: obj.rides.length, limit: policy.monthlyRides || 15, krwLimit: policy.monthlyKrw || 100000, empty: obj.rides.length === 0 };
      }
      function recordVoucherRide(now) {
        var u = getVoucherUsage(now);
        var raw = api.store(KEY_VOUCHER);
        var obj = null;
        try { obj = raw ? JSON.parse(raw) : null; } catch (e) { obj = null; }
        if (!obj || obj.month !== u.month || !Array.isArray(obj.rides)) obj = { month: u.month, rides: [] };
        obj.rides.push({ at: (now instanceof Date ? now : new Date()).toISOString(), kind: 'voucher' });
        api.store(KEY_VOUCHER, JSON.stringify(obj));
        renderRoot();
        return getVoucherUsage(now);
      }
      function removeVoucherRide(index, now) {
        var u = getVoucherUsage(now);
        var raw = api.store(KEY_VOUCHER);
        var obj = null;
        try { obj = raw ? JSON.parse(raw) : null; } catch (e) { obj = null; }
        if (!obj || !Array.isArray(obj.rides)) return u;
        if (index >= 0 && index < obj.rides.length) obj.rides.splice(index, 1);
        api.store(KEY_VOUCHER, JSON.stringify(obj));
        renderRoot();
        return getVoucherUsage(now);
      }

      /* 오늘 투석일이면 시작 40분 전 / 종료(시작+4시간) 시점을 돌려줍니다. */
      function checkDuePrompt(now) {
        var n = now instanceof Date ? now : new Date(now || Date.now());
        var k = kstParts(n);
        var p = getProfile();
        if (!p.days || !p.days.length) return { due: false, reason: 'no-days' };
        if (p.days.indexOf(k.weekday) < 0) return { due: false, reason: 'not-today' };
        var startDate = kstDateAt(k.iso, p.startTime);
        var scheduledEnd = kstDateAt(k.iso, addMinutes(p.startTime, p.durationMin));
        var today = getTodayState();
        var started = !!(today && today.date === k.iso);
        if (started) {
          var endDate = kstDateAt(k.iso, today.endAt || addMinutes(today.startAt || p.startTime, p.durationMin));
          if (n.getTime() >= endDate.getTime()) {
            if (today.prompted) return { due: false, reason: 'prompted' };
            if (today.snoozedUntil && n.getTime() < new Date(today.snoozedUntil).getTime()) return { due: false, reason: 'snoozed' };
            return { due: true, kind: 'end', date: k.iso, startAt: today.startAt, endAt: today.endAt, fromText: p.hospitalText, toText: p.homeText || '집' };
          }
          return { due: false, reason: 'in-dialysis' };
        }
        var fortyBefore = startDate.getTime() - 40 * 60000;
        if (n.getTime() >= fortyBefore && n.getTime() < startDate.getTime()) {
          return { due: true, kind: 'start', date: k.iso, startAt: p.startTime, endAt: addMinutes(p.startTime, p.durationMin), fromText: p.homeText || '집', toText: p.hospitalText };
        }
        if (n.getTime() >= scheduledEnd.getTime()) {
          if (today && today.date === k.iso && today.prompted) return { due: false, reason: 'prompted' };
          if (today && today.date === k.iso && today.snoozedUntil && n.getTime() < new Date(today.snoozedUntil).getTime()) return { due: false, reason: 'snoozed' };
          return { due: true, kind: 'end', date: k.iso, startAt: p.startTime, endAt: addMinutes(p.startTime, p.durationMin), fromText: p.hospitalText, toText: p.homeText || '집', late: true };
        }
        return { due: false, reason: 'before' };
      }

      function ensureTodayForPrompt(now) {
        var k = kstParts(now || new Date());
        var p = getProfile();
        var today = getTodayState();
        if (!today || today.date !== k.iso) {
          today = { date: k.iso, startAt: p.startTime, endAt: addMinutes(p.startTime, p.durationMin), startedAt: null, prompted: false, snoozedUntil: null, snoozeCount: 0 };
          saveTodayState(today);
        }
        return today;
      }
      function markPrompted(now) {
        var today = ensureTodayForPrompt(now);
        today.prompted = true;
        saveTodayState(today);
      }
      function snoozePrompt(now) {
        var n = now instanceof Date ? now : new Date(now || Date.now());
        var today = ensureTodayForPrompt(n);
        if ((today.snoozeCount || 0) >= 2) {
          today.prompted = true;
          api.toast('두 번 미뤘어요. 필요할 때 홈의 [집에 가자]를 눌러 주세요.');
        } else {
          today.snoozeCount = (today.snoozeCount || 0) + 1;
          today.snoozedUntil = new Date(n.getTime() + 20 * 60000).toISOString();
          api.toast('20분 뒤에 다시 여쭤볼게요. (' + today.snoozeCount + '/2)');
        }
        saveTodayState(today);
        return today;
      }

      /* ---- 위치 동의(GPS) ---- */
      function saveCoords(kind, pos, now) {
        var c = sanitizeCoord({ lat: pos && pos.lat !== undefined ? pos.lat : (pos && pos.coords ? pos.coords.latitude : NaN), lng: pos && pos.lng !== undefined ? pos.lng : (pos && pos.coords ? pos.coords.longitude : NaN), at: (now instanceof Date ? now : new Date()).toISOString() });
        if (!c) return null;
        if (kind === 'home') return saveProfile({ homeCoord: c });
        return saveProfile({ hospitalCoord: c });
      }
      function locateOnce(ok, fail) {
        var geo = (typeof navigator !== 'undefined') ? navigator.geolocation : null;
        if (!geo || typeof geo.getCurrentPosition !== 'function') { fail('unsupported'); return; }
        try {
          geo.getCurrentPosition(function (pos) {
            ok({ lat: pos.coords.latitude, lng: pos.coords.longitude });
          }, function (err) {
            fail(err && err.code === 1 ? 'denied' : 'unavailable');
          }, { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 });
        } catch (e) { fail('unsupported'); }
      }
      function locateMessage(code) {
        if (code === 'denied') return '위치 권한이 거부됐어요. 주소를 직접 적어 저장해 주세요.';
        if (code === 'unsupported') return '이 브라우저는 위치를 지원하지 않아요. 주소를 직접 적어 저장해 주세요.';
        return '지금 위치를 확인하지 못했어요. 주소를 직접 적어 저장해 주세요.';
      }
      function saveFromGps(kind) {
        locateOnce(function (pos) {
          var p = saveCoords(kind, pos);
          var label = kind === 'home' ? '우리 집' : '내 병원';
          api.toast('현재 위치를 ' + label + '으로 기억했어요 (이 기기에만 저장).');
          renderRoot();
          return p;
        }, function (code) { api.toast(locateMessage(code)); });
      }

      /* [집에 가자] 계획 — 순수 함수(시험 가능). 실제 도착 시간은 지어내지 않습니다. */
      function planGoHome(now, coords) {
        var p = getProfile();
        var home = p.homeText || '';
        var hospital = p.hospitalText || '여수한국병원';
        var out = { from: '', to: home || '집', source: 'fallback', distanceM: null, note: '' };
        if (coords && p.hospitalCoord) {
          var d = haversine(Number(coords.lat), Number(coords.lng), Number(p.hospitalCoord.lat), Number(p.hospitalCoord.lng));
          out.distanceM = Math.round(d);
          if (d <= NEAR_METERS) {
            out.from = hospital;
            out.source = 'saved-hospital';
            out.note = '지금 위치가 저장된 병원 근처(' + Math.round(d) + 'm)라서 “' + hospital + ' → ' + (home || '집') + '”으로 준비했어요.';
            return out;
          }
          out.from = '현재 위치 (위도 ' + Number(coords.lat).toFixed(4) + ', 경도 ' + Number(coords.lng).toFixed(4) + ')';
          out.source = 'current';
          out.note = '저장된 병원과 500m 넘게 떨어져 있어(약 ' + Math.round(d) + 'm) 현재 위치에서 출발하는 대본으로 준비했어요. 기사님이 전화로 위치를 확인해요.';
          return out;
        }
        out.from = hospital;
        out.source = 'fallback';
        out.note = '위치 권한이 없거나 저장된 병원 좌표가 없어 “' + hospital + ' → ' + (home || '집') + '” 기본값으로 준비했어요.';
        return out;
      }
      function openGoHome(coords, now) {
        var p = getProfile();
        if (!p.homeText) {
          api.toast('먼저 [현재 위치를 우리 집으로 기억] 또는 집 주소를 저장해 주세요.');
          focusProfileForm();
          return null;
        }
        var plan = planGoHome(now, coords || null);
        api.toast(plan.note);
        var taxi = window.KongCareTaxi;
        if (taxi && typeof taxi.openPrefill === 'function') {
          return taxi.openPrefill({ fromText: plan.from, toText: plan.to, name: p.registrantName || '', reason: 'home', kind: 'voucher' });
        }
        api.toast('콜택시 블록이 꺼져 있어요. 내 설정 → 자세한 설정 → 블록 관리에서 켤 수 있어요.');
        return null;
      }
      function goHome() {
        var p = getProfile();
        if (!p.homeText) {
          api.toast('먼저 집 주소를 저장해 주세요. [현재 위치를 우리 집으로 기억]을 누르면 1초에 저장돼요.');
          focusProfileForm();
          return;
        }
        /* 탭을 누른 순간에만 위치를 1회 확인. 실패하면 저장된 병원→집 기본값으로 폴백 */
        locateOnce(function (pos) { openGoHome(pos); }, function () { openGoHome(null); });
      }

      /* ---- .ics 반복 일정(외부 라이브러리 0) ---- */
      function icsTime(iso, hhmm) { return String(iso).replace(/-/g, '') + 'T' + String(hhmm).replace(':', '') + '00'; }
      function buildIcs(now) {
        var p = getProfile();
        var k = kstParts(now || new Date());
        var days = (p.days && p.days.length) ? p.days.slice() : ['TUE', 'THU', 'SAT'];
        var order = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
        var todayIdx = order.indexOf(k.weekday);
        var firstIso = k.iso;
        for (var i = 0; i < 8; i++) {
          var idx = (todayIdx + i) % 7;
          if (days.indexOf(order[idx]) >= 0) {
            var d = new Date(k.iso + 'T12:00:00+09:00');
            d.setDate(d.getDate() + i);
            firstIso = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
            break;
          }
        }
        var byday = days.join(',');
        var endAt = addMinutes(p.startTime, p.durationMin);
        var beforeAt = addMinutes(p.startTime, -40);
        var stamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
        var lines = [
          'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//KongCare//Dialysis Taxi//KO', 'CALSCALE:GREGORIAN',
          'BEGIN:VEVENT', 'UID:kongcare-dialysis-end@kongcare.vercel.app', 'DTSTAMP:' + stamp,
          'DTSTART;TZID=Asia/Seoul:' + icsTime(firstIso, endAt),
          'RRULE:FREQ=WEEKLY;BYDAY=' + byday,
          'SUMMARY:투석 끝 — 귀가 콜택시',
          'DESCRIPTION:콩케어에서 귀가 콜택시를 준비하세요 https://kongcare.vercel.app/?taxi=auto',
          'BEGIN:VALARM', 'TRIGGER:PT0M', 'ACTION:DISPLAY', 'DESCRIPTION:투석 끝 — 귀가 콜택시', 'END:VALARM',
          'END:VEVENT',
          'BEGIN:VEVENT', 'UID:kongcare-dialysis-start@kongcare.vercel.app', 'DTSTAMP:' + stamp,
          'DTSTART;TZID=Asia/Seoul:' + icsTime(firstIso, beforeAt),
          'RRULE:FREQ=WEEKLY;BYDAY=' + byday,
          'SUMMARY:투석 40분 전 — 병원 가는 콜택시',
          'DESCRIPTION:콩케어에서 병원 가는 콜택시를 준비하세요 https://kongcare.vercel.app/?taxi=start',
          'BEGIN:VALARM', 'TRIGGER:PT0M', 'ACTION:DISPLAY', 'DESCRIPTION:투석 40분 전 — 병원 가는 콜택시', 'END:VALARM',
          'END:VEVENT',
          'END:VCALENDAR', ''
        ];
        return lines.join('\r\n');
      }
      function exportIcs(now) {
        var ics = buildIcs(now);
        try {
          var blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
          var url = URL.createObjectURL(blob);
          var a = document.createElement('a');
          a.href = url; a.download = 'kongcare-dialysis.ics';
          document.body.appendChild(a); a.click();
          setTimeout(function () { try { document.body.removeChild(a); URL.revokeObjectURL(url); } catch (e) { /* ignore */ } }, 500);
          api.toast('캘린더 파일(.ics)을 만들었어요. 폰 캘린더 앱에서 열어 등록해 주세요.');
        } catch (e) { api.toast('캘린더 파일을 만들지 못했어요.'); }
        return ics;
      }

      function setArrivalTimer(minutes) {
        var taxi = window.KongCareTaxi;
        if (taxi && typeof taxi.setArrivalTimer === 'function') return taxi.setArrivalTimer(minutes);
        api.toast(minutes + '분 뒤 알림을 맞췄어요');
        return null;
      }

      /* ---- 선제 팝업(시트) ---- */
      function showDuePrompt(due) {
        if (!due || !due.due) return false;
        if (document.querySelector('#sheetBack[data-open="1"]') || (window.KongCareCore && KongCareCore.isEnabled('ara-ai') && document.querySelector('#araBack[data-open="1"]'))) {
          /* 다른 시트가 열려 있으면 잠시 뒤 다시 */
          return false;
        }
        var d = taxiData();
        var p = getProfile();
        var usage = getVoucherUsage();
        var exhausted = usage.used >= usage.limit;
        var k = kstParts(new Date());
        var isEnd = due.kind === 'end';
        var nodes = [];
        var wrap = api.el('div', { class: 'dia-prompt', id: 'dialysisPrompt', dataset: { promptKind: due.kind } });
        wrap.appendChild(api.el('h3', { class: 'dia-prompt-title', text: isEnd ? '투석 끝나셨어요?' : '오늘은 투석 가는 날이에요' }));
        wrap.appendChild(api.el('p', { class: 'dia-prompt-desc', text: isEnd
          ? '오늘 귀가 차량을 미리 준비해 둘게요. 아래에서 직접 고르면 통화 대본과 전화 버튼을 바로 준비해 드려요.'
          : '투석 시작 ' + prettyTime(p.startTime) + ' 40분 전이에요. 병원 가는 차량을 미리 준비해 둘게요.' }));
        wrap.appendChild(api.el('p', { class: 'dia-usage-line', id: 'diaPromptUsage', text: usage.empty
          ? '이번 달 기록 없음 — 공식 잔액 아님. 통화 후 [이번 달 바우처 사용 +1]을 눌러 주세요.'
          : '이번 달 내 기록: 바우처 ' + usage.used + '/' + usage.limit + '회 (이 기기에 적은 기록 · 공식 잔액 아님)' }));
        wrap.appendChild(api.el('p', { class: 'dia-small', text: (taxiData().messages && taxiData().messages.balanceLabel) || '정확한 잔액은 전남광역 앱 > 바우처 잔액에서 확인하세요.' }));
        if (exhausted) wrap.appendChild(api.el('p', { class: 'taxi-warn', id: 'diaPromptExhaust', text: ((d.messages && d.messages.ordinanceNoAutoSwitch) || '조례에 따라 차량을 자동으로 바꾸지 않아요. 아래에서 직접 골라 주세요.') + ' ' + ((d.messages && d.messages.localRecordLabel) || '') }));

        var order = isEnd
          ? (exhausted ? ['special', 'intercity', 'voucher', 'general'] : ((k.hour >= 22 || k.hour < 6) ? ['intercity', 'special', 'voucher', 'general'] : ['voucher', 'special', 'intercity', 'general']))
          : ['voucher', 'special', 'intercity', 'general'];
        var labels = {
          voucher: ['① 여수 바우처택시', '1588-0199 · 06:00~22:00 · 월 15회·10만 원 한도'],
          special: ['② 장애인콜택시·휠체어 밴', '1899-1110 · 24시간 · 휠체어 우선 배차'],
          intercity: ['③ 전남광역 (광주·시외)', '1899-1110 · 24시간 · 관외는 하루 전 예약'],
          general: ['④ 일반 콜택시 (섬섬여수콜)', '1588-0199 · 콜 이용료 무료 · 미터기 본인 부담']
        };
        var cardBox = api.el('div', { class: 'dia-choice-list', id: 'diaChoiceList' });
        order.forEach(function (kind, idx) {
          var fromText = isEnd ? (due.fromText || p.hospitalText) : (p.homeText || '집');
          var toText = isEnd ? (due.toText || p.homeText || '집') : p.hospitalText;
          var btn = api.el('button', { type: 'button', class: 'dia-choice' + (idx === 0 && exhausted ? ' priority' : ''), dataset: { diaChoice: kind }, attrs: { 'aria-label': labels[kind][0] + ' 선택하고 대본 보기' } }, [
            api.el('strong', { text: labels[kind][0] }),
            api.el('span', { class: 'dia-choice-sub', text: labels[kind][1] }),
            (idx === 0 && exhausted) ? api.el('span', { class: 'taxi-badge', text: '우선 선택지' }) : null,
            kind === 'special' ? api.el('span', { class: 'taxi-op-warn', text: (d.messages && d.messages.wheelchairFirst) || '특별교통수단은 휠체어 이용자 우선 배차예요. 대기가 길 수 있어요.' }) : null
          ]);
          btn.addEventListener('click', function () {
            if (isEnd) markPrompted(); else markPrompted();
            api.closeSheet();
            var taxi = window.KongCareTaxi;
            if (taxi && taxi.openPrefill) {
              taxi.openPrefill({ fromText: fromText, toText: toText, date: due.date, time: due.endAt || due.startAt, kind: kind, name: p.registrantName || '', reason: 'dialysis' });
            }
          });
          cardBox.appendChild(btn);
        });
        wrap.appendChild(cardBox);
        wrap.appendChild(api.el('p', { class: 'dia-small', text: '실제 도착 예정 시간은 알 수 없어요. 통화 후 [5분/10분 뒤 도착 준비] 버튼으로 알림을 맞출 수 있어요.' }));
        if (isEnd) {
          wrap.appendChild(api.el('div', { class: 'btn-row' }, [
            api.el('button', { type: 'button', class: 'btn ghost', id: 'diaSnooze', dataset: { diaAct: 'snooze' }, text: '투석 끝나고 좀 쉬었다가 (20분 뒤 다시)' })
          ]));
        }
        openPromptSheet(isEnd ? '투석 끝 — 귀가 콜택시' : '투석 가는 날 — 병원 가는 콜택시', wrap, due);
        return true;
      }

      function openPromptSheet(title, wrap, due) {
        var nodes = [wrap];
        api.openSheet(title, nodes, 'dialysis-prompt');
        var root = $('#sheetBody');
        if (root) {
          root.__diaPromptHandler = function (e) {
            var b = e.target.closest ? e.target.closest('[data-dia-act="snooze"]') : null;
            if (!b) return;
            snoozePrompt();
            api.closeSheet();
          };
          if (!root.__diaPromptBound) {
            root.__diaPromptBound = true;
            root.addEventListener('click', function (e) { if (root.__diaPromptHandler) root.__diaPromptHandler(e); });
          }
        }
        api.emit('ara:opened', { itemId: null, consent: null });
      }

      /* ---- 화면(홈) ---- */
      function focusProfileForm() {
        var form = $('#dialysisProfileBox');
        if (form) { form.hidden = false; var inp = $('#diaHome'); if (inp && inp.focus) inp.focus(); }
      }
      function renderRoot() {
        var root = document.getElementById('dialysisTaxiRoot');
        if (!root) return;
        var p = getProfile();
        var usage = getVoucherUsage();
        var k = kstParts(new Date());
        var isToday = p.days && p.days.indexOf(k.weekday) >= 0;
        var today = getTodayState();
        var startedToday = !!(today && today.date === k.iso && today.startedAt);
        var due = checkDuePrompt(new Date());
        var exhausted = usage.used >= usage.limit;

        api.clearNode(root);
        var panel = api.el('div', { class: 'panel dia-panel', id: 'dialysisPanel' });
        panel.appendChild(api.el('h2', null, [api.icon('i-clock'), ' 투석 가는 날 · 귀가 콜택시']));
        panel.appendChild(api.el('p', { class: 'small', text: '투석 요일과 시작 시각을 한 번만 적어 두면 시작 40분 전(집→병원)과 시작 4시간 뒤(병원→집)에 먼저 차량을 준비해 드려요. 이 기기에만 저장되고 외부로 보내지 않아요.' }));

        /* 오늘 상태 카드 */
        var todayCard = api.el('div', { class: 'dia-today' + (isToday ? ' on' : ''), id: 'diaTodayCard' });
        if (!p.days || !p.days.length) {
          todayCard.appendChild(api.el('p', { text: '아직 투석 요일이 없어요. 아래 [내 투석 패턴 저장]에 요일·시작 시각을 적어 주세요.' }));
        } else if (!isToday) {
          todayCard.appendChild(api.el('p', { text: '오늘은 투석일이 아니에요. 저장된 투석일: ' + p.days.map(function (x) { var f = DAYS.filter(function (d) { return d.k === x; })[0]; return f ? f.label : x; }).join('·') + ' · ' + prettyTime(p.startTime) }));
        } else if (startedToday) {
          todayCard.appendChild(api.el('p', { text: '오늘 투석 시작 ' + prettyTime(today.startAt) + ' → 끝날 때 ' + prettyTime(today.endAt) + '. 끝나는 시각에 먼저 귀가 차량을 여쭤볼게요.' }));
        } else {
          todayCard.appendChild(api.el('p', { text: '오늘은 투석일이에요. 시작 ' + prettyTime(p.startTime) + ' · 끝나는 시각 ' + prettyTime(addMinutes(p.startTime, p.durationMin)) + '.' }));
        }
        if (isToday) {
          var startBtn = api.el('button', { type: 'button', class: 'btn', id: 'diaStartBtn', dataset: { diaAct: 'start' }, text: startedToday ? '투석 시작 기록 갱신' : '투석 시작 기록 (1탭) → 4시간 뒤 귀가 알림' });
          startBtn.addEventListener('click', function () { startToday(); api.toast('투석 시작을 기록했어요. 끝나는 시각에 귀가 차량을 여쭤볼게요.'); });
          todayCard.appendChild(startBtn);
        }
        if (due && due.due) {
          var dueBtn = api.el('button', { type: 'button', class: 'btn ghost', id: 'diaDueNow', dataset: { diaAct: 'due-now' }, text: due.kind === 'end' ? '지금 귀가 차량 고르기' : '지금 병원 가는 차량 고르기' });
          dueBtn.addEventListener('click', function () { showDuePrompt(due); });
          todayCard.appendChild(dueBtn);
        }
        panel.appendChild(todayCard);

        /* 집에 가자 큰 버튼 */
        var goBtn = api.el('button', { type: 'button', class: 'dia-gohome', id: 'diaGoHomeBtn', dataset: { diaAct: 'go-home' }, attrs: { 'aria-label': '집에 가자 — 지금 위치에서 집으로 가는 콜택시 준비' } }, [
          api.el('span', { class: 'dia-gohome-ico', 'aria-hidden': 'true' }, [api.icon('i-home', 'ico-lg')]),
          api.el('span', null, [api.el('strong', { text: '🏠 집에 가자' }), api.el('small', { text: '누르면 지금 위치가 저장된 병원 500m 이내면 “병원 → 집”, 아니면 “현재 위치 → 집”으로 콜택시 대본을 준비해요.' })])
        ]);
        goBtn.addEventListener('click', goHome);
        panel.appendChild(goBtn);

        /* 바우처 사용 기록 카운터 */
        var vCard = api.el('div', { class: 'dia-voucher', id: 'diaVoucherCard' });
        vCard.appendChild(api.el('strong', { text: '이번 달 바우처 사용 기록 (내 기록)' }));
        vCard.appendChild(api.el('p', { id: 'diaVoucherCount', class: 'dia-voucher-count', text: usage.empty ? '이번 달 기록 없음' : '이번 달 내 기록: ' + usage.used + '/' + usage.limit + '회' }));
        vCard.appendChild(api.el('p', { class: 'dia-small', text: '정확한 잔액은 전남광역이동지원센터 앱 > 바우처 잔액 또는 1899-1110에서 확인하세요. 이 숫자는 공식 잔액이 아니에요.' }));
        if (exhausted) vCard.appendChild(api.el('p', { class: 'taxi-warn', id: 'diaVoucherExhaust', text: '이번 달 바우처 기록이 15회에 도달했어요. 조례에 따라 차량을 자동으로 바꾸지 않아요. 특별교통수단(1899-1110)·전남광역을 우선 선택지로 보여 드려요. 특별교통수단은 휠체어 이용자 우선 배차예요.' }));
        var vRow = api.el('div', { class: 'btn-row two-col' }, [
          api.el('button', { type: 'button', class: 'btn ghost', id: 'diaRidePlus', dataset: { diaAct: 'ride-plus' }, text: '이번 달 바우처 사용 +1' }),
          api.el('button', { type: 'button', class: 'btn ghost', id: 'diaRideUndo', dataset: { diaAct: 'ride-undo' }, text: '마지막 기록 지우기' })
        ]);
        vCard.appendChild(vRow);
        panel.appendChild(vCard);

        /* .ics 캘린더 */
        panel.appendChild(api.el('div', { class: 'btn-row' }, [
          api.el('button', { type: 'button', class: 'btn ghost', id: 'diaIcsBtn', dataset: { diaAct: 'ics' }, text: '📅 투석일·귀가 알림 캘린더에 넣기 (.ics)' })
        ]));
        panel.appendChild(api.el('p', { class: 'dia-small', text: '앱을 닫으면 앱 안 타이머는 울리지 않아요. 캘린더 .ics를 한 번 넣어 두면 화·목·토 시작 40분 전과 끝나는 시각에 폰 캘린더가 알려 줘요.' }));

        /* 프로필 폼 */
        var toggleBtn = api.el('button', { type: 'button', class: 'btn ghost', id: 'diaProfileToggle', dataset: { diaAct: 'toggle-profile' }, text: '✏️ 내 투석 패턴 저장/수정' });
        panel.appendChild(api.el('div', { class: 'btn-row' }, [toggleBtn]));
        var box = api.el('div', { class: 'dia-form', id: 'dialysisProfileBox', hidden: 'hidden' });
        var homeIn = api.el('input', { id: 'diaHome', class: 'text-input', type: 'text', maxlength: '120', value: p.homeText || '', placeholder: '예: 여수시 쌍봉동 ○○아파트', attrs: { autocomplete: 'off' } });
        var hospIn = api.el('input', { id: 'diaHospital', class: 'text-input', type: 'text', maxlength: '80', value: p.hospitalText || '여수한국병원', attrs: { autocomplete: 'off' } });
        var hospAddrIn = api.el('input', { id: 'diaHospitalAddr', class: 'text-input', type: 'text', maxlength: '160', value: p.hospitalAddr || '', attrs: { autocomplete: 'off' } });
        var timeIn = api.el('input', { id: 'diaStartTime', class: 'text-input', type: 'time', value: p.startTime || '09:00' });
        var durIn = api.el('select', { id: 'diaDuration', class: 'select-input' }, [
          api.el('option', { value: '180', text: '3시간' }), api.el('option', { value: '210', text: '3시간 30분' }),
          api.el('option', { value: '240', text: '4시간 (기본)' }), api.el('option', { value: '270', text: '4시간 30분' }), api.el('option', { value: '300', text: '5시간' })
        ]);
        durIn.value = String(p.durationMin || 240);
        var nameIn = api.el('input', { id: 'diaName', class: 'text-input', type: 'text', maxlength: '30', value: p.registrantName || '', placeholder: '비우면 대본에 ○○으로 들어가요', attrs: { autocomplete: 'off' } });
        var gpsRow = api.el('div', { class: 'btn-row two-col' }, [
          api.el('button', { type: 'button', class: 'btn ghost', id: 'diaGpsHome', dataset: { diaAct: 'gps-home' }, text: '📍 현재 위치를 우리 집으로 기억' }),
          api.el('button', { type: 'button', class: 'btn ghost', id: 'diaGpsHospital', dataset: { diaAct: 'gps-hospital' }, text: '📍 현재 위치를 내 병원으로 기억' })
        ]);
        var coordInfo = api.el('p', { class: 'dia-small', id: 'diaCoordInfo', text: '집 좌표: ' + (p.homeCoord ? '저장됨(' + Number(p.homeCoord.lat).toFixed(4) + ', ' + Number(p.homeCoord.lng).toFixed(4) + ')' : '없음') + ' · 병원 좌표: ' + (p.hospitalCoord ? '저장됨(' + Number(p.hospitalCoord.lat).toFixed(4) + ', ' + Number(p.hospitalCoord.lng).toFixed(4) + ')' : '없음') + ' — 위치는 버튼을 누를 때만 확인하고 이 기기에만 저장해요.' });
        var dayRow = api.el('div', { class: 'dia-days', id: 'diaDays' });
        DAYS.forEach(function (d) {
          var on = p.days.indexOf(d.k) >= 0;
          var b = api.el('button', { type: 'button', class: 'dia-day' + (on ? ' on' : ''), dataset: { diaDay: d.k }, attrs: { 'aria-pressed': on ? 'true' : 'false' }, text: d.label });
          b.addEventListener('click', function () {
            var cur = getProfile().days.slice();
            var i = cur.indexOf(d.k);
            if (i >= 0) cur.splice(i, 1); else cur.push(d.k);
            saveProfile({ homeText: homeIn.value, hospitalText: hospIn.value, hospitalAddr: hospAddrIn.value, startTime: timeIn.value, durationMin: durIn.value, registrantName: nameIn.value, days: cur });
            renderRoot();
            var again = document.querySelector('#diaDays [data-dia-day="' + d.k + '"]');
            if (again) { try { again.focus(); } catch (e) { /* ignore */ } }
            var boxEl = $('#dialysisProfileBox'); if (boxEl) boxEl.hidden = false;
          });
          dayRow.appendChild(b);
        });
        var regIn = api.el('select', { id: 'diaReg', class: 'select-input' }, [
          api.el('option', { value: '', text: '교통약자 등록 여부 (선택)' }),
          api.el('option', { value: 'yes', text: '등록했어요' }),
          api.el('option', { value: 'no', text: '아직 안 했어요 (등록 방법 보기)' })
        ]);
        regIn.value = api.store(KEY_REG) || '';
        var saveBtn = api.el('button', { type: 'button', class: 'btn', id: 'diaSave', dataset: { diaAct: 'save-profile' }, text: '내 투석 패턴 저장' });
        var regNote = api.el('p', { class: 'dia-small', id: 'diaRegNote', text: '등록 문의: 전남광역이동지원센터 1899-1110 또는 061-287-8340~1 (평일 09:00~18:00). 장애인등록증 사본·이용자격 증명서류가 필요해요.' });

        box.appendChild(api.el('div', { class: 'field-grid stack' }, [
          api.el('div', { class: 'field' }, [api.el('label', { for: 'diaHome', text: '① 자택 주소' }), homeIn]),
          gpsRow, coordInfo,
          api.el('div', { class: 'field' }, [api.el('label', { for: 'diaHospital', text: '② 투석병원 이름' }), hospIn]),
          api.el('div', { class: 'field' }, [api.el('label', { for: 'diaHospitalAddr', text: '병원 주소' }), hospAddrIn]),
          api.el('div', { class: 'field' }, [api.el('span', { class: 'f-label', text: '③ 투석 요일 (다중 선택)' }), dayRow]),
          api.el('div', { class: 'field-grid' }, [
            api.el('div', { class: 'field' }, [api.el('label', { for: 'diaStartTime', text: '④ 시작 시각' }), timeIn]),
            api.el('div', { class: 'field' }, [api.el('label', { for: 'diaDuration', text: '⑤ 투석 시간' }), durIn])
          ]),
          api.el('div', { class: 'field' }, [api.el('label', { for: 'diaName', text: '⑥ 등록자 성명 (선택)' }), nameIn]),
          api.el('div', { class: 'field' }, [api.el('label', { for: 'diaReg', text: '여수 교통약자 등록 여부' }), regIn, regNote]),
          saveBtn
        ]));
        panel.appendChild(box);
        root.appendChild(panel);

        panel.addEventListener('click', function (e) {
          var b = e.target.closest ? e.target.closest('[data-dia-act]') : null;
          if (!b) return;
          var act = b.getAttribute('data-dia-act');
          if (act === 'start') { startToday(); api.toast('투석 시작을 기록했어요.'); }
          else if (act === 'due-now') { showDuePrompt(due); }
          else if (act === 'ride-plus') { recordVoucherRide(); api.toast('이번 달 바우처 사용 기록을 +1 했어요.'); }
          else if (act === 'ride-undo') { removeVoucherRide(getVoucherUsage().used - 1); api.toast('마지막 기록을 지웠어요.'); }
          else if (act === 'ics') { exportIcs(); }
          else if (act === 'toggle-profile') { box.hidden = !box.hidden; }
          else if (act === 'gps-home') {
            saveProfile({ homeText: homeIn.value, hospitalText: hospIn.value, hospitalAddr: hospAddrIn.value, startTime: timeIn.value, durationMin: durIn.value, registrantName: nameIn.value });
            saveFromGps('home');
          }
          else if (act === 'gps-hospital') {
            saveProfile({ homeText: homeIn.value, hospitalText: hospIn.value, hospitalAddr: hospAddrIn.value, startTime: timeIn.value, durationMin: durIn.value, registrantName: nameIn.value });
            saveFromGps('hospital');
          }
          else if (act === 'save-profile') {
            var reg = regIn.value;
            api.store(KEY_REG, reg);
            saveProfile({
              homeText: homeIn.value, hospitalText: hospIn.value, hospitalAddr: hospAddrIn.value,
              startTime: timeIn.value, durationMin: durIn.value, registrantName: nameIn.value
            });
            scheduleTimers();
            renderRoot();
            api.toast('내 투석 패턴을 이 기기에 저장했어요.');
          }
        });
        if (!p.days || !p.days.length) { box.hidden = false; }
      }

      /* ---- 타이머(앱이 열려 있을 때만) ---- */
      function clearTimers() { timers.forEach(function (t) { clearTimeout(t); }); timers = []; }
      function scheduleTimers() {
        clearTimers();
        var due = checkDuePrompt(new Date());
        if (due && due.due) { showDuePrompt(due); }
        var p = getProfile();
        if (!p.days || !p.days.length) return;
        var k = kstParts(new Date());
        if (p.days.indexOf(k.weekday) < 0) {
          /* 다음 투석일 아침까지 대략 6시간 뒤 재확인 */
          timers.push(setTimeout(scheduleTimers, 6 * 3600 * 1000));
          return;
        }
        var nowMs = Date.now();
        var startMs = kstDateAt(k.iso, p.startTime).getTime();
        var endMs = kstDateAt(k.iso, addMinutes(p.startTime, p.durationMin)).getTime();
        [startMs - 40 * 60000, endMs].forEach(function (at) {
          if (at > nowMs) timers.push(setTimeout(scheduleTimers, Math.min(at - nowMs + 500, 24 * 3600 * 1000)));
        });
      }
      function handleUrl(params) {
        var q = params && params.get ? (params.get('taxi') || '') : '';
        if (!q) return false;
        if (q === 'auto' || q === 'start' || q === 'gohome') {
          var due = checkDuePrompt(new Date());
          if (q === 'gohome') { goHome(); return true; }
          if (due && due.due) { showDuePrompt(due); }
          else if (q === 'start') {
            var p = getProfile();
            var taxi = window.KongCareTaxi;
            if (taxi && taxi.openPrefill) taxi.openPrefill({ fromText: p.homeText || '집', toText: p.hospitalText, name: p.registrantName || '', reason: 'dialysis', kind: 'voucher' });
          } else {
            openGoHome(null);
          }
          return true;
        }
        return false;
      }

      renderRoot();
      scheduleTimers();
      api.on('data:changed', function () { renderRoot(); });
      api.on('tab:changed', function () { renderRoot(); if (!document.querySelector('#sheetBack[data-open="1"]')) scheduleTimers(); });
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', function () {
          if (document.visibilityState === 'visible') {
            var taxi = window.KongCareTaxi;
            if (taxi && taxi.checkArrivalTimer) taxi.checkArrivalTimer();
            scheduleTimers();
          }
        });
      }

      return {
        getProfile: getProfile,
        saveProfile: saveProfile,
        startToday: startToday,
        getTodayState: getTodayState,
        checkDuePrompt: checkDuePrompt,
        markPrompted: markPrompted,
        snoozePrompt: snoozePrompt,
        getVoucherUsage: getVoucherUsage,
        recordVoucherRide: recordVoucherRide,
        removeVoucherRide: removeVoucherRide,
        buildIcs: buildIcs,
        exportIcs: exportIcs,
        haversine: haversine,
        saveCoords: saveCoords,
        planGoHome: planGoHome,
        openGoHome: openGoHome,
        goHome: goHome,
        showDuePrompt: showDuePrompt,
        handleUrl: handleUrl,
        scheduleTimers: scheduleTimers,
        focusProfileForm: focusProfileForm,
        render: renderRoot,
        disable: function () { clearTimers(); }
      };
    }
  });
})();
