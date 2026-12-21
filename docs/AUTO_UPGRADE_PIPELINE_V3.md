# 콩케어 플러스 (KongCare+) v3 자동 업그레이드 파이프라인 설계 — CareBlock

작성 2026-12-21 · 적용 대상 `yhhiltd1730-create/kongcare` (Draft PR 브랜치 `feat/kongcare-v3-pro`)

## 0. 한눈에 보는 배선도

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                         외부 공식 공고·고시 (공개 자료)                        │
│  보건복지부 고시·보도자료 · 복지로 · 정부24 보조금24 · 여수시 ·              │
│  한국에너지공단 · 질병관리청 희귀질환 헬프라인 · 국민건강보험공단 · 도로공사  │
└───────────────────────────────┬──────────────────────────────────────────────┘
                                │ GET만 (allowlist 도메인, 일 1회 06:00 KST + 수동)
                                ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│ [1] 감시 — 가온(GAON-01, PC 좌석 · 무료)                                      │
│  · 고시·공고 페이지 변경(diff)을 감지해 "후보 기준표"(JSON 패치)를 만든다.     │
│  · 후보에는 새 수치, 근거 URL, 확인일, 원문 발췌(스니펫)를 함께 남긴다.        │
│  · 밖으로 보내는 것: 없음. 환자·개인정보·비밀 0. 유료 API 호출 0.              │
└───────────────────────────────┬──────────────────────────────────────────────┘
                                │ 후보 JSON (PR 없음)
                                ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│ [2] 검증·체크밸브 — 사라(SARA-01, 독립 검증)                                  │
│  ① 스키마: schemaVersion / years 2026·2027 / 8인 배열 / 단조 증가 / 비율 일치 │
│  ② 원문 대조: 인용 URL·확인일·고시번호가 실제 응답과 맞는가                     │
│  ③ 회귀: tests/test_v3.py (계산기 19 + RED 변이 6 + 아라 16 + UI 25 등)       │
│  ④ 금지 항목: 개인정보·계좌·연락처 / 외부 스크립트 / 추적기 / 유료 API 0      │
│  ⑤ 통과 실패 시 PR 생성 중단, 사유를 이슈/로그에 기록                          │
└───────────────────────────────┬──────────────────────────────────────────────┘
                                │ 통과한 패치만
                                ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│ [3] 기준표 PR 자동 갱신                                                       │
│  브랜치: data/welfare-rules-YYYYMMDD                                          │
│  변경: data/welfare_rules.json (값·checkedAt·updatedAt·sources)               │
│        version.json (dataVersion+1) ↔ data/info.json meta.dataVersion 동기화  │
│  PR 본문: 변경 전→후 표, 근거 링크·고시번호, 테스트 영수증(yaml/json)          │
│  CI: scripts/verify.py + tests/test_v3.py                                     │
│  머지: 검사 통과 + 독립 감사(뽀리/대표본부) 확인 → 자동 머지 또는 대표님 승인  │
└───────────────────────────────┬──────────────────────────────────────────────┘
                                │ main 머지
                                ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│ [4] 배포                                                                      │
│  현행(확인 2026-12-21): Vercel 프로덕션 https://kongcare.vercel.app           │
│    · GitHub `main` 과 연동된 정적 배포(빌드 단계 없음)                        │
│  GitHub Pages: 현재 비활성(`has_pages=false`, API 404)                         │
│    · 켜더라도 병원 QR 도메인(kongcare.vercel.app)이 바뀌므로 현행 QR 주소는    │
│      절대 이전하지 않는다. (Pages는 백업/미리보기 용도로만)                    │
│  배포 확인: GET /version.json 의 appVersion·dataVersion·swVersion 일치        │
└───────────────────────────────┬──────────────────────────────────────────────┘
                                │ 사용자가 앱을 열 때 / 다시 볼 때
                                ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│ [5] 폰 PWA 자동 반영 (sw.js + version.json)                                   │
