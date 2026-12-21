# 콩케어 v3 정보·기준표·앱 업데이트 방법

콩케어는 서버 없이 정적 앱(현행 Vercel, GitHub main 연동)으로 돌아갑니다.
**앱 코드**, **지원 정보**, **자격 기준표**, **아라 지식**을 따로 고칠 수 있습니다.

```
index.html                  화면 껍데기
assets/styles.css           디자인·접근성 스타일
js/core.js                  레고 블록 레지스트리·로더 (blocks/manifest.json 읽기, on/off 저장)
js/app.js                   코어 껍데기: 탭·검색·설치·자동 업데이트·블록 관리·공용 시트/QR
js/ara.js                   아라 로컬 도우미 엔진 (네트워크 없음)
js/calculator.js            자격 계산 엔진 (네트워크 없음)
blocks/manifest.json        블록 목록·버전·on/off 기본값·설명
blocks/welfare-calc/block.js       복지 계산기 블록 UI
blocks/ara-ai/block.js             AI 아라 블록 UI
blocks/hospital-link/block.js      병원 간편 연계 블록 (1장 요약·오프라인 QR·인쇄)
blocks/medication/block.js         약국·복약 기록 블록 (기기 저장)
blocks/lifestyle-trends/block.js   식단·생활기록 추이 블록 (그래프만, 판정 없음)
sw.js                       서비스 워커 — 오프라인 저장 · 새 버전 감지 (VERSION 올리기)
manifest.webmanifest        홈 화면 설치 정보
version.json                앱·정보·기준표 버전, 설치 QR 주소
data/info.json              지원 정보 20개 항목 (금액·신청처·확인 기준일)
data/news.json              소식·최근 바뀐 내용
data/welfare_rules.json     2026·2027 자격 기준표 (중위소득·급여 기준·재산 공제·환산율·출처)
data/ara_knowledge.json     아라 쉬운 설명·서류·팁·별칭·가드레일
vendor/qrcode.js            QR 생성 라이브러리 (외부 서버 없음)
icons/                      아이콘 세트(192·512·maskable·apple-touch)
scripts/verify.py           배포 전 검사
tests/test_v3.py            자체 시험 (+ Playwright)
docs/AUTO_UPGRADE_PIPELINE_V3.md  자동 업그레이드 배선도
```

## 1. 지원 정보만 바꾸는 경우 (코드 수정 없음)

1. `data/info.json`에서 해당 항목의 `summary`·`money`·`links`·`checkedAt`을 고칩니다.
2. `meta.dataVersion`을 오늘 날짜 형식(`2026.12.21.2`)으로 올립니다.
3. `version.json`의 `dataVersion`을 같은 값으로 맞춥니다.
4. `python3 scripts/verify.py`로 검사한 뒤 커밋 → PR → main 머지.
5. 배포 뒤 사용자가 앱을 열면 `version.json`의 `dataVersion`이 달라진 것을 보고 **새로고침 없이** 새 정보를 화면에 반영합니다.
   (오프라인이면 저장해 둔 이전 정보를 보여 줍니다.)

## 2. 자격 기준표(`data/welfare_rules.json`)를 바꾸는 경우

1. `years.<연도>.sources`에 근거 고시·공고 URL과 확인일을 남깁니다.
2. `years.<연도>.medianIncome`(1~8인, 오름차순)과 `thresholds`(32/40/48/50, 1~8인)를 공식 표값으로 고칩니다.
3. `years.<연도>.confirmedPrograms`에 확정된 프로그램 id를 넣습니다.
   - 2027처럼 일부만 확정이면 `status: "partial"`과 `statusNote`를 갱신하고, 확정된 4대 급여만 `confirmedPrograms`에 둡니다.
   - 미확정 프로그램에는 화면에 "2027 고시 전 잠정 기준" 배지가 자동으로 붙습니다.
