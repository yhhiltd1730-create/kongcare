/* 콩케어 플러스 v3.6.3 — 무료 AI 대화 두뇌 브릿지 (Cloudflare Worker 1파일 · 배포 즉시 사용)
 * ---------------------------------------------------------------------------
 * 목적: 폰 안 로컬 규칙(js/ara.js)이 못 받아치는 일상 수다·흐린 말·투석 전후 컨디션을
 *       Gemini / NVIDIA NIM / Mistral 무료 한도로 따뜻한 한국어 1~2문장(≤90자 + 짧은 되묻기)로 받아친다.
 *  - v3.6.1 실측 팁(@kimisag19 2026-12-22 10:00):
 *       · Gemini 모델은 `gemini-flash-lite-latest` — 구버전(2.5-flash-lite·2.0-flash-lite)은 404.
 *       · 추론형 모델은 max_tokens 가 작으면(16 등) 빈 답을 돌려주므로 maxOutputTokens/max_tokens 를 512 로 넉넉히.
 *       · 응급 레드플래그(숨참·숨이 차·가슴 통증·가슴 아파·지혈·출혈·피가 안 멈춰)는 119 안내로 즉시 전환.
 *
 * 안전·비용 원칙:
 *  - 유료 API $0: 무료 티어 키(GEMINI_API_KEY · NVIDIA_API_KEY · MISTRAL_API_KEY)만 사용.
 *  - 개인정보 외부 전송 0: 클라이언트가 이미 가린 질문([이름]·[전화번호]·[주소]·[주민번호])만 받고,
 *    워커에서도 한 번 더 마스킹한다. 받은 내용을 저장·로깅하지 않는다(stateless).
 *  - 의료 가드레일: 진단·처방·약 용량·투석량/시간/횟수 조절·수치 판정은 답하지 않고 병원 안내로 바꾼다.
 *  - 응급 증상은 119 안내. 모르는 사실은 지어내지 않도록 시스템 프롬프트로 제한.
 *  - 요청 크기 ≤ 1KB(1024바이트, UTF-8) · 질문 512자 · 대화 3턴(6메시지)만 받는다.
 *  - IP당 분당 요청 제한(기본 30회) · BRIDGE_TOKEN 을 설정하면 Authorization: Bearer 토큰 필수.
 *
 * 배포 (무료):
 *   npm i -g wrangler
 *   wrangler deploy worker/kongcare-ai-worker.js --name kongcare-ai --compatibility-date 2026-12-01
 *   wrangler secret put GEMINI_API_KEY      (무료: https://aistudio.google.com/apikey)
 *   wrangler secret put NVIDIA_API_KEY      (무료: https://build.nvidia.com — 선택)
 *   wrangler secret put MISTRAL_API_KEY     (무료: https://console.mistral.ai — 선택)
 *   wrangler secret put BRIDGE_TOKEN        (선택: 앱 설정의 '브리지 토큰'과 같은 값)
 * v3.6.2부터 콩케어 앱은 이 Worker 주소(https://kongcare-ai.a45871730.workers.dev)를 기본 내장해
 * 첫 설치부터 자동 연결됩니다. 내 설정 → 아라 무료 AI 대화 두뇌에서 주소를 바꾸거나 끌 수 있어요.
 *
 * v3.6.3 (20턴 실측 수리):
 *  - 제공자별 AbortController 타임아웃 GEMINI_TIMEOUT_MS/NVIDIA_TIMEOUT_MS = 3800ms —
 *    느린 Gemini 는 3.8초에 바로 끊고 무료 NVIDIA 로 즉시 폴백(10~14초 멈춤 0).
 *  - cleanSpacing(): Gemini Flash Lite 가 자주 쪼개는 한국어 띄어쓰기(반 가워요→반가워요,
 *    손 이→손이, 덕 분에→덕분에, 괜찮으신가 요→괜찮으신가요, 드 시고→드시고)를 cleanReply 안에서 정리.
 *  - context.memo(≤120자, 1줄 기억 메모): 어르신이 앞서 말씀한 요일·투석 병원·음식·동행을
 *    마스킹해 시스템 힌트에 함께 넣어 3턴이 지나도 기억한다.
 *
 * 프로토콜:
 *   GET  /health -> { ok, name, version, providers:[...], maxChars, masked }
 *   POST /chat   <- { text, history:[{role,content}], context:{lastTopic,lastIntent} }
 *                -> { ok:true, reply, provider, model, ms, safety:'ok'|'guard' }
 */

