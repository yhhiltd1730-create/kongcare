#!/usr/bin/env python3
"""콩케어 v3 정적 사이트 검증기 (빌드 대신 쓰는 검사).

  python3 scripts/verify.py            # 구조·내용·보안 검사 (네트워크 없음)
  python3 scripts/verify.py --links    # + 공식 링크가 실제로 열리는지 확인

검사 항목
  1. JSON 6종이 읽히고 필수 항목이 채워져 있는지
  2. 항목 id 중복, 알 수 없는 카테고리, 링크 형식(https)
  3. HTML이 참조하는 로컬 파일(CSS·JS·아이콘·QR 라이브러리·sw.js)이 실제로 있는지
  4. 설치 QR 주소(https://kongcare.vercel.app/?install=1)가 그대로 유지되는지  ← 병원 배포 QR
  5. 버전 표기(version.json ↔ sw.js ↔ index.html ↔ data/info.json)가 서로 맞는지
  6. 안전한 DOM 검사: innerHTML·eval·document.write·외부 스크립트·추적기 금지
  7. 자가계산기 기준표(data/welfare_rules.json) 구조·단조성·출처 검사
  8. 아라 지식(data/ara_knowledge.json)이 20개 항목을 모두 덮고 의료 가드레일이 있는지
  9. 계산기·아라 모듈이 외부로 전송하는 코드(fetch/XHR/beacon/WebSocket)를 갖지 않는지

종료 코드 0 = 통과, 1 = 실패.
"""
import glob
import json
import os
import re
import sys
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INSTALL_URL = "https://kongcare.vercel.app/?install=1"

# TLS를 제공하지 않는 지역 언론사는 http 링크만 열립니다(링크로 여는 것이라 문제 없음).
ALLOW_HTTP_HOSTS = {"www.yeosutimes.com", "news.yeosu.go.kr", "www.yssupport.or.kr"}

errors = []
warnings = []


def fail(msg):
    errors.append(msg)


def warn(msg):
    warnings.append(msg)


def load_json(rel):
    path = os.path.join(ROOT, rel)
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        fail(f"{rel}: 파일이 없습니다")
    except json.JSONDecodeError as e:
        fail(f"{rel}: JSON 문법 오류 — {e}")
    return None


def read_text(rel):
    try:
        with open(os.path.join(ROOT, rel), encoding="utf-8") as f:
            return f.read()
    except FileNotFoundError:
        fail(f"{rel}: 파일이 없습니다")
        return ""


def check_url(url, where):
    if not isinstance(url, str) or not url:
        fail(f"{where}: URL이 비어 있습니다")
        return
    if url.startswith("https://"):
        return
    host = url.split("//")[-1].split("/")[0]
    if url.startswith("http://") and host in ALLOW_HTTP_HOSTS:
        warn(f"{where}: http 링크(해당 사이트는 https 미지원) — {url}")
    else:
        fail(f"{where}: https가 아닙니다 — {url}")


def check_info():
    info = load_json("data/info.json")
    if not info:
        return None
    meta = info.get("meta") or {}
    for key in ("dataVersion", "checkedAt"):
        if not meta.get(key):
            fail(f"data/info.json: meta.{key} 값이 없습니다")
    cats = [c.get("id") for c in info.get("categories", [])]
    for c in info.get("categories", []):
        if not c.get("name"):
            fail(f"data/info.json: 카테고리 {c.get('id')} name 없음")
    items = info.get("items", [])
    if len(items) < 10:
        warn(f"data/info.json: 항목이 {len(items)}개뿐입니다")
    seen = set()
    for it in items:
        iid = it.get("id")
        if not iid:
            fail("data/info.json: id 없는 항목이 있습니다")
            continue
        if iid in seen:
            fail(f"data/info.json: id 중복 — {iid}")
        seen.add(iid)
        for key in ("title", "summary", "checkedAt", "source"):
            if not it.get(key):
                fail(f"data/info.json: {iid} 에 {key} 가 없습니다")
        if it.get("cat") not in cats:
            fail(f"data/info.json: {iid} 의 cat '{it.get('cat')}' 이 카테고리에 없습니다")
        if not it.get("links"):
            fail(f"data/info.json: {iid} 에 공식 링크가 없습니다")
        for link in it.get("links", []):
            check_url(link.get("url", ""), f"data/info.json {iid}")
            if not link.get("label"):
                fail(f"data/info.json: {iid} 링크에 label 이 없습니다")
        if it.get("checkedAt") and not re.match(r"^\d{4}-\d{2}-\d{2}$", it["checkedAt"]):
            fail(f"data/info.json: {iid} checkedAt 형식이 YYYY-MM-DD 가 아닙니다")
    for q in info.get("quick", []):
        if not q.get("label"):
            fail("data/info.json: quick 항목에 label 이 없습니다")
        if not (q.get("tel") or q.get("url")):
            fail(f"data/info.json: quick '{q.get('label')}' 에 tel/url 이 없습니다")
    return info


def check_news():
    news = load_json("data/news.json")
    if not news:
        return None
    if not news.get("updatedAt"):
        fail("data/news.json: updatedAt 이 없습니다")
    if not news.get("news"):
        fail("data/news.json: news 목록이 비어 있습니다")
    for n in news.get("news", []):
        for key in ("date", "source", "title", "url"):
            if not n.get(key):
                fail(f"data/news.json: 소식 항목에 {key} 가 없습니다 — {n.get('title')}")
        check_url(n.get("url", ""), "data/news.json")
    for u in news.get("urgent", []) or []:
        for key in ("deadline", "source", "title", "url"):
            if not u.get(key):
                fail(f"data/news.json: 마감 임박(urgent) 항목에 {key} 가 없습니다 — {u.get('title')}")
        check_url(u.get("url", ""), "data/news.json")
    if news.get("banner"):
        check_url((news.get("banner") or {}).get("url", ""), "data/news.json banner")
    return news


def check_version_and_sw(info):
    version = load_json("version.json")
    if not version:
        return None
    for key in ("appVersion", "dataVersion", "checkedAt"):
        if not version.get(key):
            fail(f"version.json: {key} 가 없습니다")
    if version.get("installUrl") != INSTALL_URL:
        fail(f"version.json: installUrl 이 기존 QR 주소와 다릅니다 — {version.get('installUrl')}")
    if info and version.get("dataVersion") != (info.get("meta") or {}).get("dataVersion"):
        fail(
            f"version.json dataVersion({version.get('dataVersion')}) 과 "
            f"data/info.json dataVersion({(info.get('meta') or {}).get('dataVersion')}) 이 다릅니다"
        )
    sw_path = os.path.join(ROOT, "sw.js")
    if not os.path.exists(sw_path):
        fail("sw.js: 파일이 없습니다")
        return version
    sw = open(sw_path, encoding="utf-8").read()
    m = re.search(r"const VERSION = '([^']+)'", sw)
    if not m:
        fail("sw.js: VERSION 상수를 찾지 못했습니다")
    elif version.get("swVersion") and not version["swVersion"].endswith(m.group(1)):
        fail(f"sw.js VERSION({m.group(1)}) 과 version.json swVersion({version.get('swVersion')}) 이 다릅니다")
    if version.get("appVersion") and m and version["appVersion"] != m.group(1):
        fail(f"sw.js VERSION({m.group(1)}) 과 version.json appVersion({version.get('appVersion')}) 이 다릅니다")
    html = read_text("index.html")
    app = read_text("js/app.js")
    m2 = re.search(r"var APP_VERSION = '([^']+)'", app)
    if not m2:
        fail("js/app.js: APP_VERSION 상수를 찾지 못했습니다")
    elif version.get("appVersion") and m2.group(1) != version["appVersion"]:
        fail(f"js/app.js APP_VERSION({m2.group(1)}) 과 version.json appVersion({version.get('appVersion')}) 이 다릅니다")
    if 'data-version="' + str(version.get("appVersion")) + '"' not in html:
        fail("index.html: body data-version 이 version.json appVersion 과 다릅니다")

    # 서비스 워커 미리 저장 목록이 실제 파일(HTML이 참조하는 것 포함)을 모두 담는지
    pre = re.search(r"const relative = \[(.*?)\];", sw, re.S)
    if not pre:
        fail("sw.js: 미리 저장 목록(relative)을 찾지 못했습니다")
    else:
        pre_text = pre.group(1)
        for asset in (
            "index.html", "manifest.webmanifest", "version.json", "assets/styles.css",
            "js/core.js", "js/family.js", "js/app.js", "js/ara.js", "js/calculator.js",
            "blocks/manifest.json",
            "data/info.json", "data/news.json", "data/yeosu_jobs.json", "data/welfare_rules.json", "data/ara_knowledge.json",
            "data/hospitals.json", "data/taxi_link.json", "data/town_contacts.json",
            "vendor/qrcode.js",
        ):
            if f"'{asset}'" not in pre_text:
                fail(f"sw.js: 미리 저장 목록에 {asset} 이 없습니다")
        for ref in re.findall(r'(?:src|href)="((?:\./)?(?:assets|js|icons|vendor|blocks)/[^"]+)"', html):
            rel = ref[2:] if ref.startswith("./") else ref
            if f"'{rel}'" not in pre_text:
                fail(f"sw.js: HTML이 참조하는 {rel} 이 미리 저장 목록에 없습니다")
    return version


def check_manifest():
    manifest = load_json("manifest.webmanifest")
    if not manifest:
        return
    if manifest.get("start_url") not in ("/", "./"):
        fail(f"manifest.webmanifest: start_url 은 '/' 또는 './' 여야 합니다 — {manifest.get('start_url')}")
    if manifest.get("scope") not in ("/", "./"):
        fail("manifest.webmanifest: scope 는 '/' 또는 './' 여야 합니다")
    if manifest.get("display") not in ("standalone", "fullscreen", "minimal-ui"):
        fail("manifest.webmanifest: display 가 설치형이 아닙니다")
    if "콩케어 플러스" not in manifest.get("name", "") or "KongCare+" not in manifest.get("name", ""):
        fail("manifest.webmanifest: 공식 이름 '콩케어 플러스 (KongCare+)' 가 name 에 없습니다")
    if "콩케어+" not in manifest.get("short_name", ""):
        fail("manifest.webmanifest: short_name 이 '콩케어+' 가 아닙니다")
    if "내 손안의 투석·복지 비서" not in manifest.get("description", ""):
        fail("manifest.webmanifest: 슬로건 '내 손안의 투석·복지 비서' 가 description 에 없습니다")
    icons = manifest.get("icons", [])
    purposes = " ".join(i.get("purpose", "any") for i in icons)
    if "maskable" not in purposes:
        fail("manifest.webmanifest: maskable 아이콘이 없습니다")
    sizes = [i.get("sizes") for i in icons]
    for need in ("192x192", "512x512"):
        if need not in sizes:
            fail(f"manifest.webmanifest: {need} 아이콘이 없습니다")
    for icon in icons:
        src = icon.get("src", "").lstrip("/")
        if not os.path.exists(os.path.join(ROOT, src)):
            fail(f"manifest.webmanifest: 아이콘 파일이 없습니다 — {src}")
    shortcuts = manifest.get("shortcuts", [])
    if not any("install=1" in (s.get("url") or "") for s in shortcuts):
        fail("manifest.webmanifest: 설치 바로가기(?install=1)가 없습니다")
    for s in shortcuts:
        url = s.get("url") or ""
        if "install=1" in url and url != "./?install=1":
            fail(f"manifest.webmanifest: 설치 바로가기 주소가 바뀌었습니다 — {url}")


def check_html(info, rules, knowledge):
    html = read_text("index.html")
    app = read_text("js/app.js")
    family = read_text("js/family.js")
    if not html or not app:
        return
    combined = html + "\n" + app + "\n" + family
    if INSTALL_URL not in html:
        fail(f"index.html: 설치 QR 주소({INSTALL_URL})가 사라졌습니다")
    for u in set(re.findall(r"https://[^\"'\s]*\?install=1", combined)):
        if u != INSTALL_URL:
            fail(f"index.html: QR 주소가 다른 도메인으로 바뀌었습니다 — {u}")
    if html.count('name="aiChoice"') != 3:
        fail("index.html: 선택형 AI 연결 라디오(name=\"aiChoice\") 3개가 아닙니다")
    if html.count('name="aiChoiceSenior"') != 3:
        fail("index.html: 큰 글씨 안내 AI 선택 라디오(name=\"aiChoiceSenior\") 3개가 아닙니다")
    for rid in ("aiChoicePickle", "aiChoiceCarrier", "aiChoiceStandalone"):
        if ('id="' + rid + '"') not in html:
            fail(f"index.html: AI 연결 선택 {rid} 가 없습니다")
    for need in (
        'rel="manifest"', "manifest.webmanifest", "serviceWorker", "sw.js", "vendor/qrcode.js",
        "data/info.json", "data/welfare_rules.json", "data/ara_knowledge.json",
        "beforeinstallprompt", "apple-touch-icon", "assets/styles.css", "js/core.js", "js/app.js", "js/ara.js", "js/calculator.js",
        "KongCareCore", "blockManager",
        "콩케어 플러스", "KongCare+", "내 손안의 투석·복지 비서", "CareBlock",
        "Scope Lock", "영역만 다뤄요", "특화 케어블록",
        "서류·자료 정리를 도울 AI를 함께 연결할까요?", "피클(개인 비서)",
        "폰 기본·통신사 AI", "모두의 AI", "없이 콩케어만 단독 사용",
        "play.google.com/store/search", "apps.apple.com/kr/search",
        "큰 글씨 · 고대비 안내", "콩케어 플러스, 홈 화면에 넣을까요?",
        "예, 바로 설치 화면 열기", "직접 할게요 · 건너뛰기", "소리로 듣기",
        "speechSynthesis", "SpeechSynthesisUtterance",
        "서류 정리를 도와주는 AI를 함께 쓸까요?",
        "웹 보안상 앱이 몰래 다른 앱을 설치할 수 없어요",
        # v3.1 가족·보호자 모드 · 큰 동의 창 · 화면 안내 · 병원 Beta
        "여수 한국병원 시범 테스트 · Beta", "기본 앱은 전국 공용", "?hosp=hankook", "hospitals.json",
        "가족·보호자 모드", "폰 연락처에서 자녀 고르기", "문자 앱에서 고르기",
        "가족에게 문자로 보내기", "가족에게 오늘 상태 보내기",
        "kc.familyContacts", "kc.familyConsent", "kc.medsToday",
        "네, 허락할게요", "아니요, 나중에요", "role=family",
        "사용 방법 쉽게 보기", "닫기 / 다음부터 숨기기",
        "다음 창으로 넘어가 드릴까요?", "1·2·3번 중 몇 번으로 들어갈까요?",
        "궁금하신 게 뭐신가요?", "더 궁금하신 점이 있으세요?",
        "지금 여신 화면", "guideBack", "guideSheetSteps", "guideJumpList",
        "guardianChecklist", "familyInviteQr", "familyShareConsent",
        "민감한 진단명·병원 기록은 빼고 보내요",
        # v3.2 콜택시·투석 패턴·이식일정·내 동네·투석 기록·서류 1장
        "dialysisTaxiRoot", "taxiLinkRoot", "transplantScheduleRoot", "townContactsRoot", "printChecklistArea",
        "콜택시", "투석", "내 동네", "투석 가는 날",
    ):
        if need not in combined:
            fail(f"index.html/js: '{need}' 가 없습니다")
    if "https://kongcare.vercel.app/?install=1" not in family:
        fail("js/family.js: 병원 설치 QR 주소(INSTALL_URL)가 없습니다")
    if "INSTALL_URL + '&role=family'" not in family:
        fail("js/family.js: 가족 초대 링크는 INSTALL_URL 에 &role=family 를 붙여 만들어야 합니다")
    if "https://kongcare.vercel.app/?install=1" not in html:
        fail("index.html: 설치 QR 주소가 사라졌습니다")
    for asset in re.findall(r'(?:src|href)="((?:\./)?[A-Za-z0-9_./-]+\.(?:css|js|png|json|webmanifest))"', html):
        rel = asset.lstrip("./")
        if not os.path.exists(os.path.join(ROOT, rel)):
            fail(f"index.html: 참조 파일이 없습니다 — {asset}")
    if "</html>" not in html:
        fail("index.html: </html> 로 닫히지 않았습니다")
    if 'id="admin' in html:
        fail("index.html: 공개 화면에 관리자 패널(id=admin…)이 남아 있습니다")
    if "<script src=\"http" in html or "<link rel=\"stylesheet\" href=\"http" in html:
        fail("index.html: 외부 스크립트·스타일을 불러옵니다")

    # 안전한 DOM: 스크립트에서 문자열 HTML 주입·동적 실행 금지
    banned = [
        (r"innerHTML", "innerHTML"),
        (r"outerHTML", "outerHTML"),
        (r"insertAdjacentHTML", "insertAdjacentHTML"),
        (r"document\.write", "document.write"),
        (r"\beval\s*\(", "eval("),
        (r"new\s+Function\s*\(", "new Function"),
        (r"srcdoc", "srcdoc"),
    ]
    script_files = ["index.html", "js/app.js", "js/ara.js", "js/family.js", "js/calculator.js", "js/core.js", "sw.js"] + sorted(
        os.path.relpath(p, ROOT) for p in glob.glob(os.path.join(ROOT, "blocks", "*", "block.js"))
    )
    for rel in script_files:
        text = read_text(rel)
        for pat, label in banned:
            if re.search(pat, text):
                fail(f"{rel}: 금지된 코드 '{label}' 가 있습니다")
    # 추적기·외부 분석 금지
    tracker_pat = re.compile(r"(googletagmanager|google-analytics|\bgtag\s*\(|analytics\.js|sentry|hotjar|mixpanel|facebook\.net)", re.I)
    for rel in script_files:
        if tracker_pat.search(read_text(rel)):
            fail(f"{rel}: 외부 추적기 흔적이 있습니다")

    # 계산기·아라·가족 로직·블록 스크립트는 외부 전송 코드가 없어야 한다
    local_only_files = ["js/ara.js", "js/family.js", "js/calculator.js"] + sorted(
        os.path.relpath(p, ROOT) for p in glob.glob(os.path.join(ROOT, "blocks", "*", "block.js"))
    )
    for rel in local_only_files:
        text = read_text(rel)
        for pat in ("fetch(", "XMLHttpRequest", "sendBeacon", "WebSocket", "import("):
            if pat in text:
                fail(f"{rel}: 로컬 전용 모듈에 네트워크 코드 '{pat}' 가 있습니다")
    # app.js·core.js 의 fetch 대상은 로컬 상대 경로만
    for rel in ("js/app.js", "js/core.js"):
        for target in re.findall(r"fetch\s*\(\s*['\"]([^'\"]+)['\"]", read_text(rel)):
            if target.startswith("http"):
                fail(f"{rel}: 외부 fetch 대상 — {target}")

    # 법적·의료적 고지 문구
    all_code = combined
    for rel in sorted(os.path.relpath(p, ROOT) for p in glob.glob(os.path.join(ROOT, "blocks", "*", "block.js"))):
        all_code += "\n" + read_text(rel)
    for need, label in (
        ("의료 진단", "의료 진단 아님 고지"),
        ("복지로", "복지로 확인 고지"),
        ("주민센터", "주민센터 확인 고지"),
        ("모의 계산", "모의 계산 고지"),
        ("기기 안에서만", "기기 내 계산 고지"),
        ("식약처", "식약처 웰니스 판단기준 경계 고지"),
        ("AI 기본법", "한국 AI기본법 고지"),
        ("의료기기", "의료기기 아님 고지"),
        ("진료실 제시용 1장", "진료실 1장 요약"),
        ("오프라인 QR", "오프라인 QR"),
        ("인쇄 카드", "인쇄 카드"),
        ("판정", "수치 판정 금지 고지"),
    ):
        if need not in all_code:
            fail(f"index.html/js/blocks: '{label}' 문구('{need}')가 없습니다")

    if not rules:
        fail("welfare_rules.json 이 없어 계산기 고지를 확인하지 못했습니다")
    if not knowledge:
        fail("ara_knowledge.json 이 없어 아라 고지를 확인하지 못했습니다")