4. `updatedAt`·`checkedAt`을 올리고 `version.json`·`data/info.json`의 `dataVersion`을 함께 올립니다.
5. `python3 scripts/verify.py`와 `python3 tests/test_v3.py`를 돌립니다.
   계산기 기대값(단위 시험)이 바뀐 기준에 맞는지 반드시 확인합니다. RED 변이 6종이 계속 격파되어야 합니다.
6. `docs/AUTO_UPGRADE_PIPELINE_V3.md`의 감시(가온)→검증(사라)→PR 순서를 따릅니다. `main`에 기준표를 직접 푸시하지 않습니다.

## 3. 아라 지식(`data/ara_knowledge.json`)을 바꾸는 경우

- 각 `items.<info item id>`에 `aliases`(질문에 들어올 말), `easy`(쉬운 설명), `docs`(서류), `tips`, `related`, `calcProgram`을 둡니다.
- `guardrails.emergency`(119)와 `guardrails.medical`(약·진단·수치)은 절대 약화하지 않습니다. 정규식은 `python3 scripts/verify.py`가 문법을 검사합니다.
- 새 복지 항목을 넣으면 `data/info.json`에 항목을 추가하고, `data/ara_knowledge.json`의 `items`에도 같은 id로 설명·서류를 넣어야 `verify.py`가 통과합니다.

## 4. 화면(앱 코드)을 바꾸는 경우

1. `index.html`·`assets/styles.css`·`js/*.js`를 고칩니다.
2. `sw.js`의 `const VERSION = 'x.y.z'`를 올립니다. `version.json`의 `swVersion`(`kongcare-x.y.z`)·`appVersion`, `js/app.js`의 `APP_VERSION`, `index.html`의 `body data-version`을 맞춥니다.
3. 새 파일을 추가하면 `sw.js`의 `relative` 미리 저장 목록에 넣습니다(`verify.py`가 HTML 참조 파일 누락을 잡습니다).
4. `textContent`/`createElement`만 사용합니다. `innerHTML`·`eval`·외부 스크립트·추적기는 `verify.py`가 막습니다.
5. 배포 뒤 사용자가 앱을 열면 "새 버전이 준비되었습니다" 배너가 뜨고, 시트가 닫힌 채 20초 지나면 자동 적용됩니다. "지금 적용"을 누르면 즉시 적용됩니다.

## 5. QR 주소는 절대 바꾸지 않습니다

병원에 이미 붙어 있는 QR은 **`https://kongcare.vercel.app/?install=1`** 을 가리킵니다.
이 주소가 바뀌면 종이 QR이 모두 죽습니다.

- `index.html`의 `INSTALL_URL`, `version.json`의 `installUrl`, `manifest.webmanifest`의 설치 바로가기를 건드리지 마세요.
- `?install=1`로 들어오면 **곧바로 설치 안내**가 뜹니다(안드로이드: 설치 버튼, 아이폰: 공유→홈 화면에 추가).
- 화면 안의 링크별 QR은 그 링크 주소로 **앱에서 직접** 그립니다. 외부 QR 이미지 서버가 죽어도 깨지지 않습니다.

## 6. 배포 전 검사

```bash
python3 scripts/verify.py           # 구조·QR 주소·버전·보안·기준표
python3 scripts/verify.py --links   # + 공식 링크가 아직 열리는지 확인
python3 tests/test_v3.py            # 자체 시험 70개 (+ 화면 캡처·영수증)
```

`tests/test_v3.py`는 `playwright`(Python)와 Chromium이 필요합니다. 결과는 `tests/receipts/v3_test_receipt_20261221.json`에 저장됩니다.
자동 검사는 `docs/workflows/verify.yml`을 저장소의 `.github/workflows/verify.yml`로 옮기면 켜집니다.

## 7. 설치·PWA 확인

- 크롬(안드로이드): 주소창 옆 설치 아이콘 또는 메뉴 → 앱 설치.
- 사파리(아이폰): 공유 → 홈 화면에 추가.
- 개발자 도구 → Application 탭에서 Manifest·Service Worker·Cache Storage(`kongcare-v3.0.0`) 확인.
- 아이콘을 다시 만들려면: `python3 tools/make_icons.py`.
- 오프라인 확인: 한 번 연 뒤 비행기 모드로 새로고침 → 카드·아라·계산기가 그대로 동작해야 합니다.


