#!/usr/bin/env python3
"""콩케어 PWA 아이콘 생성기.

빈(bean) 두 개의 원을 겹쳐 '콩' 실루엣을 만들고, 기존 브랜드 색(#C83C3C)을 유지한다.
- any 용: 흰 배경 + 빨간 콩 (안전 여백 12%)
- maskable 용: 흰 배경 전체 + 콩을 60% 안전영역 안에 축소 (안드로이드 적응형 아이콘)
- apple-touch: 흰 배경(투명 없음) 180px
사용: python3 tools/make_icons.py
"""
from PIL import Image, ImageDraw
import os

RED = (200, 60, 60, 255)
WHITE = (255, 255, 255, 255)
SS = 4  # supersampling

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "icons")


def bean_layer(size, scale=1.0):
    """size 정사각형에 콩 실루엣(빨강)을 그린 RGBA 레이어."""
    s = size * SS
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # 콩 실루엣: 큰 원 + 작은 원 두 개를 겹침
    cx, cy = s / 2, s / 2
    r = s * 0.215 * scale  # 기본 반경
    # 위쪽 원(조금 왼쪽), 아래쪽 원(오른쪽) — 기존 아이콘과 같은 방향
    c1 = (cx - s * 0.075 * scale, cy - s * 0.070 * scale)
    c2 = (cx + s * 0.075 * scale, cy + s * 0.070 * scale)
    d.ellipse([c1[0] - r, c1[1] - r, c1[0] + r, c1[1] + r], fill=RED)
    d.ellipse([c2[0] - r, c2[1] - r, c2[0] + r, c2[1] + r], fill=RED)
    # 가운데 목을 살짝 채워 자연스러운 콩 모양
    d.ellipse([cx - r * 0.95, cy - r * 0.95, cx + r * 0.95, cy + r * 0.95], fill=RED)

    return img.resize((size, size), Image.LANCZOS)


def make(size, scale, transparent_bg=False):
    bg = Image.new("RGBA", (size, size), (255, 255, 255, 0) if transparent_bg else WHITE)
    bg.alpha_composite(bean_layer(size, scale))
    return bg


def main():
    os.makedirs(OUT, exist_ok=True)
    targets = [
        ("icon-192.png", 192, 1.0),
        ("icon-512.png", 512, 1.0),
        ("icon-maskable-512.png", 512, 0.78),  # 안전영역 안으로 축소
        ("apple-touch-icon-180.png", 180, 1.0),
        ("favicon-32.png", 32, 1.05),
    ]
    for name, size, scale in targets:
        img = make(size, scale)
        path = os.path.join(OUT, name)
        img.save(path, "PNG", optimize=True)
        print("wrote", path, img.size)

    # 기존 manifest.json 호환용 루트 사본 (main 배포본이 참조 중)
    root = os.path.dirname(OUT)
    for name in ("icon-192.png", "icon-512.png"):
        src = os.path.join(OUT, name)
        dst = os.path.join(root, name)
        Image.open(src).save(dst, "PNG", optimize=True)
        print("updated", dst)


if __name__ == "__main__":
    main()
