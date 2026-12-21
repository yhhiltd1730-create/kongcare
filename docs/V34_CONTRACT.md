# 콩케어 플러스 v3.4.0 — 0회전 계약서 (V34_CONTRACT)

- 작성일: 2026-12-21 (KST)
- 기준: `main` `5bcdfc4f` (v3.3.1) · 브랜치 `feat/kongcare-v3-4-tikitaka` · 목표 `Draft PR #7`
- 승인: 김훈 대표 최종 승인(#61345) + 추가 지시 #61348(국민연금 장애연금 1355) + #61374(피클 비서에게 바로 부탁하기)
- 비용: 유료 API **$0**, 외부 전송 0, 새 네트워크 호출 0 (모든 동작은 기기 안에서 끝남)

이 문서는 구현 전에 “무엇을 만들고, 무엇을 합격으로 볼지”를 먼저 못 박는 계약서다. 구현·시험·검증은 모두 이 문서의 절을 인용한다.

---

## 1. 연속 티키타카 통화 (단일 음성 상태기계 + 문맥 기억 + 짧은 통화 응답)

### 1.1 단일 음성 상태기계 (block.js)

- 상태는 오직 4개: `idle` → `listening` → `thinking` → `speaking` → `listening` (통화 종료 시 `idle`).
- 상태 순서(평문): idle → listening → thinking → speaking → listening.
- 상태는 `setVoiceState(next)` **한 곳**에서만 바꾼다. 화면에는 `#callScreen[data-voice-state]`와 `document.body[data-voice-state]`로 반영하고, `ara:voice-state` 이벤트를 낸다(app.js가 받아 `html[data-voice-state]`·`#callStatus[aria-live]`를 동기화).
- 상태별 통화 상태 문구: `idle` "통화 중" · `listening` "말씀하세요…" · `thinking` "생각하고 있어요…" · `speaking` "아라가 말하는 중…".
- **한 번의 대화 루프(계약 타이밍)**:
  1. `listening` — `SpeechRecognition`(`ko-KR`, `continuous=true`) 시작.
  2. 결과 수신(`onresult`) → `thinking` — `stopRec(true)`(인식 중지·`abort`) → 엔진 응답 계산 → 말풍선 표시.
  3. `200ms` 뒤 `speak()` — TTS(`speechSynthesis.speak`)로 통화용 짧은 답변 발화, 상태 `speaking`.
  4. 발화 종료(`onend`) **또는 무음 1.5초 failsafe**(`onstart`가 1.5초 안에 오지 않으면 발화를 건너뜀) → `250ms` 뒤 **자동 재듣기 `listening`**.
  5. 결과 없이 `onend`(Android Chrome은 `continuous=true`여도 한 번 말하거나 조용해지면 `onend`) → `250ms` 뒤 자동 재시작. 1.2초 내 조기 종료가 6초 안에 4회 연속이면 [글로 물어보기]로 안내.
- 기존 v3.3.1 수리 유지: 클릭 제스처 안의 첫 인사 즉시 발화(지연 ≤150ms), 발화 전 인식 정지, 필요할 때만 `cancel` + 80ms 간격, 마이크 차단(`not-allowed`) 원인 표시 + [글로 물어보기], `cancel→speak` 80ms(비통화)/200ms(통화 답변).
- **절전 복귀**: 문서가 `hidden → visible`로 돌아오면, 통화 중이고 음소거가 아닐 때 멈춘 인식/발화를 정리하고 200ms 뒤 자동으로 `listening`을 다시 시작한다(멈춘 채 남지 않음).
- **터치 지연**: 손가락이 늦게 떨어져 `click`이 400ms 늦게 와도 클릭 핸들러의 발화 잠금 해제·인식 시작이 그 클릭 시점 기준으로 동작하고, 중복 탭으로 인식이 두 번 시작되지 않는다.

### 1.2 직전 대화 문맥 기억 (ara.js 엔진 + block.js)

- 문맥 객체 키(계약): `lastTopic`, `lastIntent`, `lastTel`, `lastPlace` (+ 기존 `lastItemId`, 내부 `lastSummary`, `lastTitle`, `lastTelLabel`).
- `engine.ask(q, ctx)`는 응답을 돌려주기 전에 `ctx`를 갱신하고 `resp.context = { lastTopic, lastIntent, lastTel, lastPlace, lastItemId }` 스냅샷을 붙인다.
  - `lastTopic`: 마지막으로 다룬 항목 id(`yeosu-kidney` 등) 또는 전역 주제(`taxi`, `destination`, `dialysis`).
  - `lastIntent`: 마지막 응답 의도(`summary`, `docs`, `money`, `eligibility`, `deadline`, `caution`, `where`, `contact`, `taxi`, `destination` 등).
  - `lastTel`: 응답의 전화 칩 → `where` → 문단·안내 순으로 찾은 전화번호(숫자·하이픈).
  - `lastPlace`: 목적지 응답의 장소 이름(예: `여수한국병원`, `쌍봉동 주민센터`).
- 이어 말하기(문맥 후속) 인식(문맥이 비어 있으면 동작하지 않음):
  - 다시 말해 달라: "그거 다시 말해 줘", "다시 말해 줘", "방금 뭐라고 했어?" → `intent='followup-replay'`, 직전 답변 요약을 다시 보여 주고 통화에선 다시 읽어 준다.
  - 전화/번호: "거기 전화해 줘", "방금 번호 뭐야?", "그 번호 알려줘" → `intent='followup-contact'`, `lastTel`이 있으면 그 번호와 `tel:` 칩, 없으면 직전 항목의 `contact` 응답.
  - 주제 유지 후속 질문: "거기 서류 뭐 필요해?", "거기 얼마 받아?", "그거 마감 언제야?" → 직전 항목의 `docs`/`money`/`deadline` 등으로 답한다.
  - 장소: "거기 어디야?"(직전 `lastPlace`) → 장소 안내.
- 예시 3턴(시험 고정): ① "콜택시 알려줘" → `taxi`, `lastTel=1588-0199` ② "거기 전화해 줘" → `followup-contact`, 1588-0199 ③ "방금 번호 뭐야?" → `followup-contact`, 1588-0199.
- 예시 3턴(항목): ① "여수시 신장장애인 의료비 지원" ② "거기 서류 뭐 필요해?" → `docs` ③ "그거 다시 말해 줘" → `followup-replay`.
- 예시 2턴(목적지): ① "여수한국병원 가자" → `destination`, `lastPlace=여수한국병원`, `lastTel=061-689-9045` ② "거기 전화해 줘" → 061-689-9045.

### 1.3 짧고 다정한 통화 응답 (`callReply`)

- 엔진이 모든 응답에 `resp.callReply`를 붙이고, `KongCareAra.callReply(resp)`로도 얻을 수 있다.
- 통화 모드의 TTS는 긴 설명문(`buildSpeechText`) 대신 **`callReply` 1~2문장(≤120자)** 만 읽는다. 글 말풍선·결과 카드는 기존처럼 전체 내용을 보여 준다.
- `callReply`는 핵심 숫자·날짜·전화번호를 반드시 포함한다(예: 에너지바우처 마감 → "12월 31일", 장애인연금 금액 → "439,700원", 콜택시 → "1588-0199").
- 응급(119)·의료 가드레일은 통화에서도 최우선의 짧은 안내를 읽는다.

---

## 2. 심플·세련된 말하기 창 (`#voiceFull`, #61325)

- 투박한 **200px 쨍한 노란 원형 버튼 제거**(`width:200px; height:200px; background:#ffd400` 잔존 시 `scripts/verify.py`가 실패). 짙은 청록 바탕에 어울리는 전축 레벨 미터로 정돈한다.
- **디자인 폴리싱 (지시 #61970)**:
  - 통화·말하기 화면의 밋밋한 흰 동그라미 캐릭터를 **작고 아담한 60px(56~64px) + 민트·청록·코랄 볼터치 입체 그라데이션 SVG**(`kcBodyCall`/`kcBodyVf`, `kcCheekCall`/`kcCheekVf`)로 개조하고, 화면 한가운데를 비워 **상단(제목 아래·헤더 상단 중심)** 으로 올린다.
  - 중앙의 투박한 **노란 정지 네모(`.vf-big-stop`) 제거**. 대신 `.vf-eq` **7개 슬림 막대(`.eq-bar`)** 전축 오디오 레벨 미터를 중앙 핵심 시각으로 배치한다.
    - `listening` → `@keyframes vfEqListen`, `speaking` → `@keyframes vfEqSpeak`, `thinking` → `@keyframes vfEqThink`. 막대마다 다른 `animation-duration`/`animation-delay`로 출렁임이 자연스럽고, 통화 화면(`.call-eq`)도 같은 상태로 반응한다.
    - 멈추기/닫기는 하단 `.vf-actions` 버튼(`#vfToggle`·`#vfDone`, 최소 3.5rem = 56dp 이상, 대비 7:1 이상)으로 심플하게 유지.
  - 배경은 어두운 청록 단색 계열(`#0c2f3a`), 쨍한 노란 면 최소화. 확정 버튼(`.vf-confirm`)도 절제된 골드(`#e6c77a` 계열)와 어두운 글자로 조화.
- 활자·대비: **말하기 창(`#voiceFull`)의 상태·알아들은 말·결과 본문 20px**(`.vf-status`/`.vf-heard`/`.vf-res-p`/`.vf-res-li` = 20px; 앱 전체 기본 본문 18px는 기존 그대로 유지), 본문/상태 대비 **7:1 이상**(WCAG AAA). 버튼 아이콘·파동은 장식(`aria-hidden`).
- `#voiceFull` 구조(제목·닫기·상태·알아들은 말·결과·확인/닫기 버튼)와 “조회·기록 자동, 호출·발신은 확인 1탭” 원칙은 유지.

### 2.1 상단 작은 컬러 캐릭터 + 전축 이퀄라이저 (지시 23:14 · #61970)

- 말하기 창(`#vfCritter`)과 통화 화면(`#callCritter`) **상단**에 작은 컬러 캐릭터를 둔다. 순수 SVG(민트·청록 그라데이션 몸통, 코랄 볼터치, 새싹 · 상태별 표정) + CSS 애니메이션만 사용, 외부 이미지 0·추가 용량 0.
- 장식 전용(`aria-hidden="true"`, `pointer-events:none`), 텍스트·버튼을 가리지 않는다. 캐릭터 60px(≥ 56dp)·본문 20px·대비 7:1 유지.
- 상태별 미세 동작(클래스 `idle`/`listening`/`thinking`/`speaking` + `data-voice-state`):
  - `idle`: 조용한 숨쉬기(`kcBreathe`) + 눈 깜빡임(`kcBlink`).
  - `listening`: 고개 끄덕임(`kcNod`) + 잔잔한 파동 링(`kcCritterWave`, 민트).
  - `thinking`: 살짝 기울이며(`kcTilt`) 빠른 깜빡임(`kcBlinkFast`)·입 오므림.
  - `speaking`: 입 움직임(`kcTalk`) + 부드러운 파동 링(절제된 골드).
- 전축 이퀄라이저: 말하기 창 중앙 `.vf-eq` 7막대(`vfEqListen`/`vfEqSpeak`/`vfEqThink`), 통화 화면 `.call-eq` 7막대도 같은 상태에 반응.
- `prefers-reduced-motion: reduce`에서 모든 캐릭터·파동·이퀄라이저 애니메이션을 끈다.
- 시험: 상태가 바뀔 때 `#callCritter`/`#vfCritter`의 `data-voice-state`와 `idle/listening/thinking/speaking` 클래스가 따라 바뀌는지(`v34-critter`), 이퀄라이저 상태별 keyframe·막대 수·상단 배치가 맞는지(`v34-eq`) 검증한다.

### 2.2 은은한 청록·민트 인체공학 팔레트 (지시 23:15 — 색 선택 근거)

- 문제: 흰/연회색 바탕 + 검은 글씨만 있어 층위가 없고 눈이 부심.
- 원칙: **청록 하나의 축**을 중심으로 명도 단계를 만들고, 강조색(주의·호출)만 절제해 포인트. 어르신 시력(노안·백내장 대비 민감)을 위해 순백 면적을 최소화하고 순검정 대신 진한 청록먹을 쓴다. 형광·고채도 색 금지.
- 적용 값(기본 모드, 고대비 모드는 기존 흑백·노랑 유지):
  - 배경 `#EDF6F4` · 깊은 배경 `#E0EFEB` · 카드면 `#F4FAF9`(순백 #FFF 대체) · 구분면 `#E9F4F1`
  - 글자 `#12292A`(진한 청록먹) · 보조 `#24403F` · 뮤트 `#3D5756`
  - 구분선 `#D2E4E0` · 강한 선 `#96B9B3` · 선택/브랜드 옅은 면 `#E0F1ED`/`#CDE7E1` · 링크 `#0D5A72`
  - 말하기·통화(짙은 청록) 배경 `#0C2F3A` · 상태 글자 `#DFF2EC` · 본문 `#F4FBF9` · 절제 골드 `#E6C77A`
- 대비 실측(WCAG, 기준 **7:1 이상** — `scripts/verify.py`가 매 실행마다 계산해 로그에 출력):
  - 본문 `#12292A` on 카드면 `#F4FAF9` = **14.45:1** · on 배경 `#EDF6F4` = **13.87:1**
  - 보조 `#24403F` on `#F4FAF9` = **10.58:1** · 뮤트 `#3D5756` on `#F4FAF9` = **7.38:1** · on `#EDF6F4` = **7.08:1**
  - 링크 `#0D5A72` on `#F4FAF9` = **7.31:1**
  - 말하기 상태 `#DFF2EC` on `#0C2F3A` = **12.17:1** · 본문 `#F4FBF9` = **13.49:1** · 골드 `#E6C77A` = **8.64:1**
  - 확정 버튼 글자 `#0A2320` on 골드 `#E6C77A` = **10.06:1**
- 적용 범위: `:root` 토큰 교체로 카드·목록·탭바·패널·시트·하단 바 전반에 옅은 민트 틴트가 깔리고, 카테고리 아이콘도 청록 축의 옅은 틴트(#E2F0F2·#E6F3EE·#E0EFF5·#E4F1EE·#E8F4ED)로 통일. 주의·호출(종료 빨강, 경고 골드)만 절제해 유지.

---

## 3. 국민연금 장애연금 (국민연금공단 1355) — #61348

- `data/info.json`에 항목 `nps-disability` 추가(`cat: care`, 돈·복지 > 생활비·연금 “연금 · 서비스”에 카드로 노출), `data/ara_knowledge.json`에 `nps-disability` 지식 추가(별칭: 국민연금 장애연금·국민연금·장애연금·국민연금공단·1355·일시보상금·국민연금).
- 반드시 담을 팩트(공식 기준, 개인별 액수는 확인 필요/1355 상담):
  1. 기초 **장애인연금**(보건복지부, 소득·중증 기준)과 **별개**인 **국민연금공단(1355)의 장애연금**.
  2. 국민연금 가입 중 질병·부상(초진일 요건 충족)으로 완치 후에도 장애가 남을 때 **1~3급은 매월 연금**, **4급은 일시보상금** 지급.
  3. **만성신부전·투석** 등 신장장애도 심사 대상이 될 수 있음.
  4. 문의·신청: 국민연금공단 고객센터 **1355**(유료) 또는 지사 방문 / 국민연금공단 누리집.
  5. 장애인연금과의 수급 가능 여부는 개인 소득·가입이력에 따라 다르므로 **1355·129 동시 확인** 안내. 개인별 액수는 지어내지 않고 “확인 필요 / 1355 상담”.
- 아라 응답: “국민연금 장애연금 얼마 받을 수 있어?”, “장애연금 신청 어디서 해?” 등에서 `nps-disability`로 매칭되고, `contact` 의도에는 `1355` 전화 칩을 준다. “장애인연금 얼마 받아?”는 기존 `pension`(장애인연금)으로 유지된다.

---

## 4. [피클 비서에게 바로 부탁하기] 원터치 연동 — #61374

- 노출 위치:
  1. **돈·복지(서류 준비)**: `#page-money`의 “서류 준비” 카드(`#pickleDocSection`) 안 `#pickleDocBtn`. 요청 문구 `정부24 장애인증명서·건보 서류 발급 도와주세요`.
  2. **콜·외출(콜택시)**: `#page-go`의 “콜택시 · 피클 비서” 카드(`#pickleTaxiSection`) 안 `#pickleTaxiBtn`. 요청 문구 `여수 바우처택시 1588-0199 호출 도와주세요`.
- 버튼 클릭 시(2중 안전장치 — 절대 무반응 먹통 금지):
  1. 요청 문구를 클립보드에 자동 복사 시도(`navigator.clipboard.writeText`, 실패 시 `execCommand('copy')` 폴백 + 토스트).
  2. `pickle://` 앱 열기 시도(숨김 링크 클릭, 시도 기록 `window.__kcLastPickleTry`).
  3. **1.2초(1200ms)** 뒤에도 페이지에 머물러 있으면(문서가 `hidden`이 아니면) 안내 시트를 부드럽게 띄운다:
     - 제목: `피클 앱이 열리지 않았나요?`
     - 본문: `피클 앱이 열리지 않았나요? 아래에서 피클 설치하거나 요청 문구를 붙여 넣어 바로 부탁할 수 있어요!`
     - 요청 문구 표시 + [요청 문구 다시 복사] + [피클 설치 — Play 스토어에서 찾기] 공식 링크 + 닫기.
  4. 앱이 열려 문서가 `hidden`이 되면 안내 시트를 띄우지 않는다.

---

## 5. 5대 실기 QA 게이트

1. **시니어 발화 20문장 회귀**: 60~70대 어르신이 말하듯 호칭 오인식·짧은 말·존댓말·오타를 섞은 20문장을 엔진에 넣어 의도·항목·문구·가드레일이 전부 맞고 `callReply`가 1~2문장인지 확인.
2. **연속 티키타카 3턴 문맥 시험**: 위 1.2의 3개 시퀀스를 단위(엔진)+브라우저(통화 모드 실제 `onresult` 3연속)에서 확인. 3턴 모두 통화가 끊기지 않고 `listening→thinking→speaking→listening` 루프가 이어진다.
3. **단일 상태기계 전이 시험**: 상태 로그(`getVoiceStateLog()`)에 허용된 4개 상태만 등장하고, 한 턴의 전이가 `listening → thinking → speaking → listening` 순서로 일어나며 `#callScreen[data-voice-state]`·`document.body[data-voice-state]`가 일치.
4. **RED 결함주입 5종**(각 결함을 일부러 심으면 시험이 반드시 실패해야 하고, 고친 코드에서는 통과):
   - `RED-28 (getVoices()===0)`: 한국어 음성 0개여도 통화 답변 TTS·듣기 루프가 멈추지 않고, 설정 화면은 정직한 0종 안내.
   - `RED-29 (느린 응답)`: TTS가 `onstart/onend` 없이 늦게 먹통이어도 1.5초 무음 failsafe로 250ms 뒤 재듣기로 복귀(무한 대기 0).
   - `RED-30 (권한거부)`: `not-allowed`면 원인 표시 + 음소거 + 큰 [글로 물어보기] + 통화 안전 종료(먹통 0).
   - `RED-31 (절전복귀)`: `hidden → visible` 복귀 시 멈춘 인식/발화를 정리하고 자동 재듣기(멈춘 채 남으면 실패).
   - `RED-32 (터치지연)`: `pointerdown` 후 400ms 늦은 `click`에서도 클릭 시점 기준 ≤150ms 발화 잠금 해제·시작, 중복 시작 0(무반응이면 실패).
5. **Fake 스텁 한계 정직 표기 + 실기기 5분 스모크**: `docs/REAL_DEVICE_SMOKE.md`에 헤드리스 Chromium·가짜 SpeechRecognition/speechSynthesis 스텁이 증명하는 것/못 하는 것(실제 마이크·실제 TTS 음색·실제 절전·실제 `pickle://` 앱 핸들러·실제 터치 지연)을 나누고, S23 Ultra 등 실기기에서 5분 안에 확인할 체크리스트(1~12항)를 적는다.

- `docs/REAL_DEVICE_SMOKE.md`에 **Fake 스텁 한계 정직 표기**(헤드리스 Chromium·가짜 SpeechRecognition/speechSynthesis가 증명하는 것/못 하는 것)와 실기기 **5분 스모크** 체크리스트 12항을 둔다.

### 계약의 한계(정직)
- 헤드리스 시험은 가짜 SpeechRecognition/SpeechSynthesis로 **상태 전이·타이밍·문맥·복구 로직**을 검증한다. 실제 통신사 음성 서비스의 인식률, 실제 Android Chrome의 마이크 점유, 실제 `pickle://` 설치 여부는 실기기 스모크에서만 확인된다.
- 개인별 국민연금 장애연금 액수·수급 여부는 공개 규칙으로 단정하지 않고 1355·129 확인으로 안내한다.

---

## 6. 합격 기준 (Definition of Done)

- `python3 scripts/verify.py` 통과(v3.4 검사 포함).
- `python3 tests/test_v3.py` 전건 PASS(기존 333 + v3.4 신규 ≥ 20), RED 변이 전건 격파(기존 27 + 신규 5 = 32/32).
- 실패 0, 브라우저 콘솔 오류 0, 외부 도메인 요청 0.
- 제작자와 분리된 외부 무료 AI(GM-01 Gemini Flash-Lite, NV-03 등, $0) **블라인드 교차검증 PASS(P0=0, P1=0)** — 결과 `docs/V34_CROSSCHECK.md` 기록.
- 대표 스크린샷 3장 `docs/v34_shots/` 저장, `Draft PR #7` 개설(`main` 직접 푸시 금지).
