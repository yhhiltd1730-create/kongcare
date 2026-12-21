# 콩케어 v3.4.1 핫픽스 (2026-12-22)

실기기(S23 Ultra) 테스트(#62190 + 첨부 2장)에서 적발된 3대 실사용 버그를 바로잡은 패치입니다. 유료 API $0, 외부 전송 0.

| 버그 | 증상 | 수리 |
|---|---|---|
| ① 홈 화면 PWA 구버전 캐시 잔존 | 홈 화면 앱(v3.3.1 노란 원)과 브라우저 화면이 달라 보임 | `sw.js` `VERSION='3.4.1'`·`CACHE='kongcare-v3.4.1'`. `install`에서 `self.skipWaiting()`, `activate`에서 `kongcare-v3.4.1` 외 모든 구 `kongcare-*` 캐시 삭제 + `self.clients.claim()` + 열려 있는 창에 `KC_SW_UPDATED` 알림. `js/app.js`는 `controllerchange`/알림 수신 시 `sessionStorage`(`kc.swReloaded.<버전>`) 1회 가드로 자동 새로고침(첫 설치·반복 알림에서는 새로고침 0, 무한 루프 방지) |
| ② 일상 인사·수다·티키타카 질문에 "잘 모르는 내용이에요" 벽 | "티키타카·수다·안녕·고마워·심심해·뭐해"에 벽을 침 | `data/ara_knowledge.json` `global.smalltalk` 의도 + `js/ara.js` `smalltalkResponse()` 추가(의도 매칭은 호칭 파서·Scope Lock보다 먼저). 따뜻한 구어체 1~2문장 + 이어가는 질문(예: "네, 그럼요! 편하게 말씀하시면 바로 듣고 대답해 드릴게요, 오늘 컨디션은 어떠세요?"). `누구야` 호칭·`심심해 놀아줘` 범위 밖 잡담·복지 질문 회귀는 그대로 유지 |
| ③ 말하기 창(`#voiceFull`)이 무전기처럼 1턴 만에 멈춤 | 답변을 읽어 주고 `idle`로 죽어 다시 버튼을 눌러야 함 | `blocks/ara-ai/block.js` 말하기 창을 통화(`#callScreen`)와 같은 연속 티키타카로 통일. 답변 `speak()`의 `onend` 또는 무음 1.5초 failsafe 뒤 **250ms 만에 자동 다시 듣기(listening)**. `[말하기 멈추기]` 또는 `[닫기]`를 누를 때까지 세션 유지(버튼 라벨·이퀄라이저·캐릭터 상태 일치, 1.2초 내 4회 조기 종료 시 안전 정지, 절전 복귀 250ms 재듣기) |

## 검증 (2026-12-22)

- `python3 scripts/verify.py` → 검증 통과 ✅ (check_v341 추가: 버전·SW 정리·smalltalk·연속 말하기 계약)
- `python3 tests/test_v3.py` → **PASS 397/397**, RED 변이 **37/37 격파**, 브라우저 콘솔 오류 0, 외부 요청 0
- 신규 시험: `v341-smalltalk`(단위) · `v341-voicefull-continuous`(브라우저 7건) · `v341-sw-cleanup`(실브라우저 SW 5건 + 소스 계약 1건) · RED-33(smalltalk 결여) · RED-34(말하기 창 TTS 먹통) · RED-35(SW 구 캐시 정리·1회 가드 결여)
- 스크린샷: `docs/v34_shots/v341-tikitaka-smalltalk.png`
