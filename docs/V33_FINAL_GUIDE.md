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
- **오늘 한 장 카드(`#todayCard`)**: `🏠 오늘` 최상단. 브랜딩 문구 · 날짜 · 투석일/D-day(`kc.dialysisProfile` 요일·시각 기준) · 이식·검사 D-day(`kc.transplantSchedule`) · 오늘 할 일 3줄 체크(즉시 기기 저장 `kc.todayCheck`) · 원터치 `[🏠 집에 가자]`(→ 콜택시 대본) `[🏥 병원 전화]`(`tel:0616899045`) `[👪 가족]`(→ 가족·보호자 화면) · 119 안내
- **피클식 통화 풀스크린(`#callScreen`)**: 어두운 청록 단색 `#0d3b46`(그라디언트 없음), 좌/우 상단 반투명 원형(`최소화 ‹` / `전체화면 ⤢`), 중앙 흰 아바타(원형) + 비서 이름(`kc.assistantName`, 기본 `아라`) + 큰 타이머 `0:00`, 하단 큰 원형 3개 `스피커(흰 72px)` · `종료(빨강 88px, 가장 큼)` · `음소거(어두움 72px)`. 문맥 인사 TTS → 연속 인식 → 답변 TTS 후 자동 재수신. 최소화하면 하단 통일 바 `📞`로 복귀
- **말하기 전체화면(`#voiceFull`)**: 200px 원형 버튼, 알아들은 말 23.5px, 결과 카드. **조회·기록은 자동**, 호출·발신·전송(콜택시·전화·집에 가자·문자)은 `[네, …할게요]` 확인 1탭(`#vfConfirm`). 하단 통일 바 `🎤` 또는 아라 시트 `🎤 말하기`로 진입

## 3) `👤 내 설정` 통합 · 목소리 3종 · 따뜻한 고지 · 정직한 로컬 표기
- 카드 **6개**: ① 빠른 조정(글자 3단·고대비) ② 초기 세팅(자택·병원·투석 요일·동네 → 저장 시 `바꾸신 대로 화·목·토 알림을 다시 잡았어요`) ③ 비서 이름·목소리 3칩(`차분한 여성`/`믿음직한 남성`/`천천히 또렷` + `🔊 샘플 들어보기` 3~4초, `voiceschanged` 대기, ko-KR 1종이면 말 속도·높낮이로 구분 + 1줄 안내) ④ 가족 초대·보호자 ⑤ 이용 안내(6섹션 전문 `#openGuideInfoBtn`) ⑥ Beta 의견·설치 QR·버전·자세한 설정(`<details>`, 기존 블록 관리·AI 연결·기준표 포함)
- **따뜻한 고지**: "법적 책임을 지지 않습니다"·"면책"·"보장하지 않습니다" 등 차가운 문구 0건. 최초 1회 3줄 안내 + `[확인했어요]` → 이어서 화면 안내 시트. 계산기 결과: `참고로 계산해 본 거예요. 최종 확정은 복지로·주민센터(129)에서 함께 확인해 주세요.` / 체중 기록 저장: `오늘 기록을 저장했어요. 몸이 평소와 다르면 병원 선생님과 함께 확인해 주세요.` / 의료·복지 답변 말풍선: `일상을 돕는 도우미이니, 진료나 혜택 확정은 병원 선생님·주민센터(129)와 함께 확인해 주세요.`
- **브랜딩·정직한 로컬 AI**: 헤더 `신장·투석 환자 전용 AI 에이전트 '아라'`, 첫 인사 `주인님 휴대폰 안에서만 움직여 개인정보가 밖으로 1도 나가지 않는 전용 로컬 AI 비서 아라입니다!`, Q&A `로컬 AI가 뭐야?`, 정직 표기 `내 정보·기록은 휴대폰 안에만 저장(서버 전송 0) / 음성 인식·읽어주기는 휴대폰 기본 음성 기능 이용` (아라 시트 헤더·이용 안내·지식데이터)

## 4) 버전·검증
- `version.json` 3.3.0 · `sw.js` `kongcare-v3.3.0` · `blocks/manifest.json` core·ara-ai·welfare-calc·hospital-link 3.3.0 · `?install=1` QR 불변
- `python3 scripts/verify.py` → **검증 통과 ✅** (v3.3 정적 검사 추가: 5탭/컷/요소/필수 문구/차가운 문구 금지/스타일/지식/버전)
- `python3 tests/test_v3.py` → **298/298 PASS · RED 변이 20/20 격파** (영수증 `tests/receipts/v33_test_receipt_20261221.json`)
  - v3.3 신규: 단위 V33-01~09 + RED-16~20(면책·탭·과장표기·148px·통화배경) + UI v33-ui/today/setup/info/warm/brand/kbd/voice(kbd·voice2·call·voice)
- **비전(눈) 점검 2회전**: 1회전 결함 3건 발견·수정 → ① 아주 크게에서 `지금 화면: <카드 제목>`이 세로로 찌그러져 겹침(가이드 바 제목 줄바꿈 CSS·`gbt-label` nowrap) ② 아주 크게에서 통일 바 입력 칸 글자 잘림(폰트 .68rem·패딩 .35rem) ③ 오늘 카드 이식 일정 병원 코드(`cnuh`) 폴백 매핑. 2회전 재촬영 후 결함 0

## 5) 스크린샷
- 최종 검토용(390×844 @2x): `docs/v33_shots/01-home.png` … `28-guide-info-bottom.png` (26장)
  - `01-home` `02-money-medical` `03-money-living` `04-money-calc` `05-go` `06-hospital-visit` `07-hospital-meds` `08-settings-top` `09-settings-assistant` `10-settings-more` `11-ara-greeting` `12-ara-localqa` `13-ara-warm` `14-voice-full-listening` `15-voice-full-answer` `16-voice-full-confirm` `17-call-screen` `18-call-screen-answer` `19-xlarge-home` `20-xlarge-money` `21-xlarge-hospital` `22-xlarge-settings` `23-xlarge-call` `24-keyboard-open` `25-first-notice` `26-guide-sheet-after-notice` `27-guide-info` `28-guide-info-bottom`
- 시험 자동 캡처: `docs/v3/screenshots/` (v33-01~v33-10, 22a-notice, 35-voice-full, 35b-voice-confirm 등 52장)

## 6) 남긴 관찰(결함 아님)
- 상단 `지금 화면` 안내 바(접기 가능)와 PWA 설치 배너는 v3.2부터의 동작 그대로이며, 가이드 모드가 켜져 있으면 첫 화면에 차지하는 높이가 큽니다(접기 버튼으로 1줄 요약).
- 헤드리스 Chromium에는 한국어 TTS 음성이 없어 설정 화면에 "이 기기에는 한국어 읽어주기 목소리가 없어요" 안내와 비활성 샘플 버튼이 보입니다(실기기에서는 3칩+샘플 동작, 가짜 synth 시험으로 rate/pitch·음성 매핑 확인).
