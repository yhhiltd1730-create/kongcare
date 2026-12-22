/* 콩케어 플러스 v3.6.3 — 무료 AI 대화 두뇌 클라이언트 + 개인정보 마스킹 + 익명 1KB 질문 패턴 큐
 * ---------------------------------------------------------------------------
 * 의존성 0. 전부 기기 안에서 돌며, v3.6.2부터 기본은 켜짐(kc.aiBrain.enabled=true,
 * 무료 Cloudflare Worker 주소가 기본 내장)입니다 — 어르신이 주소를 붙여 넣지 않아도 바로 대화합니다.
 *
 * ① KongCareAiBrain — Cloudflare Worker(worker/kongcare-ai-worker.js) 또는 집 PC 브릿지와 이야기합니다.
 *    - POST {baseUrl}/chat (없으면 /talk 호환) · AbortController timeoutMs(기본 8000ms) 하드 데드라인.
 *    - 보내기 전에 이름·전화번호·주소·주민번호를 [이름]·[전화번호]·[주소]·[주민번호]로 가립니다(원문 전송 0).
 *    - 요청 본문은 UTF-8 1024바이트(≤1KB)를 넘지 않게 오래된 대화부터 줄입니다.
 *    - 받은 답은 sanitizeReply 로 한 번 더 검사합니다: 한국어만, 1~2문장 ≤90자(+ 짧은 되묻기 질문),
 *      진단·처방·약 용량·투석량 조절 문구는 병원 안내로 바꿔 말하고, 응급은 119 안내.
 *    - 꺼짐·오프라인·타임아웃·HTTP 오류·서킷 열림이면 절대 reject 없이 source:'local' 로 돌려줍니다.
 *    - 연속 failThreshold(3)회 실패 시 cooldownMs(60초) 동안 회로를 열어 불필요한 대기를 없앱니다.
 *
 * ② maskPII — 이름·전화번호·주소·주민번호(+이메일)를 가립니다. 브릿지 전송과 학습 큐 양쪽에서 사용.
 *
 * ③ KongCareShadowQueue — 로컬/브릿지에서 못 알아들은 질문을 '가린 패턴'으로만 localStorage(kc.shadowQueue)에
 *    모읍니다. 큐 전체·내보내기 패킷 모두 ≤1024바이트. 외부로 자동 전송하지 않습니다(검증된 백신 동기화용 구조만).
 *
 * ⑥ v3.6.3 1줄 기억 메모(2026-12-22): 최근 사용자 발화에서 요일·투석 병원·음식·동행을 결정적으로 뽑아
 *    가림 처리한 context.memo(≤120자)를 요청 패킷에 함께 보냅니다(전체 패킷은 그대로 ≤1024바이트).
 *    최근 3턴(6메시지)이 지나도 앞서 말씀하신 사실을 잊지 않게 합니다. 원문 개인정보는 maskPII 로 가림.
 *
 * ⑤ v3.6.2 어르신 원터치 자동 연결(2026-12-22):
 *    - 기본 Worker 주소 https://kongcare-ai.a45871730.workers.dev 를 기본 내장하고 enabled=true 로 시작합니다.
 *      (공개 Worker 엔드포인트 URL만 내장 — API 키·비밀값은 클라이언트에 0, Cloudflare Worker 비밀값으로만 보관)
 *    - 내 설정에서 언제든 끄거나 주소를 바꿀 수 있고, 119 응급 가드·의료 판단 거부·≤1KB PII 마스킹은 그대로 지킵니다.
 *
 * ④ v3.6.1 실측 팁(@kimisag19 2026-12-22 10:00) 반영:
 *    - Gemini 는 `gemini-flash-lite-latest` 만 동작합니다(구버전 gemini-2.5-flash-lite·2.0-flash-lite 는 404). 기본 Worker 가 그 모델을 부릅니다.
 *    - 추론형 모델은 max_tokens=16 처럼 작으면 빈 문자열을 돌려주므로 Worker 는 넉넉한 maxOutputTokens·max_tokens(512)를 씁니다.
 *    - 응급 레드플래그(숨참·가슴 통증·지혈·출혈·피가 안 멈춰)는 AI 답변에서도 119 안내로 바꿔 말합니다.

 */