def check_rules(info):
    rules = load_json("data/welfare_rules.json")
    if not rules:
        return None
    for key in ("schemaVersion", "title", "updatedAt", "disclaimer", "localOnlyNotice", "programs", "years"):
        if not rules.get(key):
            fail(f"data/welfare_rules.json: {key} 가 없습니다")
    disc = rules.get("disclaimer", "")
    for need in ("모의 계산", "복지로", "주민센터"):
        if need not in disc:
            fail(f"data/welfare_rules.json: disclaimer 에 '{need}' 고지가 없습니다")
    prog_ids = [p.get("id") for p in rules.get("programs", [])]
    for need in ("basic", "medical", "housing", "education", "pension", "yeosuKidney", "rareDisease", "emergency", "energyVoucher"):
        if need not in prog_ids:
            fail(f"data/welfare_rules.json: 프로그램 {need} 가 없습니다")
    for p in rules.get("programs", []):
        for key in ("title", "cardTitle", "summary", "nextSteps", "source", "sourceUrl"):
            if not p.get(key):
                fail(f"data/welfare_rules.json: 프로그램 {p.get('id')} 에 {key} 가 없습니다")
        check_url(p.get("sourceUrl", ""), f"welfare_rules program {p.get('id')}")

    for year in ("2026", "2027"):
        yr = (rules.get("years") or {}).get(year)
        if not yr:
            fail(f"data/welfare_rules.json: {year} 년도 기준이 없습니다")
            continue
        med = yr.get("medianIncome") or {}
        vals = []
        for i in range(1, 9):
            v = med.get(str(i))
            if not isinstance(v, (int, float)) or v <= 0:
                fail(f"welfare_rules {year}: medianIncome.{i} 가 없습니다")
            else:
                vals.append(v)
        if len(vals) == 8 and any(vals[i] >= vals[i + 1] for i in range(7)):
            fail(f"welfare_rules {year}: medianIncome 이 오름차순이 아닙니다")
        th = yr.get("thresholds") or {}
        for key in ("32", "40", "48", "50"):
            arr = th.get(key) or []
            if len(arr) != 8:
                fail(f"welfare_rules {year}: thresholds.{key} 길이가 8이 아닙니다")
            elif any(arr[i] >= arr[i + 1] for i in range(7)):
                fail(f"welfare_rules {year}: thresholds.{key} 가 오름차순이 아닙니다")
            else:
                # 공식 표와 중위소득×비율이 크게 어긋나지 않는지(반올림 오차 수준)
                rate = int(key) / 100.0
                for i, v in enumerate(arr):
                    expect = vals[i] * rate
                    if abs(v - expect) > 2:
                        fail(f"welfare_rules {year}: thresholds.{key}[{i+1}]={v} 이 중위소득×{rate} ({expect:.1f}) 와 어긋납니다")
        b = yr.get("basic") or {}
        for region in ("seoul", "gyeonggi", "metro", "other"):
            if not (b.get("baseAsset") or {}).get(region):
                fail(f"welfare_rules {year}: basic.baseAsset.{region} 없음")
            if not (b.get("housingLimit") or {}).get(region):
                fail(f"welfare_rules {year}: basic.housingLimit.{region} 없음")
        rates = b.get("monthlyRates") or {}
        for k in ("housing", "general", "financial"):
            if not isinstance(rates.get(k), (int, float)) or rates.get(k) <= 0:
                fail(f"welfare_rules {year}: basic.monthlyRates.{k} 없음")
        pen = yr.get("pension") or {}
        if not (pen.get("limits") or {}).get("single") or not (pen.get("limits") or {}).get("couple"):
            fail(f"welfare_rules {year}: pension.limits 없음")
        if not pen.get("baseAsset") or not pen.get("financialDeduction"):
            fail(f"welfare_rules {year}: pension 재산 공제 없음")
        em = yr.get("emergency") or {}
        if not em.get("assetLimit") or not em.get("financialLimit"):
            fail(f"welfare_rules {year}: emergency 기준 없음")
        else:
            for i in range(1, 7):
                if not em["financialLimit"].get(str(i)):
                    fail(f"welfare_rules {year}: emergency.financialLimit.{i} 없음")
        if not yr.get("sources"):
            fail(f"welfare_rules {year}: sources 가 없습니다")
        for s in yr.get("sources", []):
            check_url(s.get("url", ""), f"welfare_rules {year} source")
        confirmed = yr.get("confirmedPrograms") or []
        if year == "2026":
            for need in prog_ids:
                if need not in confirmed:
                    fail(f"welfare_rules 2026: {need} 가 confirmedPrograms 에 없습니다")
        if year == "2027":
            for need in ("basic", "medical", "housing", "education"):
                if need not in confirmed:
                    fail(f"welfare_rules 2027: {need} 가 confirmedPrograms 에 없습니다")
    if info:
        if rules.get("updatedAt") != "2026-12-21":
            warn(f"welfare_rules updatedAt 이 2026-12-21 이 아닙니다 — {rules.get('updatedAt')}")
    return rules


def check_knowledge(info, rules):
    kn = load_json("data/ara_knowledge.json")
    if not kn:
        return None
    for key in ("name", "tagline", "disclaimer", "localNote", "docsNote", "guardrails", "items"):
        if not kn.get(key):
            fail(f"data/ara_knowledge.json: {key} 가 없습니다")
    disc = kn.get("disclaimer", "")
    for need in ("의료 진단", "복지로", "주민센터"):
        if need not in disc:
            fail(f"data/ara_knowledge.json: disclaimer 에 '{need}' 고지가 없습니다")
    guard = kn.get("guardrails") or {}
    em = guard.get("emergency") or {}
    if not em.get("keywords") or not em.get("reply"):
        fail("data/ara_knowledge.json: 응급 가드레일이 없습니다")
    if "119" not in em.get("reply", ""):
        fail("data/ara_knowledge.json: 응급 가드레일 답변에 119 가 없습니다")
    med = guard.get("medical") or []
    if len(med) < 2:
        fail("data/ara_knowledge.json: 의료 가드레일 패턴이 2개 미만입니다")
    for g in med:
        if not g.get("pattern") or not g.get("reply"):
            fail("data/ara_knowledge.json: 의료 가드레일 항목에 pattern/reply 가 없습니다")
        else:
            try:
                re.compile(g["pattern"])
            except re.error as e:
                fail(f"data/ara_knowledge.json: 잘못된 정규식 — {e}")
    glob = kn.get("global") or {}
    for key in ("help", "calc", "install", "contact", "family", "aiBridge"):
        if not (glob.get(key) or {}).get("patterns") or not (glob.get(key) or {}).get("reply"):
            fail(f"data/ara_knowledge.json: global.{key} 가 없습니다")
    for gkey, gval in glob.items():
        for pat in (gval or {}).get("patterns", []):
            try:
                re.compile(pat)
            except re.error as e:
                fail(f"data/ara_knowledge.json: global.{gkey} 정규식 오류 — {e}")
    items = kn.get("items") or {}
    if info:
        for it in info.get("items", []):
            iid = it.get("id")
            entry = items.get(iid)
            if not entry:
                fail(f"data/ara_knowledge.json: 항목 {iid} 지식이 없습니다")
                continue
            if not entry.get("aliases"):
                fail(f"data/ara_knowledge.json: {iid} aliases 가 없습니다")
            if not entry.get("easy"):
                fail(f"data/ara_knowledge.json: {iid} easy 설명이 없습니다")
            if not isinstance(entry.get("docs"), list):
                fail(f"data/ara_knowledge.json: {iid} docs 가 배열이 아닙니다")
            if not isinstance(entry.get("tips"), list) or not entry.get("tips"):
                fail(f"data/ara_knowledge.json: {iid} tips 가 없습니다")
            for rid in entry.get("related", []):
                if rid not in items:
                    fail(f"data/ara_knowledge.json: {iid} related '{rid}' 가 없습니다")
            cp = entry.get("calcProgram")
            if cp and rules and cp not in [p.get("id") for p in rules.get("programs", [])]:
                fail(f"data/ara_knowledge.json: {iid} calcProgram '{cp}' 가 기준표에 없습니다")
    for iid in items:
        if info and iid not in [i.get("id") for i in info.get("items", [])]:
            warn(f"data/ara_knowledge.json: info.json 에 없는 항목 {iid}")
    return kn


def check_ara_scope():
    k = load_json("data/ara_knowledge.json")
    if not k:
        return
    sc = k.get("scope") or {}
    for key in ("domain", "outPattern", "allowPattern", "reply"):
        if not sc.get(key):
            fail(f"data/ara_knowledge.json: scope.{key} 가 없습니다")
    for word in ("공장", "주식", "날씨"):
        if word not in (sc.get("outPattern") or ""):
            fail(f"data/ara_knowledge.json: scope.outPattern 에 '{word}' 가 없습니다")
    for word in ("투석", "장애", "복지"):
        if word not in (sc.get("allowPattern") or ""):
            fail(f"data/ara_knowledge.json: scope.allowPattern 에 '{word}' 가 없습니다")
    if "영역만" not in (sc.get("reply") or ""):
        fail("data/ara_knowledge.json: scope.reply 에 범위 안내 문구가 없습니다")


def check_blocks(info, rules):
    manifest = load_json("blocks/manifest.json")
    if not manifest:
        return None
    for key in ("schemaVersion", "core", "blocks"):
        if not manifest.get(key):
            fail(f"blocks/manifest.json: {key} 가 없습니다")
    core_meta = manifest.get("core") or {}
    if core_meta.get("name") != "CareBlock":
        fail("blocks/manifest.json: core.name 이 블록 엔진명 'CareBlock' 이 아닙니다")
    scope_meta = core_meta.get("scope") or {}
    if not all(k in (scope_meta.get("domain") or "") for k in ("신장", "투석", "복약", "진료")):
        fail("blocks/manifest.json: core.scope.domain 에 신장·투석·복약·진료 영역이 없습니다")
    if "outOfScope" not in scope_meta or "cloneNote" not in scope_meta:
        fail("blocks/manifest.json: core.scope.outOfScope/cloneNote 가 없습니다")
    blocks = manifest.get("blocks", [])
    ids = [b.get("id") for b in blocks]
    for need in ("welfare-calc", "ara-ai", "hospital-link", "medication", "lifestyle-trends",
                 "taxi-link", "dialysis-taxi", "transplant-schedule", "town-contacts"):
        if need not in ids:
            fail(f"blocks/manifest.json: 블록 {need} 가 없습니다")
    sw = read_text("sw.js")
    pre = re.search(r"const relative = \[(.*?)\];", sw, re.S)
    pre_text = pre.group(1) if pre else ""
    for b in blocks:
        bid = b.get("id")
        for key in ("name", "summary", "entry", "icon", "caps", "privacy"):
            if not b.get(key):
                fail(f"blocks/manifest.json: {bid} 에 {key} 가 없습니다")
        if b.get("privacy") != "local-only":
            fail(f"blocks/manifest.json: {bid} privacy 가 local-only 가 아닙니다 — {b.get('privacy')}")
        entry = b.get("entry") or ""
        if entry.startswith("http"):
            fail(f"blocks/manifest.json: {bid} entry 가 외부 URL 입니다 — {entry}")
        if not os.path.exists(os.path.join(ROOT, entry)):
            fail(f"blocks/manifest.json: {bid} entry 파일이 없습니다 — {entry}")
        else:
            code = read_text(entry)
            if "KongCareCore.define" not in code or ("id: '" + str(bid) + "'") not in code:
                fail(f"{entry}: KongCareCore.define({{ id: '{bid}' ... }}) 등록이 없습니다")
            if "innerHTML" in code:
                fail(f"{entry}: innerHTML 이 있습니다")
        if ("'" + entry + "'") not in pre_text:
            fail(f"sw.js: 블록 스크립트 {entry} 가 미리 저장 목록에 없습니다")
    if "'blocks/manifest.json'" not in pre_text:
        fail("sw.js: blocks/manifest.json 이 미리 저장 목록에 없습니다")
    if not os.path.exists(os.path.join(ROOT, "js", "core.js")):
        fail("js/core.js: 파일이 없습니다")
    core = read_text("js/core.js")
    if "KongCareCore" not in core or "define" not in core:
        fail("js/core.js: 블록 레지스트리(define)가 없습니다")

    # 경계 문구(블록별)
    life = read_text("blocks/lifestyle-trends/block.js")
    for need in ("판정", "위험", "용량", "식약처", "AI 기본법", "추이", "의학적"):
        if need not in life:
            fail(f"blocks/lifestyle-trends/block.js: 경계 문구 '{need}' 가 없습니다")
    med = read_text("blocks/medication/block.js")
    for need in ("추천", "조절", "의료진", "약사"):
        if need not in med:
            fail(f"blocks/medication/block.js: 경계 문구 '{need}' 가 없습니다")
    hosp = read_text("blocks/hospital-link/block.js")
    for need in ("EMR", "오프라인", "인쇄", "외부 서버", "의료 진단", "본인 입력"):
        if need not in hosp:
            fail(f"blocks/hospital-link/block.js: 문구 '{need}' 가 없습니다")
    # v3.2 블록 경계: 자동 발신·자동 배차·자동 전환 금지, 미확인 번호 지어냄 금지, 의료 판정 문구 금지
    new_blocks = ["blocks/taxi-link/block.js", "blocks/dialysis-taxi/block.js", "blocks/transplant-schedule/block.js", "blocks/town-contacts/block.js"]
    for rel in new_blocks:
        text = read_text(rel)
        for bad in ("자동으로 배차", "배차 확정", "자동 전환", "자동으로 전환"):
            if bad in text:
                fail(f"{rel}: 금지 문구 '{bad}' 가 있습니다")
        for pat in (r"location\.href\s*=\s*['\"]tel:", r"window\.location\s*=\s*['\"]tel:", r"\.click\(\)\s*;?\s*//\s*tel", r"autoCall"):
            if re.search(pat, text):
                fail(f"{rel}: 사용자 탭 없이 tel: 를 실행하는 코드 흔적({pat})이 있습니다")
    for rel in ("blocks/hospital-link/block.js", "blocks/taxi-link/block.js", "blocks/dialysis-taxi/block.js", "blocks/transplant-schedule/block.js", "blocks/town-contacts/block.js"):
        text = read_text(rel)
        for bad in ("정상입니다", "위험합니다", "위험해요", "늘리세요", "줄이세요", "목표 초과", "복용량을 늘", "복용량을 줄"):
            if bad in text:
                fail(f"{rel}: 의료 판정·용량 안내 문구 '{bad}' 가 있습니다")
    # v3.2: 이전 오류 정정 확인 (여수 특별교통수단 24시간·바우처 15회/10만 원·한국병원 실번호)
    info = load_json("data/info.json") or {}
    yt = (next((x for x in info.get("items", []) if x.get("id") == "yeosu-transport"), {}) or {})
    yt_blob = json.dumps(yt, ensure_ascii=False)
    for need in ("24시간", "15회", "10만", "1588-0199", "1899-1110"):
        if need not in yt_blob:
            fail(f"data/info.json yeosu-transport: '{need}' 안내가 없습니다")
    if "05:00~23:00" in yt_blob or "새벽 5시" in yt_blob:
        fail("data/info.json yeosu-transport: 오래된 운영시간(05:00~23:00)이 남아 있습니다")
    hh = load_json("data/hospitals.json") or {}
    hk = ((hh.get("hospitals") or {}).get("hankook") or {}).get("fields") or {}
    if "061-689-9045" not in json.dumps(hk, ensure_ascii=False):
        fail("data/hospitals.json: 여수한국병원 인공신장실 실번호(061-689-9045)가 없습니다")
    if "061-653-2000" not in json.dumps(hk, ensure_ascii=False):
        fail("data/hospitals.json: 여수한국병원 대표번호(061-653-2000)가 없습니다")
    return manifest


