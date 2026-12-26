#!/usr/bin/env python3
"""Writes data/kana/strokes.json: the stroke order of every kana the trainer teaches,
from KanjiVG (https://kanjivg.tagaini.net, CC BY-SA 3.0).

    git clone --depth 1 https://github.com/KanjiVG/kanjivg
    python3 -I scripts/kana/build-strokes.py path/to/kanjivg
"""
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
SRC = pathlib.Path(sys.argv[1]) / "kanji"
out = {}
for code in range(0x3041, 0x30FD):
    f = SRC / f"{code:05x}.svg"
    if not f.exists():
        continue
    strokes = re.findall(r'<path id="kvg:[0-9a-f]+-s(\d+)"[^>]*? d="([^"]+)"', f.read_text(encoding="utf-8"))
    if strokes:
        out[chr(code)] = [d for _, d in sorted(strokes, key=lambda t: int(t[0]))]
(ROOT / "data/kana/strokes.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
print(len(out), "kana")
