# 콩케어 무료 AI 대화 두뇌 — Cloudflare Worker 브릿지

`worker/kongcare-ai-worker.js` **1개 파일**로 바로 배포하는 무료 AI 브릿지입니다.
**v3.7.0 초안**부터는 **일상 대화만 Groq(비학습)** 으로 답합니다. 응급·의료·약·식단 기준 질문은 상류 AI를 부르지 않고
워커가 고정 안전 답으로 바로 돌려주며, 실패하면 앱의 로컬 아라가 대신 답합니다.

> ⚠️ **초안 상태**: 이 브릿지 변경은 Draft PR 에만 있습니다. 실제 Worker(`kongcare-ai`)는 아직 v3.6.3 입니다.
> 1월 첫 주 오너 확인 뒤 `GROQ_API_KEY` 를 등록하고 배포합니다.

## 배포 (유료 0원 · 1월 첫 주)

```bash
npm i -g wrangler
wrangler login
wrangler deploy worker/kongcare-ai-worker.js --name kongcare-ai --compatibility-date 2026-12-01
wrangler secret put GROQ_API_KEY       # 무료 키: https://console.groq.com/keys (약관상 입력을 학습에 쓰지 않음)
wrangler secret put BRIDGE_TOKEN       # 선택: 앱 설정의 '브리지 토큰'과 같은 값을 적으면 그 값이 없는 요청을 막아요.
```

v3.6.2부터 콩케어 앱에는 이 Worker 주소(`https://kongcare-ai.a45871730.workers.dev`)가 **기본 내장·기본 켜짐**으로 들어 있어,
사용자가 주소를 넣을 필요 없이 첫 설치부터 자동 연결됩니다. 다른 Worker로 바꾸거나 끄려면
**내 설정 → 아라 무료 AI 대화 두뇌** 에서 주소를 바꾸거나 체크를 풀면 됩니다.
(개인정보는 보내기 전에 가려서 ≤1KB만 보내고, 119 응급 가드·의료 판단 거부는 그대로 유지해요.)

## 선택 설정 (환경 변수)

| 이름 | 기본값 | 뜻 |
|---|---|---|
| `PROVIDER_ORDER` | `groq` | 일상 대화 엔진 — v3.7.0은 **Groq 하나만** 씁니다(비학습). 무료 Gemini·NVIDIA·Mistral 은 기본 목록에서 뺐습니다 |
| `GROQ_MODEL` | `openai/gpt-oss-120b` | Groq 비학습 모델 |
| `BRIDGE_TOKEN` | (없음) | 설정하면 `Authorization: Bearer <토큰>` 필수 |
| `ALLOWED_ORIGINS` | `*` | 허용할 웹 출처(쉼표 구분). 예: `https://kongcare.vercel.app` |
| `RATE_LIMIT_PER_MIN` | `30` | IP당 분당 요청 상한 |

## 계약 (앱과 1:1)

- `GET /health` → `{ ok, name, version, providers, maxChars, masked, dailyOnly:true, nonTraining:'groq' }`
- `POST /chat` ← `{ text, history:[{role,content}], context:{lastTopic,lastIntent} }` (요청 본문 **≤1024바이트**)
  - `context.memo`(기억 메모)는 **받아도 쓰지 않습니다** — 투석 지표·기억은 폰 밖으로 보내지 않습니다.
- → `{ ok:true, reply, provider, model, ms, safety:'ok'|'emergency'|'medical'|'diet' }` (reply ≤90자, 1~2문장, 한국어 + 짧은 되묻기)
- 실패(타임아웃 3.8초·한도·키 없음) → `{ ok:false }` 502/503 → 앱은 로컬 아라로 이어 답합니다(추가 외부 호출 0).

## 안전 (v3.7.0)

- 받은 요청은 **저장·로깅하지 않습니다**(stateless).
- 클라이언트가 이름·전화번호·주소·주민번호를 `[이름]`·`[전화번호]`·`[주소]`·`[주민번호]`로 가린 뒤 보내고, 워커에서도 한 번 더 가립니다.
- **일상 대화만** 상류(Groq)로 보냅니다.
- 응급 증상(`숨참`·`숨이 차`·`가슴 통증`·`가슴 아파`·`지혈`·`출혈`·`피가 안 멈춰`)은 `"지금 바로 119에 전화하세요."` (`safety:'emergency'`).
- 진단·처방·약 용량·투석량/시간/횟수 조절·수치 판정·`약 먹어도 돼?` 질문은 `"그건 제가 판단할 수 없어요. 담당 의료진에게 확인해 주세요."` (`safety:'medical'`).
- 식단 기준(칼륨·인·나트륨·수분·단백질·"먹어도 돼?"·"얼마나 먹어?") 질문은 `"식단 기준은 사람마다 달라요. 담당 의료진이나 영양사에게 확인해 주세요."` (`safety:'diet'`).
- 상류 모델 `max_tokens` = **512** — 추론형 모델이 `max_tokens=16`에서 빈 문자열을 돌려주는 실측 팁(@kimisag19 2026-12-22 10:00) 반영.
- (안내 문구는 투석실 의료진 검수 권장)

## v3.7.0 (초안, 2026-12-27) — 일상 대화만 Groq(비학습)·기억 메모 미전송
- 제공자: **Groq 단일**(`https://api.groq.com/openai/v1/chat/completions`, `GROQ_MODEL` 기본 `openai/gpt-oss-120b`, `GROQ_TIMEOUT_MS = 3800` AbortController).
- `contextHint()`는 `lastTopic`·`lastIntent`만 사용 — `context.memo`(기억 메모) 제거.
- `DIET_RULE_RE`·`MEDICINE_RULE_RE` 추가. `cleanSpacing()` 유지.
- 이 버전의 변경은 Worker 재배포가 필요합니다: `wrangler secret put GROQ_API_KEY` → `wrangler deploy worker/kongcare-ai-worker.js --name kongcare-ai --compatibility-date 2026-12-01`

## v3.6.3 (2026-12-22) — 3.8초 폴백·띄어쓰기 정리·1줄 기억 메모 (이전)
- `GEMINI_TIMEOUT_MS`/`NVIDIA_TIMEOUT_MS` = 3800 · `cleanSpacing()` · `context.memo` 힌트(→ v3.7.0에서 제거).
