/* 콩케어 플러스 v3.1 — 가족·보호자 모드 · 초대/공유 · 동의 게이트 · 화면 안내 순수 로직
 * - 네트워크 코드 없음(외부 전송 0). localStorage 값은 문자열로 받아 여기서만 파싱합니다.
 * - 민감 경계: 공유 요약에는 투석 '요일'(월~일만 추출)·오늘 복약 체크 개수·공개 복지 서류 목록만 담습니다.
 *   진단명·병원 기록·복약 이름·메모·생활기록 수치는 담지 않습니다.
 * - 가족 초대 링크는 병원 설치 QR 주소(INSTALL_URL)에 &role=family 를 덧붙여 만듭니다(QR 주소 불변).
 */
(function (root) {
  'use strict';

  var VERSION = '3.1.0';
  var INSTALL_URL = 'https://kongcare.vercel.app/?install=1';
  var FAMILY_URL = INSTALL_URL + '&role=family';
  var MAX_CONTACTS = 10;
  var DAY_ORDER = ['월', '화', '수', '목', '금', '토', '일'];

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function todayISO(d) {
    var t = d || new Date();
    return t.getFullYear() + '-' + pad2(t.getMonth() + 1) + '-' + pad2(t.getDate());
  }
  function sanitizeName(s) {
    return String(s == null ? '' : s).replace(/[\r\n<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 20);
  }
  function normalizeTel(raw) {
    var s = String(raw == null ? '' : raw).trim().replace(/[\s().-]/g, '');
    if (!/^\+?\d{9,15}$/.test(s)) return '';
    return s;
  }
  function prettyTel(tel) {
    var d = String(tel == null ? '' : tel).replace(/[^\d]/g, '');
    if (d.length === 11) return d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7);
    if (d.length === 10) return d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6);
    return String(tel == null ? '' : tel);
  }
  function parseJSON(raw) {
    if (raw && typeof raw === 'object') return raw;
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (e) { return null; }
  }
  function normalizeContact(item, fallbackName) {
    if (!item || typeof item !== 'object') return null;
    var rawName = Array.isArray(item.name) ? item.name[0] : item.name;
    var rawTel = Array.isArray(item.tel) ? item.tel[0] : item.tel;
    var tel = normalizeTel(rawTel);
    if (!tel) return null;
    return { name: sanitizeName(rawName) || sanitizeName(fallbackName) || '가족', tel: tel };
  }
  function parseContacts(raw) {
    var arr = parseJSON(raw);
    if (!Array.isArray(arr)) return [];
    var out = [];
    arr.forEach(function (x) {
      var c = normalizeContact(x, '가족');
      if (!c) return;
      if (out.some(function (o) { return o.tel === c.tel; })) return;
      out.push(c);
    });
    return out.slice(0, MAX_CONTACTS);
  }
  function mergeContact(list, contact) {
    var arr = Array.isArray(list) ? list.slice() : [];
    var c = normalizeContact(contact, '가족');
    if (!c) return arr.slice(0, MAX_CONTACTS);
    var idx = -1;
    for (var i = 0; i < arr.length; i++) {
      if (arr[i] && arr[i].tel === c.tel) { idx = i; break; }
    }
    if (idx >= 0) arr[idx] = c; else arr.push(c);
    return arr.slice(0, MAX_CONTACTS);
  }
  function removeContact(list, tel) {
    var t = normalizeTel(tel) || String(tel || '');
    return (Array.isArray(list) ? list : []).filter(function (c) { return c && c.tel !== t; });
  }
  function hasContactPicker(nav) {
    try { return !!(nav && nav.contacts && typeof nav.contacts.select === 'function'); } catch (e) { return false; }
  }
  function pickContact(nav) {
    if (!F.hasContactPicker(nav)) return Promise.resolve(null);
    try {
      return nav.contacts.select(['name', 'tel'], { multiple: false }).then(function (arr) {
        if (!arr || !arr.length) return null;
        return F.normalizeContact(arr[0], '가족');
      }).catch(function () { return null; });
    } catch (e) { return Promise.resolve(null); }
  }

  function buildInviteMessage(opts) {
    var o = opts || {};
    var url = o.url || F.FAMILY_URL;
    return '[콩케어 플러스] 가족·보호자 모드 초대\n' +
      '아래 링크를 누르면 부모님 조건으로 복지 자격 계산과 챙길 서류 체크리스트를 함께 할 수 있어요.\n' + url;
  }
  function inviteSmsUri(tel, opts) {
    var t = normalizeTel(tel);
    return 'sms:' + t + '?body=' + encodeURIComponent(F.buildInviteMessage(opts));
  }

  function extractDialysisDays(text) {
    var s = String(text == null ? '' : text);
    if (!s.trim()) return '';
    if (/매일/.test(s)) return DAY_ORDER.join('·');
    var found = [];
    DAY_ORDER.forEach(function (d) { if (s.indexOf(d) >= 0) found.push(d); });
    return found.join('·');
  }
  function medsTodayStatus(meds, rawToday, dateISO) {
    var list = Array.isArray(meds) ? meds : [];
    var total = list.length;
    if (!total) return { total: 0, checked: 0, text: '복약 기록 없음' };
    var obj = parseJSON(rawToday);
    var checkedNames = [];
    if (obj && obj.date === dateISO && Array.isArray(obj.checked)) checkedNames = obj.checked.map(String);
    var done = 0;
    list.forEach(function (m) {
      var nm = (m && typeof m === 'object') ? String(m.name || '') : String(m || '');
      if (nm && checkedNames.indexOf(nm) >= 0) done += 1;
    });
    return { total: total, checked: done, text: done + '개 체크 / 전체 ' + total + '개' };
  }
  function collectDocs(opts) {
    var o = opts || {};
    var knowledge = o.knowledge || {};
    var items = knowledge.items || {};
    var out = [];
    var max = o.max || 6;
    function add(doc) {
      var d = String(doc == null ? '' : doc).trim();
      if (!d) return;
      if (out.indexOf(d) >= 0) return;
      if (out.length >= max) return;
      out.push(d);
    }
    var last = o.lastResult;
    if (last && Array.isArray(last.results)) {
      var byProgram = {};
      Object.keys(items).forEach(function (iid) {
        var cp = items[iid] && items[iid].calcProgram;
        if (cp) byProgram[cp] = iid;
      });
      last.results.forEach(function (r) {
        if (!r || ['pass', 'borderline', 'check'].indexOf(r.status) < 0) return;
        var iid = byProgram[r.programId];
        var docs = (iid && items[iid] && Array.isArray(items[iid].docs)) ? items[iid].docs : [];
        docs.forEach(add);
      });
    }
    if (!out.length) {
      ['special-case', 'yeosu-kidney'].forEach(function (iid) {
        var docs = (items[iid] && Array.isArray(items[iid].docs)) ? items[iid].docs : [];
        docs.forEach(add);
      });
    }
    return out;
  }
  function buildDocsChecklist(lastResult, knowledge) {
    var items = (knowledge && knowledge.items) || {};
    var byProgram = {};
    Object.keys(items).forEach(function (iid) {
      var cp = items[iid] && items[iid].calcProgram;
      if (cp) byProgram[cp] = iid;
    });
    var out = [];
    if (!lastResult || !Array.isArray(lastResult.results)) return out;
    lastResult.results.forEach(function (r) {
      if (!r || ['pass', 'borderline', 'check'].indexOf(r.status) < 0) return;
      var iid = byProgram[r.programId];
      var docs = (iid && items[iid] && Array.isArray(items[iid].docs)) ? items[iid].docs.slice() : [];
      if (!docs.length) return;
      out.push({
        programId: r.programId,
        title: r.title || (iid && items[iid].title) || r.programId,
        status: r.status,
        statusLabel: r.statusLabel || '',
        docs: docs
      });
    });
    return out;
  }
  function buildShareSummary(input) {
    var inp = input || {};
    var date = String(inp.dateISO || F.todayISO());
    var days = F.extractDialysisDays(inp.dialysisText);
    var med = F.medsTodayStatus(inp.meds || [], inp.medsTodayRaw, date);
    var docs = Array.isArray(inp.docs) ? inp.docs.slice(0, 4).map(function (d) {
      var t = String(d == null ? '' : d).replace(/\s+/g, ' ').trim();
      return t.length > 28 ? t.slice(0, 27) + '…' : t;
    }) : [];
    var lines = [];
    lines.push('[콩케어 오늘 상태 요약 · ' + date + ']');
    lines.push('※ 민감한 진단명·병원 기록은 빼고 보내요.');
    lines.push('· 투석 요일: ' + (days || '미입력'));
    lines.push('· 오늘 복약 체크: ' + med.text);
    lines.push('· 필요 복지 서류: ' + (docs.length ? docs.join(', ') : '복지 계산기를 해 보면 맞춤 서류가 나와요'));
    return lines.join('\n');
  }
  function shareSmsUri(tel, shareInput) {
    var t = normalizeTel(tel);
    return 'sms:' + t + '?body=' + encodeURIComponent(F.buildShareSummary(shareInput));
  }
  function consentKey(kind) {
    if (kind === 'family-send') return 'familySend';
    if (kind === 'ai-connect') return 'aiConnect';
    return String(kind || '');
  }
  function parseConsent(raw) {
    var o = parseJSON(raw);
    return (o && typeof o === 'object') ? o : {};
  }
  function hasConsent(kind, raw) {
    var c = parseConsent(raw);
    var k = F.consentKey(kind);
    return !!(c[k] && c[k].granted === true);
  }
  function canSend(kind, raw) {
    return F.hasConsent(kind, raw);
  }
  function grantConsent(raw, kind, whenISO) {
    var c = parseConsent(raw);
    var k = F.consentKey(kind);
    c[k] = { granted: true, grantedAt: whenISO || new Date().toISOString() };
    return c;
  }
  function consentInfo(kind, hint) {
    if (kind === 'ai-connect') {
      return {
        kind: 'ai-connect', targetHint: hint || null,
        heading: 'AI를 함께 연결할까요?',
        why: '서류·자료 정리를 피클이나 폰 기본·통신사 AI가 도와줄 수 있어요. 콩케어는 대신 설치하거나 몰래 보내지 않아요. 내가 [네, 허락할게요]를 누르면 공식 스토어·안내 화면을 바로 열어 드려요.',
        detail: '콩케어 기록은 자동으로 보내지 않아요. 연결은 공식 앱에서 내가 직접 확인해요.',
        allowLabel: '네, 허락할게요', denyLabel: '아니요, 나중에요'
      };
    }
    return {
      kind: 'family-send', targetHint: hint || null,
      heading: '가족에게 보낼까요?',
      why: '부모님(어르신) 폰의 콩케어를 가족이 함께 쓰면, 투석 일정·복약 체크·받을 수 있는 복지 서류를 같이 챙길 수 있어요. 보내는 일은 내가 [네, 허락할게요]를 눌렀을 때만 해요.',
      detail: '보내는 내용: 초대 링크 또는 오늘 상태 요약(투석 요일·복약 체크·복지 서류 목록). 진단명·병원 기록은 빼요.',
      allowLabel: '네, 허락할게요', denyLabel: '아니요, 나중에요'
    };
  }

  var F = {
    VERSION: VERSION, INSTALL_URL: INSTALL_URL, FAMILY_URL: FAMILY_URL, MAX_CONTACTS: MAX_CONTACTS,
    todayISO: todayISO, sanitizeName: sanitizeName, normalizeTel: normalizeTel, prettyTel: prettyTel,
    normalizeContact: normalizeContact, parseContacts: parseContacts, mergeContact: mergeContact,
    removeContact: removeContact, hasContactPicker: hasContactPicker, pickContact: pickContact,
    buildInviteMessage: buildInviteMessage, inviteSmsUri: inviteSmsUri,
    extractDialysisDays: extractDialysisDays, medsTodayStatus: medsTodayStatus,
    collectDocs: collectDocs, buildDocsChecklist: buildDocsChecklist,
    buildShareSummary: buildShareSummary, shareSmsUri: shareSmsUri,
    parseConsent: parseConsent, hasConsent: hasConsent, canSend: canSend, grantConsent: grantConsent,
    consentKey: consentKey, consentInfo: consentInfo
  };
  root.KongCareFamily = F;
})(typeof window !== 'undefined' ? window : globalThis);