def check_taxi_link():
    d = load_json("data/taxi_link.json")
    if not d:
        return None
    for key in ("schemaVersion", "checkedAt", "operators", "places", "rules", "scripts", "links"):
        if not d.get(key):
            fail(f"data/taxi_link.json: {key} 가 없습니다")
    ops = d.get("operators") or {}
    for oid in ("yeosu", "jeonnam"):
        if oid not in ops:
            fail(f"data/taxi_link.json: operators.{oid} 가 없습니다")
    phone_re = re.compile(r"^(1[0-9]{2,3}(-?[0-9]{3,4})?|0[2-6][0-9]?-?[0-9]{3,4}-?[0-9]{4}|119)$")
    def check_phone(entry, where):
        tel = str(entry.get("tel") or "")
        if not phone_re.match(tel):
            fail(f"{where}: 전화번호 형식이 아닙니다 — {tel}")
        su = entry.get("sourceUrl") or ""
        if not su.startswith("https://"):
            fail(f"{where}: 전화번호에 https sourceUrl 이 없습니다")
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", str(entry.get("checkedAt") or "")):
            fail(f"{where}: checkedAt(YYYY-MM-DD) 이 없습니다")
    for oid, op in ops.items():
        if not str(op.get("primaryPhone") or ""):
            fail(f"data/taxi_link.json: {oid} primaryPhone 없음")
        if not str(op.get("sourceUrl") or "").startswith("https://"):
            fail(f"data/taxi_link.json: {oid} sourceUrl 이 https 가 아닙니다")
        for p in op.get("phones", []):
            check_phone(p, f"taxi_link {oid} phone")
        for a in op.get("apps", []):
            for k in ("playUrl", "iosUrl", "webUrl"):
                if a.get(k):
                    check_url(a[k], f"taxi_link {oid} app")
    for pid, pl in (d.get("places") or {}).items():
        if not str(pl.get("name") or ""):
            fail(f"data/taxi_link.json: places.{pid} name 없음")
        if not str(pl.get("sourceUrl") or "").startswith("https://"):
            fail(f"data/taxi_link.json: places.{pid} sourceUrl 이 https 가 아닙니다")
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", str(pl.get("checkedAt") or "")):
            fail(f"data/taxi_link.json: places.{pid} checkedAt 없음")
    hk = (d.get("places") or {}).get("hankook") or {}
    if hk.get("dialysisTel") != "061-689-9045":
        fail("data/taxi_link.json: 한국병원 인공신장실 번호가 061-689-9045 가 아닙니다")
    if ((d.get("places") or {}).get("cnuh") or {}).get("transplantCenterTel") != "062-220-5094":
        fail("data/taxi_link.json: 전남대병원 장기이식센터 번호가 062-220-5094 가 아닙니다")
    for ln in d.get("links", []):
        check_url(ln.get("url", ""), "taxi_link links")
        if not str(ln.get("sourceUrl") or "").startswith("https://"):
            fail(f"data/taxi_link.json link '{ln.get('id')}' sourceUrl 없음")
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", str(ln.get("checkedAt") or "")):
            fail(f"data/taxi_link.json link '{ln.get('id')}' checkedAt 없음")
    blob = json.dumps(d, ensure_ascii=False)
    for bad in ("자동으로 배차", "배차 확정", "자동 전환"):
        if bad in blob:
            fail(f"data/taxi_link.json: 금지 문구 '{bad}' 가 있습니다")
    if re.search(r"010-\d{4}-\d{4}", blob) or re.search(r"\d{6}-\d{7}", blob):
        fail("data/taxi_link.json: 개인 전화번호·주민번호 패턴이 들어 있습니다")
    return d


def check_town_contacts():
    d = load_json("data/town_contacts.json")
    if not d:
        return None
    for key in ("schemaVersion", "checkedAt", "towns", "healthOffices", "national", "scripts"):
        if not d.get(key):
            fail(f"data/town_contacts.json: {key} 가 없습니다")
    phone_re = re.compile(r"^(1[0-9]{2,3}(-?[0-9]{3,4})?|0[2-6][0-9]?-?[0-9]{3,4}-?[0-9]{4}|119)$")
    for t in d.get("towns", []):
        if not t.get("name") or not t.get("officeName"):
            fail(f"data/town_contacts.json: 동 이름/주민센터명 누락 — {t.get('id')}")
        if not str(t.get("sourceUrl") or "").startswith("https://"):
            fail(f"data/town_contacts.json: {t.get('id')} sourceUrl 없음")
        if t.get("verified") is False and t.get("phones"):
            fail(f"data/town_contacts.json: {t.get('id')} 미확인인데 전화번호를 지어 넣었습니다")
        if t.get("verified") is True and not t.get("phones"):
            fail(f"data/town_contacts.json: {t.get('id')} 확인됨인데 전화번호가 없습니다")
        for p in t.get("phones", []):
            if not phone_re.match(str(p.get("tel") or "")):
                fail(f"data/town_contacts.json: {t.get('id')} 전화번호 형식 오류 — {p.get('tel')}")
    for grp in ("healthOffices", "national"):
        for it in d.get(grp, []):
            if not phone_re.match(str(it.get("tel") or "")):
                fail(f"data/town_contacts.json: {grp} {it.get('id')} 전화번호 형식 오류 — {it.get('tel')}")
            if not str(it.get("sourceUrl") or "").startswith("https://"):
                fail(f"data/town_contacts.json: {grp} {it.get('id')} sourceUrl 없음")
    ch = d.get("cityHall") or {}
    if ch.get("verified") is False and ch.get("phones"):
        fail("data/town_contacts.json: 시청 미확인인데 전화번호를 지어 넣었습니다")
    ssang = [t for t in d.get("towns", []) if t.get("id") == "ssangbong"]
    if not ssang or not any(p.get("tel") == "061-659-1570" for p in ssang[0].get("phones", [])):
        fail("data/town_contacts.json: 쌍봉동 주민센터 061-659-1570 이 없습니다")
    blob = json.dumps(d, ensure_ascii=False)
    if not any(x.get("tel") == "129" for x in d.get("national", [])):
        fail("data/town_contacts.json: 129 폴백이 없습니다")
    if not any(x.get("tel") == "1577-1000" for x in d.get("national", [])) or not any(x.get("tel") == "1355" for x in d.get("national", [])):
        fail("data/town_contacts.json: 1577-1000·1355 가 없습니다")
    if re.search(r"010-\d{4}-\d{4}", blob) or re.search(r"\d{6}-\d{7}", blob):
        fail("data/town_contacts.json: 개인 전화번호·주민번호 패턴이 들어 있습니다")
    return d


def check_hospitals():
    h = load_json("data/hospitals.json")
    if not h:
        return None
    for key in ("schemaVersion", "updatedAt", "defaultBadge", "hospitals"):
        if not h.get(key):
            fail(f"data/hospitals.json: {key} 가 없습니다")
    db = h.get("defaultBadge") or {}
    if db.get("label") != "여수 한국병원 시범 테스트 · Beta":
        fail("data/hospitals.json: defaultBadge.label 이 '여수 한국병원 시범 테스트 · Beta' 가 아닙니다")
    hosp = h.get("hospitals") or {}
    if "hankook" not in hosp:
        fail("data/hospitals.json: hospitals.hankook 블록이 없습니다")
    for hid, entry in hosp.items():
        for key in ("id", "name", "badge", "summary", "fields", "guide"):
            if not entry.get(key):
                fail(f"data/hospitals.json: {hid} 에 {key} 가 없습니다")
        if entry.get("id") != hid:
            fail(f"data/hospitals.json: {hid} id 가 키와 다릅니다")
        fields = entry.get("fields") or {}
        for fk, f in fields.items():
            st = f.get("status")
            if st not in ("confirmed", "placeholder"):
                fail(f"data/hospitals.json: {hid}.{fk} status 는 confirmed/placeholder 여야 합니다 — {st}")
            elif st == "confirmed":
                if not str(f.get("value") or "").strip():
                    fail(f"data/hospitals.json: {hid}.{fk} 확인된 정보인데 값이 비어 있습니다")
            else:
                if str(f.get("value") or "").strip():
                    fail(f"data/hospitals.json: {hid}.{fk} placeholder 인데 값을 지어넣었습니다")
                if not f.get("note"):
                    fail(f"data/hospitals.json: {hid}.{fk} placeholder 에 note 가 없습니다")
    return h


def check_links(info, news):
    urls = set()
    if info:
        for it in info.get("items", []):
            for link in it.get("links", []):
                urls.add(link["url"])
    if news:
        for n in news.get("news", []):
            urls.add(n["url"])
    ua = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36"
    allowed_fail = {"play.google.com"}
    for url in sorted(urls):
        host = urllib.parse.urlparse(url).hostname or ""
        req = urllib.request.Request(url, headers={"User-Agent": ua})
        try:
            with urllib.request.urlopen(req, timeout=25) as resp:
                code = resp.status
        except urllib.error.HTTPError as e:
            code = e.code
        except Exception as e:  # noqa: BLE001
            warn(f"링크 확인 실패(연결 오류) {url} — {e}")
            continue
        if code >= 400:
            if host in allowed_fail:
                warn(f"링크 {code} (알려진 차단) {url}")
            else:
                fail(f"링크가 열리지 않습니다 ({code}) {url}")


def check_v33(info, rules, knowledge):
    """v3.3 최종판 — 하단 5탭·공간 탈수·오늘 카드·피클식 통화 풀스크린·말하기 전체화면·목소리 3종·따뜻한 고지·정직 표기."""
    html = read_text("index.html") or ""
    app = read_text("js/app.js") or ""
    ara = read_text("js/ara.js") or ""
    css = read_text("assets/styles.css") or ""
    blocks = {os.path.relpath(x, ROOT): (read_text(os.path.relpath(x, ROOT)) or "")
              for x in sorted(glob.glob(os.path.join(ROOT, "blocks", "*", "block.js")))}
    kr = load_json("data/ara_knowledge.json") or {}
    all_code = "\n".join([html, app, ara, json.dumps(kr, ensure_ascii=False)] + list(blocks.values()))

    tabs = re.findall(r'<button[^>]*role="tab"[^>]*id="tab-([a-z]+)"', html)
    if tabs != ["home", "money", "go", "hospital", "settings"]:
        fail(f"index.html: 하단 5탭(tab-home·money·go·hospital·settings)이 아닙니다 — {tabs}")
    for lab in ("오늘", "돈·복지", "차 부르기", "병원·약", "내 설정"):
        if ('class="tab-lab">' + lab + "<") not in html:
            fail(f"index.html: 하단 탭 라벨 '{lab}' 이 없습니다")
    for old in ("tab-medical", "tab-living", "tab-transport", "tab-care", "tab-calc", "tab-app"):
        if ('id="' + old + '"') in html:
            fail(f'index.html: v3.2 7탭 잔재 id="{old}" 가 남아 있습니다')
    for gone in ("araFoot", "araBetaBlock", "ruleDisclaimer", "guideBarAskForm", "speedGrid", "araBtn", "betaHomePanel"):
        if ('id="' + gone + '"') in html:
            fail(f"index.html: v3.3에서 컷한 #{gone} 가 남아 있습니다")
    if "feature-row" in html:
        fail("index.html: 홈 중복 타일(feature-row)이 남아 있습니다")
    if "interactive-widget=resizes-content" not in html:
        fail("index.html: viewport 에 interactive-widget=resizes-content 가 없습니다")
    for need in ("todayCard", "callScreen", "callTimer", "callName", "callSpeaker", "callEnd", "callMute", "callMin", "callExpand",
                 "voiceFull", "vfToggle", "vfEmergency", "vfConfirmBox", "noticeBack", "noticeOk",
                 "setQuick", "setSetup", "setAssistant", "setFamily", "setGuideInfo", "setMore",
                 "voiceChips", "voiceSampleBtn", "setDays", "setTown", "setHospitalTel"):
        if ('id="' + need + '"') not in html:
            fail(f"index.html: v3.3 요소 #{need} 가 없습니다")
    for need in ("신장·투석 환자 전용 AI 에이전트 '아라'", "안녕하세요, 콩케어 도우미 아라예요", "로컬 AI가 뭐야?",
                 "내 정보·기록은 휴대폰 안에만 저장(서버 전송 0) / 음성 인식·읽어주기는 휴대폰 기본 음성 기능 이용",
                 "일상을 돕는 도우미이니, 진료나 혜택 확정은 병원 선생님·주민센터(129)와 함께 확인해 주세요",
                 "바꾸신 대로", "차분한 여성", "믿음직한 남성", "천천히 또렷", "voiceschanged",
                 "참고로 계산해 본 거예요", "오늘 기록을 저장했어요. 몸이 평소와 다르면 병원 선생님과 함께 확인해 주세요",
                 "확인했어요", "이용 안내 및 주의사항", "네, 보낼게요", "vfConfirm", "조회와 기록은 바로 보여 드렸어요",
                 "투석 병원 전화번호 (선택)", "지금은 보관만 하고", "사진은 외부 서버로 전송되지 않고"):
        if need not in all_code:
            fail(f"index/js/blocks: v3.3 문구·요소 '{need}' 가 없습니다")
    for bad in ("법적 책임을 지지 않습니다", "면책", "보장하지 않습니다", "이의를 제기할 수 없습니다", "100% 기기 내 로컬",
                "개인정보가 밖으로 1도", "1도 나가지", "주인님", "추후 자동 판독", "기기 내 안전 보관",
                "앱 정보 →", "앱 정보에서", "[설치·정보]"):
        if bad in all_code:
            fail(f"index/js/blocks: 차가운 면책·과장·낡은 표기 '{bad}' 가 남아 있습니다")
    for need in ("var folded = store(LS.guideFold) !== '0';", "store(LS.guideFold, folded ? '0' : '1');",
                 "p.hospitalTel", "hospitalTel: hospTelV", "if (saved === null)", "저장 공간이 부족해 사진을 넣지 못했어요",
                 "callMode && !callSpeakerOn", "failsafe = setTimeout(finish"):
        if need not in app and need not in all_code:
            fail(f"js/blocks: v3.3.0 1회전 수리 코드 '{need}' 가 없습니다")
    for need in ("--tab-label:15px", "--tab-label:18px", "grid-template-columns:repeat(5, 1fr)",
                 ".call-screen", "background:#0d3b46", "body.kbd-open .tabbar{ display:none; }"):
        if need not in css:
            fail(f"assets/styles.css: v3.3 스타일 '{need}' 가 없습니다")
    g = (kr.get("global") or {})
    if "localAi" not in g or not g["localAi"].get("patterns") or not g["localAi"].get("reply"):
        fail("data/ara_knowledge.json: global.localAi('로컬 AI가 뭐야?') 가 없습니다")
    help_reply = (g.get("help") or {}).get("reply", "")
    if "안녕하세요, 콩케어 도우미 아라예요" not in ara or "반가워요!" not in help_reply or "말하기·읽어주기는 휴대폰 기본 음성 기능" not in help_reply:
        fail("data/ara_knowledge.json: global.help 첫 인사말이 정직한 도우미 소개(제목·본문 중복 0)가 아닙니다")
    if "안녕하세요, 콩케어 도우미 아라예요" in help_reply:
        fail("data/ara_knowledge.json: global.help 본문이 제목 인사말을 중복합니다")
    if any(b in help_reply for b in ("1도 나가지", "주인님", "전용 로컬 AI 비서")):
        fail("data/ara_knowledge.json: global.help 첫 인사말에 과장·호칭이 남아 있습니다")
    ln = kr.get("localNote", "")
    if "휴대폰 기본 음성 기능" not in ln or "서버 전송 0" not in ln:
        fail("data/ara_knowledge.json: localNote 가 정직 표기(휴대폰 안에만 저장/음성은 기본 기능)가 아닙니다")
    ver = load_json("version.json") or {}
    if ver.get("appVersion") != "3.7.0":
        fail("version.json: appVersion 이 3.7.0 이 아닙니다")