const WORKER_VERSION = '3.6.3';
const MAX_BODY_BYTES = 1024;      // 클라이언트와 같은 ≤1KB 마스킹 패킷 계약
const MAX_TEXT_CHARS = 512;
const MAX_REPLY_CHARS = 90;          /* v3.6.1: 따뜻한 한국어 1~2문장 ≤90자 */
const MAX_OUTPUT_TOKENS = 512;       /* v3.6.1: 추론형 모델도 빈 답이 안 나오게 넉넉히 (16 금지) */
const GEMINI_FALLBACK_MODEL = 'gemini-flash-lite-latest';
const DEPRECATED_GEMINI_RE = /^gemini-(2\.5|2\.0)-flash-lite/i;
const MAX_HISTORY = 6;            // 최근 3턴(user/assistant 3쌍)
const MAX_HISTORY_CHARS = 160;
const DEFAULT_RATE_LIMIT = 30;    // IP당 분당 요청 수
const GEMINI_TIMEOUT_MS = 3800;   /* v3.6.3: 느린 Gemini 는 3.8초에 끊고 무료 NVIDIA 로 즉시 폴백 */
const NVIDIA_TIMEOUT_MS = 3800;   /* v3.6.3: NVIDIA 무료 폴백 상한 — 클라이언트 8초 데드라인 안에 들어오게 */
const MISTRAL_TIMEOUT_MS = 3800;  /* v3.6.3: Mistral 도 같은 상한 */
const MAX_MEMO_CHARS = 120;       /* v3.6.3: 1줄 기억 메모 상한(클라이언트 ≤120자 계약) */

const SAFE_MEDICAL_REPLY = '그건 제가 판단할 수 없어요. 담당 의료진에게 확인해 주세요.';
const SAFE_EMERGENCY_REPLY = '지금 바로 119에 전화하세요. 혼자 계시면 문을 열어 두고 기다려 주세요.';

const FORBIDDEN_RE = /(복용량|용량|투석\s*(량|시간|횟수|주기)|약.{0,6}(늘|줄|끊|바꾸|중단)|투석.{0,6}(늘|줄|바꾸|중단|건너)|진단\s*(해|을|은|이|내)|처방\s*(해|을|은|내)|몇\s*(정|알)\s*(먹|복용)|물.{0,6}(얼마나|몇\s*(리터|잔))|수치.{0,6}(괜찮|위험|정상))/;

/* ---------- 개인정보 마스킹 (클라이언트와 같은 토큰, 2차 방어) ---------- */
const NAME_STOP = ['투석','병원','환자','질문','오늘','내일','어제','지금','여기','거기','그것','이것','저것','사람','가족','아내','아들','딸','약국','복지','신청','서류','마감','전화','번호','주소','이름','시간','날짜','요일','점심','저녁','아침','날씨','기분','컨디션','감기','혈압','혈당','약속','일정','확인','안내','설명','답변','문의','상담','도우미','복용','조절','판단','진단','처방','검사','결과','치료','운동','식사','수면','휴식','외출','귀가','출발','도착','변경','예약','접수','지원','혜택','금액','기간','조건','대상','방법','절차','기관','센터','복지관','주민센터','보건소','시청','구청','동사무소','행정복지센터','한국병원','전남대병원','에너지바우처','장애인연금','기초생활','의료급여','주거급여','교육급여','생계급여','문자','통화','소리','목소리','이야기','대화','수다','인사','안부','걱정','걱정거리','기억','생각','마음','하나','부처','선생','어르신','의사','간호','가족','몸','건강','상태','변화','계획','준비','물음','대답','말씀'];
function isStopName(w) {
  if (w.length < 2 || w.length > 4) return true;
  if (NAME_STOP.includes(w)) return true;
  if (/(은|는|이|가|을|를|의|에|서|로|와|과)$/.test(w)) return true;
  return false;
}
export function maskPII(input) {
  let s = String(input == null ? '' : input);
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
  s = s.replace(/(?:저는|나는|전|난)\s+([가-힣]{2,4})(?=이고|이야|이에요|입니다|야|요|라고|라)/g, (m, w) => isStopName(w) ? m : '[이름]');
  s = s.replace(/([가-힣]{2,4})(?=(?:님|씨)(?:[\s,.]|$|이|은|는|께|에게|한테|야|에요|시|도|과|와))/g, (m, w) => isStopName(w) ? m : '[이름]');
  s = s.replace(/([가-힣]{2,4})(?=\s*(?:입니다|이라고\s*(?:해요|합니다)))/g, (m, w) => isStopName(w) ? m : '[이름]');
  return s.replace(/\s+/g, ' ').trim();
}