## 8. 블록(레고) 추가·끄기

- **끄기/켜기**: 앱 정보 → 블록(레고) 관리의 스위치. 설정은 이 기기 `localStorage`의 `kc.blocks`에만 저장됩니다(예: `{"welfare-calc":false}`). 데이터는 지우지 않습니다.
- **새 블록 추가**:
  1. `blocks/<id>/block.js`에 `KongCareCore.define({ id: '<id>', init: function(api){ ... return 컨트롤러; } })`를 만듭니다.
  2. `blocks/manifest.json`의 `blocks` 배열에 `id·name·version·enabledByDefault(false 권장)·entry·icon·summary·privacy:"local-only"·caps`를 추가합니다.
  3. `sw.js`의 `relative` 미리 저장 목록에 새 `block.js`를 추가합니다.
  4. `scripts/verify.py`가 매니페스트·entry·define 등록·로컬 전용(네트워크 코드 금지)·PRECACHE를 검사합니다.
- 블록은 `init(api)`로 받은 `api`(DOM 도우미·store·toast·getState·getBlockController·on/emit)만 사용합니다. 외부 전송 코드(`fetch`, `XMLHttpRequest`, `sendBeacon`, `WebSocket`)는 `verify.py`가 차단합니다.
- 블록 간 통신은 이벤트(`data:changed`, `records:changed`, `hospital:subtab`, `blocks:changed`)와 컨트롤러(`getSummary()`)로만 느슨하게 합니다.
- **설계만 된 예정 블록**: `pickle-bridge`(피클 ↔ 콩케어 1탭 데이터 브리지)는 실제 코드에 넣지 않았고 설계 문서(`drafts/kongcare_v3_redesign_20261221.md`)에만 있습니다. 붙일 때도 사용자 명시적 1탭 동의·로컬 전달 원칙을 지킵니다.

## 9. 규제 경계를 건드리지 않는 수정 규칙

- 블록·아라·앱에 **수치 판정, 정상/위험 등급, 위험 경고, 약물 용량 추천/조절, 복약 변경 지시**를 추가하지 않습니다.
- 생활 추이 그래프는 기준선·정상 범위·위험 색을 넣지 않고 입력값의 변화만 그립니다.
- 복약 기록은 사용자가 적은 글자만 저장·표시합니다.
- 병원·약국 서버(EMR·조제 시스템)와 자동으로 통신하는 코드를 넣지 않습니다. 병원 제시는 화면·오프라인 QR·인쇄로만 합니다.

## 10. 공식 이름·Scope Lock·외부 AI 선택·큰 글씨 안내

- 공식 표기: **콩케어 플러스 (KongCare+)** / **내 손안의 투석·복지 비서** / 블록 엔진 **CareBlock**. `verify.py`가 index·manifest·blocks/manifest를 검사합니다.
- **Scope Lock**: `data/ara_knowledge.json`의 `scope`(outPattern/allowPattern/reply)를 약화하지 않습니다. 새 복지 항목을 넣으면 allowPattern에 관련 낱말을 추가하고, `blocks/manifest.json` core.scope.domain은 유지합니다.
- **선택형 외부 AI**: `#aiConnectPanel`의 3택(피클/폰 기본·통신사 AI/단독). 기본값 단독(`kc.aiConnect.choice = 'standalone'`). 선택 시에만 공식 스토어 검색 링크 표시, 자동 설치·연결·전송 금지.
- **어르신 큰 글씨 안내**: `#seniorBack` — 큰 글씨·고대비·1탭 TTS(`speechSynthesis`)·2버튼(“예, 바로 설치 화면 열기” / “직접 할게요 · 건너뛰기”). 웹 보안상 자동 설치 불가 문구 유지.
- 테스트 기준: `python3 tests/test_v3.py` 106/106 PASS, RED 변이 6/6. 화면 캡처 18장.
