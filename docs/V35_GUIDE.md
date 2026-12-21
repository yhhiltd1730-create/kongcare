# 콩케어 플러스 v3.5.0 — 짧은 되묻기 티키타카 · 집 PC 사람 목소리 브리지 · 여수 복지·일자리 소식

- 기준: `main` `3b34f997` (v3.4.1) 위에 `feat/kongcare-v3-5`
- 비용: 유료 API **$0** · 새 외부 호출 0 (브리지는 사용자가 직접 켜고 주소를 적었을 때만 동작)
- 요청: 김훈 대표 지시 #62511

## 1) 말하기·통화 진짜 티키타카 — 책 읽기 금지

- `js/ara.js`: 말하기·통화용 응답은 **1~2문장(≤90자)** 핵심만 따뜻한 구어체로 먼저 말하고, 자연스럽게 되묻습니다.
  - 예: `투석이 뭔가요?` → `만성신장병으로 투석을 받거나 신장이식 뒤 면역억제제를 먹을 때, 병원비 본인부담을 10%로 줄여 주는 제도예요. 더 자세히 들려드릴까요?` (76자, 2문장)
  - 전화번호가 있으면 `번호 바로 눌러 드릴까요?`, 더 들려줄 내용이 없으면 `또 궁금한 거 있으세요?`.
- 사용자가 `응/그래/어/네/좋아/더 자세히…` 하고 답하면 남은 본문을 **다음 1문장 + 되묻기(≤90자)**로 차례로 이어 말합니다. 다 들려준 뒤에는 `다 말씀드렸어요. 또 궁금한 거 있으세요?`. `아니` 라고 하면 멈춥니다.
- 전화번호 되묻기에 `응` 하면 번호 안내 + 전화 칩(`followup-tel`).
- `blocks/ara-ai/block.js`: 말하기 창(`#voiceFull`)은 결과 카드 전체 대신 짧은 되묻기만 읽고, 화면 맨 위에 `🗣 …` 로 무슨 말을 하는지 함께 보여 줍니다. 통화(`#callScreen`)도 같은 짧은 응답(`callReply`)을 씁니다.
- 계약: `SHORT_MAX = 90`, `buildVoiceReply`, `affirmativeContinuation`, `packDetailChunks`, `KongCareAra.shortReply`.

## 2) 집 PC AI 두뇌 + 1.2배속 사람 목소리(Supertonic 3) 브리지 — 선택 · 기본 OFF

- `js/voice-bridge.js`: 프로토타입(`prototypes/kongcare-voice-bridge`)의 클라이언트 어댑터를 그대로 탑재 (`KongCareVoiceBridge`, `timeoutMs: 1500`, `failThreshold: 3`, `maxChars: 512`, `historyTurns: 4`).
- `👤 내 설정 > 비서 이름·목소리 > **아라 사람 목소리·AI 브리지 (선택)**` (`#setBridge`)
  - 기본 꺼짐(`#bridgeToggle`). 주소(`#setBridgeUrl`, localhost 또는 사용자가 적은 URL) · 토큰(선택, `#setBridgeToken`) · [연결 테스트] · [브리지 설정 저장].
  - **외부 전송 동의 게이트**: 처음 켤 때 `집 PC로 질문을 보내도 될까요?` 동의 창([네, 집 PC로 보낼게요]/[아니요…])을 거쳐야 켜집니다(`kc.bridgeConsent` · `kc.voiceBridge`).
  - **HTTPS 혼합콘텐츠 경고**: HTTPS 화면에서 `http://` 집 PC 주소는 브라우저가 막으므로 `.bridge-warn` 경고 안내(`https://` 터널 주소 사용).
- 동작(`voiceTurn`): 브리지 ON이고 `POST {url}/talk` 가 **1.5초 안에** 성공하면 Supertonic 3 오디오(OGG/WAV) 재생 + 브리지 공감 응답 사용(화면에 `🏠 집 PC 아라 …` 표시).
- **실패 시 0ms 추가 지연 없이 즉시 로컬 75KB 아라 복귀**: 꺼짐(`disabled`) · 오프라인(`offline`) · 512자 초과(`too_long`) · 타임아웃(`timeout`, 1500ms) · HTTP 오류 · 깨진 JSON · 연속 3회 실패 서킷 열림(`circuit_open`, 60초) → `speakFallback` 으로 로컬 짧은 되묻기 즉시 발화.
- 전송은 `text`(≤512자)와 최근 대화 4턴(각 ≤512자)뿐(허용 키만). 이름·전화번호·기록 없음.

## 3) 여수시 장애인 일자리 · 일일 복지뉴스 (`data/news.json`)

- `data/news.json`: `research/yeosu-disability-jobs-news-20261221/sample_news.json` **20건 정본** 반영(보건복지부 보도자료·공지, 여수시 일자리정보), 기존 키(`updatedAt`, `changeLog`, `news[{date,source,title,money,url}]`) 100% 호환 + 선택 키(`deadline`, `category`, `region`, `summary`, `banner`, `urgent`).
- `🏠 오늘`: `#todayNewsStrip` 1줄 띠(≥44px) — 12.24 마감 최중증 공공일자리 안내 + D-day 배지, 누르면 돈·복지 탭으로 이동.
- `💰 돈·복지`: **오늘의 복지·일자리 소식** 카드(`#todayNewsCard`)
  - `#urgentJobList`: **12.22(화) 마감** 여수시장애인종합복지관 2027 중증장애인 취업연계 인턴제(061-652-5005) · **12.24(목) 18:00 마감** 여수장애인자립생활센터 2027 전남형 권리중심 최중증장애인 공공일자리(061-643-9452) — 공식 출처 원문 링크.
  - `#moneyNewsList`: 공식 20건 카드(분류·지역·마감 배지 · 원문 링크 `target=_blank rel=noopener noreferrer` · QR).
  - 개인정보 입력칸·수집 0 (로그인·가입 없음).
- `scripts/verify.py` `ALLOW_HTTP_HOSTS` 에 `www.yssupport.or.kr`(TLS 미지원 복지관 사이트) 추가.

## 검증 (2026-12-22)

- `python3 scripts/verify.py` → **검증 통과 ✅** (`check_v35` 추가: 버전 3.5.0 · 짧은 되묻기 계약 · 말하기 창 책 읽기 0 · 브리지 설정/동의/혼합콘텐츠 · 뉴스 20건·12.22/12.24·공식 출처).
- `python3 tests/test_v3.py` → **PASS 429/429**, **RED 변이 40/40 격파**, 브라우저 콘솔 오류 0, 외부 도메인 요청 0(테스트용 127.0.0.1 브리지 스텁 제외).
  - 신규 시험: `v35-short-tikitaka`(단위 4 + 브라우저 5) · `v35-bridge-fallback`(단위 5 + 브라우저 12) · `v35-news-jobs`(브라우저 4) · `RED-36`(긴 옛 응답/되묻기 없음) · `RED-37`(브리지 1.5초·서킷·512자 계약) · `RED-38`(뉴스 19건·12.22 누락·비공식 링크·배너).
- 스크린샷 2장: `docs/v35_shots/v35-short-tikitaka.png` · `docs/v35_shots/v35-news-jobs.png`
- 외부 무료 AI 교차검증(GM-01·NV-03, ≤1KB 패킷 1회전): `docs/V35_CROSSCHECK.md`