│  A. 데이터만 바뀜 (dataVersion 변경)                                           │
│     · 앱 시작·visibilitychange 시 version.json 확인                            │
│     · 새 버전이면 info·news·rules·ara 지식을 다시 읽어 화면 교체 + 토스트       │
│     · 페이지 새로고침 없음(무중단). 오프라인은 저장본 유지                       │
│  B. 앱 코드가 바뀜 (sw.js VERSION 변경)                                        │
│     · 새 SW 설치 → waiting → 상단 배너 "새 버전 준비 · 잠시 후 자동 적용"       │
│     · 20초 유휴(시트 닫힘) 시 자동 SKIP_WAITING → controllerchange → 새로고침   │
│     · 사용자가 "지금 적용"을 누르면 즉시 적용                                   │
│     · 업데이트 중에는 캐시를 새 이름으로 통째 교체(activate에서 옛 캐시 삭제)    │
│  C. 오프라인                                                                  │
│     · index.html·CSS·JS·데이터·QR 라이브러리를 미리 캐시 → 아라·계산기 그대로   │
│       동작. 데이터/화면은 network-first(3.5초 타임아웃) 후 캐시 폴백             │
└───────────────────────────────┬──────────────────────────────────────────────┘
                                │ 문제 발생 시
                                ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│ [6] 롤백                                                                      │
│  · 기준표 오류: main revert → Vercel 이전 배포로 즉시 복귀(정적)               │
│  · 앱 코드 오류: revert + sw.js VERSION 새 값으로 재배포(자동 캐시 교체)       │
│  · 병원 QR 주소 https://kongcare.vercel.app/?install=1 은 불변                │
└──────────────────────────────────────────────────────────────────────────────┘
```

## 1. 현재 배포·업데이트 실태 (2026-12-21 확인)

| 항목 | 확인 결과 | 근거 |
| --- | --- | --- |
| GitHub Pages | **비활성** (`has_pages: false`) | `gh api repos/yhhiltd1730-create/kongcare/pages` → HTTP 404 |
| 운영 주소 | Vercel `https://kongcare.vercel.app` (200) | `GET /` 200, `GET /version.json` 응답 |
| 운영 버전 | 2.0.1 (dataVersion `2026.12.13.1`) | 위 응답 |
| 병원 배포 QR | `https://kongcare.vercel.app/?install=1` (불변) | `README.md`, `version.json`, `index.html` |
| 기존 업데이트 방식 | SW 대기 시 배너 표시 → 사용자가 "지금 적용" 클릭, 데이터 버전은 시작 시 확인 | v2 `sw.js`·`index.html` |
| v3 개선 | 데이터는 새로고침 없이 자동 교체, 코드는 배너 + 20초 유휴 시 자동 적용(수동 즉시 적용도 유지) | `js/app.js`, `sw.js` |

> **정직 고지**: 운영 호스팅은 GitHub Pages가 아니라 Vercel이다. 이번 작업은 `main`을 건드리지 않았으므로 운영 배포에는 아무 변화가 없다. PR이 머지되면 Vercel이 `main`을 자동 배포하는 구조(현재 저장소에 `vercel.json` 없음 = 정적 사이트 자동 배포)를 전제로 한다. 만약 Vercel 프로젝트가 GitHub 연동이 아니라 수동 배포라면, 머지 후 Vercel 대시보드에서 한 번 `Deploy`를 눌러야 한다(이 작업 환경에서는 Vercel 계정 권한을 확인하지 않았다).

## 1.1 레고 블록도 같은 파이프라인을 탄다

- 기준표는 `welfare-calc` 블록이 `data/welfare_rules.json`만 읽습니다. 기준표 PR은 블록 코드를 건드리지 않고 데이터만 바꿉니다.
- 블록 자체(`blocks/<id>/block.js`)나 `blocks/manifest.json`이 바뀌면 `sw.js`의 `VERSION`을 올려야 폰이 새 블록 스크립트를 받습니다.
- 기준표 갱신 뒤 `tests/test_v3.py`가 계산기 19 + RED 변이 6 + 블록 시험(관리 on/off·복약·추이·병원 1장/QR/인쇄)을 모두 통과해야 PR이 머지됩니다.
- 규제 체크밸브: PR마다 `scripts/verify.py`가 `식약처`·`AI 기본법`·`판정`·`위험`·`용량` 경계 문구, Scope Lock(영역 밖 거절), 공식 명칭(콩케어 플러스·KongCare+·CareBlock), 선택형 외부 AI(기본 단독·공식 스토어 링크만), 어르신 큰 글씨/TTS 안내 문구와 금지 코드(외부 전송·수치 판정 로직 유입)를 확인합니다.