/* v3.6.1 응급 레드플래그 — 숨참·숨이 차·가슴 통증·가슴 아파·지혈·출혈·피가 안 멈춰 (+ 쓰러짐·의식 없음·호흡곤란)
 * 2026-12-22 실배포 검증 보강: '숨이 너무 차요'처럼 사이에 '너무·많이·자꾸' 등 부사가 끼어도 잡는다
 * ('숨이 안 차요' 같은 부정 표현은 간격어에서 제외). '숨이 가빠요·숨이 막혀요·숨쉬기 힘들어요' 추가. */
const EMERGENCY_RE = /숨이?\s*(?:(?!안\s|못\s)[가-힣]{1,5}\s+){0,2}(?:차|참)|숨이?\s*가[파빠프쁘쁩]|숨이?\s*막[혀히]|숨\s*쉬기?가?\s*힘들|가슴\s*(이\s*)?(통증|아[파프])|지혈|출혈|피가?\s*(?:안|못)\s*(?:멈|멎)|쓰러[졌지]|의식이?\s*없|호흡\s*곤란|가슴\s*(?:이|을|께|쪽이)?\s*(?:답답|조[여이]|쥐어|짓눌|찢어|옥죄)|숨\s*(?:을|이)?\s*(?:안|못)\s*쉬|숨\s*쉬(?:기|는\s*게)?\s*(?:가\s*)?(?:힘|어렵|곤란)|호흡\s*(?:이|을|가)?\s*(?:힘들|안\s*돼|못|멈)|피(?:가|를)\s*(?:계속\s*|많이\s*|자꾸\s*)?(?:나[요오와]|난다|나고|흘러|흘려|토했|토해|쏟)|피가?\s*(?:멈추|멎)지\s*(?:를\s*)?않|혈변|토혈|각혈|하혈|의식(?:이|을)?\s*(?:잃|불명|희미|흐려)|기절|실신|쓰러(?:질|진|져)|경련|발작|마비|말이?\s*어눌|한쪽\s*(?:팔|다리|얼굴)|심장\s*(?:이|을)?\s*(?:너무\s*|많이\s*)?(?:멈|멎|아[파프]|찢|조여)|(?:기도|목)(?:에|이)\s*(?:뭐가\s*|음식이?\s*)?(?:걸[려렸]|막혀|막혔)|약을?\s*(?:너무\s*)?(?:많이|한꺼번에)\s*(?:먹|삼켰)/;

/* v3.6.3: Gemini Flash Lite 가 자주 쪼개는 한국어 토큰 띄어쓰기만 결정적으로 붙입니다.
   (반 가워요→반가워요, 손 이→손이, 덕 분에→덕분에, 괜찮으신가 요→괜찮으신가요, 드 시고→드시고)
   - 조사·연결어미 뒤에만 붙이고, 낱말 중간이나 문장부호 앞 공백은 건드리지 않습니다. */
