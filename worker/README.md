# 콩케어 무료 AI 대화 두뇌 — Cloudflare Worker 브릿지

`worker/kongcare-ai-worker.js` **1개 파일**로 바로 배포하는 무료 AI 브릿지입니다.
Gemini / NVIDIA NIM / Mistral 무료 티어를 순서대로 시도하고, 모두 실패하면 앱의 로컬 아라가 대신 답합니다.

## 배포 (유료 0원)

```bash
npm i -g wrangler
wrangler login
wrangler deploy worker/kongcare-ai-worker.js --name kongcare-ai --compatibility-date 2026-12-01
wrangler secret put GEMINI_API_KEY     # 무료 키: https://aistudio.google.com/apikey
wrangler secret put NVIDIA_API_KEY     # 선택(무료): https://build.nvidia.com
wrangler secret put MISTRAL_API_KEY    # 선택(무료): https://console.mistral.ai
wrangler secret put BRIDGE_TOKEN       # 선택: 앱 설정의 '브리지 토큰'과 같은 값을 적으면 그 값이 없는 요청을 막아요.
```

v3.6.2부터 콩케어 앱에는 이 Worker 주소(`https://kongcare-ai.a45871730.workers.dev`)가 **기본 내장·기본 켜짐**으로 들어 있어,
사용자가 주소를 넣을 필요 없이 첫 설치부터 자동 연결됩니다. 다른 Worker로 바꾸거나 끄려면
**내 설정 → 아라 무료 AI 대화 두뇌** 에서 주소를 바꾸거나 체크를 풀면 됩니다.
(개인정보는 보내기 전에 가려서 ≤1KB만 보내고, 119 응급 가드·의료 판단 거부는 그대로 유지해요.)

## 선택 설정 (환경 변수)

| 이름 | 기본값 | 뜻 |
|---|---|---|
| `PROVIDER_ORDER` | `gemini,nvidia,mistral` | 무료 AI를 시도할 순서 |
| `GEMINI_MODEL` | `gemini-flash-lite-latest` | Gemini 무료 모델 — 구버전(`gemini-2.5-flash-lite`, `gemini-2.0-flash-lite`)은 404라 자동으로 `latest`로 바꿔 부릅니다 |
| `NVIDIA_MODEL` | `poolside/laguna-xs-2.1` | NVIDIA NIM 무료 모델 |
| `MISTRAL_MODEL` | `mistral-small-latest` | Mistral 무료 모델 |
| `BRIDGE_TOKEN` | (없음) | 설정하면 `Authorization: Bearer <토큰>` 필수 |
| `ALLOWED_ORIGINS` | `*` | 허용할 웹 출처(쉼표 구분). 예: `https://kongcare.vercel.app` |
| `RATE_LIMIT_PER_MIN` | `30` | IP당 분당 요청 상한 |

## 계약 (앱과 1:1)

- `GET /health` → `{ ok, name, version, providers, maxChars, masked }`
- `POST /chat` ← `{ text, history:[{role,content}], context:{lastTopic,lastIntent} }` (요청 본문 **≤1024바이트**)
- → `{ ok:true, reply, provider, model, ms, safety }` (reply ≤90자, 1~2문장, 한국어 + 짧은 되묻기)

## 안전

- 받은 요청은 **저장·로깅하지 않습니다**(stateless).
- 클라이언트가 이름·전화번호·주소·주민번호를 `[이름]`·`[전화번호]`·`[주소]`·`[주민번호]`로 가린 뒤 보내고, 워커에서도 한 번 더 가립니다.
- 진단·처방·약 용량·투석량/시간/횟수 조절·수치 판정 질문은 상류 AI를 부르지 않고 `"그건 제가 판단할 수 없어요. 담당 의료진에게 확인해 주세요."`로 답합니다.
- 응급 증상(`숨참`·`숨이 차`·`가슴 통증`·`가슴 아파`·`지혈`·`출혈`·`피가 안 멈춰`)은 `"지금 바로 119에 전화하세요."`로 답합니다. (안내 문구는 투석실 의료진 검수 권장)
- 상류 모델 공통 `max_tokens`/`maxOutputTokens` = **512** — 추론형 모델이 `max_tokens=16`에서 빈 문자열을 돌려주는 실측 팁(@kimisag19 2026-12-22 10:00) 반영.

## v3.6.3 (2026-12-22) — 3.8초 폴백·띄어쓰기 정리·1줄 기억 메모
- 제공자별 `AbortController` 타임아웃 `GEMINI_TIMEOUT_MS = 3800`, `NVIDIA_TIMEOUT_MS = 3800` (Mistral 포함 3800). 느린 Gemini 는 3.8초에 끊고 무료 NVIDIA 로 즉시 폴백합니다.
- `cleanSpacing()` — Gemini Flash Lite 가 쪼개는 한국어 띄어쓰기(`반 가워요`→`반가워요`, `손 이`→`손이`, `덕 분에`→`덕분에`, `괜찮으신가 요`→`괜찮으신가요`, `드 시고`→`드시고`)를 `cleanReply()` 안에서 정리합니다.
- `context.memo`(≤120자) — 클라이언트가 뽑아 가림 처리한 1줄 기억 메모(요일·투석 병원·음식·동행)를 워커에서도 `maskPII` 로 한 번 더 가린 뒤 프롬프트 힌트에 넣습니다.
- 이 버전의 변경은 Worker 재배포가 필요합니다: `wrangler deploy worker/kongcare-ai-worker.js --name kongcare-ai --compatibility-date 2026-12-01`
