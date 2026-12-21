/* 콩케어 v3.4.1 — 아라(ARA-01) 로컬 복지 도우미 엔진
 * - 신장·투석 환자 전용 AI 에이전트 '아라'. 이 기기 안의 규칙 + 사전지식(data/ara_knowledge.json + data/info.json)으로만 대답합니다.
 * - 외부 LLM·서버 호출 없음. 모르는 것은 지어내지 않고 목록/129를 안내합니다.
 * - 의료 진단·처방·약/수치/물 양 안내는 하지 않습니다(가드레일).
 * - v3.1: 가족에게 보내기·AI 연결 요청은 곧바로 보내지 않고 '1방 큰 동의 창'(응답.consent)을 띄웁니다.
 * - v3.2: 콜택시·투석 패턴 의도와 '병원 가자·집에 가자·주민센터 가자·여수시청 가자·전남대병원 가자' 목적지 명령을 인식합니다.
 * - v3.3: '로컬 AI가 뭐야?' 설명, 의료·복지 단락 따뜻한 1줄(resp.warm), 첫 인사말 브랜딩.
 * - v3.3.1: '아라야/아리야/알라/하라/아라/여보세요/누구야' 같은 호칭·인사 오인식을 자연스럽게 받아 반갑게 응답하고,
 *   '아리야 에너지바우처 마감 언제야?'처럼 호칭 뒤에 질문이 붙으면 호칭만 걷어 내고 원래 질문으로 이어 답합니다.
 * - v3.4.0: 연속 티키타카 통화 — 직전 대화 문맥 기억(lastTopic·lastIntent·lastTel·lastPlace)으로
 *   '거기 전화해 줘'·'방금 번호 뭐야?'·'그거 다시 말해 줘'·'거기 서류 뭐 필요해?'를 이어 잡고,
 *   통화에선 귀로 듣기 편한 1~2문장 짧은 구어체(callReply)로 답합니다. 국민연금 장애연금(1355) 지식 추가.
 * - v3.4.1: 일상 인사·수다·티키타카(smalltalk) — '티키타카·수다·대화하자·안녕·잘 지냈어·고마워·심심해·목소리 좋네·
 *   이름이 뭐야·넌 누구야·오늘 기분 어때·뭐해'에 따뜻한 구어체 1~2문장 + 이어가는 질문으로 "잘 모르는 내용" 벽을 없앱니다.
 * - v3.5.1: 짧은 되묻기 티키타카 — 말하기(#voiceFull)·통화(#callScreen)에서는 카드 본문을 줄줄 읽지 않고
 *   무조건 1~2문장(≤90자) 핵심만 따뜻한 구어체로 먼저 말하고 자연스럽게 되묻습니다
 *   ("더 자세히 들려드릴까요?", "번호 바로 눌러 드릴까요?"). 사용자가 "응/그래" 하면 남은 본문을
 *   다음 1~2문장으로 이어 말합니다.
 */