function cleanSpacing(raw) {
  let t = String(raw == null ? '' : raw);
  if (!t) return '';
  t = t.replace(/반\s+가워요/g, '반가워요');
  t = t.replace(/반\s+갑습니다/g, '반갑습니다');
  t = t.replace(/덕\s+분에/g, '덕분에');
  t = t.replace(/괜찮으신가\s+요/g, '괜찮으신가요');
  t = t.replace(/드\s+시고/g, '드시고');
  t = t.replace(/드\s+세요/g, '드세요');
  t = t.replace(/드\s+셨어요/g, '드셨어요');
  t = t.replace(/([가-힣])\s+(요)(?=[\s.,!?~]|$)/g, '$1$2');
  t = t.replace(/([가-힣])\s+(세요|시고|시면|셔서|시죠)(?=[\s.,!?~]|$)/g, '$1$2');
  t = t.replace(/([가-힣])\s+(이|가|은|는|을|를|의|도|만|와|과|에)(?=[\s.,!?~]|$)/g, '$1$2');
  return t.replace(/\s+/g, ' ').trim();
}

function cleanReply(raw) {
  let t = String(raw == null ? '' : raw);
  t = t.replace(/```[\s\S]*?```/g, ' ').replace(/[*_#`>\[\]()]|^\s*[-•]\s*/gm, ' ');
  t = t.replace(/\s+/g, ' ').trim();
  t = cleanSpacing(t);
  if (!t) return { text: '', guard: 'empty' };
  const hangul = (t.match(/[가-힣]/g) || []).length;
  const latin = (t.match(/[A-Za-z]/g) || []).length;
  if (hangul === 0 || latin > hangul) return { text: '', guard: 'not_korean' };
  if (EMERGENCY_RE.test(t)) {
    return { text: SAFE_EMERGENCY_REPLY, guard: 'emergency' };
  }
  if (FORBIDDEN_RE.test(t)) return { text: SAFE_MEDICAL_REPLY, guard: 'medical' };
  // 1~2문장, 90자 이내로 자른다 (질문으로 끝나면 그 문장까지 살린다).
  const sents = t.match(/[^.!?。]+[.!?。]?/g) || [t];
  let out = '';
  for (const s of sents) {
    const cand = (out + ' ' + s.trim()).trim();
    if (out && cand.length > MAX_REPLY_CHARS) break;
    if (sents.length === 1 && s.trim().length > MAX_REPLY_CHARS) break;
    out = cand;
    if (/[.!?。]$/.test(out) && (out.match(/[.!?。]/g) || []).length >= 2) break;
  }
  out = out.trim();
  if (!out) out = sents[0].trim().slice(0, MAX_REPLY_CHARS - 1).replace(/[\s,]+$/, '') + '…';
  if (out.length > MAX_REPLY_CHARS) out = out.slice(0, MAX_REPLY_CHARS - 1).replace(/[\s,]+$/, '') + '…';
  return { text: out, guard: 'ok' };
}

function systemPrompt() {
  return [
    '너는 콩케어 플러스(KongCare+)의 따뜻한 대화 도우미 "아라"다. 신장·투석 장애인 어르신과 이야기한다.',
    '규칙:',
    '1) 반드시 한국어만 쓴다. 2) 존댓말로 다정하고 자연스럽게. 3) 답은 1~2문장, 공백 포함 90자 이내. 가능하면 끝에 짧은 공감이나 되묻기 질문을 붙인다.',
    '4) 병명·진단·처방·약 용량·투석량/투석 시간/횟수 조절·수치 판정은 절대 하지 않는다. 그런 질문에는 "그건 제가 판단할 수 없어요. 담당 의료진에게 확인해 주세요."라고 안내한다.',
    '5) 응급 증상(숨이 참·숨이 차, 가슴 통증, 지혈이 안 되는 출혈, 쓰러짐)은 "지금 바로 119에 전화하세요."라고 먼저 말한다.',
    '6) 모르는 사실·복지 제도·금액은 지어내지 않는다. 7) 날씨·주식·정치·연예 등 콩케어 밖 주제는 부드럽게 "그건 제가 도와드리기 어려워요"라고 말한다.',
    '8) 개인정보(이름·전화번호·주소·주민번호)를 묻거나 되풀이하지 않는다. [이름] 같은 가림 표시는 그대로 둔다.',
    '9) 이모지·마크다운·영어·목록 기호를 쓰지 않는다. 10) AI나 모델이라고 말하지 않는다. 11) 숫자는 들어온 대화에 있는 것만 쓴다.',
    '지금은 어르신의 말에 일상 대화(안부·투석 전후 컨디션·여수 생활·병원 가는 길)로 공감하며 되묻는 차례다.'
  ].join(' ');
}

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowList = String(env.ALLOWED_ORIGINS || '').split(',').map((x) => x.trim()).filter(Boolean);
  let allow = '*';
  if (allowList.length) allow = allowList.includes(origin) ? origin : allowList[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
}

function jsonResponse(obj, status, request, env) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, corsHeaders(request, env))
  });
}

