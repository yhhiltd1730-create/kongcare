# v3.7.0 초안 메모 (Draft PR — 머지·배포 금지)

작성 2026-12-27 KST · `$0` · 한국병원 QR `https://kongcare.vercel.app/?install=1` 무변경 · 라이브 배포 0.

## 이 초안에 들어간 것
1. **홀로그램 사라 무대**(통화 화면 `#callScreen`)
   - 1막 등장(1.2초, `data-holo-act="enter"`) → 2막 집중(`focus`: 움직이는 링·반짝임 숨김, 고정 빛줄기·받침대만, 배경음악 0) → 3막 복귀(0.9초 `exit` + `data-closing="1"`, 빛줄기·점 톡).
   - 4상태 `data-voice-state`(idle/listening/thinking/speaking)에 빛이 미세 반응 · 응급 답은 `data-holo-mood="care"`(에메랄드→앰버/코랄).
   - 내 설정 → 빠른 조정 → **홀로그램 움직임** 스위치(`#setHoloMotion`, `kc.holoMotion`). `prefers-reduced-motion` 도 따름.
2. **일상 대화만 Groq(비학습)**: 워커는 Groq 단일(`openai/gpt-oss-120b`, 3.8초). 응급→119, 의료·약·식단 기준→고정 안전 답(상류 호출 0).
3. **기억 메모 폰 밖 전송 0**: `context.memo` 제거(기기 안 `state.memo`에만).
4. **보호자 안심 알림 ①**: 오늘 카드 `#todaySafe` — `투석 끝 · 가족에게 알리기` / `집 도착 · 가족에게 알리기` (`sms:` 문구 미리 채움, 자동 발송 0, 가족 연락처 저장 시에만).

## 이 초안에 아직 없는 것 (v3.8 별도 PR)
- 4탭 압축 + 상단 '내 정보' (현재 5탭)
- 2버튼 입력 바 `[아라에게 말하기][사진]` (현재 4요소 dock)
- 자녀 폰에서 대신 입력(기기 간 동기화 서버 필요)
- `사라` 실사 그림/영상 연결(자산 `kongcare_sara_hologram_v1.png` 등은 오너 선택 뒤)

## 배포 전 순서 (1월 첫 주)
1. 뽀리 검토 → 2. `wrangler secret put GROQ_API_KEY` → 3. `wrangler deploy worker/kongcare-ai-worker.js --name kongcare-ai --compatibility-date 2026-12-01`
→ 4. 머지(Vercel 배포) → 5. QR(`?install=1`) 그대로 열려 확인 → 6. S23 Ultra 체크리스트 8항목.
