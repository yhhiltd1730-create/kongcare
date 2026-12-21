# 콩케어 플러스 v3.1 — 가족·보호자 모드 · 1방 큰 동의 창 · 아라 화면 안내 · 병원 Beta

작성 2026-12-21 · 브랜치 `feat/kongcare-v3-1-family` (Draft PR) · `main(81c2987)` v3.0 위에 추가
· 병원 설치 QR 주소 `https://kongcare.vercel.app/?install=1` **불변** · 유료 API `$0` · 외부 전송 0

## 1. 기능 요약

| 기능 | 구현 | 핵심 파일 |
| --- | --- | --- |
| ① 가족 문자·카톡 초대 + 보호자 모드 | `[가족에게 문자로 보내기]` 시트: 초대 문구 미리보기, `sms:?body=...`, 보조 QR, `[폰 연락처에서 자녀 고르기]`, 직접 입력(이름·번호), 미지원 폴백 `[문자 앱에서 고르기]`. `?role=family` 또는 가족·보호자 모드 스위치 → `#page-family` 대리 계산·서류 체크리스트 | `js/family.js`, `js/app.js`, `index.html` |
| ② 오늘 상태 1탭 공유 | 큰 동의 창 통과 후 `투석 요일(월~일만 추출) · 오늘 복약 체크 개수 · 공개 복지 서류 목록(4개·각 28자 이내)` 요약 텍스트 + 오프라인 QR + 가족별 `sms:<tel>?body=...` | `js/family.js`, `js/app.js` |
| ③ 아라 1방 큰 동의 창 | 아라 응답 `consent` 객체 → 바텀시트 안 `.ara-consent`(검정 `#0b0f14` + 노랑 `#ffd400`, 제목 24px+, `[네, 허락할게요]` 높이 64px+). 허락 전에는 `sms:` 링크 0개 | `js/ara.js`, `blocks/ara-ai/block.js`, `js/family.js` |
| ④ 전국 공용 + 한국병원 Beta · `?hosp=hankook` | 상단 `#betaBadge`(앱 정보에서 끄기/켜기 `kc.hospBadge`), `data/hospitals.json`의 병원 블록. 필드 `status: confirmed / placeholder` 로 확인된 정보와 자리(플레이스홀더)를 구분, placeholder 에는 값을 지어넣지 않음 | `data/hospitals.json`, `js/app.js` |
| ⑤ 아라 화면 안내 | 첫 오픈·가이드 모드 탭 진입 시 `#guideBack` 시트가 하단에서 올라옴. 지금 여신 화면 설명 + 1·2·3 순번 + 🔊 소리로 듣기 + 자동 읽기 토글 + '궁금하신 게 뭐신가요?' 입력 + `[닫기 / 다음부터 숨기기]` · `[이번만 닫기]`. \"다음 창으로 넘어가 드릴까요? 1·2·3번 중 몇 번으로 들어갈까요?\" 번호 버튼·숫자 입력(`1`,`2`,`3`, 아라 입력창 포함)으로 이동 후 다음 화면 설명을 이어감 | `js/app.js`(`GUIDES`, `runJump`, `handleGuideNumber`), `index.html` |
| ⑥ 사용 방법 쉽게 보기 | 홈 `#howtoBtn` · 아라 시트 `#araHowto` → \"아라가 뭐예요?\" + 순번 안내 + TTS(`#howtoTts`) | `js/app.js`(`openHowto`) |
| ⑦ Contact Picker · 가족 단축 카드 | `navigator.contacts.select(['name','tel'], {multiple:false})` → `kc.familyContacts` (최대 10, 중복 번호 합침, 이름 정리). 미지원: 직접 입력 + `sms:?body=` 폴백 | `js/family.js`, `js/app.js` |

## 2. 저장 키 (모두 기기 안 `localStorage`)

| 키 | 내용 |
| --- | --- |
| `kc.familyContacts` | 저장된 가족 `[{name, tel}]` (최대 10) |
| `kc.familyConsent` | `{ familySend:{granted,grantedAt}, aiConnect:{...} }` — 종류 분리 |
| `kc.medsToday` | `{ date:'YYYY-MM-DD', checked:[약 이름] }` — 공유에는 개수만 |
| `kc.familyDocsCheck` | 보호자 서류 체크리스트 체크 상태 |
| `kc.guardianMode` | `'1'`/`'0'` 가족·보호자 모드 |
| `kc.guideMode` | `'0'` 이면 자동 안내 시트 숨김 (기본 켜짐) |
| `kc.guideAuto` | `'1'` 이면 화면 바뀔 때 자동으로 소리 읽기 |
| `kc.hospBadge` / `kc.hosp` | Beta 배지 표시 / `?hosp` 병원 코드 |

## 3. 개인정보 경계 (공유 요약)

`KongCareFamily.buildShareSummary(input)` 출력에는 아래만 들어갑니다.

- 날짜
- `투석 요일` — `kc.dialysis` 원문에서 **월~일 글자만 추출**(`extractDialysisDays`)
- `오늘 복약 체크` — `개 체크 / 전체 N개` 개수만(약 이름 제외)
- `필요 복지 서류` — 공개 서류 목록 최대 4개(28자 이내)

**담지 않음**: 진단명, 병원 기록, 복약 이름, 메모(`kc.visitMemo`), 생활기록 수치, 입력 원문.
RED 변이 `RED-7`(요일 추출기가 원문을 통과시키면 누출로 실패), `RED-8`(동의 게이트를 항상 허용으로 바꾸면 실패), `RED-9`(동의 종류 구분 제거 시 실패)로 검증합니다.

## 4. 가족 초대 링크

```
설치 QR(불변)  https://kongcare.vercel.app/?install=1
가족 초대      https://kongcare.vercel.app/?install=1&role=family   ← INSTALL_URL + '&role=family'
```

`?role=family`(또는 `?install=1&role=family`)로 열면 가족·보호자 모드가 자동으로 켜지고 가족 화면이 열립니다.
`?install=1&role=family`는 설치 안내 시트도 함께 엽니다.

## 5. 병원별 블록 추가 방법 (`data/hospitals.json`)

```json
"hospitals": {
  "hankook": {
    "id": "hankook", "name": "여수 한국병원", "badge": "여수 한국병원 시범 테스트 · Beta",
    "fields": {
      "contact": { "label": "대표 전화", "value": "", "status": "placeholder", "note": "확인 후 채워 주세요" }
    },
    "guide": ["..."]
  }
}
```

- 확인된 공개 정보만 `value` 에 넣고 `status: "confirmed"`.
- 확인 전 항목은 `value: ""`, `status: "placeholder"`, `note` 설명만. (`scripts/verify.py`가 placeholder 에 값을 넣으면 실패)
- 주소에 `?hosp=<id>` 를 붙이면 해당 병원 블록이 홈 위쪽에 열립니다. 모르는 코드는 조용히 전국 공용으로 엽니다.

## 6. 검증

- `python3 scripts/verify.py` — 구조·QR 주소 불변·버전(3.1.0)·보안·기준표·아라 지식(가족/AI 의도 정규식)·`hospitals.json`(confirmed/placeholder)·화면 안내/동의 문구 검사.
- `python3 tests/test_v3.py` — **172/172 PASS**, RED 변이 **9/9 격파**. 기존 v3.0 106개 단언은 이름·그룹 그대로 유지(회귀 컨텍스트는 익숙한 사용자 가정으로 `kc.guideMode='0'` 초기값만 주입). 새 캡처: `docs/v3/screenshots/19-family-invite.png` ~ `26-guide-bar.png`.
