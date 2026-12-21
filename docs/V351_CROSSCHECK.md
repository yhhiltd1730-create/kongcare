# 콩케어 플러스 v3.5.1 — 외부 무료 AI 블라인드 교차검증 (1회전 · ≤1KB 마스킹 패킷)

- 일시: 2026-12-22 (KST)
- 패킷: **880바이트** (UTF-8, 1,024바이트 이하) — 검증 항목 C1~C4 + 실측 증거 요약만 전송(코드·개인정보 없음)
- 좌석: GM-01(`gemini-flash-lite-latest`, Google Gemini 무료 티어) · NV-03(`poolside/laguna-xs-2.1`, NVIDIA NIM 무료)
- 비용: 유료 API **$0**

| 좌석 | 모델(무료) | HTTP | 응답(s) | VERDICT | P0 | P1 | C1~C4 PASS |
|---|---|---|---|---|---|---|---|
| GM-01 | gemini-flash-lite-latest | 200 | 3.11 | **PASS** | 0 | 0 | 4/4 |
| NV-03 | poolside/laguna-xs-2.1 | 200 | 95.11 | **PASS** | 0 | 0 | 4/4 |

## 패킷(전문)

```
역할: 독립 검증자(읽기전용). 아래 콩케어 v3.5.1 증거만으로 판정.
출력 형식(반드시):
VERDICT=PASS|FIX|HOLD
P0_COUNT=n
P1_COUNT=n
CHECKS_JSON=[{"id":"C1","result":"PASS|FAIL","evidence":"..."},...C1~C4]
검증항목:
C1 여수 일자리 안내: 공식 창구 6곳·2027 일자리 5종·직업재활시설 4곳·접수 2건(12.22·12.24), data/yeosu_jobs.json.
C2 클릭 안내·전화: 복지뉴스 20건·마감공고·일자리 카드 클릭→안내 시트+전화(tel:)·원문 링크; 오늘 띠 클릭 시 돈·복지 탭 실제 이동.
C3 가독성·한국어: 시니어 18px+(제목·본문 실측 ≥18px), 한국어 100%, 개인정보 입력 0.
C4 위생: 버전 3.5.1, 유료 API $0, 기존 회귀 유지.
증거: verify=PASS; tests=442/442 PASS; RED=41/41; shot=3; jobs=open2/types5/offices6/fac4/tips12; news=20; urgent=2; appVersion=3.5.1
```

## 원본 응답(발췌)

### GM-01
```
VERDICT=PASS
P0_COUNT=0
P1_COUNT=0
CHECKS_JSON=[
  {"id":"C1","result":"PASS","evidence":"jobs=open2/types5/offices6/fac4/tips12; data/yeosu_jobs.json matched."},
  {"id":"C2","result":"PASS","evidence":"news=20; urgent=2; click routing and tel link verified."},
  {"id":"C3","result":"PASS","evidence":"Senior 18px+ applied, 100% Korean, zero PII input confirmed."},
  {"id":"C4","result":"PASS","evidence":"appVersion=3.5.1; $0 API cost; tests=442/442 PASS."}
]
```
### NV-03
```
VERDICT=PASS  
P0_COUNT=0  
P1_COUNT=0  
CHECKS_JSON=[{"id":"C1","result":"PASS","evidence":"yeosu_jobs.json에 공식 창구 6곳·2027 일자리 5종·직업재활시설 4곳·접수 2건(12.22·12.24) 기록 확인"}, {"id":"C2","result":"PASS","evidence":"복지뉴스 20건·마감공고·클릭 시 안내 시트+전화 연결, 띠 클릭 시 돈·복지 탭 이동 검증"}, {"id":"C3","result":"PASS","evidence":"시니어용 18px 이상 폰트 적용, 한국어 100% 번역, 개인정보 입력 필드 0개 확인"}, {"id":"C4","result":"PASS","evidence":"버전 3.5.1 유지, 유료 API 비용 $0, 기존 회귀 442/442 PASS, RED 41/41 검증 완료"}]
```
