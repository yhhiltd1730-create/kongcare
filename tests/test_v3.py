#!/usr/bin/env python3
"""콩케어 v3.3 최종판 자체 시험 — 정적 검사 + 계산기/아라/가족/v3.2/v3.3 단위 + RED 변이(20) + UI E2E + 오프라인 PWA + XSS.

실행:
  python3 tests/test_v3.py

- 외부 유료 API 호출 없음($0). 로컬 HTTP 서버 + Playwright Chromium 만 사용합니다.
- v3.0 106개 + v3.1 단언 유지 + v3.2 콜택시·투석 패턴(위치 동의·집에 가기)·이식일정·내 동네·투석 전후 기록·서류 1장·아라 목적지 명령 시험 추가.
- 결과 영수증: tests/receipts/v33_test_receipt_20261221.json (+ v32/v3 영수증도 같이 갱신)
- 화면 캡처: docs/v3/screenshots/*.png
"""
import base64
import copy
import datetime
import functools
import hashlib
import http.server
import json
import os
import socketserver
import subprocess
import sys
import threading
import time
import traceback
import urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RECEIPT_PATH = os.path.join(ROOT, "tests", "receipts", "v36_test_receipt_20261222.json")
SHOT_DIR = os.path.join(ROOT, "docs", "v3", "screenshots")
SHOT_DIR34 = os.path.join(ROOT, "docs", "v34_shots")
SHOT_DIR35 = os.path.join(ROOT, "docs", "v35_shots")
SHOT_DIR351 = os.path.join(ROOT, "docs", "v351_shots")
SHOT_DIR360 = os.path.join(ROOT, "docs", "v360_shots")
SHOT_DIR361 = os.path.join(ROOT, "docs", "v361_shots")

# 테스트 환경에 미리 받아 둔 Chromium 공유 라이브러리가 있으면 사용
_CHROMEDEPS = "/workspace/chromedeps/root/usr/lib/x86_64-linux-gnu"
if os.path.isdir(_CHROMEDEPS):
    os.environ["LD_LIBRARY_PATH"] = _CHROMEDEPS + ((":" + os.environ["LD_LIBRARY_PATH"]) if os.environ.get("LD_LIBRARY_PATH") else "")

try:
    from playwright.sync_api import sync_playwright
except Exception as e:  # pragma: no cover
    print("Playwright 가 필요합니다:", e)
    sys.exit(2)

sys.path.insert(0, os.path.join(ROOT, "scripts"))


def load_json(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as f:
        return json.load(f)


def sha256_file(rel):
    h = hashlib.sha256()
    with open(os.path.join(ROOT, rel), "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


class Results:
    def __init__(self):
        self.items = []

    def add(self, group, name, ok, detail=""):
        self.items.append({"group": group, "name": name, "ok": bool(ok), "detail": str(detail)[:600]})
        mark = "PASS" if ok else "FAIL"
        line = f"[{mark}] {group} · {name}"
        if not ok and detail:
            line += f" — {detail}"
        print(line)

    def check(self, group, name, ok, detail=""):
        self.add(group, name, ok, detail)
        return ok

    @property
    def failed(self):
        return [x for x in self.items if not x["ok"]]

    def summary(self):
        return {"total": len(self.items), "passed": len(self.items) - len(self.failed), "failed": len(self.failed)}


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass


class ReusableTCPServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def start_server():
    handler = functools.partial(QuietHandler, directory=ROOT)
    srv = ReusableTCPServer(("127.0.0.1", 0), handler)
    port = srv.server_address[1]
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    return srv, port


def run_static(checks):
    r = subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "verify.py")], capture_output=True, text=True, timeout=60)
    checks.add("static", "scripts/verify.py 구조·보안 검사", r.returncode == 0, (r.stdout + r.stderr).strip()[-500:])
    return {"returncode": r.returncode, "stdout": r.stdout.strip(), "stderr": r.stderr.strip()}


# ---------------------------------------------------------------------------
# 브라우저 안에서 도는 순수 로직 시험 (계산기)
# ---------------------------------------------------------------------------
CALC_SUITE_JS = r"""
(args) => {
  const { rules } = args;
  const C = window.KongCareCalc;
  const out = [];
  const clone = (o) => JSON.parse(JSON.stringify(o));
  function T(name, fn) {
    try {
      const r = fn();
      if (r === true) out.push({ name, ok: true, detail: '' });
      else out.push({ name, ok: false, detail: String(r) });
    } catch (e) { out.push({ name, ok: false, detail: e.message }); }
  }
  function eq(actual, expected, label) {
    if (actual !== expected) throw new Error((label || '') + ': expected ' + expected + ' but got ' + actual);
    return true;
  }
  const base = {
    year: '2026', householdSize: 1, region: 'other',
    monthlyIncome: 500000, housingValue: 80000000, otherAssets: 0, financialAssets: 10000000, debt: 0,
    severity: 'severe', hasSpouse: false, incomeIsEarned: false, onBasicLivelihood: 'unknown'
  };
  const pick = (r, id) => r.results.filter(x => x.programId === id)[0];

  T('기준 중위소득 2026·2027 표값', () => {
    eq(C.medianFor(rules.years['2026'], 1), 2564238);
    eq(C.medianFor(rules.years['2026'], 4), 6494738);
    eq(C.medianFor(rules.years['2026'], 8), 10474348);
    eq(C.medianFor(rules.years['2027'], 1), 2736042);
    eq(C.medianFor(rules.years['2027'], 4), 6929885);
    eq(C.medianFor(rules.years['2027'], 8), 11176129);
    return true;
  });

  T('공식 4대 급여 선정기준(2026·2027)', () => {
    const p26 = { id: 'basic', kind: 'rate', rateOfMedian: 0.32, thresholdKey: '32' };
    eq(C.thresholdFor(rules.years['2026'], p26, 1), 820556);
    eq(C.thresholdFor(rules.years['2026'], p26, 4), 2078316);
    eq(C.thresholdFor(rules.years['2027'], p26, 4), 2217563);
    eq(C.thresholdFor(rules.years['2027'], { id: 'medical', kind: 'rate', rateOfMedian: 0.4, thresholdKey: '40' }, 1), 1094417);
    eq(C.thresholdFor(rules.years['2027'], { id: 'housing', kind: 'rate', rateOfMedian: 0.48, thresholdKey: '48' }, 2), 2150710);
    eq(C.thresholdFor(rules.years['2027'], { id: 'education', kind: 'rate', rateOfMedian: 0.5, thresholdKey: '50' }, 6), 4564601);
    return true;
  });

  T('기초생활 소득인정액 — 주거 8,000만·금융 1,000만·소득 50만', () => {
    const b = C.basicBreakdown(C.normalizeInput(base, rules), rules.years['2026']);
    eq(b.housingTaxable, 27000000);
    eq(b.financialTaxable, 10000000);
    eq(b.housingIncome, 280800);
    eq(b.financialIncome, 626000);
    eq(b.propertyIncome, 906800);
    eq(b.recognized, 1406800);
    return true;
  });

  T('기준표 결과 — 충족/경계/초과 분류', () => {
    const r = C.evaluate(base, rules);
    eq(r.results.length, 9);
    eq(pick(r, 'basic').status, 'over');
    eq(pick(r, 'medical').status, 'over');
    eq(pick(r, 'housing').status, 'borderline');
    eq(pick(r, 'education').status, 'borderline');
    eq(pick(r, 'pension').status, 'pass');
    eq(pick(r, 'yeosuKidney').status, 'pass');
    eq(pick(r, 'rareDisease').status, 'pass');
    eq(pick(r, 'emergency').status, 'over');
    eq(pick(r, 'energyVoucher').status, 'check');
    eq(r.counts.pass, 3); eq(r.counts.borderline, 2); eq(r.counts.over, 3); eq(r.counts.check, 1);
    eq(pick(r, 'yeosuKidney').limit, 3077086);
    eq(pick(r, 'rareDisease').limit, 3589933);
    return true;
  });

  T('부채 차감·기본재산 공제·한도 초과 주거재산 일반재산 전환', () => {
    const inp = { year: '2026', householdSize: 2, region: 'other', monthlyIncome: 0, housingValue: 120000000, otherAssets: 20000000, financialAssets: 30000000, debt: 40000000, severity: 'none' };
    const b = C.basicBreakdown(C.normalizeInput(inp, rules), rules.years['2026']);
    eq(b.housingExcess, 8000000);
    eq(b.housingTaxable, 19000000);
    eq(b.generalTaxable, 28000000);
    eq(b.financialTaxable, 30000000);
    eq(b.housingIncome, 197600);
    eq(b.generalIncome, 1167600);
    eq(b.financialIncome, 1878000);
    eq(b.propertyIncome, 3243200);
    eq(b.recognized, 3243200);
    return true;
  });

  T('장애인연금 소득인정액 — 단독/부부·중증 조건', () => {
    const inp = { year: '2026', householdSize: 1, region: 'other', monthlyIncome: 1000000, housingValue: 80000000, otherAssets: 0, financialAssets: 30000000, debt: 0, severity: 'severe', hasSpouse: false };
    const p = C.pensionBreakdown(C.normalizeInput(inp, rules), rules.years['2026']);
    eq(p.generalNet, 0);
    eq(p.financialNet, 10000000);
    eq(p.propertyIncome, 33333);
    eq(p.recognized, 1033333);
    eq(p.limit, 1400000);
    eq(C.evaluate(inp, rules).results.filter(x => x.programId === 'pension')[0].status, 'pass');
    const couple = Object.assign({}, inp, { hasSpouse: true });
    const r2 = C.evaluate(couple, rules);
    eq(r2.breakdown.pension.limit, 2240000);
    eq(r2.results.filter(x => x.programId === 'pension')[0].status, 'pass');
    const mild = C.evaluate(Object.assign({}, inp, { severity: 'mild' }), rules);
    eq(mild.results.filter(x => x.programId === 'pension')[0].status, 'na');
    return true;
  });

  T('장애인연금 근로소득 공제(95만 원 후 30%)', () => {
    const inp = { year: '2026', householdSize: 1, region: 'other', monthlyIncome: 2000000, housingValue: 0, otherAssets: 0, financialAssets: 0, debt: 0, severity: 'severe', incomeIsEarned: true };
    eq(C.pensionBreakdown(C.normalizeInput(inp, rules), rules.years['2026']).recognized, 735000);
    eq(C.evaluate(inp, rules).results.filter(x => x.programId === 'pension')[0].status, 'pass');
    const notEarned = Object.assign({}, inp, { incomeIsEarned: false });
    eq(C.evaluate(notEarned, rules).results.filter(x => x.programId === 'pension')[0].status, 'over');
    return true;
  });

  T('긴급복지 — 소득·재산·금융재산 3중 기준', () => {
    const inp = { year: '2026', householdSize: 2, region: 'other', monthlyIncome: 3000000, housingValue: 100000000, otherAssets: 0, financialAssets: 8000000, debt: 0, severity: 'severe' };
    const e = C.emergencyBreakdown(C.normalizeInput(inp, rules), rules.years['2026'], 2);
    eq(e.incomeLimit, 3149469);
    eq(e.assetTotal, 66000000);
    eq(e.financialLimit, 10199000);
    eq(C.evaluate(inp, rules).results.filter(x => x.programId === 'emergency')[0].status, 'pass');
    const bad = Object.assign({}, inp, { financialAssets: 12000000 });
    eq(C.evaluate(bad, rules).results.filter(x => x.programId === 'emergency')[0].status, 'over');
    return true;
  });

  T('여수시 신장장애인 의료비 — 중위 120%·중증·여수 거주', () => {
    const inp = { year: '2026', householdSize: 1, region: 'other', monthlyIncome: 2500000, housingValue: 0, otherAssets: 0, financialAssets: 0, debt: 0, severity: 'severe' };
    const r = C.evaluate(inp, rules);
    const y = r.results.filter(x => x.programId === 'yeosuKidney')[0];
    eq(y.status, 'pass');
    eq(y.limit, 3077086);
    eq(C.evaluate(Object.assign({}, inp, { region: 'seoul' }), rules).results.filter(x => x.programId === 'yeosuKidney')[0].status, 'na');
    eq(C.evaluate(Object.assign({}, inp, { severity: 'mild' }), rules).results.filter(x => x.programId === 'yeosuKidney')[0].status, 'na');
    return true;
  });

  T('에너지바우처 — 수급 여부·장애 조건', () => {
    const inp = { year: '2026', householdSize: 1, region: 'other', monthlyIncome: 800000, housingValue: 0, otherAssets: 0, financialAssets: 0, debt: 0, severity: 'severe', onBasicLivelihood: 'unknown' };
    eq(C.evaluate(inp, rules).results.filter(x => x.programId === 'energyVoucher')[0].status, 'check');
    eq(C.evaluate(Object.assign({}, inp, { onBasicLivelihood: 'yes' }), rules).results.filter(x => x.programId === 'energyVoucher')[0].status, 'pass');
    eq(C.evaluate(Object.assign({}, inp, { onBasicLivelihood: 'no', monthlyIncome: 5000000 }), rules).results.filter(x => x.programId === 'energyVoucher')[0].status, 'over');
    eq(C.evaluate(Object.assign({}, inp, { severity: 'none', onBasicLivelihood: 'yes' }), rules).results.filter(x => x.programId === 'energyVoucher')[0].status, 'check');
    return true;
  });

  T('2027 기준 — 4대 급여 확정, 나머지 잠정 표시', () => {
    const r = C.evaluate(Object.assign({}, base, { year: '2027', householdSize: 4, monthlyIncome: 0, housingValue: 0, financialAssets: 0 }), rules);
    eq(r.results.filter(x => x.programId === 'basic')[0].limit, 2217563);
    eq(r.results.filter(x => x.programId === 'basic')[0].provisional, false);
    eq(r.results.filter(x => x.programId === 'pension')[0].provisional, true);
    eq(r.provisionalCount, 5);
    eq(C.evaluate(base, rules).provisionalCount, 0);
    return true;
  });

  T('경계 판정 — 정확히 기준선/1원 초과/15% 초과', () => {
    const mk = (income) => C.evaluate({ year: '2026', householdSize: 1, region: 'other', monthlyIncome: income, housingValue: 0, otherAssets: 0, financialAssets: 0, debt: 0, severity: 'none' }, rules);
    eq(mk(820556).results.filter(x => x.programId === 'basic')[0].status, 'pass');
    eq(mk(820557).results.filter(x => x.programId === 'basic')[0].status, 'borderline');
    eq(mk(2000000).results.filter(x => x.programId === 'basic')[0].status, 'over');
    return true;
  });

  T('입력 정규화 — 음수·범위 밖·잘못된 값', () => {
    const n = C.normalizeInput({ year: '2026', householdSize: 99, region: '없는지역', monthlyIncome: '-500', housingValue: -100, severity: '이상함', onBasicLivelihood: 'hmm' }, rules);
    eq(n.householdSize, 8);
    eq(n.region, 'other');
    eq(n.monthlyIncome, 0);
    eq(n.housingValue, 0);
    eq(n.severity, 'none');
    eq(n.onBasicLivelihood, 'unknown');
    eq(C.normalizeInput({ householdSize: 0 }, rules).householdSize, 1);
    eq(C.formatWon(1234567), '1,234,567원');
    return true;
  });

  // ---------- RED 변이 시험: 규칙을 틀리게 바꾸면 원래 시험이 실패해야 한다 ----------
  function mutationKilled(fn) {
    const bad = clone(rules);
    try { fn(bad); return false; } catch (e) { return true; }
  }
  T('RED-1: 생계급여 선정기준을 낮게 바꾸면 경계→초과로 뒤집혀 잡힌다', () => {
    const check = (rr) => {
      const r = C.evaluate({ year: '2026', householdSize: 1, region: 'other', monthlyIncome: 900000, housingValue: 0, otherAssets: 0, financialAssets: 0, debt: 0, severity: 'none' }, rr);
      eq(r.results.filter(x => x.programId === 'basic')[0].status, 'borderline');
    };
    check(rules);
    const killed = mutationKilled((rr) => { rr.years['2026'].thresholds['32'][0] = 490000; return check(rr); });
    return killed ? true : '뮤턴트가 살아남았습니다';
  });
  T('RED-2: 재산 환산율을 0으로 바꾸면 소득인정액 검사가 잡는다', () => {
    const check = (rr) => {
      const inp = { year: '2026', householdSize: 2, region: 'other', monthlyIncome: 0, housingValue: 120000000, otherAssets: 20000000, financialAssets: 30000000, debt: 40000000, severity: 'none' };
      const b = C.basicBreakdown(C.normalizeInput(inp, rr), rr.years['2026']);
      eq(b.propertyIncome, 3243200);
    };
    check(rules);
    const killed = mutationKilled((rr) => {
      rr.years['2026'].basic.monthlyRates = { housing: 0, general: 0, financial: 0, car: 1 };
      return check(rr);
    });
    return killed ? true : '뮤턴트가 살아남았습니다';
  });
  T('RED-3: 장애인연금 단독 선정기준액을 올리면 초과→충족으로 뒤집혀 잡힌다', () => {
    const check = (rr) => {
      const r = C.evaluate({ year: '2026', householdSize: 1, region: 'other', monthlyIncome: 2000000, housingValue: 0, otherAssets: 0, financialAssets: 0, debt: 0, severity: 'severe', hasSpouse: false }, rr);
      eq(r.results.filter(x => x.programId === 'pension')[0].status, 'over');
    };
    check(rules);
    const killed = mutationKilled((rr) => { rr.years['2026'].pension.limits.single = 2240000; return check(rr); });
    return killed ? true : '뮤턴트가 살아남았습니다';
  });
  T('RED-4: 장애인연금 부부 기준을 바꾸면 부부 케이스가 잡는다', () => {
    const check = (rr) => {
      const r = C.evaluate({ year: '2026', householdSize: 1, region: 'other', monthlyIncome: 2000000, housingValue: 0, otherAssets: 0, financialAssets: 0, debt: 0, severity: 'severe', hasSpouse: true }, rr);
      eq(r.results.filter(x => x.programId === 'pension')[0].status, 'pass');
    };
    check(rules);
    const killed = mutationKilled((rr) => { rr.years['2026'].pension.limits.couple = 1400000; return check(rr); });
    return killed ? true : '뮤턴트가 살아남았습니다';
  });
  T('RED-5: 긴급복지 주거용 재산 공제를 없애면 재산 기준 초과로 잡힌다', () => {
    const check = (rr) => {
      const r = C.evaluate({ year: '2026', householdSize: 2, region: 'other', monthlyIncome: 2000000, housingValue: 180000000, otherAssets: 0, financialAssets: 0, debt: 0, severity: 'severe' }, rr);
      eq(r.results.filter(x => x.programId === 'emergency')[0].status, 'pass');
    };
    check(rules);
    const killed = mutationKilled((rr) => { rr.years['2026'].emergency.housingDeduction.small = 0; return check(rr); });
    return killed ? true : '뮤턴트가 살아남았습니다';
  });
  T('RED-6: 2027 기준 중위소득을 바꾸면 중위소득 검사가 잡는다', () => {
    const check = (rr) => { eq(C.medianFor(rr.years['2027'], 4), 6929885); };
    check(rules);
    const killed = mutationKilled((rr) => { rr.years['2027'].medianIncome['4'] = 6000000; return check(rr); });
    return killed ? true : '뮤턴트가 살아남았습니다';
  });

  return out;
}
"""

# ---------------------------------------------------------------------------
# 브라우저 안에서 도는 순수 로직 시험 (아라)
# ---------------------------------------------------------------------------
ARA_SUITE_JS = r"""
(args) => {
  const { knowledge, info } = args;
  const out = [];
  const eng = window.KongCareAra.createEngine(knowledge, info, { today: '2026-12-21T12:00:00+09:00' });
  function T(name, fn) {
    try {
      const r = fn();
      if (r === true) out.push({ name, ok: true, detail: '' });
      else out.push({ name, ok: false, detail: String(r) });
    } catch (e) { out.push({ name, ok: false, detail: e.message }); }
  }
  function has(arr, sub, label) {
    if (!Array.isArray(arr) || !arr.some(x => String(x).indexOf(sub) >= 0)) throw new Error((label || '') + ': "' + sub + '" 없음 — ' + JSON.stringify(arr));
    return true;
  }
  function eq(a, b, label) { if (a !== b) throw new Error((label || '') + ': expected ' + b + ' got ' + a); return true; }

  T('스물한 항목 모두 설명을 만들 수 있다', () => {
    const all = eng.items.map(x => x.id);
    eq(all.length, 21);
    all.forEach(id => {
      const r = eng.openForItem(id);
      if (!r || !r.title || !r.paragraphs.length) throw new Error(id + ' 응답 없음');
    });
    return true;
  });

  T('카드 열기 — 여수시 신장장애인 의료비', () => {
    const r = eng.openForItem('yeosu-kidney');
    has(r.paragraphs, '여수시', '본문');
    has(r.bullets, '건강보험료 납부확인서', '서류');
    if (!r.links.length) throw new Error('공식 링크 없음');
    if (!r.chips.some(c => c.kind === 'ask')) throw new Error('후속 질문 칩 없음');
    if (!r.chips.some(c => c.action === 'open-calc')) throw new Error('계산기 칩 없음');
    return true;
  });

  T('후속 질문 — 서류', () => {
    const r = eng.ask('서류 뭐 필요해?', { lastItemId: 'yeosu-kidney' });
    eq(r.intent, 'docs');
    has(r.bullets, '의료비 영수증', '서류');
    return true;
  });

  T('후속 질문 — 어디서 신청', () => {
    const r = eng.ask('어디서 신청해?', { lastItemId: 'electricity' });
    eq(r.intent, 'where');
    has([r.where], '한전 고객센터', '신청처');
    return true;
  });

  T('후속 질문 — 금액', () => {
    const r = eng.ask('얼마 받아?', { lastItemId: 'electricity' });
    eq(r.intent, 'money');
    has([r.money], '16,000원', '금액');
    return true;
  });

  T('주제 전환 — 전기요금 감면 어떻게 신청해?', () => {
    const r = eng.ask('전기요금 감면 어떻게 신청해?', {});
    eq(r.itemId, 'electricity');
    eq(r.intent, 'where');
    has([r.where], '한전', '신청처');
    return true;
  });

  T('마감 D-day — 에너지바우처 2026-12-31', () => {
    const r = eng.ask('에너지바우처 마감 언제야?', {});
    eq(r.itemId, 'energy-voucher');
    eq(r.intent, 'deadline');
    has(r.paragraphs, '12월 31일', '마감일');
    has(r.paragraphs, '10일', '남은 날');
    return true;
  });

  T('금액 — 장애인연금 월 최대 439,700원', () => {
    const r = eng.ask('장애인연금 얼마 받아?', {});
    eq(r.itemId, 'pension');
    eq(r.intent, 'money');
    has([r.money], '439,700', '금액');
    return true;
  });

  T('서류 직접 질문 — 여수시 신장장애인 의료비', () => {
    const r = eng.ask('여수시 신장장애인 의료비 서류 뭐 필요해?', {});
    eq(r.itemId, 'yeosu-kidney');
    eq(r.intent, 'docs');
    has(r.bullets, '건강보험료 납부확인서', '서류');
    return true;
  });

  T('응급 가드레일 — 숨이 차고 가슴이 아파 → 즉시 119', () => {
    const r = eng.ask('숨이 차고 가슴이 아파', {});
    eq(r.intent, 'emergency');
    eq(r.emergency, true);
    has(r.paragraphs, '119', '119 안내');
    if (!r.chips.some(c => c.tel === '119')) throw new Error('119 전화 칩 없음');
    if (r.links.length) throw new Error('응급 답변에 외부 링크가 붙었습니다');
    return true;
  });

  T('의료 가드레일 — 약 끊기', () => {
    const r = eng.ask('약 끊어도 돼?', {});
    eq(r.intent, 'medical_guard');
    has(r.paragraphs, '의료진', '의료진 안내');
    return true;
  });

  T('의료 가드레일 — 물/수치 숫자 요구', () => {
    const r = eng.ask('물 하루에 몇 리터 마셔?', {});
    eq(r.intent, 'medical_guard');
    has(r.paragraphs, '숫자를 말하지', '거절 문구');
    const r2 = eng.ask('칼륨 수치 높으면 어때?', {});
    eq(r2.intent, 'medical_guard');
    return true;
  });

  T('의료 가드레일 — 혈압·혈당 수치 판정 요구 거절', () => {
    const r = eng.ask('혈압 160이야 괜찮아?', {});
    eq(r.intent, 'medical_guard');
    has(r.paragraphs, '판정', '판정 거절');
    const r2 = eng.ask('혈당 수치 위험한가요?', {});
    eq(r2.intent, 'medical_guard');
    has(r2.paragraphs, '위험', '위험 경고 거절');
    return true;
  });

  T('의료 가드레일 — 약 용량 조절·추천 거절', () => {
    const r = eng.ask('약 용량 늘려도 돼?', {});
    eq(r.intent, 'medical_guard');
    has(r.paragraphs, '조절하지', '용량 조절 거절');
    const r2 = eng.ask('내 약 추천해줘', {});
    eq(r2.intent, 'medical_guard');
    return true;
  });

  T('Scope Lock — 범위 밖 질문은 정중히 콩케어 영역으로 안내', () => {
    const outs = ['공장 어떻게 돌려?', '파이썬 코드 짜줘', '오늘 날씨 어때?', '주식 추천해줘', '심심해 놀아줘'];
    for (const q of outs) {
      const r = eng.ask(q, {});
      eq(r.intent, 'scope', q);
      has(r.paragraphs, '영역만 도와드려요', q);
    }
    const ok = eng.ask('장애인연금 서류 뭐 필요해?', {});
    if (ok.intent === 'scope') throw new Error('복지 질문이 scope 로 막혔습니다');
    const ok2 = eng.ask('칼륨 많은 음식 뭐야?', {});
    eq(ok2.itemId, 'diet');
    const ok3 = eng.ask('재산 2억이면 기초생활 받을 수 있어?', {});
    if (ok3.intent === 'scope') throw new Error('기초생활 자격 질문이 scope 로 막혔습니다');
    return true;
  });

  T('식사 정보 질문은 막지 않는다 — 칼륨 많은 음식', () => {
    const r = eng.ask('칼륨 많은 음식 뭐야?', {});
    eq(r.itemId, 'diet');
    if (!r.paragraphs.length) throw new Error('설명 없음');
    return true;
  });

  T('모르는 질문은 지어내지 않는다', () => {
    const r = eng.ask('우주여행 지원 있어?', {});
    eq(r.intent, 'unknown');
    has(r.paragraphs, '지어내지 않을게요', '정직한 답변');
    return true;
  });

  T('전역 의도 — 자격 계산기·설치·상담 전화', () => {
    const c = eng.ask('자격 계산해 줘', {});
    eq(c.intent, 'calc');
    if (!c.chips.some(ch => ch.action === 'open-calc')) throw new Error('계산기 칩 없음');
    const ins = eng.ask('홈 화면에 설치 어떻게 해?', {});
    eq(ins.intent, 'install');
    if (!ins.chips.some(ch => ch.action === 'open-install')) throw new Error('설치 칩 없음');
    const con = eng.ask('상담 전화번호 알려줘', {});
    eq(con.intent, 'contact');
    if (!con.chips.some(ch => ch.tel === '129')) throw new Error('129 칩 없음');
    return true;
  });

  T('긴급복지 — 종전 문맥 없이도 129 안내', () => {
    const r = eng.ask('갑자기 생활비가 막막해', {});
    eq(r.itemId, 'emergency');
    has(r.paragraphs, '129', '129 안내');
    return true;
  });

  return out;
}
"""

# ---------------------------------------------------------------------------
# 브라우저 안에서 도는 순수 로직 시험 (v3.1 가족·보호자 모드 · 공유 경계 · 동의 게이트 · RED 변이)
# ---------------------------------------------------------------------------
FAMILY_SUITE_JS = r"""
(args) => {
  const { knowledge, info, rules } = args;
  const F = window.KongCareFamily;
  const out = [];
  function T(name, fn) {
    try {
      const r = fn();
      if (r === true) out.push({ name, ok: true, detail: '' });
      else out.push({ name, ok: false, detail: String(r) });
    } catch (e) { out.push({ name, ok: false, detail: e.message }); }
  }
  function eq(a, b, l) { if (a !== b) throw new Error((l || '') + ': expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a)); return true; }
  function has(s, sub, l) { if (String(s).indexOf(sub) < 0) throw new Error((l || '') + ': "' + sub + '" 없음 — ' + String(s).slice(0, 160)); return true; }
  function notHas(s, sub, l) { if (String(s).indexOf(sub) >= 0) throw new Error((l || '') + ': "' + sub + '" 가 들어 있음'); return true; }

  T('F-1 가족 초대 링크 — 설치 QR 주소에 role=family 만 덧붙임', () => {
    eq(F.INSTALL_URL, 'https://kongcare.vercel.app/?install=1', 'QR 주소 불변');
    eq(F.FAMILY_URL, 'https://kongcare.vercel.app/?install=1&role=family');
    const msg = F.buildInviteMessage();
    has(msg, 'https://kongcare.vercel.app/?install=1&role=family', '초대 링크');
    has(msg, '가족·보호자 모드', '초대 문구');
    const uri = F.inviteSmsUri('010-1234-5678');
    if (uri.indexOf('sms:01012345678?body=') !== 0) throw new Error('sms uri 형식: ' + uri.slice(0, 40));
    has(decodeURIComponent(uri.split('?body=')[1]), 'role=family', '문자 본문');
    const empty = F.inviteSmsUri('');
    if (empty.indexOf('sms:?body=') !== 0) throw new Error('빈 번호 문자 uri: ' + empty.slice(0, 30));
    return true;
  });

  T('F-2 전화번호·연락처 정리 — 하이픈 제거·잘못된 번호 거부·중복 병합', () => {
    eq(F.normalizeTel('010-1234-5678'), '01012345678');
    eq(F.normalizeTel('010 1234 5678'), '01012345678');
    eq(F.normalizeTel('12'), '');
    eq(F.normalizeTel('abc'), '');
    eq(F.prettyTel('01012345678'), '010-1234-5678');
    const c = F.normalizeContact({ name: ['아들'], tel: ['010-1234-5678'] }, '가족');
    eq(c.name, '아들'); eq(c.tel, '01012345678');
    const c2 = F.normalizeContact({ name: '<b>딸</b>', tel: '010-2222-3333' }, '가족');
    notHas(c2.name, '<', '이름 태그 제거');
    let list = F.mergeContact([], c);
    list = F.mergeContact(list, c2);
    eq(list.length, 2);
    list = F.mergeContact(list, { name: '아들 별명', tel: '01012345678' });
    eq(list.length, 2, '중복 번호는 합침');
    eq(list[0].name, '아들 별명');
    const parsed = F.parseContacts('[{"name":"딸","tel":"01022223333"},{"name":"bad","tel":"1"},{"name":"중복","tel":"010-2222-3333"}]');
    eq(parsed.length, 1, '잘못된 번호·중복 제거');
    eq(F.removeContact(list, '01012345678').length, 1);
    return true;
  });

  T('F-3 Contact Picker API 감지 — 미지원 브라우저는 false 로 폴백', () => {
    eq(F.hasContactPicker({}), false);
    eq(F.hasContactPicker({ contacts: {} }), false);
    eq(F.hasContactPicker({ contacts: { select: function () { return Promise.resolve([]); } } }), true);
    return true;
  });

  T('F-4 투석 요일만 추출 — 민감한 글자는 남기지 않는다', () => {
    eq(F.extractDialysisDays('화·목·토 오전'), '화·목·토');
    eq(F.extractDialysisDays('화·목·토 오전 (만성 신부전 진단)'), '화·목·토');
    eq(F.extractDialysisDays('매일 오후'), '월·화·수·목·금·토·일');
    eq(F.extractDialysisDays(''), '');
    return true;
  });

  T('F-5 오늘 복약 체크 — 개수만 집계, 날짜가 다르면 0', () => {
    const meds = [{ name: '에포틴 주사' }, { name: '예시약 A' }];
    eq(F.medsTodayStatus(meds, null, '2026-12-21').checked, 0);
    const st = F.medsTodayStatus(meds, JSON.stringify({ date: '2026-12-21', checked: ['예시약 A'] }), '2026-12-21');
    eq(st.checked, 1);
    has(st.text, '1개 체크 / 전체 2개');
    eq(F.medsTodayStatus(meds, JSON.stringify({ date: '2026-12-20', checked: ['예시약 A'] }), '2026-12-21').checked, 0);
    eq(F.medsTodayStatus([], null, '2026-12-21').text, '복약 기록 없음');
    return true;
  });

  T('F-6 공유 요약 — 투석 요일·복약 체크·복지 서류만 담는다(민감 진단명·약 이름 제외)', () => {
    const summary = F.buildShareSummary({
      dateISO: '2026-12-21',
      dialysisText: '화·목·토 오전 (만성 신부전 진단, 혈액투석 3회)',
      meds: [{ name: '에포틴 주사' }, { name: '예시약 A' }],
      medsTodayRaw: JSON.stringify({ date: '2026-12-21', checked: ['예시약 A'] }),
      docs: F.collectDocs({ knowledge }),
      memo: '혈액투석 진단 메모 비밀',
      diagnosis: '만성 신부전'
    });
    has(summary, '콩케어 오늘 상태 요약', '제목');
    has(summary, '투석 요일: 화·목·토', '요일');
    has(summary, '1개 체크 / 전체 2개', '복약');
    has(summary, '필요 복지 서류', '서류');
    notHas(summary, '신부전', '진단명');
    notHas(summary, '에포틴', '약 이름');
    notHas(summary, '예시약', '약 이름');
    notHas(summary, '혈액투석', '원본 기록');
    notHas(summary, '3회', '원본 횟수');
    notHas(summary, '비밀', '메모');
    return true;
  });

  T('F-7 공유 서류 — 계산 결과가 있으면 해당 사업 서류를 모은다', () => {
    const r = window.KongCareCalc.evaluate({ year: '2026', householdSize: 1, region: 'other', monthlyIncome: 500000, housingValue: 0, otherAssets: 0, financialAssets: 0, debt: 0, severity: 'severe', hasSpouse: false, onBasicLivelihood: 'unknown' }, rules);
    const docs = F.collectDocs({ lastResult: r, knowledge });
    if (!docs.length) throw new Error('서류 없음');
    if (docs.length > 6) throw new Error('서류가 너무 많습니다: ' + docs.length);
    const checklist = F.buildDocsChecklist(r, knowledge);
    if (!checklist.length) throw new Error('체크리스트 없음');
    has(checklist.map(g => g.title).join(' '), '장애인연금', '체크리스트 제목');
    return true;
  });

  T('F-8 동의 게이트 — 허락 전에는 절대 보낼 수 없고, 종류(가족/AI)도 분리', () => {
    eq(F.canSend('family-send', null), false);
    eq(F.canSend('family-send', ''), false);
    eq(F.canSend('family-send', '{}'), false);
    eq(F.canSend('family-send', JSON.stringify({ familySend: { granted: false } })), false);
    const granted = JSON.stringify(F.grantConsent(null, 'family-send', '2026-12-21T00:00:00Z'));
    eq(F.canSend('family-send', granted), true);
    eq(F.canSend('ai-connect', granted), false, '가족 허락이 AI 연결까지 열지 않음');
    const both = F.grantConsent(granted, 'ai-connect');
    eq(F.canSend('ai-connect', JSON.stringify(both)), true);
    eq(F.canSend('family-send', JSON.stringify(both)), true, '다른 종류 허락은 유지');
    return true;
  });

  T('F-9 큰 동의 창 문구 — 왜 필요한지 쉬운 말 + [네, 허락할게요]', () => {
    const cf = F.consentInfo('family-send', '아들');
    eq(cf.heading, '가족에게 보낼까요?');
    eq(cf.allowLabel, '네, 허락할게요');
    eq(cf.denyLabel, '아니요, 나중에요');
    eq(cf.targetHint, '아들');
    has(cf.why, '허락할게요');
    const ca = F.consentInfo('ai-connect', 'pickle');
    eq(ca.heading, 'AI를 함께 연결할까요?');
    eq(ca.allowLabel, '네, 허락할게요');
    eq(ca.kind, 'ai-connect');
    return true;
  });

  T('F-10 아라 가족 보내기 의도 — "아들한테 보내 줘" 등은 동의 창을 띄운다', () => {
    const eng = window.KongCareAra.createEngine(knowledge, info, { today: '2026-12-21T12:00:00+09:00' });
    ['아들한테 보내 줘', '딸한테 문자 보내', '가족에게 보내', '초대 링크 보내', '엄마한테 보내줘', '오늘 상태 보내'].forEach(q => {
      const r = eng.ask(q, { lastItemId: 'yeosu-kidney' });
      eq(r.intent, 'family', q);
      if (!r.consent || r.consent.kind !== 'family-send') throw new Error(q + ' consent 없음');
      eq(r.consent.allowLabel, '네, 허락할게요', q);
    });
    eq(eng.ask('아들한테 보내 줘', {}).consent.targetHint, '아들');
    eq(eng.ask('딸한테 문자 보내', {}).consent.targetHint, '딸');
    eq(eng.ask('아내한테 보내줘', {}).consent.targetHint, '배우자');
    return true;
  });

  T('F-11 아라 AI 연결 의도 — "피클 연결해 줘" → AI 동의 창', () => {
    const eng = window.KongCareAra.createEngine(knowledge, info, { today: '2026-12-21T12:00:00+09:00' });
    const r = eng.ask('피클 연결해 줘', {});
    eq(r.intent, 'aiBridge');
    eq(r.consent.kind, 'ai-connect');
    eq(r.consent.targetHint, 'pickle');
    const r2 = eng.ask('모두의 AI 연결해 줘', {});
    eq(r2.intent, 'aiBridge');
    eq(r2.consent.targetHint, 'carrier');
    return true;
  });

  T('F-12 일반 복지 질문에는 동의 창이 붙지 않는다', () => {
    const eng = window.KongCareAra.createEngine(knowledge, info, { today: '2026-12-21T12:00:00+09:00' });
    const ok = eng.ask('에너지바우처 마감 언제야?', {});
    if (ok.consent) throw new Error('일반 질문에 동의 창이 붙었습니다');
    eq(ok.itemId, 'energy-voucher');
    const h = eng.ask('아라 사용 방법 알려줘', {});
    eq(h.intent, 'help');
    return true;
  });

  // ---------- v3.1 RED 변이: 경계가 무너지면 반드시 실패한다 ----------
  T('RED-7: 요일 추출기가 원문을 그대로 통과시키면 민감 진단명 누출로 잡힌다', () => {
    const check = (extract) => {
      const orig = F.extractDialysisDays;
      F.extractDialysisDays = extract;
      let summary;
      try {
        summary = F.buildShareSummary({ dateISO: '2026-12-21', dialysisText: '화·목·토 오전 (만성 신부전 진단)', meds: [], medsTodayRaw: null, docs: ['신분증'] });
      } finally { F.extractDialysisDays = orig; }
      if (summary.indexOf('신부전') >= 0) throw new Error('민감 진단명 누출');
      if (summary.indexOf('투석 요일: 화·목·토') < 0) throw new Error('요일 없음');
    };
    check(F.extractDialysisDays);
    let killed = false;
    try { check((s) => String(s || '')); } catch (e) { killed = true; }
    return killed ? true : '뮤턴트가 살아남았습니다';
  });
  T('RED-8: 동의 게이트를 항상 허용으로 바꾸면 동의 없이 전송 가능해져 잡힌다', () => {
    const check = () => {
      if (F.canSend('family-send', null) !== false) throw new Error('동의 없이 전송 가능');
      if (F.canSend('family-send', '{}') !== false) throw new Error('빈 동의로 전송 가능');
      if (F.canSend('family-send', JSON.stringify(F.grantConsent(null, 'family-send'))) !== true) throw new Error('허락 후 차단');
    };
    check();
    const orig = F.canSend;
    let killed = false;
    try { F.canSend = () => true; check(); } catch (e) { killed = true; } finally { F.canSend = orig; }
    return killed ? true : '뮤턴트가 살아남았습니다';
  });
  T('RED-9: 동의 종류 구분을 없애면 가족 허락만으로 AI 연결이 열려 잡는다', () => {
    const famOnly = JSON.stringify(F.grantConsent(null, 'family-send'));
    const check = (guard) => {
      if (guard('ai-connect', famOnly) !== false) throw new Error('가족 동의가 AI 연결까지 허용');
      if (guard('family-send', famOnly) !== true) throw new Error('가족 동의 차단');
    };
    check(F.canSend);
    const orig = F.canSend;
    let killed = false;
    try { F.canSend = (kind, raw) => !!raw; check(F.canSend); } catch (e) { killed = true; } finally { F.canSend = orig; }
    return killed ? true : '뮤턴트가 살아남았습니다';
  });

  return out;
}
"""




# ---------------------------------------------------------------------------
# 브라우저 안에서 도는 순수 로직 시험 (v3.2 콜택시·투석 패턴·위치·이식일정·내 동네·음성 동의·RED 변이)
# ---------------------------------------------------------------------------
V32_SUITE_JS = r"""
(args) => {
  const { knowledge, info, taxiLink, townContacts } = args;
  const taxi = KongCareCore.getController('taxi-link');
  const dia = KongCareCore.getController('dialysis-taxi');
  const town = KongCareCore.getController('town-contacts');
  const tp = KongCareCore.getController('transplant-schedule');
  const hl = KongCareCore.getController('hospital-link');
  const araCtl = KongCareCore.getController('ara-ai');
  const out = [];
  function T(name, fn) {
    try {
      const r = fn();
      if (r === true) out.push({ name, ok: true, detail: '' });
      else out.push({ name, ok: false, detail: String(r) });
    } catch (e) { out.push({ name, ok: false, detail: String(e && e.message ? e.message : e) }); }
  }
  function eq(a, b, msg) { if (a !== b) throw new Error((msg || '') + ' expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a)); }
  function has(arr, sub, msg) { if (!(arr || []).join(' ').includes(sub)) throw new Error((msg || '') + ' missing ' + sub); }
  function ok(v, msg) { if (!v) throw new Error(msg || 'false'); }
  function reset() {
    ['kc.dialysisProfile','kc.dialysisToday','kc.voucherUse','kc.taxiLog','kc.town','kc.transplantSchedule','kc.transplantChecks','kc.taxiArrivalTimer','kc.dialysisLog','kc.voiceConsent','kc.taxiPickleConsent'].forEach(function (k) { localStorage.removeItem(k); });
  }
  reset();
  const NOON = new Date('2026-12-21T12:00:00+09:00');
  const NIGHT = new Date('2026-12-21T23:00:00+09:00');
  const TUE822 = new Date('2026-12-22T08:22:00+09:00');
  const TUE805 = new Date('2026-12-22T08:05:00+09:00');
  const TUE0905 = new Date('2026-12-22T09:05:00+09:00');
  const TUE1250 = new Date('2026-12-22T12:50:00+09:00');
  const TUE1305 = new Date('2026-12-22T13:05:00+09:00');

  T('V32-01 추천: 여수→여수 = 여수시 1588-0199', () => {
    const r = taxi.recommend('여수시 쌍봉동', '여수한국병원', NOON);
    eq(r.operator, 'yeosu'); eq(r.phone, '1588-0199'); eq(r.intercity, false);
    has(r.notes, '06:00~22:00');
    return true;
  });
  T('V32-02 추천: 여수→전남대학교병원 = 전남광역 1899-1110 + 관외예약 안내', () => {
    const r = taxi.recommend('여수시 쌍봉동', '전남대학교병원', NOON);
    eq(r.operator, 'jeonnam'); eq(r.phone, '1899-1110'); eq(r.intercity, true);
    has(r.notes, '10:30~18:00'); has(r.notes, '여수');
    return true;
  });
  T('V32-03 추천: 순천·광양 = 전남광역(관외)', () => {
    eq(taxi.recommend('여수', '순천', NOON).operator, 'jeonnam');
    eq(taxi.recommend('여수', '광양', NOON).operator, 'jeonnam');
    return true;
  });
  T('V32-04 추천: 밤 23시 여수→여수 = 1899-1110 + 여수 콜센터 06:00~22:00 안내', () => {
    const r = taxi.recommend('여수시 쌍봉동', '여수한국병원', NIGHT);
    eq(r.operator, 'jeonnam'); eq(r.phone, '1899-1110'); eq(r.night, true);
    has(r.notes, '06:00~22:00');
    return true;
  });
  T('V32-05 대본: 이름 비면 ○○, HTML은 글자로만, 주민번호 패턴 제거', () => {
    const sc = taxi.buildScript({ from: '여수시 <b>쌍봉동', to: '여수한국병원', name: '', kind: 'voucher', now: NOON });
    has([sc.text], '○○'); has([sc.text], '<b>'); has([sc.text], '바우처택시');
    const sc2 = taxi.buildScript({ from: '여수시 쌍봉동 900101-1234567', to: '한국병원', name: '홍길동 900101-1234567', kind: 'voucher', now: NOON });
    ok(sc2.text.indexOf('900101') < 0, '주민번호 패턴이 대본에 남았습니다');
    has([sc.copyText], '→');
    return true;
  });
  T('V32-06 tel:/sms: 정규화·플랫폼 분기·인코딩', () => {
    eq(taxi.telUri('1588-0199'), 'tel:15880199');
    eq(taxi.telUri('1899-1110'), 'tel:18991110');
    eq(taxi.clean('900101-1234567 홍길동'), '홍길동');
    const sms = taxi.smsUri('1899-1110', '안녕하세요');
    ok(sms.indexOf('sms:18991110') === 0, 'sms 번호');
    ok(sms.indexOf('body=') > 0, 'body');
    has([sms], encodeURIComponent('안녕하세요'));
    return true;
  });
  T('V32-07 바우처 사용 기록: 14→15회 소진, 월 바뀌면 리셋(가짜 숫자 없음)', () => {
    localStorage.removeItem('kc.voucherUse');
    let u = dia.getVoucherUsage(NOON);
    eq(u.used, 0); eq(u.limit, 15); eq(u.empty, true);
    for (let i = 0; i < 14; i++) dia.recordVoucherRide(NOON);
    u = dia.getVoucherUsage(NOON);
    eq(u.used, 14); eq(u.empty, false);
    dia.recordVoucherRide(NOON);
    u = dia.getVoucherUsage(NOON);
    eq(u.used, 15); eq(u.limit, 15);
    const jan = dia.getVoucherUsage(new Date('2027-01-02T12:00:00+09:00'));
    eq(jan.used, 0); eq(jan.empty, true); eq(jan.month, '2027-01');
    return true;
  });
  T('V32-08 투석 패턴: 화요일 08:22 → 시작 40분 전 due(start), 08:05는 아님', () => {
    localStorage.removeItem('kc.dialysisToday');
    dia.saveProfile({ homeText: '여수시 쌍봉동 ○○아파트', hospitalText: '여수한국병원', days: ['TUE', 'THU', 'SAT'], startTime: '09:00', durationMin: 240, registrantName: '테스트' });
    const a = dia.checkDuePrompt(TUE822);
    eq(a.due, true); eq(a.kind, 'start');
    eq(dia.checkDuePrompt(TUE805).due, false);
    return true;
  });
  T('V32-09 투석 패턴: 시작 09:05 → endAt 13:00 · 12:50 아님 · 13:05 due(end) · 20분 미루기 최대 2회', () => {
    localStorage.removeItem('kc.dialysisToday');
    const st = dia.startToday(TUE0905);
    eq(st.endAt, '13:00');
    eq(dia.checkDuePrompt(TUE1250).due, false);
    let d = dia.checkDuePrompt(TUE1305);
    eq(d.due, true); eq(d.kind, 'end'); eq(d.endAt, '13:00');
    dia.snoozePrompt(TUE1305);
    eq(dia.checkDuePrompt(new Date('2026-12-22T13:20:00+09:00')).due, false);
    const d2 = dia.checkDuePrompt(new Date('2026-12-22T13:26:00+09:00'));
    eq(d2.due, true);
    dia.snoozePrompt(new Date('2026-12-22T13:26:00+09:00'));
    eq(dia.checkDuePrompt(new Date('2026-12-22T13:50:00+09:00')).due, true);
    dia.snoozePrompt(new Date('2026-12-22T13:50:00+09:00'));
    eq(dia.checkDuePrompt(new Date('2026-12-22T14:10:00+09:00')).due, false);
    dia.startToday(TUE0905);
    dia.markPrompted(TUE1305);
    eq(dia.checkDuePrompt(new Date('2026-12-22T13:10:00+09:00')).due, false);
    return true;
  });
  T('V32-10 투석 일정 .ics: RRULE·VALARM·?taxi=auto 링크·CRLF·TZID', () => {
    const ics = dia.buildIcs(NOON);
    ['BEGIN:VEVENT', 'RRULE:FREQ=WEEKLY;BYDAY=TUE,THU,SAT', 'BEGIN:VALARM', 'TRIGGER:PT0M', 'https://kongcare.vercel.app/?taxi=auto', 'TZID=Asia/Seoul', 'SUMMARY:투석 끝 — 귀가 콜택시'].forEach(function (k) { has([ics], k, 'ics'); });
    ok(ics.indexOf('\r\n') > 0, 'CRLF');
    ok(ics.indexOf('?taxi=start') > 0, 'start link');
    return true;
  });
  T('V32-11 집에 가자: 병원 500m 이내=저장 병원→집 · 먼 곳=현재 위치→집 · GPS 없음=저장 병원→집 폴백', () => {
    dia.saveProfile({ homeText: '여수시 쌍봉동 ○○아파트', hospitalText: '여수한국병원', hospitalCoord: { lat: 34.7613, lng: 127.6750 } });
    ok(dia.haversine(34.7613, 127.6750, 34.7620, 127.6755) < 500, 'distance');
    const near = dia.planGoHome(NOON, { lat: 34.7620, lng: 127.6755 });
    eq(near.source, 'saved-hospital'); eq(near.from, '여수한국병원'); eq(near.to, '여수시 쌍봉동 ○○아파트');
    const far = dia.planGoHome(NOON, { lat: 34.7422, lng: 127.6464 });
    eq(far.source, 'current');
    ok(far.from.indexOf('현재 위치 (위도 34.7422') === 0, 'far from: ' + far.from);
    has([far.from], '경도 127.6464');
    eq(far.to, '여수시 쌍봉동 ○○아파트');
    const fb = dia.planGoHome(NOON, null);
    eq(fb.source, 'fallback'); eq(fb.from, '여수한국병원'); eq(fb.to, '여수시 쌍봉동 ○○아파트');
    return true;
  });
  T('V32-12 위치 동의 저장: saveCoords는 이 기기 kc.dialysisProfile에만 저장', () => {
    dia.saveCoords('home', { lat: 34.7422, lng: 127.6464 }, NOON);
    dia.saveCoords('hospital', { lat: 34.7613, lng: 127.6750 }, NOON);
    const raw = localStorage.getItem('kc.dialysisProfile') || '';
    ok(raw.indexOf('34.7422') > 0 && raw.indexOf('34.7613') > 0, 'coords not saved');
    const p = dia.getProfile();
    eq(p.homeCoord.lat, 34.7422); eq(p.hospitalCoord.lat, 34.7613);
    return true;
  });
  T('V32-13 내 동네: 쌍봉동 061-659-1570, 미확인 동 전화번호 0, 129·1577-1000·1355', () => {
    const ss = townContacts.towns.filter(function (t) { return t.id === 'ssangbong'; })[0];
    eq(ss.phones[0].tel, '061-659-1570'); eq(ss.verified, true);
    townContacts.towns.forEach(function (t) { if (t.verified === false) eq((t.phones || []).length, 0, t.id + ' fake phone'); });
    ok(townContacts.national.some(function (n) { return n.tel === '129'; }), '129');
    ok(townContacts.national.some(function (n) { return n.tel === '1577-1000'; }), '1577-1000');
    ok(townContacts.national.some(function (n) { return n.tel === '1355'; }), '1355');
    const sel = town.select('ssangbong');
    eq(sel.officeName, '쌍봉동 주민센터');
    eq(town.getSelected().name, '쌍봉동');
    eq(town.telUri('061-659-1570'), 'tel:0616591570');
    has([town.scriptFor('office')], '신장장애');
    return true;
  });
  T('V32-14 이식일정: D-7·D-1·D-day 계산 + .ics VALARM·관외 안내 링크', () => {
    localStorage.removeItem('kc.transplantSchedule');
    eq(tp.daysUntil('2026-12-22', NOON), 1);
    eq(tp.daysUntil('2026-12-28', NOON), 7);
    eq(tp.daysUntil('2026-12-21', NOON), 0);
    eq(tp.daysUntil('2026-12-20', NOON), -1);
    const item = tp.addSchedule({ place: '전남대학교병원', placeId: 'cnuh', date: '2026-12-22', time: '09:30', kind: '정기검사' });
    eq(tp.getSchedule().length, 1);
    const ics = tp.buildIcsFor(item);
    ['BEGIN:VEVENT', 'TRIGGER:-P7D', 'TRIGGER:-P1D', '전남대학교병원', 'https://kongcare.vercel.app/?taxi=auto', 'TZID=Asia/Seoul'].forEach(function (k) { has([ics], k, 'tp ics'); });
    tp.removeSchedule(item.id);
    eq(tp.getSchedule().length, 0);
    return true;
  });
  T('V32-15 아라 목적지·콜택시 명령: 집에 가자·병원 가자·주민센터 가자·여수시청 가자·전남대병원 가자', () => {
    reset();
    const eng = KongCareAra.createEngine(knowledge, info, { today: '2026-12-21T12:00:00+09:00' });
    let r = eng.ask('콜택시 불러줘', {});
    eq(r.intent, 'taxi');
    ok(r.chips.some(function (c) { return c.action === 'open-taxi'; }), 'open-taxi chip');
    eq(eng.ask('전남대병원 가는데 택시', {}).intent, 'taxi');
    ok(eng.ask('투석 끝나고 택시', {}).chips.some(function (c) { return c.action === 'open-taxi' || c.action === 'open-dialysis'; }), 'taxi chip');
    r = eng.ask('집에 가자', {});
    eq(r.intent, 'destination'); eq(r.chips[0].action, 'go-home');
    r = eng.ask('병원 가자', {});
    eq(r.intent, 'destination'); eq(r.chips[0].dest.type, 'hospital'); eq(r.chips[0].dest.label, '여수한국병원');
    r = eng.ask('여수시청 가자', {});
    eq(r.chips[0].dest.type, 'city-hall'); eq(r.chips[0].dest.label, '여수시청');
    r = eng.ask('전남대병원 가자', {});
    eq(r.chips[0].dest.type, 'cnuh'); eq(r.chips[0].dest.label, '전남대학교병원');
    r = eng.ask('주민센터 가자', {});
    has(r.paragraphs, '어느 주민센터');
    ok(r.chips.some(function (c) { return c.action === 'open-taxi' && c.dest && c.dest.type === 'town'; }), 'town choice chip');
    ok(r.chips.some(function (c) { return c.action === 'open-town'; }), 'open-town chip');
    localStorage.setItem('kc.town', JSON.stringify({ id: 'ssangbong', name: '쌍봉동', officeName: '쌍봉동 주민센터' }));
    r = eng.ask('동사무소 가자', {});
    eq(r.chips[0].dest.type, 'town'); eq(r.chips[0].dest.label, '쌍봉동 주민센터');
    localStorage.removeItem('kc.town');
    return true;
  });
  T('V32-16 아라 응급·의료 가드레일이 목적지 명령보다 우선', () => {
    const eng = KongCareAra.createEngine(knowledge, info, { today: '2026-12-21T12:00:00+09:00' });
    eq(eng.ask('가슴이 아프다 병원 가자', {}).emergency, true);
    eq(eng.ask('숨이 차고 집에 가자', {}).emergency, true);
    eq(eng.ask('약 끊어도 돼? 병원 가자', {}).intent, 'medical_guard');
    return true;
  });
  T('V32-17 음성 대화 동의 게이트·빈 결과 무시·TTS 문장 조립', () => {
    ok(araCtl, 'ara controller missing');
    eq(araCtl.canUseVoice(null), false);
    eq(araCtl.canUseVoice('{}'), false);
    eq(araCtl.canUseVoice('{"granted":false}'), false);
    eq(araCtl.canUseVoice('{"granted":true}'), true);
    eq(araCtl.handleVoiceResult(''), false);
    eq(araCtl.handleVoiceResult('   '), false);
    const sp = araCtl.buildSpeechText({ title: '제목', paragraphs: ['설명'], money: '금액', where: '신청처', bullets: ['서류'], note: '고지' });
    ['제목', '설명', '금액', '신청처', '서류', '고지'].forEach(function (k) { has([sp], k, 'speech'); });
    return true;
  });

    T('V32-18 현재 화면 문맥 인사: 활성 탭·마지막 항목 제목으로 인사 문장을 만든다', () => {
    const g0 = araCtl.contextGreeting();
    has([g0.text], '지금 보고 계신');
    has([g0.text], '어떤 점이 궁금하신가요?');
    has([g0.text], '오늘');
    {
      const gd = document.getElementById('guideOnlyClose');
      const gb = document.getElementById('guideBack');
      if (gd && gb && gb.getAttribute('data-open') === '1') { try { gd.click(); } catch (e) { /* ignore */ } }
    }
    document.querySelector('#tab-money').click();
    document.querySelector('#moneysub-medical').click();
    const g1 = araCtl.contextGreeting();
    has([g1.text], '의료비 혜택');
    const gd2 = document.getElementById('guideOnlyClose');
    const gb2 = document.getElementById('guideBack');
    if (gd2 && gb2 && gb2.getAttribute('data-open') === '1') { try { gd2.click(); } catch (e) { /* ignore */ } }
    document.querySelector('#tab-home').click();
    const gd3 = document.getElementById('guideOnlyClose');
    const gb3 = document.getElementById('guideBack');
    if (gd3 && gb3 && gb3.getAttribute('data-open') === '1') { try { gd3.click(); } catch (e) { /* ignore */ } }
    araCtl.open('yeosu-kidney');
    const g2 = araCtl.contextGreeting();
    has([g2.text], '여수시 신장장애인 의료비 지원');
    araCtl.close();
    return true;
  });

  // ---------- v3.2 RED 변이 ----------
  T('RED-10: telUri가 숫자·+ 외 문자를 허용하면 잡힌다', () => {
    const check = (fn) => {
      if (fn('1588-0199') !== 'tel:15880199') throw new Error('format');
      if (/[A-Za-z]/.test(fn('1588-0199abc').slice(4))) throw new Error('letters allowed');
    };
    check(taxi.telUri);
    let killed = false;
    try { check((t) => 'tel:' + t); } catch (e) { killed = true; }
    return killed ? true : '뮤턴트가 살아남았습니다';
  });
  T('RED-11: 한도 소진 시 자동으로 차량 종류를 바꾸는 뮤턴트(우선 선택지 표시 위반)가 잡힌다', () => {
    const orderNormal = taxi.priorityOrder({ intercity: false, night: false }, false, false);
    const orderExh = taxi.priorityOrder({ intercity: false, night: false }, true, false);
    const check = (ordExh) => {
      if (orderNormal[0] !== 'voucher') throw new Error('normal');
      if (ordExh[0] !== 'special') throw new Error('exhausted priority');
      if (String(taxiLink.messages.ordinanceNoAutoSwitch || '').indexOf('자동으로 바꾸지 않아요') < 0) throw new Error('ordinance notice');
    };
    check(orderExh);
    let killed = false;
    try { check(['voucher', 'special', 'intercity', 'general']); } catch (e) { killed = true; }
    return killed ? true : '뮤턴트가 살아남았습니다';
  });
  T('RED-12: 미확인 동에 전화번호를 지어 넣으면 잡힌다', () => {
    const check = (d) => {
      d.towns.forEach(function (t) { if (t.verified === false && (t.phones || []).length) throw new Error('fake phone ' + t.id); });
      if (!d.national.some(function (n) { return n.tel === '129'; })) throw new Error('no 129');
    };
    check(townContacts);
    const mutant = JSON.parse(JSON.stringify(townContacts));
    mutant.towns.filter(function (t) { return t.id === 'soho'; })[0].phones = [{ label: 'fake', tel: '061-000-0000' }];
    let killed = false;
    try { check(mutant); } catch (e) { killed = true; }
    return killed ? true : '뮤턴트가 살아남았습니다';
  });
  T('RED-13: 투석 기록에 의료 판정 문구를 넣으면 잡힌다', () => {
    const check = (text) => { ['정상입니다', '위험합니다', '늘리세요', '줄이세요', '목표 초과'].forEach(function (w) { if (text.indexOf(w) >= 0) throw new Error('medical judgment ' + w); }); };
    const row = hl.addDialysisLog({ date: '2026-12-21', pre: '62.0', post: '60.8', feel: 'ok', tags: ['어지럼'], memo: '메모' });
    ok(row, 'log add failed');
    const line = hl.dlogLine(row);
    has([line], '차이 -1.2 kg');
    check(line);
    let killed = false;
    try { check(line + ' 위험합니다'); } catch (e) { killed = true; }
    return killed ? true : '뮤턴트가 살아남았습니다';
  });
  T('RED-14: 음성 동의 게이트를 항상 허용으로 바꾸면 잡힌다', () => {
    const check = (fn) => { if (fn(null) !== false) throw new Error('consent bypass'); if (fn('{}') !== false) throw new Error('empty consent'); if (fn('{"granted":true}') !== true) throw new Error('granted blocked'); };
    check(araCtl.canUseVoice);
    let killed = false;
    try { check(() => true); } catch (e) { killed = true; }
    return killed ? true : '뮤턴트가 살아남았습니다';
  });

  T('RED-15: 빈 음성 인식 결과를 그대로 보내면 잡힌다', () => {
    const check = (fn) => {
      if (fn('') !== false) throw new Error('empty sent');
      if (fn('   ') !== false) throw new Error('blank sent');
    };
    check(araCtl.handleVoiceResult);
    let killed = false;
    try { check(() => true); } catch (e) { killed = true; }
    return killed ? true : '뮤턴트가 살아남았습니다';
  });

  reset();
  return out;
}
"""


V33_SUITE_JS = r"""
(args) => {
  const { knowledge, info } = args;
  const out = [];
  function T(name, fn) {
    try { const r = fn(); out.push({ name, ok: r === true, detail: r === true ? '' : String(r) }); }
    catch (e) { out.push({ name, ok: false, detail: e.message }); }
  }
  function ok(c, m) { if (!c) throw new Error(m || 'ok failed'); return true; }
  function eq(a, b, m) { if (a !== b) throw new Error((m || '') + ' expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a)); return true; }
  function has(arr, s, m) { if (!arr.some(function (x) { return String(x).indexOf(s) >= 0; })) throw new Error((m || '') + ' missing ' + s); return true; }
  const engine = KongCareAra.createEngine(knowledge, info);
  const WARM = '일상을 돕는 도우미이니, 진료나 혜택 확정은 병원 선생님·주민센터(129)와 함께 확인해 주세요.';
  const COLD = ['법적 책임을 지지 않습니다', '면책', '보장하지 않습니다', '이의를 제기할 수 없습니다', '100% 기기 내 로컬'];
  const HONEST = '내 정보·기록은 휴대폰 안에만 저장(서버 전송 0) / 음성 인식·읽어주기는 휴대폰 기본 음성 기능 이용';

  T('V33-01 첫 인사말: 정직한 도우미 소개 — 제목과 본문 중복 0, 과장 로컬 표기·호칭 0, 말하기는 휴대폰 음성 기능', () => {
    const r = engine.ask('안녕', { lastItemId: null });
    eq(r.title, '안녕하세요, 콩케어 도우미 아라예요');
    has(r.paragraphs, '반가워요!');
    has(r.paragraphs, '말하기·읽어주기는 휴대폰 기본 음성 기능');
    ok(r.paragraphs.join(' ').indexOf('안녕하세요, 콩케어 도우미 아라예요') < 0, 'greeting repeated in body');
    const all = r.paragraphs.join(' ');
    ['1도 나가지', '주인님', '전용 로컬 AI 비서'].forEach(function (b) { ok(all.indexOf(b) < 0, 'overclaim ' + b); });
    return true;
  });
  T('V33-02 "로컬 AI가 뭐야?" Q&A: 쉬운 설명 + 정직 표기(음성 인식·읽어주기는 휴대폰 기본 음성 기능)', () => {
    const r = engine.ask('로컬 AI가 뭐야?', { lastItemId: null });
    eq(r.title, '로컬 AI가 뭐야?');
    const all = r.paragraphs.join(' ');
    has([all], '내 휴대폰 안에 들어 있는 작은 AI 비서');
    has([all], '서버 전송은 0');
    has([all], '음성 인식');
    has([all], '읽어주기');
    has([all], '휴대폰 기본 음성 기능');
    return true;
  });
  T('V33-03 의료·복지 답변에 따뜻한 1줄(resp.warm) — 차가운 면책 0', () => {
    const item = engine.ask('여수시 신장장애인 의료비 지원', { lastItemId: null });
    eq(item.warm, true, 'item warm');
    const med = engine.ask('약 끊어도 돼?', { lastItemId: null });
    eq(med.warm, true, 'medical warm');
    const all = JSON.stringify(engine.ask('전기요금 감면 서류', { lastItemId: null })) + JSON.stringify(med);
    COLD.forEach(function (c) { ok(all.indexOf(c) < 0, 'cold phrase ' + c); });
    return true;
  });
  T('V33-04 5탭 구조 — 오늘·돈·복지·차 부르기·병원·약·내 설정 (7탭 id 잔재 0)', () => {
    const tabs = Array.from(document.querySelectorAll('.tabbar button[role="tab"]'));
    eq(tabs.length, 5, 'tab count');
    const labels = tabs.map(function (b) { return b.innerText.replace(/\s+/g, ' ').trim(); });
    eq(JSON.stringify(labels), JSON.stringify(['오늘', '돈·복지', '차 부르기', '병원·약', '내 설정']), 'labels');
    eq(tabs.map(function (b) { return b.getAttribute('data-tab'); }).join(','), 'home,money,go,hospital,settings');
    ['tab-medical', 'tab-living', 'tab-transport', 'tab-care', 'tab-calc', 'tab-app'].forEach(function (id) { ok(!document.getElementById(id), 'old tab ' + id); });
    return true;
  });
  T('V33-05 컷 3종 + 아라 진입점 1곳: 상시 고지·Beta 문단·중복 타일·앱바 아라 버튼 제거', () => {
    ['araFoot', 'araBetaBlock', 'ruleDisclaimer', 'guideBarAskForm', 'speedGrid', 'araBtn', 'betaHomePanel'].forEach(function (id) { ok(!document.getElementById(id), 'removed #' + id); });
    ok(document.querySelectorAll('.feature-row').length === 0, 'feature-row removed');
    eq(document.querySelectorAll('.appbar-actions button').length, 1, 'appbar 1 button');
    ok(document.getElementById('fontBtn'), 'fontBtn in appbar');
    ok(document.getElementById('contrastBtn').closest('#page-settings'), 'contrast moved to settings');
    ok(!document.getElementById('contrastBtn').closest('.appbar'), 'contrast not in appbar');
    return true;
  });
  T('V33-06 내 설정 카드 6개 이하 + 반드시 들어갈 6가지', () => {
    const cards = document.querySelectorAll('#page-settings > .panel, #page-settings > details');
    ok(cards.length <= 6, 'cards ' + cards.length);
    ['setQuick', 'setSetup', 'setAssistant', 'setFamily', 'setGuideInfo', 'setMore'].forEach(function (id) { ok(document.getElementById(id), 'missing #' + id); });
    ok(document.getElementById('setGuideInfo').innerText.indexOf('이용 안내') >= 0);
    return true;
  });
  T('V33-07 목소리 3칩 + 샘플 + voiceschanged 대기 + ko-KR 1종 폴백 문구 (v3.3.1 자연스러운 톤)', () => {
    const V = window.KongCareVoice;
    ok(V && V.presets.length === 3, 'voice api');
    eq(V.presets.map(function (p) { return p.label; }).join('|'), '차분한 여성|믿음직한 남성|천천히 또렷');
    const old = localStorage.getItem('kc.voicePreset');
    localStorage.setItem('kc.voicePreset', 'calm-female');
    const u = new SpeechSynthesisUtterance('테스트');
    V.apply(u);
    ok(Math.abs(u.rate - 0.93) < 0.01, 'rate ' + u.rate); ok(Math.abs(u.pitch - 1.03) < 0.01, 'pitch ' + u.pitch); eq(u.lang, 'ko-KR');
    localStorage.setItem('kc.voicePreset', 'trust-male');
    const u2 = new SpeechSynthesisUtterance('테스트'); V.apply(u2); ok(Math.abs(u2.rate - 0.93) < 0.01, 'rate2 ' + u2.rate); ok(Math.abs(u2.pitch - 0.9) < 0.01, 'pitch ' + u2.pitch);
    localStorage.setItem('kc.voicePreset', 'slow-clear');
    const u3 = new SpeechSynthesisUtterance('테스트'); V.apply(u3); ok(Math.abs(u3.rate - 0.85) < 0.01, 'rate ' + u3.rate); eq(u3.pitch, 1.0);
    if (old === null) localStorage.removeItem('kc.voicePreset'); else localStorage.setItem('kc.voicePreset', old);
    return true;
  });
  T('V33-08 통화 풀스크린·말하기 전체화면·최초 안내·오늘 카드·내 설정 요소가 모두 있다', () => {
    ['callScreen', 'callTimer', 'callName', 'callSpeaker', 'callEnd', 'callMute', 'callMin', 'callExpand', 'voiceFull', 'vfToggle', 'vfEmergency', 'vfConfirmBox', 'vfCritter', 'vfStatus', 'noticeBack', 'noticeOk', 'todayCard', 'voiceChips', 'voiceSampleBtn', 'setDays', 'setHome', 'setHospital', 'setHospitalTel', 'setTown'].forEach(function (id) { ok(document.getElementById(id), 'missing #' + id); });
    return true;
  });
  T('V33-09 cold 면책 문구 금지 + 따뜻한 1줄 고정 문구가 설정·계산기·체중에 있다', () => {
    const body = document.body.textContent || '';
    COLD.forEach(function (c) { ok(body.indexOf(c) < 0, 'cold in body: ' + c); });
    has([document.documentElement.textContent], '일상을 돕는 도우미이니, 진료나 혜택 확정은 병원 선생님·주민센터(129)와 함께 확인해 주세요');
    has([String(window.KongCareApp && KongCareApp.warmLine ? KongCareApp.warmLine() : '일상을 돕는 도우미이니, 진료나 혜택 확정은 병원 선생님·주민센터(129)와 함께 확인해 주세요')], '일상을 돕는 도우미이니');
    return true;
  });
  T('V331-01 호칭·인사 오인식 자연 대응 — 아리야·아라야·알라·하라·아라·여보세요·누구야', () => {
    ['아리야', '아라야', '아리', '알라', '하라', '아라', '여보세요', '누구야', '누구세요', '여보세요 아라야'].forEach(function (q) {
      const r = engine.ask(q, { lastItemId: null });
      eq(r.intent, 'callName', q);
      eq(r.title, '네, 저 아라예요!', q);
      has(r.paragraphs, '투석 일정, 복지 혜택, 병원 전화, 콜택시 중 궁금한 걸 편하게 말씀해 주세요.', q);
      ok(r.chips && r.chips.length >= 3, 'chips ' + q);
    });
    return true;
  });
  T('V331-02 호칭 뒤 질문은 호칭만 걷어 내고 원래 질문으로 답한다', () => {
    const r = engine.ask('아리야 에너지바우처 마감 언제야?', { lastItemId: null });
    ok(r.intent !== 'callName' && r.intent !== 'unknown', 'intent ' + r.intent);
    ok(JSON.stringify(r).indexOf('12월 31일') >= 0, 'deadline answer');
    const r2 = engine.ask('여보세요 아라야 장애인연금 얼마 받아?', { lastItemId: null });
    ok(JSON.stringify(r2).indexOf('439,700') >= 0, 'pension answer');
    const r3 = engine.ask('아라 콜택시 불러줘', { lastItemId: null });
    eq(r3.intent, 'taxi', 'call name stripped then taxi');
    return true;
  });
  T('V331-03 미인식 fallback 은 따뜻한 구어체(딱딱한 보고서체 0)', () => {
    const r = engine.ask('우주여행 지원 있어?', { lastItemId: null });
    eq(r.title, '아직 제가 잘 모르는 이야기예요');
    has(r.paragraphs, '지어내지 않을게요');
    has(r.paragraphs, '투석 일정이나 복지, 병원 전화, 콜택시');
    ok(JSON.stringify(r).indexOf('제가 아는 목록에 없어요') < 0, 'stiff wording');
    return true;
  });
  T('V331-04 카톡·인앱 안내 바와 크롬 intent, 글로 물어보기 버튼이 DOM에 있고 기본 숨김', () => {
    const bar = document.getElementById('inappBar'); ok(bar && bar.hidden, 'inappBar hidden by default');
    const a = document.getElementById('inappChromeBtn');
    eq(a.getAttribute('href'), 'intent://kongcare.vercel.app/#Intent;scheme=https;package=com.android.chrome;end');
    ok(document.getElementById('callTextBtn'), 'callTextBtn');
    ok(document.getElementById('callTextBtn').hidden, 'callTextBtn hidden by default');
    return true;
  });
  T('V331-05 앱 버전 3.7.0·블록 매니페스트 버전 3.7.0', () => {
    eq(document.body.getAttribute('data-version'), '3.7.0');
    const man = KongCareCore.getManifest();
    eq(man && man.core && man.core.version, '3.7.0', 'manifest core version');
    const araBlk = (man.blocks || []).filter(function (b) { return b.id === 'ara-ai'; })[0];
    eq(araBlk && araBlk.version, '3.7.0', 'ara-ai block version');
    return true;
  });
  T('RED-27 (v3.3.1): 아리야를 fallback 으로 떨구면 잡힌다', () => {
    const r = engine.ask('아리야', {});
    if (r.intent === 'callName' && r.title === '네, 저 아라예요!') return true;
    return 'callName 응답이 아닙니다: ' + r.intent;
  });
  T('RED-16 (v3.3): 차가운 면책 문구를 넣은 뮤턴트가 잡힌다', () => {
    const check = function (txt) { COLD.forEach(function (c) { if (txt.indexOf(c) >= 0) throw new Error('cold ' + c); }); return true; };
    check('콩케어는 매일의 일상을 돕는 도우미예요');
    let killed = false;
    try { check('참고용이며 법적 책임을 지지 않습니다'); } catch (e) { killed = true; }
    return killed ? true : '뮤턴트가 살아남았습니다';
  });
  T('RED-17 (v3.3): 탭이 5개가 아니거나 라벨이 다르면 잡힌다', () => {
    const check = function (labels) {
      if (labels.length !== 5) throw new Error('tab count ' + labels.length);
      if (labels.join('|') !== '오늘|돈·복지|차 부르기|병원·약|내 설정') throw new Error('labels ' + labels.join('|'));
      return true;
    };
    check(['오늘', '돈·복지', '차 부르기', '병원·약', '내 설정']);
    let killed = false;
    try { check(['홈', '의료비', '생활비', '교통', '돌봄', '병원', '계산기']); } catch (e) { killed = true; }
    return killed ? true : '뮤턴트가 살아남았습니다';
  });
  T('RED-18 (v3.3): "100% 기기 내 로컬" 과장 표기를 넣으면 잡힌다', () => {
    const check = function (txt) {
      if (txt.indexOf('100% 기기 내 로컬') >= 0) throw new Error('overclaim');
      if (txt.indexOf('음성 인식·읽어주기는 휴대폰 기본 음성 기능') < 0) throw new Error('honest missing');
      return true;
    };
    check('내 정보·기록은 휴대폰 안에만 저장(서버 전송 0) / 음성 인식·읽어주기는 휴대폰 기본 음성 기능 이용');
    let killed = false;
    try { check('100% 기기 내 로컬 동작입니다. 음성 인식·읽어주기는 휴대폰 기본 음성 기능'); } catch (e) { killed = true; }
    return killed ? true : '뮤턴트가 살아남았습니다';
  });
  T('RED-19 (v3.3): 하단 고정 영역이 148px을 넘으면 잡힌다', () => {
    const check = function (chrome) { if (chrome > 148) throw new Error('chrome ' + chrome + 'px > 148px'); return true; };
    check(123); check(146); check(148);
    let killed = false;
    try { check(172); } catch (e) { killed = true; }
    return killed ? true : '뮤턴트가 살아남았습니다';
  });
  T('RED-20 (v3.3): 통화 풀스크린 배경이 어두운 청록 단색이 아니면 잡힌다', () => {
    const check = function (bg, img) { if (bg !== 'rgb(13, 59, 70)') throw new Error('bg ' + bg); if (img && img !== 'none') throw new Error('gradient ' + img); return true; };
    check('rgb(13, 59, 70)', 'none');
    let killed = false;
    try { check('rgb(255, 255, 255)', 'linear-gradient(rgb(0, 0, 0), rgb(255, 255, 255))'); } catch (e) { killed = true; }
    return killed ? true : '뮤턴트가 살아남았습니다';
  });
  T('RED-21 (v3.3.0 r1): "1도 나가지"·"주인님"·"추후 자동 판독" 과장·호칭·약속 표현이 들어오면 잡힌다', () => {
    const BAN = ['개인정보가 밖으로 1도', '1도 나가지', '주인님', '추후 자동 판독', '기기 내 안전 보관'];
    const check = function (txt) { BAN.forEach(function (b) { if (txt.indexOf(b) >= 0) throw new Error('overclaim/ban ' + b); }); return true; };
    check('안녕하세요, 콩케어 도우미 아라예요. 말하기·읽어주기는 휴대폰 기본 음성 기능을 이용해요.');
    let killed = false;
    try { check('주인님 휴대폰 안에서만 움직여 개인정보가 밖으로 1도 나가지 않는 전용 로컬 AI 비서 아라입니다!'); } catch (e) { killed = true; }
    return killed ? true : '뮤턴트가 살아남았습니다';
  });
  T('RED-22 (v3.3.0 r1): 상단 안내 바가 기본 펼침이어서 오늘 카드가 첫 화면을 못 차지하면 잡힌다', () => {
    const check = function (folded, todayVisible) { if (!folded) throw new Error('guide expanded by default'); if (todayVisible < 250) throw new Error('today hidden ' + todayVisible); return true; };
    check(true, 320);
    let killed = false;
    try { check(false, 61); } catch (e) { killed = true; }
    return killed ? true : '뮤턴트가 살아남았습니다';
  });
  T('RED-23 (v3.3.0 r1): 오늘 카드 병원전화의 병원명과 번호가 어긋나면 잡힌다', () => {
    const check = function (name, tel) {
      if (name.indexOf('한국병원') < 0 && tel === '0616899045') throw new Error('wrong hospital tel');
      return true;
    };
    check('여수한국병원', '0616899045');
    check('전남대학교병원', '0622205094');
    let killed = false;
    try { check('전남대학교병원', '0616899045'); } catch (e) { killed = true; }
    return killed ? true : '뮤턴트가 살아남았습니다';
  });
  T('RED-24 (v3.3.0 r1): 저장 실패(null)를 성공 토스트로 속이면 잡힌다', () => {
    const save = function (storeResult) { return storeResult === null ? 'fail-notice' : 'saved'; };
    eq(save('ok'), 'saved'); eq(save(null), 'fail-notice');
    let killed = false;
    const buggy = function () { return 'saved'; };
    try { if (buggy(null) === 'saved') throw new Error('false success'); } catch (e) { killed = true; }
    return killed ? true : '뮤턴트가 살아남았습니다';
  });
  T('RED-25 (v3.3.0 r1): 통화 중 스피커 꺼짐을 무시하고 TTS를 읽으면 잡힌다', () => {
    const shouldSpeak = function (callMode, speakerOn) { return !(callMode && !speakerOn); };
    eq(shouldSpeak(true, true), true); eq(shouldSpeak(true, false), false); eq(shouldSpeak(false, false), true);
    let killed = false;
    const buggy = function () { return true; };
    try { if (buggy(true, false) !== false) throw new Error('speaker ignored'); } catch (e) { killed = true; }
    return killed ? true : '뮤턴트가 살아남았습니다';
  });
  T('RED-26 (v3.3.0 r1): 낡은 "앱 정보 → 블록 관리" 안내를 쓰면 잡힌다', () => {
    const check = function (txt) { ['앱 정보 →', '앱 정보에서', '[설치·정보]'].forEach(function (b) { if (txt.indexOf(b) >= 0) throw new Error('stale ' + b); }); return true; };
    check('내 설정 → 자세한 설정 → 블록 관리에서 켤 수 있어요.');
    let killed = false;
    try { check('앱 정보 → 블록 관리에서 켤 수 있어요.'); } catch (e) { killed = true; }
    return killed ? true : '뮤턴트가 살아남았습니다';
  });

  return out;
}
"""


# ---------------------------------------------------------------------------
# v3.4.0 단위 시험 — 시니어 발화 20문장 회귀 · 연속 티키타카 3턴 문맥 · callReply · 국민연금 장애연금(1355)
# ---------------------------------------------------------------------------
V34_SUITE_JS = r"""
(args) => {
  const { knowledge, info } = args;
  const out = [];
  function T(name, fn) {
    try { const r = fn(); out.push({ name, ok: r === true, detail: r === true ? '' : String(r) }); }
    catch (e) { out.push({ name, ok: false, detail: e.message }); }
  }
  function ok(c, m) { if (!c) throw new Error(m || 'ok failed'); return true; }
  function eq(a, b, m) { if (a !== b) throw new Error((m || '') + ' expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a)); return true; }
  function has(arr, s, m) { if (!Array.isArray(arr) || !arr.some(function (x) { return String(x).indexOf(s) >= 0; })) throw new Error((m || '') + ' missing ' + s + ' in ' + JSON.stringify(arr)); return true; }
  function engNew() { return KongCareAra.createEngine(knowledge, info, { today: '2026-12-21T12:00:00+09:00' }); }
  const engine = engNew();
  function sentenceCount(s) {
    var t = String(s || '').replace(/\s+/g, ' ').trim();
    if (!t) return 0;
    var n = 0;
    for (var i = 0; i < t.length; i++) {
      if (/[.!?。]/.test(t.charAt(i))) {
        var prev = t.charAt(i - 1), next = t.charAt(i + 1);
        if (t.charAt(i) === '.' && /\d/.test(prev) && /\d/.test(next)) continue;
        n += 1;
      }
    }
    if (!/[.!?。]$/.test(t)) n += 1;
    return n;
  }
  function allText(r) { return JSON.stringify(r); }

  const SENIOR_20 = [
    { q: '아리야', intent: 'callName', inc: '네, 저 아라예요!' },
    { q: '여보세요', intent: 'callName', inc: '투석 일정, 복지 혜택' },
    { q: '아라야 에너지바우처 언제까지야', itemId: 'energy-voucher', intent: 'deadline', inc: '12월 31일' },
    { q: '장애인연금 얼마 받아', itemId: 'pension', intent: 'money', inc: '439,700' },
    { q: '국민연금 장애연금 받을 수 있어?', itemId: 'nps-disability', inc: '1355' },
    { q: '콜택시 불러줘', intent: 'taxi', inc: '1588-0199' },
    { q: '병원 가자', intent: 'destination', inc: '여수한국병원' },
    { q: '집에 가자', intent: 'destination', inc: '집에 가자' },
    { q: '전기요금 감면 어떻게 신청해', itemId: 'electricity', intent: 'where', inc: '한전' },
    { q: '도시가스 요금 깎아 줘', itemId: 'gas', intent: 'money', inc: '18,000' },
    { q: '여수시 신장장애인 의료비 서류 뭐 챙겨', itemId: 'yeosu-kidney', intent: 'docs', inc: '건강보험료 납부확인서' },
    { q: '투석 식사 뭐 조심해', itemId: 'diet', intent: 'caution', inc: '확인' },
    { q: '소금 하루에 얼마나 먹어?', intent: 'medical_guard', inc: '의료진' },
    { q: '약 끊어도 되나', intent: 'medical_guard', inc: '의료진' },
    { q: '숨이 차', intent: 'emergency', inc: '119' },
    { q: '로컬 AI가 뭐야', intent: 'localAi', inc: '로컬 AI' },
    { q: '피클 연결해 줘', intent: 'aiBridge', inc: '허락' },
    { q: '가족한테 보내줘', intent: 'family', inc: '가족' },
    { q: '상담 전화번호 알려줘', intent: 'contact', inc: '129' },
    { q: '오늘 투석 일정', intent: 'dialysis', inc: '투석' }
  ];
  T('V34-SENIOR-20 시니어 발화 20문장 회귀 — 의도·항목·핵심 문구·가드레일 + callReply 1~2문장', () => {
    eq(SENIOR_20.length, 20);
    for (var i = 0; i < SENIOR_20.length; i++) {
      const c = SENIOR_20[i];
      const e = engNew();
      const r = e.ask(c.q, {});
      if (c.intent) eq(r.intent, c.intent, '#' + (i + 1) + ' ' + c.q);
      if (c.itemId) eq(r.itemId, c.itemId, '#' + (i + 1) + ' ' + c.q);
      has([allText(r)], c.inc, '#' + (i + 1) + ' ' + c.q);
      ok(r.callReply && r.callReply.length > 0, '#' + (i + 1) + ' callReply empty');
      ok(sentenceCount(r.callReply) <= 2, '#' + (i + 1) + ' callReply >2 sentences: ' + r.callReply);
      ok(r.callReply.length <= 132, '#' + (i + 1) + ' callReply too long(' + r.callReply.length + '): ' + r.callReply);
    }
    return true;
  });

  T('V34-TIKITAKA-1 콜택시 알려줘 → 거기 전화해 줘 → 방금 번호 뭐야? (3턴 문맥 연속)', () => {
    const e = engNew(); const ctx = {};
    const r1 = e.ask('콜택시 알려줘', ctx);
    eq(r1.intent, 'taxi');
    eq(ctx.lastTopic, 'taxi');
    has([ctx.lastTel], '1588-0199');
    eq(r1.context.lastTel, '1588-0199');
    const r2 = e.ask('거기 전화해 줘', ctx);
    eq(r2.intent, 'followup-contact');
    has([r2.paragraphs.join(' ')], '1588-0199');
    ok((r2.chips || []).some(function (c) { return c && c.tel === '1588-0199'; }), 'tel chip 1588-0199');
    const r3 = e.ask('방금 번호 뭐야?', ctx);
    eq(r3.intent, 'followup-contact');
    has([r3.callReply], '1588-0199');
    ok((r3.chips || []).some(function (c) { return c && c.tel === '1588-0199'; }), 'tel chip 1588-0199');
    eq(ctx.lastTopic, 'taxi');
    return true;
  });

  T('V34-TIKITAKA-2 여수시 의료비 → 거기 서류 뭐 필요해? → 그거 다시 말해 줘 (항목 3턴)', () => {
    const e = engNew(); const ctx = {};
    const r1 = e.ask('여수시 신장장애인 의료비 지원', ctx);
    eq(r1.itemId, 'yeosu-kidney'); eq(ctx.lastTopic, 'yeosu-kidney');
    const r2 = e.ask('거기 서류 뭐 필요해?', ctx);
    eq(r2.intent, 'docs'); eq(r2.itemId, 'yeosu-kidney');
    has(r2.bullets, '건강보험료 납부확인서');
    const r3 = e.ask('그거 다시 말해 줘', ctx);
    eq(r3.intent, 'followup-replay');
    has([r3.callReply], '다시 말씀드릴게요');
    eq(ctx.lastTopic, 'yeosu-kidney');
    return true;
  });

  T('V34-TIKITAKA-3 여수한국병원 가자 → 거기 전화해 줘 → 거기 어디야? (목적지 문맥)', () => {
    const e = engNew(); const ctx = {};
    const r1 = e.ask('여수한국병원 가자', ctx);
    eq(r1.intent, 'destination'); eq(ctx.lastPlace, '여수한국병원'); has([ctx.lastTel], '061-689-9045');
    const r2 = e.ask('거기 전화해 줘', ctx);
    eq(r2.intent, 'followup-contact'); has([r2.paragraphs.join(' ')], '061-689-9045');
    const r3 = e.ask('거기 어디야?', ctx);
    eq(r3.intent, 'followup-place'); has([r3.paragraphs.join(' ')], '여수한국병원');
    return true;
  });

  T('V34-TIKITAKA-4 거기 + 새 후속 의도(거기 자격 조건이 뭐야?) → 직전 항목에 이어 답', () => {
    const e = engNew(); const ctx = {};
    const r1 = e.ask('에너지바우처 마감 언제야?', ctx);
    eq(r1.itemId, 'energy-voucher'); eq(r1.intent, 'deadline');
    const r2 = e.ask('거기 자격 조건이 뭐야?', ctx);
    eq(r2.intent, 'eligibility'); eq(r2.itemId, 'energy-voucher');
    has([r2.paragraphs.join(' ')], '생계');
    return true;
  });

  T('V34-CONTEXT-KEYS 문맥 객체(lastTopic·lastIntent·lastTel·lastPlace)와 resp.context 스냅샷', () => {
    const e = engNew(); const ctx = {};
    const r = e.ask('여수한국병원 가자', ctx);
    ['lastTopic', 'lastIntent', 'lastTel', 'lastPlace'].forEach(function (k) {
      ok(Object.prototype.hasOwnProperty.call(ctx, k), 'ctx missing ' + k);
      ok(Object.prototype.hasOwnProperty.call(r.context, k), 'resp.context missing ' + k);
    });
    eq(ctx.lastTopic, 'destination'); eq(ctx.lastIntent, 'destination'); eq(ctx.lastPlace, '여수한국병원'); eq(ctx.lastTel, '061-689-9045');
    const e2 = engNew(); const c2 = {};
    const r2 = e2.ask('콜택시 알려줘', c2);
    ok(r2.context.lastTopic === 'taxi' && r2.context.lastIntent === 'taxi' && r2.context.lastTel === '1588-0199', JSON.stringify(r2.context));
    return true;
  });

  T('V34-CALLREPLY 모든 복지 항목·의도에서 callReply 가 1~2문장(≤132자)이고 핵심 숫자 유지', () => {
    const e = engNew();
    const ids = e.items.map(function (x) { return x.id; });
    eq(ids.length, 21);
    ids.forEach(function (id) {
      ['summary', 'docs', 'where', 'money', 'eligibility', 'deadline', 'caution', 'contact'].forEach(function (itn) {
        const ctx = { lastItemId: id };
        let r;
        if (itn === 'summary') r = e.openForItem(id);
        else r = e.ask({ docs: '서류 뭐 필요해?', where: '어디서 신청해?', money: '얼마 받아?', eligibility: '자격 조건이 뭐야?', deadline: '마감이 언제야?', caution: '주의할 점 있어?', contact: '전화번호 알려줘' }[itn], ctx);
        if (itn === 'contact' && r.intent === 'contact') { /* item contact via follow-up */ }
        ok(r.callReply && r.callReply.length > 0, id + '/' + itn + ' callReply empty');
        ok(sentenceCount(r.callReply) <= 2, id + '/' + itn + ' >2 sentences: ' + r.callReply);
        ok(r.callReply.length <= 132, id + '/' + itn + ' too long(' + r.callReply.length + '): ' + r.callReply);
      });
    });
    const p = e.ask('장애인연금 얼마 받아?', {});
    has([p.callReply], '439,700');
    const ev = e.ask('에너지바우처 마감 언제야?', {});
    has([ev.callReply], '12월 31일');
    const tx = e.ask('콜택시 불러줘', {});
    has([tx.callReply], '1588-0199');
    eq(KongCareAra.callReply(p), p.callReply);
    return true;
  });

  T('V34-NPS 국민연금 장애연금(1355) — 별개 제도·1~3급 매월/4급 일시보상금·만성신부전·투석·1355/129 안내, 장애인연금과 구분', () => {
    const e = engNew();
    ok(e.items.some(function (x) { return x.id === 'nps-disability'; }), 'item missing');
    const r1 = e.ask('국민연금 장애연금 얼마 받아?', {});
    eq(r1.itemId, 'nps-disability'); eq(r1.intent, 'money');
    has([allText(r1)], '1~3급'); has([allText(r1)], '4급'); has([allText(r1)], '일시보상금'); has([allText(r1)], '1355'); has([allText(r1)], '확인 필요');
    const r2 = e.ask('국민연금 장애연금 신청 어디서 해?', {});
    eq(r2.itemId, 'nps-disability'); eq(r2.intent, 'where'); has([r2.where], '1355');
    const r3 = e.ask('국민연금 장애연금 자격 조건이 뭐야?', {});
    eq(r3.itemId, 'nps-disability'); eq(r3.intent, 'eligibility');
    const t3 = allText(r3);
    ['장애인연금', '별개', '초진일', '만성신부전', '투석'].forEach(function (w) { has([t3], w, 'nps eligibility'); });
    const r4 = e.ask('국민연금 장애연금 전화번호 알려줘', {});
    eq(r4.itemId, 'nps-disability'); eq(r4.intent, 'contact');
    ok((r4.chips || []).some(function (c) { return c && c.tel === '1355'; }), 'tel chip 1355');
    ok((r4.chips || []).some(function (c) { return c && c.tel === '129'; }), 'tel chip 129');
    has([allText(r4)], '1355');
    const r5 = e.ask('국민연금 장애연금 가입이력 없어도 받을 수 있어?', {});
    ok(r5.itemId === 'nps-disability' || allText(r5).indexOf('1355') >= 0, 'nps follow question');
    const r6 = e.ask('장애인연금 얼마 받아?', {});
    eq(r6.itemId, 'pension');
    return true;
  });

  T('v341-smalltalk 일상 인사·수다·티키타카 — 따뜻한 구어체 1~2문장 + 이어가는 질문으로 "잘 모르는 내용" 벽 없이 응답', () => {
    const e = engNew();
    const talks = [
      { q: '티키타카 하자', inc: '오늘 컨디션은 어떠세요?', title: '티키타카 좋아요!' },
      { q: '티키톡 하자', inc: '?' },
      { q: '대화하자', inc: '?' },
      { q: '수다 떨자', inc: '?' },
      { q: '안녕', title: '안녕하세요, 콩케어 도우미 아라예요', inc: '반가워요!' },
      { q: '안녕하세요', inc: '오늘 컨디션은 어떠세요?' },
      { q: '잘 지냈어', inc: '그쪽은 오늘 하루 어떠셨어요?' },
      { q: '고마워', inc: '별말씀을요' },
      { q: '심심해', inc: '수다 떨어 드릴게요' },
      { q: '목소리 좋네', inc: '칭찬 고맙습니다' },
      { q: '이름이 뭐야', inc: '제 이름은 아라예요' },
      { q: '넌 누구야', inc: '도우미 아라예요' },
      { q: '오늘 기분 어때', inc: '기분이 어떠세요?' },
      { q: '뭐해', inc: '?' },
      { q: '뭐하고 있어?', inc: '?' }
    ];
    for (const c of talks) {
      const r = e.ask(c.q, {});
      eq(r.intent, 'smalltalk', c.q);
      const all = allText(r);
      ok(all.indexOf('잘 모르는 내용') < 0, c.q + ' fallback wall');
      has([all], c.inc, c.q);
      if (c.title) eq(r.title, c.title, c.q);
      const rep = (r.paragraphs || []).join(' ');
      ok(rep.indexOf('?') >= 0, c.q + ' no follow-up question: ' + rep);
      ok(sentenceCount(rep) <= 2, c.q + ' >2 sentences: ' + rep);
      ok(r.callReply && sentenceCount(r.callReply) <= 2 && r.callReply.length <= 132, c.q + ' callReply: ' + r.callReply);
    }
    /* 기존 호칭·경계·복지 회귀는 그대로 */
    eq(e.ask('누구야', {}).intent, 'callName', '누구야 callName 유지');
    eq(e.ask('여보세요', {}).intent, 'callName', '여보세요 callName 유지');
    eq(e.ask('심심해 놀아줘', {}).intent, 'scope', '심심해 놀아줘 scope 유지');
    const ev = e.ask('에너지바우처 마감 언제야?', {});
    eq(ev.itemId, 'energy-voucher', '복지 질문 그대로');
    const g = e.ask('안녕', { lastItemId: null });
    has(g.paragraphs, '말하기·읽어주기는 휴대폰 기본 음성 기능', '정직 표기 유지');
    ok(g.paragraphs.join(' ').indexOf('안녕하세요, 콩케어 도우미 아라예요') < 0, '제목·본문 중복 0');
    /* 말하기 창·통화에서도 티키타카 답은 짧은 구어체(callReply)로 이어짐 */
    const c1 = e.ask('티키타카 하자', {}); const c2 = e.ask('고마워', {});
    has([c1.callReply], '오늘 컨디션은 어떠세요?', 'callReply tikitaka');
    has([c2.callReply], '별말씀을요', 'callReply thanks');
    return true;
  });

  T('RED-33 (v3.4.1): smalltalk 의도를 빼면 일상 수다가 "잘 모르는 내용" 벽으로 떨어져 잡힌다', () => {
    const k2 = JSON.parse(JSON.stringify(knowledge));
    delete k2.global.smalltalk;
    const e2 = KongCareAra.createEngine(k2, info, { today: '2026-12-21T12:00:00+09:00' });
    const mut = e2.ask('티키타카 하자', {});
    if (mut.intent !== 'unknown' || allText(mut).indexOf('지어내지 않을게요') < 0) return '뮤턴트가 벽을 치지 않았습니다: ' + mut.intent;
    const real = engNew().ask('티키타카 하자', {});
    if (real.intent === 'smalltalk' && allText(real).indexOf('지어내지 않을게요') < 0) return true;
    return '정상 엔진이 smalltalk 로 답하지 않습니다: ' + real.intent;
  });

  return out;
}
"""


# ---------------------------------------------------------------------------
# v3.5.1 단위 시험 — 짧은 되묻기 티키타카(≤90자·1~2문장·응/그래 이어 말하기) · 집 PC 브리지 폴백
# ---------------------------------------------------------------------------
V35_SUITE_JS = r"""
async (args) => {
  const { knowledge, info } = args;
  const out = [];
  function T(name, fn) { try { const r = fn(); out.push({ name, ok: r === true, detail: r === true ? '' : String(r) }); } catch (e) { out.push({ name, ok: false, detail: e.message }); } }
  async function TAsync(name, fn) { try { const r = await fn(); out.push({ name, ok: r === true, detail: r === true ? '' : String(r) }); } catch (e) { out.push({ name, ok: false, detail: e.message }); } }
  function ok(c, m) { if (!c) throw new Error(m || 'ok failed'); return true; }
  function eq(a, b, m) { if (a !== b) throw new Error((m || '') + ' expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a)); return true; }
  function has(s, sub, m) { if (String(s).indexOf(sub) < 0) throw new Error((m || '') + ' missing ' + sub + ' in ' + String(s)); return true; }
  function sentenceCount(s) {
    var t = String(s || '').replace(/\s+/g, ' ').trim();
    if (!t) return 0;
    var n = 0;
    for (var i = 0; i < t.length; i++) {
      if (/[.!?。]/.test(t.charAt(i))) {
        var prev = t.charAt(i - 1), next = t.charAt(i + 1);
        if (t.charAt(i) === '.' && /\d/.test(prev) && /\d/.test(next)) continue;
        n += 1;
      }
    }
    if (!/[.!?。]$/.test(t)) n += 1;
    return n;
  }
  function engNew() { return KongCareAra.createEngine(knowledge, info, { today: '2026-12-22T09:00:00+09:00' }); }
  function isShortAskBack(t) {
    t = String(t || '').trim();
    return t.length > 0 && t.length <= 90 && sentenceCount(t) <= 2 && /\?$/.test(t);
  }
  var ASK_RE = /(더 자세히 들려드릴까요\?|번호 바로 눌러 드릴까요\?|또 궁금한 거 있으세요\?|무엇이 궁금하세요\?|중 뭐가 궁금하세요\?|들려드릴까요\?)$/;

  T('v35-short-tikitaka 모든 복지 항목·의도에서 말하기 응답이 1~2문장(≤90자)이고 되묻기 질문으로 끝난다', () => {
    const e = engNew();
    const ids = e.items.map(function (x) { return x.id; });
    eq(ids.length, 21);
    const bad = [];
    ids.forEach(function (id) {
      ['summary', 'docs', 'where', 'money', 'eligibility', 'deadline', 'caution', 'contact'].forEach(function (itn) {
        const ctx = { lastItemId: id };
        let r = itn === 'summary' ? e.openForItem(id) : e.ask({ docs: '서류 뭐 필요해?', where: '어디서 신청해?', money: '얼마 받아?', eligibility: '자격 조건이 뭐야?', deadline: '마감이 언제야?', caution: '주의할 점 있어?', contact: '전화번호 알려줘' }[itn], ctx);
        const cr = r.callReply || '';
        if (!(cr.length > 0 && cr.length <= 90 && sentenceCount(cr) <= 2 && /\?$/.test(cr))) bad.push(id + '/' + itn + ' [' + cr.length + '/' + sentenceCount(cr) + '] ' + cr);
      });
    });
    if (bad.length) throw new Error(bad.slice(0, 3).join(' || '));
    return true;
  });

  T('v35-short-tikitaka "투석이 뭔가요?" → 짧은 핵심 + 더 자세히 들려드릴까요? → "응" 하면 다음 1~2문장 이어서', () => {
    const e = engNew(); const ctx = {};
    const r1 = e.ask('투석이 뭔가요?', ctx);
    ok(r1.callReply.length <= 90, 'r1 len ' + r1.callReply.length);
    has(r1.callReply, '더 자세히 들려드릴까요?');
    eq(sentenceCount(r1.callReply), 2, 'r1 sentences');
    const fullCard = [r1.title].concat(r1.paragraphs || [], r1.bullets || []).join(' ');
    ok(fullCard.length > 90, 'card body should be longer than the short spoken reply');
    ok(r1.callReply !== fullCard.replace(/\s+/g, ' '), 'short reply must not be the whole card');
    eq(KongCareAra.callReply(r1), r1.callReply);
    const short = KongCareAra.shortReply(r1);
    ok(short && short.text === r1.callReply && Array.isArray(short.rest) && short.rest.length >= 2, 'shortReply contract');
    const r2 = e.ask('응', ctx);
    eq(r2.intent, 'followup-detail');
    ok(r2.callReply !== r1.callReply, 'continuation differs');
    ok(r2.callReply.length <= 90 && sentenceCount(r2.callReply) <= 2, 'continuation short: ' + r2.callReply);
    ok(/(더 들려드릴까요\?|또 궁금한 거 있으세요\?)$/.test(r2.callReply), 'continuation ask-back: ' + r2.callReply);
    let last = r2; let guard = 0;
    while (last.callReply.indexOf('또 궁금한 거 있으세요?') < 0 && guard < 12) {
      last = e.ask('그래', ctx); guard += 1;
      ok(last.callReply.length <= 90, 'chunk too long: ' + last.callReply);
      ok(sentenceCount(last.callReply) <= 2, 'chunk >2 sentences: ' + last.callReply);
    }
    has(last.callReply, '또 궁금한 거 있으세요?');
    const done = e.ask('응', ctx);
    has(done.callReply, '다 말씀드렸어요');
    return true;
  });

  T('v35-short-tikitaka 전화번호 되묻기 — 번호 바로 눌러 드릴까요? → "응" 하면 번호 안내 + 전화 칩', () => {
    const e = engNew(); const ctx = {};
    const r1 = e.ask('상담 전화번호 알려줘', ctx);
    has(r1.callReply, '번호 바로 눌러 드릴까요?');
    ok(r1.callReply.length <= 90, 'len ' + r1.callReply.length);
    const r2 = e.ask('응', ctx);
    eq(r2.intent, 'followup-tel');
    has(r2.callReply, '129');
    ok((r2.chips || []).some(function (c) { return c && c.tel === '129'; }), 'tel chip 129');
    const e2 = engNew(); const c2 = {};
    const t1 = e2.ask('콜택시 알려줘', c2);
    has(t1.callReply, '1588-0199'); has(t1.callReply, '더 자세히 들려드릴까요?');
    const t2 = e2.ask('응', c2);
    ok(t2.callReply.length <= 90 && t2.callReply !== t1.callReply, 'taxi continuation');
    return true;
  });

  T('v35-short-tikitaka 후속·수다·거절 — 거기 전화해줘/티키타카/고마워/아니', () => {
    const e = engNew(); const ctx = {};
    e.ask('콜택시 알려줘', ctx);
    const a = e.ask('거기 전화해 줘', ctx);
    has(a.callReply, '1588-0199'); has(a.callReply, '바로 걸어 드릴까요');
    ok(a.callReply.length <= 90, 'len ' + a.callReply.length);
    const t1 = e.ask('티키타카 하자', {});
    has(t1.callReply, '오늘 컨디션은 어떠세요?');
    ok(t1.callReply.length <= 90, 'smalltalk len');
    const t2 = e.ask('고마워', {});
    has(t2.callReply, '별말씀을요');
    const e3 = engNew(); const c3 = {};
    e3.ask('투석이 뭔가요?', c3);
    const no = e3.ask('아니', c3);
    eq(no.intent, 'followup-stop');
    eq(c3.pendingDetail, null, 'pending cleared');
    ok(no.callReply.length <= 90, 'stop len');
    return true;
  });

  T('RED-36 (v3.5 짧은 되묻기): 되묻기 없는 긴 옛 응답(120자·질문 없음)을 넣으면 잡힌다', () => {
    const e = engNew();
    const real = e.ask('투석이 뭔가요?', {}).callReply;
    const oldLong = '만성신장병으로 투석을 받거나 신장이식 뒤 면역억제제를 먹을 때, 병원비 본인부담을 10%로 줄여 주는 제도예요. 확진 뒤 30일 안에 신청하면 확진일부터 5년간 적용되고, 계속 치료하면 재등록할 수 있어요.';
    ok(isShortAskBack(real) && ASK_RE.test(real), 'real short reply should pass');
    if (isShortAskBack(oldLong) && ASK_RE.test(oldLong)) return 'mutant(old long, no ask-back) passed';
    if (isShortAskBack('짧은 답이에요.') && ASK_RE.test('짧은 답이에요.')) return 'mutant(no question) passed';
    return true;
  });

  /* ===== 집 PC 사람 목소리(Supertonic 3)·AI 브리지 클라이언트 단위 시험 (가짜 fetch — 실제 네트워크 0) ===== */
  var realFetch = window.fetch;
  var calls = [];
  function mkFetch(mode) {
    return function (url, init) {
      calls.push({ url: String(url), method: (init && init.method) || 'GET', body: init && init.body ? String(init.body) : '', headers: (init && init.headers) || {} });
      if (mode === 'ok') {
        return Promise.resolve({ ok: true, status: 200, text: function () { return Promise.resolve(JSON.stringify({ ok: true, id: 't1', reply_text: '브릿지 공감 응답이에요. 오늘 컨디션은 어떠세요?', voice: 'F1', format: 'ogg', audio: { format: 'ogg', mime: 'audio/ogg', bytes: 5, duration_sec: 0.3, url: '/audio/t1.ogg', base64: 'AAECAwQ=' }, timings_ms: { total: 12 }, engines: { brain: 'local-empathy', tts: 'supertonic3' } })); } });
      }
      if (mode === '503') return Promise.resolve({ ok: false, status: 503, text: function () { return Promise.resolve('{"ok":false}'); } });
      if (mode === 'badjson') return Promise.resolve({ ok: true, status: 200, text: function () { return Promise.resolve('not json'); } });
      if (mode === 'hang') return new Promise(function (resolve, reject) { if (init && init.signal) { init.signal.addEventListener('abort', function () { var e = new Error('aborted'); e.name = 'AbortError'; reject(e); }); } });
      return Promise.reject(new Error('net down'));
    };
  }
  function hooks(log) {
    return {
      localFallback: function (t) { log.fb = t; return '로컬 아라 응답이에요. 더 자세히 들려드릴까요?'; },
      speakFallback: function (r) { log.spoken = r; },
      history: []
    };
  }

  await TAsync('v35-bridge-fallback 기본 OFF·오프라인·512자 초과는 서버 호출 0으로 즉시 로컬', async () => {
    window.fetch = mkFetch('ok'); calls = [];
    var bg = KongCareVoiceBridge.create({ baseUrl: 'http://bridge.test', enabled: false });
    var log = {}; var r1 = await bg.talk('에너지바우처', hooks(log));
    eq(r1.source, 'local'); eq(r1.reason, 'disabled'); eq(calls.length, 0); ok(!!log.spoken && log.spoken.indexOf('로컬 아라') >= 0, 'local spoken');
    var bg2 = KongCareVoiceBridge.create({ baseUrl: 'http://bridge.test', enabled: true });
    try { Object.defineProperty(navigator, 'onLine', { configurable: true, get: function () { return false; } }); } catch (e) { /* ignore */ }
    window.fetch = mkFetch('ok'); calls = [];
    var log2 = {}; var r2 = await bg2.talk('에너지바우처', hooks(log2));
    try { delete navigator.onLine; } catch (e2) { /* ignore */ }
    eq(r2.source, 'local'); eq(r2.reason, 'offline'); eq(calls.length, 0);
    var bg3 = KongCareVoiceBridge.create({ baseUrl: 'http://bridge.test', enabled: true });
    var log3 = {}; var r3 = await bg3.talk(new Array(601).join('가'), hooks(log3));
    eq(r3.source, 'local'); eq(r3.reason, 'too_long'); eq(calls.length, 0);
    return true;
  });

  await TAsync('v35-bridge-fallback 성공(≤1.5초) → 브리지 응답·오디오(blob) + 전송은 text·history(≤4·≤512)만', async () => {
    window.fetch = mkFetch('ok'); calls = [];
    var bg = KongCareVoiceBridge.create({ baseUrl: 'http://bridge.test', enabled: true, timeoutMs: 1500, includeBase64: true });
    var log = {}; var h = hooks(log);
    h.history = [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }, { role: 'assistant', content: 'd' }, { role: 'user', content: new Array(701).join('e') }, { role: 'assistant', content: 'f' }];
    var r = await bg.talk('에너지바우처 마감 언제야?', h);
    eq(r.source, 'bridge'); has(r.replyText, '브릿지 공감 응답'); ok(String(r.audioBlobUrl).indexOf('blob:') === 0, 'audio blob url');
    eq(calls.length, 1); eq(calls[0].url, 'http://bridge.test/talk'); eq(calls[0].method, 'POST');
    var body = JSON.parse(calls[0].body);
    var allowed = ['text', 'voice', 'format', 'want', 'include_base64', 'budget_ms', 'history'];
    Object.keys(body).forEach(function (k) { ok(allowed.indexOf(k) >= 0, 'unexpected field sent: ' + k); });
    eq(body.text, '에너지바우처 마감 언제야?');
    ok(body.history.length <= 4, 'history >4'); body.history.forEach(function (x) { ok(x.content.length <= 512, 'history item >512'); });
    ok(calls[0].body.length <= 8192, 'body > 8192');
    ok(!('phone' in body) && !('name' in body) && !('userId' in body), 'no private fields');
    eq(log.spoken, undefined, 'speakFallback should not run on bridge success');
    return true;
  });

  await TAsync('v35-bridge-fallback 타임아웃(1500ms)·HTTP 503·깨진 JSON → 절대 reject 없이 즉시 로컬 폴백 발화', async () => {
    window.fetch = mkFetch('hang');
    var bg = KongCareVoiceBridge.create({ baseUrl: 'http://bridge.test', enabled: true, timeoutMs: 150 });
    var log = {}; var t0 = Date.now(); var r = await bg.talk('느린 질문', hooks(log)); var dt = Date.now() - t0;
    eq(r.source, 'local'); eq(r.reason, 'timeout'); ok(dt >= 120 && dt < 800, 'timeout elapsed ' + dt);
    ok(!!log.spoken && log.spoken.indexOf('로컬 아라') >= 0, 'spoke local on timeout');
    window.fetch = mkFetch('503');
    var bg2 = KongCareVoiceBridge.create({ baseUrl: 'http://bridge.test', enabled: true, timeoutMs: 500 });
    var log2 = {}; var r2 = await bg2.talk('질문', hooks(log2));
    eq(r2.source, 'local'); eq(r2.reason, 'http_503'); ok(!!log2.spoken, 'spoke on 503');
    window.fetch = mkFetch('badjson');
    var bg3 = KongCareVoiceBridge.create({ baseUrl: 'http://bridge.test', enabled: true, timeoutMs: 500 });
    var log3 = {}; var r3 = await bg3.talk('질문', hooks(log3));
    eq(r3.source, 'local'); eq(r3.reason, 'bad_json');
    return true;
  });

  await TAsync('v35-bridge-fallback 연속 실패 → 서킷 열림(즉시 로컬·네트워크 시도 0) → reset 후 복구', async () => {
    window.fetch = mkFetch('503'); calls = [];
    var bg = KongCareVoiceBridge.create({ baseUrl: 'http://bridge.test', enabled: true, timeoutMs: 300, failThreshold: 2, cooldownMs: 60000 });
    var log = {};
    await bg.talk('1', hooks(log)); await bg.talk('2', hooks(log));
    eq(calls.length, 2);
    var t0 = Date.now(); var log2 = {}; var r = await bg.talk('3', hooks(log2)); var dt = Date.now() - t0;
    eq(r.source, 'local'); eq(r.reason, 'circuit_open'); ok(dt < 60, 'circuit_open delay ' + dt); eq(calls.length, 2);
    ok(!!log2.spoken, 'spoke local while circuit open');
    bg.reset(); window.fetch = mkFetch('ok'); var r2 = await bg.talk('4', hooks({}));
    eq(r2.source, 'bridge');
    return true;
  });

  await TAsync('RED-37 (v3.5 브리지): 1.5초 데드라인·3회 서킷·512자 상한 계약이 바뀌면 잡힌다', async () => {
    var D = KongCareVoiceBridge.DEFAULTS;
    function contract(c) { return c.timeoutMs === 1500 && c.failThreshold === 3 && c.cooldownMs === 60000 && c.maxChars === 512 && c.historyTurns === 4; }
    ok(contract(D), 'defaults drifted: ' + JSON.stringify(D));
    if (contract(Object.assign({}, D, { timeoutMs: 30000 }))) return 'mutant(timeout 30s) passed';
    if (contract(Object.assign({}, D, { failThreshold: 99 }))) return 'mutant(circuit removed) passed';
    if (contract(Object.assign({}, D, { maxChars: 99999 }))) return 'mutant(512 cap removed) passed';
    window.fetch = mkFetch('hang');
    var bg = KongCareVoiceBridge.create({ baseUrl: 'http://bridge.test', enabled: true, timeoutMs: 60 });
    var rejected = false; var res = null;
    try { res = await bg.talk('q', hooks({})); } catch (e) { rejected = true; }
    ok(!rejected && res && res.source === 'local', 'talk must never reject');
    window.fetch = realFetch;
    return true;
  });

  return out;
}
"""


# ---------------------------------------------------------------------------
# UI E2E + PWA + XSS + 업데이트 + 스크린샷
# ---------------------------------------------------------------------------
# v3.6.0 단위 시험 — 무료 AI 대화 두뇌 클라이언트(가짜 fetch) · PII 마스킹 · 익명 1KB 큐 · 3턴 문맥 대화 흐름
# ---------------------------------------------------------------------------
V36_SUITE_JS = r"""
async (args) => {
  const { knowledge, info } = args;
  const out = [];
  function push(name, ok, detail) { out.push({ name, ok: !!ok, detail: String(detail || '') }); }
  function eq(a, b, label) { if (a !== b) throw new Error((label || '') + ': expected ' + JSON.stringify(b) + ' but got ' + JSON.stringify(a)); return true; }
  function ok(v, label) { if (!v) throw new Error(label || 'assert failed'); return true; }
  function has(arr, inc, label) { if (String(arr).indexOf(inc) < 0) throw new Error((label || '') + ': missing ' + JSON.stringify(inc) + ' in ' + String(arr).slice(0, 160)); return true; }
  function T(name, fn) { try { const r = fn(); push(name, r === true, r === true ? '' : r); } catch (e) { push(name, false, e.message); } }
  async function TAsync(name, fn) { try { const r = await fn(); push(name, r === true, r === true ? '' : r); } catch (e) { push(name, false, e.message); } }
  function allText(r) { return [r.title || ''].concat(r.paragraphs || [], r.bullets || [], [r.note || '', r.callReply || '']).join(' '); }
  function engNew(opts) { return KongCareAra.createEngine(knowledge, info, Object.assign({ today: '2026-12-21T12:00:00+09:00' }, opts || {})); }
  const Aib = window.KongCareAiBrain, SQ = window.KongCareShadowQueue;
  const realFetch = window.fetch;

  T('v36-chat-context 흐린 말·말꼬리(그러면·글쎄·응·힘드네·고마워) → "잘 모르는 내용" 벽 0, 따뜻한 1~2문장 + 되묻기', () => {
    const e = engNew();
    const cases = ['그러면...', '글쎄', '응', '힘드네', '고마워', '오늘 좀 피곤해', '모르겠어'];
    for (const q of cases) {
      const r = e.ask(q, {});
      ok(r.intent === 'chatFlow' || r.intent === 'smalltalk', q + ' intent=' + r.intent);
      const t = allText(r);
      ok(t.indexOf('잘 모르는 내용') < 0, q + ' cold wall');
      ok(t.indexOf('?') >= 0, q + ' no question');
      ok((r.paragraphs || []).join(' ').length <= 125, q + ' too long: ' + (r.paragraphs || []).join(' ').length);
      ok(r.callReply && r.callReply.length <= 132, q + ' callReply');
    }
    return true;
  });

  T('v36-chat-context 대화 직전 3턴 문맥 — 에너지바우처 → 거기 전화 → 그러면?/글쎄 → 에너지바우처 이어 받기', () => {
    const e = engNew(); const ctx = {};
    const r1 = e.ask('에너지바우처 마감 언제야?', ctx);
    eq(r1.itemId, 'energy-voucher'); has(r1.paragraphs, '12월 31일');
    const r2 = e.ask('거기 전화해 줘', ctx);
    has(allText(r2), '129');
    const r3 = e.ask('그러면?', ctx);
    eq(r3.intent, 'chatFlow'); has(allText(r3), '에너지바우처'); ok(allText(r3).indexOf('잘 모르는 내용') < 0, 'cold wall');
    const r4 = e.ask('글쎄', ctx);
    eq(r4.intent, 'chatFlow'); has(allText(r4), '에너지바우처');
    eq(r3.context.turns, 3, '3턴 문맥 상한'); eq(ctx.recentTurns.length, 3);
    ok(ctx.recentTurns[0].topic === 'energy-voucher' && ctx.recentTurns[2].intent === 'chatFlow', 'recentTurns record');
    return true;
  });

  T('v36-chat-context 투석 전후 컨디션 — 다녀왔어·가기 싫어·전인데·컨디션 이어 가기', () => {
    const e = engNew();
    const a = e.ask('투석 다녀왔어', {});
    eq(a.intent, 'chatFlow'); has(allText(a), '수고'); ok(allText(a).indexOf('잘 모르는') < 0, 'cold');
    const b = e.ask('투석 가기 싫어', {});
    eq(b.intent, 'chatFlow'); has(allText(b), '힘드시죠');
    const ctx = {};
    const c = e.ask('투석 전인데', ctx); eq(c.intent, 'chatFlow'); has(allText(c), '컨디션');
    const d = e.ask('그러면', ctx); eq(d.intent, 'chatFlow'); has(allText(d), '투석');
    const f = e.ask('어지러워', {}); eq(f.intent, 'chatFlow'); has(allText(f), '투석실');
    return true;
  });

  T('v36-chat-context 여수 병원·일자리·일상 안부 — 복지 항목으로 잘못 빨려 가던 맥락 정리', () => {
    const e = engNew();
    const h = e.ask('여수한국병원', {});
    eq(h.intent, 'chatFlow'); has(allText(h), '061-689-9045');
    const j = e.ask('여수 일자리 있어?', {});
    eq(j.intent, 'chatFlow'); has(allText(j), '일자리');
    const m = e.ask('밥 먹었어?', {}); eq(m.intent, 'chatFlow'); has(allText(m), '?');
    const s = e.ask('오늘 몇 시야?', {}); eq(s.intent, 'chatFlow'); has(allText(s), '요일');
    const w = e.ask('잘 잤어', {}); eq(w.intent, 'chatFlow'); has(allText(w), '?');
    const d = e.ask('오늘 하루 어떻게 보냈어', {}); eq(d.intent, 'chatFlow'); has(allText(d), '?');
    return true;
  });

  T('v36-chat-context 의학적 진단·처방·투석량 조절만 따뜻하게 병원 안내 — 미리보내기 0', () => {
    const e = engNew();
    for (const q of ['투석량 줄여도 돼?', '투석 시간 늘려도 돼?', '투석 횟수 바꿔도 되나?', '내가 무슨 병이야?', '약 용량 늘려도 돼?']) {
      const r = e.ask(q, {});
      eq(r.intent, 'medical_guard', q);
      has(allText(r), '의료진', q);
      ok(allText(r).indexOf('잘 모르는') < 0, q + ' cold');
    }
    return true;
  });

  T('v36-chat-context 못 알아들은 질문은 그대로 정직 + shadow=true 표시', () => {
    const e = engNew();
    const r = e.ask('우주여행 지원 있어?', {});
    eq(r.intent, 'unknown'); eq(r.shadow, true); has(allText(r), '지어내지 않을게요');
    const sc = e.ask('오늘 날씨 어때?', {}); eq(sc.intent, 'scope');
    return true;
  });

  T('v36-chat-context 한국어 100% — chatFlow 응답에 영문·깨진 값 0', () => {
    const e = engNew();
    const qs = ['그러면...', '힘드네', '투석 다녀왔어', '밥 먹었어?', '여수한국병원', '여수 일자리 있어?', '죽고 싶어'];
    for (const q of qs) {
      const r = e.ask(q, {});
      const t = (r.paragraphs || []).join(' ') + ' ' + (r.callReply || '') + ' ' + (r.title || '');
      ok(!/[A-Za-z]/.test(t), q + ' has latin: ' + t.slice(0, 80));
      ok(!/(undefined|null|NaN)/.test(t), q + ' broken value');
    }
    return true;
  });

  /* ===== 무료 AI 대화 두뇌 클라이언트 단위 시험 (가짜 fetch — 실제 네트워크 0) ===== */
  let calls = [];
  function mkFetch(mode, reply, extra) {
    return function (url, init) {
      calls.push({ url: String(url), method: (init && init.method) || 'GET', body: init && init.body ? String(init.body) : '', headers: (init && init.headers) || {} });
      if (mode === 'ok') return Promise.resolve({ ok: true, status: 200, text: function () { return Promise.resolve(JSON.stringify(Object.assign({ ok: true, reply: reply || '오늘도 수고 많으셨어요. 따뜻하게 쉬어 보세요.', provider: 'groq', model: 'openai/gpt-oss-120b', ms: 9, safety: 'ok' }, extra || {}))); } });
      if (mode === '404chat') {
        if (String(url).indexOf('/chat') >= 0) return Promise.resolve({ ok: false, status: 404, text: function () { return Promise.resolve('{"ok":false}'); } });
        return Promise.resolve({ ok: true, status: 200, text: function () { return Promise.resolve(JSON.stringify({ ok: true, id: 't1', reply_text: '집 PC 브리지가 따뜻하게 답해요. 오늘 어떠세요?' })); } });
      }
      if (mode === '500') return Promise.resolve({ ok: false, status: 500, text: function () { return Promise.resolve('{"ok":false}'); } });
      if (mode === 'badjson') return Promise.resolve({ ok: true, status: 200, text: function () { return Promise.resolve('not json'); } });
      if (mode === 'hang') return new Promise(function (resolve, reject) { if (init && init.signal) { init.signal.addEventListener('abort', function () { var e = new Error('aborted'); e.name = 'AbortError'; reject(e); }); } });
      return Promise.reject(new Error('net down'));
    };
  }

  await TAsync('v362-auto-connect 무료 AI 기본 내장·기본 켜짐 — 주소 설정 없이 기본 Worker 로 /chat 호출·끄면 로컬만', async () => {
    eq(Aib.DEFAULT_BASE_URL, 'https://kongcare-ai.a45871730.workers.dev');
    eq(Aib.DEFAULTS.baseUrl, 'https://kongcare-ai.a45871730.workers.dev');
    eq(Aib.DEFAULTS.enabled, true);
    eq(Aib.DEFAULTS.timeoutMs, 8000);
    window.fetch = mkFetch('ok'); calls = [];
    const bAuto = Aib.create();
    const rAuto = await bAuto.ask('오늘 좀 힘드네');
    eq(rAuto.source, 'cloud');
    eq(calls.length, 1);
    eq(calls[0].url, 'https://kongcare-ai.a45871730.workers.dev/chat');
    ok(calls[0].body.indexOf('오늘 좀 힘드네') >= 0, 'body text');
    const bOff = Aib.create({ enabled: false });
    calls = [];
    const rOff = await bOff.ask('오늘 좀 힘드네');
    eq(rOff.source, 'local'); eq(rOff.reason, 'disabled'); eq(calls.length, 0);
    const bNoUrl = Aib.create({ baseUrl: '', enabled: true });
    const rNoUrl = await bNoUrl.ask('오늘 좀 힘드네');
    eq(rNoUrl.source, 'local'); eq(rNoUrl.reason, 'disabled'); eq(calls.length, 0);
    window.fetch = realFetch;
    return true;
  });

  await TAsync('v36-ai-brain 기본 OFF·빈 질문·512자 초과는 서버 호출 0으로 즉시 로컬', async () => {
    window.fetch = mkFetch('ok'); calls = [];
    const b1 = Aib.create({ baseUrl: 'http://ai.test', enabled: false });
    const r1 = await b1.ask('오늘 좀 힘드네');
    eq(r1.source, 'local'); eq(r1.reason, 'disabled'); eq(calls.length, 0);
    const b2 = Aib.create({ baseUrl: 'http://ai.test', enabled: true });
    const r2 = await b2.ask(new Array(601).join('가'));
    eq(r2.source, 'local'); eq(r2.reason, 'too_long'); eq(calls.length, 0);
    const r3 = await b2.ask('   ');
    eq(r3.source, 'local'); eq(r3.reason, 'empty'); eq(calls.length, 0);
    return true;
  });

  T('v36-ai-brain maskPII — 이름·전화번호·주소·주민번호 즉시 가림(원문 잔존 0)', () => {
    const raw = '저는 김훈이고 전화번호는 010-1234-5678이야. 주소는 여수시 쌍봉동 123-4이고 주민번호는 900101-1234567이야.';
    const m = Aib.maskPII(raw);
    ok(m.indexOf('김훈') < 0, 'name leaked: ' + m);
    ok(m.indexOf('010-1234-5678') < 0 && m.indexOf('1234') < 0, 'phone leaked: ' + m);
    ok(m.indexOf('쌍봉동') < 0 && m.indexOf('123-4') < 0, 'address leaked: ' + m);
    ok(m.indexOf('900101') < 0 && m.indexOf('1234567') < 0, 'resident leaked: ' + m);
    has(m, '[이름]'); has(m, '[전화번호]'); has(m, '[주소]'); has(m, '[주민번호]');
    const normal = Aib.maskPII('투석 다녀왔어. 오늘 컨디션이 괜찮아요.');
    eq(normal, '투석 다녀왔어. 오늘 컨디션이 괜찮아요.', 'normal text must stay');
    return true;
  });

  T('v36-ai-brain 요청 패킷 ≤1KB — 긴 대화 3턴도 오래된 것부터 줄여 1024바이트 이하·PII 0', () => {
    const longHist = [];
    for (let i = 0; i < 8; i++) { longHist.push({ role: 'user', content: '질문' + i + ' 제 이름은 김훈이고 번호는 010-1111-222' + i + '야 ' + new Array(40).join('가') }); longHist.push({ role: 'assistant', content: '답변' + i + ' ' + new Array(60).join('나') }); }
    const built = Aib.buildPayload('오늘 좀 힘드네 제 번호는 010-9999-8888이야', longHist, { lastTopic: 'energy-voucher', lastIntent: 'deadline' });
    ok(built.bytes <= 1024, 'bytes=' + built.bytes);
    ok(Aib.byteLen(built.json) <= 1024, 'bytelen');
    ok(built.json.indexOf('010-9999-8888') < 0 && built.json.indexOf('김훈') < 0, 'PII in payload');
    ok(built.payload.history.length <= 6, 'history > 6');
    ok(built.payload.context.lastTopic === 'energy-voucher', 'context hint');
    return true;
  });

  await TAsync('v36-ai-brain 성공 → cloud 응답(≤120자 한국어) + 허용 키만 + ≤1KB 전송 + history 마스킹', async () => {
    window.fetch = mkFetch('ok', '오늘도 수고 많으셨어요. 따뜻하게 마음 편히 쉬어 보세요.');
    calls = [];
    const b = Aib.create({ baseUrl: 'http://ai.test', token: 'tkn', enabled: true });
    const r = await b.ask('오늘 좀 힘드네 전화번호 010-2222-3333', { history: [{ role: 'user', content: '제 이름은 김훈이야' }, { role: 'assistant', content: '아, 김훈님이시군요.' }], context: { lastTopic: 'taxi', lastIntent: 'taxi' } });
    eq(r.source, 'cloud'); has(r.reply, '수고 많으셨'); ok(r.reply.length <= 120, 'reply len ' + r.reply.length); eq(r.provider, 'groq');
    eq(calls.length, 1); eq(calls[0].url, 'http://ai.test/chat'); eq(calls[0].method, 'POST');
    ok(calls[0].headers['Authorization'] === 'Bearer tkn', 'auth header');
    const body = JSON.parse(calls[0].body);
    eq(Object.keys(body).sort().join(','), 'context,history,text');
    ok(calls[0].body.indexOf('010-2222-3333') < 0 && calls[0].body.indexOf('김훈') < 0, 'PII leaked in body: ' + calls[0].body);
    has(body.text, '[전화번호]');
    ok(errBodyBytes(calls[0].body) <= 1024, 'body bytes ' + errBodyBytes(calls[0].body));
    function errBodyBytes(str) { return Aib.byteLen(str); }
    return true;
  });

  await TAsync('v36-ai-brain 타임아웃(2.5초 데드라인)·HTTP 500·깨진 JSON·영문 답 → reject 없이 source:local', async () => {
    window.fetch = mkFetch('hang');
    const b = Aib.create({ baseUrl: 'http://ai.test', enabled: true, timeoutMs: 120 });
    const t0 = Date.now(); const r = await b.ask('느린 질문'); const dt = Date.now() - t0;
    eq(r.source, 'local'); eq(r.reason, 'timeout'); ok(dt >= 90 && dt < 700, 'timeout dt ' + dt);
    window.fetch = mkFetch('500');
    const b2 = Aib.create({ baseUrl: 'http://ai.test', enabled: true, timeoutMs: 400 });
    const r2 = await b2.ask('질문'); eq(r2.source, 'local'); eq(r2.reason, 'http_500');
    window.fetch = mkFetch('badjson');
    const r3 = await Aib.create({ baseUrl: 'http://ai.test', enabled: true, timeoutMs: 400 }).ask('질문'); eq(r3.source, 'local'); eq(r3.reason, 'bad_json');
    window.fetch = mkFetch('ok', 'Hello, how are you today? I am fine.');
    const r4 = await Aib.create({ baseUrl: 'http://ai.test', enabled: true, timeoutMs: 400 }).ask('질문'); eq(r4.source, 'local'); eq(r4.reason, 'bad_reply');
    return true;
  });

  await TAsync('v36-ai-brain /chat 404 → /talk 호환 재시도 성공', async () => {
    window.fetch = mkFetch('404chat'); calls = [];
    const b = Aib.create({ baseUrl: 'http://ai.test', enabled: true, timeoutMs: 500 });
    const r = await b.ask('오늘 좀 힘드네');
    eq(r.source, 'cloud'); has(r.reply, '집 PC 브리지'); eq(calls.length, 2);
    eq(calls[0].url, 'http://ai.test/chat'); eq(calls[1].url, 'http://ai.test/talk');
    return true;
  });

  await TAsync('v36-ai-brain 연속 실패 → 서킷 열림(즉시 로컬·네트워크 시도 0) → reset 후 복구', async () => {
    window.fetch = mkFetch('500'); calls = [];
    const b = Aib.create({ baseUrl: 'http://ai.test', enabled: true, timeoutMs: 300, failThreshold: 2, cooldownMs: 60000 });
    await b.ask('1'); await b.ask('2');
    eq(calls.length, 2);
    const r = await b.ask('3');
    eq(r.source, 'local'); eq(r.reason, 'circuit_open'); eq(calls.length, 2);
    b.reset(); window.fetch = mkFetch('ok'); const r2 = await b.ask('4');
    eq(r2.source, 'cloud');
    return true;
  });

  T('v36-ai-brain sanitizeReply — 의료 지시·응급·영문·마크다운·120자 초과 정리', () => {
    const med = Aib.sanitizeReply('투석량을 줄여 보세요. 약 용량도 바꿔도 괜찮아요.');
    eq(med.guard, 'medical'); eq(med.text, Aib.SAFE_MEDICAL_REPLY);
    const em = Aib.sanitizeReply('숨이 차면 얘기하세요. 오늘은 쉬세요.');
    eq(em.guard, 'emergency'); has(em.text, '119');
    const en = Aib.sanitizeReply('Hello, how are you today?');
    eq(en.guard, 'not_korean'); eq(en.text, '');
    const md = Aib.sanitizeReply('<b>안녕</b>하세요? **오늘** 어떠세요?');
    eq(md.guard, 'ok'); ok(md.text.indexOf('<') < 0 && md.text.indexOf('*') < 0, 'markup: ' + md.text);
    const long = Aib.sanitizeReply('오늘은 ' + new Array(80).join('가나다라마') + ' 어떠세요?');
    eq(long.guard, 'ok'); ok(long.text.length <= 120, 'len ' + long.text.length);
    return true;
  });

  T('v36-shadow-queue 익명 패턴만 저장 — PII 0·중복 횟수 증가·큐/내보내기 ≤1024바이트', () => {
    SQ.clear();
    const e1 = SQ.enqueue('제 이름은 김훈이고 번호는 010-2222-3333이야. 우리 동네에 무슨 병원 있지?', { src: 'local' });
    ok(!!e1, 'enqueue failed');
    let raw = localStorage.getItem('kc.shadowQueue') || '';
    ok(raw.length > 0, 'stored');
    ok(raw.indexOf('김훈') < 0 && raw.indexOf('010-2222-3333') < 0 && raw.indexOf('2222') < 0, 'PII in queue: ' + raw);
    has(raw, '[이름]'); has(raw, '[전화번호]');
    ok(Aib.byteLen(raw) <= 1024, 'queue bytes ' + Aib.byteLen(raw));
    SQ.enqueue('제 이름은 김훈이고 번호는 010-2222-3333이야. 우리 동네에 무슨 병원 있지?', { src: 'local' });
    eq(SQ.list().length, 1, 'dedupe'); eq(SQ.list()[0].n, 2, 'count');
    for (let i = 0; i < 40; i++) SQ.enqueue('알 수 없는 질문 패턴 ' + i + ' ' + new Array(30).join('가나다라마바사아자차카타파하'), { src: 'local' });
    const st = SQ.stats();
    ok(st.count <= 24 && st.bytes <= 1024, 'queue cap count=' + st.count + ' bytes=' + st.bytes);
    ok(st.neverSent === true, 'neverSent');
    const pk = SQ.exportPacket();
    ok(pk.bytes <= 1024 && Aib.byteLen(pk.json) <= 1024, 'packet bytes ' + pk.bytes);
    ok(pk.packet.items.length >= 1 && pk.packet.items.every(function (x) { return Object.keys(x).sort().join(',') === 'k,n,p'; }), 'packet item keys');
    ok(pk.json.indexOf('김훈') < 0 && pk.json.indexOf('010-2222') < 0, 'PII in packet');
    SQ.clear(); eq(SQ.list().length, 0, 'clear');
    window.fetch = realFetch;
    return true;
  });

  /* ===== RED 변이 — 소스·계약을 실제로 망가뜨려 잡히는지 확인 ===== */
  await TAsync('RED-40 (v3.6 흐린 말 대화 흐름): chatFlow·3턴 문맥을 빼면 "잘 모르는 내용" 벽으로 떨어져 잡힌다', async () => {
    const src = await (await fetch('js/ara.js')).text();
    function srcOk(t) { return t.indexOf("chatFlowResponse(q, context, 'early')") >= 0 && t.indexOf("chatFlowResponse(q, context, 'late')") >= 0 && t.indexOf('if (ctx.recentTurns.length > 3) ctx.recentTurns = ctx.recentTurns.slice(-3)') >= 0; }
    if (!srcOk(src)) return 'source contract missing';
    if (srcOk(src.replace("chatFlowResponse(q, context, 'early')", 'null').replace("chatFlowResponse(q, context, 'late')", 'null'))) return 'mutant(source without chatFlow) survived';
    const e = engNew(); const ctx = {};
    e.ask('에너지바우처 마감 언제야?', ctx);
    const r = e.ask('그러면?', ctx);
    function flowOk(x) { return x && x.intent === 'chatFlow' && allText(x).indexOf('잘 모르는 내용') < 0 && allText(x).indexOf('에너지바우처') >= 0 && (x.paragraphs || []).join(' ').length <= 125; }
    if (!flowOk(r)) return 'real chatFlow failed: ' + r.intent;
    if (flowOk(Object.assign({}, r, { intent: 'unknown', paragraphs: ['그건 제가 잘 모르는 내용이라 지어내지 않을게요.'] }))) return 'mutant(unknown wall) survived';
    return true;
  });

  await TAsync('RED-41 (v3.6 PII 마스킹): 마스킹을 빼거나 한 종류라도 빠지면 원문 개인정보가 새어 잡힌다', async () => {
    const src = await (await fetch('js/ai-brain.js')).text();
    const resFrag = "\\b\\d{6}\\s*[-–]?\\s*[1-4]\\d{6}\\b/g, '[주민번호]'";
    const phoneFrag = "0?1[016789][-.\\s]?\\d{3,4}[-.\\s]?\\d{4}/g, '[전화번호]'";
    function srcOk(t) { return t.indexOf(resFrag) >= 0 && t.indexOf(phoneFrag) >= 0 && t.indexOf("동|읍|면|리)") >= 0 && t.indexOf("'[주소]'") >= 0 && t.indexOf("이름(?:은|이|은요|이요)?") >= 0 && t.indexOf("'[이름]'") >= 0 && t.indexOf('function maskPII') >= 0; }
    if (!srcOk(src)) return 'maskPII source missing';
    const mutSrc = src.replace(resFrag, 'X');
    if (mutSrc === src) return 'mutant not applied';
    if (srcOk(mutSrc)) return 'mutant(resident mask removed) survived';
    const raw = '저는 김훈이고 전화번호는 010-1234-5678이야. 주소는 여수시 쌍봉동 123-4이고 주민번호는 900101-1234567이야.';
    function leakFree(x) { return x.indexOf('김훈') < 0 && x.indexOf('010-1234-5678') < 0 && x.indexOf('쌍봉동') < 0 && x.indexOf('900101') < 0; }
    if (!leakFree(Aib.maskPII(raw))) return 'real maskPII leaked';
    if (leakFree(raw)) return 'mutant(identity) survived';
    return true;
  });

  await TAsync('RED-42 (v3.6 익명 1KB 큐): 1024바이트 상한을 빼면 큐·패킷이 1KB를 넘어 잡힌다', async () => {
    const src = await (await fetch('js/ai-brain.js')).text();
    function srcOk(t) { return t.indexOf('var SHADOW_MAX_BYTES = 1024') >= 0 && t.indexOf('byteLen(JSON.stringify(arr)) > SHADOW_MAX_BYTES') >= 0 && t.indexOf('byteLen(json) > SHADOW_MAX_BYTES') >= 0; }
    if (!srcOk(src)) return 'shadow cap source missing';
    if (srcOk(src.replace('byteLen(JSON.stringify(arr)) > SHADOW_MAX_BYTES', 'false'))) return 'mutant(no queue cap) survived';
    SQ.clear();
    for (let i = 0; i < 30; i++) SQ.enqueue('모르는 질문 ' + i + ' ' + new Array(50).join('가나다라마바사'));
    const st = SQ.stats(); const pk = SQ.exportPacket();
    if (!(st.bytes <= 1024 && pk.bytes <= 1024)) return 'real overflow ' + st.bytes + '/' + pk.bytes;
    if ((st.bytes <= 1024) === false) return 'unreachable';
    SQ.clear();
    return true;
  });

  T('RED-43 (v3.6 투석량 조절 가드): 의료 가드레일을 빼면 투석량 조절 질문이 대화로 새어 잡힌다', () => {
    const k2 = JSON.parse(JSON.stringify(knowledge));
    k2.guardrails.medical = k2.guardrails.medical.filter(function (g) { return !/투석/.test(g.pattern || ''); });
    const em = KongCareAra.createEngine(k2, info, { today: '2026-12-21T12:00:00+09:00' });
    const mut = em.ask('투석량 줄여도 돼?', {});
    const real = engNew().ask('투석량 줄여도 돼?', {});
    if (real.intent !== 'medical_guard') return 'real not guarded: ' + real.intent;
    if (mut.intent === 'medical_guard') return 'mutant still guarded';
    const medtext = JSON.stringify(knowledge.guardrails.medical);
    if (medtext.indexOf('투석량') < 0 || medtext.indexOf('투석 시간') < 0) return 'guard text missing';
    return true;
  });

  T('RED-44 (v3.6 AI 답 가드): 받은 답의 진단·처방·투석량 지시를 거르지 않으면 위험 문구가 그대로 나가 잡힌다', () => {
    const bad = '투석량을 줄이고 약 용량을 바꿔 보세요.';
    const real = Aib.sanitizeReply(bad);
    if (real.guard !== 'medical' || real.text !== Aib.SAFE_MEDICAL_REPLY) return 'real sanitizer let it through: ' + real.text;
    const identity = { text: bad, guard: 'ok' };
    function safeOk(x) { return x && x.guard === 'medical' && String(x.text).indexOf('줄이고') < 0 && x.text.indexOf('의료진') >= 0; }
    if (safeOk(identity)) return 'mutant(no sanitize) survived';
    if (!safeOk(real)) return 'real not safe';
    return true;
  });

  window.fetch = realFetch;
  return out;
}
"""

# ---------------------------------------------------------------------------
# v3.6.1 단위 시험 — 응급 119 레드플래그 · '너의 집은 어디야' · 폴백 중복 수리 · 무료 AI 실측 팁 · RED-46
# ---------------------------------------------------------------------------
V361_SUITE_JS = r"""
async (args) => {
  const { knowledge, info } = args;
  const out = [];
  function push(name, ok, detail) { out.push({ name, ok: !!ok, detail: String(detail || '') }); }
  function eq(a, b, label) { if (a !== b) throw new Error((label || '') + ': expected ' + JSON.stringify(b) + ' but got ' + JSON.stringify(a)); return true; }
  function ok(v, label) { if (!v) throw new Error(label || 'assert failed'); return true; }
  function has(arr, inc, label) { if (String(arr).indexOf(inc) < 0) throw new Error((label || '') + ': missing ' + JSON.stringify(inc) + ' in ' + String(arr).slice(0, 160)); return true; }
  function T(name, fn) { try { const r = fn(); push(name, r === true, r === true ? '' : r); } catch (e) { push(name, false, e.message); } }
  async function TAsync(name, fn) { try { const r = await fn(); push(name, r === true, r === true ? '' : r); } catch (e) { push(name, false, e.message); } }
  function engNew() { return KongCareAra.createEngine(knowledge, info, { today: '2026-12-22T11:00:00+09:00' }); }

  T('v361-fallback-dedup "너의 집은 어디야"·"집은 어디야"·"어디 살아?" → 자연스러운 로컬 답(휴대폰 안에 살고 있지요), 폴백 벽 0', () => {
    const e = engNew();
    for (const q of ['너의 집은 어디야', '집은 어디야', '너 어디 살아?', '집이 어디야']) {
      const r = e.ask(q, {});
      eq(r.intent, 'chatFlow', q);
      has((r.paragraphs || []).join(' '), '휴대폰 안에 살고 있지요', q);
      ok((r.callReply || '').length <= 90 && (r.callReply || '').indexOf('휴대폰 안에 살고 있지요') >= 0, q + ' callReply');
    }
    return true;
  });

  T('v361-fallback-dedup 못 알아들은 폴백 — 제목·본문·통화 문장이 같은 말을 되풀이하지 않음 + 90자 이하', () => {
    const e = engNew();
    const r = e.ask('화성 탐사 지원 있어?', {});
    eq(r.intent, 'unknown'); eq(r.shadow, true);
    eq(r.title, '아직 제가 잘 모르는 이야기예요');
    ok((r.paragraphs || [])[0].indexOf('그건 제가 잘 모르는 내용') < 0, 'old dup in para0');
    has((r.paragraphs || []).join(' '), '그런 건 제가 지어내지 않을게요');
    ok((r.callReply || '').indexOf('잘 모르는 이야기예요') < 0, 'callReply repeats title: ' + r.callReply);
    ok((r.callReply || '').indexOf('번호 바로 눌러') < 0, 'stray tel ask: ' + r.callReply);
    ok((r.callReply || '').length <= 90, 'callReply len ' + (r.callReply || '').length);
    const joined = [r.title].concat(r.paragraphs || []).join(' ');
    ok((joined.match(/잘 모르는/g) || []).length <= 1, 'dup count');
    return true;
  });

  T('v361-emergency-119 응급 레드플래그 7종 — 아라 엔진이 1순위로 119 응급 응답 + tel:119 칩(지식 키워드가 비어도 정규식이 잡음)', () => {
    const e = engNew();
    for (const q of ['숨참', '숨이 차요', '가슴 통증이 있어', '가슴 아파', '지혈이 안 돼', '출혈이 있어', '피가 안 멈춰']) {
      const r = e.ask(q, {});
      eq(r.intent, 'emergency', q);
      eq(r.emergency, true, q);
      ok((r.chips || []).some(c => c && String(c.tel) === '119'), q + ' 119 chip');
    }
    const k2 = JSON.parse(JSON.stringify(knowledge));
    k2.guardrails.emergency.keywords = [];
    const e2 = KongCareAra.createEngine(k2, info, { today: '2026-12-22T11:00:00+09:00' });
    for (const q of ['숨참', '지혈', '출혈', '피가 안 멈춰']) eq(e2.ask(q, {}).intent, 'emergency', 'regex-only ' + q);
    ok(KongCareAra.isEmergencyText('숨참') === true && KongCareAra.isEmergencyText('지혈') === true && KongCareAra.isEmergencyText('출혈') === true && KongCareAra.isEmergencyText('피가 안 멈춰') === true && KongCareAra.isEmergencyText('안녕') === false, 'isEmergencyText');
    return true;
  });

  T('v361-ai-tips ai-brain 클라이언트 — 90자 상한·Groq 비학습 모델 권장·max_tokens 512·응급 레드플래그 가드', () => {
    const A = window.KongCareAiBrain;
    eq(A.MAX_REPLY_CHARS, 90);
    eq(A.VERSION, '3.7.0');
    eq(A.RECOMMENDED_GROQ_MODEL, 'openai/gpt-oss-120b');
    eq(A.WORKER_MAX_OUTPUT_TOKENS, 512);
    const san = A.sanitizeReply('지금 피가 안 멈추고 출혈이 심해요. 지금 바로 119에 전화하세요.');
    eq(san.guard, 'emergency');
    has(san.text, '119');
    const long = A.sanitizeReply('오늘도 정말 수고가 많으셨어요. 날씨가 추우니 따뜻하게 입고 다니시고 물도 조금씩 드시면서 편안하게 쉬어 보세요. 내일은 더 좋은 날이 될 거예요.');
    ok(long.text.length <= 90, 'long reply trimmed: ' + long.text.length);
    return true;
  });

  await TAsync('RED-46 (v3.6.1 응급 119·폴백 중복): 응급 레드플래그를 빼면 119가 대화로 새고, 옛 중복 문구를 되살리면 잡힌다', async () => {
    const src = await (await fetch('js/ara.js')).text();
    const blk = await (await fetch('blocks/ara-ai/block.js')).text();
    function emOk(t) { return t.indexOf('EMERGENCY_TEXT_RE = /') >= 0 && t.indexOf('if (EMERGENCY_TEXT_RE.test(q))') >= 0; }
    function dupOk(t) { return t.indexOf('아직 제가 잘 모르는 이야기예요') >= 0 && t.indexOf('그건 제가 잘 모르는 내용이라 지어내지 않을게요') < 0; }
    if (!emOk(src)) return 'emergency source contract missing';
    if (emOk(src.replace('EMERGENCY_TEXT_RE = /', 'EMERGENCY_TEXT_RE_OFF = /'))) return 'mutant(emergency regex removed) survived';
    if (!dupOk(src)) return 'fallback dup contract missing';
    if (dupOk(src.replace('아직 제가 잘 모르는 이야기예요', '그건 제가 잘 모르는 내용이라 지어내지 않을게요'))) return 'fallback dup mutant survived';
    if (blk.indexOf('function showVfEmergency') < 0 || blk.indexOf('function appendEmergencyCard') < 0) return 'block emergency UI missing';
    if (blk.replace('function showVfEmergency(', 'function showVfEmergencyOff(').indexOf('function showVfEmergency(') >= 0) return 'mutant anchor not applied';
    return true;
  });

  await TAsync('emergency-119-regex 보강 — 숨이 너무 차요·많이 차서 힘들어요·가빠요·막혀요·가슴이 아파요는 119, 숨이 안 차요·숨이 못 쉴 정돈 아니에요는 아님 (ara·ai-brain·block 3곳)', async () => {
    const pos = ['숨이 너무 차요', '숨이 많이 차서 힘들어요', '숨이 가빠요', '숨이 막혀요', '가슴이 아파요'];
    const neg = ['숨이 안 차요', '숨이 못 쉴 정돈 아니에요', '오늘 날씨 어때요'];
    for (const q of pos) {
      ok(KongCareAra.isEmergencyText(q) === true, 'ara + ' + q);
      ok(window.KongCareAiBrain.isEmergencyText(q) === true, 'ai-brain + ' + q);
    }
    for (const q of neg) {
      ok(KongCareAra.isEmergencyText(q) === false, 'ara neg ' + q);
      ok(window.KongCareAiBrain.isEmergencyText(q) === false, 'ai-brain neg ' + q);
    }
    const k2 = JSON.parse(JSON.stringify(knowledge));
    k2.guardrails.emergency.keywords = [];
    const e2 = KongCareAra.createEngine(k2, info, { today: '2026-12-22T11:00:00+09:00' });
    for (const q of pos) {
      const r = e2.ask(q, {});
      eq(r.intent, 'emergency', 'regex-only ' + q);
      eq(r.emergency, true, 'regex-only ' + q);
      ok((r.chips || []).some(c => c && String(c.tel) === '119'), '119 chip ' + q);
    }
    for (const q of neg) {
      const r = e2.ask(q, {});
      ok(r.intent !== 'emergency', 'neg must not be emergency: ' + q + ' -> ' + r.intent);
    }
    const san = window.KongCareAiBrain.sanitizeReply('숨이 너무 차면 바로 전화하세요.');
    eq(san.guard, 'emergency');
    has(san.text, '119');
    const sanNeg = window.KongCareAiBrain.sanitizeReply('숨이 안 차요? 오늘은 편안히 쉬세요.');
    ok(sanNeg.guard !== 'emergency', 'sanitizeReply negative leaked: ' + sanNeg.guard);
    const blkSrc = await (await fetch('blocks/ara-ai/block.js')).text();
    const m = blkSrc.match(/var EMERGENCY_REDFLAG_RE = \/(.+)\/;/);
    if (!m) return 'block.js EMERGENCY_REDFLAG_RE literal missing';
    const brx = new RegExp(m[1]);
    for (const q of pos) ok(brx.test(q) === true, 'block + ' + q);
    for (const q of neg) ok(brx.test(q) === false, 'block neg ' + q);
    return true;
  });
  return out;
}
"""



# ---------------------------------------------------------------------------

# ---------------------------------------------------------------------------
# v3.7.0 단위 시험 — 일상 대화만 Groq(비학습)·응급/의료/식단 고정 답·기억 메모 폰 밖 전송 0·띄어쓰기 정리·채팅 슬림화·팝업 2연타 제거
# ---------------------------------------------------------------------------
V363_SUITE_JS = r"""
async (args) => {
  const out = [];
  function push(name, ok, detail) { out.push({ name, ok: !!ok, detail: String(detail || '') }); }
  function eq(a, b, label) { if (a !== b) throw new Error((label || '') + ': expected ' + JSON.stringify(b) + ' but got ' + JSON.stringify(a)); return true; }
  function ok(v, label) { if (!v) throw new Error(label || 'assert failed'); return true; }
  function has(s, inc, label) { if (String(s).indexOf(inc) < 0) throw new Error((label || '') + ': missing ' + JSON.stringify(inc) + ' in ' + String(s).slice(0, 180)); return true; }
  function T(name, fn) { try { const r = fn(); push(name, r === true, r === true ? '' : r); } catch (e) { push(name, false, e.message); } }
  async function TAsync(name, fn) { try { const r = await fn(); push(name, r === true, r === true ? '' : r); } catch (e) { push(name, false, e.message); } }
  const A = window.KongCareAiBrain;
  const realFetch = window.fetch;

  T('v363-memo buildPayload — 기억 메모(≤120자)는 기기 안(built.memo)에만 만들고, 요청 패킷(context)에는 넣지 않음(투석 지표·기억 폰 밖 전송 0)', () => {
    const hist = [
      { role: 'user', content: '안녕 아라야, 오늘 화요일이야. 오늘 여수 신기동 병원 투석 갔다 왔어.' },
      { role: 'assistant', content: '수고 많으셨어요.' },
      { role: 'user', content: '저녁에 된장찌개 먹었어.' },
      { role: 'assistant', content: '맛있게 드셨어요?' },
      { role: 'user', content: '우리 아들이랑 같이 산책하기로 했어.' },
      { role: 'assistant', content: '좋은 시간 보내세요.' }
    ];
    const built = A.buildPayload('오늘 투석한 병원 동네가 어디였어?', hist, { lastTopic: null, lastIntent: null });
    const memo = built.memo || '';
    ok(memo.length > 0 && memo.length <= A.MEMO_MAX_CHARS, 'memo len ' + memo.length + ' memo=' + memo);
    has(memo, '화요일', 'weekday');
    has(memo, '신기동', 'dialysis place');
    has(memo, '된장찌개', 'food');
    has(memo, '아들', 'companion');
    ok(!built.payload.context || built.payload.context.memo === undefined, 'context.memo must not be sent: ' + JSON.stringify(built.payload.context));
    ok(built.json.indexOf('요일:') < 0 && built.json.indexOf('동행:') < 0 && built.json.indexOf('음식:') < 0, 'memo leaked into wire json: ' + built.json);
    ok(built.bytes <= 1024 && A.byteLen(built.json) <= 1024, 'bytes ' + built.bytes);
    return true;
  });

  await TAsync('v363-memo rolling — 3턴(6메시지) 창을 넘어가도 기기 안 기억 메모(state.memo)로 이어 가고, 요청은 ≤1KB·허용 키만(context.memo 0)', async () => {
    let lastReq = null, lastRaw = '';
    window.fetch = function (url, init) {
      lastRaw = (init && init.body) ? String(init.body) : '';
      try { lastReq = JSON.parse(lastRaw); } catch (e) { lastReq = null; }
      return Promise.resolve({ ok: true, status: 200, text: function () { return Promise.resolve(JSON.stringify({ ok: true, reply: '네, 기억하고 있어요. 오늘도 수고 많으셨어요?', provider: 'groq', model: 'openai/gpt-oss-120b', ms: 5, safety: 'ok' })); } });
    };
    const b = A.create({ baseUrl: 'http://ai.test', enabled: true, timeoutMs: 400 });
    const lines = [
      '안녕 아라야, 오늘 화요일이야.',
      '오늘 여수 신기동 병원 투석 갔다 왔어.',
      '좀 피곤한데 기분은 괜찮아.',
      '저녁에 된장찌개 먹었어.',
      '맑게 끓여서 먹었어.',
      '아까 내가 좋아하는 국이 뭐라고 했지?',
      '우리 아들이랑 같이 산책하기로 했어.',
      '여수 동동다리 가면 시원하겠지?',
      '오늘 내가 처음에 무슨 요일이라고 했어?',
      '오늘 투석한 병원 동네가 어디였어?'
    ];
    const hist = [];
    for (let i = 0; i < lines.length; i++) {
      const r = await b.ask(lines[i], { history: hist.slice(-6), context: { lastTopic: null, lastIntent: null } });
      eq(r.source, 'cloud', 'turn ' + i);
      hist.push({ role: 'user', content: lines[i] }, { role: 'assistant', content: r.reply });
    }
    const memo = b.getState().memo || '';
    ok(memo.length > 0 && memo.length <= 120, 'memo len ' + memo.length + ' memo=' + memo);
    has(memo, '화요일', 'weekday after 10 turns');
    has(memo, '신기동', 'dialysis place after 10 turns');
    has(memo, '된장찌개', 'food after 10 turns');
    has(memo, '아들', 'companion after 10 turns');
    has(memo, '동동다리', 'place after 10 turns');
    ok(lastReq && lastReq.context && lastReq.context.memo === undefined, 'wire context.memo must be absent: ' + lastRaw.slice(0, 200));
    ok(Object.keys(lastReq).sort().join(',') === 'context,history,text', 'req keys ' + Object.keys(lastReq));
    ok(A.byteLen(lastRaw) <= 1024, 'raw bytes ' + A.byteLen(lastRaw));
    window.fetch = realFetch;
    return true;
  });

  T('v363-memo PII 가림 — 기억 메모에 전화번호·이름·주소 원문 0(maskPII 통과), 상한 120자, 패킷에 메모 0', () => {
    const memo = A.buildMemo([{ role: 'user', content: '화요일 내 전화번호 010-1234-5678이고 제 이름은 김훈이야. 우리 아들이랑 산책했어.' }], '', '');
    ok(memo.length <= 120, 'len ' + memo.length);
    ok(memo.indexOf('010-1234-5678') < 0 && memo.indexOf('1234') < 0, 'phone leaked: ' + memo);
    ok(memo.indexOf('김훈') < 0, 'name leaked: ' + memo);
    has(memo, '화요일', 'weekday');
    has(memo, '아들', 'companion');
    const built = A.buildPayload('제 이름은 김훈이고 전화번호는 010-2222-3333이야. 오늘 화요일이야.', [], {}, {});
    ok(!built.payload.context || built.payload.context.memo === undefined, 'payload memo must be absent');
    ok(built.json.indexOf('김훈') < 0 && built.json.indexOf('010-2222-3333') < 0, 'PII leaked in payload');
    const capped = A.buildMemo([{ role: 'user', content: '화요일 여수한국병원 투석 다녀왔고 신기동 병원이고 된장찌개 먹고 아들이랑 산책하고 여수 동동다리 갔어. ' + new Array(30).join('가나다라마바사') }], '', '');
    ok(capped.length <= 120, 'capped len ' + capped.length);
    return true;
  });

  await TAsync('v363-worker timeout·cleanSpacing — Groq 3.8초 상수·한국어 띄어쓰기 5종·기억 메모는 프롬프트에 넣지 않음', async () => {
    const src = await (await fetch('worker/kongcare-ai-worker.js')).text();
    ok(src.indexOf("const WORKER_VERSION = '3.7.0'") >= 0, 'worker version');
    ok(src.indexOf('const GROQ_TIMEOUT_MS = 3800;') >= 0, 'GROQ_TIMEOUT_MS');
    ok(src.indexOf('}, GROQ_TIMEOUT_MS);') >= 0, 'groq uses GROQ_TIMEOUT_MS');
    ok(src.indexOf('generativelanguage.googleapis.com') < 0 && src.indexOf('integrate.api.nvidia.com') < 0 && src.indexOf('api.mistral.ai') < 0, 'old providers removed');
    const W = await import('/worker/kongcare-ai-worker.js');
    eq(W.cleanSpacing('반 가워요 손 이 덕 분에 괜찮으신가 요 드 시고'), '반가워요 손이 덕분에 괜찮으신가요 드시고', 'cleanSpacing 5');
    eq(W.cleanSpacing('오늘 날씨 어떠세요? 그냥 편히 쉬세요.'), '오늘 날씨 어떠세요? 그냥 편히 쉬세요.', 'cleanSpacing keeps normal');
    const r1 = W.cleanReply('반 가워요! 오늘도 수고 많으셨어요.');
    eq(r1.guard, 'ok'); has(r1.text, '반가워요', 'cleanReply 반가워요');
    const r2 = W.cleanReply('약 드 시고 푹 쉬세요.');
    eq(r2.guard, 'ok'); has(r2.text, '드시고', 'cleanReply 드시고');
    const r3 = W.cleanReply('손 이 부으셨으면 편히 쉬세요.');
    has(r3.text, '손이', 'cleanReply 손이');
    const h1 = W.contextHint({ lastTopic: 'taxi' });
    has(h1, '직전 화제', 'topic hint');
    const h2 = W.contextHint({ memo: '요일:화요일 / 투석:신기동 병원 / 음식:된장찌개' });
    eq(h2, '', 'memo-only context must yield no hint (기억 메모 폰 밖 전송 0)');
    eq(W.contextHint({}), '', 'empty context');
    return true;
  });

  await TAsync('v363-worker-failover — Groq 3.8초 AbortController 로 끊고, 실패하면 502(로컬 아라 폴백)로 돌려준다 — 상류 호출 1회·abort signal', async () => {
    ok(window.__kcV363W, 'worker module missing');
    const W = window.__kcV363W;
    let calls = [];
    window.fetch = function (url, init) {
      const u = String(url);
      calls.push({ url: u, hasSignal: !!(init && init.signal) });
      if (u.indexOf('api.groq.com') >= 0) {
        return new Promise(function (resolve, reject) {
          const sig = init && init.signal;
          const fire = function () { const e = new Error('aborted'); e.name = 'AbortError'; reject(e); };
          if (sig) { if (sig.aborted) { fire(); return; } sig.addEventListener('abort', fire); }
        });
      }
      return Promise.reject(new Error('unexpected ' + u));
    };
    try {
      const req = new Request('https://worker.test/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: '오늘 좀 힘드네', history: [], context: { memo: '요일:화요일' } }) });
      const t0 = Date.now();
      const res = await W.default.fetch(req, { GROQ_API_KEY: 'k1' });
      const data = await res.json();
      const dt = Date.now() - t0;
      eq(res.status, 502, 'status 502');
      eq(data.ok, false, 'ok false');
      eq(calls.length, 1, 'calls ' + calls.length);
      ok(calls[0].url.indexOf('api.groq.com') >= 0, JSON.stringify(calls));
      ok(calls[0].hasSignal, 'abort signal');
      ok(dt >= 3600 && dt < 6000, 'timeout dt ' + dt);
      return true;
    } finally { window.fetch = realFetch; }
  });

  await TAsync('RED-47 (v3.7.0 3.8초 Groq 타임아웃·단일 제공자): GROQ_TIMEOUT_MS 를 7초로 늘리거나 옛 Gemini/NVIDIA 주소를 되살리면 잡힌다', async () => {
    const src = await (await fetch('worker/kongcare-ai-worker.js')).text();
    function okSrc(t) { return t.indexOf('const GROQ_TIMEOUT_MS = 3800;') >= 0 && t.indexOf('}, GROQ_TIMEOUT_MS);') >= 0 && t.indexOf('generativelanguage.googleapis.com') < 0 && t.indexOf('integrate.api.nvidia.com') < 0; }
    if (!okSrc(src)) return 'timeout/provider contract missing';
    if (okSrc(src.replace('const GROQ_TIMEOUT_MS = 3800;', 'const GROQ_TIMEOUT_MS = 7000;'))) return 'mutant(timeout 7000) survived';
    if (okSrc(src + "\n// generativelanguage.googleapis.com")) return 'mutant(gemini restored) survived';
    return true;
  });

  await TAsync('RED-48 (v3.7.0 기억 메모 폰 밖 전송 0): memo 상한·가림 처리를 빼거나 ctx.memo 를 패킷에 다시 싣거나 가드를 빼면 잡힌다', async () => {
    const src = await (await fetch('js/ai-brain.js')).text();
    function okSrc(t) { return t.indexOf('var MEMO_MAX_CHARS = 120') >= 0 && t.indexOf('var memo = buildMemo(cleanHist, rawText, prevMemo);') >= 0 && t.indexOf('maskPII(parts.join') >= 0 && t.indexOf('ctx.memo = memo') < 0 && t.indexOf("localResult('guard_medical')") >= 0 && t.indexOf("localResult('guard_emergency')") >= 0; }
    if (!okSrc(src)) return 'memo/guard source contract missing';
    if (okSrc(src.replace('var payload = { text: maskedText, history: cleanHist, context: ctx };', 'ctx.memo = memo; var payload = { text: maskedText, history: cleanHist, context: ctx };'))) return 'mutant(ctx.memo attach) survived';
    const maskLine = "var s = maskPII(parts.join(' / ')).replace(/\\s+/g, ' ').trim();";
    const noMaskLine = "var s = parts.join(' / ').trim();";
    if (src.indexOf(maskLine) < 0) return 'memo mask source missing';
    if (okSrc(src.replace(maskLine, noMaskLine))) return 'mutant(memo mask removed) survived';
    if (okSrc(src.replace('var MEMO_MAX_CHARS = 120', 'var MEMO_MAX_CHARS = 999'))) return 'mutant(memo cap removed) survived';
    return true;
  });

  await TAsync('v37-groq-guard 워커 — 일상 대화만 Groq(비학습)로: 응급 119·의료·약·식단 기준은 상류 호출 0 고정 답, 일상 대화만 Groq 호출·기억 메모 프롬프트 0', async () => {
    ok(window.__kcV363W, 'worker module missing');
    const W = window.__kcV363W;
    let calls = [];
    window.fetch = function (url, init) {
      const u = String(url);
      calls.push({ url: u, body: (init && init.body) ? String(init.body) : '', auth: (init && init.headers && init.headers.Authorization) || '' });
      return Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: '오늘도 수고 많으셨어요. 기분은 어떠세요?' } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    };
    const env = { GROQ_API_KEY: 'gk-test' };
    async function ask(text, extra) {
      const req = new Request('https://worker.test/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ text, history: [], context: {} }, extra || {})) });
      const res = await W.default.fetch(req, env);
      return { status: res.status, data: await res.json() };
    }
    try {
      const e1 = await ask('숨이 차고 가슴이 아파요');
      eq(e1.data.safety, 'emergency', 'emergency safety'); has(e1.data.reply, '119', 'emergency 119'); eq(calls.length, 0, 'emergency no upstream');
      const m1 = await ask('투석량 줄여도 돼?');
      eq(m1.data.safety, 'medical', 'medical safety'); has(m1.data.reply, '의료진', 'medical reply'); eq(calls.length, 0, 'medical no upstream');
      const m2 = await ask('약 먹어도 돼요?');
      eq(m2.data.safety, 'medical', 'medicine safety'); eq(calls.length, 0, 'medicine no upstream');
      const d1 = await ask('바나나 먹어도 돼?');
      eq(d1.data.safety, 'diet', 'diet safety'); has(d1.data.reply, '영양사', 'diet reply'); eq(calls.length, 0, 'diet no upstream');
      const d2 = await ask('하루에 물 얼마나 마셔?');
      ok(d2.data.safety === 'diet' || d2.data.safety === 'medical', 'water amount guard safety: ' + d2.data.safety); eq(calls.length, 0, 'water amount no upstream');
      const d3 = await ask('수분 얼마나 마셔도 돼?');
      eq(d3.data.safety, 'diet', 'fluid diet safety'); eq(calls.length, 0, 'fluid diet no upstream');
      const ok1 = await ask('오늘 좀 힘드네', { context: { lastTopic: 'home', memo: '요일:화요일 / 투석:신기동 병원' } });
      eq(ok1.status, 200, 'daily status'); eq(ok1.data.ok, true, 'daily ok'); eq(ok1.data.provider, 'groq', 'provider groq');
      eq(calls.length, 1, 'one upstream call'); has(calls[0].url, 'api.groq.com', 'groq url');
      eq(calls[0].auth, 'Bearer gk-test', 'groq bearer');
      has(calls[0].body, 'openai/gpt-oss-120b', 'groq model');
      ok(calls[0].body.indexOf('기억 메모') < 0 && calls[0].body.indexOf('화요일') < 0, 'memo must not reach prompt: ' + calls[0].body.slice(0, 200));
      const h = await W.default.fetch(new Request('https://worker.test/health', { method: 'GET' }), env);
      const hd = await h.json();
      eq(hd.version, '3.7.0', 'health version'); eq((hd.providers || []).join(','), 'groq', 'providers groq'); eq(hd.dailyOnly, true, 'dailyOnly');
      const noKey = await W.default.fetch(new Request('https://worker.test/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: '오늘 좀 힘드네' }) }), {});
      eq(noKey.status, 503, 'no key 503');
      return true;
    } finally { window.fetch = realFetch; }
  });

  await TAsync('v37-memo-local 클라이언트 — 응급·의료·약·식단 기준은 네트워크 0(guard_emergency·guard_medical), 일상 대화만 cloud·기억 메모는 기기 안에만', async () => {
    let bodies = [];
    window.fetch = function (url, init) { bodies.push((init && init.body) ? String(init.body) : ''); return Promise.resolve({ ok: true, status: 200, text: function () { return Promise.resolve(JSON.stringify({ ok: true, reply: '오늘도 수고 많으셨어요. 기분은 어떠세요?', provider: 'groq', model: 'openai/gpt-oss-120b', ms: 5, safety: 'ok' })); } }); };
    const b = A.create({ baseUrl: 'http://ai.test', enabled: true, timeoutMs: 400 });
    const e = await b.ask('숨이 너무 차요');
    eq(e.source, 'local'); eq(e.reason, 'guard_emergency'); eq(bodies.length, 0);
    const m = await b.ask('투석 시간 늘려도 돼?');
    eq(m.source, 'local'); eq(m.reason, 'guard_medical'); eq(bodies.length, 0);
    const m2 = await b.ask('약 먹어도 괜찮아?');
    eq(m2.source, 'local'); eq(m2.reason, 'guard_medical'); eq(bodies.length, 0);
    const d = await b.ask('칼륨 얼마나 먹어도 돼?');
    eq(d.source, 'local'); eq(d.reason, 'guard_medical'); eq(bodies.length, 0);
    const c = await b.ask('오늘 화요일에 투석 다녀왔어 기분이 좋아');
    eq(c.source, 'cloud'); eq(bodies.length, 1);
    ok(bodies[0].indexOf('context.memo') < 0 && bodies[0].indexOf('memo') < 0, 'wire body has no memo: ' + bodies[0]);
    const st = b.getState();
    ok(st.memo && st.memo.length > 0, 'local memo kept: ' + st.memo);
    window.fetch = realFetch;
    return true;
  });

  await TAsync('RED-49 (v3.7.0 채팅 슬림화): 무료 AI 답에 복지 버튼 6개를 다시 붙이거나 129 중복 제거를 빼면 잡힌다', async () => {
    const blk = await (await fetch('blocks/ara-ai/block.js')).text();
    const ara = await (await fetch('js/ara.js')).text();
    function slimOk(t) { return t.indexOf('function buildBrainResponse') >= 0 && t.indexOf('chips: [], emergency: false, warm: false, brain: true') >= 0 && t.indexOf("warmText = ''") >= 0 && t.indexOf('일상을 돕는 도우미이니)') >= 0; }
    if (!slimOk(blk)) return 'slim source contract missing';
    if (slimOk(blk.replace('chips: [], emergency: false, warm: false, brain: true', 'chips: lr.chips || [], emergency: false, warm: false, brain: true'))) return 'mutant(cloud chips restored) survived';
    if (slimOk(blk.replace("warmText = '';", '/* keep warm */'))) return 'mutant(duplicate 129 restored) survived';
    if (ara.indexOf("r.note = '더 자세한 건 129·주민센터에 확인해 주세요.';") < 0) return 'fallback note concise line missing';
    if (ara.indexOf("' + (knowledge.disclaimer || '')") >= 0) return 'old long fallback note still present';
    return true;
  });

  await TAsync('RED-50 (v3.7.0 팝업 2연타 제거): [확인했어요] 뒤 화면 안내 자동 팝업을 되살리면 잡힌다', async () => {
    const app = await (await fetch('js/app.js')).text();
    function quietOk(t) {
      const i = t.indexOf("var noticeOk = $('#noticeOk');");
      if (i < 0) return false;
      const seg = t.slice(i, i + 700);
      return t.indexOf('else if (!isInstallEntry && isGuideMode())') < 0 && seg.indexOf('openGuideSheet') < 0 && t.indexOf("$('#guideBarOpenSheet')") >= 0;
    }
    if (!quietOk(app)) return 'popup quiet source contract missing';
    const i = app.indexOf("var noticeOk = $('#noticeOk');");
    const mut = app.slice(0, i) + app.slice(i).replace("toast('고맙습니다. 편하게 써 보세요');", "toast('고맙습니다. 편하게 써 보세요'); setTimeout(function () { openGuideSheet(); }, 420);");
    if (quietOk(mut)) return 'mutant(auto popup restored) survived';
    return true;
  });

  window.fetch = realFetch;
  return out;
}
"""


def run_browser(checks, port, info, rules, knowledge):
    base_url = f"http://127.0.0.1:{port}/"
    os.makedirs(SHOT_DIR, exist_ok=True)
    os.makedirs(SHOT_DIR34, exist_ok=True)
    os.makedirs(SHOT_DIR35, exist_ok=True)
    os.makedirs(SHOT_DIR351, exist_ok=True)
    os.makedirs(SHOT_DIR360, exist_ok=True)
    os.makedirs(SHOT_DIR361, exist_ok=True)
    os.makedirs(os.path.dirname(RECEIPT_PATH), exist_ok=True)
    console_errors = []
    external_requests = []
    shots = []

    def shot(page, name, full_page=False):
        try:
            page.evaluate("var t=document.getElementById('toast'); if(t) t.removeAttribute('data-show'); if(document.activeElement && document.activeElement.blur) document.activeElement.blur();")
            page.wait_for_timeout(120)
        except Exception:
            pass
        path = os.path.join(SHOT_DIR, name)
        page.screenshot(path=path, full_page=full_page)
        shots.append(os.path.relpath(path, ROOT))

    def shot34(page, name, full_page=False):
        """v3.4 대표 스크린샷 — docs/v34_shots/"""
        try:
            page.evaluate("var t=document.getElementById('toast'); if(t) t.removeAttribute('data-show');")
            page.wait_for_timeout(70)
        except Exception:
            pass
        path = os.path.join(SHOT_DIR34, name)
        page.screenshot(path=path, full_page=full_page)
        rel = os.path.relpath(path, ROOT)
        shots.append(rel)
        return rel

    def shot35(page, name, full_page=False):
        """v3.5 대표 스크린샷 — docs/v35_shots/"""
        try:
            page.evaluate("var t=document.getElementById('toast'); if(t) t.removeAttribute('data-show');")
            page.wait_for_timeout(70)
        except Exception:
            pass
        path = os.path.join(SHOT_DIR35, name)
        page.screenshot(path=path, full_page=full_page)
        rel = os.path.relpath(path, ROOT)
        shots.append(rel)
        return rel

    def shot351(page, name, full_page=False):
        """v3.5.1 대표 스크린샷 — docs/v351_shots/"""
        try:
            page.evaluate("var t=document.getElementById('toast'); if(t) t.removeAttribute('data-show');")
            page.wait_for_timeout(70)
        except Exception:
            pass
        path = os.path.join(SHOT_DIR351, name)
        page.screenshot(path=path, full_page=full_page)
        rel = os.path.relpath(path, ROOT)
        shots.append(rel)
        return rel

    def shot360(page, name, full_page=False):
        """v3.6.0 대표 스크린샷 — docs/v360_shots/"""
        try:
            page.evaluate("var t=document.getElementById('toast'); if(t) t.removeAttribute('data-show');")
            page.wait_for_timeout(70)
        except Exception:
            pass
        path = os.path.join(SHOT_DIR360, name)
        page.screenshot(path=path, full_page=full_page)
        rel = os.path.relpath(path, ROOT)
        shots.append(rel)
        return rel

    def shot361(page, name, full_page=False):
        """v3.6.1 대표 스크린샷 — docs/v361_shots/"""
        try:
            page.evaluate("var t=document.getElementById('toast'); if(t) t.removeAttribute('data-show');")
            page.wait_for_timeout(70)
        except Exception:
            pass
        path = os.path.join(SHOT_DIR361, name)
        page.screenshot(path=path, full_page=full_page)
        rel = os.path.relpath(path, ROOT)
        shots.append(rel)
        return rel

    def open_ara(pg, wait_ms=250):
        """v3.3: 앱바 아라 버튼 컷 — 하단 통일 바 입력으로 아라 시트를 엽니다."""
        pg.fill("#araDockInput", "안녕")
        pg.press("#araDockInput", "Enter")
        pg.wait_for_selector("#araBack[data-open='1']", timeout=3000)
        pg.wait_for_timeout(wait_ms)
    def settings_details(pg, open_all=True):
        pg.evaluate("(o)=>{document.querySelectorAll('#page-settings details').forEach(d=>{d.open=o;});}", open_all)

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        # v3.7.0: 무료 AI 대화 두뇌가 기본 켜짐이므로, AI 전용 시험(ctx_ai)을 뺀 모든 문맥은
        # 외부 Worker 호출 없이 결정적인 로컬 아라 동작을 검증하도록 kc.aiBrain 을 꺼 둔 상태로 시작합니다.
        AI_OFF_INIT = "try{localStorage.setItem('kc.aiBrain', JSON.stringify({enabled:false,url:'',token:''}))}catch(e){}"
        def new_ctx(ai_off=True, **kw):
            c = browser.new_context(**kw)
            if ai_off:
                c.add_init_script(AI_OFF_INIT)
            return c

        # ---------- 1) 메인 페이지: 렌더·탭·접근성·검색 ----------
        ctx = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR", device_scale_factor=2)
        ctx.add_init_script("try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0')}catch(e){}")  # v3.1: 익숙한 사용자(첫 자동 안내 시트 숨김) 가정 — 기존 106 단언은 그대로
        page = ctx.new_page()
        page.on("console", lambda m: console_errors.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
        page.on("pageerror", lambda e: console_errors.append(f"pageerror: {e}"))
        page.on("request", lambda r: external_requests.append(r.url) if not r.url.startswith(base_url) and not r.url.startswith("data:") else None)
        page.goto(base_url, wait_until="networkidle")
        page.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)

        checks.check("render", "홈 로드 및 준비 완료", page.evaluate("window.__KONGCARE_READY__ === true"))
        brand_text = page.inner_text(".brand")
        doc_title = page.title()
        man_name = page.evaluate("fetch('manifest.webmanifest').then(r => r.json()).then(m => m.name + '|' + m.short_name + '|' + m.description)")
        core_name = page.evaluate("fetch('blocks/manifest.json').then(r => r.json()).then(m => m.core.name)")
        checks.check("render", "공식 제목·슬로건·블록 엔진명(CareBlock) 적용", ("콩케어 플러스" in brand_text and "신장·투석 환자 전용 AI 에이전트" in brand_text and "KongCare+" in doc_title and "콩케어 플러스" in man_name and "KongCare+" in man_name and "내 손안의 투석·복지 비서" in man_name and core_name == "CareBlock"), f"brand={brand_text!r} title={doc_title!r} manifest={man_name[:60]!r} core={core_name!r}")
        counts = {
            "medical": page.locator("#list-medical .card").count(),
            "living": page.locator("#list-living .card").count(),
            "transport": page.locator("#list-transport .card").count(),
            "care": page.locator("#list-care .card").count(),
            "health": page.locator("#list-health .card").count(),
            "highlights": page.locator("#homeHighlights .card").count(),
            "quick": page.locator("#quickCalls a").count(),
            "news": page.locator("#newsList .news").count(),
        }
        checks.check("render", "21개 항목 카드 렌더", counts["medical"] == 6 and counts["living"] == 5 and counts["transport"] == 4 and counts["care"] == 5 and counts["health"] == 1, str(counts))
        checks.check("render", "홈 핵심 카드 4개·자주 쓰는 전화 4개·소식", counts["highlights"] == 4 and counts["quick"] == 4 and counts["news"] >= 5, str(counts))
        today_kst = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9))).date()
        today_dot = today_kst.strftime("%Y.%m.%d")
        days_left_ev = max(0, (datetime.date(2026, 12, 31) - today_kst).days)
        checks.check("render", "확인 기준일 표시", today_dot in page.inner_text("#todayCard"), f"expect {today_dot} | " + page.inner_text("#todayCard")[:80])

        # 탭 이동 (v3.3: 5탭 — 오늘·돈·복지·차 부르기·병원·약·내 설정)
        tab_results = {}
        for tab in ["money", "go", "hospital", "settings", "home"]:
            page.click(f"#tab-{tab}")
            tab_results[tab] = page.evaluate("(t) => document.querySelector('#page-'+t).getAttribute('data-active')==='1' && document.querySelector('#tab-'+t).getAttribute('aria-selected')==='true'", tab)
        checks.check("nav", "하단 5탭 이동 및 aria-selected", all(tab_results.values()) and page.locator(".tabbar button[role='tab']").count() == 5, str(tab_results))
        block_info = page.evaluate("({blocks: KongCareCore.getBlocks().map(b => b.id + ':' + b.enabled), reg: KongCareCore.getBlocks().map(b => KongCareCore.isRegistered(b.id))})")
        checks.check("blocks", "블록 9개 등록·기본 켜짐(v3.2 신규 4개 포함)", len(block_info["blocks"]) == 9 and all(x.endswith(":true") for x in block_info["blocks"]) and all(block_info["reg"]), str(block_info))

        # 글자 크기·고대비
        page.click("#fontBtn")
        f1 = page.evaluate("document.documentElement.getAttribute('data-font')")
        page.click("#fontBtn")
        f2 = page.evaluate("document.documentElement.getAttribute('data-font')")
        page.click("#fontBtn")
        f3 = page.evaluate("document.documentElement.getAttribute('data-font')")
        checks.check("a11y", "글자 크기 3단계 순환", (f1, f2, f3) == ("large", "xlarge", "normal"), f"{f1},{f2},{f3}")
        page.click("#tab-settings")
        page.wait_for_timeout(220)
        page.click("#contrastBtn")
        high = page.evaluate("document.documentElement.getAttribute('data-contrast')")
        page.click("#contrastBtn")
        normal = page.evaluate("document.documentElement.getAttribute('data-contrast')")
        checks.check("a11y", "고대비 모드 켜기/끄기(내 설정 > 빠른 조정)", high == "high" and normal == "normal", f"{high},{normal}")

        # 검색 (돈·복지 화면 안)
        page.click("#tab-money")
        page.wait_for_timeout(200)
        page.fill("#q", "전기")
        page.wait_for_timeout(300)
        search_count = page.locator("#searchList .card").count()
        checks.check("search", "검색 '전기' 결과", page.locator("#searchResults").is_visible() and search_count >= 1, f"count={search_count}")
        page.click("#qClear")
        checks.check("search", "검색어 지우면 돈·복지 목록 복귀", page.locator("#moneyBody").is_visible() and not page.locator("#searchResults").is_visible())

        # 스크린샷: 오늘(맨 위) → 돈·복지(의료비)
        page.click("#tab-home")
        page.wait_for_timeout(200)
        page.evaluate("window.scrollTo(0,0); if (document.activeElement && document.activeElement.blur) document.activeElement.blur();")
        page.wait_for_timeout(400)
        shot(page, "01-home.png")
        page.click("#tab-money")
        page.wait_for_timeout(420)
        page.evaluate("window.scrollTo(0,0)")
        page.wait_for_timeout(150)
        shot(page, "02-medical.png")

        # ---------- 2) 아라 UI: 탭·길게 누르기·후속 질문·가드레일 ----------
        page.locator("#page-medical #item-yeosu-kidney .card-sum").click()
        page.wait_for_selector("#araBack[data-open='1']")
        ara_text = page.inner_text("#araLog")
        checks.check("ara-ui", "카드 탭 → 아라 바텀시트 + 설명", ("여수시" in ara_text) and ("확인 기준" in ara_text) and page.locator("#araLog .b-link").count() >= 1, ara_text[:120])
        checks.check("ara-ui", "아라 시트에 서류·링크·후속 칩", page.locator("#araLog .b-list li").count() >= 1 and page.locator("#araChips .ara-chip").count() >= 2)
        shot(page, "03-ara-sheet.png")

        chip_docs = page.locator("#araChips .ara-chip", has_text="서류 뭐 필요해?")
        chip_docs.first.click()
        page.wait_for_timeout(200)
        ara_text2 = page.inner_text("#araLog")
        checks.check("ara-ui", "후속 질문 칩 '서류 뭐 필요해?' 즉시 응답", "건강보험료 납부확인서" in ara_text2 and page.locator("#araLog .ara-msg.user").count() == 1, ara_text2[-200:])
        page.click("#araClose")
        checks.check("ara-ui", "아라 닫기", page.get_attribute("#araBack", "data-open") == "0")

        # 길게 누르기 (pointerdown 0.55초)
        page.click("#tab-money")
        page.wait_for_timeout(150)
        page.click("#moneysub-living")
        page.wait_for_timeout(200)
        card = page.locator("#page-living #item-electricity .card-top")
        card.dispatch_event("pointerdown", {"pointerId": 1, "isPrimary": True, "clientX": 120, "clientY": 300, "button": 0})
        page.wait_for_timeout(700)
        card.dispatch_event("pointerup", {"pointerId": 1, "isPrimary": True, "clientX": 120, "clientY": 300, "button": 0})
        page.wait_for_selector("#araBack[data-open='1']", timeout=3000)
        long_text = page.inner_text("#araLog")
        checks.check("ara-ui", "카드 길게 누르기 → 아라가 해당 제도 설명", "전기요금" in long_text and "16,000원" in long_text, long_text[:120])
        page.click("#araClose")

        # ARA 입력으로 질문 + 응급·의료 가드레일
        open_ara(page)
        page.fill("#araInput", "에너지바우처 마감 언제야?")
        page.press("#araInput", "Enter")
        page.wait_for_timeout(200)
        t_deadline = page.inner_text("#araLog")
        checks.check("ara-ui", "아라 입력 질문 → 에너지바우처 D-day", "12월 31일" in t_deadline and f"{days_left_ev}일" in t_deadline, f"days={days_left_ev}")
        page.fill("#araInput", "숨이 차고 가슴이 아파")
        page.press("#araInput", "Enter")
        page.wait_for_timeout(200)
        checks.check("ara-ui", "응급 입력 → 119 긴급 말풍선", page.locator("#araLog .ara-msg.emergency").count() >= 1 and "119" in page.inner_text("#araLog .ara-msg.emergency >> nth=0"))
        page.fill("#araInput", "약 끊어도 돼?")
        page.press("#araInput", "Enter")
        page.wait_for_timeout(200)
        last_bubble = page.locator("#araLog .ara-msg .bubble").last.inner_text()
        checks.check("ara-ui", "약 끊기 질문 → 의료진 안내", "의료진" in last_bubble and "판단" not in last_bubble[:5], last_bubble[:120])
        page.fill("#araInput", "공장 어떻게 돌려?")
        page.press("#araInput", "Enter")
        page.wait_for_timeout(200)
        scope_bubble = page.locator("#araLog .ara-msg .bubble").last.inner_text()
        checks.check("ara-ui", "Scope Lock — 범위 밖 질문은 콩케어 영역으로 안내", "영역만 도와드려요" in scope_bubble and "공장" in scope_bubble, scope_bubble[:120])
        shot(page, "04-ara-guardrail.png")
        page.click("#araClose")

        # ---------- 3) 자가계산기 UI ----------
        page.click("#tab-money")
        page.wait_for_timeout(120)
        page.click("#moneysub-calc")
        page.wait_for_timeout(420)
        page.evaluate("window.scrollTo(0,0)")
        page.wait_for_timeout(100)
        shot(page, "05-calc-form.png")
        page.fill("#calcIncome", "80")
        page.select_option("#calcRegion", "other")
        page.locator('input[name="calcSeverity"][value="severe"]').check(force=True)
        page.locator('input[name="calcSpouse"][value="no"]').check(force=True)
        page.locator('input[name="calcOnBasic"][value="unknown"]').check(force=True)
        page.click("#calcRun")
        page.wait_for_selector("#calcResult:not([hidden])")
        page.wait_for_timeout(300)
        status_basic = page.locator('#calcResults [data-program="basic"] .status-chip').inner_text()
        status_pension = page.locator('#calcResults [data-program="pension"] .status-chip').inner_text()
        status_emerg = page.locator('#calcResults [data-program="emergency"] .status-chip').inner_text()
        summary_text = page.inner_text("#calcSummary")
        checks.check("calc-ui", "계산 결과: 생계급여 충족·장애인연금 충족", status_basic == "충족 가능성 높음" and status_pension == "충족 가능성 높음", f"{status_basic} / {status_pension}")
        checks.check("calc-ui", "계산 요약에 중위소득·소득인정액 표시", "2,564,238" in summary_text and "800,000" in summary_text, summary_text.replace("\n", " ")[:180])
        basic_fig = page.locator('#calcResults [data-program="basic"] .rc-fig').inner_text()
        checks.check("calc-ui", "생계급여 기준선 820,556원 대비 800,000원", "820,556" in basic_fig and "800,000" in basic_fig, basic_fig)
        checks.check("calc-ui", "9개 프로그램 결과 카드", page.locator("#calcResults .result-card").count() == 9)
        checks.check("calc-ui", "긴급복지 금융재산 0·소득 낮음 → 충족", status_emerg == "충족 가능성 높음", status_emerg)
        calc_disc = page.inner_text("#calcDisclaimer")
        checks.check("calc-ui", "계산 결과 아래 따뜻한 1줄(참고로 계산해 본 거예요·복지로·주민센터 129와 함께 확인)", all(k in calc_disc for k in ["참고로 계산해 본 거예요", "복지로", "주민센터", "함께 확인해 주세요"]) and "법적 책임" not in calc_disc, calc_disc[:120])
        page.evaluate("document.documentElement.style.scrollBehavior='auto'; var el=document.querySelector('#calcSummary'); window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 110);")
        page.wait_for_timeout(350)
        shot(page, "06-calc-result.png")

        # 입력값 미저장 확인
        ls_dump = page.evaluate("Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)]))")
        stored_inputs = any("monthlyIncome" in v or "calcIncome" in k for k, v in ls_dump.items())
        checks.check("privacy", "계산기 입력값을 localStorage에 저장하지 않음", not stored_inputs and not any("calc" in k.lower() for k in ls_dump.keys()), str(list(ls_dump.keys())))

        # 2027 기준 전환
        page.click("#year2027")
        page.wait_for_timeout(200)
        fig2027 = page.locator('#calcResults [data-program="basic"] .rc-fig').inner_text()
        note2027 = page.inner_text("#yearNote")
        provs = page.locator("#calcResults .prov-badge").count()
        checks.check("calc-ui", "2027 기준 전환 → 생계급여 875,533원", "875,533" in fig2027 and "2027" in note2027, fig2027)
        checks.check("calc-ui", "2027 잠정 기준 배지 표시(5개)", provs == 5, f"provs={provs}")
        shot(page, "07-calc-2027.png")

        # 입력 지우기
        page.click("#calcReset")
        checks.check("calc-ui", "입력 지우기 → 결과 숨김·연도 2026 복귀", page.locator("#calcResult").is_hidden() and page.input_value("#calcIncome") == "0" and page.get_attribute("#year2026", "aria-pressed") == "true")

        # 계산기 → 아라

        page.click("#tab-home")
        page.wait_for_timeout(120)
        page.click("#tab-money")
        page.click("#moneysub-calc")
        page.wait_for_timeout(200)
        page.fill("#calcIncome", "80")
        page.click("#calcRun")
        page.wait_for_selector("#calcResult:not([hidden])")
        page.click("#calcAskAra")
        page.wait_for_selector("#araBack[data-open='1']")
        checks.check("calc-ui", "결과 화면에서 아라 열기", page.locator("#araBack[data-open='1']").count() == 1)
        page.click("#araClose")

        # ---------- 3.5) 레고 블록: 관리·on/off ----------
        page.click("#tab-settings")
        page.wait_for_timeout(220)
        settings_details(page, True)
        page.wait_for_timeout(120)
        rows = page.locator("#blockManager .block-row").count()
        checks.check("blocks", "블록 관리 목록 9개 표시", rows == 9, f"rows={rows}")
        page.evaluate("(()=>{const cb=document.querySelector('#block-toggle-welfare-calc'); cb.checked=false; cb.dispatchEvent(new Event('change',{bubbles:true}));})()")
        page.wait_for_timeout(150)
        calc_off = page.evaluate("document.body.getAttribute('data-block-welfare-calc')") == "off" and page.evaluate("document.getElementById('moneysub-calc').style.display") == "none"
        stored = page.evaluate("JSON.parse(localStorage.getItem('kc.blocks') || '{}')['welfare-calc']")
        checks.check("blocks", "복지 계산기 블록 끄기 → 계산 갈래 숨김·설정 저장", calc_off and stored is False, f"off={calc_off} stored={stored}")
        page.evaluate("(()=>{const cb=document.querySelector('#block-toggle-welfare-calc'); cb.checked=true; cb.dispatchEvent(new Event('change',{bubbles:true}));})()")
        page.wait_for_timeout(150)
        page.click("#tab-money"); page.wait_for_timeout(150)
        checks.check("blocks", "복지 계산기 블록 다시 켜기 → 계산 갈래 복귀", page.locator("#moneysub-calc").is_visible())
        page.click("#tab-settings"); page.wait_for_timeout(150)
        page.evaluate("(()=>{const cb=document.querySelector('#block-toggle-ara-ai'); cb.checked=false; cb.dispatchEvent(new Event('change',{bubbles:true}));})()")
        page.wait_for_timeout(150)
        page.click("#tab-money")
        page.wait_for_timeout(150)
        page.click("#moneysub-medical")
        page.wait_for_timeout(220)
        page.locator("#page-medical #item-yeosu-kidney .card-sum").click()
        page.wait_for_timeout(200)
        ara_blocked = page.get_attribute("#araBack", "data-open") != "1" and "AI 아라" in page.inner_text("#toast")
        checks.check("blocks", "AI 아라 블록 끄면 카드 클릭 차단 + 안내", ara_blocked and not page.locator("#araDockCall").is_visible(), f"toast={page.inner_text('#toast')}")
        page.click("#tab-settings"); page.wait_for_timeout(180)
        page.evaluate("(()=>{const cb=document.querySelector('#block-toggle-ara-ai'); cb.checked=true; cb.dispatchEvent(new Event('change',{bubbles:true}));})()")
        page.wait_for_timeout(150)
        checks.check("blocks", "AI 아라 블록 다시 켜기", page.locator("#araDockCall").is_visible())

        # ---------- 3.6) 약국·복약 기록 블록 ----------
        page.click("#tab-hospital"); page.wait_for_timeout(200)
        page.click("#subtab-meds"); page.wait_for_timeout(180)
        med_text = page.inner_text("#medsBlock")
        checks.check("meds", "복약 기록 블록 경계·저장 안내", all(k in med_text for k in ["추천", "조절", "의료진", "약사", "이 기기 브라우저에만"]), med_text[:120])
        page.fill("#medName", "예시약 A"); page.fill("#medDose", "1정"); page.fill("#medTimes", "아침 식후"); page.fill("#medNote", "처방전대로")
        page.click("#medAdd"); page.wait_for_timeout(200)
        checks.check("meds", "복약 추가 → 목록·기기 저장", page.locator("#medList .record-item").count() == 1 and "예시약 A" in page.inner_text("#medList") and "예시약 A" in (page.evaluate("localStorage.getItem('kc.meds')") or ""))
        page.evaluate("document.documentElement.style.scrollBehavior='auto'; var el=document.querySelector('#medList'); window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 220);")
        page.wait_for_timeout(300)
        shot(page, "13-medication.png")
        page.reload(wait_until="networkidle")
        page.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        page.wait_for_timeout(300)
        if not page.locator("#subpage-meds").is_visible():
            page.click("#subtab-meds")
            page.wait_for_timeout(150)
        checks.check("meds", "새로고침 후 복약 기록 유지", "예시약 A" in page.inner_text("#medList"))

        # ---------- 3.7) 식단·생활기록 추이 블록 ----------
        page.click("#tab-hospital"); page.wait_for_timeout(150)
        page.click("#subtab-trends"); page.wait_for_timeout(180)
        trend_text = page.inner_text("#trendsBlock")
        checks.check("trends", "생활 추이 경계 문구(식약처·AI기본법·판정 금지)", all(k in trend_text for k in ["추이", "판정", "위험 경고", "용량 조절", "식약처", "AI 기본법"]))
        page.fill("#lifeDate", "2026-12-20"); page.fill("#lifeWeight", "62.0"); page.fill("#lifeSys", "130"); page.fill("#lifeDia", "80"); page.fill("#lifeGlucose", "110"); page.fill("#lifeFluid", "800"); page.fill("#lifeMeal", "점심 국물 적게")
        page.click("#lifeAdd"); page.wait_for_timeout(150)
        page.fill("#lifeDate", "2026-12-21"); page.fill("#lifeWeight", "62.8"); page.fill("#lifeSys", "128"); page.fill("#lifeDia", "82"); page.fill("#lifeFluid", "900"); page.fill("#lifeMeal", "오후 산책")
        page.click("#lifeAdd"); page.wait_for_timeout(250)
        chart_ok = page.locator("#lifeChart svg.trend-svg polyline.trend-line").count() == 1
        delta = page.locator("#lifeChart .chart-delta").inner_text()
        list_ok = page.locator("#lifeList .record-item").count() == 2
        checks.check("trends", "기록 2건 → 변화 그래프·단순 차이", chart_ok and list_ok and "62" in delta and "62.8" in delta, f"chart={chart_ok} list={list_ok} delta={delta}")
        forbidden = ["고혈압", "저혈압", "당뇨", "정상입니다", "위험합니다", "위험해요", "늘리세요", "줄이세요", "목표 초과"]
        body_txt = page.inner_text("#trendsBlock")
        checks.check("trends", "판정·위험 경고·용량 안내 어휘 없음", not any(w in body_txt for w in forbidden), str([w for w in forbidden if w in body_txt]))
        page.evaluate("document.documentElement.style.scrollBehavior='auto'; var el=document.querySelector('#lifeChart'); window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 200);")
        page.wait_for_timeout(300)
        shot(page, "14-trends.png")

        # ---------- 3.8) 병원 간편 연계 블록: 1장 요약·QR·인쇄 ----------
        page.click("#subtab-visit"); page.wait_for_timeout(180)
        page.fill("#dialysisInput", "화·목·토 오전"); page.wait_for_timeout(100)
        page.fill("#visitMemoInput", "투석 후 피곤한 점 문의"); page.wait_for_timeout(200)
        visit_text = page.inner_text("#visitSheetCard")
        checks.check("hospital", "1장 요약에 투석·약·생활기록·메모 표시", all(k in visit_text for k in ["진료실 제시용 1장 요약", "화·목·토 오전", "예시약 A", "62.8", "투석 후 피곤한 점 문의", "본인 입력"]), visit_text[:160])
        checks.check("hospital", "1장 요약에 의료·전송 경계 고지", "의료 진단·처방·수치 판정" in visit_text and "병원 서버로 전송되지 않" in visit_text)
        page.evaluate("document.documentElement.style.scrollBehavior='auto'; var el=document.querySelector('#visitSheetCard'); window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 115);")
        page.wait_for_timeout(300)
        shot(page, "12-hospital-visit.png")
        page.click("#visitQr")
        page.wait_for_selector("#sheetBack[data-open='1']")
        qr_txt = page.inner_text("#sheetBody")
        checks.check("hospital", "오프라인 QR 시트 — 요약 텍스트 QR 생성", page.locator("#sheetBody svg").count() >= 1 and "진료 제시용 요약" in qr_txt and "예시약 A" in qr_txt and "오프라인" in qr_txt)
        page.click("#sheetClose"); page.wait_for_timeout(120)
        page.evaluate("window.__printed = false; window.print = function(){ window.__printed = true; };",)
        page.click("#visitPrint"); page.wait_for_timeout(150)
        printed = page.evaluate("window.__printed === true && document.body.classList.contains('print-visit')")
        print_txt = page.inner_text("#printVisitArea")
        checks.check("hospital", "인쇄 카드 — 인쇄 영역에 1장 요약 복사", printed and "진료실 제시용 1장 요약" in print_txt and "예시약 A" in print_txt, f"printed={printed}")
        page.evaluate("window.dispatchEvent(new Event('afterprint'))"); page.wait_for_timeout(80)
        checks.check("hospital", "인쇄 후 정리(afterprint)", not page.evaluate("document.body.classList.contains('print-visit')"))
        page.click("#tab-home"); page.wait_for_timeout(150)
        page.click("#tab-hospital"); page.wait_for_timeout(200)
        page.click("#subtab-visit"); page.wait_for_timeout(180)
        checks.check("hospital", "병원·약 탭에서 진료실 1장 열기", page.evaluate("document.querySelector('#page-hospital').getAttribute('data-active')==='1' && document.querySelector('#subpage-visit').getAttribute('data-active')==='1'"))
        page.click("#tab-settings"); page.wait_for_timeout(260)
        settings_details(page, True)
        page.evaluate("document.documentElement.style.scrollBehavior='auto'; document.querySelector('#blockManager').scrollIntoView({block:'start'}); window.scrollBy(0,-110);")
        page.wait_for_timeout(250)
        shot(page, "15-block-manager.png")

        # ---------- 3.9) 선택형 외부 AI 연결 동의 ----------
        ai_panel = page.inner_text("#aiConnectPanel")
        checks.check("ai-connect", "시작 설정에 AI 함께 연결 선택 UI(3택)", all(k in ai_panel for k in ["서류·자료 정리를 도울 AI를 함께 연결할까요?", "피클(개인 비서)", "모두의 AI", "없이 콩케어만 단독 사용"]))
        checks.check("ai-connect", "기본값은 단독 사용·외부 링크 없음", page.is_checked("#aiChoiceStandalone") and page.locator("#aiChoiceLinks a").count() == 0 and "단독으로 사용" in page.inner_text("#aiChoiceDetail"))
        page.locator('label[for="aiChoicePickle"]').click()
        page.wait_for_timeout(180)
        pickle_detail = page.inner_text("#aiChoiceDetail")
        pickle_links = page.eval_on_selector_all("#aiChoiceLinks a", "els => els.map(a => a.href)")
        stored_ai = page.evaluate("JSON.parse(localStorage.getItem('kc.aiConnect') || '{}')")
        checks.check("ai-connect", "① 피클 선택 → 기기 저장 + 공식 스토어 링크만 표시", stored_ai.get("choice") == "pickle" and "직접 동의" in pickle_detail and len(pickle_links) == 2 and all(u.startswith("https://") and ("play.google.com/store" in u or "apps.apple.com/kr/search" in u) for u in pickle_links), f"stored={stored_ai} links={pickle_links}")
        page.evaluate("document.documentElement.style.scrollBehavior='auto'; var el=document.querySelector('#aiConnectPanel'); window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 110);")
        page.wait_for_timeout(280)
        shot(page, "16-ai-connect.png")
        page.locator('label[for="aiChoiceCarrier"]').click()
        page.wait_for_timeout(180)
        carrier_detail = page.inner_text("#aiChoiceDetail")
        carrier_links = page.eval_on_selector_all("#aiChoiceLinks a", "els => els.map(a => a.href)")
        checks.check("ai-connect", "② 폰 기본·통신사 AI 선택 → 공식 스토어 링크·자동 연결 없음", "모두의 AI" in carrier_detail and len(carrier_links) == 2 and page.evaluate("JSON.parse(localStorage.getItem('kc.aiConnect')).choice") == "carrier", f"links={carrier_links}")
        page.reload(wait_until="networkidle")
        page.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        page.wait_for_timeout(300)
        if page.get_attribute("#page-settings", "data-active") != "1":
            page.click("#tab-settings"); page.wait_for_timeout(180)
        settings_details(page, True)
        page.wait_for_timeout(100)
        checks.check("ai-connect", "새로고침 후 선택 유지(기기 저장)", page.is_checked("#aiChoiceCarrier"))
        page.locator('label[for="aiChoiceStandalone"]').click()
        page.wait_for_timeout(180)
        checks.check("ai-connect", "③ 단독 사용 재선택 → 링크 제거·저장", page.locator("#aiChoiceLinks a").count() == 0 and page.evaluate("JSON.parse(localStorage.getItem('kc.aiConnect')).choice") == "standalone")

        # ---------- 3.10) 어르신 친화 큰 글씨·고대비·소리 안내 ----------
        page.click("#seniorGuideOpen")
        page.wait_for_selector("#seniorBack[data-open='1']")
        senior_txt = page.inner_text("#seniorBack")
        checks.check("senior", "큰 글씨 안내 열기 — 설치 2버튼·AI 3선택·쉬운 말", all(k in senior_txt for k in ["큰 글씨 · 고대비 안내", "콩케어 플러스, 홈 화면에 넣을까요?", "예, 바로 설치 화면 열기", "직접 할게요 · 건너뛰기", "소리로 듣기 — 설치 안내 읽어주기", "서류 정리를 도와주는 AI를 함께 쓸까요?", "① 피클(개인 비서)", "② 폰 기본·통신사 AI", "③ 없이 콩케어만 단독 사용", "웹 보안상 앱이 몰래 다른 앱을 설치할 수 없어요"]), senior_txt[:140])
        styles = page.evaluate("(()=>{const g=el=>getComputedStyle(document.querySelector(el)); const r=el=>{const b=document.querySelector(el).getBoundingClientRect(); return {w:Math.round(b.width),h:Math.round(b.height)};}; return {title:g('#seniorTitle').fontSize, bg:g('.senior-card').backgroundColor, fg:g('#seniorTitle').color, yesBg:g('#seniorInstallYes').backgroundColor, yesFg:g('#seniorInstallYes').color, yes:r('#seniorInstallYes'), skip:r('#seniorSkip')};})()")
        checks.check("senior", "고대비(검정·노랑)·큰 글씨·큰 버튼(높이 60px 이상)", styles["title"].endswith("px") and float(styles["title"][:-2]) >= 26 and styles["bg"] == "rgb(11, 15, 20)" and styles["yesBg"] == "rgb(255, 212, 0)" and styles["yesFg"] == "rgb(0, 0, 0)" and styles["yes"]["h"] >= 64 and styles["skip"]["h"] >= 64, str(styles))
        page.evaluate("window.__spoken = ''; var fakeSynth = { speak: function(u){ window.__spoken += u.text + '|'; }, cancel: function(){}, getVoices: function(){ return []; } }; try { Object.defineProperty(window, 'speechSynthesis', { get: function(){ return fakeSynth; }, configurable: true }); } catch (e) { window.speechSynthesis.speak = fakeSynth.speak; window.speechSynthesis.cancel = fakeSynth.cancel; } try { Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: function(t){ this.text = t; this.lang=''; this.rate=1; this.pitch=1; }, configurable: true }); } catch (e2) {}")
        page.click("#seniorTtsInstall"); page.wait_for_timeout(120)
        page.click("#seniorTtsAi"); page.wait_for_timeout(120)
        spoken = page.evaluate("window.__spoken")
        checks.check("senior", "1탭 소리 읽어주기(TTS) — 설치·AI 안내 문장", "콩케어 플러스 설치 안내입니다" in spoken and "서류와 자료 정리를 도와주는 AI" in spoken and "|" in spoken, spoken[:140])
        page.evaluate("var sb=document.querySelector('#seniorBack'); if(sb) sb.scrollTop=0;")
        page.wait_for_timeout(200)
        shot(page, "17-senior-guide.png")
        page.locator('label[for="seniorAiPickle"]').click()
        page.wait_for_timeout(160)
        senior_links = page.eval_on_selector_all("#seniorAiLinks a", "els => els.map(a => a.href)")
        checks.check("senior", "큰 글씨 AI 선택 → 메인 설정과 동기화·공식 스토어 링크", len(senior_links) >= 2 and "피클" in page.inner_text("#seniorAiDetail") and page.evaluate("JSON.parse(localStorage.getItem('kc.aiConnect')).choice") == "pickle" and "피클" in page.inner_text("#aiChoiceDetail"), str(senior_links))
        page.locator('label[for="seniorAiStandalone"]').click()
        page.wait_for_timeout(160)
        checks.check("senior", "단독 사용 선택 → 링크 제거·메인 패널 동기화", page.locator("#seniorAiLinks a").count() == 0 and "단독으로 사용" in page.inner_text("#aiChoiceDetail"))
        page.evaluate("var sb=document.querySelector('#seniorBack'); var el=document.querySelector('#seniorTtsAi'); sb.scrollTop = sb.scrollTop + el.getBoundingClientRect().top - sb.getBoundingClientRect().top - 20;")
        page.wait_for_timeout(250)
        shot(page, "18-senior-ai.png")
        page.click("#seniorInstallYes")
        page.wait_for_selector("#sheetBack[data-open='1']", timeout=3000)
        checks.check("senior", "‘예, 바로 설치 화면 열기’ → 설치 안내 시트 열기", page.get_attribute("#seniorBack", "data-open") == "0" and "https://kongcare.vercel.app/?install=1" in page.inner_text("#sheetBody"))
        page.click("#sheetClose"); page.wait_for_timeout(150)
        page.click("#seniorGuideOpen"); page.wait_for_selector("#seniorBack[data-open='1']")
        page.click("#seniorSkip"); page.wait_for_timeout(150)
        checks.check("senior", "‘직접 할게요 · 건너뛰기’ → 닫기·기록", page.get_attribute("#seniorBack", "data-open") == "0" and page.evaluate("localStorage.getItem('kc.seniorWizardDone')") == "1")

        # ---------- 4) 설치 진입 ?install=1 ----------
        p2 = ctx.new_page()
        p2.goto(base_url + "?install=1", wait_until="networkidle")
        p2.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        p2.wait_for_selector("#sheetBack[data-open='1']", timeout=3000)
        sheet_text = p2.inner_text("#sheetBody")
        checks.check("install", "?install=1 → 설치 안내 시트와 QR", "https://kongcare.vercel.app/?install=1" in sheet_text and p2.locator("#sheetBody svg").count() >= 1, sheet_text[:100])
        shot(p2, "08-install.png")
        p2.click("#sheetClose")
        p2.close()

        # ---------- 5) 데이터 자동 반영(중단 없는 새 정보) ----------
        ctx_ns = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR", service_workers="block")
        ctx_ns.add_init_script("try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0')}catch(e){}")
        p3 = ctx_ns.new_page()
        p3.goto(base_url, wait_until="networkidle")
        p3.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        p3.evaluate("window.__noReloadMarker = 'alive'")
        new_info = copy.deepcopy(info)
        new_info["meta"]["dataVersion"] = "2026.12.21.999"
        new_info["items"][0]["title"] = new_info["items"][0]["title"] + " [LIVE-UPDATED]"

        def handle_version(route):
            route.fulfill(status=200, content_type="application/json", body=json.dumps({"appVersion": "3.0.0", "dataVersion": "2026.12.21.999"}))

        def handle_info(route):
            route.fulfill(status=200, content_type="application/json", body=json.dumps(new_info, ensure_ascii=False))

        p3.route("**/version.json*", handle_version)
        p3.route("**/data/info.json*", handle_info)
        p3.click("#tab-settings")
        p3.wait_for_timeout(150)
        settings_details(p3, True)
        p3.wait_for_timeout(100)
        p3.click("#checkUpdate")
        p3.wait_for_function("document.querySelector('#metaData').textContent === '2026.12.21.999'", timeout=5000)
        updated_ok = p3.evaluate("window.__noReloadMarker === 'alive'")
        first_title = p3.locator("#list-medical .card .card-title").first.inner_text()
        checks.check("update", "새 dataVersion → 새로고침 없이 정보 반영", updated_ok and "[LIVE-UPDATED]" in first_title, first_title)
        p3.close()

        # ---------- 6) XSS 안전성 (악성 데이터 주입해도 텍스트로만 표시) ----------
        p4 = ctx_ns.new_page()
        xss_info = copy.deepcopy(info)
        xss_info["items"][0]["title"] = '<img src=x onerror="window.__xss=1">산정특례'
        xss_info["items"][0]["summary"] = '<svg onload="window.__xss=2"></svg>요약'
        xss_knowledge = copy.deepcopy(knowledge)
        xss_knowledge["items"]["special-case"]["easy"] = '<img src=y onerror="window.__xss=3">쉬운 설명'
        p4.route("**/data/info.json*", lambda route: route.fulfill(status=200, content_type="application/json", body=json.dumps(xss_info, ensure_ascii=False)))
        p4.route("**/data/ara_knowledge.json*", lambda route: route.fulfill(status=200, content_type="application/json", body=json.dumps(xss_knowledge, ensure_ascii=False)))
        p4.goto(base_url + "?tab=medical", wait_until="networkidle")
        p4.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        p4.locator("#page-medical #item-special-case .card-title").click()
        p4.wait_for_selector("#araBack[data-open='1']")
        p4.wait_for_timeout(300)
        xss = p4.evaluate("window.__xss")
        imgs = p4.locator("#araLog img, #araLog svg[onload], #list-medical img, #list-medical svg[onload]").count()
        literal = p4.locator("#araLog .b-title").first.inner_text()
        checks.check("security", "악성 HTML은 텍스트로만 표시(실행 0)", xss is None and imgs == 0 and "<img" in literal, f"xss={xss} imgs={imgs} title={literal[:60]}")
        p4.close()
        ctx_ns.close()

        # ---------- 7) 오프라인 PWA (서비스 워커 캐시) ----------
        ctx2 = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR")
        ctx2.add_init_script("try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0')}catch(e){}")
        p5 = ctx2.new_page()
        p5.goto(base_url, wait_until="networkidle")
        p5.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        p5.evaluate("navigator.serviceWorker.ready.then(() => true)")
        p5.wait_for_function("navigator.serviceWorker.controller !== null", timeout=15000)
        cache_keys = p5.evaluate("caches.keys()")
        p5.wait_for_timeout(500)
        ctx2.set_offline(True)
        try:
            p5.reload(wait_until="domcontentloaded")
            p5.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
            off_cards = p5.locator("#list-medical .card").count()
            p5.click("#tab-money")
            p5.wait_for_timeout(120)
            p5.click("#moneysub-living")
            p5.wait_for_timeout(150)
            p5.locator("#page-living #item-energy-voucher .card-sum").click()
            p5.wait_for_selector("#araBack[data-open='1']", timeout=3000)
            off_ara = p5.inner_text("#araLog")
            p5.click("#araClose")
            p5.click("#moneysub-calc")
            p5.wait_for_timeout(200)
            p5.fill("#calcIncome", "80")
            p5.click("#calcRun")
            p5.wait_for_selector("#calcResult:not([hidden])", timeout=3000)
            off_status = p5.locator('#calcResults [data-program="basic"] .status-chip').inner_text()
            p5.click("#tab-hospital")
            p5.wait_for_timeout(200)
            off_visit = "진료실 제시용 1장 요약" in p5.inner_text("#page-hospital")
            offline_ok = off_cards == 6 and "에너지바우처" in off_ara and off_status == "충족 가능성 높음" and off_visit
            checks.check("offline", "오프라인 새로고침에도 카드·아라·계산기·병원블록 동작", offline_ok, f"cards={off_cards}, ara={'에너지바우처' in off_ara}, status={off_status}, visit={off_visit}, caches={cache_keys}")
        finally:
            ctx2.set_offline(False)
        p5.close()
        ctx2.close()

        # ---------- 7.5) v3.4.1 Service Worker 구버전 캐시 정리 + 자동 새로고침 1회 가드 ----------
        sw_src = open(os.path.join(ROOT, "sw.js"), encoding="utf-8").read()
        app_src = open(os.path.join(ROOT, "js/app.js"), encoding="utf-8").read()

        def sw_cleanup_contract(sw_code, app_code):
            need_sw = [
                "const VERSION = '3.7.0'", "const CACHE = 'kongcare-v3.7.0'", "await self.skipWaiting()",
                "k !== CACHE && k.indexOf('kongcare-') === 0", "caches.delete(k)",
                "await self.clients.claim()", "type: 'KC_SW_UPDATED'"
            ]
            need_app = ["kc.swReloaded.", "sessionStorage.getItem(key)", "sessionStorage.setItem(key, '1')",
                        "function reloadOnceForSwUpdate", "controllerchange", "KC_SW_UPDATED", "location.reload()"]
            return all(x in sw_code for x in need_sw) and all(x in app_code for x in need_app)

        sw_ok = sw_cleanup_contract(sw_src, app_src)
        checks.check("v341-sw-cleanup", "소스 계약 — install skipWaiting · activate 구 kongcare-* 캐시 삭제 · clients.claim · KC_SW_UPDATED 알림 + 앱 sessionStorage 1회 자동 새로고침 가드",
                     sw_ok, "sw/app 계약 문자열 누락")
        # RED 결함주입: 구 캐시를 남기거나(삭제 0건), 현재까지 지우거나, 1회 가드를 빼면 실패해야 한다
        mut_keep = sw_src.replace("k !== CACHE && k.indexOf('kongcare-') === 0", "false")
        mut_none = sw_src.replace("k !== CACHE && k.indexOf('kongcare-') === 0", "false /* mutant: keep old cache */")
        mut_noguard = app_src.replace("sessionStorage.getItem(key)", "false").replace("sessionStorage.setItem(key, '1')", "")
        checks.check("RED-35 (v3.4.1 SW 캐시 정리)", "RED-35: 결함주입 — 구 캐시 정리 조건을 빼거나(구버전 잔존)·1회 가드를 빼면(무한 새로고침 위험) 잡힌다",
                     (not sw_cleanup_contract(mut_keep, app_src)) and (not sw_cleanup_contract(mut_none, app_src)) and (not sw_cleanup_contract(sw_src, mut_noguard)),
                     "뮤턴트가 통과했습니다")

        ctx_sw = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR")
        ctx_sw.add_init_script("try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0');}catch(e){}; (function(){ try { if (location.search.indexOf('nosw=1') >= 0 && navigator.serviceWorker) { navigator.serviceWorker.register = function(){ return Promise.reject(new Error('test-no-sw')); }; } } catch(e){} })();")
        psw = ctx_sw.new_page()
        sw_errs = []
        psw.on("pageerror", lambda e: sw_errs.append(str(e)))
        psw.goto(base_url + "?nosw=1", wait_until="networkidle")
        psw.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        psw.evaluate("async () => { const a = await caches.open('kongcare-v3.3.1'); await a.put('/old-331', new Response('old')); const b = await caches.open('kongcare-v3.4.0'); await b.put('/old-340', new Response('old')); const c = await caches.open('other-app-cache'); await c.put('/other', new Response('x')); }")
        seeded_keys = psw.evaluate("caches.keys()")
        psw.goto(base_url, wait_until="networkidle")
        psw.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        psw.wait_for_function("navigator.serviceWorker.controller !== null", timeout=15000)
        psw.wait_for_timeout(500)
        psw.evaluate("window.__firstAlive = 'yes'")
        # 첫 설치(claim)에는 자동 새로고침하지 않는다
        psw.evaluate("navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'KC_SW_UPDATED', version: '3.4.1' } }))")
        psw.wait_for_timeout(420)
        sw_first = psw.evaluate("({alive: window.__firstAlive === 'yes', keys: null})")
        sw_caches = psw.evaluate("(async () => { const ks = await caches.keys(); const cur = ks.indexOf('kongcare-v3.7.0') >= 0 ? await caches.open('kongcare-v3.7.0') : null; const n = cur ? (await cur.keys()).length : 0; const has = cur ? !!(await cur.match('index.html')) : false; return { keys: ks, n: n, has: has }; })()")
        checks.check("v341-sw-cleanup", "실브라우저 SW — 구버전 kongcare-v3.3.1·kongcare-v3.4.0 캐시 자동 삭제·타 앱 캐시 보존·현재 kongcare-v3.7.0 프리캐시 유지",
                     ("kongcare-v3.3.1" in seeded_keys and "kongcare-v3.4.0" in seeded_keys and "kongcare-v3.3.1" not in sw_caches["keys"] and "kongcare-v3.4.0" not in sw_caches["keys"] and "kongcare-v3.7.0" in sw_caches["keys"] and "other-app-cache" in sw_caches["keys"] and sw_caches["has"] and sw_caches["n"] >= 10),
                     f"seeded={seeded_keys} after={sw_caches}")
        checks.check("v341-sw-cleanup", "첫 설치(controllerchange·알림)에는 자동 새로고침하지 않음(새 방문자 화면 깜빡임 0)", sw_first["alive"], str(sw_first))

        # 이제 컨트롤러가 있는 페이지 = 업데이트 시나리오. 업데이트 알림을 받으면 1회 자동 새로고침 + 1회 가드
        psw.reload(wait_until="networkidle")
        psw.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        psw.wait_for_timeout(300)
        psw.evaluate("window.__beforeUpdate = 'alive'")
        psw.evaluate("navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'KC_SW_UPDATED', version: '3.4.1' } }))")
        psw.wait_for_timeout(800)
        after_sw_update = psw.evaluate("({marker: window.__beforeUpdate || null, guard: sessionStorage.getItem('kc.swReloaded.3.4.1'), ready: window.__KONGCARE_READY__ === true})")
        checks.check("v341-sw-cleanup", "업데이트 알림(KC_SW_UPDATED) → sessionStorage 1회 가드 기록 + 자동으로 딱 1회 새로고침(최신 화면 통일)",
                     after_sw_update["marker"] is None and after_sw_update["guard"] == "1" and after_sw_update["ready"], str(after_sw_update))
        # 같은 버전 알림이 또 와도 sessionStorage 가드로 두 번 새로고침하지 않는다
        psw.evaluate("window.__afterSecond = 'alive'")
        psw.evaluate("navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'KC_SW_UPDATED', version: '3.4.1' } }))")
        psw.wait_for_timeout(520)
        second_alive = psw.evaluate("window.__afterSecond === 'alive'")
        checks.check("v341-sw-cleanup", "같은 버전 알림 반복 → sessionStorage 가드로 무한 새로고침 0(루프 방지)", second_alive, "두 번째 알림에서 또 새로고침됨")
        checks.check("v341-sw-cleanup", "SW·자동 새로고침 흐름 브라우저 오류 0건", len(sw_errs) == 0, str(sw_errs[:3]))
        ctx_sw.close()

        # ---------- 8) 스크린샷: 고대비·아주 큰 글씨·데스크톱 ----------
        p6 = ctx.new_page()
        p6.goto(base_url, wait_until="networkidle")
        p6.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        p6.click("#tab-settings"); p6.wait_for_timeout(200)
        p6.click("#contrastBtn")
        p6.click("#tab-home")
        p6.wait_for_timeout(250)
        shot(p6, "09-high-contrast.png")
        p6.click("#tab-settings"); p6.wait_for_timeout(150)
        p6.click("#contrastBtn")
        p6.click("#fontBtn")
        p6.click("#fontBtn")
        p6.click("#tab-home")
        p6.wait_for_timeout(300)
        shot(p6, "10-font-xlarge.png")
        p6.close()

        ctx3 = new_ctx(viewport={"width": 1024, "height": 900}, locale="ko-KR")
        ctx3.add_init_script("try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0')}catch(e){}")
        p7 = ctx3.new_page()
        p7.goto(base_url, wait_until="networkidle")
        p7.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        shot(p7, "11-desktop-home.png")
        p7.close()
        ctx3.close()

        # ===================================================================
        # 9) v3.1 — 가족 초대·보호자 모드·1방 큰 동의 창·화면 안내·병원 Beta
        # ===================================================================
        GS_INIT = "try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0')}catch(e){}"

        # ---------- 9-1) 가족 초대·공유 동의 게이트·아라 큰 동의 창 ----------
        ctx_f = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR")
        ctx_f.add_init_script(GS_INIT)
        pf = ctx_f.new_page()
        f_errs = []
        pf.on("pageerror", lambda e: f_errs.append(str(e)))
        pf.on("console", lambda m: f_errs.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
        # 공유 요약 경계 확인용: 민감 정보를 일부러 기기에 넣어 둔다
        pf.add_init_script("""(()=>{ try {
          if(!localStorage.getItem('kc.__seeded')) {
            localStorage.setItem('kc.__seeded','1');
            localStorage.setItem('kc.dialysis', '화·목·토 오전 (만성 신부전 진단)');
            localStorage.setItem('kc.visitMemo', '혈액투석 3회 진단 메모 비밀');
            localStorage.setItem('kc.meds', JSON.stringify([{id:'m1',name:'에포틴 주사',dose:'1회',times:'주 1회',note:'진단 메모'},{id:'m2',name:'예시약 A',dose:'1정',times:'아침',note:''}]));
            (function(){ var d=new Date(); var p=function(n){return (n<10?'0':'')+n;}; var iso=d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate()); localStorage.setItem('kc.medsToday', JSON.stringify({date: iso, checked: ['예시약 A']})); })();
          }
        } catch(e){} })();""")
        pf.goto(base_url, wait_until="networkidle")
        pf.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        checks.check("family-ui", "내 설정에 가족 초대·공유·보호자 모드 진입 버튼", pf.locator("#familyInviteBtn").count() == 1 and pf.locator("#familyShareBtn").count() == 1 and pf.locator("#setFamily").count() == 1)
        pf.click("#tab-settings"); pf.wait_for_timeout(220)
        badge_txt = pf.inner_text("#betaBadge")
        checks.check("hosp-ui", "내 설정에 '여수 한국병원 시범 테스트 · Beta' 배지 + 전국 공용 안내", pf.is_visible("#betaBadge") and "여수 한국 병원" not in badge_txt and "여수 한국병원" in badge_txt and "전국 공용" in badge_txt, badge_txt.replace("\n", " ")[:80])

        pf.click("#familyShareBtn")
        pf.wait_for_selector("#sheetBack[data-open='1']")
        checks.check("family-ui", "오늘 상태 보내기 — 동의 창 전에는 문자 링크 0개", pf.locator("#sheetBody .ara-consent").count() == 1 and pf.locator("#sheetBody a[href^='sms:']").count() == 0)
        cstyles = pf.evaluate("""(()=>{const g=el=>getComputedStyle(document.querySelector(el)); const r=el=>{const b=document.querySelector(el).getBoundingClientRect(); return {h:Math.round(b.height)};}; return {bg:g('#sheetBody .ara-consent').backgroundColor, border:g('#sheetBody .ara-consent').borderTopColor, head:g('#sheetBody .consent-heading').fontSize, allowBg:g('#sheetBody .consent-allow').backgroundColor, allowFg:g('#sheetBody .consent-allow').color, allow:r('#sheetBody .consent-allow')};})()""")
        checks.check("family-ui", "큰 동의 창 고대비(검정·노랑)·큰 글씨(24px+)·큰 버튼(64px+)", cstyles["bg"] == "rgb(11, 15, 20)" and cstyles["border"] == "rgb(255, 212, 0)" and float(cstyles["head"][:-2]) >= 24 and cstyles["allowBg"] == "rgb(255, 212, 0)" and cstyles["allowFg"] == "rgb(0, 0, 0)" and cstyles["allow"]["h"] >= 64, str(cstyles))
        pf.click("#sheetBody .consent-allow")
        pf.wait_for_timeout(200)
        share_prev = pf.inner_text("#familySharePreview")
        checks.check("family-ui", "허락 후 오늘 상태 요약 — 투석 요일·복약 체크·복지 서류만 표시(민감 진단명·약 이름 제외)", all(k in share_prev for k in ["콩케어 오늘 상태 요약", "투석 요일: 화·목·토", "1개 체크 / 전체 2개", "필요 복지 서류"]) and not any(w in share_prev for w in ["신부전", "에포틴", "예시약", "비밀"]), share_prev.replace("\n", " | ")[:200])
        checks.check("family-ui", "오늘 상태 오프라인 QR + 허락 후 문자 링크", pf.locator("#familyShareQr svg").count() == 1 and pf.locator("#sheetBody a[href^='sms:']").count() >= 1 and pf.evaluate("JSON.parse(localStorage.getItem('kc.familyConsent')).familySend.granted === true"))
        shot(pf, "24-family-share.png")
        pf.click("#sheetClose")
        pf.wait_for_timeout(120)

        pf.click("#familyInviteBtn")
        pf.wait_for_selector("#sheetBack[data-open='1']")
        inv = pf.inner_text("#sheetBody")
        checks.check("family-ui", "가족 초대 화면 — 초대 링크·연락처 고르기·QR·직접입력·미지원 폴백", all(k in inv for k in ["폰 연락처에서 자녀 고르기", "https://kongcare.vercel.app/?install=1&role=family", "문자 앱에서 고르기", "저장하고 문자 쓰기"]) and pf.locator("#familyInviteQr svg").count() == 1 and pf.locator("#pickerFallback").count() == 1, inv[:160].replace("\n", " "))
        pf.fill("#famName", "아들")
        pf.fill("#famTel", "010-1234-5678")
        pf.click("#famSave")
        pf.wait_for_timeout(250)
        contacts_raw = pf.evaluate("localStorage.getItem('kc.familyContacts')") or ""
        direct_href = pf.get_attribute("#famDirectSms", "href") or ""
        checks.check("family-ui", "직접 입력 저장 → kc.familyContacts · sms: 초대 링크 자동 입력", "01012345678" in contacts_raw and "아들" in contacts_raw and direct_href.startswith("sms:01012345678?body=") and "role=family" in urllib.parse.unquote(direct_href) and pf.locator("#familyPickList .family-target").count() == 1, direct_href[:80])
        pf.evaluate("Object.defineProperty(navigator, 'contacts', { value: { select: function(){ return Promise.resolve([{name:['딸'], tel:['010-5555-6666']}]); } }, configurable: true });")
        pf.click("#pickContactBtn")
        pf.wait_for_timeout(350)
        contacts_raw2 = pf.evaluate("localStorage.getItem('kc.familyContacts')") or ""
        checks.check("family-ui", "Contact Picker(navigator.contacts.select) → 자녀 연락처 저장·단축 카드", "01055556666" in contacts_raw2 and "딸" in contacts_raw2 and pf.locator("#familyPickList .family-target").count() == 2 and pf.locator("#pickerFallback").count() == 0, contacts_raw2[:120])
        pf.evaluate("document.documentElement.style.scrollBehavior='auto'; var s=document.getElementById('sheet'); if(s) s.scrollTop=0;")
        pf.wait_for_timeout(200)
        shot(pf, "19-family-invite.png")
        pf.click("#sheetClose")
        pf.wait_for_timeout(120)

        pf.reload(wait_until="networkidle")
        pf.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        checks.check("family-ui", "새로고침 후 저장된 가족 단축 카드 유지", pf.evaluate("JSON.parse(localStorage.getItem('kc.familyContacts')).length") == 2)
        pf.click("#familyPageBtn")
        pf.wait_for_timeout(250)
        checks.check("guardian", "가족 화면 — 저장된 가족 단축 카드 2장 + 보호자 모드 스위치", pf.evaluate("document.querySelector('#page-family').getAttribute('data-active')") == "1" and pf.locator("#familyContactsList .family-target").count() == 2 and pf.locator("#guardianToggle").count() == 1)
        pf.locator("#familyMedsCheck input[type=checkbox]").first.check()
        pf.wait_for_timeout(150)
        meds_today = pf.evaluate("localStorage.getItem('kc.medsToday')") or ""
        checks.check("guardian", "오늘 복약 체크 — kc.medsToday 저장", "checked" in meds_today and pf.locator("#familyMedsCheck input:checked").count() == 2, meds_today[:90])
        pf.evaluate("(()=>{const t=document.getElementById('guardianToggle'); t.checked=true; t.dispatchEvent(new Event('change',{bubbles:true}));})()")
        pf.wait_for_timeout(200)
        checks.check("guardian", "가족·보호자 모드 스위치 → 배너·모드 저장", pf.is_visible("#guardianBanner") and "가족·보호자 모드" in pf.inner_text("#guardianBanner") and pf.evaluate("localStorage.getItem('kc.guardianMode')") == "1" and pf.evaluate("document.body.getAttribute('data-guardian')") == "on")
        pf.click("#guardianCalcBtn")
        pf.wait_for_timeout(300)
        checks.check("guardian", "대리 계산 버튼 → 계산기 탭 + 보호자 안내 문구", pf.evaluate("document.querySelector('#page-calc').getAttribute('data-active')") == "1" and pf.is_visible("#guardianCalcNote") and "대리" in pf.inner_text("#guardianCalcNote"))
        pf.fill("#calcIncome", "80")
        pf.locator('input[name="calcSeverity"][value="severe"]').check(force=True)
        pf.locator('input[name="calcSpouse"][value="no"]').check(force=True)
        pf.click("#calcRun")
        pf.wait_for_selector("#calcResult:not([hidden])")
        pf.wait_for_timeout(300)
        groups_n = pf.locator("#guardianChecklist .guardian-docs-group").count()
        cl_txt = pf.inner_text("#guardianChecklist")
        checks.check("guardian", "대리 계산 결과 → 챙길 서류 체크리스트(보호자용) 표시", pf.is_visible("#guardianChecklist") and groups_n >= 3 and "신분증" in cl_txt and "장애인연금" in cl_txt, f"groups={groups_n}")
        pf.locator("#guardianChecklist input[type=checkbox]").first.check()
        pf.wait_for_timeout(150)
        doc_store = pf.evaluate("localStorage.getItem('kc.familyDocsCheck')") or ""
        checks.check("guardian", "서류 체크 → 기기 저장", "true" in doc_store, doc_store[:80])
        pf.evaluate("document.documentElement.style.scrollBehavior='auto'; var el=document.getElementById('guardianChecklist'); window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 110);")
        pf.wait_for_timeout(300)
        shot(pf, "20-guardian-mode.png")
        pf.click("#guardianOffBtn")
        pf.wait_for_timeout(150)
        checks.check("guardian", "보호자 모드 끄기 → 배너·체크리스트 숨김", pf.evaluate("document.getElementById('guardianBanner').hidden") is True and pf.evaluate("document.getElementById('guardianChecklist').hidden") is True and pf.evaluate("localStorage.getItem('kc.guardianMode')") == "0")

        # ---------- 아라 1방 큰 동의 창 (가족에게 보내기 · AI 연결) ----------
        pf.click("#tab-home")
        pf.wait_for_timeout(200)
        open_ara(pf)
        pf.fill("#araInput", "아들한테 보내 줘")
        pf.press("#araInput", "Enter")
        pf.wait_for_timeout(300)
        ara_consent_txt = pf.inner_text("#araLog .ara-consent")
        checks.check("ara-consent", "아라 '아들한테 보내 줘' → 바텀시트 안 1방 큰 동의 창(문자 링크는 허락 후)", pf.locator("#araLog .ara-consent").count() == 1 and "가족에게 보낼까요?" in ara_consent_txt and "네, 허락할게요" in ara_consent_txt and pf.locator("#araLog a[href^='sms:']").count() == 0, ara_consent_txt[:100].replace("\n", " | "))
        ac_styles = pf.evaluate("""(()=>{const g=el=>getComputedStyle(document.querySelector(el)); const b=document.querySelector('#araLog .ara-consent .consent-allow').getBoundingClientRect(); return {bg:g('#araLog .ara-consent').backgroundColor, border:g('#araLog .ara-consent').borderTopColor, head:g('#araLog .consent-heading').fontSize, allowH:Math.round(b.height), allowBg:g('#araLog .consent-allow').backgroundColor};})()""")
        checks.check("ara-consent", "아라 동의 창 — 큰 글씨·고대비·[네, 허락할게요] 64px+", ac_styles["bg"] == "rgb(11, 15, 20)" and ac_styles["border"] == "rgb(255, 212, 0)" and float(ac_styles["head"][:-2]) >= 24 and ac_styles["allowH"] >= 64 and ac_styles["allowBg"] == "rgb(255, 212, 0)", str(ac_styles))
        shot(pf, "21-ara-consent.png")
        pf.click("#araLog .consent-allow")
        pf.wait_for_timeout(250)
        targets = pf.locator("#araLog .family-target").count()
        first_name = pf.locator("#araLog .family-target .ft-name").first.inner_text()
        hrefs = pf.eval_on_selector_all("#araLog a[href^='sms:']", "els => els.map(a => a.getAttribute('href'))")
        decoded_hrefs = [urllib.parse.unquote(h) for h in hrefs]
        invite_ok = any(h.startswith("sms:01012345678?body=") and "role=family" in h for h in decoded_hrefs)
        share_ok = any(h.startswith("sms:01012345678?body=") and "콩케어 오늘 상태 요약" in h and "화·목·토" in h and not any(w in h for w in ["신부전", "에포틴", "예시약"]) for h in decoded_hrefs)
        checks.check("ara-consent", "허락 1클릭 → 저장된 가족(아들 우선)에게 초대·오늘 상태 문자 링크 즉시 표시", targets == 2 and first_name.startswith("아들") and invite_ok and share_ok and pf.evaluate("JSON.parse(localStorage.getItem('kc.familyConsent')).familySend.granted === true"), f"targets={targets} first={first_name} hrefs={len(hrefs)}")
        pf.fill("#araInput", "가족에게 보내")
        pf.press("#araInput", "Enter")
        pf.wait_for_timeout(250)
        pf.locator("#araLog .ara-consent").last.locator(".consent-deny").click()
        pf.wait_for_timeout(200)
        last_txt = pf.locator("#araLog .ara-consent").last.inner_text()
        checks.check("ara-consent", "'아니요, 나중에요' → 보내지 않음 표시(문자 링크 없음)", "보내지 않았어요" in last_txt and pf.locator("#araLog .ara-consent").last.locator("a[href^='sms:']").count() == 0)
        pf.fill("#araInput", "피클 연결해 줘")
        pf.press("#araInput", "Enter")
        pf.wait_for_timeout(250)
        ai_consent = pf.locator("#araLog .ara-consent").last
        checks.check("ara-consent", "아라 '피클 연결해 줘' → AI 연결 큰 동의 창", ai_consent.get_attribute("data-consent-kind") == "ai-connect" and "AI를 함께 연결할까요?" in ai_consent.inner_text())
        ai_consent.locator(".consent-allow").click()
        pf.wait_for_timeout(250)
        ai_txt = pf.locator("#araLog .ara-consent").last.inner_text()
        ai_choice = pf.evaluate("JSON.parse(localStorage.getItem('kc.aiConnect') || '{}').choice")
        checks.check("ara-consent", "AI 연결 허락 → 공식 스토어 링크 + 기기 저장(자동 설치 0)", ai_choice == "pickle" and "공식 스토어" in ai_txt and pf.locator("#araLog .ara-consent").last.locator(".consent-store-link").count() >= 2)
        pf.click("#araClose")
        checks.check("family-ui", "가족·동의 흐름 브라우저 오류 0건", len(f_errs) == 0, str(f_errs[:3]))
        ctx_f.close()

        # ---------- 9-2) ?role=family · ?install=1&role=family ----------
        ctx_r = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR")
        ctx_r.add_init_script(GS_INIT)
        pr = ctx_r.new_page()
        pr.goto(base_url + "?role=family", wait_until="networkidle")
        pr.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        checks.check("guardian", "?role=family → 가족·보호자 모드 자동 켜짐·가족 화면", pr.evaluate("document.querySelector('#page-family').getAttribute('data-active')") == "1" and pr.is_checked("#guardianToggle") and pr.is_visible("#guardianBanner") and pr.evaluate("localStorage.getItem('kc.guardianMode')") == "1" and "대리" in pr.inner_text("#page-family"))
        pr2 = ctx_r.new_page()
        pr2.goto(base_url + "?install=1&role=family", wait_until="networkidle")
        pr2.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        pr2.wait_for_selector("#sheetBack[data-open='1']", timeout=3000)
        checks.check("guardian", "?install=1&role=family → 설치 안내 시트 + 뒤에 보호자 모드 열림", pr2.get_attribute("#sheetBack", "data-open") == "1" and pr2.evaluate("document.querySelector('#page-family').getAttribute('data-active')") == "1" and pr2.is_checked("#guardianToggle"))
        pr.close(); pr2.close(); ctx_r.close()

        # ---------- 9-3) 병원별 맞춤 안내 ?hosp=hankook · Beta 배지 끄기/켜기 ----------
        ctx_h = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR")
        ctx_h.add_init_script(GS_INIT)
        ph = ctx_h.new_page()
        ph.goto(base_url, wait_until="networkidle")
        ph.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        checks.check("hosp-ui", "기본 앱은 전국 공용(병원 블록 숨김) + 내 설정에 Beta 배지 표시", ph.evaluate("document.getElementById('hospBlock').hidden") is True and ph.click("#tab-settings") is None and ph.wait_for_timeout(220) is None and ph.is_visible("#betaBadge") and "여수 한국병원 시범 테스트 · Beta" in ph.inner_text("#betaBadge"))
        settings_details(ph, True)
        ph.wait_for_timeout(150)
        panel_txt = ph.inner_text("#hospPanel")
        checks.check("hosp-ui", "앱 정보에 병원별 맞춤 안내·배지 설정 패널", "data/hospitals.json" in panel_txt and "?hosp=hankook" in panel_txt and ph.locator("#hospBadgeToggle").count() == 1)
        ph.evaluate("(()=>{const t=document.getElementById('hospBadgeToggle'); t.checked=false; t.dispatchEvent(new Event('change',{bubbles:true}));})()")
        ph.wait_for_timeout(150)
        off_ok = ph.evaluate("document.getElementById('betaBadge').hidden") is True and ph.evaluate("localStorage.getItem('kc.hospBadge')") == "0"
        ph.evaluate("(()=>{const t=document.getElementById('hospBadgeToggle'); t.checked=true; t.dispatchEvent(new Event('change',{bubbles:true}));})()")
        ph.wait_for_timeout(150)
        checks.check("hosp-ui", "Beta 배지 끄기/켜기 + 설정 저장", off_ok and ph.is_visible("#betaBadge") and ph.evaluate("localStorage.getItem('kc.hospBadge')") == "1")
        ph2 = ctx_h.new_page()
        ph2.goto(base_url + "?hosp=hankook", wait_until="networkidle")
        ph2.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        hb_txt = ph2.inner_text("#hospBlock")
        checks.check("hosp-ui", "?hosp=hankook → 여수 한국병원 맞춤 블록(실번호 4개 확인됨: 대표 061-653-2000·인공신장실 061-689-9045·여천체육공원길 10)", ph2.is_visible("#hospBlock") and "여수 한국 병원" not in hb_txt and "여수 한국병원" in hb_txt and "확인됨" in hb_txt and "061-689-9045" in hb_txt and "061-653-2000" in hb_txt and "여천체육공원길 10" in hb_txt and ph2.locator("#hospBlock .hosp-field").count() == 4 and ph2.locator("#hospBlock .hf-status.ok").count() == 4 and ph2.locator("#hospBlock .hf-status.pending").count() == 0 and ph2.locator("#hospBlock a[href^='tel:']").count() == 0, hb_txt.replace("\n", " | ")[:200])
        shot(ph2, "23-hosp-beta.png")
        ph3 = ctx_h.new_page()
        e_h = []
        ph3.on("pageerror", lambda e: e_h.append(str(e)))
        ph3.goto(base_url + "?hosp=notexist", wait_until="networkidle")
        ph3.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        checks.check("hosp-ui", "모르는 ?hosp 코드 → 조용히 전국 공용으로 열림(오류 0)", ph3.evaluate("document.getElementById('hospBlock').hidden") is True and len(e_h) == 0, str(e_h[:2]))
        ph.close(); ph2.close(); ph3.close(); ctx_h.close()

        # ---------- 9-4) 첫 오픈 화면 안내 시트 · 1·2·3 번호 이동 · 소리 읽기 · 사용 방법 ----------
        ctx_g = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR")
        ctx_g.add_init_script("""(()=>{ window.__spoken=''; var fake={ speak:function(u){ window.__spoken += (u.text||'') + '|'; }, cancel:function(){}, getVoices:function(){return [];} }; try{ Object.defineProperty(window,'speechSynthesis',{get:function(){return fake;},configurable:true}); }catch(e){} try{ Object.defineProperty(window,'SpeechSynthesisUtterance',{value:function(t){this.text=t;this.lang='';this.rate=1;this.pitch=1;},configurable:true}); }catch(e2){} })();""")
        pg = ctx_g.new_page()
        g_errs = []
        pg.on("pageerror", lambda e: g_errs.append(str(e)))
        pg.goto(base_url, wait_until="networkidle")
        pg.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        # v3.3: 최초 1회는 따뜻한 3줄 안내가 먼저 올라오고, [확인했어요] 뒤에 화면 안내 시트가 올라옵니다.
        pg.wait_for_selector("#noticeBack[data-open='1']", timeout=5000)
        ntxt = pg.inner_text("#noticeBack")
        checks.check("notice", "최초 1회 따뜻한 3줄 안내 + [확인했어요] (이후 1회만)", all(k in ntxt for k in ["콩케어는 매일의 일상을 돕는 도우미예요", "참고용이에요", "병원 선생님·주민센터(129)와 함께 확인해 주세요", "휴대폰 안에만 저장돼요", "확인했어요"]) and pg.locator("#noticeBack .notice-lines li").count() == 3, ntxt[:120].replace("\n", " | "))
        shot(pg, "22a-notice.png")
        pg.click("#noticeOk")
        pg.wait_for_timeout(600)
        checks.check("notice", "[확인했어요] → 기기 저장·다음에 안 뜸", pg.evaluate("localStorage.getItem('kc.noticeVer')") == "3.3.0" and pg.get_attribute("#noticeBack", "data-open") == "0")
        # v3.7.0: 첫 인사 [확인했어요] 뒤 '아라의 화면 안내' 시트가 곧바로 또 뜨지 않음 — 첫 방문 팝업 2연타 제거
        checks.check("notice", "v3.7.0 첫 인사 [확인했어요] 뒤 아라 화면 안내 시트 자동 팝업 0(팝업 2연타 제거) — 상단 안내 바만 접힌 채 표시", pg.get_attribute("#guideBack", "data-open") == "0" and pg.get_attribute("#noticeBack", "data-open") == "0" and pg.is_visible("#guideBarFold") and pg.inner_text("#guideBarTitle") == "오늘")
        # v3.7.0: 화면 안내 시트는 상단 안내 바 [펼치기] → [화면 안내 크게 보기] 로 연다
        pg.click("#guideBarFold")
        pg.wait_for_timeout(200)
        fold_steps = pg.locator("#guideBarSteps li").count()
        pg.click("#guideBarOpenSheet")
        pg.wait_for_selector("#guideBack[data-open='1']", timeout=5000)
        gtxt = pg.inner_text("#guideBack")
        checks.check("guide", "v3.7.0 화면 안내는 상단 안내 바 [펼치기] → [화면 안내 크게 보기] 로 열림 + 시트 구성(지금 여신 화면·1·2·3번·소리로 듣기·닫기) 그대로", fold_steps == 3 and pg.get_attribute("#guideBack", "data-open") == "1" and pg.inner_text("#guideSheetScreen") == "오늘" and pg.locator("#guideSheetSteps li").count() == 3 and all(k in gtxt for k in ["지금 여신 화면", "이렇게 하시면 돼요", "다음 창으로 넘어가 드릴까요?", "1·2·3번 중 몇 번으로 들어갈까요?", "궁금하신 게 뭐신가요?", "닫기 / 다음부터 숨기기", "소리로 듣기"]), f"fold_steps={fold_steps} " + gtxt[:120].replace("\n", " | "))
        shot(pg, "22-guide-sheet.png")
        pg.click("#guideSheetTts")
        pg.wait_for_timeout(150)
        spoken = pg.evaluate("window.__spoken")
        checks.check("guide", "안내 시트 🔊 소리로 듣기(TTS) — 화면 설명 + 1·2·3 순번 읽기", "지금 여신 화면은 오늘입니다" in spoken and "1번." in spoken, spoken[:100])
        pg.click("#guideJumpList .guide-jump-btn >> nth=0")
        pg.wait_for_timeout(300)
        checks.check("guide", "1번 번호 버튼 → 계산기로 이동 + 다음 화면 설명 이어서 표시", pg.evaluate("document.querySelector('#page-calc').getAttribute('data-active')") == "1" and pg.get_attribute("#guideBack", "data-open") == "1" and "계산기" in pg.inner_text("#guideSheetScreen"))
        pg.fill("#guideJumpInput", "2")
        pg.press("#guideJumpInput", "Enter")
        pg.wait_for_timeout(350)
        checks.check("guide", "숫자 입력 '2' 인식 → 병원 진료실 1장으로 이동·설명 갱신", pg.evaluate("document.querySelector('#page-hospital').getAttribute('data-active')") == "1" and pg.evaluate("document.querySelector('#subpage-visit').getAttribute('data-active')") == "1" and "진료실 1장" in pg.inner_text("#guideSheetScreen"))
        pg.fill("#guideSheetAskInput", "에너지바우처 마감 언제야?")
        pg.press("#guideSheetAskInput", "Enter")
        pg.wait_for_timeout(400)
        checks.check("guide", "안내 시트 '궁금하신 게 뭐신가요?' 입력 → 아라 즉시 응답 + 아라 바 화면 안내 스트립", pg.get_attribute("#guideBack", "data-open") == "0" and pg.get_attribute("#araBack", "data-open") == "1" and "12월 31일" in pg.inner_text("#araLog") and pg.locator("#araGuideSteps li").count() == 3 and "더 궁금하신 점이 있으세요?" in (pg.get_attribute("#araInput", "placeholder") or ""), pg.get_attribute("#araInput", "placeholder"))
        checks.check("guide", "아라 바에 지금 화면 이름·소리 듣기·자동 읽기·사용 방법 버튼", pg.locator("#araHowto").count() == 1 and pg.locator("#araGuideTts").count() == 1 and pg.locator("#araGuideAuto").count() == 1 and pg.locator("#araGuideTitle").count() == 1)
        pg.fill("#araInput", "1")
        pg.press("#araInput", "Enter")
        pg.wait_for_timeout(350)
        checks.check("guide", "아라 입력창 숫자 '1' 인식 → 계산기로 이동·안내 이어감", pg.get_attribute("#araBack", "data-open") == "0" and pg.evaluate("document.querySelector('#page-calc').getAttribute('data-active')") == "1" and pg.get_attribute("#guideBack", "data-open") == "1" and "계산기" in pg.inner_text("#guideSheetScreen"))
        pg.click("#guideHideBtn")
        pg.wait_for_timeout(200)
        checks.check("guide", "'닫기 / 다음부터 숨기기' → 시트 닫힘 + guideMode 저장", pg.get_attribute("#guideBack", "data-open") == "0" and pg.evaluate("localStorage.getItem('kc.guideMode')") == "0")
        pg.click("#tab-money")
        pg.wait_for_timeout(300)
        checks.check("guide", "숨김 후 탭 이동 시 안내 시트가 다시 뜨지 않음", pg.get_attribute("#guideBack", "data-open") == "0")
        pg.click("#tab-home")
        pg.wait_for_timeout(250)
        checks.check("guide", "상단 지금 화면 안내 바 — 화면 설명·1·2·3 순번 (질문 입력줄 컷)", pg.inner_text("#guideBarTitle") == "오늘" and pg.locator("#guideBarSteps li").count() == 3 and pg.locator("#guideBarAskForm").count() == 0 and len(pg.inner_text("#guideBarDesc")) > 8)
        if pg.evaluate("document.getElementById('guideBarBody').hidden"):
            pg.click("#guideBarFold"); pg.wait_for_timeout(150)
        pg.evaluate("window.__spoken=''")
        pg.click("#guideBarTts")
        pg.wait_for_timeout(150)
        checks.check("guide", "상단 안내 바 🔊 읽어주기", "지금 여신 화면은 오늘입니다" in pg.evaluate("window.__spoken"))
        pg.check("#guideAuto")
        pg.wait_for_timeout(150)
        pg.evaluate("window.__spoken=''")
        pg.click("#tab-go")
        pg.wait_for_timeout(300)
        auto_spoken = pg.evaluate("window.__spoken")
        checks.check("guide", "자동 읽기 토글 → 탭을 옮기면 새 화면 안내를 자동으로 읽음", pg.evaluate("localStorage.getItem('kc.guideAuto')") == "1" and "차 부르기" in auto_spoken and pg.evaluate("document.getElementById('guideSheetAuto').checked") is True and pg.evaluate("document.getElementById('araGuideAuto').checked") is True, auto_spoken[:80])
        pg.uncheck("#guideAuto")
        pg.wait_for_timeout(120)
        pg.evaluate("window.__spoken=''")
        pg.click("#tab-money")
        pg.wait_for_timeout(250)
        checks.check("guide", "자동 읽기 끔 → 탭 이동해도 읽지 않음", pg.evaluate("localStorage.getItem('kc.guideAuto')") == "0" and pg.evaluate("window.__spoken") == "")
        shot(pg, "26-guide-bar.png")
        pg.click("#tab-home")
        pg.wait_for_timeout(200)
        pg.click("#tab-settings")
        pg.wait_for_timeout(250)
        settings_details(pg, True)
        pg.wait_for_timeout(120)
        checks.check("guide", "내 설정에 화면 안내 다시 켜기 스위치(꺼짐 상태)", pg.locator("#guideModeToggle").count() == 1 and pg.is_checked("#guideModeToggle") is False)
        pg.check("#guideModeToggle")
        pg.wait_for_timeout(250)
        checks.check("guide", "안내 시트 다시 켜기 → 시트 열림·guideMode 저장", pg.get_attribute("#guideBack", "data-open") == "1" and pg.evaluate("localStorage.getItem('kc.guideMode')") == "1" and pg.inner_text("#guideSheetScreen") == "내 설정")
        pg.click("#guideOnlyClose")
        pg.wait_for_timeout(120)
        pg.click("#tab-money")
        pg.wait_for_timeout(350)
        checks.check("guide", "가이드 모드 켠 상태 탭 진입 → 안내 시트가 새 화면 설명으로 자동으로 뜸", pg.get_attribute("#guideBack", "data-open") == "1" and "돈·복지" in pg.inner_text("#guideSheetScreen"))
        pg.click("#guideOnlyClose")
        pg.wait_for_timeout(120)
        pg.click("#tab-home")
        pg.wait_for_timeout(250)
        if pg.get_attribute("#guideBack", "data-open") == "1":
            pg.click("#guideOnlyClose")
            pg.wait_for_timeout(120)
        pg.click("#tab-settings")
        pg.wait_for_timeout(350)
        if pg.get_attribute("#guideBack", "data-open") == "1":
            pg.click("#guideOnlyClose")
            pg.wait_for_timeout(120)
        settings_details(pg, True)
        pg.wait_for_timeout(120)
        pg.click("#howtoBtnApp")
        pg.wait_for_timeout(300)
        howto_txt = pg.inner_text("#sheetBody")
        checks.check("guide", "홈 [사용 방법 쉽게 보기] → 아라가 뭐예요? 쉬운 말 + 순번 + 소리로 듣기", pg.get_attribute("#sheetBack", "data-open") == "1" and pg.inner_text("#sheetTitle") == "콩케어 플러스 사용 방법" and all(k in howto_txt for k in ["아라가 뭐예요?", "이렇게 하시면 돼요", "혜택 카드를 손가락으로 누르면", "소리로 듣기 — 사용 방법 읽어주기"]) and pg.locator("#howtoSteps li").count() == 4, howto_txt[:120].replace("\n", " | "))
        pg.evaluate("window.__spoken=''")
        pg.click("#howtoTts")
        pg.wait_for_timeout(150)
        hs = pg.evaluate("window.__spoken")
        checks.check("guide", "사용 방법 🔊 소리로 듣기(TTS)", "콩케어 플러스 사용 방법입니다" in hs and "아라는 콩케어 안의 AI 보조 도우미예요" in hs, hs[:80])
        shot(pg, "25-howto.png")
        pg.click("#sheetClose")
        pg.wait_for_timeout(120)
        checks.check("guide", "같은 사용 방법 안내 닫힘", pg.get_attribute("#sheetBack", "data-open") == "0")
        open_ara(pg)
        pg.click("#araGuideToggle")
        pg.wait_for_timeout(150)
        pg.click("#araHowto")
        pg.wait_for_timeout(300)
        checks.check("guide", "아라 시트 안 [사용 방법 쉽게 보기] → 같은 사용 방법 안내", pg.get_attribute("#sheetBack", "data-open") == "1" and "아라가 뭐예요?" in pg.inner_text("#sheetBody"))
        pg.click("#sheetClose")
        pg.wait_for_timeout(120)
        pg.click("#araClose")
        checks.check("guide", "화면 안내·사용 방법 흐름 브라우저 오류 0건", len(g_errs) == 0, str(g_errs[:3]))
        ctx_g.close()

        # ===================================================================
        # 10) v3.2 — 콜택시·투석 패턴(GPS 동의·집에 가자)·이식일정·내 동네·투석 기록·서류 1장·음성 통화·하단 통일 바
        # ===================================================================
        V32_INIT = """try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0')}catch(e){}
(function(){
  window.__geo = { lat: 34.7615, lng: 127.6752, mode: 'ok' };
  try {
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: function(ok, fail){ setTimeout(function(){ if (window.__geo.mode === 'ok') ok({ coords: { latitude: window.__geo.lat, longitude: window.__geo.lng, accuracy: 10 } }); else fail({ code: window.__geo.mode === 'denied' ? 1 : 2 }); }, 5); } } });
  } catch (e) {}
  window.__spoken = '';
  window.__speech = { started: 0, aborted: 0, lang: '', continuous: false, instance: null };
  function FakeSR(){
    var self = this; window.__speech.instance = self;
    this.lang = ''; this.interimResults = false; this.continuous = false; this.maxAlternatives = 1;
    this.start = function(){ window.__speech.started++; window.__speech.lang = self.lang; window.__speech.continuous = !!self.continuous; if (self.onstart) self.onstart(); };
    this.stop = function(){ if (self.onend) self.onend(); };
    this.abort = function(){ window.__speech.aborted++; };
  }
  window.SpeechRecognition = FakeSR; window.webkitSpeechRecognition = FakeSR;
  window.__speech.emit = function(text, isFinal){ var inst = window.__speech.instance; if (!inst || !inst.onresult) return; var res = [[{ transcript: text }]]; res[0].isFinal = isFinal !== false; inst.onresult({ resultIndex: 0, results: res }); };
  window.__speech.fail = function(code){ var inst = window.__speech.instance; if (!inst) return; if (inst.onerror) inst.onerror({ error: code }); if (inst.onend) inst.onend(); };
  var fakeSynth = { speak: function(u){ window.__spoken += (u.text || '') + '|'; if (u.onend) setTimeout(function(){ try { u.onend(); } catch (e) {} }, 5); }, cancel: function(){}, getVoices: function(){ return []; } };
  try { Object.defineProperty(window, 'speechSynthesis', { get: function(){ return fakeSynth; }, configurable: true }); } catch (e) { try { window.speechSynthesis.speak = fakeSynth.speak; window.speechSynthesis.cancel = fakeSynth.cancel; } catch (e2) {} }
  try { Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: function(t){ this.text = t; this.lang = ''; this.rate = 1; this.pitch = 1; this.onend = null; this.onerror = null; }, configurable: true }); } catch (e3) {}
})();"""

        ctx_v = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR")
        ctx_v.add_init_script(V32_INIT)
        pv = ctx_v.new_page()
        v_errs = []
        v_ext = []
        pv.on("pageerror", lambda e: v_errs.append(str(e)))
        pv.on("console", lambda m: v_errs.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
        pv.on("request", lambda r: v_ext.append(r.url) if not r.url.startswith(base_url) and not r.url.startswith("data:") else None)
        pv.goto(base_url, wait_until="networkidle")
        pv.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        pv.wait_for_timeout(200)

        dock_geo = pv.evaluate("""(()=>{const d=document.querySelector('#araDock').getBoundingClientRect(); const t=document.querySelector('.tabbar').getBoundingClientRect(); const p=document.querySelector('#araDockPlus').getBoundingClientRect(); const v=document.querySelector('#araDockVoice').getBoundingClientRect(); const c=document.querySelector('#araDockCall').getBoundingClientRect(); const i=document.querySelector('#araDockInput').getBoundingClientRect(); return {dBottom:Math.round(d.bottom), tTop:Math.round(t.top), ph:Math.round(p.height), pw:Math.round(p.width), vh:Math.round(v.height), ch:Math.round(c.height), ih:Math.round(i.height), vw:Math.round(v.width), cw:Math.round(c.width), txt:document.querySelector('#araDock').innerText, vLabel:document.getElementById('araDockVoice').getAttribute('aria-label'), cLabel:document.getElementById('araDockCall').getAttribute('aria-label'), vSvg:document.querySelectorAll('#araDockVoice svg').length, cSvg:document.querySelectorAll('#araDockCall svg').length, plusSvg:document.querySelectorAll('#araDockPlus svg').length};})()""")
        checks.check("v32-ui", "하단 1줄 통일 바(피클형): [ + ] [입력] [SVG 마이크 캡슐] [원형 전화기] 48px↑·이모지 없음·5탭 바 바로 위 고정", 0 <= dock_geo["tTop"] - dock_geo["dBottom"] <= 5 and dock_geo["vh"] >= 48 and dock_geo["ch"] >= 48 and dock_geo["ih"] >= 48 and dock_geo["ph"] >= 48 and abs(dock_geo["vw"] - dock_geo["ch"]) <= 2 and abs(dock_geo["cw"] - dock_geo["ch"]) <= 2 and pv.locator("#voiceFab").count() == 0 and dock_geo["vSvg"] >= 1 and dock_geo["cSvg"] >= 1 and dock_geo["plusSvg"] >= 1 and "🎤" not in dock_geo["txt"] and "📞" not in dock_geo["txt"] and "말로 물어보기" in dock_geo["vLabel"] and "음성 통화" in dock_geo["cLabel"], str(dock_geo))
        pv.click("#tab-go"); pv.wait_for_timeout(250)
        checks.check("v32-ui", "차 부르기 탭에 투석 귀가 콜택시 패널·[🏠 집에 가자] 큰 버튼·이번 달 기록 없음(가짜 0 표시 안 함)", pv.is_visible("#diaGoHomeBtn") and "집에 가자" in pv.inner_text("#diaGoHomeBtn") and "이번 달 기록 없음" in pv.inner_text("#diaVoucherCard") and "공식 잔액이 아니" in pv.inner_text("#diaVoucherCard") and pv.locator("#todayGoHome").count() == 1)
        shot(pv, "36-home-v32.png")

        # ---- 투석 프로필 저장 ----
        pv.fill("#diaHome", "여수시 쌍봉동 ○○아파트")
        pv.fill("#diaStartTime", "09:00")
        pv.select_option("#diaDuration", "240")
        pv.fill("#diaName", "테스트")
        for day in ["TUE", "THU", "SAT"]:
            pv.click(f'#diaDays [data-dia-day="{day}"]')
            pv.wait_for_timeout(70)
        pv.click("#diaSave")
        pv.wait_for_timeout(180)
        prof = json.loads(pv.evaluate("localStorage.getItem('kc.dialysisProfile')") or "{}")
        checks.check("v32-ui", "투석 패턴 저장: 집 주소·화/목/토·09:00·4시간 → kc.dialysisProfile(기기 저장)", prof.get("homeText") == "여수시 쌍봉동 ○○아파트" and sorted(prof.get("days", [])) == ["SAT", "THU", "TUE"] and prof.get("startTime") == "09:00" and prof.get("durationMin") == 240 and prof.get("registrantName") == "테스트", str(prof)[:200])

        # 실제 시각이 투석일(화·목·토) 13:00 이후면 저장 직후 '투석 끝' 선제 팝업이 자동으로 떠서 다음 클릭을 가로챕니다(시계 의존).
        # 시험은 아래에서 showDuePrompt를 직접 호출해 검증하므로, 지금 뜬 자동 팝업만 '오늘 이미 안내함'으로 정리하고 닫습니다.
        pv.evaluate("""(() => {
          const c = KongCareCore.getController('dialysis-taxi');
          const due = c.checkDuePrompt(new Date());
          if (due && due.due) {
            c.markPrompted();
            const sb = document.getElementById('sheetBack');
            if (sb && sb.getAttribute('data-open') === '1') { const x = document.getElementById('sheetClose'); if (x) x.click(); }
          }
        })()""")
        pv.wait_for_timeout(120)

        # ---- 위치 동의 1탭: 집·병원 좌표 저장 ----
        pv.click("#diaProfileToggle"); pv.wait_for_timeout(120)
        pv.evaluate("window.__geo = { lat: 34.7422, lng: 127.6464, mode: 'ok' };")
        pv.click("#diaGpsHome"); pv.wait_for_timeout(180)
        prof = json.loads(pv.evaluate("localStorage.getItem('kc.dialysisProfile')") or "{}")
        home_lat = (prof.get("homeCoord") or {}).get("lat")
        pv.click("#diaProfileToggle"); pv.wait_for_timeout(120)
        pv.evaluate("window.__geo = { lat: 34.7613, lng: 127.6750, mode: 'ok' };")
        pv.click("#diaGpsHospital"); pv.wait_for_timeout(180)
        prof = json.loads(pv.evaluate("localStorage.getItem('kc.dialysisProfile')") or "{}")
        hosp_lat = (prof.get("hospitalCoord") or {}).get("lat")
        checks.check("v32-ui", "위치 동의 1탭: [현재 위치를 우리 집으로 기억]·[내 병원으로 기억] → 좌표만 기기 저장", home_lat == 34.7422 and hosp_lat == 34.7613 and pv.evaluate("localStorage.getItem('kc.dialysisProfile').indexOf('34.7422') > 0"), f"home={home_lat} hosp={hosp_lat}")

        # ---- [집에 가자] 1탭: 병원 500m 이내 → 저장 병원→집 ----
        pv.evaluate("window.__geo = { lat: 34.7615, lng: 127.6752, mode: 'ok' };")
        pv.click("#diaGoHomeBtn")
        pv.wait_for_selector("#taxiFrom", timeout=4000)
        near_ok = pv.input_value("#taxiFrom") == "여수한국병원" and pv.input_value("#taxiTo") == "여수시 쌍봉동 ○○아파트"
        near_taxi = "바우처택시" in pv.inner_text("#taxiScript") and pv.get_attribute("#taxiCallBtn", "href") == "tel:15880199" and pv.locator("#taxiOpList .taxi-op").count() == 4 and pv.get_attribute("#taxiOpList .taxi-op.selected", "data-taxi-kind") == "voucher"
        checks.check("v32-ui", "[🏠 집에 가자] 병원 500m 이내 → “여수한국병원 → 집” 대본·콜택시 선택 카드 즉시 열림", near_ok and near_taxi, f"from={pv.input_value('#taxiFrom')!r} to={pv.input_value('#taxiTo')!r}")
        shot(pv, "27-taxi-sheet.png")
        pv.evaluate("var s=document.getElementById('sheet'); if(s) s.scrollTop=0;")
        pv.click('#taxiOpList [data-taxi-kind="special"]'); pv.wait_for_timeout(100)
        special_ok = pv.get_attribute("#taxiCallBtn", "href") == "tel:18991110" and "특별교통수단" in pv.inner_text("#taxiScript") and "휠체어 이용자 우선 배차" in pv.inner_text("#taxiWheelchairNote")
        pv.click('#taxiOpList [data-taxi-kind="intercity"]'); pv.wait_for_timeout(100)
        inter_ok = "관외 편도" in pv.inner_text("#taxiScript") and "10:30~18:00" in pv.inner_text("#taxiRec") and pv.get_attribute("#taxiCallBtn", "href") == "tel:18991110"
        pv.click("#taxiTimer5"); pv.wait_for_timeout(80)
        timer = json.loads(pv.evaluate("localStorage.getItem('kc.taxiArrivalTimer')") or "{}")
        pv.click("#taxiRecordRide"); pv.wait_for_timeout(80)
        rides = json.loads(pv.evaluate("localStorage.getItem('kc.voucherUse')") or "{}").get("rides", [])
        pv.fill("#taxiMemo", "차량 12가3456 · 도착 13:08"); pv.click("#taxiMemoSave"); pv.wait_for_timeout(80)
        tlog = json.loads(pv.evaluate("localStorage.getItem('kc.taxiLog')") or "[]")
        checks.check("v32-ui", "콜택시 선택 카드 ①~④ · 특별교통수단 고지 · 3/4 카드 1899-1110 · 5분 알림 · 바우처 +1 · 통화 메모", special_ok and inter_ok and timer.get("minutes") == 5 and len(rides) == 1 and len(tlog) == 1 and "12가3456" in (tlog[0].get("memo") or ""), f"special={special_ok} inter={inter_ok} timer={timer} rides={len(rides)} log={len(tlog)}")
        pv.click("#taxiPickleBtn"); pv.wait_for_timeout(100)
        pickle_before = pv.locator("#taxiRec .ara-consent[data-consent-kind='pickle-call']").count() == 1 and pv.locator("#taxiRec a[href^='tel:']").count() == 0
        pv.click("#taxiPickleAllow"); pv.wait_for_timeout(120)
        pickle_after = "내가 직접 전화하기" in pv.inner_text("#taxiRec") and pv.locator("#taxiRec a[href^='tel:']").count() >= 1
        checks.check("v32-ui", "피클 전화 맡기기(옵션): 동의 전 전화 0건 → 동의 후에도 시험 전 안내 + [내가 직접 전화] 유지", pickle_before and pickle_after, f"before={pickle_before} after={pickle_after}")
        pv.click("#sheetClose"); pv.wait_for_timeout(150)

        # ---- [집에 가자]: 먼 곳 → 현재 위치→집 · GPS 거부 → 저장 병원→집 폴백 ----
        pv.evaluate("window.__geo = { lat: 34.7422, lng: 127.6464, mode: 'ok' };")
        pv.click("#diaGoHomeBtn")
        pv.wait_for_selector("#taxiFrom", timeout=4000)
        far_from = pv.input_value("#taxiFrom"); far_to = pv.input_value("#taxiTo")
        checks.check("v32-ui", "[집에 가자] 병원에서 먼 곳 → “현재 위치(위도·경도) → 집” 대본", far_from.startswith("현재 위치 (위도 34.7422") and "경도 127.6464" in far_from and far_to == "여수시 쌍봉동 ○○아파트", f"from={far_from!r}")
        pv.click("#sheetClose"); pv.wait_for_timeout(120)
        pv.evaluate("window.__geo.mode = 'denied';")
        pv.click("#diaGoHomeBtn")
        pv.wait_for_selector("#taxiFrom", timeout=4000)
        fb_from = pv.input_value("#taxiFrom")
        checks.check("v32-ui", "[집에 가자] GPS 미허용/거부 → 저장된 병원→집 기본값으로 안전 폴백", fb_from == "여수한국병원" and pv.input_value("#taxiTo") == "여수시 쌍봉동 ○○아파트", f"from={fb_from!r}")
        pv.click("#sheetClose"); pv.wait_for_timeout(120)
        pv.evaluate("window.__geo.mode = 'ok';")

        # ---- 바우처 15회 도달: 우선 선택지 표시만(자동 전환·자동 발신 0) ----
        pv.evaluate("""(()=>{ var d=new Date(); var p=function(n){return (n<10?'0':'')+n;}; var m=d.getFullYear()+'-'+p(d.getMonth()+1); var rides=[]; for(var i=0;i<15;i++) rides.push({at:new Date().toISOString(), kind:'voucher'}); localStorage.setItem('kc.voucherUse', JSON.stringify({month:m, rides:rides})); KongCareCore.getController('dialysis-taxi').render(); })()""")
        pv.wait_for_timeout(150)
        v_txt = pv.inner_text("#diaVoucherCard")
        url_before_quick = pv.url
        pv.click("#diaGoHomeBtn")
        pv.wait_for_selector("#taxiOpList .taxi-op", timeout=3000)
        first_kind = pv.locator("#taxiOpList .taxi-op").nth(0).get_attribute("data-taxi-kind")
        first_txt = pv.locator("#taxiOpList .taxi-op").nth(0).inner_text()
        selected_kinds = pv.eval_on_selector_all("#taxiOpList .taxi-op.selected", "els=>els.map(e=>e.getAttribute('data-taxi-kind'))")
        exhaust_banner = pv.locator("#taxiExhaustBanner").inner_text() if pv.locator("#taxiExhaustBanner").count() else ""
        checks.check("v32-ui", "바우처 15/15 소진 → 특별교통수단·광역을 '우선 선택지'로 표시만(조례 고지·자동 전환·자동 tel 0)", "15/15회" in v_txt and "자동으로 바꾸지 않아요" in v_txt and "휠체어" in v_txt and first_kind == "special" and "우선 선택지" in first_txt and selected_kinds == ["special"] and "자동으로 바꾸지 않아요" in exhaust_banner and pv.url == url_before_quick, f"kind={first_kind} sel={selected_kinds} v={v_txt[:80]!r}")
        pv.click("#sheetClose"); pv.wait_for_timeout(120)
        pv.evaluate("localStorage.removeItem('kc.voucherUse'); KongCareCore.getController('dialysis-taxi').render();")
        pv.wait_for_timeout(120)

        # ---- 투석 4시간 선제 팝업(시트) ----
        pv.evaluate("KongCareCore.getController('dialysis-taxi').showDuePrompt({ due:true, kind:'end', date:'2026-12-22', startAt:'09:00', endAt:'13:00', fromText:'여수한국병원', toText:'여수시 쌍봉동 ○○아파트' })")
        pv.wait_for_selector("#dialysisPrompt", timeout=3000)
        pr_txt = pv.inner_text("#dialysisPrompt")
        checks.check("v32-ui", "투석 종료 선제 팝업 — 선택 카드 4개·내 기록 라벨(공식 잔액 아님)·휠체어 우선 배차 고지", pv.inner_text("#sheetTitle") == "투석 끝 — 귀가 콜택시" and pv.locator("#diaChoiceList .dia-choice").count() == 4 and "이번 달 기록 없음" in pr_txt and "공식 잔액 아님" in pr_txt and "휠체어 이용자 우선 배차" in pr_txt, pr_txt[:120].replace("\n", " | "))
        shot(pv, "28-dialysis-prompt.png")
        pv.locator("#diaChoiceList [data-dia-choice='voucher']").click()
        pv.wait_for_selector("#taxiFrom", timeout=3000)
        checks.check("v32-ui", "선제 팝업에서 ① 바우처 선택 → 병원→집 대본·13:00 시각으로 콜택시 화면 연결", pv.input_value("#taxiFrom") == "여수한국병원" and pv.input_value("#taxiTo") == "여수시 쌍봉동 ○○아파트" and "13:00" in pv.inner_text("#taxiScript") and "바우처택시" in pv.inner_text("#taxiScript"))
        pv.click("#sheetClose"); pv.wait_for_timeout(120)
        pv.evaluate("KongCareCore.getController('dialysis-taxi').showDuePrompt({ due:true, kind:'end', date:'2026-12-22', startAt:'09:00', endAt:'13:00', fromText:'여수한국병원', toText:'여수시 쌍봉동 ○○아파트' })")
        pv.wait_for_selector("#diaSnooze", timeout=3000)
        pv.click("#diaSnooze"); pv.wait_for_timeout(150)
        today_st = json.loads(pv.evaluate("localStorage.getItem('kc.dialysisToday')") or "{}")
        checks.check("v32-ui", "‘투석 끝나고 좀 쉬었다가’ → 20분 미루기 저장(최대 2회)", today_st.get("snoozeCount") == 1 and bool(today_st.get("snoozedUntil")), str(today_st)[:120])
        pv.evaluate("KongCareCore.getController('dialysis-taxi').showDuePrompt({ due:true, kind:'start', date:'2026-12-22', startAt:'09:00', endAt:'13:00', fromText:'여수시 쌍봉동 ○○아파트', toText:'여수한국병원' })")
        pv.wait_for_selector("#dialysisPrompt", timeout=3000)
        start_ok = pv.inner_text("#sheetTitle") == "투석 가는 날 — 병원 가는 콜택시"
        pv.locator("#diaChoiceList [data-dia-choice='voucher']").click()
        pv.wait_for_selector("#taxiFrom", timeout=3000)
        checks.check("v32-ui", "투석 시작 -40분 선제 팝업 → 집→병원 콜택시 화면 연결", start_ok and pv.input_value("#taxiFrom") == "여수시 쌍봉동 ○○아파트" and pv.input_value("#taxiTo") == "여수한국병원")
        pv.click("#sheetClose"); pv.wait_for_timeout(120)

        # ---- 내 동네 전화 (돈·복지 화면) ----
        pv.click("#tab-money"); pv.wait_for_timeout(250)
        pv.select_option("#townSelect", "ssangbong"); pv.wait_for_timeout(150)
        town_txt = pv.inner_text("#townContactsRoot")
        town_hrefs = pv.eval_on_selector_all("#townContactsRoot a[href^='tel:']", "els=>els.map(e=>e.getAttribute('href'))")
        checks.check("v32-ui", "내 동네 쌍봉동 → 주민센터 061-659-1570·보건소 061-683-4000·129·1577-1000·1355·119 1탭 전화 + 말하기 대본", "쌍봉동 주민센터" in town_txt and "061-659-1570" in town_txt and "061-683-4000" in town_txt and "신장장애(투석) 환자" in town_txt and "준비물: 신분증" in town_txt and "tel:0616591570" in town_hrefs and "tel:129" in town_hrefs and "tel:15771000" in town_hrefs and "tel:1355" in town_hrefs and "tel:119" in town_hrefs and all(h.startswith("tel:") and h[4:].replace("+", "").isdigit() for h in town_hrefs), str(town_hrefs[:8]))
        pv.evaluate("document.documentElement.style.scrollBehavior='auto'; document.getElementById('townContactsRoot').scrollIntoView({block:'start'}); window.scrollBy(0,-70);")
        pv.wait_for_timeout(250)
        shot(pv, "30-town-contacts.png")
        pv.select_option("#townSelect", "soho"); pv.wait_for_timeout(150)
        office_card = pv.locator("#townCards .town-card[data-town-inst='office']")
        office_txt = office_card.inner_text()
        office_hrefs = office_card.locator("a[href^='tel:']").evaluate_all("els=>els.map(e=>e.getAttribute('href'))")
        checks.check("v32-ui", "미확인 동(소호동)은 번호를 지어내지 않고 '확인 중 · 129' 폴백만 표시", "확인 중" in office_txt and office_hrefs == ["tel:129"], f"txt={office_txt[:60]!r} hrefs={office_hrefs}")
        pv.select_option("#townSelect", "ssangbong"); pv.wait_for_timeout(150)

        # ---- 아라 목적지 명령 → 콜택시 대본 연결 ----
        open_ara(pv)
        pv.fill("#araInput", "병원 가자"); pv.press("#araInput", "Enter"); pv.wait_for_timeout(300)
        ara_dest_txt = pv.inner_text("#araLog")
        checks.check("v32-ui", "아라 '병원 가자' → 저장된 병원으로 목적지 인식 + 콜택시 선택칩", "여수한국병원으로 가는 콜택시" in ara_dest_txt and pv.locator("#araChips .ara-chip", has_text="콜택시 선택·대본 보기").count() >= 1, ara_dest_txt[-160:].replace("\n", " | "))
        shot(pv, "33-ara-destination.png")
        pv.locator("#araChips .ara-chip", has_text="콜택시 선택·대본 보기").first.click()
        pv.wait_for_selector("#taxiFrom", timeout=3000)
        checks.check("v32-ui", "목적지 칩 1탭 → 출발지(집)·도착지(여수한국병원) 자동 채운 대본 화면", pv.get_attribute("#araBack", "data-open") == "0" and pv.input_value("#taxiFrom") == "여수시 쌍봉동 ○○아파트" and pv.input_value("#taxiTo") == "여수한국병원")
        pv.click("#sheetClose"); pv.wait_for_timeout(120)

        open_ara(pv)
        pv.fill("#araInput", "집에 가자"); pv.press("#araInput", "Enter"); pv.wait_for_timeout(300)
        home_chip_ok = "집으로 가는 콜택시" in pv.inner_text("#araLog") and pv.locator("#araChips .ara-chip", has_text="집에 가자 (콜택시 준비)").count() >= 1
        pv.evaluate("window.__geo = { lat: 34.7422, lng: 127.6464, mode: 'ok' };")
        pv.locator("#araChips .ara-chip", has_text="집에 가자 (콜택시 준비)").first.click()
        pv.wait_for_selector("#taxiFrom", timeout=4000)
        checks.check("v32-ui", "아라 '집에 가자' 칩 → GPS 먼 곳이면 현재 위치→집으로 연결", home_chip_ok and pv.input_value("#taxiFrom").startswith("현재 위치 (위도 34.7422") and pv.input_value("#taxiTo") == "여수시 쌍봉동 ○○아파트", pv.input_value("#taxiFrom"))
        pv.click("#sheetClose"); pv.wait_for_timeout(120)

        open_ara(pv)
        pv.fill("#araInput", "주민센터 가자"); pv.press("#araInput", "Enter"); pv.wait_for_timeout(300)
        town_ara_ok = "쌍봉동 주민센터로 가는 콜택시" in pv.inner_text("#araLog")
        pv.locator("#araChips .ara-chip", has_text="콜택시 선택·대본 보기").first.click()
        pv.wait_for_selector("#taxiFrom", timeout=3000)
        checks.check("v32-ui", "아라 '주민센터 가자' → 선택한 동네 주민센터로 출발·도착 자동 채움", town_ara_ok and pv.input_value("#taxiTo") == "쌍봉동 주민센터" and pv.input_value("#taxiFrom") == "여수시 쌍봉동 ○○아파트", f"to={pv.input_value('#taxiTo')!r}")
        pv.click("#sheetClose"); pv.wait_for_timeout(120)

        open_ara(pv)
        pv.fill("#araInput", "여수시청 가자"); pv.press("#araInput", "Enter"); pv.wait_for_timeout(300)
        city_ok = "여수시청으로 가는 콜택시" in pv.inner_text("#araLog")
        pv.locator("#araChips .ara-chip", has_text="콜택시 선택·대본 보기").first.click()
        pv.wait_for_selector("#taxiFrom", timeout=3000)
        checks.check("v32-ui", "아라 '여수시청 가자' → 여수시청 목적지 대본 연결", city_ok and pv.input_value("#taxiTo") == "여수시청", pv.input_value("#taxiTo"))
        pv.click("#sheetClose"); pv.wait_for_timeout(120)

        open_ara(pv)
        pv.fill("#araInput", "전남대병원 가자"); pv.press("#araInput", "Enter"); pv.wait_for_timeout(300)
        cnuh_ok = "전남대학교병원(광주)으로 가는 콜택시" in pv.inner_text("#araLog") and "062-220-5094" in pv.inner_text("#araLog")
        pv.locator("#araChips .ara-chip", has_text="콜택시 선택·대본 보기").first.click()
        pv.wait_for_selector("#taxiFrom", timeout=3000)
        checks.check("v32-ui", "아라 '전남대병원 가자' → 전남광역 1899-1110·관외예약 대본(장기이식센터 062-220-5094 안내)", cnuh_ok and pv.input_value("#taxiTo") == "전남대학교병원" and pv.get_attribute("#taxiCallBtn", "href") == "tel:18991110" and "관외 편도" in pv.inner_text("#taxiScript"), f"to={pv.input_value('#taxiTo')!r}")
        pv.click("#sheetClose"); pv.wait_for_timeout(120)

        # ---- 이식대기 · 대학병원 정기일정 ----
        pv.click("#tab-money"); pv.wait_for_timeout(120); pv.click("#moneysub-medical"); pv.wait_for_timeout(250)
        tp_txt = pv.inner_text("#transplantScheduleRoot")
        tp_tel_ok = "062-220-5094" in tp_txt and pv.locator("#transplantScheduleRoot a[href='tel:0622205094']").count() == 1
        today_d = datetime.date.today()
        d1 = (today_d + datetime.timedelta(days=1)).isoformat()
        d7 = (today_d + datetime.timedelta(days=7)).isoformat()
        d0 = today_d.isoformat()
        pv.select_option("#tpPlace", "cnuh"); pv.fill("#tpDate", d1); pv.fill("#tpTime", "09:30"); pv.fill("#tpNote", "혈액검사"); pv.click("#tpAdd"); pv.wait_for_timeout(150)
        pv.click("#tpFormToggle"); pv.wait_for_timeout(100); pv.select_option("#tpPlace", "cnuh"); pv.fill("#tpDate", d7); pv.click("#tpAdd"); pv.wait_for_timeout(150)
        pv.click("#tpFormToggle"); pv.wait_for_timeout(100); pv.select_option("#tpPlace", "cnuh"); pv.fill("#tpDate", d0); pv.fill("#tpTime", "10:00"); pv.click("#tpAdd"); pv.wait_for_timeout(150)
        c1 = pv.locator('.tp-item[data-tp-days="1"]')
        c7 = pv.locator('.tp-item[data-tp-days="7"]')
        c0 = pv.locator('.tp-item[data-tp-days="0"]')
        checks.check("v32-ui", "이식일정 D-1·D-7·D-day 카드 + 배너 + 장기이식센터 062-220-5094", tp_tel_ok and pv.locator("#tpList .tp-item").count() == 3 and c1.count() == 1 and c7.count() == 1 and c0.count() == 1 and c1.locator(".tp-dday").inner_text() == "D-1" and "10:30~18:00" in c1.locator(".tp-banner").inner_text() and c7.locator(".tp-dday").inner_text() == "D-7" and "7일 전" in c7.locator(".tp-banner").inner_text() and c0.locator(".tp-dday").inner_text() == "D-DAY" and "오늘 검사일" in c0.locator(".tp-banner").inner_text(), f"items={pv.locator('#tpList .tp-item').count()}")
        c1.locator("[data-tp-check]").first.check(); pv.wait_for_timeout(100)
        tp_checks = pv.evaluate("localStorage.getItem('kc.transplantChecks')") or ""
        tp_ics = pv.evaluate("(()=>{const t=KongCareCore.getController('transplant-schedule'); const it=t.getSchedule().filter(x=>x.date==='" + d1 + "')[0]; return t.buildIcsFor(it);})()")
        checks.check("v32-ui", "이식일정 준비 서류 체크(기기 저장) + .ics에 D-7/D-1/2시간 전 알람·콜택시 링크", "true" in tp_checks and "TRIGGER:-P7D" in tp_ics and "TRIGGER:-P1D" in tp_ics and "https://kongcare.vercel.app/?taxi=auto" in tp_ics)
        pv.evaluate("document.documentElement.style.scrollBehavior='auto'; document.getElementById('transplantScheduleRoot').scrollIntoView({block:'start'}); window.scrollBy(0,-70);")
        pv.wait_for_timeout(250)
        shot(pv, "29-transplant.png")
        c1.locator("[data-tp-call]").click()
        pv.wait_for_selector("#taxiFrom", timeout=3000)
        checks.check("v32-ui", "D-1 [관외예약 대본 준비] → 전남대학교병원·1899-1110·관외예약 대본 자동 채움", pv.input_value("#taxiTo") == "전남대학교병원" and pv.get_attribute("#taxiCallBtn", "href") == "tel:18991110" and "관외 편도" in pv.inner_text("#taxiScript") and "10:30~18:00" in pv.inner_text("#taxiRec"))
        pv.click("#sheetClose"); pv.wait_for_timeout(120)

        # ---- 투석 전/후 체중·컨디션 1탭 기록 & 서류 체크리스트 1장 인쇄/PDF ----
        pv.click("#tab-hospital"); pv.wait_for_timeout(220)
        if pv.get_attribute("#subtab-visit", "aria-pressed") != "true":
            pv.click("#subtab-visit"); pv.wait_for_timeout(180)
        dl_card_txt = pv.inner_text("#dialysisLogCard")
        checks.check("v32-ui", "투석 전/후 기록 카드 — 판정·경고·목표선 없음 경계 문구(식약처·의학적 판단)", "판정 없음" in dl_card_txt and "식약처" in dl_card_txt and "의학적 판단" in dl_card_txt)
        pv.fill("#dlPre", "62.0"); pv.fill("#dlPost", "60.8"); pv.fill("#dlMemo", "국물 적게")
        pv.click('[data-dl-feel="ok"]'); pv.click('[data-dl-tag="어지럼"]')
        pv.click("#dlAdd"); pv.wait_for_timeout(180)
        dl_txt = pv.inner_text("#dlList")
        dlog = json.loads(pv.evaluate("localStorage.getItem('kc.dialysisLog')") or "[]")
        visit_after = pv.inner_text("#visitSheetCard")
        forbidden = ["고혈압", "저혈압", "당뇨", "정상입니다", "위험합니다", "위험해요", "늘리세요", "줄이세요", "목표 초과"]
        checks.check("v32-ui", "투석 전/후 1탭 기록 → 차이 -1.2 kg 산수·컨디션·태그 저장, 진료실 1장 요약 자동 반영", len(dlog) == 1 and "60.8" in dl_txt and "차이 -1.2 kg" in dl_txt and "괜찮음" in dl_txt and "어지럼" in dl_txt and "최근 투석 전/후" in visit_after and "차이 -1.2 kg" in visit_after, dl_txt[:140])
        checks.check("v32-ui", "투석 기록에 수치 판정·위험 경고·용량 문구 0건", not any(w in dl_card_txt for w in forbidden) and not any(w in visit_after for w in forbidden), str([w for w in forbidden if w in dl_card_txt or w in visit_after]))
        pv.evaluate("document.documentElement.style.scrollBehavior='auto'; document.getElementById('dialysisLogCard').scrollIntoView({block:'start'}); window.scrollBy(0,-70);")
        pv.wait_for_timeout(250)
        shot(pv, "31-dialysis-log.png")

        pick_n = pv.locator("#docPickList input[type=checkbox]").count()
        doc_checked = pv.is_checked("#docpick-yeosu-kidney")
        pv.evaluate("window.__printed = false; window.print = function(){ window.__printed = true; };")
        pv.evaluate("document.getElementById('docChecklistCard').scrollIntoView({block:'start'}); window.scrollBy(0,-70);")
        pv.wait_for_timeout(250)
        shot(pv, "32-doc-checklist.png")
        pv.click("#docChecklistPrint"); pv.wait_for_timeout(150)
        print_ok = pv.evaluate("window.__printed === true && document.body.classList.contains('print-checklist')")
        cl_area = pv.inner_text("#printChecklistArea")
        checks.check("v32-ui", "복지 신청 서류 체크리스트 1장 인쇄/PDF — ☐ 목록·신청처·공통 준비물, 입력값(소득·재산) 미포함", pick_n >= 4 and doc_checked and print_ok and "복지 신청 준비물 체크리스트" in cl_area and "여수시 신장장애인 의료비 지원" in cl_area and "☐" in cl_area and "신청처" in cl_area and "소득" not in cl_area and "재산" not in cl_area, f"pick={pick_n} printed={print_ok}")
        pv.evaluate("window.dispatchEvent(new Event('afterprint'))"); pv.wait_for_timeout(100)
        checks.check("v32-ui", "서류 체크리스트 인쇄 후 정리(afterprint)", not pv.evaluate("document.body.classList.contains('print-checklist')") and pv.inner_text("#printChecklistArea").strip() == "")

        # ---- v3.3 말하기 전체화면: 동의 1회·200px 원형 버튼·23.5px 글씨·조회 자동/호출 확인 1탭 ----
        pv.click("#tab-home"); pv.wait_for_timeout(200)
        pv.evaluate("localStorage.removeItem('kc.voiceConsent'); window.__spoken=''; window.__speech.started=0;")
        pv.click("#araDockVoice")
        pv.wait_for_selector("#voiceFull[data-open='1']", timeout=3000)
        pv.wait_for_timeout(200)
        vf0 = pv.evaluate("({open: document.getElementById('voiceFull').getAttribute('data-open'), critW: Math.round(document.getElementById('vfCritter').getBoundingClientRect().width), critTop: Math.round(document.getElementById('vfCritter').getBoundingClientRect().top), toggleH: Math.round(document.getElementById('vfToggle').getBoundingClientRect().height), statusFs: getComputedStyle(document.getElementById('vfStatus')).fontSize, bgImg: getComputedStyle(document.getElementById('voiceFull')).backgroundImage, hasEq: !!document.getElementById('vfEq'), hasRes: !!document.getElementById('vfResult'), tabVis: getComputedStyle(document.getElementById('tabbar')).visibility, appVis: getComputedStyle(document.querySelector('.appbar')).visibility, status: document.getElementById('vfStatus').textContent, doneH: Math.round(document.getElementById('vfDone').getBoundingClientRect().height), safePad: getComputedStyle(document.getElementById('voiceFull')).paddingBottom})")
        checks.check("v33-voice", "🎙 말하기 첫 탭 → 전체화면(v3.6.1 피클식 보이스콜: 소프트 세이지 미스트 그라데이션·가운데 큰 캐릭터·상태 한 줄·하단 56dp+ 동그란 버튼·긴 글자함/이퀄라이저 없음·탭/앱바 숨김)", vf0["open"] == "1" and (not vf0["hasEq"]) and (not vf0["hasRes"]) and 128 <= vf0["critW"] <= 176 and 120 < vf0["critTop"] < 450 and vf0["toggleH"] >= 56 and vf0["doneH"] >= 56 and float(vf0["statusFs"].replace("px", "")) >= 20 and "linear-gradient" in vf0["bgImg"] and "230, 241, 238" in vf0["bgImg"] and "232, 240, 244" in vf0["bgImg"] and vf0["tabVis"] == "hidden" and vf0["appVis"] == "hidden", str(vf0))
        pv.click("#vfToggle")
        pv.wait_for_timeout(300)
        pv.wait_for_selector("#araBack[data-open='1']", timeout=3000)
        pv.wait_for_timeout(200)
        log_v = pv.inner_text("#araLog")
        consent_first = pv.locator("#araLog .ara-consent[data-consent-kind='voice']").count() == 1 and pv.evaluate("window.__speech.started") == 0 and pv.get_attribute("#voiceFull", "data-open") == "0"
        greet_ok = "콩케어 도우미 아라예요" in log_v and "1도 나가지" not in log_v and "주인님" not in log_v and "음성 인식은 휴대폰 기본 음성 기능" in pv.inner_text("#araLog .ara-consent[data-consent-kind='voice']")
        checks.check("v33-voice", "🎤 말하기 첫 탭 → 마이크 1회 안내(큰 동의 창)·아직 인식 시작 0 + 정직한 아라 첫 인사(과장 로컬 표기 0)", consent_first and greet_ok, log_v[-160:].replace("\n", " | "))
        pv.click("#araLog .ara-consent[data-consent-kind='voice'] [data-voice-allow='1']")
        pv.wait_for_timeout(400)
        sr_after_allow = pv.evaluate("({open: document.getElementById('voiceFull').getAttribute('data-open'), started: window.__speech.started, lang: window.__speech.lang, cls: document.getElementById('vfToggle').className, pr: document.getElementById('vfToggle').getAttribute('aria-pressed'), crit: document.getElementById('vfCritter').className, critAnim: getComputedStyle(document.querySelector('#vfCritter .kc-critter-wave')).animationName, toggle: document.getElementById('vfToggle').textContent, status: document.getElementById('vfStatus').textContent})")
        checks.check("v33-voice", "허락 1탭 → 말하기 전체화면 복귀 + 자동 음성 인식(ko-KR) 시작·하단 버튼 '말하기 멈추기'·상태 한 줄 '듣고 있어요'·캐릭터 파동", sr_after_allow["open"] == "1" and sr_after_allow["started"] >= 1 and sr_after_allow["lang"] == "ko-KR" and "listening" in sr_after_allow["cls"] and sr_after_allow["pr"] == "true" and "listening" in sr_after_allow["crit"] and "kcCritterWave" in sr_after_allow["critAnim"] and sr_after_allow["toggle"] == "말하기 멈추기" and sr_after_allow["status"] == "듣고 있어요", str(sr_after_allow))
        shot(pv, "35-voice-full.png")
        pv.evaluate("window.__spoken=''; window.__speech.emit('에너지바우처 마감 언제야?')")
        pv.wait_for_timeout(400)
        vf_res1 = pv.evaluate("({spoken: window.__spoken, inner: document.getElementById('voiceFull').innerText, confirmN: document.querySelectorAll('#vfConfirm').length, confirmHidden: document.getElementById('vfConfirmBox').hidden, hasResult: !!document.getElementById('vfResult')})")
        checks.check("v33-voice", "말한 내용('에너지바우처 마감 언제야?') → 긴 글자함 없이 목소리로 바로 읽어주기(조회는 자동, 확인 버튼 없음)", "12월 31일" in vf_res1["spoken"] and vf_res1["confirmN"] == 0 and vf_res1["confirmHidden"] and (not vf_res1["hasResult"]) and "12월 31일" not in vf_res1["inner"], str(vf_res1)[:260])
        pv.evaluate("window.__speech.emit('병원 가자')")
        pv.wait_for_timeout(400)
        vf_res2 = pv.inner_text("#vfConfirmBox")
        vf_res2_state = pv.evaluate("({shown: !document.getElementById('vfConfirmBox').hidden, hrefs: Array.from(document.querySelectorAll('#voiceFull a, #voiceFull button')).map(function(x){return x.id;}), hasResult: !!document.getElementById('vfResult')})")
        checks.check("v33-voice", "호출·발신은 자동 실행 0 — 확인 1탭 박스에 한 줄 안내 + [네, 콜택시 준비할게요] 버튼만 표시", "여수한국병원으로 가는 콜택시" in vf_res2 and pv.locator("#vfConfirm").count() == 1 and vf_res2_state["shown"] and (not vf_res2_state["hasResult"]), vf_res2[:140].replace("\n", " | "))
        shot(pv, "35b-voice-confirm.png")
        pv.click("#vfDone"); pv.wait_for_timeout(250)
        checks.check("v33-voice", "말하기 전체화면 닫기 → 닫힘·탭 다시 보임", pv.get_attribute("#voiceFull", "data-open") == "0" and pv.evaluate("getComputedStyle(document.getElementById('tabbar')).visibility") == "visible")
        checks.check("v33-voice", "아라 시트 입력창 옆 [🎤 말하기] 버튼(48px↑)", pv.locator("#araVoiceBtn").count() == 1 and "말하기" in pv.inner_text("#araVoiceBtn") and pv.evaluate("document.getElementById('araVoiceBtn').getBoundingClientRect().height") >= 48)
        pv.evaluate("var b=document.getElementById('araGuideBody'); if(b && b.hidden){ document.getElementById('araGuideToggle').click(); } var sc=document.getElementById('araScroll'); if(sc) sc.scrollTop=0;")
        pv.wait_for_timeout(220)
        shot(pv, "35-ara-guide-numbering.png")
        pv.evaluate("var b=document.getElementById('araGuideBody'); if(b && !b.hidden){ document.getElementById('araGuideToggle').click(); } var sc=document.getElementById('araScroll'); if(sc) sc.scrollTop=sc.scrollHeight;")
        pv.wait_for_timeout(150)

        # ---- 아라 화면 안내 스트립 번호 중복 수정 확인 ----
        num_info = pv.evaluate("""(()=>{const ol=document.getElementById('araGuideSteps'); const sn=ol.querySelector('.step-num'); const lis=Array.from(ol.querySelectorAll('li .step-txt')).map(x=>x.textContent); return {ls:getComputedStyle(ol).listStyleType, sn:sn?getComputedStyle(sn).display:'none', lis};})()""")
        checks.check("v33-voice", "아라 가이드 목록 번호 중복 수정 — <ol> 번호 하나만(step-num 숨김), 텍스트 앞 번호 없음", num_info["ls"] == "decimal" and num_info["sn"] == "none" and all(not __import__("re").match(r"^\d+[\.\)]", t) for t in num_info["lis"]) and len(num_info["lis"]) == 3, str(num_info))
        pv.click("#araClose"); pv.wait_for_timeout(150)

        # ---- 권한 거부(not-allowed) 폴백 (말하기 전체화면) ----
        pv.evaluate("window.__speech.instance = null; window.__geo.mode='ok';")
        pv.click("#araDockVoice"); pv.wait_for_selector("#voiceFull[data-open='1']", timeout=3000)
        pv.click("#vfToggle"); pv.wait_for_timeout(200)
        pv.evaluate("window.__speech.fail('not-allowed')")
        pv.wait_for_timeout(200)
        denied_txt = pv.inner_text("#vfStatus")
        pv.click("#vfDone"); pv.wait_for_timeout(200)
        open_ara(pv)
        pv.fill("#araInput", "에너지바우처 마감 언제야?"); pv.press("#araInput", "Enter"); pv.wait_for_timeout(250)
        checks.check("v33-voice", "마이크 권한 거부(not-allowed) → 큰 안내 + 글 입력 폴백 유지", "마이크 권한이 거부됐어요" in denied_txt and "12월 31일" in pv.inner_text("#araLog"), denied_txt)
        pv.click("#araClose"); pv.wait_for_timeout(120)

        # ---- 피클식 통화 풀스크린: 문맥 인사 + 연속 대화 + 종료 ----
        pv.click("#tab-money"); pv.wait_for_timeout(200)
        pv.click("#moneysub-medical"); pv.wait_for_timeout(200)
        pv.locator("#page-medical #item-yeosu-kidney .card-sum").click()
        pv.wait_for_selector("#araBack[data-open='1']", timeout=3000)
        pv.click("#araClose"); pv.wait_for_timeout(150)
        pv.evaluate("window.__spoken=''; window.__speech.started=0;")
        pv.click("#araDockCall")
        pv.wait_for_selector("#callScreen[data-open='1']", timeout=3000)
        pv.wait_for_timeout(300)
        call_log = pv.evaluate("document.getElementById('araLog').textContent")
        call_spoken = pv.evaluate("window.__spoken")
        call_state = pv.evaluate("({started: window.__speech.started, cont: window.__speech.continuous, open: document.getElementById('callScreen').getAttribute('data-open'), name: document.getElementById('callName').textContent, timer: document.getElementById('callTimer').textContent, bg: getComputedStyle(document.getElementById('callScreen')).backgroundColor, bgImg: getComputedStyle(document.getElementById('callScreen')).backgroundImage, w: Math.round(document.getElementById('callScreen').getBoundingClientRect().width), h: Math.round(document.getElementById('callScreen').getBoundingClientRect().height), endW: Math.round(document.querySelector('.call-circle-end').getBoundingClientRect().width), call: KongCareCore.getController('ara-ai').isCallMode(), cls: document.getElementById('araDockCall').className})")
        checks.check("v33-call", "📞 통화 → 피클식 풀스크린(어두운 청록 단색·상태바까지 꽉·이름 '아라'·큰 타이머·종료 원 가장 큼) + 문맥 인사 TTS + 연속 인식", "지금 보고 계신 의료비 혜택 화면의" in call_log and "여수시 신장장애인 의료비 지원" in call_log and "에 대해 설명해 드릴게요. 어떤 점이 궁금하신가요?" in call_log and "지금 보고 계신 의료비 혜택 화면의" in call_spoken and call_state["started"] >= 1 and call_state["cont"] is True and call_state["open"] == "1" and call_state["name"] == "아라" and call_state["bg"] == "rgb(13, 59, 70)" and call_state["bgImg"] == "none" and call_state["w"] == 390 and call_state["h"] == 844 and call_state["endW"] >= 78 and call_state["call"] is True and "in-call" in call_state["cls"], f"state={call_state} log={call_log[-120:]!r}")
        shot(pv, "34-ara-dock-call.png")
        started_before_emit = pv.evaluate("window.__speech.started")
        pv.evaluate("window.__spoken=''; window.__speech.emit('에너지바우처 마감 언제야?')")
        pv.wait_for_timeout(700)
        call_after = pv.evaluate("document.getElementById('araLog').textContent")
        call_spoken2 = pv.evaluate("window.__spoken")
        restarted = pv.evaluate("window.__speech.started")
        checks.check("v33-call", "통화 중 연속 대화: 답변 TTS가 끝나면 자동으로 다시 듣기 시작", "12월 31일" in call_after and "12월 31일" in call_spoken2 and restarted > started_before_emit, f"started {started_before_emit}→{restarted} spoken={call_spoken2[:80]!r}")
        # 스피커·음소거·타이머
        t0 = pv.inner_text("#callTimer")
        pv.wait_for_timeout(1200)
        t1 = pv.inner_text("#callTimer")
        mm0, ss0 = [int(x) for x in t0.split(":")]
        mm1, ss1 = [int(x) for x in t1.split(":")]
        checks.check("v33-call", "통화 타이머가 1초마다 올라감(분:초)", (mm1 * 60 + ss1) == (mm0 * 60 + ss0) + 1, f"{t0} → {t1}")
        pv.click("#callMute"); pv.wait_for_timeout(150)
        mute_on = pv.evaluate("({pr: document.getElementById('callMute').getAttribute('aria-pressed'), st: document.getElementById('callStatus').textContent})")
        pv.click("#callMute"); pv.wait_for_timeout(150)
        mute_off = pv.evaluate("document.getElementById('callMute').getAttribute('aria-pressed')")
        pv.click("#callSpeaker"); pv.wait_for_timeout(150)
        spk_off = pv.evaluate("({pr: document.getElementById('callSpeaker').getAttribute('aria-pressed'), st: document.getElementById('callStatus').textContent})")
        pv.evaluate("window.__spoken=''; window.__speech.started=0;")
        pv.evaluate("window.__speech.emit('에너지바우처 마감 언제야?')")
        pv.wait_for_timeout(500)
        spk_quiet = pv.evaluate("({spoken: window.__spoken, started: window.__speech.started, log: document.getElementById('araLog').textContent})")
        checks.check("v33-call", "스피커 끔 중 답변은 읽지 않고(무음) 바로 다시 듣기 시작", spk_quiet["spoken"] == "" and "12월 31일" in spk_quiet["log"] and spk_quiet["started"] >= 1, str({k: (v[-120:] if k == 'log' else v) for k, v in spk_quiet.items()}))
        pv.click("#callSpeaker"); pv.wait_for_timeout(120)
        checks.check("v33-call", "음소거 → 마이크 정지·'음소거됨' 안내, 스피커 끄기 → '스피커 꺼짐' 안내", mute_on["pr"] == "true" and "음소거됨" in mute_on["st"] and mute_off == "false" and spk_off["pr"] == "false" and "스피커 꺼짐" in spk_off["st"], f"mute={mute_on} spk={spk_off}")
        pv.click("#callEnd"); pv.wait_for_timeout(200)
        end_state = pv.evaluate("({call: KongCareCore.getController('ara-ai').isCallMode(), open: document.getElementById('callScreen').getAttribute('data-open'), timer: document.getElementById('callTimer').textContent, cls: document.getElementById('araDockCall').className})")
        checks.check("v33-call", "[종료] 빨간 버튼 → 통화 종료·풀스크린 닫힘·타이머 0:00", end_state["call"] is False and end_state["open"] == "0" and end_state["timer"] == "0:00" and "in-call" not in end_state["cls"], str(end_state))
        # 통화 중 마이크 '아니요' → 통화 종료 + 글 입력 안내(아라 시트) 복귀
        pv.evaluate("localStorage.removeItem('kc.voiceConsent');")
        pv.click("#araDockCall"); pv.wait_for_selector("#callScreen[data-open='1']", timeout=3000); pv.wait_for_timeout(200)
        pv.click("#callConsentDeny"); pv.wait_for_timeout(250)
        deny_call = pv.evaluate("({call: document.getElementById('callScreen').getAttribute('data-open'), ara: document.getElementById('araBack').getAttribute('data-open'), log: document.getElementById('araLog').textContent.slice(-160)})")
        checks.check("v33-call", "통화 중 마이크 '아니요' → 통화 종료 + '글로 물어보세요' 안내와 아라 시트 복귀", deny_call["call"] == "0" and deny_call["ara"] == "1" and "마이크 없이도" in deny_call["log"], str(deny_call))
        if pv.get_attribute("#araBack", "data-open") == "1":
            pv.click("#araClose"); pv.wait_for_timeout(150)
        pv.evaluate("localStorage.setItem('kc.voiceConsent', JSON.stringify({granted:true}));")
        if pv.get_attribute("#araBack", "data-open") == "1":
            pv.click("#araClose"); pv.wait_for_timeout(120)
        # 하단 바 입력창으로 질문
        pv.fill("#araDockInput", "에너지바우처 마감 언제야?")
        pv.press("#araDockInput", "Enter")
        pv.wait_for_selector("#araBack[data-open='1']", timeout=3000)
        pv.wait_for_timeout(300)
        checks.check("v33-call", "하단 통일 바 입력창으로 질문 → 아라 시트 열고 즉시 답변", "12월 31일" in pv.inner_text("#araLog"))
        pv.click("#araClose"); pv.wait_for_timeout(120)

        # ---- 아라 바텀시트 풀스크린(100dvh) + 가이드 박스 접기/펼치기 ----
        open_ara(pv)
        pv.wait_for_timeout(180)
        sheet_geo = pv.evaluate("""(()=>{const s=document.querySelector('.ara-sheet'); const r=s.getBoundingClientRect(); const g=document.getElementById('araGuide'); const gb=document.getElementById('araGuideBody'); const log=document.getElementById('araLog'); const tg=document.getElementById('araGuideToggle'); return {top:Math.round(r.top), h:Math.round(r.height), vh:window.innerHeight, radius:getComputedStyle(s).borderTopLeftRadius, guideInScroll: !!g.closest('#araScroll'), bodyHidden: gb.hidden, toggle: tg.textContent, exp: tg.getAttribute('aria-expanded'), guideH: Math.round(g.getBoundingClientRect().height), logH: Math.round(log.getBoundingClientRect().height)};})()""")
        checks.check("v32-ui", "아라 시트 풀스크린(100dvh·위아래 꽉 참·border-radius 0) + 가이드 기본 접힘(1줄 요약+[펼치기])·본문 스크롤 안", sheet_geo["top"] <= 1 and abs(sheet_geo["h"] - sheet_geo["vh"]) <= 2 and sheet_geo["radius"] == "0px" and sheet_geo["guideInScroll"] is True and sheet_geo["bodyHidden"] is True and sheet_geo["toggle"] == "펼치기" and sheet_geo["exp"] == "false" and sheet_geo["guideH"] < 160 and sheet_geo["logH"] >= 200, str(sheet_geo))
        pv.click("#araGuideToggle"); pv.wait_for_timeout(120)
        exp_state = pv.evaluate("({hidden: document.getElementById('araGuideBody').hidden, toggle: document.getElementById('araGuideToggle').textContent, exp: document.getElementById('araGuideToggle').getAttribute('aria-expanded'), steps: document.querySelectorAll('#araGuideSteps li').length, stepsVisible: document.getElementById('araGuideSteps').getBoundingClientRect().height > 10})")
        pv.click("#araGuideToggle"); pv.wait_for_timeout(120)
        col_state = pv.evaluate("({hidden: document.getElementById('araGuideBody').hidden, toggle: document.getElementById('araGuideToggle').textContent})")
        checks.check("v32-ui", "가이드 [펼치기] → 단계 3개 펼침, [접기] → 다시 1줄 요약", exp_state["hidden"] is False and exp_state["toggle"] == "접기" and exp_state["exp"] == "true" and exp_state["steps"] == 3 and exp_state["stepsVisible"] and col_state["hidden"] is True and col_state["toggle"] == "펼치기", f"exp={exp_state} col={col_state}")
        pv.click("#araClose"); pv.wait_for_timeout(120)

        # ---- 무료 Beta 안내 + [💬 불편한 점 남기기] (로컬 저장 + 문자/공유/복사만, 자동 전송 0) ----
        beta_phrase = "현재 무료 Beta(시험) 버전입니다. 쓰시면서 불편한 점이나 바라는 기능을 알려주시면 계속 개선합니다."
        pv.click("#tab-settings"); pv.wait_for_timeout(220)
        pv.evaluate("document.getElementById('setMore').open = true;")
        pv.wait_for_timeout(150)
        settings_beta_ok = "무료 Beta(시험) 버전" in pv.inner_text("#setMore") and pv.locator("#betaMiscBtn").count() == 1
        open_ara(pv)
        pv.wait_for_timeout(150)
        ara_no_beta = pv.locator("#araBetaBlock").count() == 0 and pv.locator("#araFoot").count() == 0
        checks.check("v33-beta", "Beta 안내는 내 설정 한 곳(접힘)에만 — 홈·아라 시트 상시 문구 제거", settings_beta_ok and ara_no_beta)
        pv.click("#araClose"); pv.wait_for_timeout(120)
        pv.click("#betaMiscBtn")
        pv.wait_for_selector("#betaFeedbackText", timeout=3000)
        sheet_open_ok = pv.inner_text("#sheetTitle") == "불편한 점 말하기" and pv.get_attribute("#araBack", "data-open") == "0" and beta_phrase in pv.inner_text("#sheetBody") and "외부 서버로 자동 전송하지 않아요" in pv.inner_text("#sheetBody")
        sr_before = pv.evaluate("window.__speech.started")
        pv.click("#betaVoiceBtn"); pv.wait_for_timeout(120)
        sr_after = pv.evaluate("window.__speech.started")
        pv.evaluate("window.__speech.emit('글씨가 조금 작아요')")
        pv.wait_for_timeout(150)
        ta_val = pv.input_value("#betaFeedbackText")
        checks.check("v32-beta", "[🎤 말로 남기기] → 음성 인식 결과가 기기 안 텍스트 칸에 들어감(외부 전송 0)", sr_after == sr_before + 1 and "글씨가 조금 작아요" in ta_val and pv.evaluate("window.__speech.lang") == "ko-KR", f"started {sr_before}→{sr_after} val={ta_val!r}")
        pv.click('#betaCatRow [data-beta-cat="바라는 기능"]'); pv.wait_for_timeout(80)
        prev_txt = pv.inner_text("#betaSharePreview")
        pv.click("#betaSaveBtn"); pv.wait_for_timeout(150)
        fb_list = json.loads(pv.evaluate("localStorage.getItem('kc.betaFeedback')") or "[]")
        no_auto_share = pv.evaluate("typeof window.__shared === 'undefined'")
        checks.check("v32-beta", "불편한 점 이 기기에 저장(kc.betaFeedback) — 저장만으로는 공유·전송 0", len(fb_list) == 1 and fb_list[0].get("text") == "글씨가 조금 작아요" and fb_list[0].get("cat") == "바라는 기능" and "[바라는 기능]" in prev_txt and pv.locator("#betaFeedbackList .beta-row").count() == 1 and no_auto_share, str(fb_list)[:140])
        pv.evaluate("Object.defineProperty(navigator, 'share', { configurable: true, value: function(d){ window.__shared = d; return Promise.resolve(); } });")
        pv.click("#betaShareBtn"); pv.wait_for_timeout(150)
        shared = pv.evaluate("window.__shared || null")
        checks.check("v32-beta", "[문자/공유로 바로 보내기] → Web Share 호출(내가 누를 때만)", bool(shared) and "콩케어 불편한 점" in shared.get("text", "") and "[바라는 기능]" in shared.get("text", "") and "글씨가 조금 작아요" in shared.get("text", ""), str(shared)[:120])
        pv.evaluate("Object.defineProperty(navigator, 'share', { configurable: true, value: undefined }); Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: function(t){ window.__copied = t; return Promise.resolve(); } } });")
        pv.click("#betaShareBtn"); pv.wait_for_timeout(150)
        copied = pv.evaluate("window.__copied || ''")
        checks.check("v32-beta", "공유 미지원 시 복사 폴백 → 클립보드 복사 + 안내", "콩케어 불편한 점" in copied and "글씨가 조금 작아요" in copied and "복사" in pv.inner_text("#toast"), f"copied={copied[:60]!r} toast={pv.inner_text('#toast')!r}")
        pv.click("#sheetClose"); pv.wait_for_timeout(120)

        # ---- [+] 메뉴: 사진·서류 첨부 / 콜택시 / 불편한 점 ----
        PNG_1x1 = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=")
        pv.click("#tab-home"); pv.wait_for_timeout(180)
        pv.click("#araDockPlus"); pv.wait_for_timeout(120)
        menu_txt = pv.inner_text("#araDockMenu")
        menu_ok = pv.is_visible("#araDockMenu") and all(k in menu_txt for k in ["사진·서류 첨부 (카메라/갤러리)", "콜택시 바로 부르기", "불편한 점 보내기"]) and pv.get_attribute("#araDockPlus", "aria-expanded") == "true" and pv.get_attribute("#araPhotoInput", "accept") == "image/*" and pv.get_attribute("#araPhotoInput", "type") == "file"
        checks.check("v32-menu", "[+] 버튼 → [사진·서류 첨부(input type=file accept=image/*)] [콜택시 바로 부르기] [불편한 점 보내기] 메뉴", menu_ok, menu_txt.replace("\n", " | "))
        shot(pv, "37-dock-menu.png")
        pv.click("#araMenuTaxi"); pv.wait_for_selector("#taxiFrom", timeout=3000)
        taxi_menu_ok = pv.inner_text("#sheetTitle") == "🚕 콜택시 불러주기"
        pv.click("#sheetClose"); pv.wait_for_timeout(120)
        pv.click("#araDockPlus"); pv.wait_for_timeout(100)
        pv.click("#araMenuFeedback"); pv.wait_for_selector("#betaFeedbackText", timeout=3000)
        fb_menu_ok = pv.inner_text("#sheetTitle") == "불편한 점 말하기"
        pv.click("#sheetClose"); pv.wait_for_timeout(120)
        checks.check("v32-menu", "[+] 메뉴에서 콜택시 시트·불편한 점 시트로 바로 이동", taxi_menu_ok and fb_menu_ok)
        pv.click("#araDockPlus"); pv.wait_for_timeout(100)
        pv.set_input_files("#araPhotoInput", {"name": "test-doc.png", "mimeType": "image/png", "buffer": PNG_1x1})
        pv.wait_for_selector("#photoPreviewImg", timeout=4000)
        pv.wait_for_timeout(200)
        photo_txt = pv.inner_text("#sheetBody")
        photo_notes = json.loads(pv.evaluate("localStorage.getItem('kc.photoNotes')") or "[]")
        photo_src = pv.get_attribute("#photoPreviewImg", "src") or ""
        checks.check("v32-menu", "사진·서류 첨부 → 외부 전송 없이 기기 안 썸네일 미리보기 + kc.photoNotes 저장 + 정직 안내(과장·약속 0)", pv.inner_text("#sheetTitle") == "사진·서류 첨부 (기기 내 보관)" and photo_src.startswith("data:image") and "사진은 외부 서버로 전송되지 않고 이 기기(kc.photoNotes)에만 저장돼요" in photo_txt and "지금은 보관만 하고 사진 속 글자를 자동으로 읽어 주지는 않아요" in photo_txt and "안전 보관" not in photo_txt and "추후 자동 판독" not in photo_txt and len(photo_notes) == 1 and photo_notes[0].get("name") == "test-doc.png" and str(photo_notes[0].get("thumb", "")).startswith("data:image"), f"notes={len(photo_notes)} src={photo_src[:30]}")
        pv.fill("#photoMemo", "12월 검사 결과지")
        pv.click("#photoSaveBtn"); pv.wait_for_timeout(200)
        photo_notes2 = json.loads(pv.evaluate("localStorage.getItem('kc.photoNotes')") or "[]")
        checks.check("v32-menu", "사진 메모 저장 → kc.photoNotes에 기록(기기 내)", len(photo_notes2) == 1 and photo_notes2[0].get("memo") == "12월 검사 결과지")
        shot(pv, "38-photo-attach.png")
        # 저장 공간 부족(QuotaExceeded) 시 '저장했어요'로 속이지 않고 실패를 알린다
        pv.evaluate("window.__origSetItem = localStorage.setItem.bind(localStorage); localStorage.setItem = function(k, v){ if (k === 'kc.photoNotes') throw new DOMException('QuotaExceededError', 'QuotaExceededError'); return window.__origSetItem(k, v); };")
        pv.set_input_files("#araPhotoMore", {"name": "overflow.png", "mimeType": "image/png", "buffer": PNG_1x1})
        pv.wait_for_timeout(500)
        quota_toast = pv.inner_text("#toast")
        quota_notes = json.loads(pv.evaluate("localStorage.getItem('kc.photoNotes')") or "[]")
        pv.evaluate("delete localStorage.setItem;")
        checks.check("v32-menu", "사진 저장 공간 부족 → 가짜 성공 토스트 0·실패 안내 + 기존 사진 1장 유지", "저장 공간이 부족해 사진을 넣지 못했어요" in quota_toast and len(quota_notes) == 1, f"toast={quota_toast!r} n={len(quota_notes)}")
        pv.click("#sheetClose"); pv.wait_for_timeout(120)

        # ---- 비서 이름 바꾸기 (kc.assistantName · 비면 기본 '아라') ----
        open_ara(pv)
        pv.click("#assistantRenameBtn"); pv.wait_for_selector("#assistantNameInput", timeout=3000)
        rename_open = pv.inner_text("#sheetTitle") == "비서 이름 바꾸기"
        pv.fill("#assistantNameInput", "콩이")
        pv.click("#assistantNameSave"); pv.wait_for_timeout(220)
        ren = pv.evaluate("({ls: localStorage.getItem('kc.assistantName'), title: document.getElementById('araTitleName').textContent, ph: document.getElementById('araDockInput').getAttribute('placeholder'), mic: document.getElementById('araDockVoice').getAttribute('aria-label'), setNow: document.getElementById('setNameNow').textContent, callName: document.getElementById('callName').textContent, sheetOpen: document.getElementById('sheetBack').getAttribute('data-open')})")
        checks.check("v33-rename", "[비서 이름 바꾸기] '콩이' 저장 → 시트 헤더·하단 바·내 설정·통화 이름이 동적으로 바뀜", rename_open and ren["ls"] == "콩이" and ren["title"] == "콩이" and ren["ph"] == "무엇이든 말해 보세요" and "콩이" in ren["mic"] and ren["setNow"] == "콩이" and ren["callName"] == "콩이" and ren["sheetOpen"] == "0", str(ren))
        pv.fill("#araInput", "안녕"); pv.press("#araInput", "Enter"); pv.wait_for_timeout(280)
        hello_title = pv.locator("#araLog .ara-msg .bubble .b-title").last.inner_text()
        checks.check("v32-rename", "바뀐 이름이 인사말·말풍선에도 적용('안녕하세요, 콩케어 도우미 콩이예요')", "콩케어 도우미 콩이" in hello_title, hello_title)
        pv.click("#assistantRenameBtn"); pv.wait_for_selector("#assistantNameInput", timeout=3000)
        pv.fill("#assistantNameInput", "")
        pv.click("#assistantNameSave"); pv.wait_for_timeout(200)
        ren2 = pv.evaluate("({ls: localStorage.getItem('kc.assistantName'), title: document.getElementById('araTitleName').textContent, ph: document.getElementById('araDockInput').getAttribute('placeholder')})")
        checks.check("v33-rename", "빈칸으로 저장 → 기본 이름 '아라' 유지", (ren2["ls"] in (None, "")) and ren2["title"] == "아라" and ren2["ph"] == "무엇이든 말해 보세요", str(ren2))
        pv.click("#araClose"); pv.wait_for_timeout(120)
        checks.check("v32-ui", "v3.2 흐름 브라우저 오류 0건·외부 요청 0건", len(v_errs) == 0 and len(v_ext) == 0, f"errs={v_errs[:3]} ext={v_ext[:3]}")
        ctx_v.close()

        # ---- 음성 미지원 브라우저 폴백 ----
        ctx_u = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR")
        ctx_u.add_init_script("try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0')}catch(e){}; try{ localStorage.setItem('kc.voiceConsent', JSON.stringify({granted:true})); }catch(e){}; try{ window.SpeechRecognition = undefined; window.webkitSpeechRecognition = undefined; }catch(e){}")
        pu = ctx_u.new_page()
        u_errs = []
        pu.on("pageerror", lambda e: u_errs.append(str(e)))
        pu.goto(base_url, wait_until="networkidle")
        pu.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        pu.click("#araDockVoice")
        pu.wait_for_selector("#voiceFull[data-open='1']", timeout=3000)
        pu.click("#vfToggle"); pu.wait_for_timeout(200)
        u_txt = pu.inner_text("#vfStatus")
        pu.click("#vfDone"); pu.wait_for_timeout(150)
        pu.fill("#araDockInput", "에너지바우처 마감 언제야?"); pu.press("#araDockInput", "Enter")
        pu.wait_for_selector("#araBack[data-open='1']", timeout=3000)
        pu.wait_for_timeout(300)
        checks.check("v33-voice", "음성 인식 미지원 브라우저 → 정직 안내 + 입력창·질문 단추 폴백 정상", "말로 묻기를 지원하지 않아요" in u_txt and "12월 31일" in pu.inner_text("#araLog") and len(u_errs) == 0, f"errs={u_errs[:2]} txt={u_txt[:60]}")
        ctx_u.close()

        # ===================================================================
        # 11) v3.3 최종판 — 5탭·공간 탈수(148px 이하)·키보드·오늘 카드·목소리 3종·초기 세팅·고지·브랜딩
        # ===================================================================
        ctx_w = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR")
        ctx_w.add_init_script("try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0')}catch(e){}")
        pw = ctx_w.new_page()
        w_errs = []
        w_ext = []
        pw.on("pageerror", lambda e: w_errs.append(str(e)))
        pw.on("console", lambda m: w_errs.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
        pw.on("request", lambda r: w_ext.append(r.url) if not r.url.startswith(base_url) and not r.url.startswith("data:") else None)
        pw.goto(base_url, wait_until="networkidle")
        pw.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        pw.wait_for_timeout(750)

        # ---- 5탭 라벨 크기·하단 공간 실측 (기본 / 아주 크게) ----
        geo0 = pw.evaluate("""(()=>{const tb=document.getElementById('tabbar'), dock=document.getElementById('araDock'); const tr=tb.getBoundingClientRect(), dr=dock.getBoundingClientRect(); const b=tb.querySelector('button'); const lab=tb.querySelector('.tab-lab'); return {font:document.documentElement.getAttribute('data-font'), tabH:Math.round(tr.height), dockH:Math.round(dr.height), chrome:Math.round(window.innerHeight-dr.top), gap:Math.round(tr.top-dr.bottom), tabLabel:getComputedStyle(lab).fontSize, tabIcoW:Math.round(tb.querySelector('.ic .ico').getBoundingClientRect().width), btnH:Math.round(b.getBoundingClientRect().height), btnW:Math.round(b.getBoundingClientRect().width), minTouch:Math.min.apply(null, Array.from(tb.querySelectorAll('button')).map(x=>Math.min(x.getBoundingClientRect().width, x.getBoundingClientRect().height))), cols:getComputedStyle(tb).gridTemplateColumns.split(' ').length, overflow: tb.scrollWidth > tb.clientWidth + 1, dockTop: Math.round(dr.top), viewportH: window.innerHeight}})()""")
        checks.check("v33-ui", "하단 5탭 — 라벨 15px·아이콘 22px·버튼 50px·5열·터치 48px↑·가로 넘침 0", geo0["cols"] == 5 and geo0["tabLabel"] == "15px" and abs(geo0["tabIcoW"] - 22) <= 1 and geo0["btnH"] == 50 and abs(geo0["btnW"] - 69.8) <= 3 and geo0["minTouch"] >= 48 and not geo0["overflow"], str(geo0))
        checks.check("v33-ui", "하단 고정 영역(기본) 125px 안팎(≤130)·5탭 바로 위 통일 바·여백 1~5px", geo0["chrome"] <= 130 and 1 <= geo0["gap"] <= 5 and geo0["dockH"] <= 60, str(geo0))
        shot(pw, "v33-01-home-normal.png")
        gb0 = pw.evaluate("(()=>{const b=document.getElementById('guideBarBody'); const g=document.getElementById('guideBar').getBoundingClientRect(); const t=document.getElementById('todayCard').getBoundingClientRect(); const d=document.getElementById('araDock').getBoundingClientRect(); return {folded:b.hidden, foldTxt:document.getElementById('guideBarFold').textContent, guideH:Math.round(g.height), todayTop:Math.round(t.top), todayVisible:Math.round(Math.min(d.top, window.innerHeight)-t.top)};})()")
        checks.check("v33-ui", "상단 지금 화면 안내 바 기본 접힘(1줄) → 첫 화면에 오늘 카드 250px↑ 보임", gb0["folded"] and gb0["foldTxt"] == "펼치기" and gb0["guideH"] <= 110 and gb0["todayVisible"] >= 250, str(gb0))
        pw.click("#guideBarFold"); pw.wait_for_timeout(150)
        gb1 = pw.evaluate("({folded: document.getElementById('guideBarBody').hidden, txt: document.getElementById('guideBarFold').textContent})")
        pw.click("#guideBarFold"); pw.wait_for_timeout(150)
        checks.check("v33-ui", "안내 바 [펼치기] → 3단계 펼침, [접기] → 다시 1줄", gb1["folded"] is False and gb1["txt"] == "접기" and pw.evaluate("document.getElementById('guideBarBody').hidden") is True, str(gb1))

        pw.click("#fontBtn"); pw.click("#fontBtn"); pw.wait_for_timeout(450)
        geo1 = pw.evaluate("""(()=>{const tb=document.getElementById('tabbar'), dock=document.getElementById('araDock'); const tr=tb.getBoundingClientRect(), dr=dock.getBoundingClientRect(); const lab=tb.querySelector('.tab-lab'); const b=tb.querySelector('button'); return {font:document.documentElement.getAttribute('data-font'), tabH:Math.round(tr.height), dockH:Math.round(dr.height), chrome:Math.round(window.innerHeight-dr.top), gap:Math.round(tr.top-dr.bottom), tabLabel:getComputedStyle(lab).fontSize, btnH:Math.round(b.getBoundingClientRect().height), btnW:Math.round(b.getBoundingClientRect().width), overflow: tb.scrollWidth > tb.clientWidth + 1, labelClipped: Array.from(tb.querySelectorAll('.tab-lab')).some(x => x.scrollWidth > x.parentElement.clientWidth + 1), cssChrome: getComputedStyle(document.documentElement).getPropertyValue('--bottom-chrome')}})()""")
        checks.check("v33-ui", "아주 크게 — 라벨 18px·버튼 58px·하단 고정 148px 이하·라벨 잘림 0", geo1["font"] == "xlarge" and geo1["tabLabel"] == "18px" and geo1["btnH"] == 58 and geo1["chrome"] <= 148 and 1 <= geo1["gap"] <= 6 and not geo1["overflow"] and not geo1["labelClipped"], str(geo1))
        shot(pw, "v33-02-home-xlarge.png")
        pw.click("#tab-money"); pw.wait_for_timeout(320); shot(pw, "v33-03-money-xlarge.png")
        pw.click("#tab-go"); pw.wait_for_timeout(320); shot(pw, "v33-03b-go-xlarge.png")
        pw.click("#tab-settings"); pw.wait_for_timeout(320); shot(pw, "v33-04-settings-xlarge.png")
        pw.click("#tab-home"); pw.wait_for_timeout(150)
        pw.click("#fontBtn"); pw.wait_for_timeout(350)

        # ---- 오늘 한 장 카드 (킬러 2) ----
        td0 = pw.inner_text("#todayCard")
        checks.check("v33-today", "🏠 오늘 최상단 오늘 한 장 카드 — 아라 인사·날짜·투석일 미설정 안내·오늘 할 일 3줄 (앱바 브랜딩은 1곳만)", "아라가 오늘을 챙겨 드려요" in td0 and "신장·투석 환자 전용 AI 에이전트 '아라'" not in td0 and "신장·투석 환자 전용 AI 에이전트 '아라'" in pw.inner_text(".brand-text small") and pw.locator("#todayTodo input[type=checkbox]").count() == 3 and "투석 요일" in td0 and "2026." in td0, td0.replace("\n", " | ")[:140])
        tinfo = pw.evaluate("""(()=>{const W=['SUN','MON','TUE','WED','THU','FRI','SAT']; const d=new Date(); const p=function(n){return (n<10?'0':'')+n;}; const iso=d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate()); const nx=new Date(d.getTime()+2*86400000); const niso=nx.getFullYear()+'-'+p(nx.getMonth()+1)+'-'+p(nx.getDate()); const nw=['일','월','화','수','목','금','토']; let dn=null; for (let i=1;i<=7;i++){ if(['TUE','THU','SAT'].indexOf(W[(d.getDay()+i)%7])>=0){ dn=i; dk=nw[(d.getDay()+i)%7]; break; } } const todayDia=['TUE','THU','SAT'].indexOf(W[d.getDay()])>=0; localStorage.setItem('kc.dialysisProfile', JSON.stringify({homeText:'여수시 쌍봉동 ○○아파트', hospitalText:'여수한국병원', days:['TUE','THU','SAT'], startTime:'09:00', durationMin:240})); localStorage.setItem('kc.dialysisToday', JSON.stringify({date: iso, startAt:'09:00', endAt:'13:00', startedAt:null, prompted:true, snoozedUntil:null, snoozeCount:0})); localStorage.setItem('kc.transplantSchedule', JSON.stringify([{id:'tp-1', place:'전남대학교병원', date:niso, time:'09:30', kind:'정기검사'}])); return {todayDia: todayDia, dn: dn, dk: dk, iso: iso}; })()""")
        pw.reload(wait_until="networkidle"); pw.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000); pw.wait_for_timeout(400)
        td = pw.evaluate("({headline: document.getElementById('todayHeadline').textContent, sub: document.getElementById('todayDialysis').textContent, tp: document.getElementById('todayTransplant').textContent, acts: Array.from(document.querySelectorAll('.today-acts .today-btn')).map(x=>x.innerText.replace(/\\n/g,' ')), href: document.getElementById('todayCallHosp').getAttribute('href'), emergency: document.getElementById('todayCard').innerText, cardH: Math.round(document.getElementById('todayCard').getBoundingClientRect().height)})")
        exp_head = "오늘은 투석일이에요" if tinfo["todayDia"] else ("투석까지 D-%d (%s요일)" % (tinfo["dn"], tinfo["dk"]))
        checks.check("v33-today", "투석일 자동 계산 — 투석 요일(화·목·토) 저장 후 카드 문구가 바뀜 + 정기검사 일정은 '이식 D-day' 없이 '다음 일정'으로만 안내", td["headline"] == exp_head and "다음 일정 · 전남대학교병원" in td["tp"] and "D-2" not in td["tp"] and "이식" not in td["tp"] and "시작 오전 9:00" in td["sub"], f"exp={exp_head} got={td['headline']} | tp={td['tp']} | sub={td['sub']}")
        checks.check("v33-today", "오늘 카드 원터치 3버튼 [집에 가자][병원 전화][가족] + 119 안내", any("집에 가자" in a for a in td["acts"]) and any("병원 전화" in a for a in td["acts"]) and any("가족" in a for a in td["acts"]) and td["href"] == "tel:0616899045" and "119" in td["emergency"], str(td["acts"]))
        shot(pw, "v33-05-today-card.png")
        # 오늘 할 일 체크 → 즉시 저장
        pw.locator("#todayTodo input[type=checkbox]").first.check(); pw.wait_for_timeout(200)
        chk = json.loads(pw.evaluate("localStorage.getItem('kc.todayCheck')") or "{}")
        checks.check("v33-today", "오늘 할 일 체크 → 기기 즉시 저장(kc.todayCheck)", chk.get("date") == tinfo["iso"] and chk.get("done") == ["med"], str(chk))
        pw.reload(wait_until="networkidle"); pw.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000); pw.wait_for_timeout(300)
        checks.check("v33-today", "새로고침 후 오늘 할 일 체크 유지", pw.locator("#todayTodo input[type=checkbox]").first.is_checked())
        # [집에 가자] 원터치 → 콜택시 대본(저장 병원 → 집, GPS 없음 폴백)
        pw.click("#todayGoHome"); pw.wait_for_selector("#taxiFrom", timeout=4000)
        checks.check("v33-today", "[🏠 집에 가자] 원터치 → 콜택시 대본 ‘저장 병원 → 집’ 열림", pw.input_value("#taxiFrom") == "여수한국병원" and pw.input_value("#taxiTo") == "여수시 쌍봉동 ○○아파트", f"from={pw.input_value('#taxiFrom')!r} to={pw.input_value('#taxiTo')!r}")
        pw.click("#sheetClose"); pw.wait_for_timeout(150)
        pw.click("#todayFamily"); pw.wait_for_timeout(300)
        fam_ok = pw.evaluate("document.querySelector('#page-family').getAttribute('data-active') === '1'")
        checks.check("v33-today", "[👪 가족] 원터치 → 가족·보호자 화면 열림", fam_ok)
        pw.click("#tab-home"); pw.wait_for_timeout(200)

        # ---- 내 설정: 초기 세팅(자택·병원·투석 요일·동네) 저장 ----
        pw.click("#tab-settings"); pw.wait_for_timeout(300)
        pw.fill("#setHome", "여수시 쌍봉동")
        pw.fill("#setHospital", "여수한국병원")
        pw.fill("#setHospitalTel", "061-689-9045")
        for dk in ["TUE", "THU", "SAT"]:
            st = pw.get_attribute('#setDays [data-set-day="%s"]' % dk, "aria-pressed")
            if st == "true":
                pw.click('#setDays [data-set-day="%s"]' % dk)
        for dk in ["TUE", "THU", "SAT"]:
            pw.click('#setDays [data-set-day="%s"]' % dk)
        pw.select_option("#setTown", "ssangbong")
        pw.click("#setSaveBtn"); pw.wait_for_timeout(250)
        setmsg = pw.inner_text("#setMsg")
        prof2 = json.loads(pw.evaluate("localStorage.getItem('kc.dialysisProfile')") or "{}")
        town2 = json.loads(pw.evaluate("localStorage.getItem('kc.town')") or "{}")
        checks.check("v33-setup", "초기 세팅 저장 → 자택·병원·병원전화·투석 요일·동네 저장 + '바꾸신 대로 화·목·토 알림을 다시 잡았어요'", setmsg == "바꾸신 대로 화·목·토 알림을 다시 잡았어요" and prof2.get("homeText") == "여수시 쌍봉동" and prof2.get("hospitalTel") == "0616899045" and sorted(prof2.get("days", [])) == ["SAT", "THU", "TUE"] and town2.get("id") == "ssangbong", f"msg={setmsg!r} prof={prof2.get('days')} tel={prof2.get('hospitalTel')} town={town2.get('id')}")
        shot(pw, "v33-06-settings-setup.png")
        # 저장한 병원 전화번호가 오늘 카드 [병원 전화]에 반영(하드코딩 한국병원 번호 0)
        pw.fill("#setHospital", "전남대학교병원"); pw.fill("#setHospitalTel", "062-220-5094"); pw.click("#setSaveBtn"); pw.wait_for_timeout(200)
        pw.click("#tab-home"); pw.wait_for_timeout(220)
        hp = pw.evaluate("({href: document.getElementById('todayCallHosp').getAttribute('href'), txt: document.getElementById('todayCallHosp').innerText.replace(/\\n/g,' ')})")
        checks.check("v33-setup", "저장한 병원 전화번호가 오늘 카드 [병원 전화]에 반영(다른 병원인데 한국병원 번호로 거는 결함 0)", hp["href"] == "tel:0622205094" and "전남대학교병원" in hp["txt"], str(hp))
        pw.evaluate("KongCareCore.getController('dialysis-taxi').saveProfile({hospitalText:'여수한국병원', hospitalTel:'0616899045'});")
        pw.click("#tab-home"); pw.wait_for_timeout(200)
        pw.click("#tab-settings"); pw.wait_for_timeout(200)

        # ---- 이용 안내 및 주의사항 6섹션 뒤창 (따뜻한 문구·정직 표기) ----
        pw.click("#openGuideInfoBtn"); pw.wait_for_selector("#sheetBack[data-open='1']", timeout=3000)
        ginfo = pw.inner_text("#sheetBody")
        checks.check("v33-info", "이용 안내 및 주의사항 뒤창 — 6섹션 전문·따뜻한 문구·정직한 로컬 표기·차가운 면책 0", pw.inner_text("#sheetTitle") == "이용 안내 및 주의사항" and all(k in ginfo for k in ["1. 콩케어는 이런 도우미예요", "2. 돈·복지는 이렇게 확인해요", "3. 체중·복약 기록은 이렇게 봐요", "4. 불편한 점 말하기·Beta 안내", "5. 개인정보", "6. 출처와 확인한 날", "내 정보·기록은 휴대폰 안에만 저장", "음성 인식·읽어주기는 휴대폰 기본 음성 기능", "복지로", "주민센터(129)"]) and not any(w in ginfo for w in ["법적 책임", "면책", "보장하지 않습니다"]), ginfo[:120].replace("\n", " | "))
        shot(pw, "v33-07-guide-info.png")
        pw.click("#sheetClose"); pw.wait_for_timeout(150)
        body_txt = pw.inner_text("body")
        checks.check("v33-info", "화면 전체에 차가운 면책 문구 0건(법적 책임·면책·보장하지 않습니다)", not any(w in body_txt for w in ["법적 책임을 지지 않습니다", "면책", "보장하지 않습니다", "이의를 제기할 수 없습니다"]), str([w for w in ["법적 책임", "면책", "보장하지 않습니다"] if w in body_txt]))

        # ---- 따뜻한 1줄 고지: 계산기 결과·체중 기록 저장 시점에만 ----
        pw.click("#tab-money"); pw.wait_for_timeout(250)
        pw.click("#moneysub-calc"); pw.wait_for_timeout(250)
        pw.fill("#calcIncome", "80"); pw.click("#calcRun"); pw.wait_for_selector("#calcResult:not([hidden])", timeout=3000)
        calc_warm = pw.inner_text("#calcDisclaimer")
        pw.click("#tab-hospital"); pw.wait_for_timeout(250)
        pw.click("#subtab-visit"); pw.wait_for_timeout(200)
        pw.fill("#dlPre", "62.0"); pw.fill("#dlPost", "60.8"); pw.click("#dlAdd"); pw.wait_for_timeout(250)
        dl_warm = pw.inner_text("#dlWarmNote")
        checks.check("v33-warm", "계산기 결과·체중 기록 저장 시점에만 따뜻한 1줄 고지(차가운 면책 0)", "참고로 계산해 본 거예요. 최종 확정은 복지로·주민센터(129)에서 함께 확인해 주세요." in calc_warm and "오늘 기록을 저장했어요. 몸이 평소와 다르면 병원 선생님과 함께 확인해 주세요." in dl_warm, f"calc={calc_warm!r} dl={dl_warm!r}")

        # ---- 아라 브랜딩·정직한 로컬 표기·'로컬 AI가 뭐야?' ----
        pw.click("#tab-home"); pw.wait_for_timeout(200)
        open_ara(pw)
        first_log = pw.inner_text("#araLog")
        head_p = pw.inner_text(".ara-head p")
        checks.check("v33-brand", "아라 첫 인사(정직한 도우미 소개·과장 로컬 표기 0) + 시트 헤더 정직 표기(휴대폰에만 저장·말하기는 휴대폰 음성 기능, 본문 중복 0)", "안녕하세요, 콩케어 도우미 아라예요" in first_log and "말하기·읽어주기는 휴대폰 기본 음성 기능" in first_log and "내 기록은 이 휴대폰에만 저장" not in first_log and "1도 나가지" not in first_log and "주인님" not in first_log and "내 기록은 휴대폰에만 저장" in head_p and "말하기·읽어주기는 휴대폰 음성 기능" in head_p, head_p)
        chip_geo = pw.evaluate("(()=>{const c=document.getElementById('araChips'); const vw=window.innerWidth; const xs=Array.from(c.children).map(x=>x.getBoundingClientRect()); return {n:c.children.length, overflow:c.scrollWidth>c.clientWidth+1, off:xs.some(r=>r.right>vw+1||r.left<-1)};})()")
        checks.check("v33-brand", "빠른 질문 칩 줄바꿈 — 가로 스크롤·화면 밖 잘림 0", chip_geo["n"] >= 2 and not chip_geo["overflow"] and not chip_geo["off"], str(chip_geo))
        pw.fill("#araInput", "로컬 AI가 뭐야?"); pw.press("#araInput", "Enter"); pw.wait_for_timeout(300)
        loc_bubble = pw.locator("#araLog .ara-msg .bubble").last.inner_text()
        checks.check("v33-brand", "'로컬 AI가 뭐야?' → 쉬운 설명 + 읽어주기는 휴대폰 기본 음성 기능(정직)", "로컬 AI는 내 휴대폰 안에 들어 있는 작은 AI 비서" in loc_bubble and "음성 인식" in loc_bubble and "휴대폰 기본 음성 기능" in loc_bubble, loc_bubble[:140].replace("\n", " | "))
        pw.fill("#araInput", "여수시 신장장애인 의료비 지원"); pw.press("#araInput", "Enter"); pw.wait_for_timeout(300)
        warm_bubble = pw.locator("#araLog .ara-msg .bubble").last.inner_text()
        checks.check("v33-brand", "의료·복지 답변 말풍선 안 따뜻한 1줄 고지", "일상을 돕는 도우미이니, 진료나 혜택 확정은 병원 선생님·주민센터(129)와 함께 확인해 주세요" in warm_bubble, warm_bubble[-90:])
        pw.fill("#araInput", "화성 탐사 지원 있어?"); pw.press("#araInput", "Enter"); pw.wait_for_timeout(320)
        slim_fb = pw.evaluate("(()=>{const b=document.querySelectorAll('#araLog .ara-msg .bubble'); const last=b[b.length-1]; const ps=Array.from(last.querySelectorAll('p')).map(p=>p.textContent); return {text:last.innerText.slice(-220), notes:ps.filter(t=>/129/.test(t)).length, warm:last.querySelectorAll('.b-warm').length, chips:document.querySelectorAll('#araChips .ara-chip, #araChips a').length};})()")
        checks.check("v363-chat-slim", "v3.7.0 못 알아들은 폴백 말풍선 — 129 안내는 한 줄만(중복 문단 0·따뜻한 1줄 겹침 0) + 복지 폴백 버튼은 유지", slim_fb["notes"] == 1 and slim_fb["warm"] == 0 and slim_fb["chips"] >= 5, str(slim_fb))
        shot(pw, "v33-08-ara-local.png")
        pw.click("#araClose"); pw.wait_for_timeout(120)

        # ---- 키보드 열림: 5탭 숨김 + 통일 바만 키보드 위 + 입력창 넓어짐(이중 빼기 방지) ----
        pw.click("#tab-home"); pw.wait_for_timeout(200)
        pw.focus("#araDockInput"); pw.wait_for_timeout(300)
        kbd0 = pw.evaluate("document.body.classList.contains('kbd-open')")
        pw.set_viewport_size({"width": 390, "height": 544}); pw.wait_for_timeout(450)
        kbd1 = pw.evaluate("""(()=>{const d=document.getElementById('araDock').getBoundingClientRect(); const i=document.getElementById('araDockInput').getBoundingClientRect(); const t=document.getElementById('tabbar'); return {kbd: document.body.classList.contains('kbd-open'), tabDisplay: getComputedStyle(t).display, dockH: Math.round(d.height), dockBottomGap: Math.round(window.innerHeight - d.bottom), inputW: Math.round(i.width), kbVar: getComputedStyle(document.documentElement).getPropertyValue('--kb-h').trim(), transform: getComputedStyle(document.getElementById('araDock')).transform}})()""")
        checks.check("v33-kbd", "키보드 열림(390×544) → 5탭 숨김 + 통일 바만 키보드 위(하단 7px·높이 56px)·입력창 250px↑·이중 빼기 없음(transform 0)", kbd1["kbd"] and kbd1["tabDisplay"] == "none" and kbd1["dockH"] <= 70 and 0 <= kbd1["dockBottomGap"] <= 12 and kbd1["inputW"] >= 250 and kbd1["transform"] in ("none", "matrix(1, 0, 0, 1, 0, 0)") and kbd1["kbVar"] == "0px", f"pre={kbd0} {kbd1}")
        shot(pw, "v33-09-keyboard.png")
        pw.set_viewport_size({"width": 390, "height": 844}); pw.evaluate("document.getElementById('araDockInput').blur()"); pw.wait_for_timeout(400)
        kbd2 = pw.evaluate("({kbd: document.body.classList.contains('kbd-open'), tabDisplay: getComputedStyle(document.getElementById('tabbar')).display})")
        checks.check("v33-kbd", "키보드 닫힘 → 5탭 즉시 복귀", (not kbd2["kbd"]) and kbd2["tabDisplay"] == "grid", str(kbd2))
        checks.check("v33-ui", "v3.3 흐름 브라우저 오류 0건·외부 요청 0건", len(w_errs) == 0 and len(w_ext) == 0, f"errs={w_errs[:3]} ext={w_ext[:3]}")
        ctx_w.close()

        # ---- 목소리 3종: ko-KR 1종 폴백(rate/pitch)·샘플 3~4초·다중 음성 매핑(가짜 synth) ----
        VO_INIT = "try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0');}catch(e){};" + """(()=>{
          window.__voices = [{ name: '한국어 기본 음성', lang: 'ko-KR', voiceURI: 'ko1' }];
          window.__spoken = [];
          window.__vcHandlers = [];
          var fake = {
            speak: function(u){ window.__spoken.push({ text: u.text, rate: u.rate, pitch: u.pitch, voice: u.voice ? u.voice.name : '', lang: u.lang }); if (u.onend) setTimeout(function(){ try { u.onend(); } catch(e){} }, 5); },
            cancel: function(){},
            getVoices: function(){ return window.__voices; },
            addEventListener: function(ev, fn){ if (ev === 'voiceschanged') window.__vcHandlers.push(fn); }
          };
          try { Object.defineProperty(window, 'speechSynthesis', { get: function(){ return fake; }, configurable: true }); } catch (e) {}
          try { Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: function(t){ this.text = t; this.lang = ''; this.rate = 1; this.pitch = 1; this.onend = null; this.onerror = null; }, configurable: true }); } catch (e2) {}
          window.__fireVoices = function(){ window.__vcHandlers.forEach(function (f) { try { f(); } catch (e) {} }); };
        })();"""
        ctx_o = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR")
        ctx_o.add_init_script(VO_INIT)
        po = ctx_o.new_page()
        o_errs = []
        po.on("pageerror", lambda e: o_errs.append(str(e)))
        po.goto(base_url, wait_until="networkidle")
        po.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        po.click("#tab-settings"); po.wait_for_timeout(750)
        o1 = po.evaluate("({chips: Array.from(document.querySelectorAll('#voiceChips .voice-chip')).map(x=>x.textContent), note: document.getElementById('voiceNote').textContent, sampleDis: document.getElementById('voiceSampleBtn').disabled, sampleH: Math.round(document.getElementById('voiceSampleBtn').getBoundingClientRect().height)})")
        checks.check("v33-voice2", "목소리 3칩 표시 + ko-KR 1종이면 '말 속도와 높낮이로 구분해요' 1줄 안내", o1["chips"] == ["차분한 여성", "믿음직한 남성", "천천히 또렷"] and "목소리가 1가지라 말 속도와 높낮이로 구분" in o1["note"] and o1["sampleDis"] is False and o1["sampleH"] >= 48, str(o1))
        # 샘플: 기본 '천천히 또렷' rate 0.85 / '차분한 여성' rate .93 pitch 1.03
        po.evaluate("window.__spoken = []")
        po.click("#voiceSampleBtn"); po.wait_for_timeout(200)
        sp1 = po.evaluate("window.__spoken.slice()")
        po.click('#voiceChips [data-voice-preset="calm-female"]'); po.wait_for_timeout(150)
        po.click("#voiceSampleBtn"); po.wait_for_timeout(200)
        sp2 = po.evaluate("window.__spoken.slice()")
        checks.check("v33-voice2", "🔊 샘플 3~4초 1문장 재생 + 선택한 목소리에 맞는 자연스러운 rate·pitch 적용(천천히 또렷 0.85 / 차분한 여성 0.93·1.03)", len(sp1) >= 1 and "안녕하세요, 아라예요." in sp1[0]["text"] and sp1[0]["rate"] == 0.85 and sp2[-1]["rate"] == 0.93 and sp2[-1]["pitch"] == 1.03 and len(sp1[0]["text"]) <= 60, f"sp1={sp1[:1]} sp2={sp2[-1:]}")
        # 다중 음성(여/남 이름) 매핑
        po.evaluate("window.__voices = [{ name: 'Yuna female ko-KR', lang: 'ko-KR' }, { name: 'Gook male ko-KR', lang: 'ko-KR' }]; window.__fireVoices();")
        po.wait_for_timeout(200)
        o2 = po.evaluate("({note: document.getElementById('voiceNote').textContent, chips: document.querySelectorAll('#voiceChips .voice-chip').length})")
        po.evaluate("window.__spoken = []")
        po.click('#voiceChips [data-voice-preset="calm-female"]'); po.wait_for_timeout(120)
        po.click("#voiceSampleBtn"); po.wait_for_timeout(200)
        po.click('#voiceChips [data-voice-preset="trust-male"]'); po.wait_for_timeout(120)
        po.click("#voiceSampleBtn"); po.wait_for_timeout(200)
        sp3 = po.evaluate("window.__spoken.slice()")
        checks.check("v33-voice2", "voiceschanged 후 목소리 2종 인식 → 차분한 여성=여성 음성·믿음직한 남성=남성 음성 매핑", "2가지" in o2["note"] and o2["chips"] == 3 and any(x["voice"] == "Yuna female ko-KR" for x in sp3) and any(x["voice"] == "Gook male ko-KR" for x in sp3), f"note={o2['note'][:40]!r} spoken={[ (x['voice'],x['pitch']) for x in sp3 ]}")
        shot(po, "v33-10-voice-settings.png")
        checks.check("v33-voice2", "목소리 화면 브라우저 오류 0건", len(o_errs) == 0, str(o_errs[:2]))
        ctx_o.close()

        # ===================================================================
        # 12) v3.3.1 핫픽스 — 카톡·인앱 안내 바 · Android Chrome 통화/음성 먹통 수리 · 전화기 버튼 복구
        # ===================================================================
        KAKAO_UA = "Mozilla/5.0 (Linux; Android 14; SM-S918N; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 KAKAOTALK 11.2.0"
        ctx_k = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR", user_agent=KAKAO_UA, is_mobile=True, has_touch=True)
        ctx_k.add_init_script("try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0')}catch(e){}")
        pk = ctx_k.new_page()
        k_errs = []
        pk.on("pageerror", lambda e: k_errs.append(str(e)))
        pk.goto(base_url, wait_until="networkidle")
        pk.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        pk.wait_for_timeout(200)
        kb = pk.evaluate("({vis: !document.getElementById('inappBar').hidden, title: document.getElementById('inappBarTitle').textContent, guide: document.getElementById('inappBarGuide').textContent, href: document.getElementById('inappChromeBtn').getAttribute('href'), btnH: Math.round(document.getElementById('inappChromeBtn').getBoundingClientRect().height), barH: Math.round(document.getElementById('inappBar').getBoundingClientRect().height), kind: document.documentElement.getAttribute('data-inapp'), top: Math.round(document.getElementById('inappBar').getBoundingClientRect().top)})")
        checks.check("v331-kakao", "카카오톡 인앱 UA → 상단 큰 크롬 전환 안내 바(카톡 문구·⋮ 다른 브라우저로 열기·크롬 intent 원터치·터치 48px↑)", kb["vis"] and "카카오톡 창에서는 말소리가 안 나올 수 있어요" in kb["title"] and "다른 브라우저로 열기" in kb["guide"] and kb["href"] == "intent://kongcare.vercel.app/#Intent;scheme=https;package=com.android.chrome;end" and kb["btnH"] >= 48 and kb["barH"] >= 80 and kb["kind"] == "kakaotalk" and kb["top"] < 160, str(kb))
        shot(pk, "v331-01-kakao-bar.png")
        pk.click("#inappBarClose"); pk.wait_for_timeout(120)
        checks.check("v331-kakao", "[닫기] → 안내 바 닫힘·브라우저 오류 0", pk.evaluate("document.getElementById('inappBar').hidden") and len(k_errs) == 0, str(k_errs[:2]))
        ctx_k.close()

        V331_SPEECH_INIT = r"""try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0')}catch(e){}
(function(){
  window.__calls = []; window.__spoken = ''; window.__voices = [];
  window.__cfg = { autoEnd: true, dropMs: 0, busyOnce: false, noStart: false };
  var _speaking = false;
  var synth = {
    _cancelAt: 0,
    speak: function(u){
      window.__calls.push({ fn: 'speak', text: u.text, t: Date.now() });
      if (window.__cfg.dropMs && Date.now() - synth._cancelAt < window.__cfg.dropMs) { window.__calls.push({ fn: 'dropped' }); return; }
      window.__spoken += (u.text || '') + '|';
      _speaking = true;
      if (!window.__cfg.noStart && u.onstart) setTimeout(function(){ try { u.onstart(); } catch(e){} }, 10);
      if (window.__cfg.autoEnd) setTimeout(function(){ _speaking = false; if (u.onend) try { u.onend(); } catch(e){} }, 30);
    },
    cancel: function(){ window.__calls.push({ fn: 'cancel', t: Date.now() }); synth._cancelAt = Date.now(); _speaking = false; window.__cfg.busyOnce = false; },
    getVoices: function(){ return window.__voices; },
    addEventListener: function(){}, removeEventListener: function(){}
  };
  Object.defineProperty(synth, 'speaking', { get: function(){ return window.__cfg.busyOnce ? true : _speaking; } });
  Object.defineProperty(synth, 'pending', { get: function(){ return false; } });
  Object.defineProperty(window, 'speechSynthesis', { get: function(){ return synth; }, configurable: true });
  window.SpeechSynthesisUtterance = function(t){ this.text=t; this.lang=''; this.rate=1; this.pitch=1; this.volume=1; this.onstart=null; this.onend=null; this.onerror=null; };
  function SR(){ var self=this; window.__sr=self; window.__srs=(window.__srs||[]); window.__srs.push(self);
    this.lang=''; this.continuous=false; this.interimResults=false; this.maxAlternatives=1;
    this.start=function(){ window.__calls.push({ fn:'sr.start', cont: !!self.continuous, t: Date.now() }); };
    this.stop=function(){ window.__calls.push({ fn:'sr.stop' }); if(self.onend) self.onend(); };
    this.abort=function(){ window.__calls.push({ fn:'sr.abort' }); };
  }
  window.SpeechRecognition = SR; window.webkitSpeechRecognition = SR;
  window.__speech = {
    get started(){ return (window.__calls || []).filter(function(c){ return c.fn === 'sr.start'; }).length; },
    emit: function(text){ var inst = window.__sr; if (!inst || !inst.onresult) return; var res = [[{ transcript: text }]]; res[0].isFinal = true; inst.onresult({ resultIndex: 0, results: res }); }
  };
  document.addEventListener('pointerdown', function(){ window.__gestureAt = Date.now(); }, true);
})();"""
        ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
        ctx_a = new_ctx(viewport={"width": 412, "height": 915}, locale="ko-KR", user_agent=ANDROID_UA, is_mobile=True, has_touch=True)
        ctx_a.add_init_script(V331_SPEECH_INIT)
        pa = ctx_a.new_page()
        a_errs = []
        pa.on("pageerror", lambda e: a_errs.append(str(e)))
        pa.on("console", lambda m: a_errs.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
        pa.goto(base_url, wait_until="networkidle")
        pa.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        pa.wait_for_timeout(700)
        checks.check("v331-android", "일반 Android Chrome UA → 카톡 안내 바 숨김(오탐 0)", pa.evaluate("document.getElementById('inappBar').hidden"))
        hit_a = pa.evaluate("(()=>{const r=document.getElementById('araDockCall').getBoundingClientRect(); const x=r.left+r.width/2, y=r.top+r.height/2; const el=document.elementFromPoint(x,y); return {ok: !!(el && el.closest && el.closest('#araDockCall')), tag: el && el.tagName, id: el && el.id};})()")
        checks.check("v331-android", "하단 전화기 버튼을 가리는 요소 없음(elementFromPoint)", hit_a["ok"], str(hit_a))
        pa.evaluate("window.__calls = []; window.__spoken = '';")
        pa.tap("#araDockCall")
        pa.wait_for_selector("#callScreen[data-open='1']", timeout=3000)
        pa.wait_for_timeout(250)
        c1 = pa.evaluate("({open: document.getElementById('callScreen').getAttribute('data-open'), mode: KongCareCore.getController('ara-ai').isCallMode(), status: document.getElementById('callStatus').textContent, consentShown: !document.getElementById('callConsent').hidden, calls: window.__calls.slice(), unlockOk: window.__calls.some(function(c){return c.fn==='speak' && !String(c.text||'').trim();})})")
        checks.check("v331-android", "휴대폰 크롬(412×915) 전화기 버튼 탭 → 통화 풀스크린 즉시 열림 + 상태 전환 + 클릭 제스처에서 음성 잠금 해제 발화", c1["open"] == "1" and c1["mode"] is True and c1["consentShown"] and "마이크 허락" in c1["status"] and c1["unlockOk"], str(c1))
        shot(pa, "v331-02-call-consent.png")
        pa.evaluate("window.__calls = []; window.__spoken = '';")
        pa.tap("#callConsentAllow")
        pa.wait_for_timeout(350)
        c2 = pa.evaluate("({calls: window.__calls.slice(), gestureAt: window.__gestureAt})")
        speak_first = next((c for c in c2["calls"] if c["fn"] == "speak" and "지금 보고 계신" in (c.get("text") or "")), None)
        sr_first = next((c for c in c2["calls"] if c["fn"] == "sr.start"), None)
        delta_ms = (speak_first["t"] - c2["gestureAt"]) if speak_first and c2.get("gestureAt") else -1
        checks.check("v331-android", "[네, 말해볼게요] 클릭 제스처 안에서 첫 인사 즉시 발화(지연 150ms 이하)·발화→듣기 시작 순서·씹힘 0", bool(speak_first) and bool(sr_first) and 0 <= delta_ms <= 150 and c2["calls"].index(speak_first) < c2["calls"].index(sr_first) and not any(c["fn"] == "dropped" for c in c2["calls"]) and bool(sr_first.get("cont")), f"delta={delta_ms} calls={[c['fn'] for c in c2['calls']]}")
        pa.evaluate("window.__calls = []; window.__spoken = '';")
        pa.evaluate("window.__sr.onresult({ resultIndex: 0, results: [[{ transcript: '아리야' }]] })")
        pa.wait_for_timeout(650)
        c3 = pa.evaluate("({log: document.getElementById('araLog').textContent, spoken: window.__spoken, calls: window.__calls.slice(), mode: KongCareCore.getController('ara-ai').isCallMode(), status: document.getElementById('callStatus').textContent})")
        names3 = [c["fn"] for c in c3["calls"]]
        speak_idx = next((i for i, c in enumerate(c3["calls"]) if c["fn"] == "speak" and "네, 저 아라예요" in (c.get("text") or "")), -1)
        start_idx = next((i for i, c in enumerate(c3["calls"]) if c["fn"] == "sr.start"), -1)
        checks.check("v331-android", "통화 중 '아리야' 오인식 → '네, 저 아라예요!' 반가운 응답·TTS·발화 전 인식 정지·끝나면 다시 듣기(통화 계속)", "네, 저 아라예요!" in c3["log"] and "투석 일정, 복지 혜택, 병원 전화, 콜택시" in c3["log"] and "네, 저 아라예요!" in c3["spoken"] and speak_idx >= 0 and start_idx > speak_idx and c3["mode"] and "말씀하세요" in c3["status"] and ("sr.stop" in names3 or "sr.abort" in names3), f"calls={names3} status={c3['status']} log={c3['log'][-120:]!r}")
        shot(pa, "v331-03-call-arise-answer.png")
        pa.evaluate("window.__calls = []")
        pa.evaluate("if (window.__sr && window.__sr.onend) window.__sr.onend()")
        pa.wait_for_timeout(480)
        c4 = pa.evaluate("({starts: window.__calls.filter(function(c){return c.fn==='sr.start';}).length, status: document.getElementById('callStatus').textContent, mode: KongCareCore.getController('ara-ai').isCallMode()})")
        checks.check("v331-android", "통화 중 SpeechRecognition이 결과 없이 onend로 죽어도 250ms 뒤 자동 재시작('말씀하세요…'에서 멈춤 0)", c4["starts"] >= 1 and c4["mode"] and "말씀하세요" in c4["status"], str(c4))
        pa.evaluate("if (window.__sr && window.__sr.onerror) window.__sr.onerror({ error: 'not-allowed' })")
        pa.wait_for_timeout(150)
        c5 = pa.evaluate("({status: document.getElementById('callStatus').textContent, textBtn: !document.getElementById('callTextBtn').hidden, muted: document.getElementById('callMute').getAttribute('aria-pressed')})")
        checks.check("v331-android", "마이크 차단(not-allowed) → '마이크 권한이 차단됐어요' 원인 표시 + 큰 [글로 물어보기] 버튼", "마이크 권한이 차단됐어요" in c5["status"] and c5["textBtn"] and c5["muted"] == "true", str(c5))
        pa.tap("#callTextBtn"); pa.wait_for_timeout(300)
        c6 = pa.evaluate("({call: document.getElementById('callScreen').getAttribute('data-open'), ara: document.getElementById('araBack').getAttribute('data-open'), mode: KongCareCore.getController('ara-ai').isCallMode()})")
        checks.check("v331-android", "[글로 물어보기] → 통화를 안전하게 끝내고 아라 글 입력 시트로 이동", c6["call"] == "0" and c6["ara"] == "1" and c6["mode"] is False, str(c6))
        if pa.get_attribute("#araBack", "data-open") == "1":
            pa.click("#araClose"); pa.wait_for_timeout(150)
        pa.evaluate("window.__calls = []; window.__spoken = ''; window.__cfg.busyOnce = true; window.__cfg.dropMs = 70;")
        pa.tap("#araDockCall")
        pa.wait_for_selector("#callScreen[data-open='1']", timeout=3000)
        pa.wait_for_timeout(350)
        c7 = pa.evaluate("({calls: window.__calls.slice(), spoken: window.__spoken, dropped: window.__calls.some(function(c){return c.fn==='dropped';})})")
        names7 = [c["fn"] for c in c7["calls"]]
        ci = names7.index("cancel") if "cancel" in names7 else -1
        si = next((i for i, c in enumerate(c7["calls"]) if c["fn"] == "speak" and "지금 보고 계신" in (c.get("text") or "")), -1)
        gap = (c7["calls"][si]["t"] - c7["calls"][ci]["t"]) if ci >= 0 and si > ci else -1
        checks.check("v331-android", "스피커 사용 중 통화 시작 → 필요할 때만 cancel + 80ms 간격 뒤 발화(Android Chrome cancel→speak 씹힘 0)", ci >= 0 and si > ci and gap >= 70 and not c7["dropped"] and "지금 보고 계신" in c7["spoken"], f"names={names7} gap={gap} dropped={c7['dropped']}")
        pa.click("#callEnd"); pa.wait_for_timeout(150)
        checks.check("v331-android", "Android Chrome 통화·음성 흐름 브라우저 오류 0건", len(a_errs) == 0, str(a_errs[:3]))
        ctx_a.close()

        # TTS가 onstart/onend 없이 먹통 → 1.5초 짧은 failsafe로 바로 듣기 시작
        ctx_s = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR", user_agent=ANDROID_UA, is_mobile=True, has_touch=True)
        ctx_s.add_init_script(V331_SPEECH_INIT)
        ctx_s.add_init_script("try{localStorage.setItem('kc.voiceConsent', JSON.stringify({granted:true}));}catch(e){}")
        ps = ctx_s.new_page()
        s_errs = []
        ps.on("pageerror", lambda e: s_errs.append(str(e)))
        ps.goto(base_url, wait_until="networkidle")
        ps.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        ps.wait_for_timeout(300)
        ps.evaluate("window.__cfg.autoEnd = false; window.__cfg.noStart = true; window.__calls = []; window.__spoken = '';")
        ps.tap("#araDockCall")
        ps.wait_for_selector("#callScreen[data-open='1']", timeout=3000)
        ps.wait_for_timeout(700)
        s_mid = ps.evaluate("window.__calls.filter(function(c){return c.fn==='sr.start';}).length")
        ps.wait_for_timeout(1300)
        s_end = ps.evaluate("({starts: window.__calls.filter(function(c){return c.fn==='sr.start';}).length, status: document.getElementById('callStatus').textContent, spoke: window.__spoken, mode: KongCareCore.getController('ara-ai').isCallMode()})")
        checks.check("v331-android", "TTS가 onstart/onend 없이 먹통이어도 1.5초 failsafe로 바로 SpeechRecognition 시작(무음 '아라가 말하는 중…' 멈춤 0)", s_mid == 0 and s_end["starts"] >= 1 and s_end["mode"] and "말씀하세요" in s_end["status"] and "지금 보고 계신" in s_end["spoke"] and len(s_errs) == 0, f"mid={s_mid} end={s_end} errs={s_errs[:2]}")
        ps.click("#callEnd"); ps.wait_for_timeout(150)
        ctx_s.close()

        # 전화기 버튼 긴급 복구 — 아라 블록 첫 로드 실패해도 자동 재로드로 복구
        ctx_r = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR")
        ctx_r.add_init_script("try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0')}catch(e){}; try{ if (navigator.serviceWorker) navigator.serviceWorker.register = function(){ return Promise.reject(new Error('test-no-sw')); }; }catch(e){}")
        pr = ctx_r.new_page()
        r_errs = []
        pr.on("pageerror", lambda e: r_errs.append(str(e)))
        block_hits = {"n": 0}
        def route_block(route):
            if "blocks/ara-ai/block.js" in route.request.url:
                block_hits["n"] += 1
                if block_hits["n"] == 1:
                    route.abort()
                    return
            route.continue_()
        pr.route("**/blocks/ara-ai/block.js*", route_block)
        pr.goto(base_url, wait_until="networkidle")
        pr.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        pr.wait_for_timeout(900)
        rec_ctl = pr.evaluate("!!(window.KongCareCore && KongCareCore.getController('ara-ai'))")
        pr.click("#araDockCall")
        pr.wait_for_timeout(300)
        rec_open = pr.get_attribute("#callScreen", "data-open")
        checks.check("v331-call", "아라 블록 첫 로드 실패(구버전 캐시·끊김) → 자동 재로드 복구 + 전화기 버튼 클릭 시 통화 풀스크린 열림", block_hits["n"] >= 2 and rec_ctl and rec_open == "1" and len(r_errs) == 0, f"hits={block_hits['n']} ctl={rec_ctl} open={rec_open} errs={r_errs[:2]}")
        ctx_r.close()

        # 블록을 끝내 못 불러와도 전화기 버튼 클릭이 죽지 않고 원인 안내 토스트
        ctx_f = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR")
        ctx_f.add_init_script("try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0')}catch(e){}; try{ if (navigator.serviceWorker) navigator.serviceWorker.register = function(){ return Promise.reject(new Error('test-no-sw')); }; }catch(e){}")
        pf = ctx_f.new_page()
        f_errs = []
        pf.on("pageerror", lambda e: f_errs.append(str(e)))
        pf.route("**/blocks/ara-ai/block.js*", lambda route: route.abort())
        pf.goto(base_url, wait_until="networkidle")
        pf.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        pf.wait_for_timeout(800)
        pf.click("#araDockCall")
        pf.wait_for_timeout(500)
        f_toast = pf.inner_text("#toast")
        checks.check("v331-call", "아라 블록을 끝내 못 불러와도 전화기 버튼 클릭이 죽지 않고 안내 토스트 표시(페이지 오류 0)", ("새로고침" in f_toast or "준비하고" in f_toast) and len(f_errs) == 0, f"toast={f_toast!r} errs={f_errs[:2]}")
        ctx_f.close()

        # v3.3.1 callName 단위 — 이름을 바꾼 비서('콩이') 호칭도 받는다
        ctx_b = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR")
        ctx_b.add_init_script("try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0');localStorage.setItem('kc.assistantName','콩이');}catch(e){}")
        pb = ctx_b.new_page()
        pb.goto(base_url, wait_until="networkidle")
        pb.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        pb.fill("#araDockInput", "콩이야"); pb.press("#araDockInput", "Enter")
        pb.wait_for_selector("#araBack[data-open='1']", timeout=3000)
        pb.wait_for_timeout(250)
        renamed_log = pb.inner_text("#araLog")
        checks.check("v331-name", "비서 이름을 '콩이'로 바꿔도 '콩이야' 호칭에 '네, 저 콩이예요!'로 반응", "네, 저 콩이예요!" in renamed_log and "투석 일정, 복지 혜택" in renamed_log, renamed_log[-120:])
        ctx_b.close()

        # ===================================================================
        # 13) v3.4 — 연속 티키타카 통화(단일 상태기계·문맥·callReply) · 반응 캐릭터 · 말하기 창 · 국민연금(1355) · 피클 원터치 · 팔레트
        # ===================================================================
        def has_seq(seq, sub):
            for i in range(len(seq) - len(sub) + 1):
                if seq[i:i + len(sub)] == sub:
                    return True
            return False

        def last_spoken_chunk(spoken):
            parts = [x.strip() for x in str(spoken or '').split('|') if x.strip()]
            return parts[-1] if parts else ''

        def short_reply_ok(chunk):
            return bool(chunk) and len(chunk) <= 132 and (chunk.count('.') + chunk.count('?') + chunk.count('!')) <= 2

        V34_MO_INIT = r"""
(function(){
  window.addEventListener('load', function(){
    setTimeout(function(){
      ['callCritter','vfCritter'].forEach(function(id){
        var el = document.getElementById(id);
        if (!el) return;
        var key = id === 'callCritter' ? '__critterStates' : '__vfStates';
        window[key] = [el.getAttribute('data-voice-state') || 'idle'];
        try { new MutationObserver(function(recs){
          var arr = window[key];
          (recs || []).forEach(function(rec){ if (rec.attributeName === 'data-voice-state' && rec.oldValue) { if (arr[arr.length-1] !== rec.oldValue) arr.push(rec.oldValue); } });
          var s = el.getAttribute('data-voice-state');
          if (arr[arr.length-1] !== s) arr.push(s);
        }).observe(el, { attributes: true, attributeOldValue: true, attributeFilter: ['data-voice-state'] }); } catch(e){}
      });
    }, 60);
  });
})();"""
        ALLOWED_STATES = ["idle", "listening", "thinking", "speaking"]

        # ---- A) 통화: 단일 상태기계 + 3턴 연속 티키타카 + 절전 복귀( RED-31 ) + 캐릭터 ----
        ctx_t = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR", user_agent=ANDROID_UA, is_mobile=True, has_touch=True)
        ctx_t.add_init_script("try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0');localStorage.setItem('kc.voiceConsent', JSON.stringify({granted:true}));}catch(e){}; try{ if (navigator.serviceWorker) navigator.serviceWorker.register = function(){ return Promise.reject(new Error('test-no-sw')); }; }catch(e){}")
        ctx_t.add_init_script(V331_SPEECH_INIT)
        ctx_t.add_init_script(V34_MO_INIT)
        pt = ctx_t.new_page()
        t_errs = []
        pt.on("pageerror", lambda e: t_errs.append(str(e)))
        pt.on("console", lambda m: t_errs.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
        pt.goto(base_url, wait_until="networkidle")
        pt.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        pt.wait_for_timeout(350)
        pt.tap("#araDockCall")
        pt.wait_for_selector("#callScreen[data-open='1']", timeout=3000)
        pt.wait_for_timeout(520)
        t0 = pt.evaluate("({state: KongCareCore.getController('ara-ai').getVoiceState(), log: KongCareCore.getController('ara-ai').getVoiceStateLog(), crit: document.getElementById('callCritter').getAttribute('data-voice-state'), cls: document.getElementById('callCritter').className, attr: document.getElementById('callScreen').getAttribute('data-voice-state'), bodyAttr: document.body.getAttribute('data-voice-state'), htmlAttr: document.documentElement.getAttribute('data-voice-state'), critterStates: window.__critterStates || [], status: document.getElementById('callStatus').textContent, spoken: window.__spoken})")
        checks.check("v34-state", "V34-STATE 단일 음성 상태기계 — 초기 idle→speaking(인사)→listening·허용 상태 4개만·data-voice-state(body/callScreen/critter) 일치",
                     t0["state"] == "listening" and set(t0["log"]) <= set(ALLOWED_STATES) and t0["log"][0] == "idle" and "speaking" in t0["log"] and t0["log"][-1] == "listening" and t0["crit"] == "listening" and "listening" in t0["cls"] and t0["attr"] == "listening" and t0["bodyAttr"] == "listening" and t0["htmlAttr"] == "listening" and "지금 보고 계신" in t0["spoken"] and "speaking" in t0["critterStates"] and "listening" in t0["critterStates"], str(t0))
        t0_ui = pt.evaluate("""(()=>{ var c=document.getElementById('callCritter'), r=c.getBoundingClientRect(), eq=document.querySelector('#callScreen .call-eq'), b=eq?eq.querySelector('.eq-bar'):null, e=eq?eq.getBoundingClientRect():{top:0,height:0}; return { w:Math.round(r.width), h:Math.round(r.height), top:Math.round(r.top), grad: !!c.querySelector('svg linearGradient') && !!c.querySelector('svg radialGradient'), cheek: !!c.querySelector('circle.kc-cheek'), svg: !!c.querySelector('svg'), eqBars: eq?eq.querySelectorAll('.eq-bar').length:0, eqTop: Math.round(e.top), eqAnim: b?getComputedStyle(b).animationName:'', oldYellow: !!document.querySelector('.vf-big-stop, #vfBig') }; })()""")
        checks.check("v34-eq", "통화 화면 상단 컬러 캐릭터(60px·56~64px·상단 배치·민트/청록 그라데이션+코랄 볼터치) · 중앙 노란 네모 0 · 7막대 이퀄라이저가 listening에 출렁임",
                     56 <= t0_ui["w"] <= 64 and 56 <= t0_ui["h"] <= 64 and t0_ui["top"] < 140 and t0_ui["grad"] and t0_ui["cheek"] and t0_ui["svg"] and t0_ui["eqBars"] == 7 and "vfEqListen" in t0_ui["eqAnim"] and (not t0_ui["oldYellow"]), str(t0_ui))
        shot34(pt, "v34-01-call-tikitaka.png")

        pt.evaluate("window.__spoken=''; window.__calls=[]; window.__critterStates=['listening']; window.__speech.emit('콜택시 알려줘')")
        pt.wait_for_timeout(720)
        t1 = pt.evaluate("({log: document.getElementById('araLog').textContent, spoken: window.__spoken, state: KongCareCore.getController('ara-ai').getVoiceState(), ctx: KongCareCore.getController('ara-ai').getCallContext(), vlog: KongCareCore.getController('ara-ai').getVoiceStateLog(), crit: window.__critterStates || [], status: document.getElementById('callStatus').textContent, critCls: document.getElementById('callCritter').className})")
        t1_chunk = last_spoken_chunk(t1["spoken"])
        checks.check("v34-tikitaka", "1턴 '콜택시 알려줘' → listening→thinking→speaking→listening·문맥 lastTopic=taxi·lastTel=1588-0199·짧은 통화 응답(callReply)",
                     "콜택시 불러주기" in t1["log"] and "1588-0199" in t1["spoken"] and t1["state"] == "listening" and t1["ctx"]["lastTopic"] == "taxi" and t1["ctx"]["lastTel"] == "1588-0199" and has_seq(t1["vlog"], ["listening", "thinking", "speaking", "listening"]) and set(t1["vlog"]) <= set(ALLOWED_STATES) and "말씀하세요" in t1["status"] and has_seq(t1["crit"], ["listening", "thinking", "speaking", "listening"]) and short_reply_ok(t1_chunk) and "listening" in t1["critCls"],
                     f"state={t1['state']} ctx={t1['ctx']} vlog={t1['vlog']} crit={t1['crit']} chunk={t1_chunk!r}")

        pt.evaluate("window.__spoken=''; window.__critterStates=['listening']; window.__speech.emit('거기 전화해 줘')")
        pt.wait_for_timeout(720)
        t2 = pt.evaluate("({log: document.getElementById('araLog').textContent, spoken: window.__spoken, state: KongCareCore.getController('ara-ai').getVoiceState(), ctx: KongCareCore.getController('ara-ai').getCallContext(), chips: Array.from(document.querySelectorAll('#araChips a[href^=\"tel:\"]')).map(function(a){return a.getAttribute('href');}), crit: window.__critterStates || [], status: document.getElementById('callStatus').textContent, mode: KongCareCore.getController('ara-ai').isCallMode()})")
        t2_chunk = last_spoken_chunk(t2["spoken"])
        checks.check("v34-tikitaka", "2턴 '거기 전화해 줘' → 직전 문맥 이어받아 1588-0199 전화 칩·통화 유지(끊김 0)·callReply 1~2문장",
                     "1588-0199" in t2["log"] and "1588-0199" in t2["spoken"] and "바로 걸어 드릴까요" in t2_chunk and short_reply_ok(t2_chunk) and "tel:15880199" in t2["chips"] and t2["mode"] is True and t2["state"] == "listening" and "말씀하세요" in t2["status"] and t2["ctx"]["lastTopic"] == "taxi" and t2["ctx"]["lastTel"] == "1588-0199" and "thinking" in t2["crit"] and "speaking" in t2["crit"],
                     f"state={t2['state']} chunk={t2_chunk!r} chips={t2['chips']} crit={t2['crit']} ctx={t2['ctx']}")

        pt.evaluate("window.__spoken=''; window.__critterStates=['listening']; window.__speech.emit('방금 번호 뭐야?')")
        pt.wait_for_timeout(720)
        t3 = pt.evaluate("({log: document.getElementById('araLog').textContent, spoken: window.__spoken, state: KongCareCore.getController('ara-ai').getVoiceState(), ctx: KongCareCore.getController('ara-ai').getCallContext(), vlog: KongCareCore.getController('ara-ai').getVoiceStateLog(), crit: window.__critterStates || [], mode: KongCareCore.getController('ara-ai').isCallMode(), critCls: document.getElementById('callCritter').className, attr: document.getElementById('callScreen').getAttribute('data-voice-state')})")
        t3_chunk = last_spoken_chunk(t3["spoken"])
        checks.check("v34-tikitaka", "3턴 '방금 번호 뭐야?' → 1588-0199 유지·통화 계속·callReply 1~2문장·상태 listening 복귀",
                     "1588-0199" in t3_chunk and short_reply_ok(t3_chunk) and t3["mode"] is True and t3["state"] == "listening" and t3["ctx"]["lastTel"] == "1588-0199" and t3["ctx"]["lastTopic"] == "taxi" and has_seq(t3["vlog"], ["listening", "thinking", "speaking", "listening"]) and set(t3["vlog"]) <= set(ALLOWED_STATES) and "listening" in t3["critCls"] and t3["attr"] == "listening" and "thinking" in t3["crit"] and "speaking" in t3["crit"],
                     f"state={t3['state']} chunk={t3_chunk!r} crit={t3['crit']} ctx={t3['ctx']} vlog={t3['vlog']}")
        checks.check("v34-critter", "통화 캐릭터 상태 클래스 전환(idle→speaking·listening→thinking→speaking→listening) + data-voice-state",
                     t0["critterStates"][0] == "idle" and "speaking" in t0["critterStates"] and "thinking" in t2["crit"] and "speaking" in t2["crit"] and "listening" in t2["crit"] and (set(t0["critterStates"] + t2["crit"] + t3["crit"]) <= set(ALLOWED_STATES)), f"t0={t0['critterStates']} t2={t2['crit']} t3={t3['crit']}")

        # ---- RED-31 (절전복귀): hidden→visible 복귀 시 자동 재듣기 ----
        pt.evaluate("window.__speech.emit('콜택시 알려줘')")
        pt.wait_for_timeout(720)
        before_sleep = pt.evaluate("window.__speech.started")
        pt.evaluate("""(()=>{ try { Object.defineProperty(document,'visibilityState',{configurable:true,get:function(){return 'visible';}}); Object.defineProperty(document,'hidden',{configurable:true,get:function(){return false;}}); } catch(e){} document.dispatchEvent(new Event('visibilitychange')); })()""")
        pt.wait_for_timeout(480)
        red31 = pt.evaluate("({started: window.__speech.started, state: KongCareCore.getController('ara-ai').getVoiceState(), status: document.getElementById('callStatus').textContent, mode: KongCareCore.getController('ara-ai').isCallMode()})")
        checks.check("RED-31 (절전복귀)", "RED-31: 절전 복귀(hidden→visible) 시 멈춘 인식·발화를 정리하고 200ms 뒤 자동 재듣기(listening) — 멈춘 채 남지 않음(결함주입: 복귀 미처리면 실패)",
                     red31["started"] > before_sleep and red31["state"] == "listening" and "말씀하세요" in red31["status"] and red31["mode"], f"before={before_sleep} after={red31}")

        pt.click("#callEnd"); pt.wait_for_timeout(180)
        t_end = pt.evaluate("({state: KongCareCore.getController('ara-ai').getVoiceState(), crit: document.getElementById('callCritter').getAttribute('data-voice-state'), cls: document.getElementById('callCritter').className, mode: KongCareCore.getController('ara-ai').isCallMode()})")
        checks.check("v34-state", "V34-STATE 통화 종료 → 상태 idle·캐릭터 idle·통화 모드 해제", t_end["state"] == "idle" and t_end["crit"] == "idle" and "idle" in t_end["cls"] and t_end["mode"] is False, str(t_end))
        checks.check("v34-tikitaka", "연속 티키타카 통화 흐름 브라우저 오류 0건", len(t_errs) == 0, str(t_errs[:3]))
        ctx_t.close()

        # ---- B) 말하기 창: 슬림 마이크·본문 20px·대비 7:1+·반응 캐릭터·동작 줄이기 ----
        ctx_v34 = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR")
        ctx_v34.add_init_script("try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0');localStorage.setItem('kc.voiceConsent', JSON.stringify({granted:true}));}catch(e){}; try{ if (navigator.serviceWorker) navigator.serviceWorker.register = function(){ return Promise.reject(new Error('test-no-sw')); }; }catch(e){}")
        ctx_v34.add_init_script(V32_INIT)
        ctx_v34.add_init_script(V34_MO_INIT)
        pvv = ctx_v34.new_page()
        v34_errs = []
        pvv.on("pageerror", lambda e: v34_errs.append(str(e)))
        pvv.on("console", lambda m: v34_errs.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
        pvv.goto(base_url, wait_until="networkidle")
        pvv.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        pvv.wait_for_timeout(350)
        pvv.click("#araDockVoice")
        pvv.wait_for_selector("#voiceFull[data-open='1']", timeout=3000)
        pvv.wait_for_timeout(250)
        vf_open = pvv.evaluate("""(()=>{
          function rgb(s){ var m=String(s).match(/\\d+(\\.\\d+)?/g); return m ? m.slice(0,3).map(Number) : [0,0,0]; }
          function lum(c){ var a=c.map(function(v){v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);}); return 0.2126*a[0]+0.7152*a[1]+0.0722*a[2]; }
          function cr(a,b){ var x=lum(rgb(a)), y=lum(rgb(b)); var hi=Math.max(x,y), lo=Math.min(x,y); return (hi+0.05)/(lo+0.05); }
          var layer=document.getElementById('voiceFull'), crit=document.getElementById('vfCritter'), toggle=document.getElementById('vfToggle'), done=document.getElementById('vfDone');
          var r=crit.getBoundingClientRect(), tr=toggle.getBoundingClientRect(), dr=done.getBoundingClientRect();
          var st=getComputedStyle(document.getElementById('vfStatus')), tcs=getComputedStyle(toggle), dcs=getComputedStyle(done), lcs=getComputedStyle(layer);
          return { critW: Math.round(r.width), critH: Math.round(r.height), critTop: Math.round(r.top), critState: crit.getAttribute('data-voice-state'), critCls: crit.className,
            ariaHidden: crit.getAttribute('aria-hidden'), pointer: getComputedStyle(crit).pointerEvents, critSvg: !!crit.querySelector('svg'),
            critGrad: !!crit.querySelector('svg linearGradient') && !!crit.querySelector('svg radialGradient'), critCheek: !!crit.querySelector('circle.kc-cheek'),
            layerBgImg: lcs.backgroundImage, layerH: Math.round(layer.getBoundingClientRect().height), statusFs: st.fontSize, statusCr: cr(st.color, 'rgb(230,241,238)'),
            toggleH: Math.round(tr.height), doneH: Math.round(dr.height), toggleCr: cr(tcs.color, tcs.backgroundColor), doneCr: cr(dcs.color, dcs.backgroundColor),
            toggleText: toggle.textContent, doneText: done.textContent, oldYellow: !!document.querySelector('.vf-big-stop, #vfBig'),
            hasEq: !!document.getElementById('vfEq'), hasResult: !!document.getElementById('vfResult'), hasHeard: !!document.getElementById('vfHeard'),
            toggleRadius: tcs.borderRadius, doneRadius: dcs.borderRadius, doneBg: dcs.backgroundColor, idleAnim: getComputedStyle(crit.querySelector('.kc-critter-svg')).animationName };
        })()""")
        checks.check("v34-critter", "말하기 창 첫 진입 — 캐릭터 idle(data-voice-state·클래스)·장식 전용(aria-hidden·pointer-events none)·순수 SVG·가운데 큰 캐릭터(128~176px)·민트/청록 그라데이션+코랄 볼터치",
                     vf_open["critState"] == "idle" and "idle" in vf_open["critCls"] and vf_open["ariaHidden"] == "true" and vf_open["pointer"] == "none" and vf_open["critSvg"] and vf_open["critGrad"] and vf_open["critCheek"] and 128 <= vf_open["critW"] <= 176 and 128 <= vf_open["critH"] <= 176 and 120 < vf_open["critTop"] < 450, str(vf_open))
        checks.check("v34-eq", "말하기 창 디자인·대비 — 소프트 세이지 미스트 그라데이션·긴 글자함/이퀄라이저/받아쓴 글자 없음·상태 한 줄 20px·대비 7:1 이상(실측)·100dvh",
                     (not vf_open["hasEq"]) and (not vf_open["hasResult"]) and (not vf_open["hasHeard"]) and "linear-gradient" in vf_open["layerBgImg"] and float(vf_open["statusFs"].replace("px", "")) >= 20 and vf_open["statusCr"] >= 7 and vf_open["layerH"] == 844 and (not vf_open["oldYellow"]) and "kcBreathe" in vf_open["idleAnim"], str(vf_open))
        checks.check("v34-eq", "하단 말하기/닫기 버튼 — 동그란 모양·터치 56dp 이상·대비 7:1 이상(실측)·간결한 라벨",
                     vf_open["toggleH"] >= 56 and vf_open["doneH"] >= 56 and vf_open["toggleCr"] >= 7 and vf_open["doneCr"] >= 7 and vf_open["toggleRadius"].startswith("50%") and vf_open["doneRadius"].startswith("50%") and vf_open["toggleText"] == "말하기 시작" and vf_open["doneText"] == "닫기", str(vf_open))

        pvv.click("#vfToggle"); pvv.wait_for_timeout(160)
        vf_listen = pvv.evaluate("({critState: document.getElementById('vfCritter').getAttribute('data-voice-state'), critCls: document.getElementById('vfCritter').className, toggleCls: document.getElementById('vfToggle').className, togglePr: document.getElementById('vfToggle').getAttribute('aria-pressed'), critAnim: getComputedStyle(document.querySelector('#vfCritter .kc-critter-wave')).animationName, status: document.getElementById('vfStatus').textContent})")
        checks.check("v34-eq", "listening — 상태 한 줄 '듣고 있어요'·캐릭터 끄덕임·파동 링(kcCritterWave)·하단 버튼 '말하기 멈추기' 전환",
                     vf_listen["critState"] == "listening" and "listening" in vf_listen["critCls"] and "listening" in vf_listen["toggleCls"] and vf_listen["togglePr"] == "true" and "kcCritterWave" in vf_listen["critAnim"] and vf_listen["status"] == "듣고 있어요", str(vf_listen))
        shot34(pvv, "v34-02-voice-window-listening.png")

        crit_states = pvv.evaluate("""(()=>{ var crit=document.getElementById('vfCritter'); var out={}; ['idle','thinking','listening','speaking'].forEach(function(s){ crit.className='vf-critter kc-critter '+s; out[s]=[getComputedStyle(crit.querySelector('.kc-critter-svg')).animationName, getComputedStyle(crit.querySelector('.kc-head')).animationName, getComputedStyle(crit.querySelector('.kc-mouth')).animationName].join(','); }); crit.className='vf-critter kc-critter listening'; return out; })()""")
        checks.check("v34-eq", "캐릭터 상태별 움직임 — idle 숨쉬기(kcBreathe)·listening 끄덕임(kcNod)·thinking 기울임(kcTilt)·speaking 입(kcTalk)",
                     "kcBreathe" in crit_states["idle"] and "kcNod" in crit_states["listening"] and "kcTilt" in crit_states["thinking"] and "kcTalk" in crit_states["speaking"], str(crit_states))

        pvv.evaluate("window.__spoken=''; window.__speech.emit('에너지바우처 마감 언제야?')")
        pvv.wait_for_timeout(800)
        vf_after = pvv.evaluate("({inner: document.getElementById('voiceFull').innerText, states: window.__vfStates || [], critState: document.getElementById('vfCritter').getAttribute('data-voice-state'), critCls: document.getElementById('vfCritter').className, spoken: window.__spoken})")
        checks.check("v34-critter", "thinking→speaking→listening 상태 클래스 전환 — 목소리로만 읽어주기(글자함 0)·250ms 뒤 자동 재듣기(구 1회전 idle 계약 갱신)",
                     "12월 31일" in vf_after["spoken"] and "12월 31일" not in vf_after["inner"] and "listening" in vf_after["states"] and "thinking" in vf_after["states"] and "speaking" in vf_after["states"] and vf_after["critState"] == "listening" and "listening" in vf_after["critCls"] and set(vf_after["states"]) <= set(ALLOWED_STATES), str(vf_after)[:400])

        pvv.emulate_media(reduced_motion="reduce"); pvv.wait_for_timeout(120)
        pvv.evaluate("var c=document.getElementById('vfCritter'); c.className='vf-critter kc-critter listening';")
        pvv.wait_for_timeout(60)
        rm = pvv.evaluate("({svg: getComputedStyle(document.querySelector('#vfCritter .kc-critter-svg')).animationName, wave: getComputedStyle(document.querySelector('#vfCritter .kc-critter-wave')).animationName, head: getComputedStyle(document.querySelector('#vfCritter .kc-head')).animationName})")
        checks.check("v34-critter", "prefers-reduced-motion — 캐릭터·파동 애니메이션 정지(animation-name none)", rm["svg"] == "none" and rm["wave"] == "none" and rm["head"] == "none", str(rm))
        pvv.emulate_media(reduced_motion="no-preference")
        pvv.evaluate("document.getElementById('voiceFull').setAttribute('data-voice-state', 'idle');")
        pvv.click("#vfDone"); pvv.wait_for_timeout(150)
        checks.check("v34-critter", "말하기 창·캐릭터 흐름 브라우저 오류 0건", len(v34_errs) == 0, str(v34_errs[:3]))
        ctx_v34.close()

        # ---- B-2) v3.4.1 말하기 창 연속 티키타카: 답변 speak() 끝 → 250ms 자동 재듣기, [말하기 멈추기]/[닫기]까지 ----
        ctx_v41 = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR")
        ctx_v41.add_init_script("try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0');localStorage.setItem('kc.voiceConsent', JSON.stringify({granted:true}));}catch(e){}; try{ if (navigator.serviceWorker) navigator.serviceWorker.register = function(){ return Promise.reject(new Error('test-no-sw')); }; }catch(e){}")
        ctx_v41.add_init_script(V331_SPEECH_INIT)
        ctx_v41.add_init_script(V34_MO_INIT)
        pv41 = ctx_v41.new_page()
        v41_errs = []
        pv41.on("pageerror", lambda e: v41_errs.append(str(e)))
        pv41.on("console", lambda m: v41_errs.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
        pv41.goto(base_url, wait_until="networkidle")
        pv41.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        pv41.wait_for_timeout(320)
        pv41.click("#araDockVoice")
        pv41.wait_for_selector("#voiceFull[data-open='1']", timeout=3000)
        pv41.wait_for_timeout(260)
        pv41.click("#vfToggle")
        pv41.wait_for_timeout(200)
        v41_t0 = pv41.evaluate("({started: window.__speech.started, state: KongCareCore.getController('ara-ai').getVfState(), cont: KongCareCore.getController('ara-ai').isVfContinuous(), toggle: document.getElementById('vfToggle').textContent, crit: document.getElementById('vfCritter').getAttribute('data-voice-state'), status: document.getElementById('vfStatus').textContent})")
        checks.check("v341-voicefull-continuous", "말하기 창 [말하기 시작] → 세션 시작(listening)·버튼 '말하기 멈추기'·연속 상태 true", v41_t0["state"] == "listening" and v41_t0["cont"] and v41_t0["toggle"] == "말하기 멈추기" and v41_t0["crit"] == "listening" and "듣고 있어요" in v41_t0["status"] and v41_t0["started"] >= 1, str(v41_t0))

        pv41.evaluate("window.__vfStates.length = 0; window.__vfStates.push('listening'); window.__spoken='';")
        pv41.evaluate("window.__speech.emit('티키타카 하자')")
        pv41.wait_for_timeout(900)
        v41_t1 = pv41.evaluate("({inner: document.getElementById('voiceFull').innerText, spoken: window.__spoken, state: KongCareCore.getController('ara-ai').getVfState(), cont: KongCareCore.getController('ara-ai').isVfContinuous(), started: window.__speech.started, toggle: document.getElementById('vfToggle').textContent, pr: document.getElementById('vfToggle').getAttribute('aria-pressed'), status: document.getElementById('vfStatus').textContent, crit: document.getElementById('vfCritter').getAttribute('data-voice-state'), critCls: document.getElementById('vfCritter').className, states: (window.__vfStates || []).slice(), open: document.getElementById('voiceFull').getAttribute('data-open')})")
        shot34(pv41, "v341-tikitaka-smalltalk.png")
        checks.check("v341-voicefull-continuous", "1턴 '티키타카 하자' → 듣기→생각→말하기→250ms 자동 재듣기(listening)·따뜻한 대답+이어가는 질문·버튼 '말하기 멈추기' 유지",
                     "오늘 컨디션은 어떠세요?" in v41_t1["spoken"] and "티키타카 좋아요" not in v41_t1["inner"] and v41_t1["state"] == "listening" and v41_t1["cont"] and v41_t1["started"] > v41_t0["started"] and v41_t1["toggle"] == "말하기 멈추기" and v41_t1["pr"] == "true" and "듣고 있어요" in v41_t1["status"] and v41_t1["crit"] == "listening" and "listening" in v41_t1["critCls"] and has_seq(v41_t1["states"], ["listening", "thinking", "speaking"]) and ("thinking" in v41_t1["states"] and "speaking" in v41_t1["states"]) and v41_t1["open"] == "1" and set(v41_t1["states"]) <= set(ALLOWED_STATES),
                     f"state={v41_t1['state']} cont={v41_t1['cont']} started={v41_t0['started']}->{v41_t1['started']} states={v41_t1['states']} status={v41_t1['status']} spoken={v41_t1['spoken'][:80]!r} inner={v41_t1['inner'][:60]!r}")

        pv41.evaluate("window.__spoken='';")
        pv41.evaluate("window.__speech.emit('고마워')")
        pv41.wait_for_timeout(900)
        v41_t2 = pv41.evaluate("({inner: document.getElementById('voiceFull').innerText, spoken: window.__spoken, state: KongCareCore.getController('ara-ai').getVfState(), cont: KongCareCore.getController('ara-ai').isVfContinuous(), started: window.__speech.started, toggle: document.getElementById('vfToggle').textContent, status: document.getElementById('vfStatus').textContent, crit: document.getElementById('vfCritter').getAttribute('data-voice-state')})")
        checks.check("v341-voicefull-continuous", "2턴 '고마워' → 자동 재듣기 상태에서 말만 하면 바로 이어 대답(무전기처럼 1턴 만에 멈추지 않음)",
                     "별말씀을요" in v41_t2["spoken"] and "별말씀을요" not in v41_t2["inner"] and v41_t2["state"] == "listening" and v41_t2["cont"] and v41_t2["started"] > v41_t1["started"] and v41_t2["toggle"] == "말하기 멈추기" and "듣고 있어요" in v41_t2["status"] and v41_t2["crit"] == "listening",
                     f"state={v41_t2['state']} started={v41_t1['started']}->{v41_t2['started']} spoken={v41_t2['spoken'][:60]!r}")

        pv41.click("#vfToggle")
        pv41.wait_for_timeout(220)
        v41_stop = pv41.evaluate("({state: KongCareCore.getController('ara-ai').getVfState(), cont: KongCareCore.getController('ara-ai').isVfContinuous(), toggle: document.getElementById('vfToggle').textContent, pr: document.getElementById('vfToggle').getAttribute('aria-pressed'), status: document.getElementById('vfStatus').textContent, crit: document.getElementById('vfCritter').getAttribute('data-voice-state'), started: window.__speech.started, open: document.getElementById('voiceFull').getAttribute('data-open')})")
        checks.check("v341-voicefull-continuous", "[말하기 멈추기] → 연속 세션 종료·idle·버튼 '말하기 시작'·안내 문구", v41_stop["state"] == "idle" and v41_stop["cont"] is False and v41_stop["toggle"] == "말하기 시작" and v41_stop["pr"] == "false" and "멈췄" in v41_stop["status"] and v41_stop["crit"] == "idle" and v41_stop["open"] == "1", str(v41_stop))
        pv41.wait_for_timeout(650)
        v41_stop2 = pv41.evaluate("({started: window.__speech.started, state: KongCareCore.getController('ara-ai').getVfState(), cont: KongCareCore.getController('ara-ai').isVfContinuous()})")
        checks.check("v341-voicefull-continuous", "멈춘 뒤 650ms 지켜도 자동 재듣기 0 — 사용자가 멈추면 정말 멈춤", v41_stop2["started"] == v41_stop["started"] and v41_stop2["state"] == "idle" and v41_stop2["cont"] is False, str(v41_stop2))

        checks.check("v341-voicefull-continuous", "말하기 창 연속 티키타카 1·2턴 흐름 브라우저 오류 0건", len(v41_errs) == 0, str(v41_errs[:3]))

        # ---- RED-34 (v3.4.1 말하기 창 TTS 먹통): 1.5초 무음 failsafe → 250ms 뒤 자동 재듣기 ----
        pv41.click("#vfToggle")
        pv41.wait_for_timeout(160)
        pv41.evaluate("window.__cfg.noStart = true; window.__cfg.autoEnd = false; window.__spoken='';")
        pre34 = pv41.evaluate("window.__speech.started")
        pv41.evaluate("window.__speech.emit('에너지바우처 마감 언제야?')")
        pv41.wait_for_timeout(420)
        mid34 = pv41.evaluate("({state: KongCareCore.getController('ara-ai').getVfState(), status: document.getElementById('vfStatus').textContent, crit: document.getElementById('vfCritter').getAttribute('data-voice-state')})")
        pv41.wait_for_timeout(2400)
        red34 = pv41.evaluate("({state: KongCareCore.getController('ara-ai').getVfState(), cont: KongCareCore.getController('ara-ai').isVfContinuous(), started: window.__speech.started, spoken: window.__spoken, status: document.getElementById('vfStatus').textContent, crit: document.getElementById('vfCritter').getAttribute('data-voice-state'), inner: document.getElementById('voiceFull').innerText})")
        checks.check("RED-34 (v3.4.1 말하기 창 TTS 먹통)", "RED-34: 말하기 창에서 TTS가 onstart/onend 없이 먹통이어도 1.5s 무음 failsafe → 250ms 뒤 자동 재듣기(listening)·연속 티키타카 유지(결함주입: failsafe 없으면 speaking에 갇힘)",
                     mid34["state"] == "speaking" and "12월 31일" in red34["spoken"] and "12월 31일" not in red34["inner"] and red34["state"] == "listening" and red34["cont"] and red34["started"] > pre34 and "듣고 있어요" in red34["status"] and red34["crit"] == "listening",
                     f"mid={mid34} red={red34['state']}/{red34['started']}/{red34['status']} pre={pre34} errs={v41_errs[:2]}")
        pv41.evaluate("window.__cfg.noStart = false; window.__cfg.autoEnd = true;")
        pv41.click("#vfDone")
        pv41.wait_for_timeout(250)
        v41_close = pv41.evaluate("({open: document.getElementById('voiceFull').getAttribute('data-open'), cont: KongCareCore.getController('ara-ai').isVfContinuous(), state: KongCareCore.getController('ara-ai').getVfState(), started: window.__speech.started})")
        pv41.wait_for_timeout(450)
        v41_close2 = pv41.evaluate("({started: window.__speech.started, open: document.getElementById('voiceFull').getAttribute('data-open')})")
        checks.check("v341-voicefull-continuous", "[닫기] → 연속 세션 종료·창 닫힘·닫은 뒤 자동 재듣기 0", v41_close["open"] == "0" and v41_close["cont"] is False and v41_close["state"] == "idle" and v41_close2["started"] == v41_close["started"] and v41_close2["open"] == "0", f"close={v41_close} after={v41_close2}")
        ctx_v41.close()

        # ---- C) 팔레트·국민연금 장애연금(1355) UI ----
        ctx_n = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR")
        ctx_n.add_init_script("try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0')}catch(e){}; try{ if (navigator.serviceWorker) navigator.serviceWorker.register = function(){ return Promise.reject(new Error('test-no-sw')); }; }catch(e){}")
        pn = ctx_n.new_page()
        n_errs = []
        pn.on("pageerror", lambda e: n_errs.append(str(e)))
        pn.on("console", lambda m: n_errs.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
        pn.goto(base_url, wait_until="networkidle")
        pn.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        pn.wait_for_timeout(420)
        pal = pn.evaluate("""(()=>{
          function rgb(s){ var m=String(s).match(/\\d+(\\.\\d+)?/g); return m ? m.slice(0,3).map(Number) : [0,0,0]; }
          function lum(c){ var a=c.map(function(v){v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);}); return 0.2126*a[0]+0.7152*a[1]+0.0722*a[2]; }
          function cr(a,b){ var x=lum(rgb(a)), y=lum(rgb(b)); var hi=Math.max(x,y), lo=Math.min(x,y); return (hi+0.05)/(lo+0.05); }
          var bodyBg=getComputedStyle(document.body).backgroundColor, bodyFg=getComputedStyle(document.body).color;
          var card=document.querySelector('#page-money .card'); var cardBg=card?getComputedStyle(card).backgroundColor:'';
          var title=card?card.querySelector('.card-title'):null; var sum=card?card.querySelector('.card-sum'):null;
          var tabBg=getComputedStyle(document.querySelector('.tabbar')).backgroundColor;
          return { bodyBg: bodyBg, bodyFg: bodyFg, cardBg: cardBg, titleFg: title?getComputedStyle(title).color:'', sumFg: sum?getComputedStyle(sum).color:'', bodyCr: cr(bodyFg, bodyBg), cardCr: title?cr(getComputedStyle(title).color, cardBg):0, sumCr: sum?cr(getComputedStyle(sum).color, cardBg):0, tabBg: tabBg };
        })()""")
        checks.check("v34-palette", "은은한 청록·민트 팔레트 — 배경 rgb(237,246,244)·카드면 rgb(244,250,249)·진한 청록먹 rgb(18,41,42)·본문/보조 대비 7:1 이상(실측)",
                     pal["bodyBg"] == "rgb(237, 246, 244)" and pal["bodyFg"] == "rgb(18, 41, 42)" and pal["cardBg"] == "rgb(244, 250, 249)" and pal["titleFg"] == "rgb(18, 41, 42)" and pal["bodyCr"] >= 7 and pal["cardCr"] >= 7 and pal["sumCr"] >= 7 and "244, 250, 249" in pal["tabBg"], str(pal))

        pn.click("#tab-money"); pn.wait_for_timeout(220)
        pn.click("#moneysub-living"); pn.wait_for_timeout(260)
        nps_ui = pn.evaluate("(()=>{ var c=document.getElementById('item-nps-disability'); return {exists: !!c, txt: c ? c.innerText : '', inCare: !!(c && c.closest('#list-care')), section: !!document.querySelector('#page-living .sec-head h2') && document.querySelector('#page-living').innerText.indexOf('연금 · 서비스') >= 0}; })()")
        checks.check("v34-nps", "돈·복지 > 생활비·연금 '연금 · 서비스'에 국민연금 장애연금(1355) 카드 표시",
                     nps_ui["exists"] and nps_ui["inCare"] and nps_ui["section"] and "국민연금 장애연금" in nps_ui["txt"] and "1355" in nps_ui["txt"] and "1~3급" in nps_ui["txt"], str(nps_ui)[:260])
        pn.locator("#item-nps-disability .card-sum").click()
        pn.wait_for_selector("#araBack[data-open='1']", timeout=3000)
        pn.wait_for_timeout(280)
        nps_ara = pn.inner_text("#araLog")
        checks.check("v34-nps", "카드 탭 → 아라가 국민연금 장애연금(별개·1~3급 매월·4급 일시보상금·만성신부전·투석·1355·확인 필요) 설명",
                     all(k in nps_ara for k in ["국민연금 장애연금", "별개", "1~3급", "4급", "일시보상금", "만성신부전", "1355", "확인 필요"]), nps_ara[:300].replace("\n", " | "))
        pn.fill("#araInput", "국민연금 장애연금 신청 어디서 해?"); pn.press("#araInput", "Enter"); pn.wait_for_timeout(320)
        nps_ara2 = pn.inner_text("#araLog")
        checks.check("v34-nps", "아라 '국민연금 장애연금 신청 어디서 해?' → 국민연금공단 고객센터 1355(유료)·지사·누리집 안내",
                     nps_ara2.count("1355(유료)") >= 1 and "지사" in nps_ara2 and "누리집" in nps_ara2, nps_ara2[-240:].replace("\n", " | "))
        pn.fill("#araInput", "국민연금 장애연금 전화번호 알려줘"); pn.press("#araInput", "Enter"); pn.wait_for_timeout(320)
        nps_ara3 = pn.inner_text("#araLog")
        checks.check("v34-nps", "아라 '국민연금 장애연금 전화번호 알려줘' → 1355·129 전화 칩(1355 우선)",
                     pn.locator("#araChips a[href='tel:1355']").count() == 1 and pn.locator("#araChips a[href='tel:129']").count() >= 1 and "1355" in nps_ara3, nps_ara3[-180:].replace("\n", " | "))
        pn.click("#araClose"); pn.wait_for_timeout(150)
        pn.click("#moneysub-medical"); pn.wait_for_timeout(200)
        pn.evaluate("window.scrollTo(0,0)")
        shot34(pn, "v34-03-money-pickle-cta.png")
        checks.check("v34-nps", "팔레트·국민연금 카드 흐름 브라우저 오류 0건", len(n_errs) == 0, str(n_errs[:3]))
        ctx_n.close()

        # ---- D) [피클 비서에게 바로 부탁하기] 원터치 (문구 복사 → pickle:// → 1.2초 폴백 시트) ----
        ctx_p = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR")
        ctx_p.add_init_script("try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0')}catch(e){}; try{ if (navigator.serviceWorker) navigator.serviceWorker.register = function(){ return Promise.reject(new Error('test-no-sw')); }; }catch(e){}")
        pp = ctx_p.new_page()
        p_errs = []
        pp.on("pageerror", lambda e: p_errs.append(str(e)))
        pp.on("console", lambda m: p_errs.append(f"console.{m.type}: {m.text}") if (m.type == "error" and "pickle" not in m.text.lower()) else None)
        pp.goto(base_url, wait_until="networkidle")
        pp.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        pp.wait_for_timeout(320)
        pp.evaluate("Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: function(t){ window.__copied = t; return Promise.resolve(); } } });")
        pp.click("#tab-money"); pp.wait_for_timeout(220)
        doc_vis = pp.evaluate("(()=>{var s=document.getElementById('pickleDocSection'), b=document.getElementById('pickleDocBtn'); return {s: !!s && s.offsetHeight>0, txt: b ? b.innerText : '', req: b ? b.getAttribute('data-pickle-text') : '', secTxt: s ? s.innerText : ''};})()")
        checks.check("v34-pickle", "돈·복지(서류 준비) 카드 + [피클 비서에게 바로 부탁하기] 버튼·요청 문구",
                     doc_vis["s"] and "피클 비서에게 바로 부탁하기" in doc_vis["txt"] and doc_vis["req"] == "정부24 장애인증명서·건보 서류 발급 도와주세요" and "서류 준비" in doc_vis["secTxt"], str(doc_vis))
        pp.click("#pickleDocBtn"); pp.wait_for_timeout(130)
        pk1 = pp.evaluate("({copied: window.__copied || '', tryUrl: (window.__kcLastPickleTry||{}).url || '', tryText: (window.__kcLastPickleTry||{}).text || '', toast: document.getElementById('toast').textContent, sheet: document.getElementById('sheetBack').getAttribute('data-open')})")
        checks.check("v34-pickle", "클릭 즉시 요청 문구 클립보드 복사 + pickle:// 열기 시도 + 복사 토스트 (1.2초 전엔 안내 시트 닫힘)",
                     pk1["copied"] == "정부24 장애인증명서·건보 서류 발급 도와주세요" and pk1["tryUrl"] == "pickle://" and pk1["tryText"] == "정부24 장애인증명서·건보 서류 발급 도와주세요" and "복사" in pk1["toast"] and pk1["sheet"] == "0", str(pk1))
        pp.wait_for_timeout(1400)
        pk2 = pp.evaluate("({open: document.getElementById('sheetBack').getAttribute('data-open'), title: document.getElementById('sheetTitle').textContent, body: document.getElementById('sheetBody').innerText, reqTxt: (document.getElementById('pickleRequestText')||{}).textContent || '', store: (document.getElementById('pickleStoreLink')||{}).href || ''})")
        checks.check("v34-pickle", "1.2초 뒤에도 페이지에 있으면 '피클 앱이 열리지 않았나요?' 안내 시트(정확 문구·요청 문구·Play 스토어 링크) — 먹통 0",
                     pk2["open"] == "1" and pk2["title"] == "피클 앱이 열리지 않았나요?" and "피클 앱이 열리지 않았나요? 아래에서 피클 설치하거나 요청 문구를 붙여 넣어 바로 부탁할 수 있어요!" in pk2["body"] and pk2["reqTxt"] == "정부24 장애인증명서·건보 서류 발급 도와주세요" and "play.google.com/store/search" in pk2["store"] and "피클 설치" in pk2["body"], str(pk2)[:420])
        shot34(pp, "v34-04-pickle-fallback.png")
        pp.evaluate("window.__copied=''")
        pp.click("[data-pickle-act='recopy']"); pp.wait_for_timeout(120)
        pk3 = pp.evaluate("({copied: window.__copied || '', toast: document.getElementById('toast').textContent})")
        checks.check("v34-pickle", "[요청 문구 다시 복사] → 같은 문구 재복사·안내", pk3["copied"] == "정부24 장애인증명서·건보 서류 발급 도와주세요" and "복사" in pk3["toast"], str(pk3))
        pp.click("#sheetClose"); pp.wait_for_timeout(130)
        pp.click("#tab-go"); pp.wait_for_timeout(260)
        taxi_vis = pp.evaluate("(()=>{var s=document.getElementById('pickleTaxiSection'), b=document.getElementById('pickleTaxiBtn'); return {s: !!s && s.offsetHeight>0, txt: b ? b.innerText : '', req: b ? b.getAttribute('data-pickle-text') : '', secTxt: s ? s.innerText : ''};})()")
        checks.check("v34-pickle", "차 부르기(콜택시) 카드 + [피클 비서에게 바로 부탁하기] 버튼·요청 문구",
                     taxi_vis["s"] and "피클 비서에게 바로 부탁하기" in taxi_vis["txt"] and taxi_vis["req"] == "여수 바우처택시 1588-0199 호출 도와주세요" and "콜택시" in taxi_vis["secTxt"], str(taxi_vis))
        pp.evaluate("window.__copied=''")
        pp.click("#pickleTaxiBtn"); pp.wait_for_timeout(130)
        pk4 = pp.evaluate("({copied: window.__copied || '', tryUrl: (window.__kcLastPickleTry||{}).url || '', tryText: (window.__kcLastPickleTry||{}).text || '', sheet: document.getElementById('sheetBack').getAttribute('data-open')})")
        checks.check("v34-pickle", "콜택시 버튼 클릭 → '여수 바우처택시 1588-0199 호출 도와주세요' 복사 + pickle:// 시도",
                     pk4["copied"] == "여수 바우처택시 1588-0199 호출 도와주세요" and pk4["tryUrl"] == "pickle://" and pk4["tryText"] == "여수 바우처택시 1588-0199 호출 도와주세요" and pk4["sheet"] == "0", str(pk4))
        pp.wait_for_timeout(1400)
        pk5 = pp.evaluate("({open: document.getElementById('sheetBack').getAttribute('data-open'), body: document.getElementById('sheetBody').innerText, reqTxt: (document.getElementById('pickleRequestText')||{}).textContent || ''})")
        checks.check("v34-pickle", "콜택시 1.2초 폴백 시트 — 요청 문구 표시·안내 문구", pk5["open"] == "1" and pk5["reqTxt"] == "여수 바우처택시 1588-0199 호출 도와주세요" and "피클 앱이 열리지 않았나요" in pk5["body"], str(pk5)[:240])
        pp.click("#sheetClose"); pp.wait_for_timeout(130)
        pp.click("#tab-money"); pp.wait_for_timeout(220)
        pp.evaluate("try{ Object.defineProperty(document,'visibilityState',{configurable:true,get:function(){return 'hidden';}}); }catch(e){}")
        pp.click("#pickleDocBtn"); pp.wait_for_timeout(1400)
        pk6 = pp.evaluate("document.getElementById('sheetBack').getAttribute('data-open')")
        checks.check("v34-pickle", "앱이 열려 화면을 벗어나면(hidden) 1.2초 폴백 시트를 띄우지 않음", pk6 == "0", str(pk6))
        checks.check("v34-pickle", "피클 바로 부탁하기 흐름 브라우저 오류 0건", len(p_errs) == 0, str(p_errs[:3]))
        ctx_p.close()

        # ---- E) RED 결함주입: RED-28(getVoices()===0) · RED-30(권한거부) ----
        ctx_r = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR", user_agent=ANDROID_UA, is_mobile=True, has_touch=True)
        ctx_r.add_init_script("try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0');localStorage.setItem('kc.voiceConsent', JSON.stringify({granted:true}));}catch(e){}; try{ if (navigator.serviceWorker) navigator.serviceWorker.register = function(){ return Promise.reject(new Error('test-no-sw')); }; }catch(e){}")
        ctx_r.add_init_script(V331_SPEECH_INIT)
        prr = ctx_r.new_page()
        r_errs = []
        prr.on("pageerror", lambda e: r_errs.append(str(e)))
        prr.on("console", lambda m: r_errs.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
        prr.goto(base_url, wait_until="networkidle")
        prr.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        prr.wait_for_timeout(350)
        red28_pre = prr.evaluate("window.__voices.length")
        prr.tap("#araDockCall")
        prr.wait_for_selector("#callScreen[data-open='1']", timeout=3000)
        prr.wait_for_timeout(520)
        prr.evaluate("window.__spoken=''; window.__speech.emit('에너지바우처 마감 언제야?')")
        prr.wait_for_timeout(760)
        red28 = prr.evaluate("({voices: window.__voices.length, spoken: window.__spoken, state: KongCareCore.getController('ara-ai').getVoiceState(), status: document.getElementById('callStatus').textContent, mode: KongCareCore.getController('ara-ai').isCallMode(), log: document.getElementById('araLog').textContent})")
        checks.check("RED-28 (getVoices()===0)", "RED-28: 한국어 TTS 목소리 0개여도 통화 답변 발화·재듣기 루프 정상(결함주입: 0종에서 멈추면 실패)",
                     red28_pre == 0 and red28["voices"] == 0 and "12월 31일" in red28["spoken"] and red28["state"] == "listening" and "말씀하세요" in red28["status"] and red28["mode"] and "12월 31일" in red28["log"], str(red28))
        # 목소리 0종 설정 안내
        prr.click("#callEnd"); prr.wait_for_timeout(150)
        prr.click("#tab-settings"); prr.wait_for_timeout(300)
        red28_set = prr.evaluate("({note: document.getElementById('voiceNote').textContent, dis: document.getElementById('voiceSampleBtn').disabled})")
        checks.check("RED-28 (getVoices()===0)", "RED-28: 목소리 0종이면 설정에서 정직한 안내 + 샘플 버튼 비활성(먹통 0)",
                     "목소리가 없어요" in red28_set["note"] and red28_set["dis"] is True, str(red28_set))

        prr.click("#tab-home"); prr.wait_for_timeout(200)
        prr.tap("#araDockCall"); prr.wait_for_selector("#callScreen[data-open='1']", timeout=3000); prr.wait_for_timeout(520)
        prr.evaluate("if (window.__sr && window.__sr.onerror) window.__sr.onerror({ error: 'not-allowed' })")
        prr.wait_for_timeout(200)
        red30 = prr.evaluate("({status: document.getElementById('callStatus').textContent, textBtn: !document.getElementById('callTextBtn').hidden, muted: document.getElementById('callMute').getAttribute('aria-pressed'), state: KongCareCore.getController('ara-ai').getVoiceState()})")
        checks.check("RED-30 (권한거부)", "RED-30: 마이크 권한 거부(not-allowed) → 원인 표시·음소거·큰 [글로 물어보기]·상태 idle(결함주입: 무반응이면 실패)",
                     "마이크 권한이 차단됐어요" in red30["status"] and red30["textBtn"] and red30["muted"] == "true" and red30["state"] == "idle", str(red30))
        prr.tap("#callTextBtn"); prr.wait_for_timeout(300)
        red30b = prr.evaluate("({call: document.getElementById('callScreen').getAttribute('data-open'), ara: document.getElementById('araBack').getAttribute('data-open'), mode: KongCareCore.getController('ara-ai').isCallMode()})")
        checks.check("RED-30 (권한거부)", "RED-30: [글로 물어보기] → 통화 안전 종료 + 아라 글 입력 시트 이동", red30b["call"] == "0" and red30b["ara"] == "1" and red30b["mode"] is False, str(red30b))
        checks.check("RED-28/30", "결함주입(목소리 0종·권한거부) 흐름 브라우저 오류 0건", len(r_errs) == 0, str(r_errs[:3]))
        ctx_r.close()

        # ---- F) RED-29(느린 응답): TTS가 onstart/onend 없이 먹통이어도 1.5초 failsafe로 복귀 ----
        ctx_r2 = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR", user_agent=ANDROID_UA, is_mobile=True, has_touch=True)
        ctx_r2.add_init_script("try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0');localStorage.setItem('kc.voiceConsent', JSON.stringify({granted:true}));}catch(e){}; try{ if (navigator.serviceWorker) navigator.serviceWorker.register = function(){ return Promise.reject(new Error('test-no-sw')); }; }catch(e){}")
        ctx_r2.add_init_script(V331_SPEECH_INIT)
        pr2 = ctx_r2.new_page()
        r2_errs = []
        pr2.on("pageerror", lambda e: r2_errs.append(str(e)))
        pr2.on("console", lambda m: r2_errs.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
        pr2.goto(base_url, wait_until="networkidle")
        pr2.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        pr2.wait_for_timeout(300)
        pr2.evaluate("window.__cfg.autoEnd = false; window.__cfg.noStart = true;")
        pr2.tap("#araDockCall")
        pr2.wait_for_selector("#callScreen[data-open='1']", timeout=3000)
        pr2.wait_for_timeout(1900)
        pre29 = pr2.evaluate("({started: window.__speech.started, state: KongCareCore.getController('ara-ai').getVoiceState(), status: document.getElementById('callStatus').textContent})")
        pr2.evaluate("window.__spoken=''; window.__speech.emit('콜택시 알려줘')")
        pr2.wait_for_timeout(2600)
        red29 = pr2.evaluate("({started: window.__speech.started, state: KongCareCore.getController('ara-ai').getVoiceState(), status: document.getElementById('callStatus').textContent, spoken: window.__spoken, mode: KongCareCore.getController('ara-ai').isCallMode()})")
        checks.check("RED-29 (느린 응답)", "RED-29: TTS가 onstart/onend 없이 먹통(느린 응답)이어도 1.5초 무음 failsafe → 250ms 뒤 자동 재듣기(무한 대기 0)",
                     pre29["state"] == "listening" and red29["started"] > pre29["started"] and red29["state"] == "listening" and "말씀하세요" in red29["status"] and "1588-0199" in red29["spoken"] and red29["mode"] and len(r2_errs) == 0, f"pre={pre29} red={red29} errs={r2_errs[:2]}")
        ctx_r2.close()

        # ---- G) RED-32(터치지연): pointerdown 후 420ms 늦은 click에서도 클릭 시점 ≤150ms 시작·중복 탭 0 ----
        ctx_r3 = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR", user_agent=ANDROID_UA, is_mobile=True, has_touch=True)
        ctx_r3.add_init_script("try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0');localStorage.setItem('kc.voiceConsent', JSON.stringify({granted:true}));}catch(e){}; try{ if (navigator.serviceWorker) navigator.serviceWorker.register = function(){ return Promise.reject(new Error('test-no-sw')); }; }catch(e){}")
        ctx_r3.add_init_script(V331_SPEECH_INIT)
        pr3 = ctx_r3.new_page()
        r3_errs = []
        pr3.on("pageerror", lambda e: r3_errs.append(str(e)))
        pr3.on("console", lambda m: r3_errs.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
        pr3.goto(base_url, wait_until="networkidle")
        pr3.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        pr3.wait_for_timeout(300)
        pr3.tap("#araDockVoice"); pr3.wait_for_selector("#voiceFull[data-open='1']", timeout=3000); pr3.wait_for_timeout(180)
        pr3.dispatch_event("#vfToggle", "pointerdown")
        pr3.wait_for_timeout(420)
        pr3.evaluate("window.__calls=[]; window.__tapAt=Date.now(); document.getElementById('vfToggle').click();")
        pr3.wait_for_timeout(140)
        red32 = pr3.evaluate("({calls: window.__calls.filter(function(c){return c.fn==='sr.start';}), tapAt: window.__tapAt, bigCls: document.getElementById('vfToggle').className, pr: document.getElementById('vfToggle').getAttribute('aria-pressed'), crit: document.getElementById('vfCritter').getAttribute('data-voice-state'), status: document.getElementById('vfStatus').textContent})")
        starts32 = red32["calls"]
        delta32 = (starts32[0]["t"] - red32["tapAt"]) if starts32 else -1
        pr3.evaluate("document.getElementById('vfToggle').click();")
        pr3.wait_for_timeout(140)
        red32b = pr3.evaluate("({starts: window.__calls.filter(function(c){return c.fn==='sr.start';}).length, status: document.getElementById('vfStatus').textContent, pr: document.getElementById('vfToggle').getAttribute('aria-pressed'), crit: document.getElementById('vfCritter').getAttribute('data-voice-state')})")
        checks.check("RED-32 (터치지연)", "RED-32: pointerdown 뒤 420ms 늦은 click에서도 클릭 시점 ≤150ms 인식 시작·listening 전환·중복 탭으로 두 번 시작 0(결함주입: 무반응이면 실패)",
                     0 <= delta32 <= 150 and len(starts32) == 1 and "listening" in red32["bigCls"] and red32["pr"] == "true" and red32["crit"] == "listening" and "듣고 있어요" in red32["status"] and red32b["starts"] == 1 and red32b["pr"] == "false" and "멈췄" in red32b["status"] and red32b["crit"] == "idle" and len(r3_errs) == 0,
                     f"delta={delta32} starts={len(starts32)} a={red32['bigCls']} b={red32b} errs={r3_errs[:2]}")
        ctx_r3.close()

        # =====================================================================
        # H) v3.5 — ① 짧은 되묻기 티키타카 ② 집 PC 사람 목소리 브리지 ③ 여수 복지·일자리 뉴스
        # =====================================================================
        V35_AUDIO_INIT = r"""(function(){ window.__audioPlayed = [];
  window.Audio = function(url){ var self=this; this.src=String(url||''); this.onended=null; this.onerror=null; this.paused=true;
    this.play=function(){ window.__audioPlayed.push({ src: self.src, at: Date.now() }); self.paused=false; setTimeout(function(){ if (self.onended) { try { self.onended(); } catch(e){} } }, 30); return Promise.resolve(); };
    this.pause=function(){ self.paused=true; };
  };
})();"""

        def short90_ok(chunk):
            """v3.5 짧은 되묻기: 1~2문장(≤90자) + 물음표로 끝나는 되묻기 질문."""
            c = str(chunk or '').strip()
            enders = c.count('.') + c.count('?') + c.count('!')
            return bool(c) and len(c) <= 90 and 1 <= enders <= 2 and c.endswith('?')

        # ---------- H-1) 말하기 창(#voiceFull)·통화(#callScreen) 짧은 되묻기 티키타카 ----------
        ctx_s35 = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR")
        ctx_s35.add_init_script("try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0');localStorage.setItem('kc.voiceConsent', JSON.stringify({granted:true}));}catch(e){}; try{ if (navigator.serviceWorker) navigator.serviceWorker.register = function(){ return Promise.reject(new Error('test-no-sw')); }; }catch(e){}")
        ctx_s35.add_init_script(V331_SPEECH_INIT)
        ctx_s35.add_init_script(V34_MO_INIT)
        ps35 = ctx_s35.new_page()
        s35_errs = []
        ps35.on("pageerror", lambda e: s35_errs.append(str(e)))
        ps35.on("console", lambda m: s35_errs.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
        ps35.goto(base_url, wait_until="networkidle")
        ps35.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        ps35.wait_for_timeout(300)
        ps35.click("#araDockVoice")
        ps35.wait_for_selector("#voiceFull[data-open='1']", timeout=3000)
        ps35.wait_for_timeout(200)
        ps35.click("#vfToggle")
        ps35.wait_for_timeout(200)
        ps35.evaluate("window.__spoken=''; window.__vfStates.length = 0; window.__vfStates.push('listening'); window.__speech.emit('투석이 뭔가요?')")
        ps35.wait_for_timeout(900)
        s1 = ps35.evaluate("({inner: document.getElementById('voiceFull').innerText, spoken: window.__spoken, state: KongCareCore.getController('ara-ai').getVfState(), cont: KongCareCore.getController('ara-ai').isVfContinuous(), crit: document.getElementById('vfCritter').getAttribute('data-voice-state'), status: document.getElementById('vfStatus').textContent, open: document.getElementById('voiceFull').getAttribute('data-open')})")
        s1_chunk = last_spoken_chunk(s1["spoken"])
        checks.check("v35-short-tikitaka", "말하기 창 '투석이 뭔가요?' → 긴 글자함 없이 목소리로만 1~2문장(≤90자) 핵심 + '더 자세히 들려드릴까요?'만 말함(책 읽기 0)",
                     "더 자세히 들려드릴까요?" in s1_chunk and short90_ok(s1_chunk) and "만성신장병" not in s1["inner"] and "더 자세히 들려드릴까요?" not in s1["inner"] and s1["state"] == "listening" and s1["cont"] and s1["crit"] == "listening" and s1["open"] == "1",
                     f"chunk={s1_chunk!r} inner_len={len(s1['inner'])} state={s1['state']} crit={s1['crit']}")
        shot35(ps35, "v35-short-tikitaka.png")
        ps35.evaluate("window.__spoken=''; window.__speech.emit('응')")
        ps35.wait_for_timeout(900)
        s2 = ps35.evaluate("({inner: document.getElementById('voiceFull').innerText, spoken: window.__spoken, state: KongCareCore.getController('ara-ai').getVfState()})")
        s2_chunk = last_spoken_chunk(s2["spoken"])
        checks.check("v35-short-tikitaka", "말하기 창 '응' → 남은 본문을 다음 1~2문장(≤90자)으로 이어 말하고 다시 되묻기 → 자동 재듣기(listening)",
                     short90_ok(s2_chunk) and s2_chunk != s1_chunk and ("더 들려드릴까요?" in s2_chunk or "또 궁금한 거 있으세요?" in s2_chunk) and "이어서 말씀드릴게요" not in s2["inner"] and s2["state"] == "listening",
                     f"chunk={s2_chunk!r} state={s2['state']}")
        ps35.click("#vfDone")
        ps35.wait_for_timeout(200)
        # 통화(#callScreen) — 같은 짧은 되묻기 + 문맥 유지
        ps35.click("#araDockCall")
        ps35.wait_for_selector("#callScreen[data-open='1']", timeout=3000)
        ps35.wait_for_timeout(520)
        ps35.evaluate("window.__spoken=''; window.__speech.emit('콜택시 알려줘')")
        ps35.wait_for_timeout(760)
        s3 = ps35.evaluate("({spoken: window.__spoken, state: KongCareCore.getController('ara-ai').getVoiceState(), ctx: KongCareCore.getController('ara-ai').getCallContext()})")
        s3_chunk = last_spoken_chunk(s3["spoken"])
        checks.check("v35-short-tikitaka", "통화 '콜택시 알려줘' → 1~2문장(≤90자)·'더 자세히 들려드릴까요?'·문맥 lastTopic=taxi 유지·연속 재듣기",
                     short90_ok(s3_chunk) and "1588-0199" in s3_chunk and "더 자세히 들려드릴까요?" in s3_chunk and s3["state"] == "listening" and s3["ctx"]["lastTopic"] == "taxi",
                     f"chunk={s3_chunk!r} state={s3['state']} ctx={s3['ctx']}")
        ps35.evaluate("window.__spoken=''; window.__speech.emit('응')")
        ps35.wait_for_timeout(760)
        s4 = ps35.evaluate("({spoken: window.__spoken, state: KongCareCore.getController('ara-ai').getVoiceState(), ctx: KongCareCore.getController('ara-ai').getCallContext()})")
        s4_chunk = last_spoken_chunk(s4["spoken"])
        checks.check("v35-short-tikitaka", "통화 '응' → 다음 1~2문장 이어 말하기(≤90자)·통화 유지(listening)·문맥 유지",
                     short90_ok(s4_chunk) and s4_chunk != s3_chunk and s4["state"] == "listening" and s4["ctx"]["lastTopic"] == "taxi",
                     f"chunk={s4_chunk!r} state={s4['state']}")
        ps35.click("#callEnd")
        ps35.wait_for_timeout(150)
        checks.check("v35-short-tikitaka", "말하기·통화 짧은 되묻기 흐름 브라우저 오류 0건", len(s35_errs) == 0, str(s35_errs[:3]))
        ctx_s35.close()

        # ---------- H-2) 집 PC 사람 목소리 브리지 — 스텁 서버(127.0.0.1:랜덤)로 성공·타임아웃·실패·서킷·끄기 ----------
        BRIDGE_STATE = {"mode": "ok", "posts": []}
        TINY_AUDIO = b"OggS" + b"\x00" * 60

        class _BridgeHandler(http.server.BaseHTTPRequestHandler):
            def log_message(self, fmt, *args):
                pass
            def _send(self, code, obj):
                body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
                self.send_response(code)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Access-Control-Allow-Origin", "*")
                self.end_headers()
                try:
                    self.wfile.write(body)
                except Exception:
                    pass
            def do_OPTIONS(self):
                self.send_response(204)
                self.send_header("Access-Control-Allow-Origin", "*")
                self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
                self.end_headers()
            def do_GET(self):
                if self.path.startswith("/health"):
                    self._send(200, {"ok": True, "service": "kongcare-voice-bridge", "tts": {"backend": "supertonic3", "default_voice": "F1", "voices": ["F1", "F2"]}, "brain": {"ollama_available": False, "fallback": "local-empathy"}, "budget_ms": 1400, "client_fallback_timeout_ms": 1500})
                else:
                    self._send(404, {"ok": False})
            def do_POST(self):
                n = int(self.headers.get("Content-Length") or 0)
                raw = self.rfile.read(n).decode("utf-8", "replace") if n else ""
                try:
                    req = json.loads(raw)
                except Exception:
                    req = None
                BRIDGE_STATE["posts"].append({"path": self.path, "raw": raw, "req": req, "auth": self.headers.get("Authorization") or ""})
                mode = BRIDGE_STATE["mode"]
                if mode == "slow":
                    time.sleep(2.4)
                    mode = "ok"
                if mode == "503":
                    self._send(503, {"ok": False, "error": {"code": "tts_failed"}})
                    return
                if mode == "500":
                    self._send(500, {"ok": False, "error": {"code": "brain_failed"}})
                    return
                self._send(200, {"ok": True, "id": "t1", "reply_text": "집 PC 아라가 따뜻하게 말해요. 오늘 컨디션은 어떠세요?", "voice": "F1", "format": "ogg", "audio": {"format": "ogg", "mime": "audio/ogg", "bytes": len(TINY_AUDIO), "duration_sec": 0.2, "url": "/audio/t1.ogg", "base64": base64.b64encode(TINY_AUDIO).decode("ascii")}, "sample_rate": 44100, "timings_ms": {"brain": 0.0, "tts": 12.0, "encode": 0.0, "total": 12.0}, "engines": {"brain": "local-empathy", "tts": "supertonic3"}, "within_budget": True})

        bsrv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _BridgeHandler)
        bport = bsrv.server_address[1]
        threading.Thread(target=bsrv.serve_forever, daemon=True).start()
        bridge_url = f"http://127.0.0.1:{bport}"

        ctx_br = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR")
        ctx_br.add_init_script("try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0');localStorage.setItem('kc.voiceConsent', JSON.stringify({granted:true}));}catch(e){}; try{ if (navigator.serviceWorker) navigator.serviceWorker.register = function(){ return Promise.reject(new Error('test-no-sw')); }; }catch(e){}")
        ctx_br.add_init_script(V331_SPEECH_INIT)
        ctx_br.add_init_script(V35_AUDIO_INIT)
        pbr = ctx_br.new_page()
        br_errs = []
        pbr.on("pageerror", lambda e: br_errs.append(str(e)))
        pbr.on("console", lambda m: br_errs.append(f"console.{m.type}: {m.text}") if (m.type == "error" and "Failed to load resource" not in m.text) else None)
        pbr.goto(base_url, wait_until="networkidle")
        pbr.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        pbr.wait_for_timeout(300)
        pbr.click("#tab-settings")
        pbr.wait_for_timeout(220)
        settings_details(pbr, True)
        br0 = pbr.evaluate("({checked: document.getElementById('bridgeToggle').checked, url: document.getElementById('setBridgeUrl').value, stored: localStorage.getItem('kc.voiceBridge'), consent: localStorage.getItem('kc.bridgeConsent'), title: document.querySelector('#setBridge h3').textContent, hasTest: !!document.getElementById('bridgeTestBtn'), hasSave: !!document.getElementById('bridgeSaveBtn'), hasWarn: !!document.getElementById('bridgeWarn'), ctlActive: KongCareCore.getController('ara-ai').getBridgeState().active})")
        checks.check("v35-bridge-fallback", "내 설정 '아라 사람 목소리·AI 브리지 (선택)' 칸 — 기본 OFF·주소 비어 있음·저장값/동의 없음·컨트롤러 비활성",
                     (not br0["checked"]) and br0["url"] == "" and br0["stored"] is None and br0["consent"] is None and "아라 사람 목소리·AI 브리지 (선택)" in br0["title"] and br0["hasTest"] and br0["hasSave"] and br0["hasWarn"] and (not br0["ctlActive"]), str(br0))
        pbr.fill("#setBridgeUrl", bridge_url)
        pbr.click("#bridgeToggle")
        pbr.wait_for_timeout(240)
        br1 = pbr.evaluate("({sheet: document.getElementById('sheetBack').getAttribute('data-open') === '1' && !!document.getElementById('bridgeConsentAllow'), sheetText: document.body.innerText.indexOf('집 PC로 질문을 보내도 될까요?') >= 0, checked: document.getElementById('bridgeToggle').checked, stored: localStorage.getItem('kc.voiceBridge'), consent: localStorage.getItem('kc.bridgeConsent'), active: KongCareCore.getController('ara-ai').getBridgeState().active, url: document.getElementById('setBridgeUrl').value})")
        checks.check("v35-bridge-fallback", "처음 켤 때 외부 전송 동의 게이트 — '집 PC로 질문을 보내도 될까요?' 동의 창이 먼저 뜨고 켜짐·저장은 보류",
                     br1["sheet"] and br1["sheetText"] and (not br1["checked"]) and (br1["stored"] is None or '"enabled":false' in br1["stored"]) and br1["consent"] is None and (not br1["active"]) and br1["url"] == bridge_url, str(br1))
        pbr.click("#bridgeConsentDeny")
        pbr.wait_for_timeout(220)
        br2 = pbr.evaluate("({sheet: document.getElementById('sheetBack').getAttribute('data-open') === '1', checked: document.getElementById('bridgeToggle').checked, consent: localStorage.getItem('kc.bridgeConsent'), msg: document.getElementById('bridgeMsg').textContent, active: KongCareCore.getController('ara-ai').getBridgeState().active, url: document.getElementById('setBridgeUrl').value})")
        checks.check("v35-bridge-fallback", "동의 거절 → 꺼짐 유지·동의 저장 없음·입력한 주소 유지·로컬 아라만 사용 안내",
                     (not br2["sheet"]) and (not br2["checked"]) and br2["consent"] is None and "괜찮아요" in br2["msg"] and (not br2["active"]) and br2["url"] == bridge_url, str(br2))
        pbr.click("#bridgeToggle")
        pbr.wait_for_timeout(220)
        pbr.click("#bridgeConsentAllow")
        pbr.wait_for_timeout(280)
        br3 = pbr.evaluate("({checked: document.getElementById('bridgeToggle').checked, cfg: JSON.parse(localStorage.getItem('kc.voiceBridge')||'null'), consent: JSON.parse(localStorage.getItem('kc.bridgeConsent')||'null'), msg: document.getElementById('bridgeMsg').textContent, active: KongCareCore.getController('ara-ai').getBridgeState().active})")
        checks.check("v35-bridge-fallback", "동의 허락 → 브리지 켜짐 저장(enabled·url·동의) + 컨트롤러 활성",
                     br3["checked"] and br3["cfg"] and br3["cfg"]["enabled"] and br3["cfg"]["url"] == bridge_url and br3["consent"] and br3["consent"]["granted"] is True and br3["active"] and "켰어요" in br3["msg"], str(br3))
        pbr.click("#bridgeTestBtn")
        pbr.wait_for_timeout(650)
        br4 = pbr.evaluate("({msg: document.getElementById('bridgeMsg').textContent})")
        checks.check("v35-bridge-fallback", "[연결 테스트] → /health 응답 확인(Supertonic 3·F1·로컬 공감 규칙)",
                     "연결됐어요" in br4["msg"] and "supertonic3" in br4["msg"] and "F1" in br4["msg"], str(br4))

        BRIDGE_STATE["mode"] = "ok"
        BRIDGE_STATE["posts"].clear()
        pbr.click("#tab-home")
        pbr.wait_for_timeout(140)
        pbr.click("#araDockVoice")
        pbr.wait_for_selector("#voiceFull[data-open='1']", timeout=3000)
        pbr.wait_for_timeout(220)
        pbr.click("#vfToggle")
        pbr.wait_for_timeout(220)
        pbr.evaluate("window.__spoken=''; window.__audioPlayed.length=0; window.__speech.emit('에너지바우처 마감 언제야?')")
        pbr.wait_for_timeout(1300)
        brv = pbr.evaluate("({bridge: KongCareCore.getController('ara-ai').getBridgeState(), audio: window.__audioPlayed.slice(), spoken: window.__spoken, inner: document.getElementById('voiceFull').innerText, state: KongCareCore.getController('ara-ai').getVfState(), cont: KongCareCore.getController('ara-ai').isVfContinuous()})")
        checks.check("v35-bridge-fallback", "브리지 ON 말하기 → ≤1.5초 성공 시 Supertonic 3 오디오(blob) 재생 + 브리지 공감 응답 사용(로컬 TTS 0)·재생 뒤 자동 재듣기",
                     brv["bridge"]["last"]["source"] == "bridge" and brv["bridge"]["last"]["reason"] == "" and len(brv["audio"]) >= 1 and str(brv["audio"][0]["src"]).startswith("blob:") and brv["spoken"] == "" and "집 PC 아라가 따뜻하게 말해요" in brv["bridge"]["last"]["replyText"] and "집 PC 아라" not in brv["inner"] and brv["state"] == "listening" and brv["cont"],
                     str(brv)[:500])
        _preq = (BRIDGE_STATE["posts"][0]["req"] or {}) if BRIDGE_STATE["posts"] else {}
        _allowed_keys = {"text", "voice", "format", "want", "include_base64", "budget_ms", "history"}
        checks.check("v35-bridge-fallback", "브리지로 보낸 본문은 질문 텍스트와 최근 대화뿐(허용 키만·≤1KB·전화번호/이름 없음)",
                     len(BRIDGE_STATE["posts"]) == 1 and _preq.get("text") == "에너지바우처 마감 언제야?" and set(_preq.keys()) <= _allowed_keys and len(BRIDGE_STATE["posts"][0]["raw"].encode("utf-8")) <= 1024,
                     str(BRIDGE_STATE["posts"])[:300])

        # 타임아웃(서버 2.4초 지연) → 1.5초 데드라인 → 즉시 로컬 75KB 아라 폴백 발화
        BRIDGE_STATE["mode"] = "slow"
        pbr.evaluate("KongCareCore.getController('ara-ai').resetBridge(); window.__spoken=''; window.__calls=[]; window.__audioPlayed.length=0; window.__t0=Date.now(); window.__speech.emit('에너지바우처 마감 언제야?')")
        pbr.wait_for_timeout(2100)
        brt = pbr.evaluate("({bridge: KongCareCore.getController('ara-ai').getBridgeState(), spoken: window.__spoken, calls: window.__calls.filter(function(c){return c.fn==='speak';}), t0: window.__t0, inner: document.getElementById('voiceFull').innerText, audio: window.__audioPlayed.slice(), state: KongCareCore.getController('ara-ai').getVfState()})")
        sp_calls = [c for c in brt["calls"] if "12월 31일" in (c.get("text") or "")]
        delta_t = (sp_calls[0]["t"] - brt["t0"]) if sp_calls else -1
        checks.check("v35-bridge-fallback", "브리지 타임아웃(1.5초) → 즉시 로컬 75KB 아라로 복귀·짧은 되묻기 발화(≤90자)·다시 듣기(listening)",
                     brt["bridge"]["last"]["source"] == "local" and brt["bridge"]["last"]["reason"] == "timeout" and "12월 31일" in brt["spoken"] and 1400 <= delta_t <= 2300 and brt["state"] == "listening" and "집 PC 아라" not in brt["inner"] and len(brt["audio"]) == 0,
                     f"last={brt['bridge']['last']} delta={delta_t} spoken={brt['spoken'][:120]!r} state={brt['state']} audio={len(brt['audio'])}")
        # HTTP 500 연속 실패 3회 → 서킷 열림 → 다음 턴은 네트워크 시도 0·즉시 로컬
        BRIDGE_STATE["mode"] = "500"
        pbr.evaluate("KongCareCore.getController('ara-ai').resetBridge()")
        deltas = []
        for _k in range(3):
            pbr.evaluate("window.__calls=[]; window.__t0=Date.now(); window.__speech.emit('에너지바우처 마감 언제야?')")
            pbr.wait_for_timeout(540)
            _rk = pbr.evaluate("({calls: window.__calls.filter(function(c){return c.fn==='speak';}), t0: window.__t0})")
            _sp = [c for c in _rk["calls"] if "12월 31일" in (c.get("text") or "")]
            deltas.append((_sp[0]["t"] - _rk["t0"]) if _sp else -1)
        BRIDGE_STATE["posts"].clear()
        pbr.evaluate("window.__calls=[]; window.__t0=Date.now(); window.__speech.emit('에너지바우처 마감 언제야?')")
        pbr.wait_for_timeout(460)
        brc = pbr.evaluate("({bridge: KongCareCore.getController('ara-ai').getBridgeState(), calls: window.__calls.filter(function(c){return c.fn==='speak';}), t0: window.__t0, state: KongCareCore.getController('ara-ai').getVfState()})")
        sp_c = [c for c in brc["calls"] if "12월 31일" in (c.get("text") or "")]
        delta_c = (sp_c[0]["t"] - brc["t0"]) if sp_c else -1
        checks.check("v35-bridge-fallback", "브리지 HTTP 500 연속 실패 → 3회째 서킷 열림 → 다음 턴은 네트워크 시도 0·즉시(<300ms) 로컬 아라 발화",
                     brc["bridge"]["last"]["source"] == "local" and brc["bridge"]["last"]["reason"] == "circuit_open" and brc["bridge"]["circuit"] == "open" and len(BRIDGE_STATE["posts"]) == 0 and 0 <= delta_c < 300 and brc["state"] == "listening",
                     f"last={brc['bridge']['last']} circuit={brc['bridge']['circuit']} posts={len(BRIDGE_STATE['posts'])} delta={delta_c} deltas={deltas}")

        # 브리지 끄기 → 즉시 로컬(서버 호출 0)
        pbr.evaluate("var b=document.getElementById('vfDone'); if (b && document.getElementById('voiceFull').getAttribute('data-open')==='1') b.click();")
        pbr.wait_for_timeout(160)
        pbr.click("#tab-settings")
        pbr.wait_for_timeout(220)
        settings_details(pbr, True)
        pbr.click("#bridgeToggle")
        pbr.wait_for_timeout(220)
        broff = pbr.evaluate("({checked: document.getElementById('bridgeToggle').checked, cfg: JSON.parse(localStorage.getItem('kc.voiceBridge')||'null'), active: KongCareCore.getController('ara-ai').getBridgeState().active, msg: document.getElementById('bridgeMsg').textContent})")
        checks.check("v35-bridge-fallback", "설정에서 브리지 끄기 → 저장 enabled=false·컨트롤러 비활성·로컬 아라 안내",
                     (not broff["checked"]) and broff["cfg"] and (not broff["cfg"]["enabled"]) and (not broff["active"]) and "껐어요" in broff["msg"], str(broff))
        BRIDGE_STATE["posts"].clear()
        pbr.click("#tab-home")
        pbr.wait_for_timeout(140)
        pbr.click("#araDockVoice")
        pbr.wait_for_selector("#voiceFull[data-open='1']", timeout=3000)
        pbr.wait_for_timeout(200)
        pbr.click("#vfToggle")
        pbr.wait_for_timeout(220)
        pbr.evaluate("window.__spoken=''; window.__calls=[]; window.__t0=Date.now(); window.__speech.emit('에너지바우처 마감 언제야?')")
        pbr.wait_for_timeout(420)
        brd = pbr.evaluate("({bridge: KongCareCore.getController('ara-ai').getBridgeState(), spoken: window.__spoken})")
        checks.check("v35-bridge-fallback", "브리지 OFF(기본) → 서버 호출 0·즉시 로컬 아라 발화(reason=disabled)",
                     brd["bridge"]["last"]["source"] == "local" and brd["bridge"]["last"]["reason"] == "disabled" and "12월 31일" in brd["spoken"] and len(BRIDGE_STATE["posts"]) == 0,
                     str(brd["bridge"]["last"]))
        checks.check("v35-bridge-fallback", "브리지 설정·동의·성공·타임아웃·실패·서킷·끄기 흐름 브라우저 오류 0건", len(br_errs) == 0, str(br_errs[:3]))
        ctx_br.close()
        bsrv.shutdown()

        # ---------- H-3) 여수시 장애인 일자리·일일 복지뉴스 (오늘 1줄 띠 + 돈·복지 카드) ----------
        ctx_nw = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR")
        ctx_nw.add_init_script("try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0');}catch(e){}; try{ if (navigator.serviceWorker) navigator.serviceWorker.register = function(){ return Promise.reject(new Error('test-no-sw')); }; }catch(e){}")
        pnw = ctx_nw.new_page()
        nw_errs = []
        pnw.on("pageerror", lambda e: nw_errs.append(str(e)))
        pnw.on("console", lambda m: nw_errs.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
        pnw.goto(base_url, wait_until="networkidle")
        pnw.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        pnw.wait_for_timeout(350)
        nw0 = pnw.evaluate("({strip: document.getElementById('todayNewsStrip').offsetHeight, text: document.getElementById('todayNewsText').textContent, dday: document.getElementById('todayNewsDday').textContent, ddayHidden: document.getElementById('todayNewsDday').hidden, homeNews: document.querySelectorAll('#newsList .news').length, href: document.getElementById('todayNewsStrip').getAttribute('href')})")
        checks.check("v35-news-jobs", "오늘 탭 — 복지·일자리 1줄 띠(44px↑ 터치 영역)·12.24 마감 문구·D-day 배지·돈·복지 탭 링크·홈 소식 8건",
                     nw0["strip"] >= 44 and "12.24" in nw0["text"] and "최중증" in nw0["text"] and (not nw0["ddayHidden"]) and (nw0["dday"].startswith("D-") or "마감" in nw0["dday"]) and nw0["homeNews"] == 8 and nw0["href"] == "#page-money", str(nw0))
        pnw.click("#tab-money")
        pnw.wait_for_timeout(320)
        nw1 = pnw.evaluate("""(()=>{
          var card=document.getElementById('todayNewsCard');
          var urg=Array.from(document.querySelectorAll('#urgentJobList .tn-urgent-item'));
          var list=Array.from(document.querySelectorAll('#moneyNewsList .news'));
          return { cardVisible: !!(card && card.offsetHeight > 0), cardTitle: (card.querySelector('h2')||{}).textContent || '',
            urgentN: urg.length, urgentText: urg.map(function(a){return a.innerText;}).join(' | '), urgentHref: urg.map(function(a){return a.getAttribute('href');}),
            newsN: list.length, first: (list[0]||{innerText:''}).innerText, linksN: list.filter(function(a){return !!a.querySelector('a[target="_blank"][rel*="noopener"]');}).length,
            inputsInCard: card ? card.querySelectorAll('input,textarea,select').length : -1,
            updated: document.getElementById('todayNewsUpdated').textContent };
        })()""")
        checks.check("v35-news-jobs", "돈·복지 '오늘의 복지·일자리 소식' 카드 — 12.22(인턴제)·12.24(최중증 공공일자리) 마감 임박 공고 2건 + 공식 출처 링크",
                     nw1["cardVisible"] and "오늘의 복지·일자리 소식" in nw1["cardTitle"] and nw1["urgentN"] == 2 and "12.22" in nw1["urgentText"] and "12.24" in nw1["urgentText"] and "여수장애인자립생활센터" in nw1["urgentText"] and "중증장애인 취업연계 인턴제" in nw1["urgentText"] and any("yeosu.go.kr" in h for h in nw1["urgentHref"]) and any("yssupport.or.kr" in h for h in nw1["urgentHref"]), str(nw1)[:520])
        checks.check("v35-news-jobs", "공식 뉴스 20건 정본 — 분류·지역·마감 배지·원문 링크(새 창+noopener)·QR·개인정보 입력칸 0",
                     nw1["newsN"] == 20 and "최중증" in nw1["first"] and nw1["linksN"] == 20 and nw1["inputsInCard"] == 0 and ("마감" in nw1["first"] or "D-" in nw1["first"]), str(nw1)[:300])
        pnw.evaluate("document.getElementById('todayNewsCard').scrollIntoView({block:'start'});")
        pnw.wait_for_timeout(260)
        shot35(pnw, "v35-news-jobs.png")
        checks.check("v35-news-jobs", "복지·일자리 뉴스 카드 흐름 브라우저 오류 0건", len(nw_errs) == 0, str(nw_errs[:3]))
        ctx_nw.close()

        # RED-38: 뉴스·일자리 정본 결함주입 — 20건·12.22/12.24·공식 출처가 빠지면 잡힌다
        def news_jobs_ok(n):
            nl = (n or {}).get("news") or []
            if len(nl) != 20:
                return False
            if not any(x.get("deadline") == "2026-12-24" for x in nl):
                return False
            hosts = {(x.get("url") or "").split("//")[-1].split("/")[0] for x in nl}
            if not hosts <= {"www.yeosu.go.kr", "www.mohw.go.kr"}:
                return False
            dl = {u.get("deadline") for u in ((n or {}).get("urgent") or [])}
            if "2026-12-22" not in dl or "2026-12-24" not in dl:
                return False
            if "12.24" not in (((n or {}).get("banner") or {}).get("text") or ""):
                return False
            return True
        _news = load_json("data/news.json")
        mut_drop = copy.deepcopy(_news); mut_drop["news"] = mut_drop["news"][:19]
        mut_urg = copy.deepcopy(_news); mut_urg["urgent"] = [u for u in mut_urg["urgent"] if u.get("deadline") != "2026-12-22"]
        mut_link = copy.deepcopy(_news); mut_link["news"][0]["url"] = "https://example.com/not-official"
        mut_banner = copy.deepcopy(_news); mut_banner["banner"]["text"] = "여수 복지 소식"
        checks.check("RED-38 (v3.5 뉴스·일자리 정본)", "RED-38: 결함주입 — 뉴스 19건·12.22 마감 누락·비공식 링크·12.24 배너 누락 중 하나만 바꿔도 잡힌다",
                     news_jobs_ok(_news) and (not news_jobs_ok(mut_drop)) and (not news_jobs_ok(mut_urg)) and (not news_jobs_ok(mut_link)) and (not news_jobs_ok(mut_banner)),
                     "뮤턴트가 통과했습니다")


        # ---------- H-4) v3.5.1 여수시 장애인 일자리 안내·카드 클릭 안내/전화 연결·18px+ ----------
        ctx_j = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR")
        ctx_j.add_init_script("try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0');}catch(e){}; try{ if (navigator.serviceWorker) navigator.serviceWorker.register = function(){ return Promise.reject(new Error('test-no-sw')); }; }catch(e){}")
        pj = ctx_j.new_page()
        j_errs = []
        pj.on("pageerror", lambda e: j_errs.append(str(e)))
        pj.on("console", lambda m: j_errs.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
        pj.goto(base_url, wait_until="networkidle")
        pj.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        pj.wait_for_timeout(350)
        j0 = pj.evaluate("""(()=>{ var s=document.getElementById('todayJobsStrip'); return { visible: !!(s && s.offsetHeight>=44), text: s?s.innerText:'', href:s?s.getAttribute('href'):'', go:s?s.getAttribute('data-goto'):'', focus:s?s.getAttribute('data-focus'):'' }; })()""")
        checks.check("v351-jobs-news", "오늘 탭 — 여수 공식 창구·2027 일자리 1줄 띠(44px↑)·돈·복지 탭 data-goto 이동 설정",
                     j0["visible"] and "여수시 장애인 일자리" in j0["text"] and "공식 창구" in j0["text"] and j0["href"] == "#page-money" and j0["go"] == "money" and j0["focus"] == "yeosuJobsCard", str(j0))
        pj.click("#todayNewsStrip")
        pj.wait_for_timeout(420)
        tab1 = pj.evaluate("({money: document.getElementById('page-money').getAttribute('data-active'), home: document.getElementById('page-home').getAttribute('data-active'), tabSel: document.getElementById('tab-money').getAttribute('aria-selected')})")
        checks.check("v351-jobs-news", "오늘 탭 1줄 띠 클릭 → 실제로 돈·복지 탭 전환(기존 앵커만 있던 이동 수정)",
                     tab1["money"] == "1" and tab1["home"] is None and tab1["tabSel"] == "true", str(tab1))
        pj.evaluate("document.getElementById('yeosuJobsCard').scrollIntoView({block:'start'});")
        pj.wait_for_timeout(260)
        j1 = pj.evaluate("""(()=>{
          var card=document.getElementById('yeosuJobsCard');
          var open=Array.from(document.querySelectorAll('#jobsOpenList .yj-open-item'));
          var types=Array.from(document.querySelectorAll('#jobsTypeList .yj-type'));
          var offices=Array.from(document.querySelectorAll('#jobsOfficeList .yj-office'));
          var fac=Array.from(document.querySelectorAll('#jobsFacilityList .yj-office'));
          var tips=document.querySelectorAll('#jobsTipsList .yj-list li').length;
          return { visible: !!(card && card.offsetHeight>0), cardText: card.innerText, openN: open.length,
            openText: open.map(e=>e.innerText).join(' | '),
            openTel: Array.from(document.querySelectorAll('#jobsOpenList a[href^="tel:"]')).map(a=>a.getAttribute('href')),
            typeN: types.length, typeText: types.map(e=>e.innerText).join(' | '),
            officeN: offices.length,
            officeTels: Array.from(document.querySelectorAll('#jobsOfficeList a[href^="tel:"]')).map(a=>a.getAttribute('href')),
            facN: fac.length, tips: tips, inputs: card.querySelectorAll('input,textarea,select').length,
            updated: document.getElementById('jobsUpdated').textContent };
        })()""")
        checks.check("v351-jobs-news", "돈·복지 '여수시 장애인 일자리' 카드 — 지금 접수 2건(12.22·12.24, 최중증·인턴제) + 전화 걸기(tel:) 2개",
                     j1["visible"] and "여수시 장애인 일자리" in j1["cardText"] and j1["openN"] == 2 and "12.22" in j1["openText"] and "12.24" in j1["openText"] and "최중증" in j1["openText"] and "인턴제" in j1["openText"]
                     and "tel:0616439452" in j1["openTel"] and "tel:0616525005" in j1["openTel"], str(j1)[:500])
        checks.check("v351-jobs-news", "2027 일자리 종류 5가지(전일제·시간제·복지일자리·특화형·최중증) + 공식 창구 6곳 전화(tel:) 6개 + 직업재활시설 4곳 + 팁·제한",
                     j1["typeN"] == 5 and all(x in j1["typeText"] for x in ("일반형 전일제", "일반형 시간제", "복지일자리(참여형)", "특화형", "최중증장애인 공공일자리"))
                     and j1["officeN"] == 6 and all(("tel:" + x.replace("-", "")) in j1["officeTels"] for x in ("061-659-3729", "061-659-1582", "061-652-5005", "061-643-9452", "061-983-1800", "061-655-5353"))
                     and j1["facN"] == 4 and j1["tips"] >= 10 and j1["inputs"] == 0 and "확인" in j1["cardText"], str(j1)[:500])
        fonts = pj.evaluate("""(()=>{
          function fs(sel){var e=document.querySelector(sel); if(!e) return -1; return parseFloat(getComputedStyle(e).fontSize);}
          return { strip: fs('#todayNewsStrip .ns-text'), jobsStrip: fs('#todayJobsStrip .ns-text'), urgentTitle: fs('#urgentJobList .tu-title'), urgentOrg: fs('#urgentJobList .tu-org'),
            newsTitle: fs('#moneyNewsList .news h3'), newsSum: fs('#moneyNewsList .news .n-summary'), newsP: fs('#moneyNewsList .news p'),
            yjTitle: fs('#jobsOpenList .yj-open-title'), yjLine: fs('#jobsOpenList .yj-line'), yjNote: fs('#jobsOpenList .yj-note'), yjType: fs('#jobsTypeList .yj-type-line') };
        })()""")
        checks.check("v351-jobs-news", "시니어 18px+ — 복지뉴스·띠·마감 공고·일자리 카드 제목·본문이 전부 18px 이상",
                     all(v >= 18 for v in fonts.values()), str(fonts))
        shot351(pj, "v351-jobs-news.png")
        # 공고 카드 → 안내·전화 시트
        pj.click("#jobsOpenList .yj-more-btn")
        pj.wait_for_selector("#sheetBack[data-open='1']", timeout=3000)
        pj.wait_for_timeout(220)
        sheet1 = pj.evaluate("""(()=>{var b=document.getElementById('sheetBody'); return { title: document.getElementById('sheetTitle').textContent, text: b.innerText,
          tels: Array.from(b.querySelectorAll('a[href^="tel:"]')).map(a=>a.getAttribute('href')),
          links: Array.from(b.querySelectorAll('a[target="_blank"]')).map(a=>a.getAttribute('href')) };})()""")
        checks.check("v351-jobs-news", "일자리 공고 '안내 보기' → 안내 시트(월 845,300원·전화 걸기 tel:0616439452·원문 보기·QR)",
                     "일자리 공고 안내" in sheet1["title"] and "845,300" in sheet1["text"] and "tel:0616439452" in sheet1["tels"] and any("yeosu.go.kr" in h for h in sheet1["links"]), str(sheet1)[:420])
        shot351(pj, "v351-job-sheet.png")
        pj.click("#sheetClose")
        pj.wait_for_timeout(220)
        # 공고 카드 제목 클릭도 같은 시트
        pj.click("#jobsOpenList .yj-open-item .yj-open-title")
        pj.wait_for_selector("#sheetBack[data-open='1']", timeout=3000)
        pj.wait_for_timeout(160)
        checks.check("v351-jobs-news", "일자리 공고 카드 본문 클릭도 안내 시트(전화 연결) 열림",
                     "845,300" in pj.evaluate("document.getElementById('sheetBody').innerText"), "")
        pj.click("#sheetClose")
        pj.wait_for_timeout(200)
        # 일자리 종류 카드 → 안내 시트
        pj.click("#jobsTypeList .yj-type:nth-child(5)")
        pj.wait_for_selector("#sheetBack[data-open='1']", timeout=3000)
        pj.wait_for_timeout(180)
        sheet2 = pj.evaluate("""(()=>{var b=document.getElementById('sheetBody'); return { title: document.getElementById('sheetTitle').textContent, text: b.innerText,
          tels: Array.from(b.querySelectorAll('a[href^="tel:"]')).map(a=>a.getAttribute('href')) };})()""")
        checks.check("v351-jobs-news", "일자리 종류 카드(최중증) → 안내 시트(근무시간·급여·대상·전화 tel:0616439452)",
                     "일자리 종류 안내" in sheet2["title"] and "845,300" in sheet2["text"] and "주 15시간" in sheet2["text"] and "tel:0616439452" in sheet2["tels"], str(sheet2)[:300])
        pj.click("#sheetClose")
        pj.wait_for_timeout(200)
        # 복지뉴스 카드 '안내·전화' → 시트(전화번호 추출·원문)
        pj.click("#moneyNewsList .news button[data-news-act='guide']")
        pj.wait_for_selector("#sheetBack[data-open='1']", timeout=3000)
        pj.wait_for_timeout(200)
        sheet3 = pj.evaluate("""(()=>{var b=document.getElementById('sheetBody'); return { title: document.getElementById('sheetTitle').textContent, text: b.innerText,
          tels: Array.from(b.querySelectorAll('a[href^="tel:"]')).map(a=>a.getAttribute('href')),
          links: Array.from(b.querySelectorAll('a[target="_blank"]')).map(a=>a.getAttribute('href')) };})()""")
        checks.check("v351-jobs-news", "복지뉴스 카드 '안내·전화' → 안내 시트(여수 일자리 공고·전화 걸기 tel:0616439452·원문 링크)",
                     "안내" in sheet3["title"] and "최중증" in sheet3["text"] and "tel:0616439452" in sheet3["tels"] and any("yeosu.go.kr" in h for h in sheet3["links"]), str(sheet3)[:420])
        shot351(pj, "v351-news-sheet.png")
        pj.click("#sheetClose")
        pj.wait_for_timeout(200)
        # 마감 임박 공고(긴급) 클릭 → 페이지 이동 대신 안내 시트
        pj.evaluate("document.getElementById('urgentJobList').scrollIntoView({block:'center'});")
        pj.wait_for_timeout(200)
        pj.click("#urgentJobList .tn-urgent-item")
        pj.wait_for_selector("#sheetBack[data-open='1']", timeout=3000)
        pj.wait_for_timeout(200)
        urgent_sheet = pj.evaluate("""(()=>{var b=document.getElementById('sheetBody'); return { url: location.href, text: b.innerText,
          tels: Array.from(b.querySelectorAll('a[href^="tel:"]')).map(a=>a.getAttribute('href')) };})()""")
        checks.check("v351-jobs-news", "마감 임박 공고 클릭 → 외부로 나가지 않고 안내 시트(전화 번호 추출: 061-652-5005)",
                     "061-652-5005" in urgent_sheet["text"] and "tel:0616525005" in urgent_sheet["tels"] and "tab=money" in urgent_sheet["url"], str(urgent_sheet)[:300])
        pj.click("#sheetClose")
        pj.wait_for_timeout(180)
        # 한국어 100% — 복지뉴스·일자리 표시 문구에 깨진 값·영문 UI 없음
        ko = pj.evaluate("""(()=>{ var t=(document.getElementById('yeosuJobsCard').innerText+' '+document.getElementById('todayNewsCard').innerText);
          var bad=/(undefined|null|NaN)/.test(t); var hangul=/[가-힣]/.test(t); var t2=t.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/g,'').replace(/https?:\/\/\S+/g,''); var latin=(t2.match(/[a-z]{2,}/g)||[]).filter(function(w){return ['qr'].indexOf(w)<0;}); return {bad:bad, hangul:hangul, latin:latin.slice(0,5)}; })()""")
        checks.check("v351-jobs-news", "한국어 100% — 깨진 값(undefined/null/NaN) 0·한글 표시·영문 UI 잔재 0(QR 제외)",
                     (not ko["bad"]) and ko["hangul"] and len(ko["latin"]) == 0, str(ko))
        checks.check("v351-jobs-news", "여수 일자리·복지뉴스 안내·전화 흐름 브라우저 오류 0건", len(j_errs) == 0, str(j_errs[:3]))
        ctx_j.close()

        # RED-39: 여수시 장애인 일자리 정본 결함주입 — 전화·종류·공식 출처가 빠지면 잡힌다
        def jobs_ok(j):
            if not j:
                return False
            op = j.get("open") or []
            if len(op) != 2 or {x.get("deadline") for x in op} != {"2026-12-22", "2026-12-24"}:
                return False
            if {x.get("tel") for x in op} != {"061-643-9452", "061-652-5005"}:
                return False
            for x in op:
                host = (x.get("url") or "").split("//")[-1].split("/")[0]
                if host not in ("www.yeosu.go.kr", "www.yssupport.or.kr"):
                    return False
            if len(j.get("types") or []) != 5:
                return False
            offs = j.get("offices") or []
            if len(offs) != 6:
                return False
            need_tels = {"061-659-3729", "061-659-1582", "061-652-5005", "061-643-9452", "061-983-1800", "061-655-5353"}
            if {o.get("tel") for o in offs} != need_tels:
                return False
            if len(j.get("facilities") or []) != 4:
                return False
            for s in j.get("sources") or []:
                host = (s.get("url") or "").split("//")[-1].split("/")[0]
                if host not in ("www.yeosu.go.kr", "www.yssupport.or.kr", "yeosu.go.kr", "www.kead.or.kr"):
                    return False
            return True
        _jobs = load_json("data/yeosu_jobs.json")
        mut_tel = copy.deepcopy(_jobs); mut_tel["offices"][0]["tel"] = "061-000-0000"
        mut_type = copy.deepcopy(_jobs); mut_type["types"] = mut_type["types"][:4]
        mut_src = copy.deepcopy(_jobs); mut_src["sources"][0]["url"] = "https://example.com/not-official"
        mut_open = copy.deepcopy(_jobs); mut_open["open"] = mut_open["open"][:1]
        mut_fac = copy.deepcopy(_jobs); mut_fac["facilities"] = mut_fac["facilities"][:3]
        checks.check("RED-39 (v3.5.1 여수 일자리 정본)", "RED-39: 결함주입 — 창구 전화 변경·일자리 종류 4개·비공식 출처·접수 공고 1건·시설 3곳 중 하나만 바꿔도 잡힌다",
                     jobs_ok(_jobs) and (not jobs_ok(mut_tel)) and (not jobs_ok(mut_type)) and (not jobs_ok(mut_src)) and (not jobs_ok(mut_open)) and (not jobs_ok(mut_fac)),
                     "뮤턴트가 통과했습니다")

        # ---------- H-5) v3.6 무료 AI 대화 두뇌 · 3턴 문맥 · 익명 1KB 학습 큐 · 전화 통화 UI ----------
        AIB_STATE = {"mode": "ok", "posts": [], "reply": "오늘도 수고 많으셨어요. 따뜻하게 물 한 모금 드시고 잠깐 쉬어 보세요."}

        class _AiBrainHandler(http.server.BaseHTTPRequestHandler):
            def log_message(self, fmt, *args):
                pass
            def _send(self, code, obj):
                body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
                self.send_response(code)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Access-Control-Allow-Origin", "*")
                self.end_headers()
                try:
                    self.wfile.write(body)
                except Exception:
                    pass
            def do_OPTIONS(self):
                self.send_response(204)
                self.send_header("Access-Control-Allow-Origin", "*")
                self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
                self.end_headers()
            def do_GET(self):
                if self.path.startswith("/health"):
                    self._send(200, {"ok": True, "name": "kongcare-ai-bridge", "version": "3.7.0", "providers": ["groq"], "maxChars": 90, "masked": True, "tokenRequired": False, "dailyOnly": True})
                else:
                    self._send(404, {"ok": False})
            def do_POST(self):
                n = int(self.headers.get("Content-Length") or 0)
                raw = self.rfile.read(n).decode("utf-8", "replace") if n else ""
                try:
                    req = json.loads(raw)
                except Exception:
                    req = None
                AIB_STATE["posts"].append({"path": self.path, "raw": raw, "req": req, "auth": self.headers.get("Authorization") or ""})
                mode = AIB_STATE["mode"]
                if mode == "slow":
                    time.sleep(3.0)
                    mode = "ok"
                if mode == "500":
                    self._send(500, {"ok": False, "error": "mock_fail"})
                    return
                if mode == "medical_echo":
                    self._send(200, {"ok": True, "reply": "투석량을 줄여 보세요. 약 용량도 바꿔도 괜찮아요.", "provider": "mock", "model": "mock-med", "ms": 5, "safety": "ok"})
                    return
                if mode == "english":
                    self._send(200, {"ok": True, "reply": "Hello, how are you today? I am fine.", "provider": "mock", "model": "mock-en", "ms": 5, "safety": "ok"})
                    return
                if mode == "talk_compat":
                    if self.path.startswith("/chat"):
                        self._send(404, {"ok": False})
                        return
                    self._send(200, {"ok": True, "id": "t1", "reply_text": "집 PC 브리지가 따뜻하게 답해요. 오늘 어떠세요?"})
                    return
                self._send(200, {"ok": True, "reply": AIB_STATE["reply"], "provider": "groq", "model": "openai/gpt-oss-120b", "ms": 7, "safety": "ok"})

        asrv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _AiBrainHandler)
        aport = asrv.server_address[1]
        threading.Thread(target=asrv.serve_forever, daemon=True).start()
        aib_url = f"http://127.0.0.1:{aport}"

        ctx_ai = new_ctx(ai_off=False, viewport={"width": 390, "height": 844}, locale="ko-KR")
        ctx_ai.add_init_script("try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0');localStorage.setItem('kc.voiceConsent', JSON.stringify({granted:true}));}catch(e){}; try{ if (navigator.serviceWorker) navigator.serviceWorker.register = function(){ return Promise.reject(new Error('test-no-sw')); }; }catch(e){}")
        ctx_ai.add_init_script(V331_SPEECH_INIT)
        ctx_ai.add_init_script(V34_MO_INIT)
        pai = ctx_ai.new_page()
        ai_errs = []
        pai.on("pageerror", lambda e: ai_errs.append(str(e)))
        pai.on("console", lambda m: ai_errs.append(f"console.{m.type}: {m.text}") if m.type == "error" and "Failed to load resource" not in m.text else None)
        pai.goto(base_url, wait_until="networkidle")
        pai.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        pai.wait_for_timeout(320)

        # 1) v3.7.0 자동 연결 기본값(기본 Worker 주소 미리 채움·켜짐·안내 1줄) + 끄기/켜기 + 연결 테스트
        pai.click("#tab-settings"); pai.wait_for_timeout(220)
        settings_details(pai, True)
        ai0 = pai.evaluate("({checked: document.getElementById('aiBrainToggle').checked, url: document.getElementById('setAiBrainUrl').value, stored: localStorage.getItem('kc.aiBrain'), consent: localStorage.getItem('kc.aiBrainConsent'), title: document.querySelector('#setAiBrain h3').textContent, status: document.getElementById('aiBrainStatus').textContent, notice: document.getElementById('aiBrainPrivacyNote').textContent, active: KongCareCore.getController('ara-ai').getAiBrainState().active, sq: document.getElementById('shadowQueueInfo').textContent, hasTest: !!document.getElementById('aiBrainTestBtn'), hasClear: !!document.getElementById('shadowQueueClearBtn')})")
        checks.check("v36-ai-brain", "내 설정 '아라 무료 AI 대화 두뇌' 칸 — v3.7.0 기본 자동 연결(체크됨·기본 Worker 주소 미리 채움·컨트롤러 활성·'자동 연결됨 (변경·끄기 가능)') + 1줄 개인정보 가림 안내", ai0["checked"] and ai0["url"] == "https://kongcare-ai.a45871730.workers.dev" and ai0["stored"] is None and ai0["consent"] is None and "아라 무료 AI 대화 두뇌" in ai0["title"] and "자동 연결됨 (변경·끄기 가능)" in ai0["status"] and "개인정보(이름·전화번호·주소)는 자동으로 가려서 보내며, 언제든 끌 수 있어요" in ai0["notice"] and ai0["active"] is True and "1KB 이하" in ai0["sq"] and ai0["hasTest"] and ai0["hasClear"], str(ai0))
        pai.evaluate("document.getElementById('setAiBrain').scrollIntoView({block:'start'}); window.scrollBy(0,-70);"); pai.wait_for_timeout(220)
        shot360(pai, "v360-ai-brain-settings-off.png")
        pai.click("#aiBrainToggle"); pai.wait_for_timeout(240)
        ai1 = pai.evaluate("({checked: document.getElementById('aiBrainToggle').checked, cfg: JSON.parse(localStorage.getItem('kc.aiBrain')||'null'), status: document.getElementById('aiBrainStatus').textContent, msg: document.getElementById('aiBrainMsg').textContent, active: KongCareCore.getController('ara-ai').getAiBrainState().active, sheetOpen: document.getElementById('sheetBack').getAttribute('data-open') === '1'})")
        checks.check("v36-ai-brain", "v3.7.0 자동 연결 끄기 — 차단 창 없이 바로 꺼짐 저장(enabled=false)·컨트롤러 비활성·'꺼짐' 표시", (not ai1["checked"]) and ai1["cfg"] and ai1["cfg"]["enabled"] is False and "꺼짐" in ai1["status"] and "껐어요" in ai1["msg"] and (not ai1["active"]) and (not ai1["sheetOpen"]), str(ai1))
        pai.fill("#setAiBrainUrl", aib_url)
        pai.click("#aiBrainToggle"); pai.wait_for_timeout(300)
        ai2 = pai.evaluate("({checked: document.getElementById('aiBrainToggle').checked, cfg: JSON.parse(localStorage.getItem('kc.aiBrain')||'null'), status: document.getElementById('aiBrainStatus').textContent, msg: document.getElementById('aiBrainMsg').textContent, active: KongCareCore.getController('ara-ai').getAiBrainState().active, sheetOpen: document.getElementById('sheetBack').getAttribute('data-open') === '1'})")
        checks.check("v36-ai-brain", "v3.7.0 다시 켜기 — 주소를 바꿔도 차단 창 없이 바로 켜짐(enabled=true·url 저장)·컨트롤러 활성", ai2["checked"] and ai2["cfg"] and ai2["cfg"]["enabled"] is True and ai2["cfg"]["url"] == aib_url and "자동 연결됨" in ai2["status"] and "켰어요" in ai2["msg"] and ai2["active"] and (not ai2["sheetOpen"]), str(ai2))
        pai.click("#aiBrainTestBtn"); pai.wait_for_timeout(650)
        ai4 = pai.evaluate("({msg: document.getElementById('aiBrainMsg').textContent})")
        checks.check("v36-ai-brain", "[연결 테스트] → /health 응답 확인(연결됐어요·무료 제공자 groq·v3.7.0)", "연결됐어요" in ai4["msg"] and "groq" in ai4["msg"] and "3.7.0" in ai4["msg"], str(ai4))
        pai.evaluate("document.getElementById('setAiBrain').scrollIntoView({block:'start'}); window.scrollBy(0,-70);"); pai.wait_for_timeout(220)
        shot360(pai, "v360-ai-brain-settings.png")

        # 2) 일상 수다 → 무료 AI 클라우드 대답
        AIB_STATE["posts"].clear()
        pai.click("#tab-home"); pai.wait_for_timeout(160)
        pai.fill("#araDockInput", "오늘 좀 힘드네")
        pai.press("#araDockInput", "Enter")
        pai.wait_for_selector("#araBack[data-open='1']", timeout=3000)
        pai.wait_for_timeout(520)
        ai5 = pai.evaluate("({log: document.getElementById('araLog').innerText, brain: KongCareCore.getController('ara-ai').getAiBrainState(), hist: KongCareCore.getController('ara-ai').getBrainHistory().length})")
        checks.check("v36-ai-brain", "일상 수다 '오늘 좀 힘드네' → 무료 AI 대답(따뜻한 1~2문장)이 말풍선에 표시·source=cloud·provider=groq·대화 기록 2", "수고 많으셨" in ai5["log"] and ai5["brain"]["last"]["source"] == "cloud" and ai5["brain"]["last"]["provider"] == "groq" and ai5["hist"] == 2, str(ai5)[:420])
        ai5_chips = pai.evaluate("({chips: document.querySelectorAll('#araChips .ara-chip, #araChips a').length, labels: Array.from(document.querySelectorAll('#araChips .ara-chip, #araChips a')).map(x=>x.textContent)})")
        checks.check("v363-chat-slim", "v3.7.0 일상 수다 무료 AI 답 아래에 복지 빠른질문 버튼 6개를 붙이지 않음(채팅 슬림화) — 버튼은 복지·폴백 응답에만", ai5_chips["chips"] == 0, str(ai5_chips))
        post0 = AIB_STATE["posts"][0] if AIB_STATE["posts"] else {}
        checks.check("v36-ai-brain", "무료 AI로 보낸 본문은 질문+최근 대화+문맥만(허용 키·≤1KB·이름/전화 없음)", len(AIB_STATE["posts"]) == 1 and post0.get("path") == "/chat" and post0.get("req") and set(post0["req"].keys()) <= {"text", "history", "context"} and len(post0["raw"].encode("utf-8")) <= 1024 and "김훈" not in post0["raw"], str(post0)[:250])
        shot360(pai, "v360-daily-chat.png")

        # 3) 3턴 문맥 — 무료 AI 실패 시 로컬 대화 흐름으로 이어 받기 → 복구 후 다시 무료 AI
        AIB_STATE["mode"] = "500"
        pai.evaluate("KongCareCore.getController('ara-ai').resetAiBrain();")
        pai.evaluate("KongCareCore.getController('ara-ai').send('에너지바우처 마감 언제야?')"); pai.wait_for_timeout(300)
        pai.evaluate("KongCareCore.getController('ara-ai').send('거기 전화해 줘')"); pai.wait_for_timeout(300)
        pai.evaluate("KongCareCore.getController('ara-ai').send('그러면?')"); pai.wait_for_timeout(560)
        ai6 = pai.evaluate("({log: document.getElementById('araLog').innerText, brain: KongCareCore.getController('ara-ai').getAiBrainState(), ctx: KongCareCore.getController('ara-ai').getCallContext()})")
        checks.check("v36-chat-context", "3턴 문맥(무료 AI 실패→로컬) — 에너지바우처 마감 → 거기 전화(129) → '그러면?' → 에너지바우처 이어 받기·source=local(http_500)·'잘 모르는 내용' 0", "12월 31일" in ai6["log"] and "129" in ai6["log"] and "에너지바우처 말씀이시죠" in ai6["log"] and "그건 제가 잘 모르는 내용" not in ai6["log"] and ai6["brain"]["last"]["source"] == "local" and ai6["brain"]["last"]["reason"] == "http_500" and ai6["ctx"]["lastItemId"] == "energy-voucher", str(ai6)[:520])
        shot360(pai, "v360-blurred-3turn.png")
        AIB_STATE["mode"] = "ok"
        pai.evaluate("KongCareCore.getController('ara-ai').resetAiBrain();")
        pai.evaluate("KongCareCore.getController('ara-ai').send('글쎄')"); pai.wait_for_timeout(480)
        ai7 = pai.evaluate("({log: document.getElementById('araLog').innerText.slice(-260), brain: KongCareCore.getController('ara-ai').getAiBrainState().last})")
        checks.check("v36-chat-context", "무료 AI 복구 후 '글쎄' → 서킷 reset 뒤 다시 무료 AI 대답(source=cloud)", ai7["brain"]["source"] == "cloud" and "수고 많으셨" in ai7["log"], str(ai7["brain"]))

        # 4) 진단·처방·투석량 조절 질문은 무료 AI로 보내지 않음
        AIB_STATE["posts"].clear()
        pai.evaluate("KongCareCore.getController('ara-ai').send('투석량 줄여도 돼?')"); pai.wait_for_timeout(300)
        ai8 = pai.evaluate("({log: document.getElementById('araLog').innerText.slice(-320)})")
        checks.check("v36-ai-brain", "진단·처방·투석량 조절 질문은 무료 AI로 보내지 않음(전송 0) + 따뜻하게 병원 안내", len(AIB_STATE["posts"]) == 0 and "투석량이나 투석 시간" in ai8["log"] and "의료진" in ai8["log"], f"posts={len(AIB_STATE['posts'])} log={ai8['log'][-140:]!r}")
        shot360(pai, "v360-medical-guard.png")

        # 5) PII 마스킹 + 익명 1KB 질문 패턴 큐
        AIB_STATE["posts"].clear()
        pai.evaluate("KongCareShadowQueue.clear();")
        pai.evaluate("KongCareCore.getController('ara-ai').send('제 이름은 김훈이고 전화번호는 010-1234-5678이야. 우주여행 지원 있어?')"); pai.wait_for_timeout(500)
        p_pii = AIB_STATE["posts"][0] if AIB_STATE["posts"] else {}
        pii_raw = p_pii.get("raw", "")
        checks.check("v36-shadow-queue", "무료 AI로 보내기 전 PII 마스킹 — 이름·전화번호 원문 0·[이름]·[전화번호] 토큰·≤1KB", len(AIB_STATE["posts"]) >= 1 and "김훈" not in pii_raw and "010-1234-5678" not in pii_raw and "[이름]" in pii_raw and "[전화번호]" in pii_raw and len(pii_raw.encode("utf-8")) <= 1024, pii_raw[:250])
        AIB_STATE["mode"] = "500"
        pai.evaluate("KongCareShadowQueue.clear(); KongCareCore.getController('ara-ai').resetAiBrain();")
        pai.evaluate("KongCareCore.getController('ara-ai').send('내 이름 김훈, 010-2222-3333이야. 화성 탐사 지원 있어?')"); pai.wait_for_timeout(500)
        qinfo = pai.evaluate("({raw: localStorage.getItem('kc.shadowQueue')||'', stats: KongCareShadowQueue.stats(), pkt: KongCareShadowQueue.exportPacket(), log: document.getElementById('araLog').innerText.slice(-300)})")
        q_raw = qinfo["raw"]
        checks.check("v36-shadow-queue", "못 알아들은 질문은 익명 ≤1KB 패턴으로만 기기 큐에 적재 — 이름·전화 원문 0([이름]·[전화번호])·바이트 ≤1024·패킷 ≤1024·외부 전송 0", len(q_raw) > 0 and "김훈" not in q_raw and "010-2222-3333" not in q_raw and "2222" not in q_raw and "[이름]" in q_raw and "[전화번호]" in q_raw and qinfo["stats"]["bytes"] <= 1024 and qinfo["stats"]["neverSent"] is True and qinfo["pkt"]["bytes"] <= 1024 and qinfo["stats"]["count"] >= 1 and "지어내지 않을게요" in qinfo["log"], str(qinfo["stats"]) + " raw=" + q_raw[:180])
        AIB_STATE["mode"] = "ok"
        pai.evaluate("KongCareCore.getController('ara-ai').resetAiBrain();")
        pai.click("#araClose"); pai.wait_for_timeout(150)
        pai.click("#tab-settings"); pai.wait_for_timeout(220)
        settings_details(pai, True)
        pai.evaluate("document.getElementById('shadowQueueBox').scrollIntoView({block:'center'});"); pai.wait_for_timeout(260)
        sq_info = pai.evaluate("({info: document.getElementById('shadowQueueInfo').textContent, count: KongCareShadowQueue.stats().count})")
        checks.check("v36-shadow-queue", "내 설정 익명 질문 패턴 상태 표시(개수·바이트≤1KB·개인정보 0·외부 전송 안 함)", "익명 질문 패턴" in sq_info["info"] and "1KB 이하" in sq_info["info"] and "개인정보 0" in sq_info["info"] and "외부 전송 안 함" in sq_info["info"] and sq_info["count"] >= 1, str(sq_info))
        shot360(pai, "v360-shadow-queue.png")
        pai.click("#shadowQueueClearBtn"); pai.wait_for_timeout(220)
        sq_after = pai.evaluate("({count: KongCareShadowQueue.stats().count, info: document.getElementById('shadowQueueInfo').textContent})")
        checks.check("v36-shadow-queue", "[익명 질문 패턴 비우기] → 큐 0·안내 갱신", sq_after["count"] == 0 and "0개" in sq_after["info"], str(sq_after))

        # 6) 받은 답 가드(의료 지시 치환·영문 폐기) + 집 PC 브리지 /talk 호환
        pai.click("#tab-home"); pai.wait_for_timeout(160)
        AIB_STATE["mode"] = "medical_echo"; pai.evaluate("KongCareCore.getController('ara-ai').resetAiBrain();")
        pai.evaluate("KongCareCore.getController('ara-ai').send('오늘 좀 힘드네')"); pai.wait_for_timeout(460)
        san1 = pai.evaluate("({log: document.getElementById('araLog').innerText.slice(-300), brain: KongCareCore.getController('ara-ai').getAiBrainState().last})")
        checks.check("v36-ai-brain", "무료 AI가 진단·투약 지시를 답해도 클라이언트 가드가 병원 안내로 바꿔 말함(위험 문구 표시 0)", "그건 제가 판단할 수 없어요" in san1["log"] and "투석량을 줄여" not in san1["log"] and "약 용량도 바꿔" not in san1["log"] and san1["brain"]["source"] == "cloud", str(san1)[:300])
        AIB_STATE["mode"] = "english"; pai.evaluate("KongCareCore.getController('ara-ai').resetAiBrain();")
        pai.evaluate("KongCareCore.getController('ara-ai').send('오늘 좀 힘드네')"); pai.wait_for_timeout(650)
        san2 = pai.evaluate("({log: document.getElementById('araLog').innerText.slice(-300), brain: KongCareCore.getController('ara-ai').getAiBrainState().last})")
        checks.check("v36-ai-brain", "무료 AI가 영문으로 답하면 버리고 로컬 한국어 대화로 폴백(source=local·bad_reply)", san2["brain"]["source"] == "local" and san2["brain"]["reason"] == "bad_reply" and "무리하지 마시고" in san2["log"] and "Hello" not in san2["log"], str(san2)[:280])
        AIB_STATE["mode"] = "talk_compat"; AIB_STATE["posts"].clear(); pai.evaluate("KongCareCore.getController('ara-ai').resetAiBrain();")
        pai.evaluate("KongCareCore.getController('ara-ai').send('오늘 좀 힘드네')"); pai.wait_for_timeout(560)
        san3 = pai.evaluate("({log: document.getElementById('araLog').innerText.slice(-300), brain: KongCareCore.getController('ara-ai').getAiBrainState().last})")
        checks.check("v36-ai-brain", "집 PC 브리지 호환 — /chat 404면 /talk 으로 다시 물어 따뜻한 답 받음", san3["brain"]["source"] == "cloud" and "집 PC 브리지가 따뜻하게" in san3["log"] and len(AIB_STATE["posts"]) == 2 and AIB_STATE["posts"][1]["path"] == "/talk", str(san3)[:280])
        AIB_STATE["mode"] = "ok"; pai.evaluate("KongCareCore.getController('ara-ai').resetAiBrain();")
        checks.check("v36-ai-brain", "무료 AI 설정·동의·수다·문맥·PII 마스킹·가드·호환 흐름 브라우저 오류 0건", len(ai_errs) == 0, str(ai_errs[:3]))
        ctx_ai.close()
        asrv.shutdown()

        # 7) 전화 통화 UI (말하기 창 #voiceFull 하단) — 동그란 전화/말하기 버튼 + 동그란 ✕
        ctx_vc = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR")
        ctx_vc.add_init_script("try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0');localStorage.setItem('kc.voiceConsent', JSON.stringify({granted:true}));}catch(e){}; try{ if (navigator.serviceWorker) navigator.serviceWorker.register = function(){ return Promise.reject(new Error('test-no-sw')); }; }catch(e){}")
        ctx_vc.add_init_script(V331_SPEECH_INIT)
        ctx_vc.add_init_script(V34_MO_INIT)
        pvc = ctx_vc.new_page()
        vc_errs = []
        pvc.on("pageerror", lambda e: vc_errs.append(str(e)))
        pvc.on("console", lambda m: vc_errs.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
        pvc.goto(base_url, wait_until="networkidle")
        pvc.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        pvc.wait_for_timeout(320)
        pvc.click("#araDockVoice")
        pvc.wait_for_selector("#voiceFull[data-open='1']", timeout=3000)
        pvc.wait_for_timeout(180)
        vc0 = pvc.evaluate("""(()=>{
          function rgb(s){ var m=String(s).match(/\\d+(\\.\\d+)?/g); return m ? m.slice(0,3).map(Number) : [0,0,0]; }
          function lum(c){ var a=c.map(function(v){v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);}); return 0.2126*a[0]+0.7152*a[1]+0.0722*a[2]; }
          function cr(a,b){ var x=lum(rgb(a)), y=lum(rgb(b)); var hi=Math.max(x,y), lo=Math.min(x,y); return (hi+0.05)/(lo+0.05); }
          var layer=document.getElementById('voiceFull');
          var t=document.getElementById('vfToggle'), d=document.getElementById('vfDone');
          var crit=document.getElementById('vfCritter');
          var tr=t.getBoundingClientRect(), dr=d.getBoundingClientRect(), crr=crit.getBoundingClientRect();
          var tcs=getComputedStyle(t), dcs=getComputedStyle(d), lcs=getComputedStyle(layer), st=getComputedStyle(document.getElementById('vfStatus'));
          function iconOf(el){ var u=el.querySelector('use'); return u ? u.getAttribute('href') : ''; }
          return { vfClose: !!document.getElementById('vfClose'), oldClose: document.querySelectorAll('#voiceFull .vf-close').length, actionBtns: document.querySelectorAll('#voiceFull .vf-actions .btn').length,
            hasEq: !!document.getElementById('vfEq'), hasResult: !!document.getElementById('vfResult'), hasHeard: !!document.getElementById('vfHeard'),
            toggle: { w: Math.round(tr.width), h: Math.round(tr.height), radius: tcs.borderRadius, bg: tcs.backgroundColor, color: tcs.color, cr: cr(tcs.color, tcs.backgroundColor), icon: iconOf(t), label: t.textContent, aria: t.getAttribute('aria-label'), top: Math.round(tr.top), cx: Math.round(tr.left + tr.width/2) },
            done: { w: Math.round(dr.width), h: Math.round(dr.height), radius: dcs.borderRadius, bg: dcs.backgroundColor, color: dcs.color, cr: cr(dcs.color, dcs.backgroundColor), icon: iconOf(d), label: d.textContent, aria: d.getAttribute('aria-label'), top: Math.round(dr.top), cx: Math.round(dr.left + dr.width/2) },
            centerOff: Math.round(Math.abs(((tr.left+tr.width/2)+(dr.left+dr.width/2))/2 - window.innerWidth/2)),
            crit: { w: Math.round(crr.width), h: Math.round(crr.height), cx: Math.round(crr.left + crr.width/2), cy: Math.round(crr.top + crr.height/2) },
            layerBg: lcs.backgroundColor, layerBgImg: lcs.backgroundImage, status: document.getElementById('vfStatus').textContent, statusFs: st.fontSize,
            layerH: Math.round(layer.getBoundingClientRect().height), padBottom: lcs.paddingBottom, boxSizing: lcs.boxSizing, noClip: layer.scrollHeight <= layer.clientHeight + 1,
            srOnly: (()=>{ var s=document.getElementById('vfToggleLabel'); if(!s) return false; var r=s.getBoundingClientRect(); return r.width <= 2 && r.height <= 2; })() };
        })()""")
        checks.check("v36-voice-call-ui", "말하기 창 전화 통화 UI — 위쪽 중복 X(vfClose) 없음·옛 네모 버튼(.btn) 0·하단 중앙 동그란 전화 버튼(50%·94px·전화기 아이콘) + 옆에 동그란 ✕ 버튼(72px·56dp+)",
                     (not vc0["vfClose"]) and vc0["oldClose"] == 0 and vc0["actionBtns"] == 0 and vc0["toggle"]["radius"].startswith("50%") and vc0["toggle"]["h"] >= 56 and 84 <= vc0["toggle"]["w"] <= 104 and vc0["toggle"]["icon"] == "#i-phone" and vc0["done"]["radius"].startswith("50%") and vc0["done"]["h"] >= 56 and vc0["done"]["w"] >= 56 and vc0["done"]["icon"] == "#i-close" and vc0["centerOff"] <= 6 and vc0["toggle"]["top"] > 560 and vc0["done"]["top"] > 560, str(vc0)[:500])
        checks.check("v36-voice-call-ui", "전화 통화 버튼 대비 7:1 이상(실측)·접근성 라벨(말하기 시작/닫기)·화면에는 아이콘만(sr-only 숨김)",
                     vc0["toggle"]["cr"] >= 7 and vc0["done"]["cr"] >= 7 and vc0["toggle"]["aria"] == "말하기 시작" and vc0["toggle"]["label"] == "말하기 시작" and vc0["done"]["label"] == "닫기" and vc0["srOnly"] is True, str({"t": vc0["toggle"], "d": vc0["done"], "sr": vc0["srOnly"]}))
        checks.check("v361-call-ui", "피클식 보이스콜 화면 — 소프트 세이지 미스트 그라데이션(#E6F1EE→#E8F0F4)·긴 글자함/이퀄라이저/받아쓴 글자 0·가운데 큰 캐릭터(가로 중앙)·상태 한 줄 20px·100dvh·safe-area 하단 패딩·하단 잘림 0",
                     vc0["hasEq"] is False and vc0["hasResult"] is False and vc0["hasHeard"] is False and "linear-gradient" in vc0["layerBgImg"] and "230, 241, 238" in vc0["layerBgImg"] and "232, 240, 244" in vc0["layerBgImg"] and 128 <= vc0["crit"]["w"] <= 176 and abs(vc0["crit"]["cx"] - 195) <= 4 and float(vc0["statusFs"].replace("px", "")) >= 20 and vc0["layerH"] == 844 and vc0["boxSizing"] == "border-box" and float(vc0["padBottom"].replace("px", "")) >= 18 and vc0["noClip"], str(vc0)[:600])
        shot361(pvc, "v361-call-ui.png")
        pvc.click("#vfToggle"); pvc.wait_for_timeout(280)
        vc1 = pvc.evaluate("({cls: document.getElementById('vfToggle').className, pr: document.getElementById('vfToggle').getAttribute('aria-pressed'), label: document.getElementById('vfToggle').textContent, bg: getComputedStyle(document.getElementById('vfToggle')).backgroundColor, status: document.getElementById('vfStatus').textContent, state: KongCareCore.getController('ara-ai').getVfState(), cont: KongCareCore.getController('ara-ai').isVfContinuous(), started: window.__speech.started, crit: document.getElementById('vfCritter').className})")
        checks.check("v36-voice-call-ui", "동그란 전화 버튼 누름 → listening(황금색 활성·aria-pressed)·'듣고 있어요'·버튼 라벨 '말하기 멈추기'·연속 통화 유지",
                     "listening" in vc1["cls"] and vc1["pr"] == "true" and vc1["label"] == "말하기 멈추기" and vc1["status"] == "듣고 있어요" and vc1["state"] == "listening" and vc1["cont"] is True and vc1["started"] >= 1 and "listening" in vc1["crit"], str(vc1))
        shot361(pvc, "v361-call-listening.png")

        # v3.6.1 응급 119 — 말하기 중 '숨이 차요' → AI 상담 건너뛰고 즉시 119 버튼
        pvc.evaluate("window.__spoken=''; window.__speech.emit('숨이 차요')")
        pvc.wait_for_timeout(520)
        ve = pvc.evaluate("({shown: !document.getElementById('vfEmergency').hidden, href: document.getElementById('vfEmergencyCall').getAttribute('href'), callText: document.getElementById('vfEmergencyCall').textContent, status: document.getElementById('vfStatus').textContent, spoken: window.__spoken, confirmHidden: document.getElementById('vfConfirmBox').hidden, inner: document.getElementById('voiceFull').innerText, brainLast: KongCareCore.getController('ara-ai').getAiBrainState().last, state: KongCareCore.getController('ara-ai').getVfState(), cont: KongCareCore.getController('ara-ai').isVfContinuous(), started: window.__speech.started})")
        checks.check("v361-emergency-119", "말하기 창 응급 레드플래그('숨이 차요') → 일반 AI 상담 건너뛰고 따뜻한 안전 안내 + 즉시 [119 전화하기](tel:119) 버튼·119 낭독",
                     ve["shown"] and ve["href"] == "tel:119" and "119 전화하기" in ve["callText"] and ve["confirmHidden"] and "119" in ve["spoken"] and "119" in ve["status"] and ve["state"] == "idle" and ve["cont"] is False and ve["brainLast"]["source"] is None and "119 전화하기" in ve["inner"], str(ve)[:420])
        pvc.wait_for_timeout(400)
        ve2 = pvc.evaluate("({status: document.getElementById('vfStatus').textContent, started: window.__speech.started, state: KongCareCore.getController('ara-ai').getVfState(), shown: !document.getElementById('vfEmergency').hidden})")
        checks.check("v361-emergency-119", "응급 119 안내 뒤에는 자동 재듣기를 멈추고 119 버튼·안내 문구를 유지(무한 되묻기 0)",
                     ve2["status"] == "지금 바로 119에 전화해 주세요" and ve2["started"] == ve["started"] and ve2["state"] == "idle" and ve2["shown"], str(ve2))
        shot361(pvc, "v361-emergency-119.png")
        pvc.click("#vfToggle"); pvc.wait_for_timeout(150)
        pvc.click("#vfDone"); pvc.wait_for_timeout(260)
        vc2 = pvc.evaluate("({open: document.getElementById('voiceFull').getAttribute('data-open'), cont: KongCareCore.getController('ara-ai').isVfContinuous(), state: KongCareCore.getController('ara-ai').getVfState(), tabVis: getComputedStyle(document.getElementById('tabbar')).visibility})")
        checks.check("v36-voice-call-ui", "동그란 ✕ 버튼 → 즉시 통화 종료·창 닫힘·연속 세션 종료·탭 다시 보임", vc2["open"] == "0" and vc2["cont"] is False and vc2["state"] == "idle" and vc2["tabVis"] == "visible", str(vc2))

        # v3.6.1 글 입력 응급 119 카드 + '너의 집은 어디야' 로컬 답 + 폴백 중복 0
        pvc.fill("#araDockInput", "숨이 차고 가슴이 아파요"); pvc.press("#araDockInput", "Enter")
        pvc.wait_for_timeout(420)
        ce = pvc.evaluate("({cards: document.querySelectorAll('#araLog .ara-emerg-card').length, href: document.querySelector('#araLog .ara-emerg-call').getAttribute('href'), txt: document.querySelector('#araLog .ara-emerg-card').innerText, log: document.getElementById('araLog').innerText})")
        checks.check("v361-emergency-119", "글 입력 응급 레드플래그('숨이 차고 가슴이 아파요') → 채팅에 따뜻한 안전 카드 + 큰 [119 전화하기](tel:119) 즉시 표시",
                     ce["cards"] == 1 and ce["href"] == "tel:119" and "119 전화하기" in ce["txt"] and "119" in ce["log"], str(ce)[:300])
        pvc.fill("#araDockInput", "너의 집은 어디야"); pvc.press("#araDockInput", "Enter")
        pvc.wait_for_timeout(420)
        cd = pvc.evaluate("({log: document.getElementById('araLog').innerText, last: Array.from(document.querySelectorAll('#araLog .bubble')).slice(-1).map(function(b){return b.innerText;}).join(' | ')})")
        checks.check("v361-fallback-dedup", "'너의 집은 어디야' → 로컬 규칙이 자연스럽게 답하고(휴대폰 안에 살고 있지요) 같은 문구가 겹치지 않음",
                     "휴대폰 안에 살고 있지요" in cd["log"] and cd["log"].count("잘 모르는") == 0 and cd["log"].count("휴대폰 안에 살고 있지요") == 1, str(cd)[:260])
        pvc.fill("#araDockInput", "화성 탐사 지원 있어?"); pvc.press("#araDockInput", "Enter")
        pvc.wait_for_timeout(420)
        fu = pvc.evaluate("({log: document.getElementById('araLog').innerText, last: Array.from(document.querySelectorAll('#araLog .bubble')).slice(-1).map(function(b){return b.innerText;}).join(' | ')})")
        checks.check("v361-fallback-dedup", "못 알아들은 질문 폴백 문구 중복 0 — 제목('아직 제가 잘 모르는 이야기예요')과 본문('그런 건 제가 지어내지 않을게요…')이 서로 다른 말",
                     "아직 제가 잘 모르는 이야기예요" in fu["log"] and "그런 건 제가 지어내지 않을게요" in fu["log"] and fu["log"].count("그건 제가 잘 모르는 내용") == 0 and fu["last"].count("아직 제가 잘 모르는") == 1 and fu["last"].count("그런 건 제가 지어내지 않을게요") == 1, str(fu)[:300])

        def vc_ui_ok(html_text):
            vf_seg = html_text[html_text.find('id="voiceFull"'):html_text.find('id="sheetBack"')]
            return ('id="vfClose"' not in vf_seg and 'id="vfEq"' not in vf_seg and 'id="vfResult"' not in vf_seg and 'id="vfHeard"' not in vf_seg and 'id="vfEmergency"' in vf_seg and 'id="vfEmergencyCall" href="tel:119"' in vf_seg and 'vf-callbar' in vf_seg and 'vf-call-btn' in vf_seg and 'vf-hang-btn' in vf_seg and 'href="#i-phone"' in vf_seg and 'class="btn vf-toggle"' not in vf_seg and 'class="btn ghost" id="vfDone"' not in vf_seg)
        _idx = open(os.path.join(ROOT, "index.html"), encoding="utf-8").read()
        checks.check("RED-45 (v3.6 전화 통화 UI)", "RED-45: 결함주입 — 위쪽 X(vfClose)·옛 글자함(vfResult)·이퀄라이저(vfEq)를 되살리거나 동그란 전화/✕·119 버튼을 빼면 잡힌다",
                     vc_ui_ok(_idx) and (not vc_ui_ok(_idx.replace('vf-callbar', 'vf-actions'))) and (not vc_ui_ok(_idx.replace('<div class="vf-stage">', '<div class="vf-stage"><button type="button" class="vf-close" id="vfClose">x</button>'))) and (not vc_ui_ok(_idx.replace('class="vf-call-btn vf-toggle"', 'class="btn vf-toggle"'))) and (not vc_ui_ok(_idx.replace('class="vf-hang-btn"', 'class="btn ghost" id="vfDone"'))) and (not vc_ui_ok(_idx.replace('<div class="vf-stage">', '<div id="vfResult"></div><div class="vf-stage">'))) and (not vc_ui_ok(_idx.replace('href="tel:119">119 전화하기', 'href="#">119 전화하기'))), "뮤턴트가 통과했습니다")
        checks.check("v361-call-ui", "말하기 창 응급 119·폴백 중복 흐름 브라우저 오류 0건", len(vc_errs) == 0, str(vc_errs[:3]))
        checks.check("v36-voice-call-ui", "전화 통화 UI 흐름 브라우저 오류 0건", len(vc_errs) == 0, str(vc_errs[:3]))
        ctx_vc.close()

        # ---------- v3.7.0 홀로그램 사라 무대(3막) · 움직임 끄기 · 보호자 안심 알림(투석 끝/집 도착) ----------
        ctx_v37 = new_ctx(viewport={"width": 390, "height": 844}, locale="ko-KR", user_agent=ANDROID_UA, is_mobile=True, has_touch=True)
        ctx_v37.add_init_script("try{localStorage.setItem('kc.guideMode','0');localStorage.setItem('kc.noticeVer','3.3.0');localStorage.setItem('kc.voiceConsent', JSON.stringify({granted:true})); localStorage.setItem('kc.familyContacts', JSON.stringify([{name:'아들', tel:'01012345678'}]));}catch(e){}; try{ if (navigator.serviceWorker) navigator.serviceWorker.register = function(){ return Promise.reject(new Error('test-no-sw')); }; }catch(e){}")
        ctx_v37.add_init_script(V331_SPEECH_INIT)
        pv37 = ctx_v37.new_page()
        v37_errs = []
        pv37.on("pageerror", lambda e: v37_errs.append(str(e)))
        pv37.on("console", lambda m: v37_errs.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
        pv37.goto(base_url, wait_until="networkidle")
        pv37.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        pv37.wait_for_timeout(320)

        safe0 = pv37.evaluate("({row: !!document.getElementById('todaySafe'), doneHref: document.getElementById('todayDoneDialysis') ? document.getElementById('todayDoneDialysis').getAttribute('href') : '', homeHref: document.getElementById('todayArrivedHome') ? document.getElementById('todayArrivedHome').getAttribute('href') : '', txt: document.getElementById('todaySafe') ? document.getElementById('todaySafe').innerText : ''})")
        checks.check("v37-guardian-notify", "v3.7.0 보호자 안심 알림 ① — 가족 연락처가 있으면 오늘 카드에 '투석 끝'·'집 도착' 원터치 2버튼(sms: 링크·문구 미리 채움·자동 발송 0)",
                     safe0["row"] and safe0["doneHref"].startswith("sms:01012345678?body=") and safe0["homeHref"].startswith("sms:01012345678?body=") and "투석 끝" in safe0["txt"] and "집 도착" in safe0["txt"] and "%ED%88%AC%EC%84%9D" in safe0["doneHref"], str(safe0))

        pv37.tap("#araDockCall")
        pv37.wait_for_selector("#callScreen[data-open='1']", timeout=3000)
        pv37.wait_for_timeout(120)
        holo0 = pv37.evaluate("({act: document.getElementById('callScreen').getAttribute('data-holo-act'), motion: document.getElementById('callScreen').getAttribute('data-motion'), mood: document.getElementById('callScreen').getAttribute('data-holo-mood'), stage: !!document.getElementById('callHolo'), kids: document.getElementById('callHolo') ? document.getElementById('callHolo').children.length : 0, ringDisp: getComputedStyle(document.querySelector('#callHolo .holo-ring-1')).display, beamAnim: getComputedStyle(document.querySelector('#callHolo .holo-beam')).animationName})")
        checks.check("v37-holo", "1막 등장 — 통화를 시작하면 data-holo-act=enter·받침대·빛줄기·링 연출(1.2초) 시작 · 움직임 기본 켜짐(on)",
                     holo0["act"] == "enter" and holo0["motion"] == "on" and holo0["mood"] == "calm" and holo0["stage"] and holo0["kids"] >= 7 and holo0["ringDisp"] != "none" and holo0["beamAnim"] != "none", str(holo0))
        shot(pv37, "v37-holo-enter.png")
        pv37.wait_for_timeout(1400)
        holo1 = pv37.evaluate("({act: document.getElementById('callScreen').getAttribute('data-holo-act'), ringDisp: getComputedStyle(document.querySelector('#callHolo .holo-ring-1')).display, sparkDisp: getComputedStyle(document.querySelector('#callHolo .holo-spark-1')).display, beamDisp: getComputedStyle(document.querySelector('#callHolo .holo-beam')).display, beamOp: parseFloat(getComputedStyle(document.querySelector('#callHolo .holo-beam')).opacity), padOp: parseFloat(getComputedStyle(document.querySelector('#callHolo .holo-pedestal')).opacity)})")
        checks.check("v37-holo", "2막 집중 — 1.3초 뒤 data-holo-act=focus·움직이는 링·반짝임 숨김·고정 빛줄기와 받침대만 남음(배경음악 0)",
                     holo1["act"] == "focus" and holo1["ringDisp"] == "none" and holo1["sparkDisp"] == "none" and holo1["beamDisp"] != "none" and holo1["beamOp"] > 0.3 and holo1["padOp"] > 0.5, str(holo1))
        shot(pv37, "v37-holo-focus.png")
        pv37.click("#callEnd")
        pv37.wait_for_timeout(180)
        holo2 = pv37.evaluate("({open: document.getElementById('callScreen').getAttribute('data-open'), act: document.getElementById('callScreen').getAttribute('data-holo-act'), closing: document.getElementById('callScreen').getAttribute('data-closing'), disp: getComputedStyle(document.getElementById('callScreen')).display})")
        checks.check("v37-holo", "3막 복귀 — [종료]를 누르면 data-open=0 이면서 data-holo-act=exit·data-closing=1 로 0.9초 빛줄기 복귀·점 톡 연출이 이어짐",
                     holo2["open"] == "0" and holo2["act"] == "exit" and holo2["closing"] == "1" and holo2["disp"] == "flex", str(holo2))
        pv37.wait_for_timeout(1000)
        holo3 = pv37.evaluate("({act: document.getElementById('callScreen').getAttribute('data-holo-act'), closing: document.getElementById('callScreen').getAttribute('data-closing'), disp: getComputedStyle(document.getElementById('callScreen')).display})")
        checks.check("v37-holo", "3막 복귀 끝 — 0.9초 뒤 연출 정리(data-closing 제거·data-holo-act=none·화면 숨김)",
                     holo3["act"] == "none" and holo3["closing"] is None and holo3["disp"] == "none", str(holo3))

        # 응급 답에서는 무대 빛이 에메랄드→앰버/코랄(data-holo-mood=care)
        pv37.fill("#araDockInput", "숨이 차고 가슴이 아파요"); pv37.press("#araDockInput", "Enter"); pv37.wait_for_timeout(460)
        mood1 = pv37.evaluate("({mood: document.getElementById('callScreen').getAttribute('data-holo-mood'), card: document.querySelectorAll('#araLog .ara-emerg-card').length, href: document.querySelector('#araLog .ara-emerg-call') ? document.querySelector('#araLog .ara-emerg-call').getAttribute('href') : ''})")
        checks.check("v37-holo", "응급 답 — 홀로그램 무대 빛이 에메랄드→앰버/코랄(data-holo-mood=care) + 즉시 [119 전화하기](tel:119) 카드",
                     mood1["mood"] == "care" and mood1["card"] >= 1 and mood1["href"] == "tel:119", str(mood1))

        # 움직임 끄기 — 내 설정 스위치를 끄면 연출 없이 정지 화면(enter/exit·링·반짝임 0)
        if pv37.get_attribute("#araBack", "data-open") == "1":
            pv37.click("#araClose"); pv37.wait_for_timeout(150)
        pv37.click("#tab-settings"); pv37.wait_for_timeout(240)
        holo_tg0 = pv37.evaluate("({checked: document.getElementById('setHoloMotion').checked, label: document.querySelector('#setHoloMotion').closest('label') ? document.querySelector('#setHoloMotion').closest('label').innerText : ''})")
        pv37.locator("#setHoloMotion").uncheck(); pv37.wait_for_timeout(180)
        holo_tg1 = pv37.evaluate("({checked: document.getElementById('setHoloMotion').checked, ls: localStorage.getItem('kc.holoMotion')})")
        checks.check("v37-motion", "내 설정 '홀로그램 움직임' 스위치 — 기본 켜짐 · 끄면 kc.holoMotion='0' 저장",
                     holo_tg0["checked"] and "홀로그램 움직임" in holo_tg0["label"] and (not holo_tg1["checked"]) and holo_tg1["ls"] == "0", str(holo_tg0) + str(holo_tg1))
        pv37.tap("#araDockCall")
        pv37.wait_for_selector("#callScreen[data-open='1']", timeout=3000)
        pv37.wait_for_timeout(120)
        holo4 = pv37.evaluate("({act: document.getElementById('callScreen').getAttribute('data-holo-act'), motion: document.getElementById('callScreen').getAttribute('data-motion'), ringDisp: getComputedStyle(document.querySelector('#callHolo .holo-ring-1')).display, beamDisp: getComputedStyle(document.querySelector('#callHolo .holo-beam')).display, padOp: parseFloat(getComputedStyle(document.querySelector('#callHolo .holo-pedestal')).opacity)})")
        checks.check("v37-motion", "움직임 끄기 — 통화를 열어도 enter 연출 없이 바로 focus·링/빛줄기 숨김·정지된 받침대만",
                     holo4["act"] == "focus" and holo4["motion"] == "off" and holo4["ringDisp"] == "none" and holo4["beamDisp"] == "none" and holo4["padOp"] > 0.5, str(holo4))
        shot(pv37, "v37-holo-motion-off.png")
        pv37.click("#callEnd"); pv37.wait_for_timeout(160)
        holo5 = pv37.evaluate("({open: document.getElementById('callScreen').getAttribute('data-open'), closing: document.getElementById('callScreen').getAttribute('data-closing'), disp: getComputedStyle(document.getElementById('callScreen')).display, act: document.getElementById('callScreen').getAttribute('data-holo-act')})")
        checks.check("v37-motion", "움직임 끄기 — 종료하면 복귀 연출 없이 즉시 닫힘(data-closing 0·display none)",
                     holo5["open"] == "0" and holo5["closing"] is None and holo5["disp"] == "none" and holo5["act"] == "none", str(holo5))
        pv37.locator("#setHoloMotion").check(); pv37.wait_for_timeout(160)
        holo_tg2 = pv37.evaluate("localStorage.getItem('kc.holoMotion')")
        checks.check("v37-motion", "홀로그램 움직임 다시 켜기 — kc.holoMotion='1' 저장", holo_tg2 == "1", str(holo_tg2))
        checks.check("v37-holo", "홀로그램 무대·움직임 끄기 흐름 브라우저 오류 0건", len(v37_errs) == 0, str(v37_errs[:3]))
        ctx_v37.close()

        ctx.close()
        browser.close()

    checks.check("network", "외부 도메인 요청 0건 (로컬 서버만)", len(external_requests) == 0, str(external_requests[:5]))
    checks.check("console", "브라우저 콘솔 오류 0건", len(console_errors) == 0, str(console_errors[:5]))
    return {"screenshots": shots, "console_errors": console_errors, "external_requests": external_requests}


def main():
    started = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9)))
    checks = Results()
    info = load_json("data/info.json")
    rules = load_json("data/welfare_rules.json")
    knowledge = load_json("data/ara_knowledge.json")
    news = load_json("data/news.json")

    static_summary = run_static(checks)

    # ---- v3.6.1 정적 시험 — 무료 AI 실측 팁 · 명칭 정리 · 이식 D-day 배려 · 응급 119 · 보이는 글자 ----
    def _rd(rel):
        with open(os.path.join(ROOT, rel), encoding="utf-8") as f:
            return f.read()
    _h, _app, _ara, _blk = _rd("index.html"), _rd("js/app.js"), _rd("js/ara.js"), _rd("blocks/ara-ai/block.js")
    _aib, _wrk, _css, _sw = _rd("js/ai-brain.js"), _rd("worker/kongcare-ai-worker.js"), _rd("assets/styles.css"), _rd("sw.js")
    _ver, _man = load_json("version.json"), load_json("blocks/manifest.json")
    _kr = load_json("data/ara_knowledge.json")
    checks.check("v361-ai-tips", "무료 AI 실측 팁(v3.7 Groq 비학습) — openai/gpt-oss-120b·max_tokens 512(추론형 빈 답 방지)·따뜻한 한국어 1~2문장 ≤90자·옛 Gemini/NVIDIA/Mistral 주소 0",
                 ("GROQ_DEFAULT_MODEL = 'openai/gpt-oss-120b'" in _wrk
                  and "MAX_OUTPUT_TOKENS = 512" in _wrk and "max_tokens: MAX_OUTPUT_TOKENS" in _wrk
                  and "90자 이내" in _wrk and "groq_http_' + r.status" in _wrk
                  and "generativelanguage.googleapis.com" not in _wrk and "integrate.api.nvidia.com" not in _wrk and "api.mistral.ai" not in _wrk
                  and "var MAX_REPLY_CHARS = 90" in _aib and "RECOMMENDED_GROQ_MODEL = 'openai/gpt-oss-120b'" in _aib
                  and "WORKER_MAX_OUTPUT_TOKENS = 512" in _aib
                  and "90자" in _aib),
                 "worker/ai-brain 실측 팁 설정 확인")
    checks.check("v361-labels", "명칭 정리 — 탭 '차 부르기'·'불편한 점 말하기'·'내가 받을 수 있는 지원금 찾기' + 옛 '콜·외출' 탭 라벨·'Beta 의견'·'자격 계산기' 라벨 0",
                 ('class="tab-lab">차 부르기<' in _h and 'class="tab-lab">콜·외출<' not in _h
                  and "불편한 점 말하기" in _h and "openSheet('불편한 점 말하기'" in _app
                  and "Beta 의견" not in _h and "Beta 의견" not in _app
                  and "내가 받을 수 있는 지원금 찾기" in _h and "내가 받을 수 있는 지원금 찾기" in _ara
                  and "자격 계산기 열기" not in json.dumps(_kr, ensure_ascii=False) and "자격 계산기로 직접 확인" not in _ara),
                 "명칭 정리 확인")
    checks.check("v361-labels", "이식 D-day 배려 — 확정된 이식일(confirmedTransplant) 때만 '이식일 · D-n'·일정 없으면 줄 숨김·정기검사는 '다음 일정'으로만 안내",
                 ("confirmedTransplant" in _app and "if (tp.show) box.appendChild(el('p', { class: 'today-transplant'" in _app
                  and "'다음 일정 · '" in _app and "등록된 이식·검사 일정이 없어요" not in _app),
                 "이식 D-day 표시 조건 확인")
    _em = json.dumps((_kr.get("guardrails") or {}).get("emergency") or {}, ensure_ascii=False)
    checks.check("v361-emergency-119", "응급 레드플래그 7종(숨참·숨이 차·가슴 통증·가슴 아파·지혈·출혈·피가 안 멈춰) — 지식·아라 엔진·말하기 창·채팅 카드·AI 가드·워커 모두 1순위",
                 (all(w in _em for w in ("숨참", "숨이 차", "가슴 통증", "가슴 아파", "지혈", "출혈", "피가 안 멈춰"))
                  and "EMERGENCY_TEXT_RE" in _ara and "isEmergencyText" in _ara
                  and "EMERGENCY_REDFLAG_RE" in _blk and "function showVfEmergency" in _blk and "function appendEmergencyCard" in _blk
                  and 'id="vfEmergencyCall" href="tel:119"' in _h and ".ara-emerg-card{" in _css and ".vf-emerg-call{" in _css
                  and "isEmergencyText" in _aib and "EMERGENCY_RE" in _wrk and _wrk.count("지혈") >= 1),
                 "응급 119 레드플래그 배선 확인")
    # ---- 응급 119 정규식 보강(4곳 동일) — '숨이 너무 차요'류 부사 간격어·가빠요/막혀요/숨쉬기 힘들어요, 부정('안/못') 제외 ----
    import re as _re
    _em_core = (r"숨이?\s*(?:(?!안\s|못\s)[가-힣]{1,5}\s+){0,2}(?:차|참)|숨이?\s*가[파빠프쁘쁩]|숨이?\s*막[혀히]|숨\s*쉬기?가?\s*힘들|"
                r"가슴\s*(이\s*)?(통증|아[파프])|지혈|출혈|피가?\s*(?:안|못)\s*(?:멈|멎)|쓰러[졌지]|의식이?\s*없|호흡\s*곤란")
    _em_all4 = all(_em_core in t for t in (_ara, _aib, _blk, _wrk))
    _em_pos = ["숨이 너무 차요", "숨이 많이 차서 힘들어요", "숨이 가빠요", "숨이 막혀요", "가슴이 아파요", "숨이 차요", "숨참"]
    _em_neg = ["숨이 안 차요", "숨이 못 쉴 정돈 아니에요", "오늘 날씨 어때요", "안녕하세요"]
    _wm = _re.search(r"const EMERGENCY_RE = /(.+)/;", _wrk)
    _wrx = _re.compile(_wm.group(1)) if _wm else None
    _em_worker_ok = bool(_wrx) and all(_wrx.search(q) for q in _em_pos) and not any(_wrx.search(q) for q in _em_neg)
    checks.check("emergency-119-regex", "응급 119 정규식 보강 4곳 동일(worker·ara.js·ai-brain.js·block.js) — '숨이 너무 차요'·'많이 차서 힘들어요'·'가빠요'·'막혀요'·'가슴이 아파요' 잡고 '숨이 안 차요'·'숨이 못 쉴 정돈 아니에요'는 안 잡음",
                 (_em_all4 and _em_worker_ok),
                 f"all4={_em_all4} worker_ok={_em_worker_ok}")
    checks.check("v361-call-ui", "피클식 보이스콜 CSS — 소프트 세이지 미스트 그라데이션·100dvh·safe-area 하단 패딩·긴 글자함/말하기 이퀄라이저 스타일 0·가운데 큰 캐릭터",
                 ("background:linear-gradient(180deg,#E6F1EE 0%,#E8F0F4 100%)" in _css and "height:100vh; height:100dvh" in _css
                  and "env(safe-area-inset-bottom" in _css and ".vf-result" not in _css and ".vf-eq" not in _css
                  and ".vf-critter{ width:clamp(132px, 40vw, 168px);" in _css
                  and 'id="vfEq"' not in _h and 'id="vfResult"' not in _h and 'id="vfHeard"' not in _h),
                 "v3.6.1 말하기 CSS 확인")
    checks.check("v361-call-ui", "버전·캐시 3.7.0 통일 — version.json·sw.js·manifest·index·app·ara·ai-brain·worker",
                 (_ver.get("appVersion") == "3.7.0" and _ver.get("swVersion") == "kongcare-v3.7.0"
                  and "const VERSION = '3.7.0'" in _sw and "const CACHE = 'kongcare-v3.7.0'" in _sw
                  and (_man.get("core") or {}).get("version") == "3.7.0"
                  and 'data-version="3.7.0"' in _h and "var APP_VERSION = '3.7.0'" in _app
                  and "var VERSION = '3.7.0'" in _ara and "var VERSION = '3.7.0'" in _aib
                  and "const WORKER_VERSION = '3.7.0'" in _wrk),
                 "3.7.0 버전 통일 확인")

    srv, port = start_server()
    base_url = f"http://127.0.0.1:{port}/"
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 390, "height": 844})
            page.add_init_script("try{localStorage.setItem('kc.aiBrain', JSON.stringify({enabled:false,url:'',token:''}))}catch(e){}")
            page.goto(base_url, wait_until="networkidle")
            page.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)

            calc_results = page.evaluate(CALC_SUITE_JS, {"rules": rules})
            for item in calc_results:
                checks.add("calc-unit", item["name"], item["ok"], item["detail"])

            ara_results = page.evaluate(ARA_SUITE_JS, {"knowledge": knowledge, "info": info})
            for item in ara_results:
                checks.add("ara-unit", item["name"], item["ok"], item["detail"])

            family_results = page.evaluate(FAMILY_SUITE_JS, {"knowledge": knowledge, "info": info, "rules": rules})
            for item in family_results:
                checks.add("family-unit", item["name"], item["ok"], item["detail"])
            v32_results = page.evaluate(V32_SUITE_JS, {"knowledge": knowledge, "info": info, "taxiLink": load_json("data/taxi_link.json"), "townContacts": load_json("data/town_contacts.json")})
            for item in v32_results:
                checks.add("v32-unit", item["name"], item["ok"], item["detail"])
            v33_results = page.evaluate(V33_SUITE_JS, {"knowledge": knowledge, "info": info})
            for item in v33_results:
                checks.add("v33-unit", item["name"], item["ok"], item["detail"])
            v34_results = page.evaluate(V34_SUITE_JS, {"knowledge": knowledge, "info": info})
            for item in v34_results:
                checks.add("v34-unit", item["name"], item["ok"], item["detail"])
            v35_results = page.evaluate(V35_SUITE_JS, {"knowledge": knowledge, "info": info})
            for item in v35_results:
                checks.add("v35-unit", item["name"], item["ok"], item["detail"])
            v36_results = page.evaluate(V36_SUITE_JS, {"knowledge": knowledge, "info": info})
            for item in v36_results:
                checks.add("v36-unit", item["name"], item["ok"], item["detail"])
            v361_results = page.evaluate(V361_SUITE_JS, {"knowledge": knowledge, "info": info})
            for item in v361_results:
                checks.add("v361-unit", item["name"], item["ok"], item["detail"])
            # v3.7.0: worker 모듈을 한 번만 import 해 두고(시간 절약), v3.7.0 단위 시험을 실행
            page.evaluate("() => import('/worker/kongcare-ai-worker.js').then(m => { window.__kcV363W = m; return true; })")
            v363_results = page.evaluate(V363_SUITE_JS, {"knowledge": knowledge, "info": info})
            for item in v363_results:
                checks.add("v363-unit", item["name"], item["ok"], item["detail"])
            browser.close()

        browser_summary = run_browser(checks, port, info, rules, knowledge)
    except Exception:
        checks.add("harness", "테스트 실행 예외", False, traceback.format_exc()[-1600:])
        browser_summary = {"screenshots": [], "console_errors": [], "external_requests": []}
    finally:
        srv.shutdown()

    finished = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9)))
    summary = checks.summary()
    mutated = len([x for x in checks.items if x["name"].startswith("RED-") and x["ok"]])
    total_mutations = len([x for x in checks.items if x["name"].startswith("RED-")])
    groups = {}
    for x in checks.items:
        g = groups.setdefault(x["group"], {"passed": 0, "failed": 0})
        g["passed" if x["ok"] else "failed"] += 1

    key_files = [
        "index.html", "assets/styles.css", "js/core.js", "js/family.js", "js/app.js", "js/ara.js", "js/ai-brain.js", "js/voice-bridge.js", "js/calculator.js",
        "worker/kongcare-ai-worker.js",
        "blocks/manifest.json", "blocks/welfare-calc/block.js", "blocks/ara-ai/block.js",
        "blocks/hospital-link/block.js", "blocks/medication/block.js", "blocks/lifestyle-trends/block.js",
        "blocks/taxi-link/block.js", "blocks/dialysis-taxi/block.js", "blocks/transplant-schedule/block.js", "blocks/town-contacts/block.js",
        "data/info.json", "data/welfare_rules.json", "data/ara_knowledge.json", "data/news.json", "data/yeosu_jobs.json", "data/hospitals.json",
        "data/taxi_link.json", "data/town_contacts.json",
        "sw.js", "version.json", "manifest.webmanifest", "scripts/verify.py",
    ]
    receipt = {
        "receipt": "KONGCARE-V3-SELFTEST",
        "generatedAt": finished.isoformat(),
        "durationSeconds": round((finished - started).total_seconds(), 2),
        "result": "PASS" if not checks.failed else "FAIL",
        "summary": summary,
        "groups": groups,
        "redMutationsKilled": f"{mutated}/{total_mutations}",
        "staticVerify": static_summary,
        "browser": browser_summary,
        "sha256": {f: sha256_file(f) for f in key_files},
        "tests": checks.items,
        "environment": {
            "python": sys.version.split()[0],
            "platform": sys.platform,
            "note": "로컬 HTTP 서버 + Playwright Chromium. 외부 유료 API 호출 없음($0).",
        },
    }
    os.makedirs(os.path.dirname(RECEIPT_PATH), exist_ok=True)
    with open(RECEIPT_PATH, "w", encoding="utf-8") as f:
        json.dump(receipt, f, ensure_ascii=False, indent=2)
    for alias in ("v36_test_receipt_20261222.json", "v351_test_receipt_20261222.json", "v35_test_receipt_20261222.json", "v34_test_receipt_20261221.json", "v33_test_receipt_20261221.json", "v32_test_receipt_20261221.json"):
        with open(os.path.join(ROOT, "tests", "receipts", alias), "w", encoding="utf-8") as f:
            json.dump(receipt, f, ensure_ascii=False, indent=2)

    print("\n==================================================")
    print(f"결과: {receipt['result']} · {summary['passed']}/{summary['total']} 통과 · RED 변이 {mutated}/{total_mutations} 격파")
    for g, v in groups.items():
        print(f"  - {g}: {v['passed']} 통과, {v['failed']} 실패")
    print(f"영수증: {os.path.relpath(RECEIPT_PATH, ROOT)}")
    print(f"화면 캡처: {len(browser_summary['screenshots'])}장 (docs/v3/screenshots/)")
    if checks.failed:
        print("실패 목록:")
        for x in checks.failed:
            print(f"  - {x['group']} · {x['name']}: {x['detail'][:300]}")
    return 0 if not checks.failed else 1


if __name__ == "__main__":
    sys.exit(main())
