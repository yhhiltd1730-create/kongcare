# 콩케어 플러스 v3.4.0 — 외부 무료 AI 블라인드 교차검증

- 일시: 2026-12-21 (KST)
- 대상: 브랜치 `feat/kongcare-v3-4-tikitaka` (Draft PR #7) · 기준 `main` `5bcdfc4f`
- 비용: **유료 API $0** — 세 좌석 모두 무료 티어(Gemini 무료·NVIDIA NIM 무료). 외부 전송은 검증용 제출 산출물(코드 발췌·계약서·시험 영수증)에 한정, 앱 자체 외부 전송 0
- 방식: 제작자·소속을 밝히지 않은 **블라인드 패킷**(0회전 계약서·코드 발췌·verify 출력·시험 영수증·명시 증거 로그)으로 독립 판정 계약(`VERDICT`/`P0_COUNT`/`P1_COUNT`/`CHECKS_JSON` C1~C7)을 요청

## 판정 결과

| 좌석 | 모델(무료) | HTTP | 응답(s) | VERDICT | P0 | P1 | C1~C7 PASS | 블라인드 PASS |
|---|---|---|---|---|---|---|---|---|
| GM-01 | gemini-flash-lite-latest (Google Gemini 무료 티어, 비전 스크린샷 1장 포함) | 200 | 2.83 | **PASS** | 0 | 0 | 7/7 | ✅ PASS |
| NV-01 | qwen/qwen4-35b-a3b (NVIDIA NIM 무료, enable_thinking=false) | 200 | 96.4 | **PASS** | 0 | 0 | 7/7 | ✅ PASS |
| NV-03 | poolside/laguna-xs-2.1 (NVIDIA NIM 무료, 증거 우선 압축 패킷) | 200 | 240.13 | **PASS** | 0 | 0 | 7/7 | ✅ PASS |

**결론: 3개 이종 무료 AI 좌석 모두 `VERDICT = PASS`, `P0_COUNT = 0`, `P1_COUNT = 0`, C1~C7 전건 PASS.**

## 회차에서 고친 것(정직 기록)

- 1차(발췌 패킷, 38k자): GM-01 PASS(0/0). NV-01은 추론형 모델이라 `max_tokens`를 추론에 소진해 빈 응답 → `enable_thinking=false`·토큰 상향으로 재요청해 PASS(0/0). NV-03은 `HOLD(P0=0,P1=0)`로 “코드 발췌만으로는 200px 노란 버튼 제거·1.5s failsafe·250ms 재듣기·hidden 조건·실기기 스모크를 확인할 수 없다”는 **증거 부족 지적**을 냈다.
- 조치: 계약서에 “말하기 창 본문 20px(앱 전체 18px는 기존 유지, 200px 노란 원형은 파일에서 제거되어 grep 0건)” 범위를 명시하고, 패킷에 `grep "width:200px"` 결과·`block.js`/`styles.css`/`app.js` 핵심 줄 grep·`docs/REAL_DEVICE_SMOKE.md` 발췌·C1~C7별 실제 시험 PASS 줄을 붙인 **증거 보강 패킷(GM-01·NV-01 48k자, NV-03 증거 우선 24.8k자)으로 재요청.
- 2차: GM-01 PASS(0/0, C1~C7 전건 PASS) · NV-01 PASS(0/0, C1~C7 전건 PASS) · NV-03 PASS(0/0, C1~C7 전건 PASS).

## 좌석별 체크 요약

### GM-01 — gemini-flash-lite-latest (Google Gemini 무료 티어, 비전 스크린샷 1장 포함)
- VERDICT = **PASS** · P0=0 · P1=0 · HTTP 200 · 2.83s

- C1 **PASS** — 단일 상태기계(idle→listening→thinking→speaking→listening), stopRec(true)→200ms→speak→1.5s failsafe→250ms 자동 재듣기, 문맥 키(lastTopic·lastIntent·lastTel·lastPlace)와 3턴 통화·항목·목적지 후속 질문, callReply 1~2문장(≤120자) 모두 통과
- C2 **PASS** — 200px 쨍한 노란 원형 완전 제거, 112px 슬림 원형(터치 56dp+), 은은한 링/파동, 본문 20px, 대비 7:1+, 상태 반응 동그란 캐릭터(idle/listening/thinking/speaking), prefers-reduced-motion 및 장식 전용(aria-hidden) 검증 완료
- C3 **PASS** — 은은한 청록·민트·연청 틴트(#F4FAF9 카드면, #12292A 청록먹), 형광·고채도 금지, WCAG 대외 실측 7:1 이상(본문 on 카드면 14.45:1 등) 로그 확인
- C4 **PASS** — 국민연금 장애연금(국민연금공단 1355) 카드 및 지식 추가, 장애인연금과 별개·1~3급 매월/4급 일시보상금·만성신부전/투석 심사 가능·1355/129 동시 확인 및 개인 액수 지어냄 없음 반영 완료
- C5 **PASS** — 돈·복지(서류 준비) 및 콜·외출(콜택시)에 [피클 비서에게 바로 부탁하기] 노출, 클릭 시 요청 문구 복사→pickle:// 시도→1.2초 뒤 폴백 시트(설치/문구 재복사) 및 hidden일 때 미표시 정상 동작 확인
- C6 **PASS** — 시니어 발화 20문장 회귀, 3턴 티키타카, 단일 상태기계 전이, RED 결함주입 5종(getVoices()===0, 느린 응답, 권한거부, 절전복귀, 터치지연) PASS 및 실기기 5분 스모크·0회전 계약서 완료
- C7 **PASS** — 버전 3.4.0 일치, 유료 API $0·외부 전송 0, 기존 회귀 유지, 개인별 금액 지어냄 없음 검증 완료

### NV-01 — qwen/qwen4-35b-a3b (NVIDIA NIM 무료, enable_thinking=false)
- VERDICT = **PASS** · P0=0 · P1=0 · HTTP 200 · 96.4s

- C1 **PASS** — 상태기계: block.js setVoiceState() 단일 진입점, VOICE_STATE_SET 4개(idle/listening/thinking/speaking), data-voice-state body/callScreen/critter 동기화, ara:voice-state 이벤트 emit 확인. 타이밍: speakResponse() 내 stopRec(true)→gap=callMode?20
- C2 **PASS** — 200px 제거: grep 'width:200px' → NO_MATCH_200PX. 112px: .vf-big width:112px height:112px min-width/min-height:112px 확인(112px≥56dp). 링: box-shadow 0 0 0 8px rgba(143,227,208,.07) + ::before inset:-14px border 1px. 파동: .vf-b
- C3 **PASS** — CSS :root 토큰: --bg:#edf6f4, --surface:#f4faf9(카드면), --ink:#12292a(진한 청록먹), --ink-2:#24403f, --muted:#3d5756, --brand-2:#0d5a72(링크). 순백 #FFF 면적 최소화, 순검정 미사용. 형광·고채도 없음(채도 낮은 청록 축 단일 계열). 대비 실측(verify.py): 본문 #12292A on #F
- C4 **PASS** — info.json nps-disability: cat=care, title에 '국민연금공단 1355', summary에 '기초 장애인연금과 별개', '1~3급은 매월 연금, 4급은 일시보상금', '초진일 요건', '만성신부전·투석', money에 '개인별 액수는 확인 필요 · 1355 상담'(지어낸 금액 없음), where에 '1355(유료) 또는 가까운 지사 방문·누리집', caution에
- C5 **PASS** — 노출: index.html #pickleDocSection(돈·복지 서류 준비, data-pickle-text='정부24 장애인증명서·건보 서류 발급 도와주세요'), #pickleTaxiSection(콜·외출 콜택시, data-pickle-text='여수 바우처택시 1588-0199 호출 도와주세요'). app.js requestPickleAssistant(): ① copyText(text)
- C6 **PASS** — ① 시니어 발화 20문장: V34-SENIOR-20 PASS. ② 3턴 티키타카: V34-TIKITAKA-1(콜택시→거기 전화→방금 번호), V34-TIKITAKA-2(의료비→서류→다시), V34-TIKITAKA-3(병원→전화→어디) PASS. ③ 단일 상태기계: V34-STATE PASS(허용 4개, data-voice-state 동기화). ④ RED 결함주입 5종: RED-28(getVo
- C7 **PASS** — 버전: version.json=3.4.0, sw CACHE=kongcare-v3.4.0, manifest core=3.4.0, index body=3.4.0, app APP_VERSION=3.4.0 — 5곳 일치. 비용: 계약서 '유료 API $0, 외부 전송 0, 새 네트워크 호출 0', 시험 receipt '외부 요청 0'. 회귀: passed 377/377, failed 0, 콘솔 오류

### NV-03 — poolside/laguna-xs-2.1 (NVIDIA NIM 무료, 증거 우선 압축 패킷)
- VERDICT = **PASS** · P0=0 · P1=0 · HTTP 200 · 240.13s

- C1 **PASS** — v34-state 단일 상태기계 idle→speaking→listening, v34-tikitaka 3턴 문맥 연속 통화(lastTopic=taxi·lastTel=1588-0199), V34-CALLREPLY 1~2문장(≤132자) 유지, block.js speakResponse 200ms→speak→1.5s failsafe→250ms 재듣기 루프 구현
- C2 **PASS** — 200px 노란 원형 제거, 112px 슬림 마이크(.vf-big), 본문 20px(.vf-status/.vf-heard/.vf-res-p/.vf-res-li), 배경 #0C2F3A 대비 7:1 이상(실측 12.17:1·13.49:1), prefers-reduced-motion 애니메이션 정지, 캐릭터 상태 클래스 전환(idle/listening/thinking/speaking)
- C3 **PASS** — 청록·민트 팔레트 은은함, 배경 #EDF6F4·카드면 #F4F0A9, 진한 청록 #12292A, 대비 실측 7:1 이상(본문 14.45:1, 보조 10.58:1, 뮤트 7.38:1·7.08:1, 링크 7.31:1, 말하기 상태 12.17:1·13.49:1·8.64:1·10.06:1)
- C4 **PASS** — 국민연금 장애연금(1355) 1~3급 매월·4급 일시보상금·만성신부전·투석 안내, 돈·복지 카드 표시, 아라에게 1355·129 동시 안내, 데이터 및 지식 요소 정확 일치
- C5 **PASS** — 돈·복 welfare 카드 [피클 비서에게 바로 부탁하기] 버튼, 클릭 즉시 클립보드 복사 + pickle:// 시도, 1.2초 폴백 시트(정확 문구·Play 스토어 링크) 먹통 0, 콜택시 버튼 동일 흐름 검증
- C6 **PASS** — 시니어20 회귀 20문장 통과, RED-28~32 5대 QA 게이트 모두 통과(getVoices()===0, 느린 응답, 권한거부, 절전복귀, 터치지연), 실기기 5분 스모크 377/377 PASS, 계약서 V34_CONTRACT.md 0회전 존재
- C7 **PASS** — 버전 3.4.0 일치(version.json, sw.js, manifest.json, index.html, app.js), 유료 API $0, 외부 전송 0, 개인별 금액 지어내지 않음(verify.py fetch/XHR/beacon/WebSocket 0건)

## 원본 응답(발췌)

### GM-01 원문 앞부분
```
VERDICT = PASS
P0_COUNT = 0
P1_COUNT = 0
FINDINGS = [없음]
CHECKS_JSON = [
  {"id": "C1", "result": "PASS", "evidence": "단일 상태기계(idle→listening→thinking→speaking→listening), stopRec(true)→200ms→speak→1.5s failsafe→250ms 자동 재듣기, 문맥 키(lastTopic·lastIntent·lastTel·lastPlace)와 3턴 통화·항목·목적지 후속 질문, callReply 1~2문장(≤120자) 모두 통과"},
  {"id": "C2", "result": "PASS", "evidence": "200px 쨍한 노란 원형 완전 제거, 112px 슬림 원형(터치 56dp+), 은은한 링/파동, 본문 20px, 대비 7:1+, 상태 반응 동그란 캐릭터(idle/listening/thinking/speaking), prefers-reduced-motion 및 장식 전용(aria-hidden) 검증 완료"},
  {"id": "C3", "result": "PASS", "evidence": "은은한 청록·민트·연청 틴트(#F4FAF9 카드면, #12292A 청록먹), 형광·고채도 금지, WCAG 대외 실측 7:1 이상(본문 on 카드면 14.45:1 등) 로그 확인"},
```

### NV-01 원문 앞부분
```
# 독립 블라인드 교차검증 보고서

---

## 판정

```
VERDICT = PASS
```

### NV-03 원문 앞부분
```
VERDICT = PASS  
P0_COUNT = 0  
P1_COUNT = 0  
FINDINGS = ["없음"]  
CHECKS_JSON = [
  {"id":"C1","result":"PASS","evidence":"v34-state 단일 상태기계 idle→speaking→listening, v34-tikitaka 3턴 문맥 연속 통화(lastTopic=taxi·lastTel=1588-0199), V34-CALLREPLY 1~2문장(≤132자) 유지, block.js speakResponse 200ms→speak→1.5s failsafe→250ms 재듣기 루프 구현"},
  {"id":"C2","result":"PASS","evidence":"200px 노란 원형 제거, 112px 슬림 마이크(.vf-big), 본문 20px(.vf-status/.vf-heard/.vf-res-p/.vf-res-li), 배경 #0C2F3A 대비 7:1 이상(실측 12.17:1·13.49:1), prefers-reduced-motion 애니메이션 정지, 캐릭터 상태 클래스 전환(idle/listening/thinking/speaking)"},
  {"id":"C3","result":"PASS","evidence":"청록·민트 팔레트 은은함, 배경 #EDF6F4·카드면 #F4F0A9, 진한 청록 #12292A, 대비 실측 7:1 이상(본문 14.45:1, 보조 10.58:1, 뮤트 7.38:1·7.08:1, 링크 7.31:1, 말하기 상태 12.17:1·13.49:1·8.64:1·10.06:1)"},
```

## 한계(정직)
- 세 좌석 모두 무료 티어이며 외부 대형 모델 대비 추론 깊이가 제한적이다. 이 검증은 제출한 **코드 발췌·계약서·시험 영수증·실측 로그**를 읽고 계약과 대조한 문서·코드 검토이며, 실제 기기 실행은 아니다.
- 실제 마이크·TTS·절전·`pickle://` 앱 핸들러는 `docs/REAL_DEVICE_SMOKE.md`의 실기기 5분 스모크로만 확인된다.
- 원본 응답 JSON: `docs/v34_crosscheck_raw.json`