def check_v331(info, rules, knowledge):
    """v3.3.1 핫픽스 — 아라 호칭·인사 자연 대응 · 카톡/인앱 큰 크롬 안내 바 · Android Chrome 통화·음성 먹통 수리 · SW 캐시 3.3.1."""
    html = read_text("index.html") or ""
    app = read_text("js/app.js") or ""
    ara = read_text("js/ara.js") or ""
    core = read_text("js/core.js") or ""
    blk = read_text("blocks/ara-ai/block.js") or ""
    sw = read_text("sw.js") or ""
    css = read_text("assets/styles.css") or ""
    kr = load_json("data/ara_knowledge.json") or {}

    # 1) 카카오톡·인앱 브라우저 안내 바 + 크롬 원터치 intent
    intent = "intent://kongcare.vercel.app/#Intent;scheme=https;package=com.android.chrome;end"
    for need, label in (
        ('id="inappBar"', "카톡·인앱 안내 바 #inappBar"),
        ('id="inappChromeBtn"', "크롬 원터치 버튼 #inappChromeBtn"),
        (intent, "크롬 intent 링크"),
        ("카카오톡 창에서는 말소리가 안 나올 수 있어요", "카톡 안내 문구"),
        ("다른 브라우저로 열기", "크롬 여는 방법 안내"),
    ):
        if need not in html:
            fail(f"index.html: v3.3.1 {label}('{need}')가 없습니다")
    for need, label in (
        ("KAKAOTALK", "카톡 UA 감지"),
        ("setupInAppBanner", "안내 바 초기화"),
        ("CHROME_INTENT_URL", "크롬 intent 상수"),
    ):
        if need not in app:
            fail(f"js/app.js: v3.3.1 {label}('{need}')가 없습니다")
    if ".inapp-bar" not in css or ".call-text-btn" not in css:
        fail("assets/styles.css: v3.3.1 인앱 안내 바(.inapp-bar)·글로 물어보기(.call-text-btn) 스타일이 없습니다")

    # 2) 호칭·인사 오인식 자연 대응
    g = (kr.get("global") or {})
    cn = g.get("callName") or {}
    if "투석 일정, 복지 혜택, 병원 전화, 콜택시 중 궁금한 걸 편하게 말씀해 주세요" not in (cn.get("reply") or ""):
        fail("data/ara_knowledge.json: global.callName 반가운 응답 문구가 없습니다")
    if not cn.get("patterns") or not cn.get("chips"):
        fail("data/ara_knowledge.json: global.callName patterns/chips 가 없습니다")
    for need, label in (
        ("parseCallUtterance", "호칭·인사 파서"),
        ("isCallToken", "호칭 토큰 판별"),
        ("'아리", "아리(야) 오인식 별칭"),
        ("callName", "callName 전역 의도"),
        ("네, 저 아라예요!", "호칭 응답 제목"),
        ("여보세요", "여보세요 인사"),
        ("누구세요", "누구세요 인사"),
    ):
        if need not in ara:
            fail(f"js/ara.js: v3.3.1 {label}('{need}')가 없습니다")

    # 3) Android Chrome 음성·통화 먹통 수리 (4대 버그 + 통화 버튼 복구)
    for need, label in (
        ("unlockSpeech", "제스처 음성 잠금 해제"),
        ("fromGesture && !busy", "클릭 순간 첫 인사 즉시 발화"),
        ("}, 80);", "cancel 뒤 80ms 간격"),
        ("stopVoice(true)", "발화 전 인식 정지"),
        ("scheduleVoiceRestart(250)", "통화 중 onend 250ms 재시작"),
        ("}, 1500);", "onstart 1.5초 짧은 failsafe"),
        ("마이크 권한이 차단됐어요", "마이크 차단 원인 표시"),
        ("글로 물어보기", "음성 미지원·차단 시 글 입력 버튼"),
        ("speakAndListen(g.text, true)", "통화 클릭 핸들러 제스처 발화"),
        ("makeUtterance", "공통 발화 생성"),
    ):
        if need not in blk:
            fail(f"blocks/ara-ai/block.js: v3.3.1 {label}('{need}')가 없습니다")
    for need, label in (
        ("recoverAraBlock", "아라 블록 긴급 복구"),
        ("onAraFallbackAction", "통화·마이크 위임 폴백"),
        ("#araDockCall, #araCallBtn, #araDockVoice", "하단 통화 버튼 위임 감지"),
        ("naturalVoiceScore", "자연스러운 한국어 목소리 우선"),
    ):
        if need not in app:
            fail(f"js/app.js: v3.3.1 {label}('{need}')가 없습니다")
    if "FALLBACK_MANIFEST" not in core or "AbortController" not in core:
        fail("js/core.js: v3.3.1 manifest 타임아웃·기본 목록 폴백이 없습니다")
    if 'id="callTextBtn"' not in html:
        fail("index.html: v3.3.1 #callTextBtn(글로 물어보기 버튼)이 없습니다")

    # 4) 서비스워커 캐시 버전
    if "const CACHE = 'kongcare-v3.7.0'" not in sw:
        fail("sw.js: CACHE 가 kongcare-v3.7.0 이 아닙니다")
    if "isCodePath" not in sw:
        fail("sw.js: JS·CSS 네트워크 우선(isCodePath) 처리가 없습니다")

    # 5) 따뜻한 구어체 미인식 안내
    if "아직 제가 잘 모르는 이야기예요" not in ara or "지어내지 않을게요" not in ara:
        fail("js/ara.js: 따뜻한 미인식 안내 문구가 없습니다")
    if "제가 아는 목록에 없어요" in ara:
        fail("js/ara.js: 딱딱한 '제가 아는 목록에 없어요' 문구가 남아 있습니다")
    for need, label in (
        ("rate: 0.93, pitch: 1.03", "차분한 여성 자연 톤"),
        ("rate: 0.93, pitch: 0.9", "믿음직한 남성 자연 톤"),
        ("rate: 0.85, pitch: 1.0", "천천히 또렷 자연 톤"),
    ):
        if need not in app:
            fail(f"js/app.js: v3.3.1 목소리 프리셋({label})이 아닙니다")


def _rel_lum(hex_color):
    h = hex_color.lstrip("#")
    vals = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    def f(c):
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = [f(v) for v in vals]
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast_ratio(fg, bg):
    a, b = _rel_lum(fg), _rel_lum(bg)
    hi, lo = max(a, b), min(a, b)
    return (hi + 0.05) / (lo + 0.05)


CONTRAST_PAIRS = [
    ("본문 청록먹 on 카드면", "#12292a", "#f4faf9"),
    ("본문 청록먹 on 배경", "#12292a", "#edf6f4"),
    ("보조 글자 on 카드면", "#24403f", "#f4faf9"),
    ("뮤트 글자 on 카드면", "#3d5756", "#f4faf9"),
    ("뮤트 글자 on 배경", "#3d5756", "#edf6f4"),
    ("링크 on 카드면", "#0d5a72", "#f4faf9"),
    ("말하기 상태 글자 on 세이지 미스트", "#163f3d", "#E6F1EE"),
    ("말하기 본문 on 세이지 미스트", "#123c3a", "#E8F0F4"),
    ("응급 119 버튼 글자 on 짙은 빨강", "#ffffff", "#9b1c16"),
    ("확정 버튼 글자 on 짙은 청록", "#ffffff", "#0b5a53"),
]


def check_v34(info, rules, knowledge):
    """v3.4.0 — 연속 티키타카 통화(단일 상태기계·문맥·callReply)·심플 말하기 창+반응 캐릭터·
    국민연금 장애연금(1355)·[피클 비서에게 바로 부탁하기]·은은한 청록 팔레트·5대 QA 게이트."""
    html = read_text("index.html") or ""
    app = read_text("js/app.js") or ""
    ara = read_text("js/ara.js") or ""
    blk = read_text("blocks/ara-ai/block.js") or ""
    css = read_text("assets/styles.css") or ""
    sw = read_text("sw.js") or ""
    kr = load_json("data/ara_knowledge.json") or {}
    inf = load_json("data/info.json") or {}
    ver = load_json("version.json") or {}
    man = load_json("blocks/manifest.json") or {}

    # 1) 버전
    if ver.get("appVersion") != "3.7.0":
        fail(f"version.json: appVersion 이 3.7.0 이 아닙니다 — {ver.get('appVersion')}")
    if ver.get("swVersion") != "kongcare-v3.7.0":
        fail(f"version.json: swVersion 이 kongcare-v3.7.0 이 아닙니다 — {ver.get('swVersion')}")
    if "const CACHE = 'kongcare-v3.7.0'" not in sw or "const VERSION = '3.7.0'" not in sw:
        fail("sw.js: VERSION/CACHE 가 3.7.0 이 아닙니다")
    if (man.get("core") or {}).get("version") != "3.7.0":
        fail("blocks/manifest.json: core.version 이 3.7.0 이 아닙니다")
    ara_blk = next((b for b in man.get("blocks", []) if b.get("id") == "ara-ai"), {})
    if ara_blk.get("version") != "3.7.0":
        fail("blocks/manifest.json: ara-ai 블록 version 이 3.7.0 이 아닙니다")
    if 'data-version="3.7.0"' not in html or "var APP_VERSION = '3.7.0'" not in app:
        fail("index.html/js/app.js: 버전 표기가 3.7.0 이 아닙니다")

    # 2) 0회전 계약서 · 실기기 스모크
    contract = read_text("docs/V34_CONTRACT.md") or ""
    if not contract:
        fail("docs/V34_CONTRACT.md: 0회전 계약서가 없습니다")
    else:
        for need, label in (
            ("0회전 계약서", "계약서 표제"),
            ("idle → listening → thinking → speaking → listening", "단일 상태기계 순서"),
            ("stopRec(true)", "인식 중지"),
            ("200ms", "200ms 발화 간격"),
            ("250ms", "250ms 자동 재듣기"),
            ("무음 1.5초 failsafe", "무음 1.5초 failsafe"),
            ("lastTopic", "문맥 lastTopic"),
            ("lastIntent", "문맥 lastIntent"),
            ("lastTel", "문맥 lastTel"),
            ("lastPlace", "문맥 lastPlace"),
            ("callReply", "짧은 통화 응답"),
            ("국민연금 장애연금", "국민연금 장애연금"),
            ("1355", "국민연금공단 1355"),
            ("피클 비서에게 바로 부탁하기", "피클 원터치 버튼"),
            ("pickle://", "pickle:// 열기"),
            ("1.2초", "1.2초 폴백"),
            ("RED-28", "RED 결함주입 5종"),
            ("RED-32", "RED 결함주입 5종 끝"),
            ("7:1", "대비 7:1"),
        ):
            if need not in contract:
                fail(f"docs/V34_CONTRACT.md: {label}('{need}')가 없습니다")
    smoke = read_text("docs/REAL_DEVICE_SMOKE.md") or ""
    if not smoke:
        fail("docs/REAL_DEVICE_SMOKE.md: 실기기 스모크 체크리스트가 없습니다")
    else:
        for need, label in (("5분", "5분 스모크"), ("실기기", "실기기")):
            if need not in smoke:
                fail(f"docs/REAL_DEVICE_SMOKE.md: {label}('{need}')가 없습니다")
        for need in ("getVoices", "절전", "권한", "터치", "pickle://", "Fake", "한계"):
            if need not in smoke:
                fail(f"docs/REAL_DEVICE_SMOKE.md: '{need}' 항목이 없습니다")

    # 3) 단일 상태기계 · 문맥 기억 · callReply
    for need, label in (
        ("function setVoiceState", "단일 상태 진입점"),
        ("VOICE_STATE_SET", "허용 상태 4개"),
        ("stopRec(true)", "통화 답변 전 인식 중지"),
        ("var gap = callMode ? 200 : 80;", "통화 답변 200ms 간격"),
        ("}, 1500);", "무음 1.5초 failsafe"),
        ("}, 250);", "발화 뒤 250ms 재듣기"),
        ("afterVoiceSpeech", "재듣기 루프"),
        ("recoverVoiceOnResume", "절전 복귀"),
        ("getVoiceStateLog", "상태 로그"),
        ("getCallContext", "문맥 조회"),
        ("callReplyText", "통화 짧은 응답"),
        ("data-voice-state", "상태 데이터 속성"),
        ("setVoiceState('thinking')", "thinking 전이"),
        ("setVoiceState('speaking')", "speaking 전이"),
        ("setVoiceState('listening')", "listening 전이"),
    ):
        if need not in blk:
            fail(f"blocks/ara-ai/block.js: v3.4 {label}('{need}')가 없습니다")
    for need, label in (
        ("function finalize", "문맥 갱신"),
        ("lastTopic", "lastTopic"),
        ("lastIntent", "lastIntent"),
        ("lastTel", "lastTel"),
        ("lastPlace", "lastPlace"),
        ("followup-contact", "전화 이어 말하기"),
        ("followup-replay", "다시 말해줘"),
        ("followup-place", "장소 이어 말하기"),
        ("function buildCallReply", "callReply 생성"),
        ("KongCareAra = {", "callReply 노출"),
        ("callReply: function", "KongCareAra.callReply"),
    ):
        if need not in ara:
            fail(f"js/ara.js: v3.4 {label}('{need}')가 없습니다")
    if "ara:voice-state" not in app:
        fail("js/app.js: ara:voice-state 상태 이벤트 반영이 없습니다")

    # 4) 디자인 폴리싱 — 상단 작은 컬러 캐릭터 + 중앙 전축 이퀄라이저 + 하단 멈추기/닫기 (200px 쨍한 노란 원형·노란 정지 네모 제거)
    if "width:200px; height:200px; border-radius:50%; border:0; background:#ffd400" in css:
        fail("assets/styles.css: 투박한 200px 쨍한 노란 원형 버튼이 남아 있습니다")
    if "vf-big-stop" in css or "vf-big-stop" in html or 'class="vf-big"' in html or 'id="vfBig"' in html:
        fail("index.html/assets/styles.css: 투박한 노란 정지 네모(.vf-big/.vf-big-stop)가 남아 있습니다")
    if "width:112px; height:112px" in css and ".vf-big" in css:
        fail("assets/styles.css: 옛 112px 원형 마이크(.vf-big) 스타일이 남아 있습니다")
    for need, label in (
        (".vf-critter{ width:clamp(132px, 40vw, 168px);", "가운데 큰 컬러 캐릭터"),
        (".call-avatar{ width:60px; height:60px;", "통화 상단 작은 컬러 캐릭터 60px"),
        (".eq-bar{", "통화 이퀄라이저 슬림 막대"),
        ("@keyframes vfEqListen", "듣는 중 이퀄라이저 출렁임"),
        ("@keyframes vfEqSpeak", "말하는 중 이퀄라이저 출렁임"),
        ("@keyframes vfEqThink", "생각 중 이퀄라이저"),
        (".vf-actions.vf-callbar", "v3.6 하단 통화 버튼 줄"),
        (".vf-toggle.listening", "말하기 상태 스타일"),
        ("@keyframes kcNod", "listening 고개 끄덕임"),
        ("@keyframes kcTilt", "thinking 기울임"),
        ("@keyframes kcTalk", "speaking 입 움직임"),
        ("@keyframes kcBreathe", "idle 숨쉬기"),
        ("@keyframes kcBlink", "idle 눈 깜빡임"),
        ("prefers-reduced-motion", "동작 줄이기 지원"),
        (".vf-status{ margin:0; font-size:1.25rem", "상태 한 줄 20px"),
        ("background:linear-gradient(180deg,#E6F1EE 0%,#E8F0F4 100%)", "소프트 세이지 미스트 말하기 배경"),
    ):
        if need not in css:
            fail(f"assets/styles.css: v3.4 {label}('{need}')가 없습니다")
    for need, label in (
        ('id="callCritter"', "통화 화면 캐릭터"),
        ('id="vfCritter"', "말하기 창 캐릭터"),
        ('class="call-avatar kc-critter idle"', "통화 캐릭터 상태 클래스"),
        ('class="vf-critter kc-critter idle"', "말하기 캐릭터 상태 클래스"),
        ('linearGradient id="kcBodyCall"', "통화 캐릭터 민트·청록 그라데이션"),
        ('linearGradient id="kcBodyVf"', "말하기 캐릭터 민트·청록 그라데이션"),
        ('radialGradient id="kcCheekCall"', "통화 캐릭터 코랄 볼터치"),
        ('radialGradient id="kcCheekVf"', "말하기 캐릭터 코랄 볼터치"),
    ):
        if need not in html:
            fail(f"index.html: v3.4 {label}('{need}')가 없습니다")
    if html.count('class="eq-bar"') != 7:
        fail(f"index.html: 이퀄라이저 막대가 통화 화면 7개만 남아야 합니다 — {html.count('class=\"eq-bar\"')}")
    if ".kc-critter.listening" not in css or ".kc-critter.thinking" not in css or ".kc-critter.speaking" not in css or ".kc-critter.idle" not in css:
        fail("assets/styles.css: 캐릭터 상태별(idle/listening/thinking/speaking) 스타일이 없습니다")

    # 5) 인체공학 청록·민트 팔레트 + 대비 7:1 이상
    for need, label in (
        ("--bg:#edf6f4", "은은한 청록·민트 배경"),
        ("--surface:#f4faf9", "카드면 틴트 #F4FAF9"),
        ("--surface-2:#e9f4f1", "구분면 틴트"),
        ("--ink:#12292a", "진한 청록먹 #12292A"),
        ("--line:#d2e4e0", "옅은 민트 구분선"),
        ("--brand-soft:#e0f1ed", "옅은 민트 선택 강조"),
    ):
        if need not in css:
            fail(f"assets/styles.css: 인체공학 팔레트 {label}('{need}')가 없습니다")
    for label, fg, bg in CONTRAST_PAIRS:
        ratio = contrast_ratio(fg, bg)
        if ratio < 7.0:
            fail(f"대비 {label}: {fg} on {bg} = {ratio:.2f}:1 (< 7:1)")

    # 6) 국민연금 장애연금 (국민연금공단 1355) — #61348
    nps = next((it for it in inf.get("items", []) if it.get("id") == "nps-disability"), None)
    if not nps:
        fail("data/info.json: 국민연금 장애연금 항목(nps-disability)이 없습니다")
    else:
        blob = json.dumps(nps, ensure_ascii=False)
        for need in ("국민연금", "장애연금", "1355", "장애인연금", "별개", "1~3급", "4급", "일시보상금", "만성신부전", "투석", "확인 필요"):
            if need not in blob:
                fail(f"data/info.json nps-disability: '{need}' 안내가 없습니다")
    knps = (kr.get("items") or {}).get("nps-disability") or {}
    if not knps:
        fail("data/ara_knowledge.json: nps-disability 지식이 없습니다")
    else:
        kblob = json.dumps(knps, ensure_ascii=False)
        for need in ("국민연금 장애연금", "1355", "1~3급", "4급", "일시보상금", "만성신부전", "장애인연금", "별개", "129"):
            if need not in kblob:
                fail(f"data/ara_knowledge.json nps-disability: '{need}' 안내가 없습니다")
        if "1355" not in json.dumps(knps.get("aliases", []), ensure_ascii=False):
            fail("data/ara_knowledge.json nps-disability: 별칭에 1355 가 없습니다")

    # 7) [피클 비서에게 바로 부탁하기] — #61374
    for need, label in (
        ('id="pickleDocSection"', "돈·복지 서류 준비 카드"),
        ('id="pickleDocBtn"', "서류 준비 피클 버튼"),
        ('data-pickle-text="정부24 장애인증명서·건보 서류 발급 도와주세요"', "서류 요청 문구"),
        ('id="pickleTaxiSection"', "콜·외출 콜택시 카드"),
        ('id="pickleTaxiBtn"', "콜택시 피클 버튼"),
        ('data-pickle-text="여수 바우처택시 1588-0199 호출 도와주세요"', "콜택시 요청 문구"),
    ):
        if need not in html:
            fail(f"index.html: v3.4 {label}('{need}')가 없습니다")
    for need, label in (
        ("pickle://", "pickle:// 앱 열기"),
        ("var PICKLE_FALLBACK_MS = 1200;", "1.2초 폴백 타이머"),
        ("피클 앱이 열리지 않았나요? 아래에서 피클 설치하거나 요청 문구를 붙여 넣어 바로 부탁할 수 있어요!", "폴백 안내 문구"),
        ("피클 앱이 열리지 않았나요?", "폴백 시트 제목"),
        ("play.google.com/store/search", "Play 스토어 검색 링크"),
        ("requestPickleAssistant", "피클 요청 처리"),
        ("tryOpenPickleApp", "pickle:// 열기 시도"),
        ("navigator.clipboard", "클립보드 복사"),
    ):
        if need not in app:
            fail(f"js/app.js: v3.4 {label}('{need}')가 없습니다")
    if ".pickle-cta" not in css or ".pickle-btn" not in css:
        fail("assets/styles.css: v3.4 피클 바로 부탁하기 스타일(.pickle-cta/.pickle-btn)이 없습니다")

    # 7.5) 외부 무료 AI 블라인드 교차검증 기록
    cc = read_text("docs/V34_CROSSCHECK.md") or ""
    if not cc:
        fail("docs/V34_CROSSCHECK.md: 무료 AI 블라인드 교차검증 기록이 없습니다")
    else:
        for need in ("GM-01", "NV-01", "NV-03", "VERDICT", "P0", "P1", "PASS"):
            if need not in cc:
                fail(f"docs/V34_CROSSCHECK.md: '{need}' 기록이 없습니다")

    # 8) 5대 QA 게이트 시험 존재
    tests = read_text("tests/test_v3.py") or ""
    for need in ("V34-SENIOR-20", "V34-TIKITAKA", "V34-STATE", "RED-28", "RED-29", "RED-30", "RED-31", "RED-32", "v34-pickle", "v34-critter", "v34-eq"):
        if need not in tests:
            fail(f"tests/test_v3.py: v3.4 시험 항목 '{need}' 가 없습니다")



