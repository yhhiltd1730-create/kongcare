/* 119 응급 가드 회귀 시험 — 4곳(ai-brain · ara · ara-ai block · worker)의 정규식이 같고, 위험 표현을 모두 잡고, 일상 표현은 안 잡는다.
 * 실행: node tests/emergency_guard_test.js   (외부 패키지 0 · 네트워크 0) */
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const FILES = [
  ['js/ai-brain.js', /EMERGENCY_RE\s*=\s*\/(.+)\/;/],
  ['js/ara.js', /EMERGENCY_TEXT_RE\s*=\s*\/\((.+)\)\/;/],
  ['blocks/ara-ai/block.js', /EMERGENCY_REDFLAG_RE\s*=\s*\/\((.+)\)\/;/],
  ['worker/kongcare-ai-worker.js', /EMERGENCY_RE\s*=\s*\/(.+)\/;/],
];
const POS = [
  '가슴 통증이 있어요', '가슴이 아파요', '가슴통증', '가슴이 답답하고 아파', '가슴이 조여요', '가슴이 쥐어짜는 것 같아',
  '숨이 안 쉬어져요', '숨을 못 쉬겠어', '숨쉬기 힘들어', '숨이 너무 차요', '숨이 가빠요', '숨이 막혀',
  '피가 안 멈춰요', '피가 계속 나요', '피를 토했어', '혈변이 나와요', '피가 멎지 않아', '투석 바늘 자리에서 피가 나요',
  '동정맥루에서 피가 나요', '의식이 없어요', '의식을 잃었어', '쓰러졌어요', '쓰러질 것 같아', '기절했어', '실신했어요',
  '경련을 해요', '발작이 났어요', '팔이 마비된 것 같아', '말이 어눌해', '얼굴이 한쪽으로 처졌어(한쪽 얼굴)', '한쪽 팔이 안 움직여',
  '심장이 멈춘 것 같아', '심장이 너무 아파', '호흡이 힘들어', '호흡이 안돼', '목에 뭐가 걸렸어', '음식이 기도에 걸렸어',
  '토혈했어요', '각혈을 해요', '약을 너무 많이 먹었어', '출혈이 심해요', '지혈이 안 돼요', '호흡곤란이에요',
];
const NEG = [
  '오늘 날씨 어때', '병원 어디야', '숨이 안 차요', '숨이 안 차서 좋아요', '피자 먹고 싶어', '피곤해요', '피부가 가려워요',
  '피가 나는 영화 봤어', '투석 일정 알려줘', '가슴 사이즈 아니고 가방 사이즈', '약 먹는 시간 알려줘', '복지 계산해줘',
];
let fail = 0;
const sources = [];
for (const [rel, rx] of FILES) {
  const text = fs.readFileSync(path.join(root, rel), 'utf8');
  const m = text.match(rx);
  if (!m) { console.log('FAIL no regex found in ' + rel); fail++; continue; }
  sources.push([rel, m[1]]);
}
if (sources.length) {
  const base = sources[0][1];
  for (const [rel, src] of sources) {
    if (src !== base) { console.log('FAIL regex differs in ' + rel); fail++; }
  }
  const RE = new RegExp(base);
  for (const p of POS) if (!RE.test(p)) { console.log('FAIL missed: ' + p); fail++; }
  for (const n of NEG) if (RE.test(n)) { console.log('FAIL false positive: ' + n); fail++; }
  console.log('checked ' + POS.length + ' positives, ' + NEG.length + ' negatives, ' + sources.length + ' files');
}
console.log(fail ? 'FAILED ' + fail : 'OK');
process.exit(fail ? 1 : 0);
