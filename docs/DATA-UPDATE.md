# 정보·앱 업데이트 방법 (운영 안내)

콩케어는 서버 없이 GitHub와 Vercel만으로 돌아가는 정적 앱입니다.
**앱 코드**와 **지원 정보**를 따로 고칠 수 있게 만들어 두었습니다.

```
index.html            화면(앱 껍데기)
sw.js                 서비스 워커 — 오프라인 저장 · 새 버전 감지
manifest.webmanifest  홈 화면 설치 정보(이름·아이콘·색)
version.json          앱·정보 버전, 설치 QR 주소
data/info.json        지원 정보 20개 항목 (금액·신청처·확인 기준일)
data/news.json        소식·최근 바뀐 내용
vendor/qrcode.js      QR 생성 라이브러리 (외부 서버 없이 앱에서 직접 그림)
icons/                아이콘 세트(192·512·maskable·apple-touch)
scripts/verify.py     배포 전 검사(빌드 대신)
```

## 1. 지원 정보만 바꾸는 경우 (코드 수정 없음)

1. `data/info.json` 에서 해당 항목의 `summary`·`money`·`links`·`checkedAt` 을 고칩니다.
2. `meta.dataVersion` 을 오늘 날짜 형식(`2026.12.13.2`)으로 올립니다.
3. `version.json` 의 `dataVersion` 을 같은 값으로 맞춥니다.
4. `python3 scripts/verify.py` 로 검사한 뒤 커밋 → PR → main 머지.
5. 배포되면 사용자가 앱을 열 때 `version.json` 을 확인해 새 정보를 자동으로 받아옵니다.
   (오프라인이면 저장해 둔 이전 정보를 보여 줍니다.)

## 2. 화면(앱 코드)을 바꾸는 경우

1. `index.html` 을 고칩니다.
2. `sw.js` 의 `const VERSION = 'x.y.z'` 를 올립니다. `version.json` 의 `swVersion`·`appVersion` 도 맞춥니다.
3. 배포 후 사용자가 앱을 열면 "새 버전이 준비되었습니다 — 지금 적용" 띠가 뜨고,
   누르면 새 화면으로 바뀝니다(누르지 않으면 다음에 열 때 적용).

## 3. QR 주소는 절대 바꾸지 않습니다

병원에 이미 붙어 있는 QR은 **`https://kongcare.vercel.app/?install=1`** 을 가리킵니다.
이 주소가 바뀌면 종이 QR이 모두 죽습니다.

- `index.html` 의 `INSTALL_URL`, `version.json` 의 `installUrl`, `manifest.webmanifest` 의 `start_url`(`./`) 을 건드리지 마세요.
- `?install=1` 로 들어오면 **곧바로 설치 안내**가 뜨도록 되어 있습니다(안드로이드: 설치 버튼, 아이폰: 공유→홈 화면에 추가 2단계).
- 화면 안의 링크별 QR은 그 링크 주소로 **앱에서 직접** 그립니다. 외부 QR 이미지 서버가 죽어도 깨지지 않습니다.
- 새로 인쇄할 때는 화면 안의 **"QR 인쇄하기"** 를 쓰면 같은 주소의 QR이 그대로 나옵니다.

## 4. 배포 전 검사

```
python3 scripts/verify.py           # 구조·QR 주소·버전 일관성
python3 scripts/verify.py --links   # + 공식 링크가 아직 열리는지
```

자동 검사를 켜려면 `docs/workflows/verify.yml` 을 저장소의 `.github/workflows/verify.yml` 로 옮기면 됩니다.
그 파일이 push·PR마다 구조 검사를 하고, 매주 일요일 07:00(KST)에 공식 링크 점검을 돌립니다.
(지금 만든 GitHub 연결에는 workflow 파일 쓰기 권한이 없어 `.github/workflows/` 에 바로 넣지 못했습니다.
GitHub 웹에서 파일을 추가하거나, 연결 설정에서 Actions 권한을 켜면 됩니다.)

## 5. 설치·PWA 확인

- 크롬(안드로이드): 주소창 옆 설치 아이콘 또는 메뉴 → 앱 설치.
- 사파리(아이폰): 공유 → 홈 화면에 추가.
- 개발자 도구 → Application 탭에서 Manifest·Service Worker 등록 여부를 확인할 수 있습니다.
- 아이콘을 다시 만들려면: `python3 tools/make_icons.py`
