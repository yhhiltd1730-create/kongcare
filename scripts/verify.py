#!/usr/bin/env python3
"""콩케어 정적 사이트 검증기 (빌드 대신 쓰는 검사).

이 사이트는 번들러가 없는 정적 사이트라 `npm run build` 같은 빌드 단계가 없습니다.
그 대신 이 스크립트가 배포 전에 반드시 확인해야 할 것들을 검사합니다.

  python3 scripts/verify.py            # 구조·내용 검사 (네트워크 없음)
  python3 scripts/verify.py --links    # + 공식 링크가 실제로 열리는지 확인

검사 항목
  1. JSON 파일 4종이 읽히고 필수 항목이 채워져 있는지
  2. 항목 id 중복, 알 수 없는 카테고리, 링크 형식(https)
  3. HTML이 참조하는 로컬 파일(아이콘·QR 라이브러리·sw.js)이 실제로 있는지
  4. 설치 QR 주소(https://kongcare.vercel.app/?install=1)가 그대로 유지되는지  ← 병원 배포 QR
  5. 버전 표기(version.json ↔ sw.js ↔ index.html)가 서로 맞는지

종료 코드 0 = 통과, 1 = 실패.
"""
import json
import os
import re
import sys
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INSTALL_URL = "https://kongcare.vercel.app/?install=1"

# TLS를 제공하지 않는 지역 언론사는 http 링크만 열립니다(링크로 여는 것이라 문제 없음).
ALLOW_HTTP_HOSTS = {"www.yeosutimes.com", "news.yeosu.go.kr"}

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
            url = link.get("url", "")
            if not url.startswith("https://"):
                host = url.split("//")[-1].split("/")[0]
                if url.startswith("http://") and host in ALLOW_HTTP_HOSTS:
                    warn(f"data/info.json: {iid} 링크가 http입니다(해당 사이트는 https 미지원) — {url}")
                else:
                    fail(f"data/info.json: {iid} 링크가 https가 아닙니다 — {url}")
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
        return
    if not news.get("updatedAt"):
        fail("data/news.json: updatedAt 이 없습니다")
    if not news.get("news"):
        fail("data/news.json: news 목록이 비어 있습니다")
    for n in news.get("news", []):
        for key in ("date", "source", "title", "url"):
            if not n.get(key):
                fail(f"data/news.json: 소식 항목에 {key} 가 없습니다 — {n.get('title')}")
        if not n.get("url", "").startswith("https://"):
            host = n.get("url", "").split("//")[-1].split("/")[0]
            if not (n.get("url", "").startswith("http://") and host in ALLOW_HTTP_HOSTS):
                fail(f"data/news.json: https가 아닌 링크 — {n.get('url')}")


def check_version_and_sw():
    version = load_json("version.json")
    if not version:
        return None
    for key in ("appVersion", "dataVersion", "checkedAt"):
        if not version.get(key):
            fail(f"version.json: {key} 가 없습니다")
    if version.get("installUrl") != INSTALL_URL:
        fail(f"version.json: installUrl 이 기존 QR 주소와 다릅니다 — {version.get('installUrl')}")

    sw_path = os.path.join(ROOT, "sw.js")
    if not os.path.exists(sw_path):
        fail("sw.js: 파일이 없습니다")
    else:
        sw = open(sw_path, encoding="utf-8").read()
        m = re.search(r"const VERSION = '([^']+)'", sw)
        if not m:
            fail("sw.js: VERSION 상수를 찾지 못했습니다")
        elif version.get("swVersion") and not version["swVersion"].endswith(m.group(1)):
            fail(f"sw.js VERSION({m.group(1)}) 과 version.json swVersion({version.get('swVersion')}) 이 다릅니다")
        for asset in ("index.html", "data/info.json", "data/news.json"):
            if asset not in sw:
                fail(f"sw.js: 미리 저장 목록에 {asset} 이 없습니다")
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


def check_html(info):
    path = os.path.join(ROOT, "index.html")
    if not os.path.exists(path):
        fail("index.html: 파일이 없습니다")
        return
    html = open(path, encoding="utf-8").read()

    # 병원에 배포된 QR 주소는 절대 바뀌면 안 됩니다.
    if INSTALL_URL not in html:
        fail(f"index.html: 설치 QR 주소({INSTALL_URL})가 사라졌습니다")
    other_install = re.findall(r"https://[^\"'\\s]*\\?install=1", html)
    for u in set(other_install):
        if u != INSTALL_URL:
            fail(f"index.html: QR 주소가 다른 도메인으로 바뀌었습니다 — {u}")

    for need in (
        'rel="manifest"',
        "manifest.webmanifest",
        "serviceWorker",
        "sw.js",
        "vendor/qrcode.js",
        "data/info.json",
        "beforeinstallprompt",
        "apple-touch-icon",
    ):
        if need not in html:
            fail(f"index.html: '{need}' 가 없습니다")

    for asset in re.findall(r'(?:src|href)="((?:/|\./)?[A-Za-z0-9_./-]+\.(?:js|png|json|webmanifest))"', html):
        rel = asset.lstrip("./").lstrip("/")
        if rel.endswith(".js") or rel.endswith(".png") or rel.endswith(".json"):
            if not os.path.exists(os.path.join(ROOT, rel)):
                fail(f"index.html: 참조 파일이 없습니다 — {asset}")

    if "</html>" not in html:
        fail("index.html: </html> 로 닫히지 않았습니다")
    if 'id="admin' in html:
        fail("index.html: 공개 화면에 관리자 패널(id=admin…)이 남아 있습니다")

    # 데이터의 모든 링크가 화면에서 QR로 열릴 수 있어야 합니다(링크별 QR 유지).
    if info:
        for it in info.get("items", []):
            for link in it.get("links", []):
                if link.get("url") not in html and "data-qr" not in html:
                    warn(f"{it['id']}: {link.get('url')} 링크가 화면에 없습니다")


def check_links(info, news):
    """공식 링크가 실제로 응답하는지 확인 (--links)."""
    urls = set()
    if info:
        for it in info.get("items", []):
            for link in it.get("links", []):
                urls.add(link["url"])
    if news:
        for n in news.get("news", []):
            urls.add(n["url"])

    ua = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36"
    allowed_fail = {"play.google.com"}  # 구글 플레이는 서버 요청을 403으로 막습니다(브라우저에서는 정상).
    for url in sorted(urls):
        host = urllib.parse.urlparse(url).hostname or ""
        req = urllib.request.Request(url, headers={"User-Agent": ua})
        try:
            with urllib.request.urlopen(req, timeout=25) as resp:
                code = resp.status
        except urllib.error.HTTPError as e:
            code = e.code
        except Exception as e:  # noqa: BLE001 - 네트워크 오류는 경고로 남깁니다
            warn(f"링크 확인 실패(연결 오류) {url} — {e}")
            continue
        if code >= 400:
            if host in allowed_fail:
                warn(f"링크 {code} (알려진 차단) {url}")
            else:
                fail(f"링크가 열리지 않습니다 ({code}) {url}")


def main():
    with_links = "--links" in sys.argv
    info = check_info()
    news = check_news()
    check_version_and_sw()
    check_manifest()
    check_html(info)
    if with_links:
        check_links(info, news)

    count = len(info.get("items", [])) if info else 0
    print(f"· 항목 {count}개, 카테고리 {len(info.get('categories', [])) if info else 0}개")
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
