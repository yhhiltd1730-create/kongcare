# -*- coding: utf-8 -*-
"""One-shot: 4곳의 응급 정규식에 누락 표현을 같은 문자열로 덧붙인다(멱등). 실행: python tools/patch_emergency_re.py"""
import io
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FILES = ["js/ai-brain.js", "js/ara.js", "blocks/ara-ai/block.js", "worker/kongcare-ai-worker.js"]
OLD = r"호흡\s*곤란"
EXTRA = (
    r"|가슴\s*(?:이|을|께|쪽이)?\s*(?:답답|조[여이]|쥐어|짓눌|찢어|옥죄)"
    r"|숨\s*(?:을|이)?\s*(?:안|못)\s*쉬"
    r"|숨\s*쉬(?:기|는\s*게)?\s*(?:가\s*)?(?:힘|어렵|곤란)"
    r"|호흡\s*(?:이|을|가)?\s*(?:힘들|안\s*돼|못|멈)"
    r"|피(?:가|를)\s*(?:계속\s*|많이\s*|자꾸\s*)?(?:나[요오와]|난다|나고|흘러|흘려|토했|토해|쏟)"
    r"|피가?\s*(?:멈추|멎)지\s*(?:를\s*)?않"
    r"|혈변|토혈|각혈|하혈"
    r"|의식(?:이|을)?\s*(?:잃|불명|희미|흐려)|기절|실신"
    r"|쓰러(?:질|진|져)"
    r"|경련|발작|마비|말이?\s*어눌|한쪽\s*(?:팔|다리|얼굴)"
    r"|심장\s*(?:이|을)?\s*(?:너무\s*|많이\s*)?(?:멈|멎|아[파프]|찢|조여)"
    r"|(?:기도|목)(?:에|이)\s*(?:뭐가\s*|음식이?\s*)?(?:걸[려렸]|막혀|막혔)"
    r"|약을?\s*(?:너무\s*)?(?:많이|한꺼번에)\s*(?:먹|삼켰)"
)
MARK = r"혈변|토혈|각혈|하혈"
for rel in FILES:
    p = os.path.join(ROOT, rel)
    s = io.open(p, encoding="utf-8", newline="").read()
    if MARK in s:
        print("already", rel)
        continue
    n = s.count(OLD)
    if n != 1:
        sys.exit("unexpected count %d in %s" % (n, rel))
    io.open(p, "w", encoding="utf-8", newline="").write(s.replace(OLD, OLD + EXTRA, 1))
    print("patched", rel)