## 2. 자동화 구성요소별 계약

### 2.1 감시(가온) — 무엇을 보는가

- **allowlist 도메인만** GET: `*.go.kr`, `*.or.kr`, `*.re.kr`, `*.kr` 중 공공기관(복지부·복지로·정부24·여수시·에너지공단·질병관리청·건강보험공단·도로공사·코레일·한전·가스공사).
- 수집 주기: 매일 06:00 KST 1회 + 수동 트리거. 각 페이지의 `최종수정일`·표 값·고시번호를 해시로 저장해 **바뀐 것만** 후보로 올린다.
- 후보 형식(예):
  ```json
  {
    "targetYear": "2027",
    "path": "years.2027.medianIncome.4",
    "oldValue": 6929885,
    "newValue": 7000000,
    "effectiveFrom": "2027-01-01",
    "source": { "label": "보건복지부 고시 제2026-157호", "url": "https://..." },
    "checkedAt": "2027-01-05",
    "evidenceSnippet": "…4인 가구 기준 700만 원으로 결정…"
  }
  ```
- 절대 하지 않는 것: 로그인 필요한 사이트 접근, 환자·개인정보 수집, 유료 API 호출, 기준표 외 파일 수정.

### 2.2 검증(사라) — 체크밸브 규칙

1. **스키마 검증**: `scripts/verify.py`의 `check_rules()`와 동일 기준.
   - `years`에 `2026`·`2027` 존재, `medianIncome` 1~8 오름차순, `thresholds` 32/40/48/50 각 8개 오름차순 + 중위소득×비율과 ±2원 이내.
   - `basic.baseAsset/housingLimit` 4개 지역, `monthlyRates` 주거/일반/금융 > 0, `pension.limits/asset` 존재, `emergency.assetLimit/financialLimit` 1~6인 존재.
   - 모든 `sourceUrl` https, `disclaimer`에 "모의 계산·복지로·주민센터" 포함.
2. **원문 대조**: 후보의 `source.url`이 실제 열리고(200), `checkedAt`·고시번호가 페이지에 있는지 확인. 스니펫과 새 수치가 다르면 반려.
3. **회귀 시험**: `python3 tests/test_v3.py`가 통과해야 한다(PASS 70/70, RED 변이 6/6). 기준표를 바꾸면 계산기 단위 시험이 자동으로 깨지므로, 기대값도 함께 바꾸는 PR이 아니면 머지 금지.
4. **금지 항목 스캔**: `innerHTML`·외부 스크립트·추적기·외부 fetch 0, `js/ara.js`·`js/calculator.js`에 네트워크 코드 0.
5. **버전 동기화**: `version.json.dataVersion` = `data/info.json.meta.dataVersion`; 앱 코드 변경 시 `sw.js VERSION` = `version.json.swVersion` = `js/app.js APP_VERSION`.
6. 통과 시에만[3] PR 단계로 넘어간다. 실패하면 PR을 만들지 않고 `data/welfare-rules-rejected-YYYYMMDD` 로그에 사유를 남긴다.

### 2.3 PR 자동 갱신