def check_v341(info, rules, knowledge):
    """v3.4.1 핫픽스 — ① SW 구버전 캐시 통일(skipWaiting·구 kongcare-* 캐시 삭제·clients.claim·자동 새로고침 1회 가드)
    ② 일상 인사·수다·티키타카(smalltalk) 의도 ③ 말하기 창(#voiceFull) 연속 티키타카(250ms 자동 재듣기)."""
    html = read_text("index.html") or ""
    app = read_text("js/app.js") or ""
    ara = read_text("js/ara.js") or ""
    blk = read_text("blocks/ara-ai/block.js") or ""
    sw = read_text("sw.js") or ""
    ver = load_json("version.json") or {}
    man = load_json("blocks/manifest.json") or {}
    kr = load_json("data/ara_knowledge.json") or {}
    tests = read_text("tests/test_v3.py") or ""

    # 1) 버전 3.7.0
    if ver.get("appVersion") != "3.7.0":
        fail(f"version.json: appVersion 이 3.7.0 이 아닙니다 — {ver.get('appVersion')}")
    if ver.get("swVersion") != "kongcare-v3.7.0":
        fail(f"version.json: swVersion 이 kongcare-v3.7.0 이 아닙니다 — {ver.get('swVersion')}")
    if "const VERSION = '3.7.0'" not in sw or "const CACHE = 'kongcare-v3.7.0'" not in sw:
        fail("sw.js: VERSION/CACHE 가 3.7.0 이 아닙니다")
    if (man.get("core") or {}).get("version") != "3.7.0":
        fail("blocks/manifest.json: core.version 이 3.7.0 이 아닙니다")
    if 'data-version="3.7.0"' not in html or "var APP_VERSION = '3.7.0'" not in app:
        fail("index.html/js/app.js: 버전 표기가 3.7.0 이 아닙니다")
    if "var VERSION = '3.7.0'" not in ara:
        fail("js/ara.js: VERSION 이 3.7.0 이 아닙니다")

    # 2) Service Worker v3.4.1 — 구버전 캐시 통일
    for need, label in (
        ("await self.skipWaiting()", "install 즉시 skipWaiting"),
        ("k !== CACHE && k.indexOf('kongcare-') === 0", "구 kongcare-* 캐시만 선별 삭제"),
        ("caches.delete(k)", "구 캐시 삭제"),
        ("await self.clients.claim()", "clients.claim"),
        ("type: 'KC_SW_UPDATED'", "업데이트 알림 postMessage"),
        ("includeUncontrolled: true", "열려 있는 창에 알림"),
    ):
        if need not in sw:
            fail(f"sw.js: v3.4.1 {label}('{need}')가 없습니다")
    if sw.find("self.skipWaiting()") > sw.find("self.addEventListener('activate'"):
        fail("sw.js: skipWaiting 이 install 단계가 아니라 activate 뒤에 있습니다")
    if sw.find("KC_SW_UPDATED") > sw.find("function isNavigation"):
        fail("sw.js: KC_SW_UPDATED 알림이 activate 단계에 없습니다")

    for need, label in (
        ("kc.swReloaded.", "sessionStorage 1회 가드 키"),
        ("sessionStorage.getItem(key)", "가드 확인"),
        ("sessionStorage.setItem(key, '1')", "가드 기록"),
        ("function reloadOnceForSwUpdate", "1회 자동 새로고침 함수"),
        ("scheduleSwAutoReload", "자동 새로고침 예약"),
        ("controllerchange", "controllerchange 감지"),
        ("KC_SW_UPDATED", "SW 알림 수신"),
        ("location.reload()", "자동 새로고침"),
    ):
        if need not in app:
            fail(f"js/app.js: v3.4.1 {label}('{need}')가 없습니다")
    if "swHadController = !!navigator.serviceWorker.controller" not in app:
        fail("js/app.js: 첫 설치(claim)에는 자동 새로고침하지 않는 구분(swHadController)이 없습니다")

    # 3) 일상 인사·수다·티키타카(smalltalk)
    st = (kr.get("global") or {}).get("smalltalk") or {}
    if not st.get("patterns") or not st.get("replies") or not st.get("reply"):
        fail("data/ara_knowledge.json: global.smalltalk(patterns/replies/reply)가 없습니다")
    else:
        try:
            st_pats = [re.compile(x, re.I) for x in (st.get("patterns") or [])]
        except re.error as e:
            st_pats = []
            fail(f"data/ara_knowledge.json smalltalk: 패턴 정규식 오류 — {e}")
        for phrase in ("티키타카", "티키톡", "대화하자", "수다", "안녕", "안녕하세요", "잘 지냈어", "고마워", "심심해", "목소리 좋네", "이름이 뭐야", "넌 누구야", "오늘 기분 어때", "뭐해", "뭐하고 있어?"):
            if not any(rx.search(phrase) for rx in st_pats):
                fail(f"data/ara_knowledge.json smalltalk: 일상 표현 '{phrase}'와 맞는 패턴이 없습니다")
        if any(rx.search("심심해 놀아줘") for rx in st_pats):
            fail("data/ara_knowledge.json smalltalk: '심심해 놀아줘'(범위 밖 잡담)까지 삼키면 안 됩니다")
        for v in st.get("replies") or []:
            rep = v.get("reply") or ""
            if "?" not in rep:
                fail(f"data/ara_knowledge.json smalltalk reply: 이어가는 질문('?')이 없습니다 — {rep[:40]}")
            if len(rep) < 12 or len(rep) > 120:
                fail(f"data/ara_knowledge.json smalltalk reply: 1~2문장 길이(12~120자)를 벗어납니다 — {rep[:40]}")
    for need, label in (
        ("smalltalkPatterns", "smalltalk 패턴 컴파일"),
        ("function smalltalkResponse", "smalltalk 응답 생성"),
        ("'smalltalk'", "smalltalk 의도 이름"),
        ("smalltalkResponse(cq)", "smalltalk 분기"),
    ):
        if need not in ara:
            fail(f"js/ara.js: v3.4.1 {label}('{need}')가 없습니다")
    if ara.find("smalltalkResponse(cq)") > ara.find("scopeOutRe && scopeOutRe.test(cq)"):
        fail("js/ara.js: smalltalk 분기가 Scope Lock 보다 뒤에 있어 '심심해'·'뭐해'가 벽에 막힙니다")

    # 4) 말하기 창(#voiceFull) 연속 티키타카
    for need, label in (
        ("var vfContinuous = false", "연속 세션 상태"),
        ("function startVfListening", "재듣기 시작 함수"),
        ("function scheduleVfListen", "250ms 재듣기 예약"),
        ("scheduleVfListen(250)", "발화 뒤 250ms 자동 재듣기"),
        ("}, 1500);", "말하기 창 무음 1.5s failsafe"),
        ("function endVfSession", "말하기 멈추기/닫기 종료"),
        ("isVfContinuous", "연속 상태 노출"),
    ):
        if need not in blk:
            fail(f"blocks/ara-ai/block.js: v3.4.1 {label}('{need}')가 없습니다")
    if blk.count("scheduleVfListen(250)") < 2:
        fail("blocks/ara-ai/block.js: speak() 종료(finish)와 기본 분기 모두에서 250ms 재듣기가 예약되어야 합니다")

    # 5) 시험 항목 존재
    for need in ("v341-smalltalk", "v341-voicefull-continuous", "v341-sw-cleanup", "RED-33", "RED-34", "RED-35"):
        if need not in tests:
            fail(f"tests/test_v3.py: v3.4.1 시험 항목 '{need}' 가 없습니다")


def check_v35(info, rules, knowledge):
    """v3.7.0 — ① 말하기·통화 짧은 되묻기 티키타카(≤90자·1~2문장·응/그래 이어 말하기)
    ② 집 PC AI 두뇌+사람 목소리 브리지(선택·기본 OFF·동의 게이트·HTTPS 혼합콘텐츠 경고·1.5초 실패 시 즉시 로컬)
    ③ 여수시 장애인 일자리·일일 복지뉴스 20건 + 오늘 1줄 띠·돈·복지 '오늘의 복지·일자리 소식' 카드."""
    html = read_text("index.html") or ""
    app = read_text("js/app.js") or ""
    ara = read_text("js/ara.js") or ""
    blk = read_text("blocks/ara-ai/block.js") or ""
    bridge_js = read_text("js/voice-bridge.js") or ""
    sw = read_text("sw.js") or ""
    css = read_text("assets/styles.css") or ""
    tests = read_text("tests/test_v3.py") or ""
    news = load_json("data/news.json") or {}
    ver = load_json("version.json") or {}

    # 1) 버전 3.7.0
    if ver.get("appVersion") != "3.7.0" or ver.get("swVersion") != "kongcare-v3.7.0":
        fail("version.json: 3.7.0 / kongcare-v3.7.0 이 아닙니다")
    if "const VERSION = '3.7.0'" not in sw or "const CACHE = 'kongcare-v3.7.0'" not in sw:
        fail("sw.js: VERSION/CACHE 가 3.7.0 이 아닙니다")
    if "var VERSION = '3.7.0'" not in ara:
        fail("js/ara.js: VERSION 이 3.7.0 이 아닙니다")
    if "var APP_VERSION = '3.7.0'" not in app or 'data-version="3.7.0"' not in html:
        fail("js/app.js·index.html: 버전 표기가 3.7.0 이 아닙니다")

    # 2) 짧은 되묻기 티키타카 (js/ara.js)
    for need, label in (
        ("var SHORT_MAX = 90", "말하기·통화 응답 상한 90자"),
        ("var ASK_MORE = '더 자세히 들려드릴까요?'", "더 자세히 되묻기 문구"),
        ("var ASK_TEL = '번호 바로 눌러 드릴까요?'", "번호 되묻기 문구"),
        ("var AFFIRM_RE =", "응/그래 긍정 패턴"),
        ("var DENY_RE =", "아니요 거절 패턴"),
        ("function buildVoiceReply", "짧은 되묻기 응답 생성"),
        ("function affirmativeContinuation", "응/그래 이어 말하기"),
        ("function packDetailChunks", "남은 본문 1~2문장 덩어리 묶기"),
        ("function cleanSpeech", "말하기용 정리(괄호·기호 제거)"),
        ("resp.pendingDetail = ", "이어 말할 본문 문맥 저장"),
        ("var contResp = affirmativeContinuation(q, context)", "ask() 이어 말하기 분기"),
        ("shortReply: function (resp) { return buildVoiceReply(resp); }", "KongCareAra.shortReply 노출"),
    ):
        if need not in ara:
            fail(f"js/ara.js: v3.5 {label}('{need}')가 없습니다")
    if ara.find("var contResp = affirmativeContinuation(q, context)") > ara.find("for (var st = 0; st < smalltalkPatterns.length; st++)"):
        fail("js/ara.js: '응/그래' 이어 말하기 분기가 smalltalk 보다 뒤에 있습니다")
    if ara.find("function buildVoiceReply") > ara.find("function buildCallReply"):
        fail("js/ara.js: buildCallReply 가 buildVoiceReply 보다 먼저 정의되어 있습니다")
    if "firstSentences(text, 2, 120)" in ara.split("function buildVoiceReply")[1].split("function buildCallReply")[0]:
        fail("js/ara.js: buildVoiceReply 가 옛 120자 읽기 규칙을 쓰고 있습니다")

    # 3) 말하기 창(#voiceFull)은 카드 본문 전체를 읽지 않습니다
    if "voiceTurn(q, resp, 'vf', vfAfterSpeech)" not in blk:
        fail("blocks/ara-ai/block.js: 말하기 창이 짧은 되묻기 voiceTurn(q, resp, 'vf')으로 말하지 않습니다")
    if "[resp.title].concat(resp.paragraphs || []).filter(Boolean).join(' ')" in blk:
        fail("blocks/ara-ai/block.js: 말하기 창이 아직 카드 본문 전체를 읽습니다")

    # 4) 집 PC 사람 목소리·AI 브리지 (선택 · 기본 OFF)
    for need, label in (
        ("id=\"setBridge\"", "브리지 설정 칸"),
        ("id=\"bridgeToggle\"", "브리지 토글"),
        ("id=\"setBridgeUrl\"", "브리지 주소 입력"),
        ("id=\"setBridgeToken\"", "브리지 토큰 입력(선택)"),
        ("id=\"bridgeTestBtn\"", "연결 테스트 버튼"),
        ("id=\"bridgeSaveBtn\"", "브리지 설정 저장 버튼"),
        ("id=\"bridgeWarn\"", "혼합콘텐츠 경고 칸"),
        ("아라 사람 목소리·AI 브리지 (선택)", "설정 칸 제목(선택 표기)"),
        ("<script src=\"js/voice-bridge.js\"></script>", "브리지 클라이언트 스크립트"),
    ):
        if need not in html:
            fail(f"index.html: v3.5 {label}('{need}')가 없습니다")
    if '<input type="checkbox" id="bridgeToggle">' not in html:
        fail("index.html: 브리지 토글이 기본 꺼짐(checked 없음)이 아닙니다")
    if html.find('js/voice-bridge.js') > html.find('js/app.js'):
        fail("index.html: js/voice-bridge.js 가 js/app.js 보다 뒤에 있습니다")
    if "'js/voice-bridge.js'" not in sw:
        fail("sw.js: js/voice-bridge.js 가 프리캐시 목록에 없습니다")
    if "KongCareVoiceBridge" not in bridge_js or "timeoutMs: 1500" not in bridge_js or "failThreshold: 3" not in bridge_js:
        fail("js/voice-bridge.js: 브리지 클라이언트 계약(KongCareVoiceBridge·1500ms·3회 서킷)이 없습니다")
    for need, label in (
        ("function renderBridgeSettings", "브리지 설정 렌더"),
        ("function onBridgeToggle", "토글 처리"),
        ("function onBridgeSave", "저장 처리"),
        ("function onBridgeTest", "연결 테스트"),
        ("function hasBridgeConsent", "외부 전송 동의 게이트"),
        ("'집 PC로 질문을 보내도 될까요?'", "첫 켤 때 동의 창"),
        ("function isMixedContentBlocked", "HTTPS 혼합콘텐츠 판별"),
        ("HTTPS 화면에서는 http:// 집 PC 주소를 브라우저가 막아요", "HTTPS 혼합콘텐츠 경고 문구"),
        ("voiceBridge: 'kc.voiceBridge'", "브리지 설정 저장 키"),
        ("bridgeConsent: 'kc.bridgeConsent'", "동의 저장 키"),
    ):
        if need not in app:
            fail(f"js/app.js: v3.5 {label}('{need}')가 없습니다")
    for need, label in (
        ("function voiceTurn", "브리지·로컬 1턴 처리"),
        ("function bridgeActive", "브리지 켜짐 판정(기본 OFF)"),
        ("BRIDGE_CONSENT_KEY", "동의 키 확인"),
        ("function playBridgeAudio", "Supertonic 3 오디오 재생"),
        ("function stopBridgeAudio", "브리지 오디오 정리"),
        ("voicebridge:changed", "설정 변경 이벤트 구독"),
        ("getBridgeState: function", "브리지 상태 노출"),
        ("localFallback: function () { return localShort; }", "실패 시 로컬 아라 폴백"),
        ("speakFallback: speakFallback", "타임아웃·실패 시 즉시 로컬 발화"),
    ):
        if need not in blk:
            fail(f"blocks/ara-ai/block.js: v3.5 {label}('{need}')가 없습니다")
    if "kc.voiceBridge" not in blk:
        fail("blocks/ara-ai/block.js: 저장된 브리지 설정(kc.voiceBridge)을 읽지 않습니다")

    # 5) 여수시 장애인 일자리·일일 복지뉴스 (data/news.json + 카드)
    nl = news.get("news") or []
    if len(nl) != 20:
        fail(f"data/news.json: 초기 정본 20건이 아닙니다 — {len(nl)}건")
    for n in nl:
        host = (n.get("url") or "").split("//")[-1].split("/")[0]
        if host not in ("www.yeosu.go.kr", "www.mohw.go.kr"):
            fail(f"data/news.json: 공식 출처가 아닌 링크 — {n.get('url')}")
        if n.get("deadline") and not re.match(r"^\d{4}-\d{2}-\d{2}$", str(n.get("deadline"))):
            fail(f"data/news.json: deadline 형식 오류 — {n.get('deadline')}")
    if not any(n.get("deadline") == "2026-12-24" for n in nl):
        fail("data/news.json: 12.24 마감 공고가 없습니다")
    urgent = news.get("urgent") or []
    deadlines = {u.get("deadline") for u in urgent}
    if "2026-12-22" not in deadlines or "2026-12-24" not in deadlines:
        fail(f"data/news.json: 마감 임박(12.22·12.24) 공고가 urgent 에 없습니다 — {sorted(deadlines)}")
    for u in urgent:
        host = (u.get("url") or "").split("//")[-1].split("/")[0]
        if host not in ("www.yeosu.go.kr", "www.yssupport.or.kr"):
            fail(f"data/news.json urgent: 공식 출처 링크가 아닙니다 — {u.get('url')}")
    banner = news.get("banner") or {}
    if "12.24" not in (banner.get("text") or "") or banner.get("deadline") != "2026-12-24":
        fail("data/news.json: banner 가 12.24 마감 공고를 가리키지 않습니다")
    for bad in ("주민등록번호", "residentNo", "password", "계좌번호"):
        if bad in json.dumps(news, ensure_ascii=False):
            fail(f"data/news.json: 개인정보성 항목({bad})이 들어 있습니다")

    for need, label in (
        ("id=\"todayNewsStrip\"", "오늘 탭 1줄 띠"),
        ("id=\"todayNewsText\"", "띠 문구"),
        ("id=\"todayNewsDday\"", "띠 D-day 배지"),
        ("id=\"todayNewsCard\"", "돈·복지 '오늘의 복지·일자리 소식' 카드"),
        ("id=\"urgentJobList\"", "12.22·12.24 마감 임박 공고 목록"),
        ("id=\"moneyNewsList\"", "공식 뉴스 20건 목록"),
        ("오늘의 복지·일자리 소식", "카드 제목"),
    ):
        if need not in html:
            fail(f"index.html: v3.5 {label}('{need}')가 없습니다")
    for need, label in (
        ("function renderTodayNewsStrip", "오늘 1줄 띠 렌더"),
        ("function newsCardNode", "뉴스 카드(분류·지역·마감 배지·원문 링크·QR)"),
        ("function ddayUntil", "D-day 계산"),
        ("('#urgentJobList')", "마감 임박 공고 렌더"),
        ("noopener noreferrer", "외부 원문 링크 새 창 + 보안 속성"),
    ):
        if need not in app:
            fail(f"js/app.js: v3.5 {label}('{need}')가 없습니다")
    if ".news-strip" not in css or ".tn-urgent-item" not in css or ".bridge-box" not in css:
        fail("assets/styles.css: v3.5 스타일(뉴스 띠·마감 임박 카드·브리지 설정)이 없습니다")

    # 6) 시험 항목 존재
    for need in ("v35-short-tikitaka", "v35-bridge-fallback", "v35-news-jobs", "RED-36", "RED-37", "RED-38"):
        if need not in tests:
            fail(f"tests/test_v3.py: v3.5 시험 항목 '{need}' 가 없습니다")