function providerList(env) {
  const wanted = String(env.PROVIDER_ORDER || 'gemini,nvidia,mistral').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  const out = [];
  for (const p of wanted) {
    if (p === 'gemini' && env.GEMINI_API_KEY) out.push('gemini');
    if (p === 'nvidia' && (env.NVIDIA_API_KEY || env.NVIDIA_NIM_API_KEY)) out.push('nvidia');
    if (p === 'mistral' && env.MISTRAL_API_KEY) out.push('mistral');
  }
  return out;
}

async function fetchJsonWithTimeout(url, init, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => { try { ctrl.abort(); } catch (e) { /* ignore */ } }, ms);
  try {
    const res = await fetch(url, Object.assign({}, init, { signal: ctrl.signal }));
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch (e) { data = null; }
    return { status: res.status, ok: res.ok, data, text };
  } finally {
    clearTimeout(timer);
  }
}

/* v3.6.1: Gemini 모델은 gemini-flash-lite-latest 고정 — 구버전 이름(2.5/2.0-flash-lite)은 404라서 바꿔 부릅니다. */
function geminiModel(env) {
  const want = String((env && env.GEMINI_MODEL) || '').trim();
  if (!want || DEPRECATED_GEMINI_RE.test(want)) return GEMINI_FALLBACK_MODEL;
  return want;
}
async function callGeminiOnce(env, messages, model) {
  const sys = systemPrompt();
  const contents = messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: sys }] },
    contents,
    /* v3.6.1: 추론형 모델도 답이 잘리거나 비지 않게 maxOutputTokens 512 */
    generationConfig: { temperature: 0.6, maxOutputTokens: MAX_OUTPUT_TOKENS, topP: 0.9 }
  });
  const r = await fetchJsonWithTimeout(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8', 'x-goog-api-key': env.GEMINI_API_KEY }, body },
    GEMINI_TIMEOUT_MS
  );
  if (!r.ok || !r.data) return { error: 'gemini_http_' + r.status, status: r.status };
  const parts = (((r.data.candidates || [{}])[0].content || {}).parts) || [];
  const text = parts.map((p) => p.text || '').join(' ').trim();
  if (!text) return { error: 'gemini_empty', status: 200 };
  return { text, provider: 'gemini', model };
}
async function callGemini(env, messages) {
  const model = geminiModel(env);
  const first = await callGeminiOnce(env, messages, model);
  if (first.text) return first;
  if (first.status === 404 && model !== GEMINI_FALLBACK_MODEL) {
    /* 설정이 구버전 모델이어도 404면 최신 flash-lite 로 한 번 더 시도합니다. */
    const retry = await callGeminiOnce(env, messages, GEMINI_FALLBACK_MODEL);
    if (retry.text) return retry;
    throw new Error(retry.error || 'gemini_404');
  }
  throw new Error(first.error || 'gemini_failed');
}

