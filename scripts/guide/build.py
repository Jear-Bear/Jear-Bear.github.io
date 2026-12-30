#!/usr/bin/env python3
"""build.py — builds Jared's Ultimate Japanese Guide.

Chapters are written as HTML fragments in guide/_chapters/NN-slug.html
(Jekyll doesn't publish folders that start with "_"). Each starts with a
META comment:

    <!--META {"title": "...", "ja": "...", "kanji": "始", "minutes": 8,
              "lede": "...", "stage": "Everyone"} -->

and may use these shorthands, expanded here:

    <yt id="VIDEO_ID">Title</yt>                 lazy YouTube embed (click to load)
    <shot name="file.png" ratio="16/9">What to capture</shot>
                                                screenshot placeholder; drop the real
                                                image at images/guide/file.png and it
                                                shows up on its own
    <photo name="file.jpg">What photo</photo>   same, for photos of you
    {{root}}                                    relative path to the site root
    {{link:migaku}}                             shared links (LINKS below)

Audio: when guide/audio/<slug>.mp3 and <slug>.words.json exist (made by
scripts/guide/audio.py), the chapter gets a "Listen" player, and the spoken
words are lined up with the page text into guide/<slug>/sync.json so the
words light up as they're read. The page is split into words the same way
guide.js does it (WordSplitter below and words() in guide.js must agree).

Run:  python3 scripts/guide/build.py
Writes guide/index.html and guide/<slug>/index.html.
"""

import difflib
import hashlib
import html
import json
import re
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "guide" / "_chapters"
OUT = ROOT / "guide"
TEMPLATE = ROOT / "tools" / "crossword" / "index.html"   # shared header/footer source (two levels deep)

GUIDE_TITLE = "Jared’s Ultimate Japanese Guide"
GUIDE_JA = "日本語ガイド"

# Shared links, in one place (no affiliate links)
LINKS = {
    "migaku": "https://migaku.com/",
    "italki": "https://www.italki.com/",
    "discord": "https://discord.gg/SqeuUd39sJ",
    "youtube": "https://youtube.com/@jareddesu",
    "kaishi": "https://ankiweb.net/shared/info/1196762551",
    "anki": "https://apps.ankiweb.net/",
    "ankiconnect": "https://ankiweb.net/shared/info/2055492159",
    "yomitan": "https://yomitan.wiki/",
    "jimaku": "https://jimaku.cc/",
    "asbplayer": "https://github.com/killergerbah/asbplayer",
    "gsm": "https://github.com/bpwhelan/GameSentenceMiner",
    "lapis": "https://github.com/donkuri/lapis",
    "donkuri": "https://donkuri.github.io/learn-japanese/",
    "lazyguide": "https://lazyguidejp.github.io/jp-lazy-guide/",
    "jpdb": "https://jpdb.io/",
    "immersionkit": "https://www.immersionkit.com/",
    "taekim": "https://guidetojapanese.org/learn/",
    "sakubi": "https://sakubi.neocities.org/",
    "ttsu": "https://reader.ttsu.app/",
    "nhkeasy": "https://www3.nhk.or.jp/news/easy/",
    "nhk": "https://www3.nhk.or.jp/news/",
    "tadoku": "https://tadoku.org/japanese/en/free-books-en/",
    "livingjapanese": "https://www.livingjapanese.com/",
    "kotu": "https://kotu.io/tests/ja/pitchAccent/perception/minimalPairs",
    "praat": "https://www.praat.org/",
    "toggl": "https://toggl.com/track/",
    "vpngate": "https://www.vpngate.net/en/",
    "tmw": "https://learnjapanese.moe/",
    "sevenstop": "https://www.youtube.com/@sevenstop7",
    "tiger": "https://www.youtube.com/@HypotheticalTiger",
    "furretar": "https://www.youtube.com/@Furretar",
    "mattvsjapan": "https://www.youtube.com/@mattvsjapan",
    "nihongonomori": "https://www.youtube.com/@nihongonomori2013",
}


