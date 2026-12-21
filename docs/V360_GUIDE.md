# 콩케어 플러스 v3.6.0 — 무료 AI 대화 두뇌 · 익명 1KB 학습 · 3턴 문맥 · 전화 통화 UI

기준: `main` `1c2f540` (v3.5.1) → `v3.6.0` (Draft PR). 비용: 유료 API **$0** · 외부 전송은 **선택형**(기본 OFF, 명시 동의).

## 1. 왜 바꿨나

v3.5.1까지 폰 안 아라(`js/ara.js`)는 75KB 오프라인 규칙표만 있어, 목록 밖 말("그러면…", 일상 수다, 흐린 말)이 들어오면
`"그건 제가 잘 모르는 내용이라 지어내지 않을게요"` 벽으로 막혔습니다. v3.6.0은 이 벽을 두 겹으로 없앱니다.

1) **확장된 로컬 대화 흐름(chatFlow)** — 인터넷·외부 전송 없이도 말꼬리·흐린 말·일상 안부·투석 전후 컨디션·여수 병원/일자리/콜택시 맥락을
   대화 직전 3턴 기억으로 이어 받아칩니다(따뜻한 1~2문장 ≤120자 + 되묻기/공감).
2) **선택형 무료 AI 대화 두뇌** — Cloudflare Worker 1파일(`worker/kongcare-ai-worker.js`)이 Gemini / NVIDIA NIM / Mistral 무료 한도를
   순서대로 시도합니다. 앱은 **내 설정 → 비서 이름·목소리 → 아라 무료 AI 대화 두뇌 (선택)** 에서 주소를 넣고 켭니다(기본 OFF·동의 창 1회).
   실패·오프라인·꺼짐이면 로컬 대화 흐름이 바로 이어 대답합니다.

## 2. 무료 AI 대화 두뇌 (선택 · 기본 OFF)

| 항목 | 값 |
|---|---|
| 클라이언트 | `js/ai-brain.js` (`KongCareAiBrain`) — 의존성 0, 기기 안 |
| 브릿지 | `worker/kongcare-ai-worker.js` — Cloudflare Worker 1파일 + `worker/README.md` |
| 호출 | `POST {내가 적은 주소}/chat` (404/405면 `/talk` 호환 재시도) · `GET /health` |
| 제한 | 하드 데드라인 **2.5초** · 연속 3회 실패 시 **60초 서킷** · 질문 512자 · **요청 본문 ≤1024바이트(1KB)** · 대화 3턴 |
| 답 형식 | 한국어 100%, 1~2문장, **≤120자**, 되묻기/공감 포함 |
| 프라이버시 | 보내기 전에 이름→`[이름]`·전화번호→`[전화번호]`·주소→`[주소]`·주민번호→`[주민번호]`·이메일→`[이메일]`로 가림. 워커에서도 2차 마스킹. 저장·로깅 없음 |
| 동의 | 처음 켤 때 `'무료 AI로 질문을 보내도 될까요?'` 동의 창. 거절하면 켜지지 않음 |
| 전송 범위 | 대화 흐름(`smalltalk`·`chatFlow`·`unknown`)일 때만. 진단·처방·투석량 조절(`medical_guard`), 응급, 범위 밖(`scope`), 복지 항목, 가족/전송 동의, 콜택시 목적지는 **절대 보내지 않음** |

### Worker 배포 (무료)
```bash
npm i -g wrangler && wrangler login
wrangler deploy worker/kongcare-ai-worker.js --name kongcare-ai --compatibility-date 2026-12-01
wrangler secret put GEMINI_API_KEY      # 무료 키
wrangler secret put NVIDIA_API_KEY      # 선택(무료)
wrangler secret put MISTRAL_API_KEY     # 선택(무료)
wrangler secret put BRIDGE_TOKEN        # 선택: 앱의 '브리지 토큰'과 같은 값
```
자세한 환경 변수(`PROVIDER_ORDER`·`ALLOWED_ORIGINS`·`RATE_LIMIT_PER_MIN`)는 `worker/README.md`.

### 안전 가드 (두 겹)
- **미리 차단**: 로컬 엔진이 의료·응급·범위 밖을 먼저 받아내고(무료 AI 전송 0), 워커도 진단·처방·투석량/시간/횟수 조절 질문은 상류 AI를 부르지 않고 병원 안내로 답합니다.
- **받은 뒤 검사**: `KongCareAiBrain.sanitizeReply`가 한국어가 아니거나 영문 위주인 답은 버리고(`bad_reply`), 진단·처방·약 용량·투석량 조절 문구는 `"그건 제가 판단할 수 없어요. 담당 의료진에게 확인해 주세요."`로 바꿔 말하며, 응급 문구는 119 안내로 바꿉니다. 120자·2문장으로 자릅니다.

## 3. 확장 로컬 대화 흐름 (오프라인)

- **말꼬리·흐린 말**: `그러면…` `그럼` `글쎄` `응` `어` `네` `그래` `모르겠어` `그냥` `뭐` `왜` 등 → 직전 항목(`lastItemId`)·화제(`taxi`/`destination`/`dialysis`)·최근 3턴(`recentTurns`)을 보고 이어 받칩니다.
  예: `에너지바우처 마감 언제야?` → `거기 전화해 줘` → `그러면?` → "아, 에너지바우처 말씀이시죠? 마감·서류·얼마·전화 중에 어떤 걸 더 들려드릴까요?"