def check_v351(info, rules, knowledge):
    """v3.7.0 — ① 여수시 장애인 일자리 안내 카드(data/yeosu_jobs.json: 2027 일자리 종류 5·공식 창구 6·직업재활시설 4·투석 팁)
    ② 복지뉴스·일자리 카드 클릭 시 안내 시트 + 전화 연결(tel:)·원문 링크 ③ 오늘 탭 1줄 띠 실제 탭 이동
    ④ 시니어 18px+ 가독성(제목·본문 1rem 이상)."""
    html = read_text("index.html") or ""
    app = read_text("js/app.js") or ""
    sw = read_text("sw.js") or ""
    css = read_text("assets/styles.css") or ""
    tests = read_text("tests/test_v3.py") or ""
    ver = load_json("version.json") or {}
    jobs = load_json("data/yeosu_jobs.json") or {}

    # 1) 버전 3.7.0
    if ver.get("appVersion") != "3.7.0" or ver.get("swVersion") != "kongcare-v3.7.0":
        fail("version.json: 3.7.0 / kongcare-v3.7.0 이 아닙니다")
    if "const VERSION = '3.7.0'" not in sw or "const CACHE = 'kongcare-v3.7.0'" not in sw:
        fail("sw.js: VERSION/CACHE 가 3.7.0 이 아닙니다")
    if "var APP_VERSION = '3.7.0'" not in app or 'data-version="3.7.0"' not in html:
        fail("index.html/js/app.js: 버전 표기가 3.7.0 이 아닙니다")
    if "'data/yeosu_jobs.json'" not in sw:
        fail("sw.js: data/yeosu_jobs.json 이 미리 저장 목록에 없습니다")

    # 2) 여수시 장애인 일자리 데이터 정본
    if not jobs:
        fail("data/yeosu_jobs.json: 파일이 없습니다")
        return
    for key in ("updatedAt", "intro", "notice", "open", "types", "offices", "facilities", "tips", "limits", "sources"):
        if not jobs.get(key):
            fail(f"data/yeosu_jobs.json: {key} 가 없습니다")
    op = jobs.get("open") or []
    if len(op) != 2:
        fail(f"data/yeosu_jobs.json: 지금 접수 중 공고가 2건이 아닙니다 — {len(op)}")
    dl = {x.get("deadline") for x in op}
    if "2026-12-24" not in dl or "2026-12-22" not in dl:
        fail(f"data/yeosu_jobs.json: 12.22·12.24 마감 공고가 없습니다 — {sorted(dl)}")
    op_tels = {x.get("tel") for x in op}
    if "061-643-9452" not in op_tels or "061-652-5005" not in op_tels:
        fail(f"data/yeosu_jobs.json: 공고 전화번호(061-643-9452·061-652-5005)가 없습니다 — {sorted(op_tels)}")
    for x in op:
        host = (x.get("url") or "").split("//")[-1].split("/")[0]
        if host not in ("www.yeosu.go.kr", "www.yssupport.or.kr"):
            fail(f"data/yeosu_jobs.json open: 공식 출처가 아닙니다 — {x.get('url')}")
        if not re.match(r"^0\d{1,2}-\d{3,4}-\d{4}$", str(x.get("tel") or "")):
            fail(f"data/yeosu_jobs.json open: 전화번호 형식 오류 — {x.get('tel')}")

    types = jobs.get("types") or []
    if len(types) != 5:
        fail(f"data/yeosu_jobs.json: 2027 일자리 종류가 5가지가 아닙니다 — {len(types)}")
    ids = {t.get("id") for t in types}
    if ids != {"full", "part", "welfare", "special", "severe"}:
        fail(f"data/yeosu_jobs.json: 일자리 종류 id 가 다릅니다 — {sorted(ids)}")
    for t in types:
        for key in ("name", "hours", "pay", "where", "note"):
            if not t.get(key):
                fail(f"data/yeosu_jobs.json type {t.get('id')}: {key} 가 없습니다")
    severe = next((t for t in types if t.get("id") == "severe"), {})
    if "845,300" not in str(severe.get("pay")) or "주 15시간" not in str(severe.get("hours")):
        fail("data/yeosu_jobs.json severe: 월 845,300원·주 15시간 이 아닙니다")

    offices = jobs.get("offices") or []
    if len(offices) != 6:
        fail(f"data/yeosu_jobs.json: 공식 창구가 6곳이 아닙니다 — {len(offices)}")
    office_tels = {o.get("tel") for o in offices}
    for need in ("061-659-3729", "061-659-1582", "061-652-5005", "061-643-9452", "061-983-1800", "061-655-5353"):
        if need not in office_tels:
            fail(f"data/yeosu_jobs.json: 공식 창구 전화번호 {need} 가 없습니다")
    for o in offices:
        if not re.match(r"^0\d{1,2}-\d{3,4}-\d{4}$", str(o.get("tel") or "")):
            fail(f"data/yeosu_jobs.json office {o.get('id')}: 전화번호 형식 오류 — {o.get('tel')}")
        for key in ("name", "address", "role"):
            if not o.get(key):
                fail(f"data/yeosu_jobs.json office {o.get('id')}: {key} 가 없습니다")
    if len(jobs.get("facilities") or []) != 4:
        fail("data/yeosu_jobs.json: 직업재활시설이 4곳이 아닙니다")
    if len(jobs.get("tips") or []) < 5 or len(jobs.get("limits") or []) < 5:
        fail("data/yeosu_jobs.json: 투석 환우 팁·참여 제한이 부족합니다")
    for s in jobs.get("sources") or []:
        check_url(s.get("url", ""), "data/yeosu_jobs.json sources")
    for bad in ("password", "residentNo", "계좌번호"):
        if bad in json.dumps(jobs, ensure_ascii=False):
            fail(f"data/yeosu_jobs.json: 개인정보성 항목({bad})이 들어 있습니다")

    # 3) 화면 — 오늘 탭 띠 실제 이동 + 돈·복지 일자리 카드
    for need, label in (
        ('id="todayNewsStrip"', "오늘 복지 띠"),
        ('data-focus="yeosuJobsCard"', "일자리 띠 → 일자리 카드 이동"),
        ('id="todayJobsStrip"', "오늘 일자리 띠"),
        ('id="yeosuJobsCard"', "여수시 장애인 일자리 카드"),
        ('id="jobsOpenList"', "지금 접수 중 목록"),
        ('id="jobsTypeList"', "2027 일자리 종류 목록"),
        ('id="jobsOfficeList"', "공식 창구 목록"),
        ('id="jobsFacilityList"', "직업재활시설 목록"),
        ('id="jobsTipsList"', "투석 환우 팁 목록"),
        ('id="jobsNotice"', "확인 안내 문구"),
        ('id="jobsSourceList"', "공식 출처 목록"),
    ):
        if need not in html:
            fail(f"index.html: v3.7.0 {label}('{need}')가 없습니다")
    if 'id="todayNewsStrip" href="#page-money" data-goto="money"' not in html:
        fail("index.html: todayNewsStrip 에 data-goto=\"money\" 가 없습니다(띠 클릭 시 탭 이동)")
    for need, label in (
        ("function renderJobs", "일자리 카드 렌더"),
        ("function openNewsSheet", "복지뉴스 안내 시트"),
        ("function openJobSheet", "일자리 안내 시트"),
        ("function collectTels", "전화번호 추출"),
        ("function telDigits", "전화번호 정규화"),
        ("function telBtn", "전화 걸기 버튼(tel:)"),
        ("function findJob", "일자리 항목 찾기"),
        ("'data/yeosu_jobs.json', LS.jobs", "일자리 데이터 불러오기"),
        ("data-news-act", "뉴스 카드 안내 버튼"),
        ("data-job-kind", "일자리 카드 클릭 위임"),
        ("'tel:'", "전화 연결 링크"),
        ("dataset: { newsKind: 'urgent'", "마감 임박 공고 클릭 안내"),
        ("renderJobs();", "renderAll 에서 일자리 렌더 호출"),
    ):
        if need not in app:
            fail(f"js/app.js: v3.7.0 {label}('{need}')가 없습니다")

    # 4) 스타일 — 전화 버튼·안내 시트 + 시니어 18px+ 가독성
    for need in (".yj-call", ".yj-open-item", ".yj-type", ".ns-phones", ".yj-dl", ".tu-tap"):
        if need not in css:
            fail(f"assets/styles.css: v3.7.0 스타일 '{need}' 가 없습니다")
    size_checks = (
        (r"\.news h3\{[^}]*font-size:([0-9.]+)rem", 1.0, "뉴스 카드 제목"),
        (r"\.today-news \.news p[^{]*\{[^}]*font-size:([0-9.]+)rem", 1.0, "뉴스 카드 본문"),
        (r"\.news \.n-summary\{[^}]*font-size:([0-9.]+)rem", 1.0, "뉴스 카드 요약"),
        (r"\.news-strip \.ns-text\{[^}]*font-size:([0-9.]+)rem", 1.0, "오늘 1줄 띠 문구"),
        (r"\.tn-urgent-item \.tu-title\{[^}]*font-size:([0-9.]+)rem", 1.0, "마감 임박 공고 제목"),
        (r"\.tn-urgent-item \.tu-org\{[^}]*font-size:([0-9.]+)rem", 1.0, "마감 임박 공고 본문"),
        (r"\.yeosu-jobs \.yj-line[^{]*\{[^}]*font-size:([0-9.]+)rem", 1.0, "일자리 공고 요약"),
        (r"\.yeosu-jobs \.yj-note[^{]*\{[^}]*font-size:([0-9.]+)rem", 1.0, "일자리 공고 안내"),
        (r"\.ns-summary\{[^}]*font-size:([0-9.]+)rem", 1.0, "안내 시트 본문"),
        (r"\.yj-type-line\{[^}]*font-size:([0-9.]+)rem", 1.0, "일자리 종류 요약"),
    )
    for pat, floor, label in size_checks:
        m = re.search(pat, css)
        if not m:
            fail(f"assets/styles.css: v3.7.0 {label} 글자 크기 규칙이 없습니다")
        elif float(m.group(1)) < floor:
            fail(f"assets/styles.css: v3.7.0 {label} 글자 크기 {m.group(1)}rem < {floor}rem(18px)")

    # 5) 시험 항목 존재
    for need in ("v351-jobs-news", "RED-39"):
        if need not in tests:
            fail(f"tests/test_v3.py: v3.7.0 시험 항목 '{need}' 가 없습니다")