(function (root) {
  'use strict';

  var VERSION = '3.5.1';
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

  /* ===== v3.5 말하기·통화 '짧은 되묻기 티키타카' =====
     말하기 창(#voiceFull)·통화(#callScreen)에서는 카드 본문을 줄줄 읽지 않습니다.
     무조건 1~2문장(≤90자) 핵심만 따뜻한 구어체로 먼저 말하고 자연스럽게 되묻습니다
     ("더 자세히 들려드릴까요?", "번호 바로 눌러 드릴까요?").
     사용자가 "응/그래" 하고 답하면 남은 본문을 다음 1~2문장으로 이어서 말합니다. */
  var SHORT_MAX = 90;
  var ASK_MORE = '더 자세히 들려드릴까요?';
  var ASK_TEL = '번호 바로 눌러 드릴까요?';
  var ASK_DONE = '또 궁금한 거 있으세요?';
  var ASK_NEXT = '더 들려드릴까요?';
  var ASK_AGAIN = '들려드릴까요?';
  var AFFIRM_RE = /^(응|어|네|예|그래|그래요|그렇지|좋아|좋아요|듣자|듣고싶어|듣고싶어요|들려줘|들려줘요|들려|말해줘|말해|알려줘|알려줘요|계속|계속해|더|더알려줘|더자세히|더자세히알려줘|더들려줘|자세히|자세히알려줘|응그래|그래그래|네네|응응|웅|어어|오오|예예|yes|ok|okay)$/;
  var DENY_RE = /^(아니|아뇨|아니야|아니에요|싫어|싫어요|괜찮아|괜찮아요|됐어|됐어요|그만|그만해|no)$/;
  var BOILER_RE = /^(받을 수 있는 금액·혜택이에요|신청하는 곳은 이래요|꼭 확인할 점이에요|문의처는 이래요|대상 조건을 쉬운 말로 정리하면 이래요)\.?$/;

  function firstSentences(text, maxSentences, maxLen) {
    var s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (!s) return '';
    var out = '';
    var count = 0;
    var i;
    for (i = 0; i < s.length; i++) {
      out += s.charAt(i);
      if (/[.!?。]/.test(s.charAt(i))) {
        var prev = s.charAt(i - 1), next = s.charAt(i + 1);
        if (s.charAt(i) === '.' && /\d/.test(prev) && /\d/.test(next)) continue;
        count += 1;
        if (count >= maxSentences) break;
      }
      if (out.length >= maxLen) break;
    }
    if (out.length < s.length && !/[.!?。]$/.test(out)) {
      var cut = Math.max(out.lastIndexOf('.'), out.lastIndexOf('?'), out.lastIndexOf('!'), out.lastIndexOf('。'));
      if (cut >= 20 && cut < out.length - 1) out = out.slice(0, cut + 1);
      else out = out.replace(/[\s,·]+$/, '') + '…';
    }
    if (out.length > maxLen + 20) out = out.slice(0, maxLen).replace(/[\s,·]+$/, '') + '…';
    return out.trim();
  }

  /* 말할 때는 괄호 설명·따옴표·기호를 걷어 내 입에 붙는 말로 다듬습니다. */
  function cleanSpeech(s) {
    return String(s == null ? '' : s)
      .replace(/\s*\([^)]*\)/g, '')
      .replace(/[‘’“”"'`]/g, '')
      .replace(/\s*(?:→|=)\s*/g, ', ')
      .replace(/\s*·\s*/g, '·')
      .replace(/\s*\+\s*/g, ', ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function splitSentences(text) {
    var s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    var out = [], buf = '', i, ch;
    for (i = 0; i < s.length; i++) {
      ch = s.charAt(i); buf += ch;
      if (/[.!?。]/.test(ch)) {
        var prev = s.charAt(i - 1), next = s.charAt(i + 1);
        if (ch === '.' && /\d/.test(prev) && /\d/.test(next)) continue;
        var t = buf.replace(/\s+/g, ' ').trim();
        if (t) out.push(t);
        buf = '';
      }
    }
    var tail = buf.trim();
    if (tail) out.push(tail);
    return out;
  }

  function hasQuestion(s) { return /\?/.test(String(s || '')); }
  function ensureEnd(s) { s = String(s || '').trim(); if (!s) return ''; return /[.!?]$/.test(s) ? s : s + '.'; }

  /* 말하는 문장을 maxLen 안에서 자연스러운 경계(쉼표·띄어쓰기)로 자릅니다. 숫자·전화번호 중간은 피합니다. */
  function trimTo(s, maxLen) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    if (s.length <= maxLen) return s;
    var cut = s.slice(0, Math.max(1, maxLen));
    var idx = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
    if (idx < Math.floor(maxLen * 0.45)) idx = cut.lastIndexOf(' ');
    if (idx < Math.floor(maxLen * 0.45)) idx = maxLen;
    var t = cut.slice(0, idx).replace(/[\s,·—\-]+$/, '').trim();
    /* 숫자·금액·전화번호 중간에서 끊지 않도록 공백 앞으로 물러섭니다 */
    var guard = 0;
    while (guard++ < 10 && t.length > 8) {
      var next = s.charAt(t.length);
      if (!next) break;
      if (/[\d]$/.test(t) && /[\d,.]/.test(next)) {
        var sp = t.lastIndexOf(' ');
        if (sp < 8) break;
        t = t.slice(0, sp).replace(/[\s,·—\-]+$/, '');
        continue;
      }
      break;
    }
    return t;
  }

  function moneySpeech(m) {
    var s = cleanSpeech(m);
    if (!s) return '';
    return '받을 수 있는 금액은 ' + s + '이에요.';
  }

  function telChipOf(resp) {
    var chips = (resp && resp.chips) || [];
    for (var i = 0; i < chips.length; i++) if (chips[i] && chips[i].tel) return { tel: String(chips[i].tel), label: chips[i].label || '' };
    return null;
  }

  /* 카드 본문에서 '이어서 말할 거리'가 될 문장만 차례로 모읍니다(안내 문구·제목 제외). */
  function fullSpeechSentences(resp) {
    var list = [], seen = {};
    function add(text) {
      splitSentences(text).forEach(function (x) {
        var t = String(x || '').replace(/\s+/g, ' ').trim();
        if (!t || BOILER_RE.test(t)) return;
        var key = compact(t);
        if (!key || seen[key]) return;
        seen[key] = 1;
        list.push(t);
      });
    }
    (resp.paragraphs || []).forEach(function (p) { add(cleanSpeech(p)); });
    if (resp.money) add(moneySpeech(resp.money));
    if (resp.where) add('신청은 ' + cleanSpeech(resp.where) + '예요.');
    (resp.bullets || []).forEach(function (b) { add(ensureEnd(cleanSpeech(b))); });
    if (resp.note) add(cleanSpeech(resp.note));
    return list;
  }

  function remainderSentences(allSents, lead) {
    var lc = compact(lead);
    var out = [];
    (allSents || []).forEach(function (s) {
      var sc = compact(s);
      if (!sc) return;
      if (lc.indexOf(sc) >= 0) return;            /* 이미 말한 문장 */
      if (lc.length >= 12 && sc.indexOf(lc) >= 0) return; /* lead 가 이 문장의 앞부분 */
      out.push(s);
    });
    return out;
  }

  function fitLeadText(lead, maxLen) {
    lead = cleanSpeech(lead).replace(/\s+/g, ' ').trim();
    if (!lead) return '';
    if (lead.length > maxLen) {
      var fs = splitSentences(lead)[0] || lead;
      if (fs.length > maxLen) {
        var t = trimTo(fs, Math.max(8, maxLen - 1));
        return t.replace(/[\s,·]+$/, '') + '…';
      }
      lead = fs.replace(/[.!?]$/, '');
    }
    return ensureEnd(lead);
  }

  /* 남은 문장을 '이어 말할 한 문장(≤76자)'씩 덩어리로 만들어 '응/그래' 때 차례로 말합니다.
     이어 말할 때도 [핵심 1문장 + 되묻기 질문 1문장] = 1~2문장(≤90자)을 지키기 위해서입니다. */
  function packDetailChunks(restSents) {
    var CHUNK_MAX = 76;
    var chunks = [];
    (restSents || []).forEach(function (raw) {
      var s = ensureEnd(cleanSpeech(raw));
      if (!s) return;
      splitSentences(s).forEach(function (one) {
        var t = String(one || '').trim();
        if (!t) return;
        if (t.length > CHUNK_MAX) t = ensureEnd(trimTo(t, CHUNK_MAX - 1));
        if (t) chunks.push(t);
      });
    });
    return chunks;
  }

  /* 응답 하나 → { text: 말할 한 덩어리(≤90자, 되묻기 포함), rest: '응/그래' 때 이어 말할 문장들, kind: tel|detail|done, tel } */
  function buildVoiceReply(resp) {
    if (!resp) return { text: '', rest: [], kind: 'done', tel: '' };
    var intent = String(resp.intent || '');
    var telChip = telChipOf(resp);
    var tel = telChip ? telChip.tel : '';
    if (tel && intent === 'contact') {
      var allTels = (resp.chips || []).filter(function (c) { return c && c.tel; }).slice(0, 2).map(function (c) { return String(c.tel); });
      if (allTels.length > 1) tel = allTels.join(', ');
    }
    var authored = String(resp.callReply || '').replace(/\s+/g, ' ').trim();
    var paras = (resp.paragraphs || []).map(function (x) { return String(x || '').trim(); }).filter(Boolean);
    var bullets = (resp.bullets || []).map(function (x) { return String(x || '').trim(); }).filter(Boolean);
    var allSents = fullSpeechSentences(resp);
    var lead = '', ask = '', kind = tel ? 'tel' : 'detail', noRest = false;

    if (intent === 'smalltalk') {
      lead = authored || paras[0] || '';
      noRest = true; kind = 'done';
    } else if (intent === 'callName') {
      lead = resp.title || '네, 저 아라예요!';
      ask = '무엇이 궁금하세요?';
      noRest = true; kind = 'done';
    } else if (intent === 'emergency') {
      lead = '지금 바로 119에 전화하세요.';
      ask = tel ? ASK_TEL : ASK_MORE;
    } else if (intent === 'medical_guard') {
      lead = '그건 의료진에게 확인해 주세요.';
      ask = ASK_DONE; noRest = true; kind = 'done';
    } else if (intent === 'scope') {
      lead = '그건 제가 도와드리는 영역 밖이에요.';
      ask = '투석 일정이나 복지, 병원 전화, 콜택시 중 뭐가 궁금하세요?';
      noRest = true; kind = 'done';
    } else if (intent === 'followup-stop') {
      lead = '알겠어요.';
      ask = ASK_DONE; noRest = true; kind = 'done';
    } else if (intent === 'followup-replay') {
      var sum1 = cleanSpeech(paras[0] || '');
      var firstS = splitSentences(sum1)[0] || sum1;
      var roomR = SHORT_MAX - 1 - ('다시 말씀드릴게요. ' + ASK_AGAIN).length;
      lead = '다시 말씀드릴게요.' + (firstS && firstS.length <= roomR ? (' ' + firstS) : '');
      ask = ASK_AGAIN;
    } else if (authored) {
      /* 핸들러가 통화용으로 짧게 써 둔 응답(수다 제외: 전화번호 후속·장소 등) */
      lead = authored;
      if (hasQuestion(lead)) { ask = ''; } else { ask = tel ? ASK_TEL : ASK_DONE; }
    } else if (intent === 'money' && resp.money) {
      lead = moneySpeech(resp.money);
    } else if (intent === 'where' && resp.where) {
      lead = '신청은 ' + cleanSpeech(resp.where) + '예요.';
    } else if (intent === 'contact') {
      var tels = (resp.chips || []).filter(function (c) { return c && c.tel; }).slice(0, 2).map(function (c) { return String(c.tel); });
      lead = tels.length ? ('상담 번호는 ' + tels.join(', ') + '예요.') : (paras[0] || '');
    } else if (intent === 'docs') {
      lead = bullets.length ? ('챙길 서류는 ' + cleanSpeech(bullets[0]) + '부터예요.') : (paras[0] || '');
    } else if (intent === 'eligibility') {
      lead = paras[1] || paras[0] || '';
    } else if (intent === 'caution') {
      lead = resp.note || bullets[0] || paras[1] || paras[0] || '';
    } else if (intent === 'deadline') {
      lead = paras[0] || '';
    } else {
      lead = paras[0] || resp.title || '';
    }

    var restSents = [];
    if (!hasQuestion(lead)) {
      /* 되묻기를 붙일 땐 말할 핵심을 딱 한 문장으로 줄이고, 나머지 문장은 '응/그래' 이어 말기로 남깁니다 */
      lead = splitSentences(cleanSpeech(lead))[0] || lead;
      if (!noRest) restSents = remainderSentences(allSents, cleanSpeech(lead));
      if (!ask) ask = tel ? ASK_TEL : (restSents.length ? ASK_MORE : ASK_DONE);
    } else if (!noRest) {
      restSents = remainderSentences(allSents, cleanSpeech(lead));
    }
    var maxLead = Math.max(16, SHORT_MAX - 1 - ask.length);
    lead = fitLeadText(lead, maxLead);
    if (lead && !hasQuestion(lead) && !ask && !noRest) {
      ask = tel ? ASK_TEL : (restSents.length ? ASK_MORE : ASK_DONE);
      lead = fitLeadText(lead, Math.max(16, SHORT_MAX - 1 - ask.length));
    }
    var text = lead + (ask ? (' ' + ask) : '');
    if (text.length > SHORT_MAX) {
      var room = Math.max(12, SHORT_MAX - 1 - ask.length);
      lead = fitLeadText(lead, room);
      text = lead + (ask ? (' ' + ask) : '');
    }
    var rest = packDetailChunks(restSents);
    if (kind === 'tel' && !tel) kind = rest.length ? 'detail' : 'done';
    if (!rest.length && kind === 'detail') kind = 'done';
    return { text: text, rest: rest, kind: kind, tel: tel };
  }

  function buildCallReply(resp) {
    if (!resp) return '';
    return buildVoiceReply(resp).text;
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
    /* v3.4.1 일상 인사·수다·티키타카(smalltalk) — 따뜻한 구어체 1~2문장 + 이어가는 질문 */
    var smalltalk = global.smalltalk || {};
    var smalltalkPatterns = (smalltalk.patterns || []).map(function (p) {
      try { return new RegExp(p, 'i'); } catch (e) { return null; }
    }).filter(Boolean);
    var smalltalkReplies = (smalltalk.replies || []).map(function (v) {
      var re = null;
      try { re = v && v.pattern ? new RegExp(v.pattern, 'i') : null; } catch (e) { re = null; }
      return { re: re, v: v || {} };
    });
    function smalltalkVariant(c) {
      for (var i = 0; i < smalltalkReplies.length; i++) {
        if (smalltalkReplies[i].re && smalltalkReplies[i].re.test(c)) return smalltalkReplies[i].v;
      }
      return null;
    }
    function smalltalkChips(list) {
      var chips = [];
      (list || []).forEach(function (c) {
        if (!c) return;
        if (c.tel) chips.push(chipTel(c.label, c.tel));
        else if (c.action) chips.push(chipAction(c.label, c.action, c.dest ? { dest: c.dest } : {}));
        else if (c.text) chips.push({ label: c.label, kind: 'ask', text: c.text });
      });
      return chips;
    }
    function smalltalkResponse(c) {
      var v = smalltalkVariant(c) || {};
      var r = baseResponse('smalltalk', null);
      r.title = v.title || smalltalk.title || '이야기해요';
      r.subtitle = '';
      r.paragraphs.push(v.reply || smalltalk.reply || '네, 편하게 말씀해 주세요. 오늘 기분은 어떠세요?');
      if (v.callReply || smalltalk.callReply) r.callReply = v.callReply || smalltalk.callReply;
      r.chips = smalltalkChips(v.chips || smalltalk.chips || []);
      return r;
    }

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
        if (picked.length >= 2) return;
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
        emergency: false,
        warm: false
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
      r.warm = true;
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
        var cc = contactChips().slice(0, 3);
        if (itemId === 'nps-disability' && !cc.some(function (x) { return x.tel === '1355'; })) {
          cc = [chipTel('국민연금공단 1355', '1355')].concat(cc.slice(0, 2));
        }
        r.chips = standardFollowChips(entry, cc, 'contact');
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
      var rel = (k.related || []).filter(function (id) { return itemMap[id] && id !== itemId; }).slice(0, 1);
      rel.forEach(function (id) {
        r.chips.push(chipItem('관련: ' + itemMap[id].info.title, id));
      });
      if (r.links.length) r.chips.push(chipAction('공식 안내 보기', 'show-links'));
      return r;
    }

    function globalResponse(key, intentName) {
      var g = global[key];
      var r = baseResponse(intentName || key, null);
      var titles = {
        help: '안녕하세요, 콩케어 도우미 아라예요',
        callName: '네, 저 아라예요!',
        calc: '내 자격 계산해 보기',
        install: '콩케어 설치 안내',
        taxi: '콜택시 불러주기',
        dialysis: '투석 귀가 콜택시 패턴',
        destination: '콜택시 준비',
        localAi: '로컬 AI가 뭐야?'
      };
      r.title = titles[key] || '사람과 상담하기';
      /* v3.3.0 3회전: 첫 인사는 앱바 브랜딩과 겹치지 않게 부제를 비움 */
      r.subtitle = (key === 'help' || key === 'callName') ? '' : (knowledge.tagline || '');
      r.paragraphs.push(g.reply);
      var chips = [];
      (g.chips || []).forEach(function (c) {
        if (c.tel) chips.push(chipTel(c.label, c.tel));
        else if (c.action) chips.push(chipAction(c.label, c.action, c.dest ? { dest: c.dest } : {}));
        else if (c.text) chips.push({ label: c.label, kind: 'ask', text: c.text });
      });
      r.chips = chips;
      if (key === 'contact') r.note = '129는 평일 09:00~18:00 상담, 긴급지원 상담은 24시간이에요.';
      if (key === 'taxi') r.note = '콩케어는 자동으로 배차하거나 차량을 바꾸지 않아요. 아래 버튼으로 직접 전화하거나 공식 앱을 열어 주세요.';
      return r;
    }

    /* v3.2: '병원 가자·집에 가자·주민센터 가자·여수시청 가자·전남대병원 가자' 목적지 명령.
       저장된 집·병원·선택한 동네(kc.dialysisProfile · kc.town)를 기준으로 매칭하고,
       애매하면 1회 확인 선택 버튼을 제시합니다. 실제 도착 예정 시간은 지어내지 않습니다. */
    function destResponse(q) {
      var c = compact(q);
      function says(re) { try { return new RegExp(re).test(c); } catch (e) { return false; } }
      function ls(key) {
        try { return root.localStorage ? root.localStorage.getItem(key) : null; } catch (e) { return null; }
      }
      var profile = null, town = null;
      try { profile = JSON.parse(ls('kc.dialysisProfile') || 'null'); } catch (e) { profile = null; }
      try { town = JSON.parse(ls('kc.town') || 'null'); } catch (e) { town = null; }
      var r = baseResponse('destination', null);
      var dest = null;
      if (says('전남대(학교)?병원|전남대병원')) {
        dest = { type: 'cnuh', label: '전남대학교병원' };
        r.title = '콜택시 준비 — 전남대학교병원';
        r.paragraphs.push('전남대학교병원(광주)으로 가는 콜택시를 준비할게요. 광주는 여수 관외라서 24시간 전남광역 1899-1110으로 하루 전 10:30~18:00에 예약해요(당일 즉시콜은 관외 가용차량의 30% 이내).');
        r.note = '전남대학교병원 장기이식센터 062-220-5094 · 대표 062-1899-0000. 출발지가 여수시일 때만 관외 운행이 돼요.';
      } else if (says('여수한국병원|한국병원')) {
        dest = { type: 'hospital', label: '여수한국병원' };
        r.title = '콜택시 준비 — 여수한국병원';
        r.paragraphs.push('여수한국병원으로 가는 콜택시를 준비할게요. 여천체육공원길 10(신기동), 인공신장실 061-689-9045예요.');
      } else if (says('동사무소|주민센터|행정복지센터')) {
        if (town && town.id) {
          dest = { type: 'town', label: town.officeName || (town.name + ' 주민센터'), townId: town.id };
          r.title = '콜택시 준비 — ' + dest.label;
          r.paragraphs.push((town.name || '선택한 동네') + ' 주민센터로 가는 콜택시를 준비할게요.');
        } else {
          r.title = '어디로 갈까요? — 주민센터 확인';
          r.paragraphs.push('어느 주민센터로 갈까요? 아직 고른 동네가 없어서요. 아래에서 한 번만 골라 주세요.');
          r.chips = [
            chipAction('쌍봉동 주민센터 가자', 'open-taxi', { dest: { type: 'town', label: '쌍봉동 주민센터', townId: 'ssangbong' } }),
            chipAction('여수시청 가자', 'open-taxi', { dest: { type: 'city-hall', label: '여수시청' } }),
            chipAction('내 동네 고르기', 'open-town', {})
          ];
          r.note = '동네를 고르면 다음부터는 저장된 동네 주민센터로 바로 준비해요.';
          return r;
        }
      } else if (says('여수시청|시청')) {
        dest = { type: 'city-hall', label: '여수시청' };
        r.title = '콜택시 준비 — 여수시청';
        r.paragraphs.push('여수시청으로 가는 콜택시를 준비할게요.');
        r.note = '여수시청 대표번호는 아직 확인하지 못했어요. 여수시 누리집이나 129(보건복지상담)로 확인해 주세요.';
        r.skipTel = true;
      } else if (says('보건소')) {
        dest = { type: 'health', label: '여수시보건소' };
        r.title = '콜택시 준비 — 여수시보건소';
        r.paragraphs.push('여수시보건소로 가는 콜택시를 준비할게요. 시청서4길 47, 대표 061-683-4000이에요.');
      } else if (says('집에가자|집으로가자|집가자|집에가줘|집으로가줘')) {
        r.title = '집에 가자 — 콜택시 준비';
        r.paragraphs.push('집으로 가는 콜택시를 준비할게요. 지금 위치가 저장된 병원 근처(500m 이내)면 “저장된 병원 → 집”으로, 다른 곳이면 “현재 위치 → 집”으로 출발·도착지 대본을 만들어 드려요.');
        r.note = '위치 권한을 허용하실 때만 지금 위치를 확인해요. 권한이 없으면 저장된 병원 → 집으로 안전하게 준비해요.';
        r.chips = [chipAction('🏠 집에 가자 (콜택시 준비)', 'go-home', {})];
        r.place = '집';
        r.topic = 'destination';
        return r;
      } else if (says('병원에가자|병원가자|병원으로가자|병원가줘|병원에가줘')) {
        var hname = (profile && profile.hospitalText) ? profile.hospitalText : '여수한국병원';
        dest = { type: 'hospital', label: hname };
        r.title = '콜택시 준비 — ' + hname;
        r.paragraphs.push(hname + '으로 가는 콜택시를 준비할게요.' + (profile && profile.hospitalText ? ' 저장된 내 병원이에요.' : ' 아직 저장된 병원이 없어서 여수한국병원을 기본으로 제안해요. 내 병원을 저장해 두면 다음부터 그 병원으로 준비해요.'));
      } else {
        return null;
      }
      r.chips = [chipAction('🚕 콜택시 선택·대본 보기', 'open-taxi', { dest: dest })];
      if (dest && dest.type === 'home') r.chips = [chipAction('🏠 집에 가자 (콜택시 준비)', 'go-home', {})];
      if (dest && dest.label) r.place = dest.label;
      r.topic = 'destination';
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
      r.warm = true;
      r.title = '그건 제가 잘 모르는 내용이에요';
      r.paragraphs.push('그건 제가 잘 모르는 내용이라 지어내지 않을게요. 투석 일정이나 복지, 병원 전화, 콜택시 중에서 물어봐 주세요!');
      r.note = '더 자세한 건 129·주민센터에 확인해 주세요. ' + (knowledge.disclaimer || '');
      var picks = ['energy-voucher', 'pension', 'nps-disability', 'yeosu-kidney', 'electricity', 'emergency'];
      r.chips = picks.filter(function (id) { return itemMap[id]; }).slice(0, 5).map(function (id) {
        return chipItem(itemMap[id].info.title, id);
      });
      r.chips.push(chipTel('129 보건복지상담', '129'));
      return r;
    }

    /* ===== v3.4 직전 대화 문맥 기억(lastTopic·lastIntent·lastTel·lastPlace) ===== */
    function telOf(resp) {
      var chips = resp.chips || [];
      for (var i = 0; i < chips.length; i++) {
        if (chips[i] && chips[i].tel) return { tel: String(chips[i].tel).replace(/\s+/g, ''), label: chips[i].label || '' };
      }
      var phoneRe = /(0\d{1,2}-\d{3,4}-\d{4}|1[5-9]\d{2}-\d{4}|(?:129|119|1355|123)(?!\d))/;
      var cands = [];
      if (resp.where) cands.push(resp.where);
      (resp.paragraphs || []).forEach(function (x) { cands.push(String(x || '')); });
      if (resp.note) cands.push(resp.note);
      for (var j = 0; j < cands.length; j++) {
        var m = String(cands[j]).match(phoneRe);
        if (m) return { tel: m[1], label: '' };
      }
      return null;
    }

    function phoneFollowResponse(context) {
      var topic = context.lastItemId || (context.lastTopic && itemMap[context.lastTopic] ? context.lastTopic : null);
      if (!context.lastTel) {
        if (topic && itemMap[topic]) return itemResponse(topic, 'contact');
        return null;
      }
      var tel = String(context.lastTel);
      var lab = String(context.lastTelLabel || '').replace(/[0-9+\-()\s]+/g, ' ').replace(/\s+/g, ' ').trim();
      var r = baseResponse('followup-contact', topic);
      r.warm = true;
      r.title = '방금 알려드린 번호예요';
      r.paragraphs.push((lab ? lab + ' ' : '') + tel + '예요.');
      r.callReply = (lab ? lab + ' ' : '') + tel + '예요. 바로 걸어 드릴까요?';
      r.chips = [chipTel((lab || '전화') + ' ' + tel, tel)];
      if (tel !== '129') r.chips.push(chipTel('129 보건복지상담', '129'));
      r.followup = 'contact';
      r.replayTel = tel;
      return r;
    }

    function replayResponse(context) {
      var topic = context.lastTopic || context.lastItemId || null;
      var sum = context.lastSummary || '';
      if (!sum && topic && itemMap[topic]) {
        var e0 = itemMap[topic];
        sum = firstSentences((e0.k.easy || e0.info.summary || ''), 2, 100);
      }
      if (!sum) return null;
      var r = baseResponse('followup-replay', itemMap[topic] ? topic : null);
      r.title = '다시 말씀드릴게요';
      r.paragraphs.push(sum);
      r.callReply = '다시 말씀드릴게요. ' + sum;
      r.followup = 'replay';
      var e = itemMap[topic];
      r.chips = e ? standardFollowChips(e, null) : contactChips().slice(0, 2);
      return r;
    }

    function placeFollowResponse(context) {
      if (!context.lastPlace) return null;
      var r = baseResponse('followup-place', null);
      r.title = context.lastPlace + ' 쪽이에요';
      r.paragraphs.push(context.lastPlace + ' 쪽으로 준비했어요.' + (context.lastTel ? ' 전화번호는 ' + context.lastTel + '예요.' : ''));
      r.callReply = context.lastPlace + '이에요.';
      r.chips = context.lastTel ? [chipTel('전화 ' + context.lastTel, context.lastTel)] : [];
      r.followup = 'place';
      return r;
    }

    function followUpResponse(q, context) {
      if (!context) return null;
      var c = compact(q);
      if (!c) return null;
      var hasCtx = !!(context.lastTopic || context.lastItemId || context.lastTel || context.lastPlace || context.lastSummary);
      if (!hasCtx) return null;
      var ana = /(거기|그거|그곳|그기관|그쪽|그번호|그건|그게|방금|아까|조금전|그때|이번호)/.test(c);
      /* 1) 다시 말해 줘 — 직전 답변 요약을 다시 */
      if (/(다시|한번더|다시한번).{0,6}(말해|말씀|들려|알려|해줘)|무슨말|뭐라고했|방금뭐라|아까뭐라/.test(c)) {
        var rep = replayResponse(context);
        if (rep) return rep;
      }
      /* 2) 거기 전화해 줘 · 방금 번호 뭐야? */
      var wantsPhone = /(전화|번호|연락처|걸어|연결)/.test(c) && !/(상담|129)/.test(c);
      var callish = /(전화해|전화걸|걸어줘|걸어|번호뭐|번호알려|번호가뭐|번알려|연락해|연결해)/.test(c);
      if (wantsPhone && (ana || callish)) {
        var ph = phoneFollowResponse(context);
        if (ph) return ph;
      }
      /* 3) 거기 어디야? — 직전 장소(항목이 아니라 목적지일 때) */
      var topicNow = context.lastTopic || context.lastItemId;
      if (ana && /(어디|장소|위치)/.test(c) && context.lastPlace && !(topicNow && itemMap[topicNow])) {
        var pl3 = placeFollowResponse(context);
        if (pl3) return pl3;
      }
      /* 3.5) 거기 서류 뭐 필요해? · 그거 마감 언제야? — 직전 항목에 이어 묻기 */
      if (ana && hasSubIntent(q)) {
        var topic = context.lastTopic || context.lastItemId;
        if (topic && itemMap[topic]) return itemResponse(topic, subIntentOf(q));
        if (topic === 'destination') {
          if (context.lastTel) { var pl = phoneFollowResponse(context); if (pl) return pl; }
          var pl2 = placeFollowResponse(context);
          if (pl2) return pl2;
        }
        if (topic === 'taxi') { var tx = phoneFollowResponse(context); if (tx) return tx; }
      }
      return null;
    }

    /* ===== v3.5 짧은 되묻기 이어 말하기 — "응/그래" 하면 남은 본문을 다음 1~2문장으로 ===== */
    function affirmativeContinuation(q, context) {
      if (!context || !context.pendingDetail) return null;
      var pd = context.pendingDetail;
      var a = compact(q).replace(/[.!?~,]/g, '');
      if (!a) return null;
      var yes = AFFIRM_RE.test(a);
      var no = DENY_RE.test(a);
      if (!yes && !no) return null;
      var topic = context.lastItemId || (context.lastTopic && itemMap[context.lastTopic] ? context.lastTopic : null);
      if (no) {
        context.pendingDetail = null;
        var rs = baseResponse('followup-stop', topic);
        rs.title = '알겠어요';
        rs.paragraphs.push('필요할 때 다시 물어봐 주세요. 다른 게 궁금하면 편하게 말씀해 주세요.');
        rs.chips = [];
        return rs;
      }
      if (pd.kind === 'tel' && pd.tel) {
        var rt = baseResponse('followup-tel', topic);
        var telParts = String(pd.tel).split(/\s*,\s*/).filter(Boolean);
        rt.title = '번호 안내';
        rt.paragraphs.push(telParts.join(', ') + '예요. 화면 아래 전화 버튼을 한 번 누르면 바로 걸려요.');
        rt.callReply = telParts.join(', ') + '예요. 번호 바로 눌러 드릴까요?';
        rt.chips = telParts.slice(0, 2).map(function (tp) { return chipTel('전화 ' + tp, tp); });
        if (pd.chunks && pd.chunks.length) pd.kind = 'detail'; else context.pendingDetail = null;
        return rt;
      }
      var chunks = pd.chunks || [];
      if (!chunks.length || (pd.index || 0) >= chunks.length) {
        context.pendingDetail = null;
        var rd = baseResponse('followup-detail', topic);
        rd.title = '다 말씀드렸어요';
        rd.paragraphs.push('이 정도가 제가 알고 있는 내용이에요. 더 궁금한 게 있으면 편하게 물어봐 주세요.');
        rd.callReply = '다 말씀드렸어요. 또 궁금한 거 있으세요?';
        rd.chips = [];
        return rd;
      }
      var chunk = chunks[pd.index];
      pd.index = (pd.index || 0) + 1;
      var more = pd.index < chunks.length;
      var askC = more ? ASK_NEXT : ASK_DONE;
      var body = ensureEnd(cleanSpeech(chunk));
      if (body.length > SHORT_MAX - 1 - askC.length) body = ensureEnd(trimTo(body, SHORT_MAX - 2 - askC.length));
      var rc = baseResponse('followup-detail', topic);
      rc.title = '이어서 말씀드릴게요';
      rc.paragraphs.push(cleanSpeech(chunk));
      rc.callReply = body + ' ' + askC;
      rc.chips = (topic && itemMap[topic]) ? standardFollowChips(itemMap[topic], null) : [];
      if (!more) pd.kind = 'done';
      return rc;
    }

    function finalize(resp, context) {
      if (!resp) return resp;
      var isFollowDetail = (resp.intent === 'followup-detail' || resp.intent === 'followup-tel' || resp.intent === 'followup-stop');
      if (isFollowDetail) {
        resp.callReply = buildCallReply(resp);
      } else {
        var vr = buildVoiceReply(resp);
        resp.callReply = vr.text;
        resp.pendingDetail = (vr.rest.length || vr.kind === 'tel') ? { chunks: vr.rest || [], index: 0, kind: vr.kind, tel: vr.tel || '' } : null;
      }
      var ctx = context || {};
      var isFollow = String(resp.intent || '').indexOf('followup-') === 0;
      if (isFollow) {
        ctx.lastIntent = resp.intent;
      } else {
        var topic = resp.itemId || resp.topic || null;
        if (!topic && (resp.intent === 'taxi' || resp.intent === 'dialysis' || resp.intent === 'destination')) topic = resp.intent;
        if (topic) ctx.lastTopic = topic;
        if (resp.intent && resp.intent !== 'unknown' && resp.intent !== 'scope') ctx.lastIntent = resp.intent;
        if (resp.itemId) ctx.lastItemId = resp.itemId;
      }
      var t = resp.skipTel ? null : telOf(resp);
      if (t) { ctx.lastTel = t.tel; ctx.lastTelLabel = t.label || ''; }
      if (resp.place) ctx.lastPlace = resp.place;
      if (resp.title) ctx.lastTitle = resp.title;
      if (resp.intent !== 'followup-replay' && resp.callReply) ctx.lastSummary = resp.callReply;
      if (!isFollowDetail) {
        if (resp.pendingDetail) ctx.pendingDetail = resp.pendingDetail; else ctx.pendingDetail = null;
      }
      resp.context = {
        lastTopic: ctx.lastTopic || null,
        lastIntent: ctx.lastIntent || null,
        lastTel: ctx.lastTel || null,
        lastPlace: ctx.lastPlace || null,
        lastItemId: ctx.lastItemId || null,
        pendingDetail: ctx.pendingDetail ? ((ctx.pendingDetail.chunks || []).length - (ctx.pendingDetail.index || 0)) : 0
      };
      return resp;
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
        else if (c.text || c.label) chips.push({ label: c.label, kind: 'ask', text: c.text || c.label });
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

    /* v3.3.1: 호칭·인사 오인식 대응.
       '아라야/아리야/알라/하라/아라/여보세요/누구야'처럼 부르는 말만 있으면 callName 응답으로 반갑게 받고,
       '아리야 에너지바우처 마감 언제야?'처럼 호칭 뒤에 질문이 있으면 호칭만 걷어 내 원래 질문으로 이어 갑니다.
       ('안녕' 한 단어는 기존 help 첫 인사('안녕하세요, 콩케어 도우미 아라예요')를 그대로 유지합니다.) */
    var CALL_BASE = ['아라', '아리', '알라', '하라', '아나', '아롸'];
    var CALL_SELF = String(opts.assistantName || knowledge.name || '아라').replace(/\s+/g, '');
    if (CALL_SELF && CALL_BASE.indexOf(CALL_SELF) < 0) CALL_BASE.push(CALL_SELF);
    var GREET_TOKEN_RE = /^(여보세요|여보새요|여보새여|안녕|안녕하세요|안녕하십니까|안녕하세용|하이|헬로|헬로우|계세요|계신가요|누구야|누구세요|누구십니까|누구냐|누구임|누구신가요|거기|저기|있어요|있나요|듣고있어요|들려요|불러요|불렀어요|왔어요)$/;
    var ONLY_ANNYEONG_RE = /^(안녕|안녕하세요|안녕하십니까)$/;
    function isCallToken(tk) {
      for (var i = 0; i < CALL_BASE.length; i++) {
        var b = CALL_BASE[i];
        if (tk === b) return true;
        if (tk.indexOf(b) === 0 && /^(야|아|님|씨|양|요)$/.test(tk.slice(b.length))) return true;
      }
      return false;
    }
    function parseCallUtterance(text) {
      var s = norm(text).replace(/[?!.,~…·'"“”‘’()\[\]]/g, ' ').replace(/\s+/g, ' ').trim();
      if (!s) return { isCall: false, cleaned: '' };
      var tokens = s.split(' ');
      var callTok = [], nonCall = [];
      tokens.forEach(function (tk) { if (isCallToken(tk)) callTok.push(tk); else nonCall.push(tk); });
      var hasCall = callTok.length > 0;
      var greetOnly = nonCall.length > 0 && nonCall.every(function (tk) { return GREET_TOKEN_RE.test(tk); });
      var greetNeedsAnswer = nonCall.some(function (tk) { return GREET_TOKEN_RE.test(tk) && !ONLY_ANNYEONG_RE.test(tk); });
      if (greetOnly) {
        if (hasCall || greetNeedsAnswer) return { isCall: true, cleaned: '' };
        return { isCall: false, cleaned: '' };
      }
      /* v3.4: 문맥 이어 말하기의 '거기·저기'는 다른 내용이 붙으면 호칭이 아니라 지시어로 남깁니다. */
      var rest = nonCall.filter(function (tk) { return !GREET_TOKEN_RE.test(tk) || tk === '거기' || tk === '저기'; });
      if (!rest.length) {
        if (hasCall || greetNeedsAnswer) return { isCall: true, cleaned: '' };
        return { isCall: false, cleaned: '' };
      }
      if (hasCall || greetNeedsAnswer) return { isCall: false, cleaned: rest.join(' ') };
      return { isCall: false, cleaned: '' };
    }

    function ask(text, ctx) {
      var q = String(text == null ? '' : text).trim();
      var context = ctx || {};
      function finish(resp) { return finalize(resp, context); }
      if (!q) {
        return finish(globalResponse('help', 'help'));
      }
      var cq = norm(q);
      var compactQ = compact(q);

      // 1) 응급 가드레일 최우선
      var emKeys = (guard.emergency && guard.emergency.keywords) || [];
      for (var i = 0; i < emKeys.length; i++) {
        if (compactQ.indexOf(compact(emKeys[i])) >= 0 && compact(emKeys[i]).length >= 2) {
          return finish(emergencyResponse());
        }
      }

      // 2) 의료·진단·약·수치 가드레일
      //    단, 일반 식사/식이 정보 질문은 막지 않습니다(개인 수치·양 질문만 차단).
      for (var m = 0; m < medicalPatterns.length; m++) {
        if (medicalPatterns[m].re && medicalPatterns[m].re.test(cq)) {
          var mr = baseResponse('medical_guard', null);
          mr.title = '의료진에게 확인해 주세요';
          mr.warm = true;
          mr.paragraphs.push(medicalPatterns[m].reply);
          mr.note = knowledge.disclaimer || '';
          mr.chips = (medicalPatterns[m].chips || []).map(function (c) {
            if (c.tel) return chipTel(c.label, c.tel);
            return chipAction(c.label, c.action || 'contact');
          });
          return finish(mr);
        }
      }

      // 2.2) v3.5 짧은 되묻기 이어 말하기 — 직전 되묻기("더 자세히 들려드릴까요?"·"번호 바로 눌러 드릴까요?")에
      //      "응/그래" 하면 남은 본문을 다음 1~2문장으로 이어 말합니다.
      var contResp = affirmativeContinuation(q, context);
      if (contResp) return finish(contResp);

      // 2.3) v3.4.1 일상 인사·수다·티키타카 — 따뜻한 구어체 1~2문장 + 이어가는 질문으로 대화를 잇습니다.
      for (var st = 0; st < smalltalkPatterns.length; st++) {
        if (smalltalkPatterns[st] && smalltalkPatterns[st].test(cq)) return finish(smalltalkResponse(cq));
      }

      // 2.4) v3.3.1 호칭·인사 — '아라야·아리야·알라·여보세요·누구야'는 반갑게 받고, 호칭 뒤 질문은 호칭만 걷어 냅니다.
      var callParse = parseCallUtterance(q);
      if (callParse.isCall) return finish(globalResponse('callName', 'callName'));
      if (callParse.cleaned) {
        q = callParse.cleaned;
        cq = norm(q);
        compactQ = compact(q);
      }

      // 2.5) 로컬 AI 설명 — '로컬 AI가 뭐야?' (Scope Lock보다 먼저)
      var localAiPats = globalPatterns.localAi || [];
      for (var lai = 0; lai < localAiPats.length; lai++) {
        if (localAiPats[lai] && localAiPats[lai].test(cq)) return finish(globalResponse('localAi', 'localAi'));
      }

      // 2.6) Scope Lock — 콩케어 플러스(신장·투석·장애·기초 복지·복약·진료 요약) 바운더리 밖 질문은 정중히 안내
      if (scopeOutRe && scopeOutRe.test(cq) && !(scopeAllowRe && scopeAllowRe.test(cq))) {
        return finish(scopeResponse());
      }

      // 2.6) 가족에게 보내기 · AI 연결 — 반드시 큰 동의 창(consent)을 거칩니다.
      var famPats = globalPatterns.family || [];
      for (var fi = 0; fi < famPats.length; fi++) {
        if (famPats[fi] && famPats[fi].test(cq)) return finish(familyResponse(q));
      }
      var aiPats = globalPatterns.aiBridge || [];
      for (var ai = 0; ai < aiPats.length; ai++) {
        if (aiPats[ai] && aiPats[ai].test(cq)) return finish(aiBridgeResponse(q));
      }

      // 2.7) v3.2 목적지 명령 — '병원 가자·집에 가자·주민센터 가자·여수시청 가자·전남대병원 가자'
      var destPats = globalPatterns.destination || [];
      for (var di = 0; di < destPats.length; di++) {
        if (destPats[di] && destPats[di].test(cq)) {
          var dresp = destResponse(q);
          if (dresp) return finish(dresp);
        }
      }

      // 2.8) v3.2 콜택시·투석 패턴 전역 의도 (복지 항목 매칭보다 먼저)
      var v32Order = ['taxi', 'dialysis'];
      for (var vk = 0; vk < v32Order.length; vk++) {
        var vkey = v32Order[vk];
        var vpats = globalPatterns[vkey] || [];
        for (var vpi = 0; vpi < vpats.length; vpi++) {
          if (vpats[vpi] && vpats[vpi].test(cq)) return finish(globalResponse(vkey, vkey));
        }
      }

      // 3) 복지 항목 매칭
      var match = matchItem(q);
      var newItemId = match.score > 0 ? match.id : null;

      if (newItemId) {
        var intent = subIntentOf(q);
        return finish(itemResponse(newItemId, intent));
      }

      // 3.5) v3.4 직전 문맥 이어 말하기 — '거기 전화해 줘'·'방금 번호 뭐야?'·'그거 다시 말해 줘'·'거기 서류 뭐 필요해?'
      var fup = followUpResponse(q, context);
      if (fup) return finish(fup);

      // 4) 직전 문맥(같은 항목의 후속 질문) 처리
      if (context.lastItemId && itemMap[context.lastItemId] && hasSubIntent(q)) {
        return finish(itemResponse(context.lastItemId, subIntentOf(q)));
      }

      // 5) 전역 의도
      var order = ['calc', 'install', 'contact', 'help'];
      for (var gi = 0; gi < order.length; gi++) {
        var key = order[gi];
        var pats = globalPatterns[key] || [];
        for (var pi = 0; pi < pats.length; pi++) {
          if (pats[pi].test(cq)) {
            return finish(globalResponse(key, key));
          }
        }
      }

      // 6) 모르는 질문
      return finish(fallbackResponse());
    }

    function openForItem(itemId) {
      if (!itemMap[itemId]) return null;
      var r = itemResponse(itemId, 'summary');
      r.callReply = buildCallReply(r);
      return r;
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
    SHORT_MAX: SHORT_MAX,
    createEngine: createEngine,
    callReply: function (resp) { return buildCallReply(resp); },
    shortReply: function (resp) { return buildVoiceReply(resp); },
    firstSentences: firstSentences
  };
})(typeof window !== 'undefined' ? window : globalThis);
