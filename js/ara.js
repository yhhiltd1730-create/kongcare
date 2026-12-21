/* 콩케어 v3.1 — 아라(ARA-01) 로컬 복지 도우미 엔진
 * - 100% 기기 내 규칙 + 사전지식(data/ara_knowledge.json + data/info.json)으로만 대답합니다.
 * - 외부 LLM·서버 호출 없음. 모르는 것은 지어내지 않고 목록/129를 안내합니다.
 * - 의료 진단·처방·약/수치/물 양 안내는 하지 않습니다(가드레일).
 * - v3.1: 가족에게 보내기·AI 연결 요청은 곧바로 보내지 않고 '1방 큰 동의 창'(응답.consent)을 띄웁니다.
 */
(function (root) {
  'use strict';

  var VERSION = '3.1.0';
  var DAY_MS = 86400000;

  function compact(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, '');
  }
  function norm(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ' ').trim();
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function isoDate(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function daysUntil(iso, today) {
    if (!iso) return null;
    var parts = String(iso).split('-');
    if (parts.length !== 3) return null;
    var t0 = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
    var t1 = Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    if (isNaN(t1)) return null;
    return Math.round((t1 - t0) / DAY_MS);
  }
  function stripEnd(s) {
    return String(s || '').replace(/[.。\s]+$/, '');
  }
  function prettyDate(iso) {
    var p = String(iso || '').split('-');
    if (p.length !== 3) return String(iso || '');
    return p[0] + '년 ' + Number(p[1]) + '월 ' + Number(p[2]) + '일';
  }

  function createEngine(knowledge, info, options) {
    var opts = options || {};
    var today = opts.today ? new Date(opts.today) : new Date();
    if (isNaN(today.getTime())) today = new Date();

    var infoById = {};
    (info && info.items ? info.items : []).forEach(function (it) { infoById[it.id] = it; });
    var items = (info && info.items ? info.items : []).map(function (it) {
      var k = (knowledge.items && knowledge.items[it.id]) ? knowledge.items[it.id] : null;
      return { info: it, k: k || { aliases: [], easy: it.summary || '', docs: [], tips: [], related: [], steps: [] } };
    });
    var itemMap = {};
    items.forEach(function (e) { itemMap[e.info.id] = e; });

    var scope = knowledge.scope || {};
    var scopeOutRe = scope.outPattern ? new RegExp(scope.outPattern, 'i') : null;
    var scopeAllowRe = scope.allowPattern ? new RegExp(scope.allowPattern, 'i') : null;
    var guard = knowledge.guardrails || { medical: [] };
    var medicalPatterns = (guard.medical || []).map(function (g) {
      var re = null;
      try { re = new RegExp(g.pattern, 'i'); } catch (e) { re = null; }
      return { re: re, reply: g.reply, chips: g.chips || [] };
    });

    var global = knowledge.global || {};
    var globalPatterns = {};
    Object.keys(global).forEach(function (key) {
      globalPatterns[key] = (global[key].patterns || []).map(function (p) {
        try { return new RegExp(p, 'i'); } catch (e) { return null; }
      }).filter(Boolean);
    });

    function matchItem(text) {
      var c = compact(text);
      if (!c) return { id: null, score: 0 };
      var best = { id: null, score: 0 };
      items.forEach(function (e) {
        var score = 0;
        (e.k.aliases || []).forEach(function (alias) {
          var a = compact(alias);
          if (a.length >= 2 && c.indexOf(a) >= 0) score += a.length + 2;
        });
        (e.info.tags || []).forEach(function (tag) {
          var t = compact(tag);
          if (t.length >= 2 && c.indexOf(t) >= 0) score += 1;
        });
        var titleCompact = compact(e.info.title);
        if (titleCompact.length >= 3 && c.indexOf(titleCompact) >= 0) score += 10;
        if (score > best.score) best = { id: e.info.id, score: score };
      });
      return best;
    }

    function subIntentOf(text) {
      var c = compact(text);
      if (!c) return 'summary';
      if (/(서류|준비물|구비|증빙|챙길|챙겨|제출|뭐필요|무엇이필요|필요한것)/.test(c)) return 'docs';
      if (/(마감|언제|기한|기간|까지|오늘|내일|지금신청|서둘|남았|디데이)/.test(c)) return 'deadline';
      if (/(주의|조심|제외|안되|안되는|빠지|불이익|소급)/.test(c)) return 'caution';
      if (/(어디|어느곳|신청방법|신청은|어떻게신청|접수|창구|방문|온라인|인터넷|우편|내야|제출처|방법)/.test(c)) return 'where';
      if (/(얼마|금액|돈|혜택|지원금|한도|단가|요금|월최대)/.test(c)) return 'money';
      if (/(자격|조건|누가|대상|나도|받을수|해당|기준|중위소득|소득|재산)/.test(c)) return 'eligibility';
      if (/(전화|번호|문의|상담|연락|연락처)/.test(c)) return 'contact';
      if (/(링크|홈페이지|사이트|공식|바로가기)/.test(c)) return 'links';
      return 'summary';
    }

    function hasSubIntent(text) {
      var c = compact(text);
      return /(서류|준비물|구비|증빙|챙길|챙겨|제출|마감|언제|기한|기간|까지|얼마|금액|돈|혜택|지원금|한도|주의|조심|제외|자격|조건|누가|대상|나도|받을수|해당|기준|어디|신청방법|접수|창구|방문|온라인|전화|번호|문의|상담|링크|홈페이지|사이트)/.test(c);
    }

    function chipAsk(label) { return { label: label, kind: 'ask', text: label }; }
    function chipAction(label, action, extra) { return Object.assign({ label: label, kind: 'action', action: action }, extra || {}); }
    function chipTel(label, tel) { return { label: label, kind: 'tel', tel: tel }; }
    function chipItem(label, itemId) { return { label: label, kind: 'action', action: 'open-item', itemId: itemId }; }

    function standardFollowChips(entry, extra, excludeIntent) {
      var list = [];
      if (extra && extra.length) list = list.concat(extra);
      var fus = entry.k.followUps || knowledge.followUps || [];
      var skipPrefix = { docs: '서류', where: '어디', money: '얼마', eligibility: '자격', deadline: '마감', caution: '주의', contact: '전화' };
      var skip = skipPrefix[excludeIntent] || '';
      var picked = [];
      var isMedical = entry.info.id === 'diet';
      fus.forEach(function (f) {
        if (picked.length >= 3) return;
        if (skip && f.indexOf(skip) === 0) return;
        if (isMedical && /자격|마감/.test(f)) return;
        if (picked.indexOf(f) < 0) picked.push(f);
      });
      picked.forEach(function (f) { list.push(chipAsk(f)); });
      if (entry.k.calcProgram) {
        list.push(chipAction('내 자격 계산해 보기', 'open-calc', { programId: entry.k.calcProgram }));
      }
      return list;
    }

    function baseResponse(intent, itemId) {
      return {
        intent: intent,
        itemId: itemId || null,
        title: '',
        subtitle: '',
        paragraphs: [],
        bulletLabel: '',
        bullets: [],
        money: '',
        where: '',
        note: '',
        links: [],
        chips: [],
        emergency: false
      };
    }

    function linksFor(infoItem) {
      return (infoItem && infoItem.links ? infoItem.links : []).map(function (l) {
        return { label: l.label, url: l.url };
      });
    }

    function contactChips() {
      var out = [chipTel('129 보건복지상담', '129'), chipTel('여수시 노인장애인과', '061-659-3732')];
      var quick = (info && info.quick) ? info.quick : [];
      quick.forEach(function (q) {
        if (q.tel && !out.some(function (x) { return x.tel === q.tel; })) {
          out.push(chipTel(q.label + ' ' + q.tel, q.tel));
        }
      });
      return out;
    }

    function itemResponse(itemId, intent) {
      var entry = itemMap[itemId];
      var it = entry.info;
      var k = entry.k;
      var r = baseResponse(intent, itemId);
      r.title = it.title;
      r.subtitle = knowledge.name + '의 설명 · ' + (it.checkedAt || '-') + ' 확인 기준';
      r.links = linksFor(it);

      if (intent === 'docs') {
        var docs = (k.docs && k.docs.length) ? k.docs : (it.checklist && it.checklist.length ? it.checklist : []);
        r.paragraphs.push(docs.length ? '‘' + it.title + '’에 챙겨 가면 좋은 서류와 준비물이에요.' : '따로 내야 하는 서류는 없어요. ' + (k.easy || ''));
        r.bulletLabel = docs.length ? '챙길 서류·준비물' : '';
        r.bullets = docs.slice();
        r.note = knowledge.docsNote || '';
        r.chips = standardFollowChips(entry, null, 'docs');
        var linkChipNeeded = it.links && it.links.length;
        if (linkChipNeeded) r.chips.push(chipAction('공식 안내 보기', 'show-links'));
        return r;
      }

      if (intent === 'where') {
        r.paragraphs.push('신청하는 곳은 이래요.');
        r.where = it.where || '신청처 정보를 확인하고 있어요.';
        r.bulletLabel = (k.steps && k.steps.length) ? '신청 순서' : '';
        r.bullets = (k.steps || []).slice();
        r.note = it.caution || '';
        r.chips = standardFollowChips(entry, null, 'where');
        if (r.links.length) r.chips.push(chipAction('공식 안내 보기', 'show-links'));
        return r;
      }

      if (intent === 'money') {
        if (it.money) {
          r.paragraphs.push('받을 수 있는 금액·혜택이에요.');
          r.money = it.money;
        } else {
          r.paragraphs.push('이 항목은 돈을 직접 드리는 제도라기보다, 매일 챙기는 건강 관리 안내예요.');
        }
        r.paragraphs.push(stripEnd(k.easy || it.summary || '') + '.');
        r.note = it.caution || '';
        r.chips = standardFollowChips(entry, null, 'money');
        return r;
      }

      if (intent === 'eligibility') {
        r.paragraphs.push('대상 조건을 쉬운 말로 정리하면 이래요.');
        r.paragraphs.push(k.easy || it.summary || '');
        if (it.summary && (k.easy || '').indexOf(it.summary) < 0) r.paragraphs.push(it.summary);
        r.bulletLabel = (k.tips && k.tips.length) ? '알아 두면 좋은 점' : '';
        r.bullets = (k.tips || []).slice(0, 3);
        r.note = it.caution || '';
        r.chips = standardFollowChips(entry, [
          chipAction('자격 계산기로 직접 확인', 'open-calc', { programId: k.calcProgram || null })
        ], 'eligibility');
        return r;
      }

      if (intent === 'deadline') {
        var dl = it.deadline || (k.deadline || null);
        if (dl) {
          var d = daysUntil(dl, today);
          var dlPretty = prettyDate(dl);
          if (d === null) {
            r.paragraphs.push('마감일은 ' + dlPretty + '이에요.');
          } else if (d < 0) {
            r.paragraphs.push('신청 마감(' + dlPretty + ')이 지났어요. 다음 공고를 확인하거나 129·주민센터에 물어보세요.');
          } else if (d === 0) {
            r.paragraphs.push('오늘이 마감일(' + dlPretty + ')이에요! 지금 주민센터나 복지로에서 신청하세요.');
          } else {
            r.paragraphs.push('마감일은 ' + dlPretty + '이고, 오늘(' + isoDate(today) + ') 기준 ' + d + '일 남았어요. 서두르세요!');
          }
        } else {
          r.paragraphs.push('이 제도는 따로 정해진 마감일 없이 상시 신청할 수 있어요.');
          var timeTips = (k.tips || []).filter(function (t) { return /(까지|지나면|30일|소급|다음 달|기간|30일)/.test(t); });
          if (timeTips.length) {
            r.bulletLabel = '놓치기 쉬운 기간';
            r.bullets = timeTips;
          }
        }
        r.note = it.caution || '';
        r.chips = standardFollowChips(entry, null, 'deadline');
        return r;
      }

      if (intent === 'caution') {
        r.paragraphs.push(it.caution ? '꼭 확인할 점이에요.' : '특별히 안내된 주의사항은 없지만, 신청 전에 기관에 한 번 더 확인해 주세요.');
        r.note = it.caution || '';
        r.bulletLabel = (k.tips && k.tips.length) ? '알아 두면 좋은 점' : '';
        r.bullets = (k.tips || []).slice();
        r.chips = standardFollowChips(entry, null, 'caution');
        return r;
      }

      if (intent === 'contact') {
        r.paragraphs.push('문의처는 이래요.');
        r.where = it.where || '';
        r.chips = standardFollowChips(entry, contactChips().slice(0, 3), 'contact');
        return r;
      }

      if (intent === 'links') {
        r.paragraphs.push('공식 안내 페이지예요. 아래에서 바로 열거나 QR로 휴대폰에 옮길 수 있어요.');
        r.note = '링크가 열리지 않으면 기관 이름을 검색하거나 129에 전화해 확인하세요.';
        r.chips = standardFollowChips(entry, null, 'links');
        return r;
      }

      // summary (default)
      r.paragraphs.push(k.easy || it.summary || '');
      if (it.money) r.money = it.money;
      if (it.where) r.where = it.where;
      if (k.docs && k.docs.length) {
        r.bulletLabel = '챙길 서류';
        r.bullets = k.docs.slice(0, 5);
      }
      if (it.caution) r.note = it.caution;
      r.chips = standardFollowChips(entry);
      var rel = (k.related || []).filter(function (id) { return itemMap[id] && id !== itemId; }).slice(0, 2);
      rel.forEach(function (id) {
        r.chips.push(chipItem('관련: ' + itemMap[id].info.title, id));
      });
      if (r.links.length) r.chips.push(chipAction('공식 안내 보기', 'show-links'));
      return r;
    }

    function globalResponse(key, intentName) {
      var g = global[key];
      var r = baseResponse(intentName || key, null);
      r.title = key === 'help' ? '안녕하세요, 콩케어 도우미 아라예요' : (key === 'calc' ? '내 자격 계산해 보기' : (key === 'install' ? '콩케어 설치 안내' : '사람과 상담하기'));
      r.subtitle = knowledge.tagline || '';
      r.paragraphs.push(g.reply);
      var chips = [];
      (g.chips || []).forEach(function (c) {
        if (c.tel) chips.push(chipTel(c.label, c.tel));
        else if (c.action === 'open-calc') chips.push(chipAction(c.label, 'open-calc', {}));
        else if (c.action === 'open-install') chips.push(chipAction(c.label, 'open-install', {}));
        else if (c.action === 'contact') chips.push(chipAction(c.label, 'contact', {}));
        else if (c.text) chips.push(chipAsk(c.label));
      });
      r.chips = chips;
      if (key === 'contact') r.note = '129는 평일 09:00~18:00 상담, 긴급지원 상담은 24시간이에요.';
      return r;
    }

    function familyHintOf(q) {
      var c = compact(q);
      var pairs = [
        ['아들', '아들'], ['딸', '딸'], ['아내', '배우자'], ['마누라', '배우자'], ['와이프', '배우자'],
        ['남편', '배우자'], ['배우자', '배우자'], ['며느리', '며느리'], ['사위', '사위'],
        ['엄마', '어머니'], ['어머니', '어머니'], ['아빠', '아버지'], ['아버지', '아버지'],
        ['손자', '손자'], ['손녀', '손녀']
      ];
      for (var i = 0; i < pairs.length; i++) {
        if (c.indexOf(pairs[i][0]) >= 0) return pairs[i][1];
      }
      return null;
    }
    function aiHintOf(q) {
      var c = compact(q);
      if (c.indexOf('피클') >= 0) return 'pickle';
      if (c.indexOf('모두의') >= 0 || c.indexOf('통신사') >= 0 || c.indexOf('에이닷') >= 0 || c.indexOf('폰기본') >= 0 || /폰\s*기본/.test(String(q))) return 'carrier';
      return null;
    }
    function consentFor(kind, hint) {
      if (root.KongCareFamily && typeof root.KongCareFamily.consentInfo === 'function') {
        return root.KongCareFamily.consentInfo(kind, hint);
      }
      return {
        kind: kind, targetHint: hint || null,
        heading: kind === 'ai-connect' ? 'AI를 함께 연결할까요?' : '가족에게 보낼까요?',
        why: '내가 [네, 허락할게요]를 눌렀을 때만 보내거나 연결해요.',
        detail: '민감한 진단명·병원 기록은 보내지 않아요.',
        allowLabel: '네, 허락할게요', denyLabel: '아니요, 나중에요'
      };
    }
    function familyResponse(q) {
      var g = global.family || {};
      var r = baseResponse('family', null);
      r.title = '가족에게 보낼 수 있어요';
      r.subtitle = '보내기 전에 허락을 먼저 여쭤요';
      r.paragraphs.push(g.reply || '가족에게 초대 링크나 오늘 상태 요약을 문자·카톡으로 보낼 수 있어요.');
      r.note = '민감한 진단명·병원 기록은 보내지 않아요. 투석 요일·오늘 복약 체크·복지 서류 목록만 보내요.';
      r.consent = consentFor('family-send', familyHintOf(q));
      r.chips = [
        chipAsk('가족에게 초대 링크 보내'),
        chipAsk('가족에게 오늘 상태 보내'),
        chipAction('가족 연락처 관리', 'open-family')
      ];
      return r;
    }
    function aiBridgeResponse(q) {
      var g = global.aiBridge || {};
      var r = baseResponse('aiBridge', null);
      r.title = 'AI 연결을 도와드릴까요?';
      r.subtitle = '허락하면 공식 스토어·안내 화면을 열어 드려요';
      r.paragraphs.push(g.reply || '피클이나 폰 기본·통신사 AI를 함께 연결할 수 있어요.');
      r.note = '콩케어는 앱을 대신 설치하거나 기록을 몰래 보내지 않아요.';
      r.consent = consentFor('ai-connect', aiHintOf(q));
      r.chips = [chipAsk('피클 연결해 줘'), chipAsk('모두의 AI 연결해 줘')];
      return r;
    }

    function fallbackResponse() {
      var r = baseResponse('unknown', null);
      r.title = '제가 아는 목록에 없어요';
      r.paragraphs.push('그건 콩케어 플러스의 신장·투석·장애·기초 복지·복약·진료 요약 영역에 없는 내용이라 지어내지 않을게요. 아래 주제 중 하나를 골라 물어보시거나, 129·주민센터에 확인해 주세요.');
      r.note = knowledge.disclaimer || '';
      var picks = ['energy-voucher', 'pension', 'yeosu-kidney', 'electricity', 'emergency'];
      r.chips = picks.filter(function (id) { return itemMap[id]; }).map(function (id) {
        return chipItem(itemMap[id].info.title, id);
      });
      r.chips.push(chipTel('129 보건복지상담', '129'));
      return r;
    }

    function scopeResponse() {
      var r = baseResponse('scope', null);
      r.title = '콩케어 플러스가 도와드리는 영역이에요';
      r.paragraphs.push(scope.reply || '저는 신장·투석·장애·기초생활 복지·복약·진료 요약 영역만 도와드려요.');
      r.note = knowledge.disclaimer || '';
      var chips = [];
      (scope.chips || []).forEach(function (c) {
        if (c.tel) chips.push(chipTel(c.label, c.tel));
        else if (c.kind === 'action' && c.action === 'open-calc') chips.push(chipAction(c.label, 'open-calc', {}));
        else if (c.kind === 'action' && c.action === 'open-install') chips.push(chipAction(c.label, 'open-install', {}));
        else if (c.kind === 'action' && c.action === 'contact') chips.push(chipAction(c.label, 'contact', {}));
        else if (c.text || c.label) chips.push(chipAsk(c.label, c.text || c.label));
      });
      if (!chips.some(function (c) { return c.tel === '129'; })) chips.push(chipTel('129 보건복지상담', '129'));
      r.chips = chips;
      return r;
    }

    function emergencyResponse() {
      var g = guard.emergency || {};
      var r = baseResponse('emergency', null);
      r.title = '지금 바로 119';
      r.paragraphs.push(g.reply || '지금 바로 119에 전화하거나 응급실로 가세요.');
      r.emergency = true;
      r.note = '이 답변은 응급 상황 안내예요. 상태가 나빠지면 망설이지 말고 119에 전화하세요.';
      r.chips = (g.chips || []).map(function (c) {
        if (c.tel) return chipTel(c.label, c.tel);
        return chipAction(c.label, c.action || 'contact');
      });
      return r;
    }

    function ask(text, ctx) {
      var q = String(text == null ? '' : text).trim();
      var context = ctx || {};
      if (!q) {
        return globalResponse('help', 'help');
      }
      var cq = norm(q);
      var compactQ = compact(q);

      // 1) 응급 가드레일 최우선
      var emKeys = (guard.emergency && guard.emergency.keywords) || [];
      for (var i = 0; i < emKeys.length; i++) {
        if (compactQ.indexOf(compact(emKeys[i])) >= 0 && compact(emKeys[i]).length >= 2) {
          return emergencyResponse();
        }
      }

      // 2) 의료·진단·약·수치 가드레일
      //    단, 일반 식사/식이 정보 질문은 막지 않습니다(개인 수치·양 질문만 차단).
      for (var m = 0; m < medicalPatterns.length; m++) {
        if (medicalPatterns[m].re && medicalPatterns[m].re.test(cq)) {
          var mr = baseResponse('medical_guard', null);
          mr.title = '의료진에게 확인해 주세요';
          mr.paragraphs.push(medicalPatterns[m].reply);
          mr.note = knowledge.disclaimer || '';
          mr.chips = (medicalPatterns[m].chips || []).map(function (c) {
            if (c.tel) return chipTel(c.label, c.tel);
            return chipAction(c.label, c.action || 'contact');
          });
          return mr;
        }
      }

      // 2.5) Scope Lock — 콩케어 플러스(신장·투석·장애·기초 복지·복약·진료 요약) 바운더리 밖 질문은 정중히 안내
      if (scopeOutRe && scopeOutRe.test(cq) && !(scopeAllowRe && scopeAllowRe.test(cq))) {
        return scopeResponse();
      }

      // 2.6) 가족에게 보내기 · AI 연결 — 반드시 큰 동의 창(consent)을 거칩니다.
      var famPats = globalPatterns.family || [];
      for (var fi = 0; fi < famPats.length; fi++) {
        if (famPats[fi] && famPats[fi].test(cq)) return familyResponse(q);
      }
      var aiPats = globalPatterns.aiBridge || [];
      for (var ai = 0; ai < aiPats.length; ai++) {
        if (aiPats[ai] && aiPats[ai].test(cq)) return aiBridgeResponse(q);
      }

      // 3) 복지 항목 매칭
      var match = matchItem(q);
      var newItemId = match.score > 0 ? match.id : null;

      if (newItemId) {
        var intent = subIntentOf(q);
        return itemResponse(newItemId, intent);
      }

      // 4) 직전 문맥(같은 항목의 후속 질문) 처리
      if (context.lastItemId && itemMap[context.lastItemId] && hasSubIntent(q)) {
        return itemResponse(context.lastItemId, subIntentOf(q));
      }

      // 5) 전역 의도
      var order = ['calc', 'install', 'contact', 'help'];
      for (var gi = 0; gi < order.length; gi++) {
        var key = order[gi];
        var pats = globalPatterns[key] || [];
        for (var pi = 0; pi < pats.length; pi++) {
          if (pats[pi].test(cq)) {
            return globalResponse(key, key);
          }
        }
      }

      // 6) 모르는 질문
      return fallbackResponse();
    }

    function openForItem(itemId) {
      if (!itemMap[itemId]) return null;
      return itemResponse(itemId, 'summary');
    }

    function getSuggested() {
      return (knowledge.suggestedQuestions || []).slice();
    }

    return {
      version: VERSION,
      today: isoDate(today),
      items: items.map(function (e) { return { id: e.info.id, title: e.info.title, cat: e.info.cat }; }),
      ask: ask,
      openForItem: openForItem,
      getSuggested: getSuggested,
      getDisclaimer: function () { return knowledge.disclaimer || ''; },
      getLocalNote: function () { return knowledge.localNote || ''; }
    };
  }

  root.KongCareAra = {
    VERSION: VERSION,
    createEngine: createEngine
  };
})(typeof window !== 'undefined' ? window : globalThis);