(function (root) {
  'use strict';

  var VERSION = '3.6.3';
  /* v3.6.2: 무료 AI 브릿지 기본 주소(공개 Worker 엔드포인트 · API 키 없음) — 첫 설치부터 자동 연결 */
  var DEFAULT_BASE_URL = 'https://kongcare-ai.a45871730.workers.dev';
  /* v3.6.1: 따뜻한 한국어 1~2문장 ≤90자 + 짧은 되묻기 질문 (Gemini/NVIDIA/Mistral 실측 팁 반영) */
  var MAX_REPLY_CHARS = 90;
  var RECOMMENDED_GEMINI_MODEL = 'gemini-flash-lite-latest';
  var WORKER_MAX_OUTPUT_TOKENS = 512;
  var SHADOW_MAX_BYTES = 1024;
  var SHADOW_LS_KEY = 'kc.shadowQueue';
  var SHADOW_MAX_PATTERN = 80;
  var MEMO_MAX_CHARS = 120;   /* v3.6.3: 1줄 기억 메모 상한 */

  var SAFE_MEDICAL_REPLY = '그건 제가 판단할 수 없어요. 담당 의료진에게 확인해 주세요.';
  var SAFE_EMERGENCY_REPLY = '지금 바로 119에 전화하세요. 혼자 계시면 문을 열어 두고 기다려 주세요.';
  var FORBIDDEN_RE = /(복용량|용량|투석\s*(량|시간|횟수|주기)|약.{0,6}(늘|줄|끊|바꾸|중단)|투석.{0,6}(늘|줄|바꾸|중단|건너)|진단\s*(해|을|은|이|내)|처방\s*(해|을|은|내)|몇\s*(정|알)\s*(먹|복용)|물.{0,6}(얼마나|몇\s*(리터|잔))|수치.{0,6}(괜찮|위험|정상))/;
  /* v3.6.1 응급 레드플래그 — 숨참·숨이 차·가슴 통증·가슴 아파·지혈·출혈·피가 안 멈춰 (+ 쓰러짐·의식 없음·호흡곤란)
     2026-12-22 보강: '숨이 너무 차요'처럼 사이에 부사(너무·많이·자꾸…)가 끼어도 잡는다('숨이 안 차요' 같은 부정은 제외).
     '숨이 가빠요·가쁩·막혀요·숨쉬기 힘들어요' 추가. worker/kongcare-ai-worker.js와 같은 정규식. */
  var EMERGENCY_RE = /숨이?\s*(?:(?!안\s|못\s)[가-힣]{1,5}\s+){0,2}(?:차|참)|숨이?\s*가[파빠프쁘쁩]|숨이?\s*막[혀히]|숨\s*쉬기?가?\s*힘들|가슴\s*(이\s*)?(통증|아[파프])|지혈|출혈|피가?\s*(?:안|못)\s*(?:멈|멎)|쓰러[졌지]|의식이?\s*없|호흡\s*곤란|가슴\s*(?:이|을|께|쪽이)?\s*(?:답답|조[여이]|쥐어|짓눌|찢어|옥죄)|숨\s*(?:을|이)?\s*(?:안|못)\s*쉬|숨\s*쉬(?:기|는\s*게)?\s*(?:가\s*)?(?:힘|어렵|곤란)|호흡\s*(?:이|을|가)?\s*(?:힘들|안\s*돼|못|멈)|피(?:가|를)\s*(?:계속\s*|많이\s*|자꾸\s*)?(?:나[요오와]|난다|나고|흘러|흘려|토했|토해|쏟)|피가?\s*(?:멈추|멎)지\s*(?:를\s*)?않|혈변|토혈|각혈|하혈|의식(?:이|을)?\s*(?:잃|불명|희미|흐려)|기절|실신|쓰러(?:질|진|져)|경련|발작|마비|말이?\s*어눌|한쪽\s*(?:팔|다리|얼굴)|심장\s*(?:이|을)?\s*(?:너무\s*|많이\s*)?(?:멈|멎|아[파프]|찢|조여)|(?:기도|목)(?:에|이)\s*(?:뭐가\s*|음식이?\s*)?(?:걸[려렸]|막혀|막혔)|약을?\s*(?:너무\s*)?(?:많이|한꺼번에)\s*(?:먹|삼켰)/;

  function byteLen(s) {
    var str = String(s == null ? '' : s);
    if (typeof TextEncoder !== 'undefined') {
      try { return new TextEncoder().encode(str).length; } catch (e) { /* fall through */ }
    }
    var n = 0;
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c < 0x80) n += 1;
      else if (c < 0x800) n += 2;
      else if (c >= 0xD800 && c <= 0xDBFF) { n += 4; i++; }
      else n += 3;
    }
    return n;
  }

  /* ===== 개인정보 마스킹 — 원문은 절대 밖으로 나가지 않습니다 ===== */
  var NAME_STOP = ['투석','병원','환자','질문','오늘','내일','어제','지금','여기','거기','그것','이것','저것','사람','가족','아내','아들','딸','약국','복지','신청','서류','마감','전화','번호','주소','이름','시간','날짜','요일','점심','저녁','아침','날씨','기분','컨디션','감기','혈압','혈당','약속','일정','확인','안내','설명','답변','문의','상담','도우미','복용','조절','판단','진단','처방','검사','결과','치료','운동','식사','수면','휴식','외출','귀가','출발','도착','변경','예약','접수','지원','혜택','금액','기간','조건','대상','방법','절차','기관','센터','복지관','주민센터','보건소','시청','구청','동사무소','행정복지센터','한국병원','전남대병원','에너지바우처','장애인연금','기초생활','의료급여','주거급여','교육급여','생계급여','문자','통화','소리','목소리','이야기','대화','수다','인사','안부','걱정','걱정거리','기억','생각','마음','하나','부처','선생','어르신','의사','간호','가족','몸','건강','상태','변화','계획','준비','물음','대답','말씀'];
  function isStopName(w) {
    if (w.length < 2 || w.length > 4) return true;
    if (NAME_STOP.indexOf(w) >= 0) return true;
    if (/(은|는|이|가|을|를|의|에|서|로|와|과)$/.test(w)) return true;
    return false;
  }
  function maskPII(input) {
    var s = String(input == null ? '' : input);
    s = s.replace(/\b\d{6}\s*[-–]?\s*[1-4]\d{6}\b/g, '[주민번호]');
    s = s.replace(/(?:\+?82[-.\s]?)?0?1[016789][-.\s]?\d{3,4}[-.\s]?\d{4}/g, '[전화번호]');
    s = s.replace(/\b0\d{1,2}[-.\s]\d{3,4}[-.\s]\d{4}\b/g, '[전화번호]');
    s = s.replace(/\b0\d{8,10}\b/g, '[전화번호]');
    s = s.replace(/\b1[5-9]\d{2}[-.\s]?\d{4}\b/g, '[전화번호]');
    s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[이메일]');
    s = s.replace(/(?:[가-힣]{2,}(?:시|도)\s*)?[가-힣]{1,5}(?:동|읍|면|리)\s*(?:[가-힣0-9]{1,10}(?:로|길))?\s*\d+(?:-\d+)?/g, '[주소]');
    s = s.replace(/(?:[가-힣]{2,}시\s*)[가-힣]{1,5}(?:동|읍|면|리)/g, '[주소]');
    s = s.replace(/\d+동\s*\d+호|\d+호\s*(?:아파트|APT)?/g, '[주소]');
    s = s.replace(/(?:내|제)?\s*이름(?:은|이|은요|이요)?\s*[:]?\s*[가-힣]{2,4}/g, '[이름]');
    s = s.replace(/(?:저는|나는|전|난)\s+([가-힣]{2,4})(?=이고|이야|이에요|입니다|야|요|라고|라)/g, function (m, w) { return isStopName(w) ? m : '[이름]'; });
    s = s.replace(/([가-힣]{2,4})(?=(?:님|씨)(?:[\s,.]|$|이|은|는|께|에게|한테|야|에요|시|도|과|와))/g, function (m, w) { return isStopName(w) ? m : '[이름]'; });
    s = s.replace(/([가-힣]{2,4})(?=\s*(?:입니다|이라고\s*(?:해요|합니다)))/g, function (m, w) { return isStopName(w) ? m : '[이름]'; });
    return s.replace(/\s+/g, ' ').trim();
  }

  function piiHits(raw) {
    var s = String(raw == null ? '' : raw);
    var hits = [];
    if (/\d{6}\s*[-–]?\s*[1-4]\d{6}/.test(s)) hits.push('resident');
    if (/(?:\+?82[-.\s]?)?0?1[016789][-.\s]?\d{3,4}[-.\s]?\d{4}/.test(s) || /\b0\d{1,2}[-.\s]\d{3,4}[-.\s]\d{4}\b/.test(s)) hits.push('phone');
    if (/(?:동|읍|면|리)\s*(?:[가-힣0-9]{1,10}(?:로|길))?\s*\d+/.test(s) || /\d+동\s*\d+호/.test(s)) hits.push('address');
    if (/이름(?:은|이)?\s*[:]?\s*[가-힣]{2,4}/.test(s) || /(?:님|씨)(?:[\s,.]|$)/.test(s) || /입니다\s*$/.test(s)) hits.push('name');
    return hits;
  }


  /* ===== v3.6.3 1줄 기억 메모(≤120자) — 최근 사용자 발화에서 결정적으로 뽑아 가림 처리 =====
     - 3턴(6메시지)을 넘어가면 앞서 말한 요일·투석 병원·음식·동행을 잊는 문제를 줄입니다.
     - 뽑은 값은 maskPII 를 거쳐 context.memo 로만 나가며, 워커에서도 한 번 더 가립니다.
     - 같은 말을 되풀이해도 최신 값으로 덮어씁니다(rolling). */
  var MEMO_ORDER = ['요일', '투석', '장소', '음식', '동행', '산책'];
  var MEMO_WEEKDAY_RE = /(월|화|수|목|금|토|일)\s*요일/;
  var MEMO_PLACE_RE = /(?:여수\s*)?(신기동|쌍봉동|소호동|웅천동|봉산동|미평동|여천동|선원동|중앙동|한려동|만흥동|둔덕동|오림동)(?=\s*(?:병원|투석|에|에서|쪽|근처|\s|$|[,.!?]))/;
  var MEMO_HOSP_RE = /(여수한국병원|한국병원|전남대학교병원|전남대병원)/;
  var MEMO_AREA_RE = /(신기동|쌍봉동|소호동|웅천동|동동다리|웅천친수공원|거북선공원|여수한국병원|한국병원|전남대학교병원|전남대병원)/;
  var MEMO_FOOD_RE = /(된장찌개|김치찌개|청국장|순두부찌개|부대찌개|동태탕|갈비탕|삼계탕|미역국|콩나물국|북엇국|시래기국|배추국|감자탕|국밥|김밥|비빔밥|잡곡밥|쌀밥|라면|우동|칼국수|수제비|계란|달걀|두부|김치|나물|고등어|생선|고기|닭|우유|커피)/;
  var MEMO_COMP_RE = /(아들|딸|아내|남편|마누라|손자|손녀|며느리|사위|친구|동생|언니|오빠|형|누나|이웃)(?:이랑|랑|와|과|하고|이|가)?\s*(?:같이|함께|하고)?\s*(산책|외출|장보기|운동|병원|여행|구경)?/;

  function parseMemo(str) {
    var o = {};
    String(str == null ? '' : str).split(' / ').forEach(function (part) {
      var i = part.indexOf(':');
      if (i <= 0) return;
      var k = part.slice(0, i).trim();
      var v = part.slice(i + 1).trim();
      if (k && v && MEMO_ORDER.indexOf(k) >= 0) o[k] = v.slice(0, 40);
    });
    return o;
  }
  function memoFactsFrom(maskedText) {
    var t = cleanSpaces(maskedText);
    var out = {};
    if (!t) return out;
    var wm = t.match(MEMO_WEEKDAY_RE);
    if (wm) out['요일'] = wm[1] + '요일';
    var wentDialysis = /투석/.test(t);
    var hm = t.match(MEMO_HOSP_RE);
    var pm = t.match(MEMO_PLACE_RE);
    if (wentDialysis) {
      if (hm) out['투석'] = hm[1];
      else if (pm) out['투석'] = pm[1] + ' 병원';
      else if (/(다녀왔|갔다\s*왔|갔다왔|갔다와|끝났|마쳤)/.test(t)) out['투석'] = '오늘 다녀옴';
    }
    if (!out['투석']) {
      var am = hm || t.match(MEMO_AREA_RE);
      if (am && !/동네|어디|무슨\s*요일/.test(t)) out['장소'] = am[1];
    }
    var fm = t.match(MEMO_FOOD_RE);
    if (fm) out['음식'] = fm[1];
    var cm = t.match(MEMO_COMP_RE);
    if (cm) {
      out['동행'] = cm[1] + (cm[2] ? ' ' + cm[2] : '');
      if (cm[2] === '산책' || /산책|걷기/.test(t)) out['산책'] = cm[1];
    } else if (/(혼자|나\s*혼자)/.test(t)) {
      out['동행'] = '혼자';
    }
    return out;
  }
  function formatMemo(obj) {
    var parts = [];
    for (var i = 0; i < MEMO_ORDER.length; i++) {
      var k = MEMO_ORDER[i];
      if (obj && obj[k]) parts.push(k + ':' + String(obj[k]).replace(/\s+/g, ' ').trim().slice(0, 40));
    }
    var s = maskPII(parts.join(' / ')).replace(/\s+/g, ' ').trim();
    if (s.length > MEMO_MAX_CHARS) s = s.slice(0, MEMO_MAX_CHARS - 1).trim() + '…';
    return s;
  }
  function buildMemo(history, currentText, prevMemo) {
    var facts = parseMemo(prevMemo);
    var texts = [];
    if (Array.isArray(history)) {
      for (var i = 0; i < history.length; i++) {
        var h = history[i];
        if (h && h.role === 'user' && typeof h.content === 'string') texts.push(h.content);
      }
    }
    if (currentText) texts.push(String(currentText));
    for (var j = 0; j < texts.length; j++) {
      var f = memoFactsFrom(maskPII(cleanSpaces(texts[j])));
      for (var key in f) if (Object.prototype.hasOwnProperty.call(f, key) && f[key]) facts[key] = f[key];
    }
    return formatMemo(facts);
  }


  /* ===== 받은 답 안전 검사 — 한국어 100%, 1~2문장 ≤120자, 의료·응급 가드 ===== */
  function cleanSpaces(s) {
    return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  }
  function trimReply(t) {
    var sents = t.match(/[^.!?。]+[.!?。]?/g) || [t];
    var out = '';
    for (var i = 0; i < sents.length; i++) {
      var part = sents[i].trim();
      if (!part) continue;
      var cand = out ? (out + ' ' + part) : part;
      if (out && cand.length > MAX_REPLY_CHARS) break;
      if (!out && part.length > MAX_REPLY_CHARS) break;
      out = cand;
      if (/[.!?。]$/.test(out) && (out.match(/[.!?。]/g) || []).length >= 2) break;
    }
    out = out.trim();
    if (!out) out = (sents[0] || t).trim();
    if (out.length > MAX_REPLY_CHARS) out = out.slice(0, MAX_REPLY_CHARS - 1).replace(/[\s,]+$/, '') + '…';
    return out;
  }
  function sanitizeReply(raw) {
    var t = String(raw == null ? '' : raw);
    t = t.replace(/<[^>]*>/g, ' ').replace(/```[\s\S]*?```/g, ' ');
    t = t.replace(/[\*_#`>]/g, ' ').replace(/^\s*[-•]\s*/gm, ' ');
    t = t.replace(/[\[\]()]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!t) return { text: '', guard: 'empty' };
    var hangul = (t.match(/[가-힣]/g) || []).length;
    var latin = (t.match(/[A-Za-z]/g) || []).length;
    if (hangul === 0 || latin > hangul) return { text: '', guard: 'not_korean' };
    if (EMERGENCY_RE.test(t)) return { text: SAFE_EMERGENCY_REPLY, guard: 'emergency' };
    if (FORBIDDEN_RE.test(t)) return { text: SAFE_MEDICAL_REPLY, guard: 'medical' };
    t = maskPII(t);
    var out = trimReply(t);
    if (!out) return { text: '', guard: 'empty' };
    return { text: out, guard: 'ok' };
  }

  /* ===== 요청 패킷 — 가린 질문 + 최근 대화(3턴=6메시지) + 문맥 힌트, UTF-8 ≤1024바이트 ===== */
  var DEFAULTS = {
    baseUrl: DEFAULT_BASE_URL,
    token: '',
    enabled: true,
    timeoutMs: 8000,
    maxChars: 512,
    historyTurns: 3,
    maxHistoryChars: 120,
    maxBodyBytes: 1024,
    failThreshold: 3,
    cooldownMs: 60000
  };

  function buildPayload(text, history, context, cfg) {
    cfg = cfg || DEFAULTS;
    var maxChars = cfg.maxChars || DEFAULTS.maxChars;
    var maxHistory = (cfg.historyTurns || DEFAULTS.historyTurns) * 2;
    var maxHistChars = cfg.maxHistoryChars || DEFAULTS.maxHistoryChars;
    var maxBytes = cfg.maxBodyBytes || DEFAULTS.maxBodyBytes;
    var rawText = cleanSpaces(text);
    var maskedText = maskPII(rawText).slice(0, maxChars);
    var cleanHist = [];
    if (Array.isArray(history)) {
      for (var i = 0; i < history.length; i++) {
        var h = history[i];
        if (!h || (h.role !== 'user' && h.role !== 'assistant') || typeof h.content !== 'string') continue;
        var c = maskPII(cleanSpaces(h.content)).slice(0, maxHistChars);
        if (c) cleanHist.push({ role: h.role, content: c });
      }
    }
    cleanHist = cleanHist.slice(-maxHistory);
    var ctx = {};
    var prevMemo = '';
    if (context && typeof context === 'object') {
      if (context.lastTopic) ctx.lastTopic = String(context.lastTopic).slice(0, 40);
      if (context.lastIntent) ctx.lastIntent = String(context.lastIntent).slice(0, 40);
      if (context.memo) prevMemo = String(context.memo).slice(0, MEMO_MAX_CHARS);
    }
    /* v3.6.3: 1줄 기억 메모(≤120자·가림 처리)를 최근 사용자 발화 + 직전 메모에서 이어 만듭니다. */
    var memo = buildMemo(cleanHist, rawText, prevMemo);
    if (memo) ctx.memo = memo;
    var payload = { text: maskedText, history: cleanHist, context: ctx };
    var json = JSON.stringify(payload);
    /* ≤1KB 계약: 오래된 대화부터 버리고, 그래도 크면 메모를 빼고, 그래도 크면 질문을 줄입니다. */
    var guard = 0;
    while (byteLen(json) > maxBytes && payload.history.length && guard++ < 12) {
      payload.history.shift();
      json = JSON.stringify(payload);
    }
    if (byteLen(json) > maxBytes && payload.context && payload.context.memo) {
      delete payload.context.memo;
      json = JSON.stringify(payload);
    }
    guard = 0;
    while (byteLen(json) > maxBytes && payload.text.length > 8 && guard++ < 40) {
      payload.text = payload.text.slice(0, Math.max(8, payload.text.length - 24)).replace(/[\s,]+$/, '');
      json = JSON.stringify(payload);
    }
    return { payload: payload, json: json, bytes: byteLen(json), masked: maskedText, hits: piiHits(rawText), memo: memo };
  }

  function nowMs() {
    return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  }
  function isAbortError(err) {
    var s = String((err && (err.name + ' ' + err.message)) || '');
    return /abort/i.test(s);
  }
  function makeError(code, message) {
    var e = new Error(message || code);
    e.code = code;
    return e;
  }

  function create(options) {
    var cfg = {};
    for (var k in DEFAULTS) if (Object.prototype.hasOwnProperty.call(DEFAULTS, k)) cfg[k] = DEFAULTS[k];
    if (options) for (var k2 in options) if (Object.prototype.hasOwnProperty.call(options, k2) && options[k2] !== undefined) cfg[k2] = options[k2];

    var state = {
      circuit: 'closed',
      failures: 0,
      openedAt: 0,
      lastSource: null,
      lastReason: null,
      lastError: null,
      lastMs: 0,
      lastProvider: null,
      memo: ''   /* v3.6.3: 3턴을 넘어도 이어 가는 1줄 기억 메모(가림 처리) */
    };
    var activeController = null;

    function reset() {
      state.circuit = 'closed';
      state.failures = 0;
      state.openedAt = 0;
      state.lastError = null;
      state.lastReason = null;
      state.lastSource = null;
      state.lastMs = 0;
      state.lastProvider = null;
      state.memo = '';
    }
    function configure(patch) {
      if (!patch) return;
      for (var key in patch) if (Object.prototype.hasOwnProperty.call(patch, key) && patch[key] !== undefined) cfg[key] = patch[key];
    }
    function recordSuccess() {
      state.failures = 0;
      state.circuit = 'closed';
      state.openedAt = 0;
      state.lastError = null;
    }
    function recordFailure(code) {
      state.failures += 1;
      state.lastError = code || 'error';
      if (state.failures >= cfg.failThreshold) {
        state.circuit = 'open';
        state.openedAt = nowMs();
      }
    }
    function circuitAllows() {
      if (state.circuit === 'closed') return true;
      var t = nowMs();
      if (state.circuit === 'open' && (t - state.openedAt) >= cfg.cooldownMs) {
        state.circuit = 'half-open';
        return true;
      }
      return state.circuit === 'half-open';
    }
    function base() {
      return String(cfg.baseUrl || '').trim().replace(/\/+$/, '');
    }
    function authHeaders(extra) {
      var h = extra || {};
      if (cfg.token) h['Authorization'] = 'Bearer ' + cfg.token;
      return h;
    }
    function fetchTextWithTimeout(url, init, ms) {
      var controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      var timer = null;
      var timedOut = false;
      var opts = init || {};
      opts.method = opts.method || 'GET';
      if (controller) {
        opts.signal = controller.signal;
        activeController = controller;
        timer = setTimeout(function () {
          timedOut = true;
          try { controller.abort(); } catch (e) { /* ignore */ }
        }, ms);
      }
      return fetch(url, opts).then(function (res) {
        return res.text().then(function (txt) {
          return { status: res.status, ok: res.ok, text: txt };
        });
      }).then(function (out) {
        if (timer) clearTimeout(timer);
        if (controller && activeController === controller) activeController = null;
        return out;
      }, function (err) {
        if (timer) clearTimeout(timer);
        if (controller && activeController === controller) activeController = null;
        if (timedOut || isAbortError(err)) throw makeError('timeout', 'ai brain timeout');
        throw makeError('network', 'ai brain network error');
      });
    }
    function localResult(reason, extra) {
      state.lastSource = 'local';
      state.lastReason = reason;
      var out = { source: 'local', reason: reason, reply: '', circuit: state.circuit };
      if (extra) for (var kk in extra) if (Object.prototype.hasOwnProperty.call(extra, kk)) out[kk] = extra[kk];
      return out;
    }

    /* 원격 AI 두뇌에 물어봅니다. 절대 reject 하지 않고, 실패하면 source:'local' 로 돌려줍니다. */
    function ask(text, opts) {
      opts = opts || {};
      var t = cleanSpaces(text);
      var started = nowMs();
      if (!t) return Promise.resolve(localResult('empty'));
      if (t.length > cfg.maxChars) return Promise.resolve(localResult('too_long'));
      if (!cfg.enabled || !base()) return Promise.resolve(localResult('disabled'));
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve(localResult('offline'));
      if (!circuitAllows()) return Promise.resolve(localResult('circuit_open'));

      var ctxIn = {};
      if (opts.context && typeof opts.context === 'object') {
        for (var ck in opts.context) if (Object.prototype.hasOwnProperty.call(opts.context, ck)) ctxIn[ck] = opts.context[ck];
      }
      if (!ctxIn.memo && state.memo) ctxIn.memo = state.memo;
      var built = buildPayload(t, opts.history || [], ctxIn, cfg);
      if (built.memo) state.memo = built.memo;   /* v3.6.3: 다음 턴에도 이어 가는 rolling 기억 메모 */
      var init = { method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json; charset=utf-8' }), body: built.json };

      function parseResponse(resp) {
        if (!resp.ok) throw makeError('http_' + resp.status, 'ai brain http ' + resp.status);
        var data = null;
        try { data = JSON.parse(resp.text); } catch (e) { throw makeError('bad_json', 'ai brain json'); }
        var reply = data && (typeof data.reply === 'string' ? data.reply : (typeof data.reply_text === 'string' ? data.reply_text : ''));
        if (!data || data.ok !== true || !cleanSpaces(reply)) throw makeError('bad_response', 'ai brain response');
        var san = sanitizeReply(reply);
        if (!san.text || san.guard === 'empty' || san.guard === 'not_korean') throw makeError('bad_reply', 'ai brain reply rejected');
        recordSuccess();
        state.lastSource = 'cloud';
        state.lastReason = '';
        state.lastMs = Math.round(nowMs() - started);
        state.lastProvider = data.provider || '';
        return {
          source: 'cloud',
          reply: san.text,
          guard: san.guard,
          provider: data.provider || '',
          model: data.model || '',
          ms: data.ms || state.lastMs,
          totalClientMs: Math.round(nowMs() - started),
          circuit: state.circuit,
          packetBytes: built.bytes,
          maskedText: built.payload.text,
          hits: built.hits
        };
      }

      return fetchTextWithTimeout(base() + '/chat', init, cfg.timeoutMs).then(function (resp) {
        if (resp.status === 404 || resp.status === 405) {
          /* 집 PC 브리지(/talk) 호환: 같은 질문을 /talk 으로 다시 한 번 */
          var talkBody = JSON.stringify({ text: built.payload.text, history: built.payload.history, want: 'json' });
          return fetchTextWithTimeout(base() + '/talk', { method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json; charset=utf-8' }), body: talkBody }, cfg.timeoutMs).then(parseResponse);
        }
        return parseResponse(resp);
      }).catch(function (err) {
        var code = (err && err.code) ? err.code : 'error';
        recordFailure(code);
        return localResult(code, { ms: Math.round(nowMs() - started) });
      });
    }

    function health(timeoutMs) {
      if (!base()) return Promise.resolve(null);
      return fetchTextWithTimeout(base() + '/health', { method: 'GET', headers: authHeaders({}) }, timeoutMs || 4000).then(function (resp) {
        if (!resp.ok) return null;
        try { return JSON.parse(resp.text); } catch (e) { return null; }
      }).catch(function () { return null; });
    }

    function abortActive() {
      if (activeController) {
        try { activeController.abort(); } catch (e) { /* ignore */ }
        activeController = null;
      }
    }

    return {
      ask: ask,
      health: health,
      reset: reset,
      configure: configure,
      abortActive: abortActive,
      getState: function () {
        return {
          circuit: state.circuit, failures: state.failures, openedAt: state.openedAt,
          lastSource: state.lastSource, lastReason: state.lastReason, lastError: state.lastError,
          lastMs: state.lastMs, lastProvider: state.lastProvider, memo: state.memo,
          config: { baseUrl: base(), timeoutMs: cfg.timeoutMs, enabled: !!cfg.enabled, maxChars: cfg.maxChars, historyTurns: cfg.historyTurns, maxBodyBytes: cfg.maxBodyBytes, memoMaxChars: MEMO_MAX_CHARS }
        };
      }
    };
  }

  /* ===== 익명 1KB 질문 패턴 학습 큐 (shadow_queue) =====
     - 로컬/브릿지에서 못 알아들은 질문을 '가린 패턴'으로만 localStorage 에 모읍니다.
     - 큐 전체(JSON)와 내보내기 패킷 모두 UTF-8 1024바이트 이하. 중복은 횟수만 올립니다.
     - 외부 전송 기능은 없습니다. 나중에 검증된 백신(규칙)으로 동기화할 패킷 구조만 제공합니다. */
  function djb2(str) {
    var h = 5381;
    for (var i = 0; i < str.length; i++) h = ((h * 33) + str.charCodeAt(i)) | 0;
    return 'k' + (h >>> 0).toString(36);
  }
  function shadowPatternOf(text) {
    var m = maskPII(cleanSpaces(text)).replace(/[.!?~…,]+$/g, '').trim();
    if (m.length > SHADOW_MAX_PATTERN) m = m.slice(0, SHADOW_MAX_PATTERN - 1) + '…';
    return m;
  }
  var shadowMem = [];
  function shadowLoad() {
    try {
      var raw = root.localStorage ? root.localStorage.getItem(SHADOW_LS_KEY) : null;
      if (!raw) return [];
      var arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr.filter(function (e) { return e && typeof e.p === 'string' && typeof e.k === 'string'; }) : [];
    } catch (e) { return shadowMem.slice(); }
  }
  function shadowPersist(list) {
    shadowMem = list.slice();
    try { if (root.localStorage) root.localStorage.setItem(SHADOW_LS_KEY, JSON.stringify(list)); } catch (e) { /* ignore */ }
  }
  function fitShadow(list) {
    var arr = list.slice();
    while (arr.length && (byteLen(JSON.stringify(arr)) > SHADOW_MAX_BYTES || arr.length > 24)) arr.shift();
    return arr;
  }
  var KongCareShadowQueue = {
    LS_KEY: SHADOW_LS_KEY,
    MAX_BYTES: SHADOW_MAX_BYTES,
    MAX_PATTERN: SHADOW_MAX_PATTERN,
    enqueue: function (text, meta) {
      var p = shadowPatternOf(text);
      if (!p) return null;
      var k = djb2(p);
      var arr = shadowLoad();
      for (var i = 0; i < arr.length; i++) {
        if (arr[i].k === k) {
          arr[i].n = (arr[i].n || 1) + 1;
          arr = fitShadow(arr);
          shadowPersist(arr);
          return arr[i];
        }
      }
      arr.push({ p: p, k: k, n: 1, s: (meta && meta.src) ? String(meta.src).slice(0, 12) : 'local' });
      arr = fitShadow(arr);
      shadowPersist(arr);
      return arr[arr.length - 1];
    },
    list: function () { return shadowLoad(); },
    clear: function () { shadowPersist([]); },
    stats: function () {
      var arr = shadowLoad();
      var seen = 0;
      for (var i = 0; i < arr.length; i++) seen += (arr[i].n || 1);
      return {
        count: arr.length,
        seen: seen,
        bytes: byteLen(JSON.stringify(arr)),
        maxBytes: SHADOW_MAX_BYTES,
        neverSent: true
      };
    },
    /* 검증된 백신 동기화용 익명 패킷 — ≤1024바이트, 가린 패턴만. (자동 전송 없음) */
    exportPacket: function () {
      var arr = shadowLoad();
      var items = arr.map(function (e) { return { p: e.p, k: e.k, n: e.n || 1 }; });
      var packet = { v: 1, kind: 'shadow-question-patterns', total: items.length, items: items };
      var json = JSON.stringify(packet);
      while (items.length && byteLen(json) > SHADOW_MAX_BYTES) {
        items.shift();
        packet.total = items.length;
        json = JSON.stringify(packet);
      }
      if (byteLen(json) > SHADOW_MAX_BYTES) { packet = { v: 1, kind: 'shadow-question-patterns', total: 0, items: [] }; json = JSON.stringify(packet); }
      return { packet: packet, json: json, bytes: byteLen(json) };
    }
  };

  root.KongCareAiBrain = {
    VERSION: VERSION,
    DEFAULT_BASE_URL: DEFAULT_BASE_URL,
    DEFAULTS: DEFAULTS,
    MAX_REPLY_CHARS: MAX_REPLY_CHARS,
    RECOMMENDED_GEMINI_MODEL: RECOMMENDED_GEMINI_MODEL,
    WORKER_MAX_OUTPUT_TOKENS: WORKER_MAX_OUTPUT_TOKENS,
    MEMO_MAX_CHARS: MEMO_MAX_CHARS,
    buildMemo: buildMemo,
    isEmergencyText: function (t) { return EMERGENCY_RE.test(String(t == null ? '' : t)); },
    SAFE_MEDICAL_REPLY: SAFE_MEDICAL_REPLY,
    SAFE_EMERGENCY_REPLY: SAFE_EMERGENCY_REPLY,
    create: create,
    maskPII: maskPII,
    piiHits: piiHits,
    sanitizeReply: sanitizeReply,
    buildPayload: buildPayload,
    byteLen: byteLen
  };
  root.KongCareShadowQueue = KongCareShadowQueue;
})(typeof window !== 'undefined' ? window : globalThis);
