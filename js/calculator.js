/* 콩케어 v3 — 복지 자격 자가계산 엔진 (기기 안에서만 계산(서버 전송 0))
 * - 외부 서버·API를 호출하지 않습니다. 입력값을 저장하지 않습니다.
 * - 기준표는 data/welfare_rules.json 에서 읽으며, 이 파일은 계산 규칙만 담습니다.
 * - 참고용 모의 계산입니다. 최종 판정은 복지로·주민센터 확인이 필요합니다.
 */
(function (root) {
  'use strict';

  var VERSION = '3.0.0';
  var BORDERLINE_TOLERANCE = 0.15;
  var STATUS_LABEL = {
    pass: '충족 가능성 높음',
    borderline: '경계 — 확인 필요',
    over: '초과',
    check: '추가 확인 필요',
    na: '해당 조건 아님'
  };
  var STATUS_ORDER = { pass: 0, borderline: 1, check: 2, over: 3, na: 4 };
  var PROGRAM_ORDER = ['basic', 'medical', 'housing', 'education', 'pension', 'yeosuKidney', 'rareDisease', 'emergency', 'energyVoucher'];

  function formatWon(n) {
    var num = Math.round(Number(n) || 0);
    try {
      return num.toLocaleString('ko-KR') + '원';
    } catch (e) {
      return String(num).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '원';
    }
  }

  function formatManwon(wonValue) {
    var man = Math.round((Number(wonValue) || 0) / 10000);
    return formatWon(man * 10000).replace('원', '만 원');
  }

  function toNumber(v) {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    if (v === null || v === undefined) return 0;
    var cleaned = String(v).replace(/[^0-9.-]/g, '');
    var n = Number(cleaned);
    return isFinite(n) ? n : 0;
  }

  function clampInt(n, min, max, fallback) {
    var v = Math.round(Number(n));
    if (!isFinite(v)) return fallback;
    return Math.max(min, Math.min(max, v));
  }

  function getYearRules(rules, year) {
    if (!rules || !rules.years) throw new Error('기준표를 불러오지 못했습니다.');
    var key = String(year || '');
    if (rules.years[key]) return rules.years[key];
    var keys = Object.keys(rules.years).sort();
    return rules.years[keys[keys.length - 1]];
  }

  function medianFor(yearRules, householdSize) {
    var size = clampInt(householdSize, 1, 8, 1);
    var list = yearRules.medianIncome;
    if (list[String(size)] !== undefined) return Number(list[String(size)]);
    return Number(list[String(8)]);
  }

  function thresholdFor(yearRules, program, householdSize) {
    var size = clampInt(householdSize, 1, 8, 1);
    var median = medianFor(yearRules, size);
    if (program.thresholdKey && yearRules.thresholds && yearRules.thresholds[program.thresholdKey]) {
      var arr = yearRules.thresholds[program.thresholdKey];
      var idx = (program.id === 'basic' || program.id === 'medical' || program.id === 'housing' || program.id === 'education') ? size - 1 : -1;
      if (idx >= 0 && arr[idx] !== undefined) return Number(arr[idx]);
    }
    var rate = Number(program.rateOfMedian);
    if (!isFinite(rate)) return null;
    if (program.kind === 'pension') return null;
    return Math.round(median * rate);
  }

  function normalizeInput(raw, rules) {
    var src = raw || {};
    var years = (rules && rules.years) ? Object.keys(rules.years).sort() : ['2026'];
    var year = src.year ? String(src.year) : (years.indexOf('2026') >= 0 ? '2026' : years[0]);
    if (rules && rules.years && !rules.years[year]) year = years[years.length - 1];
    var severity = ['severe', 'mild', 'none'].indexOf(src.severity) >= 0 ? src.severity : 'none';
    var onBasic = ['yes', 'no', 'unknown'].indexOf(src.onBasicLivelihood) >= 0 ? src.onBasicLivelihood : 'unknown';
    var region = src.region && (rules && rules.regions || []).some(function (r) { return r.id === src.region; }) ? src.region : (rules && rules.regionDefault) || 'other';
    return {
      year: year,
      householdSize: clampInt(src.householdSize, 1, 8, 1),
      region: region,
      monthlyIncome: Math.max(0, Math.round(toNumber(src.monthlyIncome))),
      housingValue: Math.max(0, Math.round(toNumber(src.housingValue))),
      otherAssets: Math.max(0, Math.round(toNumber(src.otherAssets))),
      financialAssets: Math.max(0, Math.round(toNumber(src.financialAssets))),
      debt: Math.max(0, Math.round(toNumber(src.debt))),
      severity: severity,
      hasSpouse: !!src.hasSpouse,
      incomeIsEarned: !!src.incomeIsEarned,
      onBasicLivelihood: onBasic
    };
  }

  /* 기초생활보장 소득인정액 (간이)
   * 소득인정액 = 소득평가액 + 재산의 소득환산액
   * - 입력한 월 소득은 소득평가액으로 봅니다(근로소득공제 등은 반영하지 않는 보수적 계산).
   * - 주거용 재산은 지역별 주거용재산 한도액까지만 주거용 환산율(월 1.04%)을 적용하고,
   *   한도 초과분은 일반재산(월 4.17%)으로 옮깁니다.
   * - 기본재산액은 주거용 → 일반 → 금융 순서로 공제하고, 부채도 같은 순서로 차감합니다.
   * - 금융재산은 월 6.26%를 적용합니다(장애인연금의 2,000만 원 공제와 다릅니다).
   */
  function basicBreakdown(input, yearRules) {
    var region = input.region || 'other';
    var b = yearRules.basic;
    var baseAsset = Number(b.baseAsset[region]);
    var housingLimit = Number(b.housingLimit[region]);
    var rates = b.monthlyRates;

    var housingRaw = Math.max(0, input.housingValue);
    var housing = Math.min(housingRaw, housingLimit);
    var housingExcess = Math.max(0, housingRaw - housingLimit);
    var general = Math.max(0, input.otherAssets) + housingExcess;
    var financial = Math.max(0, input.financialAssets);

    var debt = Math.max(0, input.debt);
    var d1 = Math.min(debt, housing); housing -= d1; debt -= d1;
    var d2 = Math.min(debt, general); general -= d2; debt -= d2;
    var d3 = Math.min(debt, financial); financial -= d3; debt -= d3;

    var baseRem = baseAsset;
    var b1 = Math.min(baseRem, housing); var housingTaxable = housing - b1; baseRem -= b1;
    var b2 = Math.min(baseRem, general); var generalTaxable = general - b2; baseRem -= b2;
    var b3 = Math.min(baseRem, financial); var financialTaxable = financial - b3; baseRem -= b3;

    var housingIncome = Math.round(housingTaxable * rates.housing);
    var generalIncome = Math.round(generalTaxable * rates.general);
    var financialIncome = Math.round(financialTaxable * rates.financial);
    var propertyIncome = housingIncome + generalIncome + financialIncome;
    var incomeEval = Math.max(0, input.monthlyIncome);
    var recognized = incomeEval + propertyIncome;

    return {
      region: region,
      baseAsset: baseAsset,
      housingLimit: housingLimit,
      housingExcess: housingExcess,
      housingBeforeDebt: Math.min(housingRaw, housingLimit),
      housingAfterDebt: housing + d1,
      generalAfterDebt: general + d2,
      financialAfterDebt: financial + d3,
      housingTaxable: housingTaxable,
      generalTaxable: generalTaxable,
      financialTaxable: financialTaxable,
      housingIncome: housingIncome,
      generalIncome: generalIncome,
      financialIncome: financialIncome,
      propertyIncome: propertyIncome,
      incomeEval: incomeEval,
      recognized: recognized
    };
  }

  /* 장애인연금 소득인정액 (간이)
   * - 월 소득평가액: 근로소득이면 (소득 - 95만 원) × 70%, 그 외에는 입력 소득 그대로
   * - 재산의 소득환산액: [{(일반재산 - 기본재산액) + (금융재산 - 2,000만 원)} - 부채] × 연 4% ÷ 12
   * - 항목별 공제 후 음수는 0으로 처리하고, 남는 공제액을 다른 재산에서 빼지 않습니다.
   */
  function pensionRegionClass(region) {
    if (region === 'seoul' || region === 'metro') return 'metro';
    if (region === 'rural') return 'rural';
    return 'small';
  }

  function pensionBreakdown(input, yearRules) {
    var p = yearRules.pension;
    var regionClass = pensionRegionClass(input.region);
    var baseAsset = Number(p.baseAsset[regionClass]);
    var generalNet = Math.max(0, Math.max(0, input.housingValue) + Math.max(0, input.otherAssets) - baseAsset);
    var financialNet = Math.max(0, Math.max(0, input.financialAssets) - Number(p.financialDeduction));
    var debt = Math.max(0, input.debt);
    var afterDebt = Math.max(0, generalNet + financialNet - debt);
    var propertyIncome = Math.round(afterDebt * Number(p.annualRate) / 12);

    var incomeEval = Math.max(0, input.monthlyIncome);
    if (input.incomeIsEarned) {
      incomeEval = Math.max(0, incomeEval - Number(p.earnedDeduction)) * (1 - Number(p.earnedRate));
    }
    incomeEval = Math.round(incomeEval);
    var recognized = incomeEval + propertyIncome;
    var limit = input.hasSpouse ? Number(p.limits.couple) : Number(p.limits.single);

    return {
      regionClass: regionClass,
      baseAsset: baseAsset,
      generalNet: generalNet,
      financialNet: financialNet,
      afterDebt: afterDebt,
      propertyIncome: propertyIncome,
      incomeEval: incomeEval,
      recognized: recognized,
      limit: limit,
      maxMonthly: Number(p.maxMonthly),
      baseGrant: Number(p.baseGrant)
    };
  }

  function emergencyRegionClass(region) {
    if (region === 'seoul' || region === 'metro') return 'metro';
    return 'small';
  }

  function emergencyBreakdown(input, yearRules, householdSize) {
    var e = yearRules.emergency;
    var regionClass = emergencyRegionClass(input.region);
    var size = clampInt(householdSize, 1, 8, 1);
    var incomeLimit = Math.round(medianFor(yearRules, size) * 0.75);
    var assetLimit = Number(e.assetLimit[regionClass]);
    var housingDeduction = Number(e.housingDeduction[regionClass]);
    var housingCounted = Math.max(0, Math.max(0, input.housingValue) - housingDeduction);
    var assetTotal = Math.max(0, housingCounted + Math.max(0, input.otherAssets) + Math.max(0, input.financialAssets) - Math.max(0, input.debt));
    var key = String(Math.min(size, 6));
    var financialLimit = Number(e.financialLimit[key]) + (size > 6 ? (size - 6) * Number(e.financialStep7Plus) : 0);
    return {
      regionClass: regionClass,
      incomeLimit: incomeLimit,
      income: Math.max(0, input.monthlyIncome),
      assetLimit: assetLimit,
      housingDeduction: housingDeduction,
      assetTotal: assetTotal,
      financialLimit: financialLimit,
      financialAssets: Math.max(0, input.financialAssets)
    };
  }

  function classify(recognized, limit, tolerance) {
    var tol = (tolerance === undefined) ? BORDERLINE_TOLERANCE : tolerance;
    var rec = Number(recognized) || 0;
    var lim = Number(limit) || 0;
    var within = rec <= lim;
    var status;
    if (within) status = 'pass';
    else if (lim > 0 && rec <= lim * (1 + tol)) status = 'borderline';
    else if (lim === 0 && rec === 0) status = 'pass';
    else status = 'over';
    return {
      status: status,
      withinLimit: within,
      limit: lim,
      recognized: rec,
      gap: lim - rec,
      ratio: lim > 0 ? rec / lim : (rec === 0 ? 0 : 99)
    };
  }

  function worstStatus(statuses) {
    var worst = 'pass';
    statuses.forEach(function (s) {
      if (STATUS_ORDER[s] > STATUS_ORDER[worst]) worst = s;
    });
    return worst;
  }

  function pctText(ratio) {
    return Math.round(ratio * 100) + '%';
  }

  function gapReason(limit, recognized, label, extra) {
    var gap = limit - recognized;
    if (gap >= 0) {
      var tail = '';
      if (recognized >= limit * 0.9) tail = ' 다만 기준에 가까워서 소득·재산이 조금만 늘어도 경계가 될 수 있어요.';
      return label + ' ' + formatWon(limit) + ' 이하예요. 현재 ' + formatWon(recognized) + '으로 ' + formatWon(gap) + ' 여유가 있어요.' + tail + (extra || '');
    }
    var over = -gap;
    if (recognized <= limit * (1 + BORDERLINE_TOLERANCE)) {
      return label + ' ' + formatWon(limit) + '을 ' + formatWon(over) + ' 넘었어요(기준의 ' + pctText(recognized / limit) + '). 근로소득공제·가구특성 지출 등이 반영되면 달라질 수 있으니 경계로 봐 주세요.' + (extra || '');
    }
    return label + ' ' + formatWon(limit) + '을 ' + formatWon(over) + ' 넘었어요(기준의 ' + pctText(recognized / limit) + ').' + (extra || '');
  }

  function evaluate(rawInput, rules) {
    if (!rules || !rules.years || !rules.programs) throw new Error('복지 기준표(welfare_rules.json)를 불러오지 못했습니다.');
    var input = normalizeInput(rawInput, rules);
    var yearRules = getYearRules(rules, input.year);
    var size = input.householdSize;
    var median = medianFor(yearRules, size);
    var basic = basicBreakdown(input, yearRules);
    var pension = pensionBreakdown(input, yearRules);
    var emergency = emergencyBreakdown(input, yearRules, size);
    var confirmed = yearRules.confirmedPrograms || [];
    var programMeta = {};
    rules.programs.forEach(function (p) { programMeta[p.id] = p; });

    function meta(id) { return programMeta[id] || { id: id, title: id, cardTitle: id, summary: '', nextSteps: [] }; }
    function baseResult(id, status) {
      var p = meta(id);
      return {
        programId: id,
        title: p.title,
        cardTitle: p.cardTitle || p.title,
        group: p.group || '',
        summary: p.summary || '',
        status: status,
        statusLabel: STATUS_LABEL[status] || status,
        nextSteps: (p.nextSteps || []).slice(),
        source: p.source || '',
        sourceUrl: p.sourceUrl || '',
        provisional: confirmed.indexOf(id) < 0,
        limit: null,
        recognized: null,
        gap: null,
        withinLimit: null,
        reasons: [],
        note: '',
        estimate: ''
      };
    }

    var results = [];

    // 1) 기초생활보장 4대 급여
    ['basic', 'medical', 'housing', 'education'].forEach(function (id) {
      var p = meta(id);
      var limit = thresholdFor(yearRules, p, size);
      var c = classify(basic.recognized, limit);
      var r = baseResult(id, c.status);
      r.limit = limit;
      r.recognized = basic.recognized;
      r.gap = c.gap;
      r.withinLimit = c.withinLimit;
      r.ratio = c.ratio;
      r.basisLabel = '기초생활 소득인정액';
      r.reasons = [gapReason(limit, basic.recognized, '기준(' + p.cardTitle + '·중위소득 ' + Math.round(p.rateOfMedian * 100) + '%)')];
      if (id === 'basic' && c.withinLimit) {
        r.estimate = '예상 생계급여: 월 약 ' + formatWon(Math.max(0, limit - basic.recognized)) + ' (선정기준 − 소득인정액, 모의 계산)';
      }
      results.push(r);
    });

    // 2) 장애인연금
    (function () {
      var p = meta('pension');
      if (input.severity !== 'severe') {
        var r0 = baseResult('pension', 'na');
        r0.note = '만 18세 이상 · 장애 정도가 심한(중증) 장애인이 대상이에요.';
        r0.reasons = ['장애 정도가 심한(중증) 장애인이 아니면 장애인연금 대상이 아니에요.'];
        r0.limit = pension.limit;
        r0.recognized = pension.recognized;
        results.push(r0);
        return;
      }
      var c = classify(pension.recognized, pension.limit);
      var r = baseResult('pension', c.status);
      r.limit = pension.limit;
      r.recognized = pension.recognized;
      r.gap = c.gap;
      r.withinLimit = c.withinLimit;
      r.ratio = c.ratio;
      r.basisLabel = '장애인연금 소득인정액(본인+배우자)';
      r.reasons = [gapReason(pension.limit, pension.recognized, (input.hasSpouse ? '부부가구 선정기준액' : '단독가구 선정기준액'))];
      r.note = yearRules.pension.note + (input.incomeIsEarned ? ' 근로소득 공제(95만 원·30%)를 반영했어요.' : '');
      if (c.withinLimit) {
        r.estimate = '장애인연금 월 최대 ' + formatWon(pension.maxMonthly) + ' (기초급여 ' + formatWon(pension.baseGrant) + ' + 부가급여, 실제 금액은 소득구간에 따라 달라요)';
      }
      results.push(r);
    })();

    // 3) 여수시 신장장애인 의료비 지원
    (function () {
      var p = meta('yeosuKidney');
      var limit = thresholdFor(yearRules, p, size);
      if (input.region !== 'other') {
        var r0 = baseResult('yeosuKidney', 'na');
        r0.limit = limit;
        r0.reasons = ['여수시에 주민등록을 둔 사람이 대상이에요. 다른 지역은 해당 지자체에 확인하세요.'];
        results.push(r0);
        return;
      }
      if (input.severity !== 'severe') {
        var r1 = baseResult('yeosuKidney', 'na');
        r1.limit = limit;
        r1.reasons = ['‘장애 정도가 심한’ 신장장애인만 대상이에요. 장애 정도가 다르면 주민센터에서 확인하세요.'];
        results.push(r1);
        return;
      }
      var c = classify(basic.recognized, limit);
      var r = baseResult('yeosuKidney', c.status);
      r.limit = limit;
      r.recognized = basic.recognized;
      r.gap = c.gap;
      r.withinLimit = c.withinLimit;
      r.ratio = c.ratio;
      r.basisLabel = '기초생활 소득인정액';
      r.reasons = [gapReason(limit, basic.recognized, '기준(중위소득 120%)')];
      r.note = '여수시 거주·장애 정도가 심한 신장장애인·중위소득 120% 이하 기준이에요. 진료받은 날의 다음 달 말일까지 서류를 내야 해요.';
      results.push(r);
    })();

    // 4) 희귀질환자 의료비 지원
    (function () {
      var p = meta('rareDisease');
      var limit = thresholdFor(yearRules, p, size);
      var c = classify(basic.recognized, limit);
      var r = baseResult('rareDisease', c.status);
      r.limit = limit;
      r.recognized = basic.recognized;
      r.gap = c.gap;
      r.withinLimit = c.withinLimit;
      r.ratio = c.ratio;
      r.basisLabel = '기초생활 소득인정액(환자가구)';
      r.reasons = [gapReason(limit, basic.recognized, '기준(환자가구 중위소득 140%)')];
      r.note = '희귀질환 산정특례 등록자가 대상이에요. 재산 기준은 보건소에서 별도로 확인해요.';
      results.push(r);
    })();

    // 5) 긴급복지
    (function () {
      var cIncome = classify(emergency.income, emergency.incomeLimit);
      var cAsset = classify(emergency.assetTotal, emergency.assetLimit);
      var cFinancial = classify(emergency.financialAssets, emergency.financialLimit);
      var status = worstStatus([cIncome.status, cAsset.status, cFinancial.status]);
      var r = baseResult('emergency', status);
      r.withinLimit = cIncome.withinLimit && cAsset.withinLimit && cFinancial.withinLimit;
      r.limit = emergency.incomeLimit;
      r.recognized = emergency.income;
      r.gap = cIncome.gap;
      r.reasons = [
        '소득: 월 ' + formatWon(emergency.income) + ' / 기준 ' + formatWon(emergency.incomeLimit) + ' (중위소득 75%) — ' + (cIncome.withinLimit ? '기준 이하' : (cIncome.status === 'borderline' ? '기준을 조금 넘음' : '기준 초과')),
        '재산: ' + formatWon(emergency.assetTotal) + ' / 기준 ' + formatWon(emergency.assetLimit) + ' (주거용 재산 ' + formatWon(emergency.housingDeduction) + ' 공제) — ' + (cAsset.withinLimit ? '기준 이하' : (cAsset.status === 'borderline' ? '기준을 조금 넘음' : '기준 초과')),
        '금융재산: ' + formatWon(emergency.financialAssets) + ' / 기준 ' + formatWon(emergency.financialLimit) + ' — ' + (cFinancial.withinLimit ? '기준 이하' : (cFinancial.status === 'borderline' ? '기준을 조금 넘음' : '기준 초과'))
      ];
      r.note = '실직·중한 질병·화재 등 위기사유가 있어야 하고, 기초생활 수급자와는 중복 지원이 제한될 수 있어요. 확실하지 않아도 129로 먼저 상담하세요.';
      r.basisLabel = '월 소득·재산·금융재산 기준';
      results.push(r);
    })();

    // 6) 에너지바우처
    (function () {
      var p = meta('energyVoucher');
      var anyBasic = results.filter(function (x) {
        return ['basic', 'medical', 'housing', 'education'].indexOf(x.programId) >= 0 && x.withinLimit;
      }).map(function (x) { return x.cardTitle; });
      var status, reasons = [], note = '';
      if (input.severity === 'none') {
        status = 'check';
        reasons = ['등록 장애인 외에 노인·영유아·임산부·중증질환자·한부모·소년소녀가정·다자녀 세대원 중 하나가 있으면 대상이 될 수 있어요.'];
      } else if (input.onBasicLivelihood === 'yes') {
        status = 'pass';
        reasons = ['기초생활보장 급여 수급자이면서 장애인 세대원이 있어요. 소득·세대원 특성 기준을 충족해요.'];
      } else if (input.onBasicLivelihood === 'no') {
        if (anyBasic.length) {
          status = 'check';
          reasons = ['현재 수급자는 아니지만, 위 계산에서 ' + anyBasic.join('·') + ' 가능성이 있어요. 실제로 급여를 받게 되면 신청할 수 있어요.'];
        } else {
          status = 'over';
          reasons = ['기초생활보장 생계·의료·주거·교육급여 수급자가 아니면 에너지바우처 대상이 아니에요.'];
        }
      } else {
        status = 'check';
        if (anyBasic.length) {
          reasons = ['위 계산에서 ' + anyBasic.join('·') + ' 가능성이 있어요. 지금 기초생활 급여를 받고 있다면 장애인 세대원 조건으로 신청할 수 있어요.'];
        } else {
          reasons = ['기초생활보장 급여 수급 여부와 세대원 특성(장애인·노인 등)을 주민센터에서 확인하세요.'];
        }
      }
      var r = baseResult('energyVoucher', status);
      r.reasons = reasons;
      r.note = yearRules.energyVoucher.note + (yearRules.energyVoucher.deadline ? ' 2026년 신청 마감: ' + yearRules.energyVoucher.deadline + '.' : '');
      r.withinLimit = status === 'pass' ? true : null;
      results.push(r);
    })();

    // 정렬: 프로그램 순서 고정(meta order), 결과 요약 카운트
    var ordered = PROGRAM_ORDER.map(function (id) {
      return results.filter(function (r) { return r.programId === id; })[0];
    }).filter(Boolean);

    var counts = { pass: 0, borderline: 0, over: 0, check: 0, na: 0 };
    ordered.forEach(function (r) { counts[r.status] = (counts[r.status] || 0) + 1; });

    var provisionalCount = ordered.filter(function (r) { return r.provisional; }).length;

    return {
      year: input.year,
      yearLabel: yearRules.label,
      yearStatus: yearRules.status,
      yearStatusNote: yearRules.statusNote,
      input: input,
      median: median,
      // 화면 표시용으로만 쓰는 원본 입력 요약 (저장하지 않음)
      breakdown: { basic: basic, pension: pension, emergency: emergency },
      results: ordered,
      counts: counts,
      provisionalCount: provisionalCount,
      disclaimer: rules.disclaimer,
      localOnlyNotice: rules.localOnlyNotice
    };
  }

  root.KongCareCalc = {
    VERSION: VERSION,
    BORDERLINE_TOLERANCE: BORDERLINE_TOLERANCE,
    STATUS_LABEL: STATUS_LABEL,
    evaluate: evaluate,
    normalizeInput: normalizeInput,
    basicBreakdown: basicBreakdown,
    pensionBreakdown: pensionBreakdown,
    emergencyBreakdown: emergencyBreakdown,
    thresholdFor: thresholdFor,
    medianFor: medianFor,
    getYearRules: getYearRules,
    classify: classify,
    formatWon: formatWon,
    formatManwon: formatManwon
  };
})(typeof window !== 'undefined' ? window : globalThis);