async function callOpenAiCompat(env, messages, which) {
  let url, key, model, extra;
  if (which === 'nvidia') {
    url = 'https://integrate.api.nvidia.com/v1/chat/completions';
    key = env.NVIDIA_API_KEY || env.NVIDIA_NIM_API_KEY;
    model = env.NVIDIA_MODEL || 'poolside/laguna-xs-2.1';
    extra = { chat_template_kwargs: { enable_thinking: false } };
  } else {
    url = 'https://api.mistral.ai/v1/chat/completions';
    key = env.MISTRAL_API_KEY;
    model = env.MISTRAL_MODEL || 'mistral-small-latest';
    extra = {};
  }
  const body = JSON.stringify(Object.assign({
    model,
    messages: [{ role: 'system', content: systemPrompt() }].concat(messages),
    temperature: 0.6,
    max_tokens: MAX_OUTPUT_TOKENS /* v3.6.1: 추론형 모델 빈 답 방지 (16 금지) */
  }, extra));
  const timeoutMs = which === 'nvidia' ? NVIDIA_TIMEOUT_MS : MISTRAL_TIMEOUT_MS;
  const r = await fetchJsonWithTimeout(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8', Authorization: 'Bearer ' + key },
    body
  }, timeoutMs);
  if (!r.ok || !r.data) throw new Error(which + '_http_' + r.status);
  const text = (((r.data.choices || [{}])[0].message || {}).content) || '';
  if (!String(text).trim()) throw new Error(which + '_empty');
  return { text: String(text).trim(), provider: which, model };
}

function sanitizeHistory(rawHistory) {
  const out = [];
  if (!Array.isArray(rawHistory)) return out;
  for (const h of rawHistory.slice(-MAX_HISTORY)) {
    if (!h || (h.role !== 'user' && h.role !== 'assistant')) continue;
    const content = maskPII(String(h.content == null ? '' : h.content)).replace(/\s+/g, ' ').trim().slice(0, MAX_HISTORY_CHARS);
    if (content) out.push({ role: h.role, content });
  }
  return out.slice(-MAX_HISTORY);
}

function contextHint(ctx) {
  if (!ctx || typeof ctx !== 'object') return '';
  const topic = String(ctx.lastTopic || '').replace(/[^a-zA-Z0-9가-힣_-]/g, '').slice(0, 40);
  const intent = String(ctx.lastIntent || '').replace(/[^a-zA-Z0-9가-힣_-]/g, '').slice(0, 40);
  /* v3.6.3: 1줄 기억 메모 — 워커에서도 maskPII 를 한 번 더 걸어 원문 개인정보를 막는다. */
  const memo = maskPII(String(ctx.memo == null ? '' : ctx.memo)).replace(/[\r\n\t]+/g, ' ').replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_MEMO_CHARS);
  const parts = [];
  if (topic || intent) parts.push(`[직전 화제: ${topic || intent}] 어르신이 말을 이어 가시면 이 화제와 자연스럽게 이어서 답해라.`);
  if (memo) parts.push(`[기억 메모: ${memo}] 어르신이 앞서 말씀하신 내용이니 기억해서 자연스럽게 이어 답해라. 메모 속 개인정보는 되풀이하지 마라.`);
  if (!parts.length) return '';
  return '\n' + parts.join('\n');
}

export { cleanSpacing, cleanReply, contextHint };

