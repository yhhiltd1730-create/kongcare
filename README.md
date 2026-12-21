# 콩케어 (KongCare) v3.0

투석·신장이식 환자와 가족을 위한 **생활지원 정보·자격 자가계산·복지 도우미 앱**입니다.
회원가입·광고·결제·개인정보 수집이 없고, 공식 기관 안내를 정리해 한 화면에 보여 줍니다.

- 서비스 주소: https://kongcare.vercel.app
- 설치 QR(병원 배포용, **변경 금지**): `https://kongcare.vercel.app/?install=1`
- 기준 지역: 여수시 · 전라남도 (전국 공통 제도 포함)

## v3.0의 네 가지

| | 내용 | 파일 |
| --- | --- | --- |
| ① 새 화면 | 큰 글씨(18px 기본, 3단계)·고대비·SVG 아이콘·카드 중심 UI, QR 설치, 자동 업데이트 배너 | `index.html`, `assets/styles.css`, `js/app.js` |
| ② 아라(ARA-01) | 복지 카드를 **탭하거나 길게 누르면** 바텀시트가 툭 튀어나와 쉬운 설명·금액·신청처·서류·주의사항을 안내. 후속 질문 즉시 응답. **기기 내 로컬 규칙 엔진**(외부 AI 호출 0) | `js/ara.js`, `data/ara_knowledge.json` |
| ③ 자격 자가계산기 | 월 소득·가구원 수·재산(주거/기타/금융)·부채·장애 정도·수급 여부를 넣으면 2026~2027 공개 기준으로 생계·의료·주거·교육급여, 장애인연금, 여수시 의료비, 희귀질환 의료비, 긴급복지, 에너지바우처를 **충족/경계/초과/확인 필요**로 분류하고 사유·다음 단계를 표시. **100% 기기 내 계산, 저장·전송 0** | `js/calculator.js`, `data/welfare_rules.json` |
| ④ 자동 업그레이드 | 가온 감시 → 사라 검증 → 기준표 PR → 배포 → PWA 캐시 자동 갱신 배선도 | `docs/AUTO_UPGRADE_PIPELINE_V3.md` |

## 화면

| 화면 | 내용 |
| --- | --- |
| 홈 | 히어로(계산·아라), 마감 D-day, 빠른 동작, 카테고리 타일, 검색, 자주 쓰는 전화, 핵심 카드, 소식 |
| 의료비 | 산정특례(투석·이식 10%), 본인부담상한제, 재난적 의료비, 희귀질환, **여수시 신장장애인 의료비**, 이식 대기 |
| 생활비 | 전기·도시가스·상하수도·통신·에너지바우처 |
| 교통 | 통행료·하이패스, 취득세·자동차세, 기차 50%, 여수 특별교통수단·바우처택시 |
| 돌봄 | 투석 식사 관리, 장애인 등록, 장애인연금, 활동지원, 긴급복지 |
| 계산기 | 2026/2027 기준 전환, 9개 프로그램 모의 계산, 결과 카드·출처·고지 |
| 설치·정보 | QR 설치, 앱/정보/기준표 버전, 개인정보, 아라·계산기 동작 방식(로컬 경계), 기준표 출처 |

모든 카드에서 **아라에게 묻기** 또는 카드 탭·길게 누르기로 설명 시트가 열립니다.

## 기술

- 의존성 없는 정적 사이트(HTML + CSS + Vanilla JS). 빌드 단계 없음.
- PWA: `manifest.webmanifest` + `sw.js` — 홈 화면 설치, 오프라인 열람, 새 버전 자동 감지·자동 적용.
- 데이터 분리: `data/info.json`(지원 정보 20개), `data/welfare_rules.json`(자격 기준표 2026·2027), `data/ara_knowledge.json`(아라 지식·가드레일), `data/news.json`.
- QR은 `vendor/qrcode.js`로 **앱에서 직접** 생성(외부 QR 이미지 서버 의존 없음). QR SVG는 `DOMParser`로 노드화해 삽입합니다(문자열 HTML 주입 코드 0).
- 보안: `innerHTML`·`eval`·외부 스크립트·추적기 0, `js/ara.js`·`js/calculator.js`에 네트워크 코드 없음.

## 검사와 시험

```bash
python3 scripts/verify.py        # 구조·QR 주소·버전·보안·기준표 검사
python3 scripts/verify.py --links  # + 공식 링크 응답 점검
python3 tests/test_v3.py         # 자체 시험 70개 (Playwright Chromium, 로컬 서버, $0)
```

`tests/test_v3.py`는 계산기 단위·RED 변이 6종, 아라 엔진, UI E2E, XSS 안전성, 오프라인 PWA, 새로고침 없는 데이터 업데이트를 검사하고
`tests/receipts/v3_test_receipt_20261221.json` 영수증과 `docs/v3/screenshots/` 캡처를 만듭니다.

## 손보는 방법

[`docs/DATA-UPDATE.md`](docs/DATA-UPDATE.md), [`docs/V3_ARCHITECTURE.md`](docs/V3_ARCHITECTURE.md), [`docs/AUTO_UPGRADE_PIPELINE_V3.md`](docs/AUTO_UPGRADE_PIPELINE_V3.md) 참고.

## 접근성

- 글자 크기 3단계(보통·크게·아주 크게), 고대비 화면
- 모든 버튼 최소 48px 이상 터치 영역, 하단 6탭 내비게이션(74px 고정 높이)
- 화면 읽기 프로그램용 역할·이름(`role="tab"`, `aria-selected`, `aria-live`), 키보드 포커스 링, 모션 최소화 설정 존중

## 법적·의료적 고지

콩케어는 신장장애인 생활·복지·기록 도우미이며 **의료 진단·처방이 아닙니다.**
자가계산 결과는 2026~2027년 공개 기준에 따른 **모의 계산(참고용)**이며, 최종 수급 여부와 금액은 복지로·주민센터(129)에서 확인해야 합니다.
