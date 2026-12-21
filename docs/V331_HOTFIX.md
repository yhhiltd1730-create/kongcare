# 콩케어 v3.3.1 핫픽스 (2026-12-21)

실기기(S23 Ultra) 신고 4건을 바로잡은 패치입니다. 유료 API $0, 외부 전송 0.

| 신고 | 증상 | 수리 |
|---|---|---|
| #61031 | 카카오톡 인앱 브라우저에서 음성(TTS)·마이크가 막힘 | 카톡/인앱 UA 감지 → 상단 큰 노란 안내 바 + `intent://kongcare.vercel.app/#Intent;scheme=https;package=com.android.chrome;end` 원터치 [크롬으로 열기] + 닫기 |
| #61052 | Android Chrome 실기기에서 음성 입출력이 먹통 | ① 클릭 제스처 안에서 `speechSynthesis.speak()` 즉시 발화(잠금 해제) ② 필요할 때만 `cancel` + 80ms 간격 ③ 발화 전 `SpeechRecognition` 정지, `onend` 뒤 재시작 ④ `onstart` 1.5초 failsafe ⑤ 통화 중 `onend` 250ms 자동 재시작 ⑥ 오류 원인 상태 표시 |
| #61065 | 전화기(통화) 버튼을 눌러도 반응 없음 | 하단 통화·마이크 버튼 문서 위임 폴백(`onAraFallbackAction`) + 아라 블록 자동 재로드(`recoverAraBlock`) + manifest 2.5초 타임아웃·기본 목록 폴백 + Safety bind(`onEl`) |
| #61086 | 통화 화면·타이머는 올라가는데 "말씀하세요…"만 뜨고 대화 0 | 첫 인사 동기 발화, TTS 무응답 시 1.5초 만에 바로 듣기, `rec.onend` 250ms 재시작, 연속 4회 조기 종료 시 [글로 물어보기] 안내 |
| #61097 | 아라 말투가 딱딱한 AI 같음 | 미인식 안내를 따뜻한 구어체로(제목 "그건 제가 잘 모르는 내용이에요"), Google/Samsung 자연 한국어 음성 우선, 자연스러운 rate/pitch(0.93/1.03 · 0.93/0.9 · 0.85/1.0) |
| (호칭) | "아리야"라고 부르면 "제가 아는 목록에 없어요"로 끊김 | `ara.js` 호칭·인사 파서: 아라야·아리야·알라·하라·아라·여보세요·누구야 → "네, 저 아라예요!" 반가운 응답 + 다음 질문 대기. "아리야 에너지바우처 마감 언제야?"처럼 뒤에 질문이 붙으면 호칭만 걷어 내고 답변. 비서 이름을 바꾼 경우(예: 콩이)도 인식 |

## 부가 수리

- **Service Worker**: `CACHE = 'kongcare-v3.3.1'`, `VERSION = '3.3.1'`. JS·CSS·blocks 도 `networkFirst` 로 변경해 구버전 캐시 JS가 새 HTML과 섞이는 현상(통화 버튼 무반응의 유력 원인)을 차단.
- **통화 화면**: 음성 미지원·마이크 차단·계속 멈춤일 때 큰 **[글로 물어보기]** 버튼 → 통화를 안전하게 끝내고 아라 글 입력 시트로 이동. `requestFullscreen()` 실패는 조용히 무시해 통화 흐름을 막지 않음.
- **최초 3줄 고지**: `NOTICE_VERSION = '3.3.0'` 유지 — 패치 업로드 때 다시 뜨지 않음.

## 검증 (2026-12-21)

- `python3 scripts/verify.py` → 검증 통과 ✅ (v3.3.1 항목 추가)
- `python3 tests/test_v3.py` → **PASS 333/333**, RED 변이 27/27 격파, 브라우저 콘솔 오류 0, 외부 요청 0
- 신규 브라우저 시험: `v331-kakao`(2) · `v331-android`(11) · `v331-call`(2) · `v331-name`(1) · 단위 `V331-01~05`
- 스크린샷: `docs/v3/screenshots/v331-01-kakao-bar.png`, `v331-02-call-consent.png`, `v331-03-call-arise-answer.png`
