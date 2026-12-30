#!/usr/bin/env python3
"""Lists the data files behind each offline download (scripts/app/offline.js) in
data/offline.json, and bundles the joyo and jinmeiyo stroke files into one, because
fetching 3,000 small files one by one takes minutes on a phone.

    python3 scripts/app/build-offline.py

Run it after adding data files to a tool. Pages, scripts and styles aren't listed:
offline.js finds those by reading the pages.
"""
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[2]


def files(*globs):
    return sorted("/" + str(p.relative_to(ROOT)) for g in globs for p in ROOT.glob(g) if p.is_file())


core = json.loads((ROOT / "data/kanji/index-core.json").read_text())
strokes = {}
for ch in core:
    f = ROOT / f"data/kanji/k/{ord(ch):05x}.json"
    if f.exists():
        strokes[f.stem] = json.loads(f.read_text())
bundle = ROOT / "data/kanji/strokes-core.json"
bundle.write_text(json.dumps(strokes, ensure_ascii=False, separators=(",", ":")))

lists = {
    "trainers": files("data/kanji/meta.json", "data/kanji/index-*.json", "data/kana/*.json", "data/nandoku/terms.json", "data/nandoku/fonts/*.woff2"),
    "games": files("data/crossword/index.json", "data/crossword/pictures.json", "data/wordle/*.json", "data/wordle/v2/*.json"),
    "guide": files("guide/chapters.json", "guide/audio/*", "images/guide/*"),
}
size = lambda paths: sum((ROOT / p[1:]).stat().st_size for p in paths)
out = {k: {"files": v, "bytes": size(v)} for k, v in lists.items()}
out["trainers"]["strokes"] = "/data/kanji/strokes-core.json"
out["trainers"]["bytes"] += bundle.stat().st_size
(ROOT / "data/offline.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n")
print({k: f'{len(v["files"])} files, {v["bytes"] / 1e6:.1f} MB' for k, v in out.items()}, len(strokes), "kanji")