def read_chapters():
    chapters = []
    for f in sorted(SRC.glob("[0-9][0-9]-*.html")):
        text = f.read_text(encoding="utf-8")
        m = re.match(r"\s*<!--META\s*(\{.*?\})\s*-->", text, re.S)
        if not m:
            raise SystemExit(f"{f.name}: missing META comment")
        meta = json.loads(m.group(1))
        meta["num"] = int(f.name[:2])
        meta["slug"] = f.stem[3:]
        meta["body"] = text[m.end():]
        chapters.append(meta)
    return chapters


KANJI_NUM = "〇一二三四五六七八九十"


def kanji_num(n):
    if n == 0:
        return "序"
    if n <= 10:
        return KANJI_NUM[n]
    return "十" + KANJI_NUM[n - 10]


def picture_size(path):
    """Width and height of a .webp, .png or .jpg, so the page doesn't jump as it loads."""
    b = path.read_bytes()
    le = lambda i, n: int.from_bytes(b[i:i + n], "little")
    be = lambda i, n: int.from_bytes(b[i:i + n], "big")
    if b[:4] == b"RIFF":
        if b[12:16] == b"VP8X":
            return le(24, 3) + 1, le(27, 3) + 1
        if b[12:16] == b"VP8L":
            return (le(21, 4) & 0x3FFF) + 1, (le(21, 4) >> 14 & 0x3FFF) + 1
        return le(26, 2) & 0x3FFF, le(28, 2) & 0x3FFF
    if b[:4] == b"\x89PNG":
        return be(16, 4), be(20, 4)
    i = 2
    while i < len(b):                       # JPEG: walk to the frame header
        if 0xC0 <= b[i + 1] <= 0xCF and b[i + 1] not in (0xC4, 0xC8, 0xCC):
            return be(i + 7, 2), be(i + 5, 2)
        i += 2 + be(i + 2, 2)
    raise ValueError(f"can't read the size of {path.name}")


MISSING = []   # pictures the chapters ask for that aren't in images/guide/ yet


def expand(body, root):
    def yt(m):
        vid, title = m.group(1), m.group(2).strip()
        t = html.escape(title, quote=True)
        return (
            f'<div class="g-yt" data-id="{vid}"><button type="button" class="g-yt-btn" aria-label="Play video: {t}">'
            f'<img src="https://i.ytimg.com/vi/{vid}/maxresdefault.jpg" alt="" loading="lazy" width="1280" height="720">'
            f'<span class="g-yt-play" aria-hidden="true"></span></button>'
            f'<p class="g-yt-cap"><span class="g-yt-tag">Video</span> {title}</p></div>'
        )

    # Pictures only show once the file is in images/guide/ (then rebuild)
    def pic(m):
        name, cap = m.group(1), m.group(2).strip()
        path = ROOT / "images" / "guide" / name
        if not path.exists():
            MISSING.append(name)
            return ""
        w, h = picture_size(path)
        alt = html.escape(re.sub(r"<small>.*?</small>|<[^>]+>", "", cap, flags=re.S).strip(), quote=True)
        img = f'<img src="{root}images/guide/{name}" alt="{alt}" width="{w}" height="{h}" loading="lazy">'
        if w >= 700:                        # small on a phone, so it opens larger (guide.js)
            img = f'<a class="g-shot-open" href="{root}images/guide/{name}">{img}</a>'
        return f'<figure class="g-shot">{img}<figcaption>{cap}</figcaption></figure>'

    body = re.sub(r'<yt id="([\w-]+)">(.*?)</yt>', yt, body, flags=re.S)
    body = re.sub(r'<shot name="([^"]+)">(.*?)</shot>', pic, body, flags=re.S)
    body = re.sub(r'<photo name="([^"]+)">(.*?)</photo>', pic, body, flags=re.S)
    body = re.sub(r"\{\{link:(\w+)\}\}", lambda m: LINKS[m.group(1)], body)
    body = body.replace("{{root}}", root)
    return body