- **일상 안부**: 밥/잠/어디야/몇 시·무슨 요일/뭐 먹을까/미안/오늘 어때/오늘 하루/별일 없었어/좋아.
- **투석 전후 컨디션**: `투석 다녀왔어`(수고 많으셨어요) · `투석 가기 싫어`(정말 힘드시죠) · `투석 전인데`(예민하기 쉬워요). 위험 신호가 없으면 진단하지 않고 쉼·투석실 연락을 안내합니다.
- **몸이 힘들다는 말**: `힘드네` `지쳐` `어지러워` `몸이 무거워` `잠이 안 와` `외로워` 등 → 공감 + 휴식·담당 의료진 연락 안내. 자살·극단 표현은 109·119·가족 연결 안내.
- **여수 병원·일자리**: `여수한국병원`(인공신장실 061-689-9045) · `전남대병원` · `여수 일자리 있어?` → 돈·복지 탭 일자리 카드 안내.
- **의학적 진단·처방·투석량 조절만 병원 안내**: `투석량 줄여도 돼?` `투석 시간 늘려도 돼?` `투석 횟수 바꿔도 되나?` `내가 무슨 병이야?` `약 용량 늘려도 돼?` 등은 `medical_guard`로 따뜻하게 병원 안내.
- **못 알아들음**: `그건 제가 잘 모르는 내용이에요`(정직) + `resp.shadow = true`(익명 큐 대상).

## 4. 익명 1KB 질문 패턴 학습 (`shadow_queue`)

- 못 알아들은 질문은 클라이언트에서 즉시 가린 뒤(`[이름]`·`[전화번호]`·`[주소]`·`[주민번호]`·`[이메일]`) **`kc.shadowQueue`(기기 안 localStorage)** 에 패턴으로만 쌓입니다.
- 중복 패턴은 횟수(`n`)만 올리고, 큐 전체 JSON과 내보내기 패킷(`KongCareShadowQueue.exportPacket()`) 모두 **UTF-8 1024바이트 이하**, 최대 24개.
- **외부 전송 기능 없음**(`neverSent: true`). 나중에 검증된 백신(규칙)으로 동기화할 때 쓸 패킷 구조만 있습니다.
- 내 설정에서 `익명 질문 패턴 N개 · N바이트(1KB 이하) · 개인정보 0 · 외부 전송 안 함` 상태를 보고 `[익명 질문 패턴 비우기]`로 지울 수 있습니다.

## 5. 말하기 창 전화 통화 UI

- `#voiceFull`(아라에게 말로 물어보기) 하단을 피클 보이스콜처럼 단순한 전화 통화 UI로 바꿨습니다.
  - 중앙 아래 **동그란 전화/말하기 버튼**(83px, 전화기 아이콘, listening이면 황금색 활성) + 바로 옆 **동그란 ✕ 버튼**(64px, 진한 빨강, 누르면 즉시 통화 종료·창 닫힘).
  - 위쪽 모서리의 중복 `X`(`vfClose`)와 네모난 `[말하기 멈추기]` `[닫기]` 버튼을 제거했습니다. 터치 영역 56dp 이상, 대비 7:1 이상(실측).
  - 보조기기용 라벨(`vfToggleLabel` sr-only)만 숨겨 두어 화면에는 아이콘만 보입니다.

## 6. 버전·캐시
- `version.json` `3.6.0` / `kongcare-v3.6.0`, `sw.js` 프리캐시에 `js/ai-brain.js` 추가, `blocks/manifest.json`·`js/core.js`·`js/app.js`·`js/ara.js` 3.6.0 통일.
- 기존 QR 주소 `https://kongcare.vercel.app/?install=1` 그대로.

## 7. 검증 (실행 결과)
- `python3 scripts/verify.py` → **검증 통과 ✅** (`check_v36` 추가 — worker·ai-brain·ara·설정/동의·전화 통화 UI·문서)
- `python3 tests/test_v3.py` → **PASS 487/487** (265초) · **RED 변이 47/47 격파** · 브라우저 콘솔 오류 0 · 외부 도메인 요청 0
  - 신규 `v36-unit` 23건: 말꼬리·3턴 문맥·투석 전후·여수 병원/일자리·일상 안부·투석량 가드·PII 마스킹·≤1KB 패킷·2.5초 타임아웃·3회 서킷·/talk 호환·sanitizeReply·익명 큐 + **RED-40~44**(chatFlow·PII·1KB·투석가드·답가드 소스/계약 변이)
  - 신규 브라우저 `v36-ai-brain` 12 · `v36-chat-context` 2 · `v36-shadow-queue` 4 · `v36-voice-call-ui` 5 + **RED-45**(전화 통화 UI 변이)
  - 영수증: `tests/receipts/v36_test_receipt_20261222.json`
- 외부 무료 AI 3회전 째려보기·탈수기 (GM-01·NV-01·NV-03, ≤1KB 마스킹 패킷): **R3 전원 VERDICT=PASS · P0 0 · P1 0 · C1~C4 4/4 수렴** → `docs/V360_CROSSCHECK.md`
- 스크린샷 8장 (`docs/v360_shots/`): `v360-ai-brain-settings-off.png` · `v360-ai-brain-settings.png` · `v360-daily-chat.png` · `v360-blurred-3turn.png` · `v360-medical-guard.png` · `v360-shadow-queue.png` · `v360-voice-call-ui.png` · `v360-voice-call-listening.png`
