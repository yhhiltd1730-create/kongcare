# 콩케어 플러스 v3.3.0 최종판 — 구현·검증 정리 (2026-12-21)

브랜치: `feat/kongcare-v3-2-carepack` (PR #5, Draft) · 기준 커밋: `96d21d0` 위에 이어서 작업
정본: `research/kongcare-5tab-council-20261221/REPORT.md`(§8·§3~§4) · `drafts/kongcare_v3_3_final_spec_20261221.md`

## 1) 하단 5탭 개편 + 공간 탈수 (148px 이하)
- 7탭 → **5탭**: `🏠 오늘` · `💰 돈·복지` · `🚕 콜·외출` · `🏥 병원·약` · `👤 내 설정` (`#tab-home/money/go/hospital/settings`, 5열 그리드)
- 라벨 크기: 기본 **15px** / 아주 크게(`data-font="xlarge"`) **18px**. 아이콘 22px/26px, 버튼 50px/58px, 터치 폭 69px↑
- 하단 고정 영역 실측: 기본 **124px**(탭 60 + 통일 바 56 + 여백) / 아주 크게 **146px** (≤148px) — JS `measureChrome()`이 `--dock-h/--tab-h/--bottom-chrome`을 실측해 반영
- `viewport` `interactive-widget=resizes-content` + `visualViewport` 이중 빼기 방지: 키보드(레이아웃 축소·vv 축소)일 때만 `body.kbd-open` → 5탭 숨김, 통일 바만 키보드 위로(입력칸 확장, `--kb-h` 0px일 때 transform 0으로 이중 이동 없음)
- **컷 3종**: 상시 3줄 고지(`#araFoot`·`#ruleDisclaimer`·Beta 문단) 제거 → 최초 1회 3줄 안내(`#noticeBack`)로 대체, 중복 아라 진입점 3곳(앱바 `#araBtn`·히어로 타일·가이드 질문줄 `#guideBarAskForm`) 삭제, 홈 중복 타일(`#speedGrid`·`feature-row`·`#betaHomePanel`) 제거. 앱바엔 글자 크기 버튼(`#fontBtn`) 1개만. 고대비(`#contrastBtn`)·설치 QR은 `👤 내 설정`
- 탭 별칭 유지: `today→home`, `medical/living/calc→money`, `transport→go`, `care→money`, `app→settings` (기존 카드·가이드 링크 호환)

## 2) 킬러 2가지
- **오늘 한 장 카드(`#todayCard`)**: `🏠 오늘` 최상단. 브랜딩 문구 · 날짜 · 투석일/D-day(`kc.dialysisProfile` 요일·시각 기준) · 이식·검사 D-day(`kc.transplantSchedule`) · 오늘 할 일 3줄 체크(즉시 기기 저장 `kc.todayCheck`) · 원터치 `[🏠 집에 가자]`(→ 콜택시 대본) `[🏥 병원 전화]`(저장한 병원 이름·`hospitalTel` 사용, 비어 있고 한국병원일 때만 `tel:0616899045`) `[👪 가족]`(→ 가족·보호자 화면) · 119 안내
- **피클식 통화 풀스크린(`#callScreen`)**: 어두운 청록 단색 `#0d3b46`(그라디언트 없음), 좌/우 상단 반투명 원형(`최소화 ‹` / `전체화면 ⤢`), 중앙 흰 아바타(원형) + 비서 이름(`kc.assistantName`, 기본 `아라`) + 큰 타이머 `0:00`, 하단 큰 원형 3개 `스피커(흰 72px)` · `종료(빨강 88px, 가장 큼)` · `음소거(어두움 72px)`. 문맥 인사 TTS → 연속 인식 → 답변 TTS 후 자동 재수신. 최소화하면 하단 통일 바 `📞`로 복귀
- **말하기 전체화면(`#voiceFull`)**: 200px 원형 버튼, 알아들은 말 23.5px, 결과 카드. **조회·기록은 자동**, 호출·발신·전송(콜택시·전화·집에 가자·문자)은 `[네, …할게요]` 확인 1탭(`#vfConfirm`). 하단 통일 바 `🎤` 또는 아라 시트 `🎤 말하기`로 진입

## 3) `👤 내 설정` 통합 · 목소리 3종 · 따뜻한 고지 · 정직한 로컬 표기
- 카드 **6개**: ① 빠른 조정(글자 3단·고대비) ② 초기 세팅(자택·병원·병원 전화번호`#setHospitalTel`·투석 요일·동네 → 저장 시 `바꾸신 대로 화·목·토 알림을 다시 잡았어요`) ③ 비서 이름·목소리 3칩(`차분한 여성`/`믿음직한 남성`/`천천히 또렷` + `🔊 샘플 들어보기` 3~4초, `voiceschanged` 대기, ko-KR 1종이면 말 속도·높낮이로 구분 + 1줄 안내) ④ 가족 초대·보호자 ⑤ 이용 안내(6섹션 전문 `#openGuideInfoBtn`) ⑥ Beta 의견·설치 QR·버전·자세한 설정(`<details>`, 기존 블록 관리·AI 연결·기준표 포함)
- **따뜻한 고지**: "법적 책임을 지지 않습니다"·"면책"·"보장하지 않습니다" 등 차가운 문구 0건. 최초 1회 3줄 안내 + `[확인했어요]` → 이어서 화면 안내 시트. 계산기 결과: `참고로 계산해 본 거예요. 최종 확정은 복지로·주민센터(129)에서 함께 확인해 주세요.` / 체중 기록 저장: `오늘 기록을 저장했어요. 몸이 평소와 다르면 병원 선생님과 함께 확인해 주세요.` / 의료·복지 답변 말풍선: `일상을 돕는 도우미이니, 진료나 혜택 확정은 병원 선생님·주민센터(129)와 함께 확인해 주세요.`
- **브랜딩·정직한 로컬 AI**: 헤더 `신장·투석 환자 전용 AI 에이전트 '아라'`, 첫 인사 `안녕하세요, 콩케어 도우미 아라예요. 내 기록은 이 휴대폰 안에만 저장되고, 복지 정보는 이 앱에 들어 있는 자료로만 쉽게 설명해 드려요. 말하기·읽어주기는 휴대폰 기본 음성 기능을 이용해요. …`(과장 로컬 표기·`주인님` 호칭 0), Q&A `로컬 AI가 뭐야?`, 정직 표기 아라 헤더 `내 기록은 휴대폰에만 저장 · 말하기·읽어주기는 휴대폰 기본 음성 기능` + 이용 안내·지식데이터 전문 `내 정보·기록은 휴대폰 안에만 저장(서버 전송 0) / 음성 인식·읽어주기는 휴대폰 기본 음성 기능 이용`

## 4) 버전·검증 (3회전 백지 적대 검토·탈수 반영)
- `version.json` 3.3.0 · `sw.js` `kongcare-v3.3.0` · `blocks/manifest.json` core·ara-ai·welfare-calc·hospital-link 3.3.0 · `?install=1` QR 불변
- `python3 scripts/verify.py` → **검증 통과 ✅** (v3.3 정적 검사 추가: 5탭/컷/요소/필수 문구/차가운 문구·과장·낡은 표기 금지/수리 코드/스타일/지식/버전)
- `python3 tests/test_v3.py` → **311/311 PASS · RED 변이 26/26 격파** (영수증 `tests/receipts/v33_test_receipt_20261221.json`)
  - v3.3 신규: 단위 V33-01~09 + RED-16~26(면책·탭·과장표기·148px·통화배경 + r1: 과장인사·기본접힘·병원번호·가짜성공·스피커끔·낡은안내) + UI v33-ui/today/setup/info/warm/brand/kbd/voice(kbd·voice2·call·voice)
- **1회전 (백지 코드·정적·보안·법적 경계 — 무료 AI 3종, $0)**: NV-01 `qwen/qwen4-35b-a3b` · NV-03 `poolside/laguna-xs-2.1` · GM-01 `gemini-3.5-flash-lite`(+비전) → 발견 결함 수리:
  ① 아라 첫 인사 `개인정보가 밖으로 1도 나가지 않는` 과장·`주인님` 호칭 → 정직·따뜻한 소개(말하기는 휴대폰 기본 음성 기능) ② 사진 저장 실패(localStorage quota)를 `저장했어요`로 속임 + 12장 초과 조용한 삭제 → 저장 결과 확인·실패/오래된 사진 삭제 안내 ③ 오늘 카드 `병원 전화` 하드코딩(061-689-9045) → 저장한 병원 이름·`hospitalTel` 사용, 초기 세팅에 `투석 병원 전화번호 (선택)` 추가 ④ 통화 답변 TTS(`speakResponse`) 안전 타이머 없음 + 스피커 꺼짐 중에도 TTS 재생 → 안전 타이머·스피커 존중 ⑤ 통화 중 마이크 `아니요` → 통화 종료만 됨 → `글로 물어보세요` 안내 + 아라 시트 복귀 ⑥ `앱 정보 → 블록 관리`·`[설치·정보]`·`추후 자동 판독`·`기기 내 안전 보관` 등 낡은 안내·약속·과장 정리(내 설정 → 자세한 설정 경로) ⑦ Beta 말로 남기기 `이 기기에서 글자로 바뀌어` → `휴대폰 기본 음성 인식 기능이 글자로 바꿔` ⑧ 말하기 전체화면 결과에서 같은 말 중복 표시(`알아들었어요: “…”` + 큰 글씨) 정리 ⑨ `여수시청 대표번호 확인 중` → `아직 확인하지 못했어요…129·시 누리집` ⑩ 답변 칩 `c.text` 무시 수정
- **2회전 (60~70대 어르신·보호자 탈수 + 390×844 비전 재검증 — NV-03·GM-01 비전 + 직접 이미지 점검)**:
  ① 상단 `지금 화면` 안내 바 기본 펼침(기본 105px·아주 크게 205px, 오늘 카드 가시 61~276px) → 기본 1줄 접힘(제목·[펼치기], 도구는 펼친 안에서) · 실측 기본 72px·아주 크게 93px · 오늘 카드 가시 548px·478px ② 아라 시트 헤더 3줄 표기+이름 버튼 270px → 제목 줄에 이름 버튼 인라인·1~2줄 정직 표기 ③ 빠른 질문 칩 6개 4줄(234px) → 후속 질문 2개·관련 1개로 줄여 4개 3줄(176px), 가로 스크롤·잘림 0 ④ 맞지 않는 반복 따뜻한 고지 박스(파란 배경·3줄) → 얇은 왼줄 안내(배경 제거) ⑤ 오늘 카드 `병원 전화` 번호 줄바꿈(061-/689-9045) → 번호 `nowrap` ⑥ 가이드 도구 최소 터치 44px↑·`119` 링크 44px↑
- **3회전 (최종 게이트)**: verify 통과 + 311/311 PASS + RED 26/26 + 이종 무료 AI 최종 `PASS (P0=0, P1=0)` — 아래 §6.

## 5) 스크린샷
- 최종 검토용(390×844 @2x): `docs/v33_shots/01-home.png` … `31-guide-bar-expanded.png` (31장, 2026-12-21 2회전 수리 후 재촬영)
  - `01-home` `02-money-medical` `03-money-living` `04-money-calc` `05-go` `06-hospital-visit` `07-hospital-meds` `08-settings-top` `09-settings-assistant` `10-settings-more` `11-ara-greeting` `12-ara-localqa` `13-ara-warm` `14-voice-full-idle` `15-voice-full-listening` `16-voice-full-answer` `17-voice-full-confirm` `18-call-screen` `19-call-screen-answer` `20-voice-settings-3` `21-xlarge-home` `22-xlarge-money` `23-xlarge-hospital` `24-xlarge-settings` `25-xlarge-call` `26-keyboard-open` `27-first-notice` `28-guide-sheet-after-notice` `29-guide-info` `30-guide-info-bottom` `31-guide-bar-expanded`
  - 대표 추천 5장: `01-home.png` · `11-ara-greeting.png` · `16-voice-full-answer.png` · `18-call-screen.png` · `21-xlarge-home.png`
- 시험 자동 캡처: `docs/v3/screenshots/` (v33-01~v33-10, 22a-notice, 35-voice-full, 35b-voice-confirm 등 52장)

## 6) 남긴 관찰(결함 아님)
- 상단 `지금 화면` 안내 바는 이제 기본 1줄 접힘이며 [펼치기]를 누르면 설명·1·2·3 순번·소리로 듣기·자동 읽기가 펼쳐집니다. 가이드 모드가 켜져 있으면 탭 이동 때 안내 시트가 자동으로 뜹니다(내 설정 > 자세한 설정에서 끌 수 있음).
- 헤드리스 Chromium에는 한국어 TTS 음성이 없어 설정 화면에 "이 기기에는 한국어 읽어주기 목소리가 없어요" 안내와 비활성 샘플 버튼이 보입니다(실기기에서는 3칩+샘플 동작, 가짜 synth 시험으로 rate/pitch·음성 매핑 확인).
- 아주 크게 설정 화면의 `여수 한국병원 시범 테스트 · Beta` 배지는 접근성 띠이며 자세한 설정에서 끌 수 있습니다.