def check_v36(info, rules, knowledge):
    """v3.7.0 — ① 무료 AI 대화 두뇌(worker/ Cloudflare Worker + js/ai-brain.js · 선택·기본 OFF·동의 게이트·실패 시 로컬 폴백)
    ② 확장 로컬 대화 흐름(말꼬리·일상 안부·투석 전후·여수 병원·일자리 · 대화 직전 3턴 문맥 · ≤120자)
    ③ 익명 1KB 질문 패턴 큐(shadow_queue · 개인정보 마스킹 · 외부 전송 0)
    ④ 말하기 창 전화 통화 UI(동그란 전화/말하기 버튼 + 동그란 ✕ 통화 끊기·닫기 · 56dp+)."""
    html = read_text("index.html") or ""
    app = read_text("js/app.js") or ""
    ara = read_text("js/ara.js") or ""
    blk = read_text("blocks/ara-ai/block.js") or ""
    sw = read_text("sw.js") or ""
    css = read_text("assets/styles.css") or ""
    tests = read_text("tests/test_v3.py") or ""
    ver = load_json("version.json") or {}
    man = load_json("blocks/manifest.json") or {}
    aib = read_text("js/ai-brain.js") or ""
    wrk = read_text("worker/kongcare-ai-worker.js") or ""
    wrk_rd = read_text("worker/README.md") or ""
    core = read_text("js/core.js") or ""

    # 1) 버전 3.7.0 — 전 파일 통일
    if ver.get("appVersion") != "3.7.0" or ver.get("swVersion") != "kongcare-v3.7.0":
        fail("version.json: 3.7.0 / kongcare-v3.7.0 이 아닙니다")
    if "const VERSION = '3.7.0'" not in sw or "const CACHE = 'kongcare-v3.7.0'" not in sw:
        fail("sw.js: VERSION/CACHE 가 3.7.0 이 아닙니다")
    if "var VERSION = '3.7.0'" not in ara:
        fail("js/ara.js: VERSION 이 3.7.0 이 아닙니다")
    if "var APP_VERSION = '3.7.0'" not in app or 'data-version="3.7.0"' not in html:
        fail("js/app.js·index.html: 버전 표기가 3.7.0 이 아닙니다")
    if (man.get("core") or {}).get("version") != "3.7.0":
        fail("blocks/manifest.json: core.version 이 3.7.0 이 아닙니다")
    if "core: { name: 'CareBlock', version: '3.7.0' }" not in core:
        fail("js/core.js: FALLBACK_MANIFEST core.version 이 3.7.0 이 아닙니다")
    if "'js/ai-brain.js'" not in sw:
        fail("sw.js: js/ai-brain.js 가 프리캐시 목록에 없습니다")
    if "<script src=\"js/ai-brain.js\"></script>" not in html:
        fail("index.html: js/ai-brain.js 스크립트가 없습니다")
    if html.find("js/ai-brain.js") > html.find("js/app.js"):
        fail("index.html: js/ai-brain.js 가 js/app.js 보다 뒤에 있습니다")

    # 2) 무료 AI 대화 두뇌 클라이언트 (js/ai-brain.js) — 기본 꺼짐·≤1KB·마스킹·안전 검사·서킷
    if not aib:
        fail("js/ai-brain.js: 파일이 없습니다")
    for need, label in (
        ("KongCareAiBrain", "무료 AI 클라이언트 노출"),
        ("KongCareShadowQueue", "익명 1KB 질문 패턴 큐 노출"),
        ("DEFAULT_BASE_URL = 'https://kongcare-ai.a45871730.workers.dev'", "기본 Worker 주소 내장(v3.7.0)"),
        ("baseUrl: DEFAULT_BASE_URL", "기본 baseUrl 내장(v3.7.0)"),
        ("enabled: true", "기본 켜짐(v3.7.0)"),
        ("var MAX_REPLY_CHARS = 90", "답변 상한 90자"),
        ("var SHADOW_MAX_BYTES = 1024", "익명 큐 1KB 상한"),
        ("timeoutMs: 8000", "8초 데드라인"),
        ("failThreshold: 3", "3회 서킷"),
        ("historyTurns: 3", "대화 3턴 문맥"),
        ("maxBodyBytes: 1024", "요청 패킷 ≤1KB"),
        ("function maskPII", "개인정보 마스킹"),
        ("function sanitizeReply", "받은 답 안전 검사"),
        ("function buildPayload", "≤1KB 마스킹 패킷 생성"),
        ("exportPacket: function", "익명 패킷 내보내기(≤1KB)"),
        ("SAFE_MEDICAL_REPLY", "의료 가드 안내문"),
        ("SAFE_EMERGENCY_REPLY", "응급 119 안내문"),
        ("[주민번호]", "주민번호 마스킹 토큰"),
        ("[전화번호]", "전화번호 마스킹 토큰"),
        ("[주소]", "주소 마스킹 토큰"),
        ("[이름]", "이름 마스킹 토큰"),
        ("neverSent: true", "익명 큐 외부 전송 0 표시"),
        ("source: 'local'", "실패 시 로컬 폴백"),
    ):
        if need not in aib:
            fail(f"js/ai-brain.js: v3.6 {label}('{need}')가 없습니다")
    if "'/chat'" not in aib or "'/talk'" not in aib:
        fail("js/ai-brain.js: /chat(없으면 /talk 호환) 브릿지 호출이 없습니다")
    if "if (!cfg.enabled || !base()) return Promise.resolve(localResult('disabled'))" not in aib:
        fail("js/ai-brain.js: 기본 꺼짐일 때 네트워크 호출 0 조건이 없습니다")

    # 3) Cloudflare Worker 1파일 (worker/kongcare-ai-worker.js) — 무료 3종 폴백·CORS·토큰·요청 제한·가드
    if not wrk:
        fail("worker/kongcare-ai-worker.js: 파일이 없습니다")
    for need, label in (
        ("api.groq.com/openai/v1/chat/completions", "Groq(비학습) 호환"),
        ("const GROQ_DEFAULT_MODEL = 'openai/gpt-oss-120b'", "Groq 비학습 기본 모델"),
        ("export default", "Worker ES module 기본 export"),
        ("async fetch(request, env)", "Worker fetch 핸들러"),
        ("/health", "헬스 체크 경로"),
        ("/chat", "대화 경로"),
        ("Access-Control-Allow-Origin", "CORS 허용"),
        ("BRIDGE_TOKEN", "브릿지 토큰 인증"),
        ("MAX_BODY_BYTES = 1024", "요청 ≤1KB 계약"),
        ("RATE_LIMIT", "IP 요청 제한"),
        ("maskPII", "서버 2차 마스킹"),
        ("cleanReply", "응답 정리·가드"),
        ("담당 의료진에게 확인해 주세요", "의료 가드레일"),
        ("119", "응급 119 안내"),
        ("App 119" if False else "반드시 한국어만", "한국어 100% 시스템 프롬프트"),
        ("90자 이내", "답변 1~2문장 ≤90자 프롬프트"),
        ("지어내지 않는다", "모르는 사실 지어내기 금지"),
    ):
        if need not in wrk:
            fail(f"worker/kongcare-ai-worker.js: v3.6 {label}('{need}')가 없습니다")
    if "providerList" not in wrk or "PROVIDER_ORDER" not in wrk:
        fail("worker/kongcare-ai-worker.js: 무료 제공자 순차 폴백(PROVIDER_ORDER)이 없습니다")
    if not wrk_rd or "wrangler" not in wrk_rd:
        fail("worker/README.md: 배포 안내가 없습니다")

    # 4) 아라 오프라인 대화 흐름 확장 (js/ara.js)
    for need, label in (
        ("var CHAT_MAX = 120", "대화 흐름 상한 120자"),
        ("function chatFlowResponse", "대화 흐름 확장"),
        ("CRISIS_RE", "위기 신호 대응"),
        ("ALARM_RE", "몸 힘듦 공감"),
        ("FILLER_RE", "말꼬리·흐린 말 패턴"),
        ("FILLER_Q_RE", "흐린 의문형 패턴"),
        ("recentTurns", "대화 직전 3턴 기억"),
        ("if (ctx.recentTurns.length > 3) ctx.recentTurns = ctx.recentTurns.slice(-3)", "3턴 상한"),
        ("'chatFlow'", "chatFlow 의도"),
        ("다녀왔", "투석 전후 컨디션"),
        ("여수시 장애인 일자리", "여수 일자리 맥락"),
        ("여수한국병원", "여수 병원 맥락"),
        ("109 자살예방상담", "위기 상담 번호"),
        ("r.shadow = true", "못 알아들음 → 익명 큐 대상 표시"),
        ("의사 직전 3턴" if False else "chatFlowResponse(q, context, 'early')", "복지 항목보다 먼저 받아치는 대화 흐름"),
        ("chatFlowResponse(q, context, 'late')", "전역 의도 뒤 말꼬리 대화 흐름"),
    ):
        if need not in ara:
            fail(f"js/ara.js: v3.6 {label}('{need}')가 없습니다")
    med = (knowledge.get("guardrails") or {}).get("medical") or []
    medtext = json.dumps(med, ensure_ascii=False)
    if "투석량" not in medtext or "투석" not in medtext:
        fail("data/ara_knowledge.json: 투석량·투석 시간 조절 의료 가드레일이 없습니다")
    if len(med) < 9:
        fail(f"data/ara_knowledge.json: 의료 가드레일이 9개 미만입니다 — {len(med)}개")

    # 5) 설정·동의 게이트 (index.html + js/app.js)
    for need, label in (
        ('id="setAiBrain"', "무료 AI 설정 칸"),
        ('id="aiBrainToggle"', "무료 AI 토글"),
        ('id="setAiBrainUrl"', "무료 AI 주소 입력"),
        ('id="setAiBrainToken"', "무료 AI 토큰 입력(선택)"),
        ('id="aiBrainTestBtn"', "연결 테스트 버튼"),
        ('id="aiBrainSaveBtn"', "저장 버튼"),
        ('id="aiBrainWarn"', "혼합콘텐츠 경고 칸"),
        ('id="aiBrainMsg"', "상태 메시지"),
        ('id="shadowQueueInfo"', "익명 질문 패턴 상태"),
        ('id="shadowQueueClearBtn"', "익명 질문 패턴 비우기"),
        ("아라 무료 AI 대화 두뇌", "설정 칸 제목"),
        ("자동 연결됨 (변경·끄기 가능)", "자동 연결 상태 표시(v3.7.0)"),
        ("개인정보(이름·전화번호·주소)는 자동으로 가려서 보내며, 언제든 끌 수 있어요.", "1줄 개인정보 가림 안내(v3.7.0)"),
        ('value="https://kongcare-ai.a45871730.workers.dev"', "기본 Worker 주소 미리 채움(v3.7.0)"),
    ):
        if need not in html:
            fail(f"index.html: v3.6 {label}('{need}')가 없습니다")
    if '<input type="checkbox" id="aiBrainToggle" checked>' not in html:
        fail("index.html: 무료 AI 토글이 기본 켜짐(checked)이 아닙니다(v3.7.0)")
    box = html[html.find('id="setAiBrain"'):html.find('<!-- 4. 가족 초대·보호자 -->')]
    if 'type="tel"' in box or 'name="phone"' in box or '주민등록번호' in box:
        fail("index.html: 무료 AI 설정 칸에 개인정보 입력칸이 있습니다")
    for need, label in (
        ("function renderAiBrainSettings", "무료 AI 설정 렌더"),
        ("function onAiBrainToggle", "토글 처리"),
        ("function onAiBrainSave", "저장 처리"),
        ("function onAiBrainTest", "연결 테스트"),
        ("function readAiBrainConfig", "무료 AI 설정 읽기"),
        ("var AI_BRAIN_DEFAULT_URL = 'https://kongcare-ai.a45871730.workers.dev'", "앱 기본 Worker 주소 내장(v3.7.0)"),
        ("enabled: o.enabled !== false", "기본 켜짐 판정(v3.7.0)"),
        ("aiBrain: 'kc.aiBrain'", "무료 AI 설정 저장 키"),
        ("KongCareShadowQueue", "익명 질문 패턴 큐 연결"),
        ("aiBrain:changed", "설정 변경 이벤트"),
    ):
        if need not in app:
            fail(f"js/app.js: v3.6 {label}('{need}')가 없습니다")
    for need, label in (
        ("KongCareAiBrain", "무료 AI 클라이언트 연결"),
        ("KongCareShadowQueue", "익명 큐 연결"),
        ("function aiBrainActive", "기본 OFF 판정"),
        ("function aiBrainTurn", "무료 AI 대화 턴"),
        ("function buildBrainResponse", "무료 AI 응답 카드"),
        ("function enqueueShadow", "못 알아들은 질문 큐 적재"),
        ("isConversationalIntent", "대화 흐름만 무료 AI로 전송"),
        ("aiBrain:changed", "설정 변경 구독"),
        ("getAiBrainState", "무료 AI 상태 노출"),
        ("kc.aiBrain", "저장된 무료 AI 설정 읽기"),
        ("AIB_DEFAULT_URL = 'https://kongcare-ai.a45871730.workers.dev'", "블록 기본 Worker 주소 내장(v3.7.0)"),
        ("enabled: o.enabled !== false", "블록 기본 켜짐 판정(v3.7.0)"),
        ("source === 'cloud'", "무료 AI 성공 경로"),
        ("brain-fallback", "실패 시 로컬 폴백 경로"),
    ):
        if need not in blk:
            fail(f"blocks/ara-ai/block.js: v3.6 {label}('{need}')가 없습니다")
    if "if (resp.intent === 'unknown') enqueueShadow(q" not in blk and "resp.intent === 'unknown') enqueueShadow" not in blk:
        fail("blocks/ara-ai/block.js: 못 알아들은 질문을 익명 큐에 넣는 분기가 없습니다")

    # 6) 전화 통화 UI — 말하기 창 하단 동그란 전화/말하기 버튼 + 동그란 ✕(통화 끊기·닫기), 위쪽 중복 X·네모 버튼 제거
    vf = html[html.find('id="voiceFull"'):html.find('id="sheetBack"')]
    if 'id="vfClose"' in vf:
        fail("index.html: 말하기 창 위쪽 중복 닫기(vfClose)가 남아 있습니다")
    if 'vf-callbar' not in vf or 'vf-call-btn' not in vf or 'vf-hang-btn' not in vf:
        fail("index.html: 말하기 창 하단 전화 통화 버튼(vf-callbar·vf-call-btn·vf-hang-btn)이 없습니다")
    if 'href="#i-phone"' not in vf:
        fail("index.html: 말하기 창 전화기 아이콘이 없습니다")
    if 'class="btn vf-toggle"' in vf or 'class="btn ghost" id="vfDone"' in vf:
        fail("index.html: 말하기 창에 옛 네모 [말하기 멈추기]·[닫기] 버튼이 남아 있습니다")
    for need in (".vf-callbar", ".vf-call-btn", ".vf-hang-btn", ".sr-only", ".ai-brain-box", ".shadow-queue"):
        if need not in css:
            fail(f"assets/styles.css: v3.6 스타일 '{need}' 가 없습니다")
    def _rule_has(sel, needles):
        m = re.search(re.escape(sel) + r"\{([^}]*)\}", css)
        return bool(m) and all(n in m.group(1) for n in needles)
    if not (_rule_has(".vf-call-btn", ["border-radius:50%", "min-width:56px", "min-height:56px"])
            and _rule_has(".vf-hang-btn", ["border-radius:50%", "min-width:56px", "min-height:56px"])):
        fail("assets/styles.css: 전화 통화 버튼이 동그란 모양·터치 56px 이상이 아닙니다")
    if "vfEl('vfToggleLabel')" not in blk:
        fail("blocks/ara-ai/block.js: 말하기 버튼 라벨(vfToggleLabel) 갱신이 없습니다")

    # 7) 시험 항목·문서 존재
    for need in ("v36-ai-brain", "v36-chat-context", "v36-shadow-queue", "v36-voice-call-ui", "RED-40", "RED-41", "RED-42", "RED-43", "RED-44", "RED-45"):
        if need not in tests:
            fail(f"tests/test_v3.py: v3.6 시험 항목 '{need}' 가 없습니다")
    for doc in ("docs/V360_GUIDE.md", "docs/V360_CROSSCHECK.md"):
        if not os.path.exists(os.path.join(ROOT, doc)):
            fail(f"{doc}: v3.6 문서가 없습니다")



def check_v361(info, rules, knowledge):
    """v3.7.0 — ① 피클식 보이스콜 말하기 화면(소프트 세이지 미스트 #E6F1EE→#E8F0F4·가운데 큰 캐릭터·상태 한 줄·하단 동그란 말하기/✕ 버튼·긴 글자함/이퀄라이저 제거·100dvh+safe-area)
    ② 응급 레드플래그(숨참·숨이 차·가슴 통증·가슴 아파·지혈·출혈·피가 안 멈춰) 즉시 tel:119 버튼(채팅 + 말하기 창)
    ③ '너의 집은 어디야' 자연스러운 로컬 답 + 못 알아들은 폴백 문구 중복 제거
    ④ 무료 AI 실측 팁: gemini-flash-lite-latest·max_tokens 512·따뜻한 한국어 1~2문장 ≤90자
    ⑤ 명칭 정리: '콜'→'차 부르기', 'Beta 의견'→'불편한 점 말하기', '자격 계산기'→'내가 받을 수 있는 지원금 찾기'
    ⑥ 이식 D-day는 확정된 이식일 때만(일정 없으면 숨김)."""
    html = read_text("index.html") or ""
    app = read_text("js/app.js") or ""
    ara = read_text("js/ara.js") or ""
    blk = read_text("blocks/ara-ai/block.js") or ""
    css = read_text("assets/styles.css") or ""
    aib = read_text("js/ai-brain.js") or ""
    wrk = read_text("worker/kongcare-ai-worker.js") or ""
    sw = read_text("sw.js") or ""
    tests = read_text("tests/test_v3.py") or ""
    kr = load_json("data/ara_knowledge.json") or {}
    ver = load_json("version.json") or {}
    man = load_json("blocks/manifest.json") or {}
    core = read_text("js/core.js") or ""

    # 1) 버전 3.7.0 통일
    if ver.get("appVersion") != "3.7.0" or ver.get("swVersion") != "kongcare-v3.7.0":
        fail("version.json: 3.7.0 / kongcare-v3.7.0 이 아닙니다")
    if "const VERSION = '3.7.0'" not in sw or "const CACHE = 'kongcare-v3.7.0'" not in sw:
        fail("sw.js: VERSION/CACHE 가 3.7.0 이 아닙니다")
    if "var VERSION = '3.7.0'" not in ara or "var VERSION = '3.7.0'" not in aib:
        fail("js/ara.js·js/ai-brain.js: VERSION 이 3.7.0 이 아닙니다")
    if "var APP_VERSION = '3.7.0'" not in app or 'data-version="3.7.0"' not in html:
        fail("js/app.js·index.html: 버전 표기가 3.7.0 이 아닙니다")
    if (man.get("core") or {}).get("version") != "3.7.0":
        fail("blocks/manifest.json: core.version 이 3.7.0 이 아닙니다")
    if "core: { name: 'CareBlock', version: '3.7.0' }" not in core:
        fail("js/core.js: FALLBACK_MANIFEST core.version 이 3.7.0 이 아닙니다")
    if "const WORKER_VERSION = '3.7.0'" not in wrk:
        fail("worker/kongcare-ai-worker.js: WORKER_VERSION 이 3.7.0 이 아닙니다")

    # 2) 피클식 보이스콜(말하기) 화면
    vf = html[html.find('id="voiceFull"'):html.find('id="sheetBack"')]
    if not vf:
        fail("index.html: #voiceFull 이 없습니다")
    for gone in ('id="vfEq"', 'id="vfResult"', 'id="vfHeard"'):
        if gone in vf:
            fail(f"index.html: v3.7.0 말하기 창에서 {gone} 를 제거해야 합니다")
    for need, label in (
        ('id="vfCritter"', "가운데 캐릭터"),
        ('id="vfStatus"', "상태 한 줄"),
        ('id="vfToggle"', "동그란 말하기 버튼"),
        ('id="vfDone"', "빨간 ✕ 버튼"),
        ('id="vfEmergency"', "응급 119 카드"),
        ('id="vfEmergencyCall"', "119 전화하기 버튼"),
        ('href="tel:119"', "tel:119 링크"),
        ('class="vf-confirm-box" id="vfConfirmBox"', "확인 1탭 박스"),
    ):
        if need not in vf:
            fail(f"index.html: v3.7.0 말하기 창 {label}('{need}')가 없습니다")
    for need, label in (
        ("background:linear-gradient(180deg,#E6F1EE 0%,#E8F0F4 100%)", "소프트 세이지 미스트 그라데이션"),
        ("height:100vh; height:100dvh", "100dvh 높이"),
        ("env(safe-area-inset-bottom", "하단 안전영역 패딩"),
        (".vf-status{ margin:0; font-size:1.25rem", "상태 한 줄 20px"),
        (".vf-emerg-call{", "응급 119 버튼 스타일"),
        (".ara-emerg-card{", "채팅 응급 카드 스타일"),
        (".vf-critter{ width:clamp(132px, 40vw, 168px);", "가운데 큰 캐릭터"),
    ):
        if need not in css:
            fail(f"assets/styles.css: v3.7.0 {label}('{need}')가 없습니다")
    if html.count('class="eq-bar"') != 7:
        fail(f"index.html: 이퀄라이저 막대는 통화 화면 7개만 남아야 합니다 — {html.count('class=\"eq-bar\"')}")
    if ".vf-result" in css or ".vf-eq" in css:
        fail("assets/styles.css: 옛 긴 답변함(.vf-result)·말하기 이퀄라이저(.vf-eq) 스타일이 남아 있습니다")

    # 3) 응급 119 레드플래그
    em = json.dumps((kr.get("guardrails") or {}).get("emergency") or {}, ensure_ascii=False)
    for word in ("숨참", "숨이 차", "가슴 통증", "가슴 아파", "지혈", "출혈", "피가 안 멈춰"):
        if word not in em:
            fail(f"data/ara_knowledge.json: 응급 키워드 '{word}' 가 없습니다")
    for need, label in (
        ("EMERGENCY_TEXT_RE", "아라 엔진 응급 정규식"),
        ("isEmergencyText", "응급 판정 노출"),
        ("function homeWhereResponse", "집은 어디야 로컬 답"),
        ("HOME_WHERE_RE", "집은 어디야 패턴"),
    ):
        if need not in ara:
            fail(f"js/ara.js: v3.7.0 {label}('{need}')가 없습니다")
    for need, label in (
        ("EMERGENCY_REDFLAG_RE", "말하기 응급 정규식"),
        ("function showVfEmergency", "응급 119 카드 표시"),
        ("function appendEmergencyCard", "채팅 응급 카드"),
        ("isEmergencyRedFlag", "응급 판정"),
    ):
        if need not in blk:
            fail(f"blocks/ara-ai/block.js: v3.7.0 {label}('{need}')가 없습니다")
    if "isEmergencyText" not in aib or "지혈" not in aib or "출혈" not in aib:
        fail("js/ai-brain.js: 응급 레드플래그(지혈·출혈 포함) 가드가 없습니다")
    if "지혈" not in wrk or "출혈" not in wrk or "EMERGENCY_RE" not in wrk:
        fail("worker/kongcare-ai-worker.js: 응급 레드플래그(지혈·출혈 포함) 가드가 없습니다")

    # 4) 폴백 문구 중복 제거 + 집은 어디야
    if "그건 제가 잘 모르는 내용이라 지어내지 않을게요" in ara:
        fail("js/ara.js: 옛 중복 폴백 문구가 남아 있습니다")
    for need in ("아직 제가 잘 모르는 이야기예요", "그런 건 제가 지어내지 않을게요", "혹시 투석 일정이나 복지"):
        if need not in ara:
            fail(f"js/ara.js: v3.7.0 폴백 문구 '{need}' 가 없습니다")
    if "저는 휴대폰 안에 살고 있지요" not in ara:
        fail("js/ara.js: '너의 집은 어디야' 로컬 답이 없습니다")

    # 5) 무료 AI 실측 팁
    for need, label in (
        ("var MAX_REPLY_CHARS = 90", "답변 상한 90자"),
        ("RECOMMENDED_GROQ_MODEL = 'openai/gpt-oss-120b'", "Groq 비학습 모델"),
        ("WORKER_MAX_OUTPUT_TOKENS = 512", "max_tokens 512"),
    ):
        if need not in aib:
            fail(f"js/ai-brain.js: v3.7.0 {label}('{need}')가 없습니다")
    for need, label in (
        ("GROQ_DEFAULT_MODEL = 'openai/gpt-oss-120b'", "Groq 기본 모델"),
        ("GROQ_TIMEOUT_MS = 3800", "Groq 3.8초 타임아웃"),
        ("MAX_OUTPUT_TOKENS = 512", "maxOutputTokens 512"),
        ("max_tokens: MAX_OUTPUT_TOKENS", "max_tokens 512"),
        ("90자 이내", "90자 이내 시스템 프롬프트"),
    ):
        if need not in wrk:
            fail(f"worker/kongcare-ai-worker.js: v3.7.0 {label}('{need}')가 없습니다")

    # 6) 명칭 정리
    if 'class="tab-lab">차 부르기<' not in html:
        fail("index.html: '콜' 탭 라벨이 '차 부르기' 로 바뀌지 않았습니다")
    if 'class="tab-lab">콜·외출<' in html:
        fail("index.html: 옛 '콜·외출' 탭 라벨이 남아 있습니다")
    if "Beta 의견" in html or "Beta 의견" in app:
        fail("index.html/js/app.js: 'Beta 의견' 라벨이 '불편한 점 말하기' 로 바뀌지 않았습니다")
    if "불편한 점 말하기" not in html or "openSheet('불편한 점 말하기'" not in app:
        fail("index.html/js/app.js: '불편한 점 말하기' 라벨이 없습니다")
    if "내가 받을 수 있는 지원금 찾기" not in html or "내가 받을 수 있는 지원금 찾기" not in ara:
        fail("index.html/js/ara.js: '내가 받을 수 있는 지원금 찾기' 라벨이 없습니다")
    if "자격 계산기 열기" in json.dumps(kr, ensure_ascii=False) or "자격 계산기로 직접 확인" in ara:
        fail("data/ara_knowledge.json/js/ara.js: 옛 '자격 계산기' 라벨이 남아 있습니다")

    # 7) 이식 D-day — 확정된 이식일 때만, 일정 없으면 숨김
    for need, label in (
        ("confirmedTransplant", "확정 이식일 판정"),
        ("if (tp.show) box.appendChild(el('p', { class: 'today-transplant'", "일정 없으면 줄 숨김"),
        ("'다음 일정 · '", "정기 일정은 D-n 없이 안내"),
    ):
        if need not in app:
            fail(f"js/app.js: v3.7.0 {label}('{need}')가 없습니다")

    # 8) 시험·문서
    for need in ("v361-call-ui", "v361-emergency-119", "v361-ai-tips", "v361-fallback-dedup", "v361-labels", "v362-auto-connect", "RED-46"):
        if need not in tests:
            fail(f"tests/test_v3.py: v3.7.0 시험 항목 '{need}' 가 없습니다")
    if not os.path.exists(os.path.join(ROOT, "docs", "V361_GUIDE.md")):
        fail("docs/V361_GUIDE.md: v3.7.0 문서가 없습니다")




