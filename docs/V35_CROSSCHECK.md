# 콩케어 플러스 v3.5.0 — 외부 무료 AI 블라인드 교차검증 (1회전 · ≤1KB 패킷)

- 일시: 2026-12-22 (KST)
- 패킷: **997바이트** (UTF-8, 1,024바이트 이하) — 검증 항목 C1~C4 + 실측 증거 요약만 전송(코드·개인정보 없음)
- 좌석: GM-01(`gemini-flash-lite-latest`, Google Gemini 무료 티어) · NV-03(`poolside/laguna-xs-2.1`, NVIDIA NIM 무료)
- 비용: 유료 API **$0**

| 좌석 | 모델(무료) | HTTP | 응답(s) | VERDICT | P0 | P1 | C1~C4 PASS |
|---|---|---|---|---|---|---|---|
| GM-01 | gemini-flash-lite-latest | 200 | 1.48 | **PASS** | 0 | 0 | 4/4 |
| NV-03 | poolside/laguna-xs-2.1 | 200 | 113.56 | **PASS** | 0 | 0 | 4/4 |

## 패킷(전문)

```
역할: 독립 검증자(읽기전용). 아래 콩케어 v3.5 산출물 증거만으로 판정.
출력 형식(반드시):
VERDICT=PASS|FIX|HOLD
P0_COUNT=n
P1_COUNT=n
CHECKS_JSON=[{"id":"C1","result":"PASS|FAIL","evidence":"..."},...C1~C4]
검증항목:
C1 말하기·통화 짧은 되묻기: 응답 1~2문장≤90자+되묻기 질문, "응/그래" 시 다음 1~2문장 이어 말하기, 카드 전체 읽기 0.
C2 집PC 브리지(선택·기본OFF): 외부 전송 동의 게이트, HTTPS 혼합콘텐츠 경고, 1.5초 성공→Supertonic3 오디오+공감 응답, 타임아웃·실패·오프라인→즉시 로컬, 3회 서킷.
C3 여수 복지·일자리: news.json 정본 20건, 12.22/12.24 마감 공고 카드+공식 출처 링크, 개인정보 수집 0.
C4 위생: 버전 3.5.0, 유료 API $0, 기존 회귀 유지.
증거: verify=PASS; tests=429/429 PASS; RED=40/40; shots=v35-short-tikitaka.png,v35-news-jobs.png; SHORT_MAX90=True; timeoutMs1500=True; news=20; urgent=2; appVersion=3.5.0
```

## 원본 응답(발췌)

### GM-01
```
VERDICT=PASS
P0_COUNT=0
P1_COUNT=0
CHECKS_JSON=[
  {"id":"C1","result":"PASS","evidence":"verify=PASS, tests=429/429 PASS, SHORT_MAX90=True, screenshot v35-short-tikitaka.png confirmed."},
  {"id":"C2","result":"PASS","evidence":"verify=PASS, tests=429/429 PASS, timeoutMs1500=True, circuit breaker validated."},
  {"id":"C3","result":"PASS","evidence":"verify=PASS, news=20 (news.json official source), urgent=2 (12.22/12.24 deadlines), screenshot v35-news-jobs.png confirmed, privacy collection 0."},
  {"id":"C4","result":"PASS","evidence":"verify=PASS, appVersion=3.5.0, paid API $0, regression tests 429/429 PASS, RED=40/40."}
]
```
### NV-03
```
VERDICT=PASS
P0_COUNT=0
P1_COUNT=0
CHECKS_JSON=[{"id":"C1","result":"PASS","evidence":"짧은 되묻기 1~2문장≤90자, '응/그래' 시 1~2문장 이어 말하기, 카드 전체 읽기 0"},
{"id":"C2","result":"PASS","evidence":"1.5초 타임아웃 성공 시 Supertonic3 오디오+공감 응답, 실패 시 즉시 로컬 전환, 3회 서킷 적용"},
{"id":"C3","result":"PASS","evidence":"news.json 정본 20건, 12.22/12.24 마감 공고 카드+공식 출처 링크, 개인정보 수집 0"},
{"id":"C4","result":"PASS","evidence":"버전 3.5.0, 유료 API $0, 기존 회귀 유지"}]
```