# ------------------------------------------------------------------ audio sync
# Text inside these is never narrated (and guide.js rewrites some of it)
SKIP_TAGS = {"script", "style", "svg", "figure", "button", "template"}
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}
SPLIT = re.compile(r"[\s\u2013\u2014/\-]+")


def norm(w):
    w = w.lower().replace("\u2019", "'").replace("\u2018", "'")
    return "".join(ch for ch in w if ch.isalnum())


class WordSplitter(HTMLParser):
    """Page words in reading order, skipping widgets, videos and figures."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack, self.skip, self.words = [], 0, []

    def handle_starttag(self, tag, attrs):
        if tag in VOID:
            return
        a = dict(attrs)
        sk = tag in SKIP_TAGS or "data-widget" in a or "g-yt" in (a.get("class") or "").split()
        self.stack.append((tag, sk))
        self.skip += sk

    def handle_endtag(self, tag):
        if not any(t == tag for t, _ in self.stack):
            return
        while self.stack:
            t, sk = self.stack.pop()
            self.skip -= sk
            if t == tag:
                break

    def handle_data(self, data):
        if self.skip:
            return
        for tok in SPLIT.split(data):
            n = norm(tok)
            if n:
                self.words.append(n)


def page_words(*fragments):
    out = []
    for frag in fragments:
        sp = WordSplitter()
        sp.feed(frag)
        sp.close()
        out += sp.words
    return out


def align(page, spoken):
    """Start/end time for each page word (None where it wasn't heard).

    Matching words take their spoken times. Short unmatched runs between two
    matches (a Japanese word Whisper misheard, a number read out loud) share
    the time between them; long runs (a list you skipped) stay unlit.
    """
    heard = [norm(w) for w, _, _ in spoken]
    sm = difflib.SequenceMatcher(None, page, heard, autojunk=False)
    times = [None] * len(page)
    for a, b, n in sm.get_matching_blocks():
        for k in range(n):
            times[a + k] = (spoken[b + k][1], spoken[b + k][2])
    i = 0
    while i < len(page):
        if times[i] is not None:
            i += 1
            continue
        j = i
        while j < len(page) and times[j] is None:
            j += 1
        if 0 < i and j < len(page):
            t0, t1 = times[i - 1][1], times[j][0]
            run = j - i
            per = (t1 - t0) / run if run else 0
            if (run <= 6 and 0 <= per <= 1.5) or 0.12 <= per <= 1.0:
                for k in range(run):
                    times[i + k] = (round(t0 + per * k, 2), round(t0 + per * (k + 1), 2))
        i = j
    return times, sum(n for _, _, n in sm.get_matching_blocks())


def audio_for(c, body_html):
    """Writes guide/<slug>/sync.json and returns the player markup, or ''."""
    slug = c["slug"]
    snd = OUT / "audio" / f"{slug}.mp3"
    wf = OUT / "audio" / f"{slug}.words.json"
    sync = OUT / slug / "sync.json"
    if not (snd.exists() and wf.exists()):
        if sync.exists():
            sync.unlink()
        return ""
    data = json.loads(wf.read_text(encoding="utf-8"))
    words = page_words(c.get("title_html") or html.escape(c["title"]), c["lede"], body_html)
    times, matched = align(words, data["words"])
    flat = []
    for t in times:
        flat += list(t) if t else [-1, -1]
    sync.parent.mkdir(exist_ok=True)
    sync_text = json.dumps({"w": words, "t": flat}, ensure_ascii=False, separators=(",", ":"))
    sync.write_text(sync_text, encoding="utf-8")
    lit = sum(1 for t in times if t)
    print(f"  audio {slug}: {matched}/{len(words)} words matched, {lit} lit")
    mins = max(1, round(data["duration"] / 60))
    # Cache-busters: a new take or a text edit changes the URL
    va = hashlib.sha1(wf.read_bytes()).hexdigest()[:8]
    vs = hashlib.sha1(sync_text.encode()).hexdigest()[:8]
    return (f'<div class="g-listen" data-audio="../audio/{slug}.mp3?v={va}" data-sync="sync.json?v={vs}" '
            f'data-dur="{data["duration"]}" data-title="{html.escape(c["title"], quote=True)}">'
            f'<button type="button" class="g-listen-btn"><span class="g-listen-ic" aria-hidden="true"></span>'
            f'<span>Listen to me read it</span><span class="g-listen-min">{mins} min</span></button></div>')


def template_parts():
    t = TEMPLATE.read_text(encoding="utf-8")
    head_scripts = re.search(r"(<script>/\* theme:.*?</script>)", t, re.S).group(1)
    masthead = re.search(r'(  <a class="skip-link".*?</div>\n)\n  <main', t, re.S).group(1)
    # The template's own phone bar says "Crossword"; the guide has its own (app_bar)
    masthead = re.sub(r'  <div class="app-bar">.*?\n  </div>\n\n?', "", masthead, count=1, flags=re.S)
    footer = re.search(r"(  <footer class=\"colophon\">.*?</footer>)", t, re.S).group(1)
    beacon = re.search(r"(  <!-- Cloudflare Web Analytics.*?</script>)", t, re.S).group(1)
    app_head = re.search(r"(  <!-- App on phones.*?</script>)\n</head>", t, re.S).group(1)
    return head_scripts, masthead, footer, beacon, app_head


# ------------------------------------------------------------- phone layout
# styles/app.css and scripts/app/shell.js: a top bar, and tabs along the bottom
BACK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4.5L7.5 12l7.5 7.5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>'
MENU = ('<button type="button" class="app-more" aria-label="More"><svg viewBox="0 0 24 24" aria-hidden="true">'
        '<path d="M5 12h.01M12 12h.01M19 12h.01" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square"/></svg></button>')


def app_bar(title, back=False):
    left = f'<a href="../" aria-label="All chapters">{BACK}</a>' if back else "<span></span>"
    return f"""  <div class="app-bar">
    {left}
    <p class="app-title">{title}</p>
    {MENU}
  </div>
"""


def site_tabs(root):
    items = [("", "家", "Home"), ("tools/", "具", "Tools"), ("guide/", "本", "Guide")]
    links = "".join(
        f'\n    <a' + (' class="tab-main"' if label == "Tools" else "") + f' href="{root}{path}"' + (' aria-current="page"' if label == "Guide" else "")
        + f'><span lang="ja" aria-hidden="true">{glyph}</span>{label}</a>'
        for path, glyph, label in items)
    return f'  <nav class="app-tabs site-tabs" aria-label="Main">{links}\n  </nav>\n'


def reading_tabs(prev_c, next_c):
    """Under a chapter: back a chapter, the chapter list, on a chapter."""
    def link(x, label):
        if not x:
            return f'<a href="../"><span lang="ja" aria-hidden="true">本</span>All chapters</a>'
        return f'<a href="../{x["slug"]}/"><span lang="ja" aria-hidden="true">{x["kanji"]}</span>{label}</a>'
    return (f'  <nav class="app-tabs read-tabs" aria-label="Chapters">\n    {link(prev_c, "Previous")}\n'
            f'    <button type="button" data-chapters aria-expanded="false"><span lang="ja" aria-hidden="true">章</span>Chapters</button>\n'
            f'    {link(next_c, "Next")}\n  </nav>\n')


# 藍染: each chapter is dyed one dip deeper in indigo (the homepage shelf uses the same colours)
DYES = ["dfe8e6", "cadbdd", "b5cfd4", "a1c2ca", "8cb5c1", "76a3b6", "5f92ac",
        "4980a2", "3c7195", "316288", "26547b", "1e466b", "183858", "122a46"]


def dye(num, count):
    return "#" + DYES[round(num / max(1, count - 1) * (len(DYES) - 1))]


def page(*, title, description, canonical, root, body, bar, tabs, body_attrs=""):
    head_scripts, masthead, footer, beacon, app_head = template_parts()
    skip, masthead = masthead.split("\n", 1)
    fix = lambda s: s.replace("../../", root)
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  {head_scripts}
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
  <title>{html.escape(title)}</title>
  <meta name="description" content="{html.escape(description, quote=True)}" />
  <link rel="canonical" href="{canonical}" />
  <meta property="og:site_name" content="jareddesu.com" />
  <meta property="og:title" content="{html.escape(title.removesuffix(" · jareddesu.com"), quote=True)}" />
  <meta property="og:description" content="{html.escape(description, quote=True)}" />
  <meta property="og:type" content="article" />
  <meta property="og:image" content="https://www.jareddesu.com/images/app/icon-512.png" />
  <meta name="twitter:card" content="summary" />

  <link rel="icon" href="{root}images/logo.png">

  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Shippori+Mincho:wght@500;600;700&family=Zen+Kaku+Gothic+New:wght@400;500;700&display=swap" rel="stylesheet">

  <link rel="stylesheet" href="{root}styles/base.css?v=9">
  <link rel="stylesheet" href="{root}styles/guide.css?v=7">
  <link rel="stylesheet" href="{root}styles/partner.css?v=4">
  <link rel="stylesheet" href="{root}styles/ads.css?v=1">
{fix(beacon)}
{fix(app_head)}
</head>
<body data-page="guide"{body_attrs}>
  <div class="g-progress" aria-hidden="true"><span></span></div>

{fix(skip)}

{bar}
{fix(masthead).lstrip(chr(10))}
{body}

{fix(footer)}

{tabs}
  <script src="{root}scripts/site.js?v=8"></script>
  <script type="module" src="{root}scripts/guide/guide.js?v=7"></script>
  <script src="{root}scripts/partner.js?v=7"></script>
  <script type="module" src="{root}scripts/crossword/ads.js?v=11" data-mount></script>
  <script src="{root}scripts/app/shell.js?v=10" defer></script>
</body>
</html>
"""


def toc(chapters, current, root):
    items = []
    for c in chapters:
        cur = ' aria-current="page"' if current and c["slug"] == current["slug"] else ""
        items.append(
            f'<li data-slug="{c["slug"]}"><a href="{root}guide/{c["slug"]}/"{cur}>'
            f'<span class="g-toc-n" lang="ja">{c["kanji"]}</span><span class="g-toc-t">{html.escape(c["title"])}</span>'
            f'<span class="g-toc-check" aria-hidden="true"></span></a></li>'
        )
    return "\n".join(items)


def chapter_page(chapters, i):
    c = chapters[i]
    root = "../../"
    prev_c = chapters[i - 1] if i > 0 else None
    next_c = chapters[i + 1] if i + 1 < len(chapters) else None
    body = expand(c["body"], root)
    listen = audio_for(c, body)

    def nav_card(x, label):
        if not x:
            return f'<a class="g-pn-card is-home" href="../">{label}<strong>Back to all chapters</strong></a>'
        return (
            f'<a class="g-pn-card" href="../{x["slug"]}/"><span class="g-pn-label">{label}</span>'
            f'<span class="g-pn-k" lang="ja">{x["kanji"]}</span><strong>{html.escape(x["title"])}</strong></a>'
        )

    main = f"""  <main id="main" class="g-main">
    <div class="container g-wrap">
      <aside class="g-side" aria-label="Guide chapters">
        <a class="g-side-home" href="../">{GUIDE_TITLE}</a>
        <div class="g-side-progress"><span class="g-side-bar"><span></span></span><span class="g-side-count">0 / {len(chapters)}</span></div>
        <ol class="g-toc">
{toc(chapters, c, root)}
        </ol>
        <p class="g-side-onpage-label">On this page</p>
        <ol class="g-onpage" id="onpage"></ol>
      </aside>

      <article class="g-article" data-slug="{c['slug']}">
        <header class="g-hero">
          <p class="g-hero-kicker"><a href="../">{GUIDE_TITLE}</a> <span aria-hidden="true">·</span> Chapter {c['num'] + 1} <span lang="ja">第{kanji_num(c['num'] + 1)}章</span></p>
          <h1 class="g-hero-title">{c['title_html'] if 'title_html' in c else html.escape(c['title'])}</h1>
          <p class="g-hero-ja" lang="ja">{c['ja']}</p>
          <p class="g-hero-lede">{c['lede']}</p>
          <p class="g-hero-meta"><span>{c['minutes']} min read</span><span>{c.get('stage', 'Everyone')}</span><span class="g-hero-done" hidden>✓ Read</span></p>
          {listen}
          <span class="g-hero-kanji" aria-hidden="true" lang="ja">{c['kanji']}</span>
        </header>

        <div class="g-body">
{body}
        </div>

        <footer class="g-chapter-end">
          <button type="button" class="g-done-btn" data-done="{c['slug']}"><span class="g-done-box" aria-hidden="true"></span><span class="g-done-text">Mark this chapter as read</span></button>
          <nav class="g-pn" aria-label="Chapters">
            {nav_card(prev_c, '← Previous')}
            {nav_card(next_c, 'Next →')}
          </nav>
        </footer>
        <aside class="cw-ad" data-ad-slot aria-label="Advertisement" hidden></aside>
      </article>
    </div>
  </main>"""
    title = f"{c['title']} · {GUIDE_TITLE}"
    desc = re.sub(r"<[^>]+>", "", c["lede"])
    return page(title=title, description=desc, canonical=f"https://www.jareddesu.com/guide/{c['slug']}/",
                root=root, body=main, bar=app_bar(f"Chapter {c['num'] + 1}", back=True), tabs=reading_tabs(prev_c, next_c),
                body_attrs=f' data-app="read" data-chapter="{c["slug"]}"')


def hub_page(chapters):
    root = "../"
    hub = (SRC / "hub.html").read_text(encoding="utf-8")
    cards = []
    for c in chapters:
        cards.append(
            f'<li class="g-card g-reveal" data-slug="{c["slug"]}" style="--i:{c["num"]};--dye:{dye(c["num"], len(chapters))}"><a href="{c["slug"]}/">'
            f'<span class="g-card-k" lang="ja">{c["kanji"]}</span>'
            f'<span class="g-card-n">Chapter {c["num"] + 1} <span lang="ja">第{kanji_num(c["num"] + 1)}章</span></span>'
            f'<strong class="g-card-t">{html.escape(c["title"])}</strong>'
            f'<span class="g-card-l">{c["lede"]}</span>'
            f'<span class="g-card-meta"><span>{c["minutes"]} min</span><span>{c.get("stage", "Everyone")}</span><span class="g-card-done">✓ Read</span></span>'
            f"</a></li>"
        )
    hub = hub.replace("{{chapters}}", "\n".join(cards)).replace("{{count}}", str(len(chapters)))
    hub = hub.replace("{{first}}", chapters[0]["slug"])
    body = expand(hub, root)
    return page(title=f"{GUIDE_TITLE} · jareddesu.com",
                description="A free, interactive guide to learning Japanese through immersion (AJATT): what to do, in what order, and how to keep going. Written by まだまだJared, from 4,000+ hours of his own immersion.",
                canonical="https://www.jareddesu.com/guide/", root=root, body=body,
                bar=app_bar("Guide"), tabs=site_tabs(root), body_attrs=' data-app="page" data-hub="1"')


def main():
    chapters = read_chapters()
    OUT.mkdir(exist_ok=True)
    (OUT / "index.html").write_text(hub_page(chapters), encoding="utf-8")
    for i, c in enumerate(chapters):
        d = OUT / c["slug"]
        d.mkdir(exist_ok=True)
        (d / "index.html").write_text(chapter_page(chapters, i), encoding="utf-8")
    # The chapter list for guide.js (titles and kanji for the hub's resume card)
    (OUT / "chapters.json").write_text(json.dumps(
        [{"slug": c["slug"], "title": c["title"], "kanji": c["kanji"], "num": c["num"]} for c in chapters],
        ensure_ascii=False), encoding="utf-8")
    print(f"Built hub + {len(chapters)} chapters")
    if MISSING:
        print(f"  {len(MISSING)} pictures not shown yet (not in images/guide/): {', '.join(MISSING)}")


if __name__ == "__main__":
    main()