- 브랜치: `data/welfare-rules-YYYYMMDD` (앱 코드 브랜치 `feat/*`와 분리).
- 수정 파일: `data/welfare_rules.json`, `version.json`(dataVersion), 필요 시 `data/info.json`(meta.dataVersion·해당 항목 checkedAt), `data/news.json`(변경 소식 1줄).
- PR 제목: `data(rules): 2026~2027 복지 기준 갱신 (YYYY-MM-DD)`
- PR 본문 필수: ① 변경 전→후 표, ② 근거 고시·공고 링크, ③ `verify.py`·`test_v3.py` 결과, ④ "운영 QR 주소 불변" 체크, ⑤ `main` 직접 푸시 없음.
- 머지 게이트: CI 통과 + 독립 감사 1인. 공장 자율 범위(내부 수리·검증된 안전 PR)에 해당하면 자동 머지, 사람 결정이 필요한 기준 변경(지급 대상·금액의 큰 변화)은 대표님 1줄 확인.

### 2.4 배포

```bash
# 배포 후 확인(외부에서)
curl -s https://kongcare.vercel.app/version.json
# 기대: appVersion 3.0.0, dataVersion 2026.12.21.x, swVersion kongcare-v3.0.0
curl -s -o /dev/null -w "%{http_code}\n" "https://kongcare.vercel.app/?install=1"
# 기대: 200
```

- QR 주소 `https://kongcare.vercel.app/?install=1` 은 설치·데이터·버전 어느 갱신에서도 바꾸지 않는다. `scripts/verify.py`가 `index.html`·`version.json`·`manifest.webmanifest`에서 이 주소를 강제 검사한다.
- GitHub Pages를 켜는 것은 **별도 결정**: Pages 주소는 `*.github.io`라 병원 QR과 다른 도메인이 된다. Pages를 쓸 경우 ① 커스텀 도메인을 `kongcare.vercel.app`으로 잡을 수 없으므로(이미 Vercel 소유), 기존 QR은 Vercel에 두고 Pages는 테스트베드로만 쓴다.

### 2.5 폰 PWA 반영 순서 (구현된 동작)

1. 앱 시작 시 `version.json`을 `cache: 'no-store'`로 확인.
2. `dataVersion`이 현재 화면 데이터와 다르면 `loadData(true)` → `initAra()` → `renderAll()` → 토스트. **새로고침 없음**.
3. `sw.js`의 `VERSION`이 바뀌면 새 서비스 워커가 설치되어 `waiting` 상태가 된다. 앱은 `updateBar`를 띄우고 20초 타이머를 건다.
4. 20초 동안 시트(QR·아라)가 닫혀 있으면 `SKIP_WAITING`을 보내고, `controllerchange`에서 새로고침한다. 시트가 열려 있으면 10초 뒤 다시 본다.
5. 사용자가 "지금 적용"을 누르면 즉시 위 과정을 실행한다.
6. `activate`에서 옛 캐시(`kongcare-v2.0.1` 등)를 모두 지우고 `clients.claim()`.
7. `visibilitychange`로 앱에 돌아올 때마다 `swReg.update()`와 데이터 버전 확인을 실행한다.

## 3. 이번 범위에서 하지 않은 것 (정직)

- 가온 감시 스케줄러, 사라 검증 스크립트, 자동 PR 생성기, Vercel 토큰 배선은 **설계만** 했다. 피클 ↔ 콩케어 1탭 데이터 브리지 블록(`pickle-bridge`)도 설계만 했고 코드에는 없다. 실제 배선은 다음 단계다(PC 좌석 $0, GitHub PR API 사용).
- 2027년 기준 중 장애인연금 선정기준액·긴급복지 재산/금융 기준·여수시 120%·희귀질환 140%는 2027년 고시 전이라 2026년 값을 잠정 사용하며 UI에 "2027 고시 전 잠정 기준" 배지가 붙는다.
- GitHub Actions 워크플로는 `docs/workflows/verify.yml`에 두었다(저장소의 GitHub 연결에 workflows 파일 쓰기 권한이 없어 `.github/workflows/`로 옮기지 못한 기존 제약). 연결 설정에서 Actions 권한을 켜거나 GitHub 웹에서 옮기면 즉시 켜진다.
- 실제 폰(S23 Ultra 등) 브라우저·홈 화면 설치·백그라운드 업데이트는 이 환경에서 실측하지 못했다. Chromium 헤드리스(390×844)와 오프라인 모드로만 검증했다.
