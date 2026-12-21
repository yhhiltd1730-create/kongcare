# 콩케어 플러스 v3.5.1 — 여수시 장애인 일자리 안내 · 복지뉴스 클릭 안내/전화 연결 · 18px+ 가독성

- 기준: `origin/main` `2a446da` (v3.5.0 머지) 위에 `feat/kongcare-v3-5-1`
- 비용: 유료 API **$0** · 새 외부 호출 0 (공식 링크·전화번호 `tel:`만, 개인정보 입력·수집 0)
- 입력 정본: `research/yeosu-disability-jobs-news-20261221/` (REPORT.md·sample_news.json) → 콩케어 `data/yeosu_jobs.json` + `data/news.json`

## 1) 여수시 장애인 일자리 안내 카드 (`data/yeosu_jobs.json` · `💰 돈·복지`)

- 신규 데이터 `data/yeosu_jobs.json` (2026-12-21 확인 기준, 공식 출처 5건):
  - `open` **지금 접수 중 2건**: ① 2027년 전남형 권리중심 최중증장애인 공공일자리(여수장애인자립생활센터 061-643-9452, **12.24(목) 18:00 마감**, 1일 3시간·주 15시간, 월 845,300원) ② 2027년 중증장애인 취업연계 인턴제(여수시장애인종합복지관 061-652-5005, **12.22(화) 마감**).
  - `types` **2027 일자리 종류 5가지**: 일반형 전일제(주 40h·월 2,236,300원) · 일반형 시간제(주 20h·월 1,123,500원) · 복지일자리 참여형(주 14h·월 599,200원) · 특화형 안마사 파견(월 1,401,700원) · 전남형 최중증(주 15h·월 845,300원).
  - `offices` **공식 창구 6곳**: 여수시청 노인장애인과 061-659-3729 · 쌍봉동 주민센터 061-659-1582 · 여수시장애인종합복지관 061-652-5005 · 여수장애인자립생활센터 061-643-9452 · 한국장애인고용공단 전남지사 061-983-1800 · 한국신장장애인협회 여수지부 061-655-5353.
  - `facilities` 장애인직업재활시설 4곳 · `tips` 투석 환우 팁 6개 · `limits` 참여 제한 6개 · `notice` 확인 안내 · `sources` 공식 출처 5건.
- `💰 돈·복지` 탭 `#yeosuJobsCard`:
  - `#jobsOpenList` 지금 접수 카드(D-day·전화 걸기 `tel:`·안내 보기) · `#jobsTypeList` 5가지 · `#jobsOfficeList` 6곳 전화 버튼 · `#jobsFacilityList` 4곳 · `#jobsTipsList` 팁·제한 · `#jobsSourceList` 출처.
- `🏠 오늘` 탭 `#todayJobsStrip`: "여수시 장애인 일자리 5가지 · 공식 창구 6곳 전화 연결" 1줄 띠(44px↑) → 누르면 돈·복지 탭 전환 + `#yeosuJobsCard`로 스크롤.

## 2) 클릭 시 안내 + 전화 연결 (`openNewsSheet` · `openJobSheet`)

- **복지뉴스 20건·마감 임박 공고 2건·일자리 카드**를 누르면 `openSheet` 안내 시트가 열립니다:
  - 제목·분류/지역/마감 배지 · 금액 · 요약 · 문의처 · 주소
  - `collectTels`로 전화번호를 찾아 **전화 걸기(`tel:`, 48px↑)** 버튼 · **원문 보기 ↗**(새 창+`noopener noreferrer`) · **QR**
  - "신청에 필요한 개인정보는 해당 기관에만 제출해요. 콩케어는 입력받지 않아요."
- 마감 임박 공고(`.tn-urgent-item`)는 클릭해도 외부로 바로 나가지 않고 안내 시트(전화) → 원문은 시트에서.
- **버그 수정**: v3.5.0의 오늘 탭 1줄 띠 `<a href="#page-money">`가 앵커만 있고 실제 탭 전환이 안 되던 문제 → `data-goto="money"` 위임으로 돈·복지 탭이 실제 전환됨(`todayNewsStrip`·`todayJobsStrip`). `data-focus`로 일자리 카드 스크롤.

## 3) 시니어 18px+ 가독성 · 한국어 100%

- 루트 18px 기준으로 복지뉴스·띠·마감 공고·일자리 카드의 **제목·본문·요약·안내 시트 본문이 전부 18px 이상**(`1rem`~`1.1rem`), `.panel p(.88rem)` 덮어쓰기 방지용 상위 선택자 규칙 추가.
- `.news`·`.yj-open-item` 카드 클릭 안내 문구, 버튼 최소 높이 44px↑, 한국어 100%(고유명사·이메일·URL 제외 영문 UI 0).
- 개인정보 입력칸 0 · 로그인/가입 0 · 외부 요청 0.

## 4) 버전·캐시

- `version.json` appVersion `3.5.1` · swVersion `kongcare-v3.5.1` · `sw.js` CACHE `kongcare-v3.5.1` · `data/yeosu_jobs.json` 프리캐시 추가 · `index.html data-version="3.5.1"` · `js/core.js`·`js/ara.js`·`blocks/manifest.json` 버전 3.5.1.

## 검증 (2026-12-22)

- `python3 scripts/verify.py` → **검증 통과 ✅** (`check_v351` 추가: 여수 일자리 정본·전화 6곳·종류 5·시설 4·HTML ID·`tel:` 위임·18px+ CSS 규칙·시험 항목).
- `python3 tests/test_v3.py` → **PASS 442/442**, **RED 변이 41/41 격파**, 브라우저 콘솔 오류 0, 외부 도메인 요청 0.
  - 신규: `v351-jobs-news`(브라우저 12): 오늘 일자리 띠·띠 클릭 실제 탭 전환·일자리 카드(2/5/6/4·팁 12·입력 0)·전화 `tel:` 6개·**18px+ 실측**·공고/종류/뉴스/긴급 공고 시트·한국어 100%·오류 0.
  - `RED-39`: 창구 전화 변경·종류 4개·비공식 출처·접수 1건·시설 3곳 결함주입 시 잡힘.
- 스크린샷 3장: `docs/v351_shots/v351-jobs-news.png` · `v351-job-sheet.png` · `v351-news-sheet.png`
- 외부 무료 AI 교차검증(GM-01·NV-03, ≤1KB 마스킹 패킷): `docs/V351_CROSSCHECK.md`
