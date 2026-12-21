#!/usr/bin/env python3
"""콩케어 v3.0 자체 시험 — 정적 검사 + 계산기 단위/RED 변이 + 아라 엔진 + UI E2E + 오프라인 PWA + XSS.

실행:
  python3 tests/test_v3.py

- 외부 유료 API 호출 없음($0). 로컬 HTTP 서버 + Playwright Chromium 만 사용합니다.
- 결과 영수증: tests/receipts/v3_test_receipt_20261221.json
- 화면 캡처: docs/v3/screenshots/*.png
"""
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

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RECEIPT_PATH = os.path.join(ROOT, "tests", "receipts", "v3_test_receipt_20261221.json")
SHOT_DIR = os.path.join(ROOT, "docs", "v3", "screenshots")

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

  T('스무 항목 모두 설명을 만들 수 있다', () => {
    const all = eng.items.map(x => x.id);
    eq(all.length, 20);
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
# UI E2E + PWA + XSS + 업데이트 + 스크린샷
# ---------------------------------------------------------------------------
def run_browser(checks, port, info, rules, knowledge):
    base_url = f"http://127.0.0.1:{port}/"
    os.makedirs(SHOT_DIR, exist_ok=True)
    os.makedirs(os.path.dirname(RECEIPT_PATH), exist_ok=True)
    console_errors = []
    external_requests = []
    shots = []

    def shot(page, name, full_page=False):
        try:
            page.evaluate("var t=document.getElementById('toast'); if(t) t.removeAttribute('data-show'); if(document.activeElement && document.activeElement.blur) document.activeElement.blur();")
            page.wait_for_timeout(280)
        except Exception:
            pass
        path = os.path.join(SHOT_DIR, name)
        page.screenshot(path=path, full_page=full_page)
        shots.append(os.path.relpath(path, ROOT))

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)

        # ---------- 1) 메인 페이지: 렌더·탭·접근성·검색 ----------
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, locale="ko-KR", device_scale_factor=2)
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
        checks.check("render", "공식 제목·슬로건·블록 엔진명(CareBlock) 적용", ("콩케어 플러스" in brand_text and "내 손안의 투석·복지 비서" in brand_text and "KongCare+" in doc_title and "콩케어 플러스" in man_name and "KongCare+" in man_name and "내 손안의 투석·복지 비서" in man_name and core_name == "CareBlock"), f"brand={brand_text!r} title={doc_title!r} manifest={man_name[:60]!r} core={core_name!r}")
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
        checks.check("render", "20개 항목 카드 렌더", counts["medical"] == 6 and counts["living"] == 5 and counts["transport"] == 4 and counts["care"] == 4 and counts["health"] == 1, str(counts))
        checks.check("render", "홈 핵심 카드 4개·자주 쓰는 전화 4개·소식", counts["highlights"] == 4 and counts["quick"] == 4 and counts["news"] >= 5, str(counts))
        checks.check("render", "확인 기준일 표시", "2026-12-13" in page.inner_text("#checkedStamp"), page.inner_text("#checkedStamp"))

        # 탭 이동 (7탭: 홈·의료비·생활비·교통·돌봄·병원·계산기)
        tab_results = {}
        for tab in ["medical", "living", "transport", "care", "hospital", "calc", "home"]:
            page.click(f"#tab-{tab}")
            tab_results[tab] = page.evaluate("(t) => document.querySelector('#page-'+t).getAttribute('data-active')==='1' && document.querySelector('#tab-'+t).getAttribute('aria-selected')==='true'", tab)
        checks.check("nav", "하단 7탭 이동 및 aria-selected", all(tab_results.values()), str(tab_results))
        block_info = page.evaluate("({blocks: KongCareCore.getBlocks().map(b => b.id + ':' + b.enabled), reg: KongCareCore.getBlocks().map(b => KongCareCore.isRegistered(b.id))})")
        checks.check("blocks", "블록 5개 등록·기본 켜짐", len(block_info["blocks"]) == 5 and all(x.endswith(":true") for x in block_info["blocks"]) and all(block_info["reg"]), str(block_info))

        # 글자 크기·고대비
        page.click("#fontBtn")
        f1 = page.evaluate("document.documentElement.getAttribute('data-font')")
        page.click("#fontBtn")
        f2 = page.evaluate("document.documentElement.getAttribute('data-font')")
        page.click("#fontBtn")
        f3 = page.evaluate("document.documentElement.getAttribute('data-font')")
        checks.check("a11y", "글자 크기 3단계 순환", (f1, f2, f3) == ("large", "xlarge", "normal"), f"{f1},{f2},{f3}")
        page.click("#contrastBtn")
        high = page.evaluate("document.documentElement.getAttribute('data-contrast')")
        page.click("#contrastBtn")
        normal = page.evaluate("document.documentElement.getAttribute('data-contrast')")
        checks.check("a11y", "고대비 모드 켜기/끄기", high == "high" and normal == "normal", f"{high},{normal}")

        # 검색
        page.fill("#q", "전기")
        page.wait_for_timeout(300)
        search_count = page.locator("#searchList .card").count()
        checks.check("search", "검색 '전기' 결과", page.locator("#searchResults").is_visible() and search_count >= 1, f"count={search_count}")
        page.click("#qClear")
        checks.check("search", "검색어 지우면 홈 복귀", page.locator("#homeBody").is_visible() and not page.locator("#searchResults").is_visible())

        # 스크린샷: 홈(맨 위) → 의료비
        page.evaluate("window.scrollTo(0,0); if (document.activeElement && document.activeElement.blur) document.activeElement.blur();")
        page.wait_for_timeout(400)
        shot(page, "01-home.png")
        page.click("#tab-medical")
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
        page.click("#tab-living")
        card = page.locator("#page-living #item-electricity .card-top")
        card.dispatch_event("pointerdown", {"pointerId": 1, "isPrimary": True, "clientX": 120, "clientY": 300, "button": 0})
        page.wait_for_timeout(700)
        card.dispatch_event("pointerup", {"pointerId": 1, "isPrimary": True, "clientX": 120, "clientY": 300, "button": 0})
        page.wait_for_selector("#araBack[data-open='1']", timeout=3000)
        long_text = page.inner_text("#araLog")
        checks.check("ara-ui", "카드 길게 누르기 → 아라가 해당 제도 설명", "전기요금" in long_text and "16,000원" in long_text, long_text[:120])
        page.click("#araClose")

        # ARA 입력으로 질문 + 응급·의료 가드레일
        page.click("#araBtn")
        page.wait_for_selector("#araBack[data-open='1']")
        page.fill("#araInput", "에너지바우처 마감 언제야?")
        page.press("#araInput", "Enter")
        page.wait_for_timeout(200)
        t_deadline = page.inner_text("#araLog")
        checks.check("ara-ui", "아라 입력 질문 → 에너지바우처 D-day", "12월 31일" in t_deadline and "10일" in t_deadline)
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
        page.click("#tab-calc")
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
        checks.check("calc-ui", "모의계산·복지로·주민센터 고지", all(k in calc_disc for k in ["모의 계산", "복지로", "주민센터"]), calc_disc[:120])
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
        page.click("#tab-calc")
        page.fill("#calcIncome", "80")
        page.click("#calcRun")
        page.wait_for_selector("#calcResult:not([hidden])")
        page.click("#calcAskAra")
        page.wait_for_selector("#araBack[data-open='1']")
        checks.check("calc-ui", "결과 화면에서 아라 열기", page.locator("#araBack[data-open='1']").count() == 1)
        page.click("#araClose")

        # ---------- 3.5) 레고 블록: 관리·on/off ----------
        page.click("#tab-home")
        page.wait_for_timeout(150)
        page.click("[data-goto='app']")
        page.wait_for_timeout(250)
        rows = page.locator("#blockManager .block-row").count()
        checks.check("blocks", "블록 관리 목록 5개 표시", rows == 5, f"rows={rows}")
        page.evaluate("(()=>{const cb=document.querySelector('#block-toggle-welfare-calc'); cb.checked=false; cb.dispatchEvent(new Event('change',{bubbles:true}));})()")
        page.wait_for_timeout(150)
        calc_off = page.evaluate("document.body.getAttribute('data-block-welfare-calc')") == "off" and not page.locator("#tab-calc").is_visible()
        stored = page.evaluate("JSON.parse(localStorage.getItem('kc.blocks') || '{}')['welfare-calc']")
        checks.check("blocks", "복지 계산기 블록 끄기 → 탭 숨김·설정 저장", calc_off and stored is False, f"off={calc_off} stored={stored}")
        page.evaluate("(()=>{const cb=document.querySelector('#block-toggle-welfare-calc'); cb.checked=true; cb.dispatchEvent(new Event('change',{bubbles:true}));})()")
        page.wait_for_timeout(150)
        checks.check("blocks", "복지 계산기 블록 다시 켜기 → 탭 복귀", page.locator("#tab-calc").is_visible())
        page.evaluate("(()=>{const cb=document.querySelector('#block-toggle-ara-ai'); cb.checked=false; cb.dispatchEvent(new Event('change',{bubbles:true}));})()")
        page.wait_for_timeout(150)
        page.click("#tab-medical")
        page.wait_for_timeout(220)
        page.locator("#page-medical #item-yeosu-kidney .card-sum").click()
        page.wait_for_timeout(200)
        ara_blocked = page.get_attribute("#araBack", "data-open") != "1" and "AI 아라" in page.inner_text("#toast")
        checks.check("blocks", "AI 아라 블록 끄면 카드 클릭 차단 + 안내", ara_blocked and not page.locator("#araBtn").is_visible(), f"toast={page.inner_text('#toast')}")
        page.click("#tab-home"); page.wait_for_timeout(120)
        page.click("[data-goto='app']"); page.wait_for_timeout(180)
        page.evaluate("(()=>{const cb=document.querySelector('#block-toggle-ara-ai'); cb.checked=true; cb.dispatchEvent(new Event('change',{bubbles:true}));})()")
        page.wait_for_timeout(150)
        checks.check("blocks", "AI 아라 블록 다시 켜기", page.locator("#araBtn").is_visible())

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
        page.click(".feature-card[data-goto='hospital'][data-subtab='visit']")
        page.wait_for_timeout(280)
        checks.check("hospital", "홈에서 1탭으로 진료실 1장 열기", page.evaluate("document.querySelector('#page-hospital').getAttribute('data-active')==='1' && document.querySelector('#subpage-visit').getAttribute('data-active')==='1'"))
        page.click("#tab-home"); page.wait_for_timeout(150)
        page.click("[data-goto='app']"); page.wait_for_timeout(280)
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
        if page.get_attribute("#page-app", "data-active") != "1":
            page.click("#tab-home"); page.wait_for_timeout(120)
            page.click("[data-goto='app']"); page.wait_for_timeout(180)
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
        ctx_ns = browser.new_context(viewport={"width": 390, "height": 844}, locale="ko-KR", service_workers="block")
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
        p3.click("[data-goto='app']")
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
        ctx2 = browser.new_context(viewport={"width": 390, "height": 844}, locale="ko-KR")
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
            p5.click("#tab-living")
            p5.locator("#page-living #item-energy-voucher .card-sum").click()
            p5.wait_for_selector("#araBack[data-open='1']", timeout=3000)
            off_ara = p5.inner_text("#araLog")
            p5.click("#araClose")
            p5.click("#tab-calc")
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

        # ---------- 8) 스크린샷: 고대비·아주 큰 글씨·데스크톱 ----------
        p6 = ctx.new_page()
        p6.goto(base_url, wait_until="networkidle")
        p6.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        p6.click("#contrastBtn")
        p6.wait_for_timeout(250)
        shot(p6, "09-high-contrast.png")
        p6.click("#contrastBtn")
        p6.click("#fontBtn")
        p6.click("#fontBtn")
        p6.wait_for_timeout(300)
        shot(p6, "10-font-xlarge.png")
        p6.close()

        ctx3 = browser.new_context(viewport={"width": 1024, "height": 900}, locale="ko-KR")
        p7 = ctx3.new_page()
        p7.goto(base_url, wait_until="networkidle")
        p7.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)
        shot(p7, "11-desktop-home.png")
        p7.close()
        ctx3.close()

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

    srv, port = start_server()
    base_url = f"http://127.0.0.1:{port}/"
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 390, "height": 844})
            page.goto(base_url, wait_until="networkidle")
            page.wait_for_function("window.__KONGCARE_READY__ === true", timeout=15000)

            calc_results = page.evaluate(CALC_SUITE_JS, {"rules": rules})
            for item in calc_results:
                checks.add("calc-unit", item["name"], item["ok"], item["detail"])

            ara_results = page.evaluate(ARA_SUITE_JS, {"knowledge": knowledge, "info": info})
            for item in ara_results:
                checks.add("ara-unit", item["name"], item["ok"], item["detail"])
            browser.close()

        browser_summary = run_browser(checks, port, info, rules, knowledge)
    except Exception:
        checks.add("harness", "테스트 실행 예외", False, traceback.format_exc()[-500:])
        browser_summary = {"screenshots": [], "console_errors": [], "external_requests": []}
    finally:
        srv.shutdown()

    finished = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9)))
    summary = checks.summary()
    mutated = len([x for x in checks.items if x["group"] == "calc-unit" and x["name"].startswith("RED-") and x["ok"]])
    total_mutations = len([x for x in checks.items if x["group"] == "calc-unit" and x["name"].startswith("RED-")])
    groups = {}
    for x in checks.items:
        g = groups.setdefault(x["group"], {"passed": 0, "failed": 0})
        g["passed" if x["ok"] else "failed"] += 1

    key_files = [
        "index.html", "assets/styles.css", "js/core.js", "js/app.js", "js/ara.js", "js/calculator.js",
        "blocks/manifest.json", "blocks/welfare-calc/block.js", "blocks/ara-ai/block.js",
        "blocks/hospital-link/block.js", "blocks/medication/block.js", "blocks/lifestyle-trends/block.js",
        "data/info.json", "data/welfare_rules.json", "data/ara_knowledge.json", "data/news.json",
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