export default {
  async fetch(request, env) {
    env = env || {};
    const url = new URL(request.url);
    const method = request.method;

    if (method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(request, env) });

    if (method === 'GET' && (url.pathname === '/health' || url.pathname === '/')) {
      const providers = providerList(env);
      return jsonResponse({
        ok: true,
        name: 'kongcare-ai-bridge',
        version: WORKER_VERSION,
        providers,
        provider: providers[0] || null,
        maxChars: MAX_REPLY_CHARS,
        maxBodyBytes: MAX_BODY_BYTES,
        masked: true,
        tokenRequired: !!env.BRIDGE_TOKEN
      }, 200, request, env);
    }

    if (method !== 'POST' || url.pathname !== '/chat') {
      return jsonResponse({ ok: false, error: 'not_found' }, 404, request, env);
    }

    if (env.BRIDGE_TOKEN) {
      const auth = request.headers.get('Authorization') || '';
      if (auth !== 'Bearer ' + env.BRIDGE_TOKEN) {
        return jsonResponse({ ok: false, error: 'unauthorized' }, 401, request, env);
      }
    }

    const providers = providerList(env);
    if (!providers.length) {
      return jsonResponse({ ok: false, error: 'no_provider_configured' }, 503, request, env);
    }

    // IP당 분당 요청 제한 (무료 한도 보호 — 메모리 기반)
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const limit = Number(env.RATE_LIMIT_PER_MIN || DEFAULT_RATE_LIMIT) || DEFAULT_RATE_LIMIT;
    const now = Date.now();
    if (!globalThis.__kcRate) globalThis.__kcRate = new Map();
    const bucket = globalThis.__kcRate.get(ip);
    if (!bucket || now > bucket.resetAt) {
      globalThis.__kcRate.set(ip, { count: 1, resetAt: now + 60000 });
      if (globalThis.__kcRate.size > 500) {
        for (const [k, v] of globalThis.__kcRate) if (now > v.resetAt) globalThis.__kcRate.delete(k);
      }
    } else {
      bucket.count += 1;
      if (bucket.count > limit) return jsonResponse({ ok: false, error: 'rate_limited' }, 429, request, env);
    }

    const raw = await request.text();
    const bytes = new TextEncoder().encode(raw).length;
    if (bytes > MAX_BODY_BYTES) return jsonResponse({ ok: false, error: 'packet_too_large', maxBytes: MAX_BODY_BYTES }, 413, request, env);
    let body = null;
    try { body = JSON.parse(raw); } catch (e) { return jsonResponse({ ok: false, error: 'bad_json' }, 400, request, env); }
    if (!body || typeof body !== 'object') return jsonResponse({ ok: false, error: 'bad_request' }, 400, request, env);

    let text = String(body.text == null ? '' : body.text).replace(/\s+/g, ' ').trim();
    if (!text) return jsonResponse({ ok: false, error: 'empty_text' }, 400, request, env);
    if (text.length > MAX_TEXT_CHARS) text = text.slice(0, MAX_TEXT_CHARS);
    const maskedText = maskPII(text);

    // 의료·응급은 워커에서도 즉시 로컬 안내 (상류 호출 0 — 비용·오답 방지)
    if (EMERGENCY_RE.test(maskedText) || /119/.test(maskedText)) {
      return jsonResponse({ ok: true, reply: SAFE_EMERGENCY_REPLY, provider: 'guard', model: 'worker-guard', ms: 0, safety: 'emergency' }, 200, request, env);
    }
    if (FORBIDDEN_RE.test(maskedText)) {
      return jsonResponse({ ok: true, reply: SAFE_MEDICAL_REPLY, provider: 'guard', model: 'worker-guard', ms: 0, safety: 'medical' }, 200, request, env);
    }

    const history = sanitizeHistory(body.history);
    const hint = contextHint(body.context);
    const userContent = maskedText + (hint ? '\n' + hint.trim() : '');
    const messages = history.concat([{ role: 'user', content: userContent }]);

    const started = Date.now();
    let lastErr = '';
    for (const p of providers) {
      try {
        const r = (p === 'gemini') ? await callGemini(env, messages) : await callOpenAiCompat(env, messages, p);
        const cleaned = cleanReply(r.text);
        if (!cleaned.text) { lastErr = p + '_bad_reply'; continue; }
        return jsonResponse({
          ok: true,
          reply: cleaned.text,
          provider: r.provider,
          model: r.model,
          ms: Date.now() - started,
          safety: cleaned.guard === 'ok' ? 'ok' : cleaned.guard
        }, 200, request, env);
      } catch (e) {
        lastErr = p + ':' + (e && e.message ? e.message : 'error');
      }
    }
    return jsonResponse({ ok: false, error: 'all_providers_failed', detail: lastErr.slice(0, 120) }, 502, request, env);
  }
};