def check_v363(info, rules, knowledge):
    """v3.7.0 — ① 워커 제공자별 3.8초 타임아웃(GEMINI_TIMEOUT_MS·NVIDIA_TIMEOUT_MS=3800) 즉시 무료 NVIDIA 폴백
    + Gemini Flash Lite 한국어 띄어쓰기 정리(cleanSpacing: 반 가워요→반가워요·손 이→손이·덕 분에→덕분에·괜찮으신가 요→괜찮으신가요·드 시고→드시고)
    ② ≤1KB 패킷 안 1줄 기억 메모(context.memo ≤120자·maskPII 가림·rolling) ③ 첫 인사 뒤 '아라의 화면 안내' 자동 팝업 2연타 제거(상단 안내 바 펼치기→화면 안내 크게 보기)
    ④ 채팅 슬림화(129 안내 한 줄만·무료 AI 답 아래 복지 빠른질문 버튼 6개 없음)."""
    app = read_text("js/app.js") or ""
    html = read_text("index.html") or ""
    ara = read_text("js/ara.js") or ""
    blk = read_text("blocks/ara-ai/block.js") or ""
    aib = read_text("js/ai-brain.js") or ""
    wrk = read_text("worker/kongcare-ai-worker.js") or ""
    tests = read_text("tests/test_v3.py") or ""
    ver = load_json("version.json") or {}
    sw = read_text("sw.js") or ""

    # 1) 버전 3.7.0 통일
    if ver.get("appVersion") != "3.7.0" or ver.get("swVersion") != "kongcare-v3.7.0":
        fail("version.json: 3.7.0 / kongcare-v3.7.0 이 아닙니다")
    if "const VERSION = '3.7.0'" not in sw or "const CACHE = 'kongcare-v3.7.0'" not in sw:
        fail("sw.js: VERSION/CACHE 가 3.7.0 이 아닙니다")
    if "const WORKER_VERSION = '3.7.0'" not in wrk:
        fail("worker/kongcare-ai-worker.js: WORKER_VERSION 이 3.7.0 이 아닙니다")

    # 2) 워커 v3.7.0 — Groq(비학습) 단일 · 3.8초 타임아웃 · cleanSpacing · 응급/의료/식단 고정 답 · 기억 메모 미전송
    for need, label in (
        ("const GROQ_TIMEOUT_MS = 3800;", "Groq 3.8초 타임아웃"),
        ("}, GROQ_TIMEOUT_MS);", "Groq 호출에 3.8초 AbortController 적용"),
        ("const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';", "Groq API 주소"),
        ("const GROQ_DEFAULT_MODEL = 'openai/gpt-oss-120b';", "Groq 비학습 기본 모델"),
        ("function providerList(env)", "제공자 목록"),
        ("PROVIDER_ORDER || 'groq'", "기본 제공자 Groq 단일"),
        ("const SAFE_DIET_REPLY =", "식단 기준 고정 안전 답"),
        ("const DIET_RULE_RE = /", "식단 기준 가드"),
        ("const MEDICINE_RULE_RE = /", "약 복용 질문 가드"),
        ("dailyOnly: true", "/health dailyOnly 표시"),
        ("function cleanSpacing(raw)", "cleanSpacing 한국어 띄어쓰기 정리"),
        ("t = cleanSpacing(t);", "cleanReply 안 cleanSpacing 적용"),
        ("반가워요", "반 가워요→반가워요"),
        ("덕분에", "덕 분에→덕분에"),
        ("괜찮으신가요", "괜찮으신가 요→괜찮으신가요"),
        ("드시고", "드 시고→드시고"),
    ):
        if need not in wrk:
            fail(f"worker/kongcare-ai-worker.js: v3.7.0 {label}('{need}')가 없습니다")
    for bad in ("generativelanguage.googleapis.com", "integrate.api.nvidia.com", "api.mistral.ai"):
        if bad in wrk:
            fail(f"worker/kongcare-ai-worker.js: v3.7.0 일상 대화는 Groq(비학습)만 — 옛 제공자('{bad}')가 남아 있습니다")
    if "String(ctx.memo" in wrk or "기억 메모:" in wrk:
        fail("worker/kongcare-ai-worker.js: v3.7.0 기억 메모(context.memo)를 프롬프트에 넣지 않습니다")

    # 3) 클라이언트 — 기억 메모는 기기 안에만 · 응급/의료 가드는 네트워크 전에 차단
    for need, label in (
        ("var MEMO_MAX_CHARS = 120", "기억 메모 120자 상한"),
        ("function buildMemo", "결정적 기억 메모 추출"),
        ("var memo = buildMemo(cleanHist, rawText, prevMemo);", "기기 안 기억 메모 연결"),
        ("maskPII(parts.join", "메모 maskPII 가림"),
        ("state.memo = built.memo", "rolling 기억 메모 유지"),
        ("RECOMMENDED_GROQ_MODEL = 'openai/gpt-oss-120b'", "Groq 비학습 모델"),
        ("localResult('guard_emergency')", "응급은 밖으로 보내지 않음"),
        ("localResult('guard_medical')", "의료·약·식단 기준은 밖으로 보내지 않음"),
        ("var DIET_RULE_RE = /", "식단 기준 가드"),
    ):
        if need not in aib:
            fail(f"js/ai-brain.js: v3.7.0 {label}('{need}')가 없습니다")
    if "ctx.memo = memo" in aib:
        fail("js/ai-brain.js: v3.7.0 기억 메모(context.memo)를 요청 패킷에 넣지 않습니다")

    # 4) 첫 방문 팝업 2연타 제거 + 펼치기에서 화면 안내 열기
    if "else if (!isInstallEntry && isGuideMode())" in app:
        fail("js/app.js: 시작할 때 화면 안내 시트 자동 팝업 분기가 남아 있습니다(v3.7.0 팝업 2연타 제거)")
    _ni = app.find("var noticeOk = $('#noticeOk');")
    if _ni < 0 or "openGuideSheet" in app[_ni:_ni + 700]:
        fail("js/app.js: [확인했어요] 뒤 화면 안내 시트 자동 팝업이 남아 있습니다(v3.7.0)")
    if "$('#guideBarOpenSheet')" not in app or 'id="guideBarOpenSheet"' not in html or "화면 안내 크게 보기" not in html:
        fail("index.html/js/app.js: 안내 바 펼치기 안의 [화면 안내 크게 보기](guideBarOpenSheet) 가 없습니다(v3.7.0)")

    # 5) 채팅 슬림화 — 129 한 줄·무료 AI 답 복지 버튼 제거
    if "chips: [], emergency: false, warm: false, brain: true" not in blk:
        fail("blocks/ara-ai/block.js: 무료 AI 일상 답의 복지 빠른질문 버튼 6개를 비우지 않았습니다(v3.7.0)")
    if "warmText = '';" not in blk or "일상을 돕는 도우미이니)" not in blk:
        fail("blocks/ara-ai/block.js: 129 안내 중복 문단 한 줄 제거가 없습니다(v3.7.0)")
    if "r.note = '더 자세한 건 129·주민센터에 확인해 주세요.';" not in ara:
        fail("js/ara.js: 폴백 129 안내가 한 줄로 줄어들지 않았습니다(v3.7.0)")
    if "'더 자세한 건 129·주민센터에 확인해 주세요. ' + (knowledge.disclaimer || '')" in ara:
        fail("js/ara.js: 옛 129 긴 안내문(중복 원인)이 남아 있습니다")

    # 6) 시험 항목
    for need in ("v363-memo", "v363-worker", "v363-chat-slim", "RED-47", "RED-48", "RED-49", "RED-50"):
        if need not in tests:
            fail(f"tests/test_v3.py: v3.7.0 시험 항목 '{need}' 가 없습니다")


def check_v37(info, rules, knowledge):
    """v3.7.0 (초안) — ① 홀로그램 사라 무대(3막: enter 1.2s → focus → exit 0.9s · 4상태 빛 반응 · 걱정=care · 움직임 끄기 스위치)
    ② 일상 대화만 Groq(비학습)·의료/응급/식단 기준은 고정 답 + 119 · 기억 메모 폰 밖 전송 0
    ③ 보호자 안심 알림 ① '투석 끝'·'집 도착' 원터치(가족 연락처 저장 시 · 문자 창만 열기, 자동 발송 0)."""
    html = read_text("index.html") or ""
    css = read_text("assets/styles.css") or ""
    app = read_text("js/app.js") or ""
    blk = read_text("blocks/ara-ai/block.js") or ""
    wrk = read_text("worker/kongcare-ai-worker.js") or ""
    aib = read_text("js/ai-brain.js") or ""
    tests = read_text("tests/test_v3.py") or ""
    sw = read_text("sw.js") or ""
    ver = load_json("version.json") or {}

    # 1) 버전 3.7.0 통일
    if ver.get("appVersion") != "3.7.0" or ver.get("swVersion") != "kongcare-v3.7.0":
        fail("version.json: 3.7.0 / kongcare-v3.7.0 이 아닙니다")
    if "const VERSION = '3.7.0'" not in sw or "const CACHE = 'kongcare-v3.7.0'" not in sw:
        fail("sw.js: VERSION/CACHE 가 3.7.0 이 아닙니다")
    if "const WORKER_VERSION = '3.7.0'" not in wrk:
        fail("worker/kongcare-ai-worker.js: WORKER_VERSION 이 3.7.0 이 아닙니다")

    # 2) 홀로그램 무대 (3막 · 4상태 · 움직임 끄기)
    for need, label in (
        ('id="callHolo"', "홀로그램 무대 #callHolo"),
        ('data-holo-act="none"', "무대 연출 상태 속성"),
        ("holo-pedestal", "받침대"),
        ("holo-beam", "빛줄기"),
        ("holo-ring-1", "등장 링"),
        ("holo-dot", "복귀 점"),
        ('id="setHoloMotion"', "홀로그램 움직임 스위치"),
    ):
        if need not in html:
            fail(f"index.html: v3.7.0 {label}('{need}')가 없습니다")
    for need, label in (
        ('#callScreen[data-holo-act="enter"]', "1막 등장"),
        ('#callScreen[data-holo-act="focus"]', "2막 집중"),
        ('#callScreen[data-holo-act="exit"]', "3막 복귀"),
        ('data-holo-mood="care"', "걱정 빛(에메랄드→앰버/코랄)"),
        ('data-motion="off"', "움직임 끄기"),
        ('data-closing="1"', "종료 연출 뒤 닫힘"),
        ("prefers-reduced-motion", "기기 동작 줄이기 존중"),
    ):
        if need not in css:
            fail(f"assets/styles.css: v3.7.0 {label}('{need}')가 없습니다")
    for need, label in (
        ("kc.holoMotion", "움직임 끄기 저장 키"),
        ("function setHoloAct", "무대 막 전환"),
        ("data-holo-mood", "걱정 빛 전환"),
        ("data-closing", "복귀 0.9초 연출"),
        ("}, 1300);", "등장 1.3초 뒤 집중"),
        ("}, 900);", "복귀 0.9초 뒤 정리"),
    ):
        if need not in blk and need not in app:
            fail(f"blocks/ara-ai/block.js·js/app.js: v3.7.0 {label}('{need}')가 없습니다")

    # 3) 보호자 안심 알림 ① (투석 끝 / 집 도착)
    for need, label in (
        ("today-safe", "안심 알림 줄"),
        ("todayDoneDialysis", "'투석 끝' 버튼"),
        ("todayArrivedHome", "'집 도착' 버튼"),
        ("SAFE_NOTICE_TEXT", "안심 알림 문구"),
        ("function sendFamilySafeNotice", "안심 알림 함수"),
        ("sms:' + c.tel + '?body='", "문자 앱 문구 미리 채움"),
    ):
        if need not in app:
            fail(f"js/app.js: v3.7.0 {label}('{need}')가 없습니다")
    if "자동 발송" in app and "자동 발송 0" not in app:
        fail("js/app.js: 안심 알림은 자동 발송이 아니라 문자 앱을 여는 방식이어야 합니다")

    # 4) 라이브·QR 무변경 확인
    if "https://kongcare.vercel.app/?install=1" not in html:
        fail("index.html: 한국병원 설치 QR 주소(?install=1)가 그대로 있어야 합니다")

    # 5) 시험 항목
    for need in ("v37-holo", "v37-motion", "v37-groq-guard", "v37-memo-local", "v37-guardian-notify"):
        if need not in tests:
            fail(f"tests/test_v3.py: v3.7.0 시험 항목 '{need}' 가 없습니다")


def main():
    with_links = "--links" in sys.argv
    info = check_info()
    news = check_news()
    rules = check_rules(info)
    knowledge = check_knowledge(info, rules)
    manifest = check_blocks(info, rules)
    check_ara_scope()
    check_hospitals()
    check_taxi_link()
    check_town_contacts()
    check_version_and_sw(info)
    check_manifest()
    check_html(info, rules, knowledge)
    check_v33(info, rules, knowledge)
    check_v331(info, rules, knowledge)
    check_v34(info, rules, knowledge)
    check_v341(info, rules, knowledge)
    check_v35(info, rules, knowledge)
    check_v351(info, rules, knowledge)
    check_v36(info, rules, knowledge)
    check_v361(info, rules, knowledge)
    check_v363(info, rules, knowledge)
    check_v37(info, rules, knowledge)
    if with_links:
        check_links(info, news)

    count = len(info.get("items", [])) if info else 0
    print(f"· 항목 {count}개, 카테고리 {len(info.get('categories', [])) if info else 0}개, "
          f"계산 프로그램 {len(rules.get('programs', [])) if rules else 0}개, "
          f"아라 지식 {len((knowledge or {}).get('items', {}))}개, "
          f"블록 {len((manifest or {}).get('blocks', []))}개")
    ratios = ", ".join(f"{label} {contrast_ratio(fg, bg):.2f}:1" for label, fg, bg in CONTRAST_PAIRS)
    print(f"· 대비 실측(WCAG, 기준 7:1): {ratios}")
    for w in warnings:
        print(f"경고: {w}")
    if errors:
        print("\n실패:")
        for e in errors:
            print(f"  - {e}")
        return 1
    print("검증 통과 ✅" + (" (링크 포함)" if with_links else ""))
    return 0


if __name__ == "__main__":
    import urllib.parse  # noqa: E402  (check_links 안에서 사용)
    sys.exit(main())
