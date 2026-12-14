"""librivox.py — sentence clips from Japanese LibriVox readings, via Whisper.

LibriVox recordings are public domain (US). Each chapter is transcribed with
faster-whisper (word timestamps), cut into single sentences of 1.2-8 seconds,
and kept only when Whisper is confident: no likely hallucinations, no
silence read as speech, Japanese text only.

Writes OUT/raw/<id>.mp3 and appends to OUT/clips.jsonl. Resumes: chapters
already done are listed in OUT/librivox-done.txt. Stops after BUDGET_MIN.

Env: OUT, BUDGET_MIN (default 25), WHISPER_MODEL (default "small"),
     PER_CHAPTER (default 30), PER_BOOK (default 200), SKIP_ITEMS (comma list).
"""
import hashlib, json, os, re, subprocess, sys, time, urllib.parse, urllib.request

import numpy as np

from faster_whisper import WhisperModel

OUT = os.environ.get("OUT", "out")
BUDGET = float(os.environ.get("BUDGET_MIN", "25")) * 60
MODEL = os.environ.get("WHISPER_MODEL", "small")
PER_CHAPTER = int(os.environ.get("PER_CHAPTER", "30"))
PER_BOOK = int(os.environ.get("PER_BOOK", "80"))
SKIP = {s.strip() for s in os.environ.get("SKIP_ITEMS", "").split(",") if s.strip()}
UA = "JaredDesuSite/1.0 (https://jareddesu.com; jared@jareddesu.com) pitch-mirror-library"
t0 = time.time()

os.makedirs(os.path.join(OUT, "raw"), exist_ok=True)
TMP = os.path.join(OUT, "tmp"); os.makedirs(TMP, exist_ok=True)
LIST = os.path.join(OUT, "clips.jsonl")
DONE = os.path.join(OUT, "librivox-done.txt")
done = set(open(DONE).read().split()) if os.path.exists(DONE) else set()

# Clips from the first build used ids that could collide between chapters
# (same file-name ending), so their audio and text may not match. Drop them
# and redo those chapters with the new ids ("lv" + hash).
if os.path.exists(LIST):
    lines = [l for l in open(LIST, encoding="utf-8") if l.strip()]
    old = [json.loads(l) for l in lines if json.loads(l).get("src") == "librivox" and not json.loads(l)["id"].startswith("lv")]
    if old:
        keep = [l for l in lines if not (json.loads(l).get("src") == "librivox" and not json.loads(l)["id"].startswith("lv"))]
        open(LIST, "w", encoding="utf-8").writelines(keep)
        for c in old:
            try: os.remove(os.path.join(OUT, "raw", c["id"] + ".mp3"))
            except OSError: pass
        done = set(); open(DONE, "w").close()
        print(f"dropped {len(old)} clips with old ids; redoing their chapters", flush=True)

per_book = {}
if os.path.exists(LIST):
    for line in open(LIST, encoding="utf-8"):
        if line.strip():
            c = json.loads(line)
            if c.get("src") == "librivox":
                per_book[c["book"]] = per_book.get(c["book"], 0) + 1


def get_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def download(url, path):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=300) as r, open(path, "wb") as f:
        while True:
            b = r.read(1 << 16)
            if not b:
                break
            f.write(b)


# 1) Japanese LibriVox items on archive.org
q = "collection:(librivoxaudio) AND language:(Japanese OR jpn OR ja)"
search = get_json("https://archive.org/advancedsearch.php?" + urllib.parse.urlencode(
    {"q": q, "fl[]": ["identifier", "title", "creator"], "rows": 500, "output": "json"}, doseq=True))
items = [d for d in search["response"]["docs"] if d["identifier"] not in SKIP]
print(f"LibriVox Japanese items: {len(items)}", flush=True)

model = WhisperModel(MODEL, device="cpu", compute_type="int8", cpu_threads=os.cpu_count() or 4)

JA = re.compile(r"[぀-ヿ一-鿿]")
BAD = re.compile(r"[A-Za-z0-9０-９Ａ-Ｚａ-ｚ]|ご視聴|チャンネル登録|字幕|LibriVox|リブリボックス")
END = "。！？!?"


def sentences(segments):
    """Words → sentence spans, split on 。！？ or a pause of 0.6 s+."""
    cur, out = [], []
    for seg in segments:
        ok = seg.avg_logprob > -0.6 and seg.no_speech_prob < 0.35 and seg.compression_ratio < 2.2
        for w in seg.words or []:
            if cur and w.start - cur[-1].end > 0.6:
                out.append((cur, ok_run)); cur = []
            if not cur:
                ok_run = ok
            ok_run = ok_run and ok
            cur.append(w)
            if w.word.strip() and w.word.strip()[-1] in END:
                out.append((cur, ok_run)); cur = []
    if cur:
        out.append((cur, ok_run))
    return out


out = open(LIST, "a", encoding="utf-8")
donef = open(DONE, "a")
added = 0
books = []
for it in items:
    ident = it["identifier"]
    if per_book.get(ident, 0) >= PER_BOOK:
        continue
    try:
        meta = get_json(f"https://archive.org/metadata/{ident}")
    except Exception as e:
        print(f"skip {ident}: {e}", flush=True); continue
    files = sorted(f["name"] for f in meta.get("files", []) if f["name"].endswith("_64kb.mp3"))
    title = it.get("title") or meta.get("metadata", {}).get("title", ident)
    author = it.get("creator") or ""
    if isinstance(author, list):
        author = ", ".join(author)
    books.append((ident, files, title, author))
# one chapter from each book in turn, so every run hears many readers
queue = []
for k in range(max((len(b[1]) for b in books), default=0)):
    for ident, files, title, author in books:
        if k < len(files):
            queue.append((ident, files[k], title, author))
print(f"chapters queued: {len(queue)} from {len(books)} books", flush=True)
for ident, name, title, author in queue:
    if True:
        key = f"{ident}/{name}"
        if key in done or per_book.get(ident, 0) >= PER_BOOK:
            continue
        if time.time() - t0 > BUDGET:
            print(f"budget reached; +{added} clips", flush=True); sys.exit(0)
        src = os.path.join(TMP, "chapter.mp3")
        try:
            download(f"https://archive.org/download/{ident}/{urllib.parse.quote(name)}", src)
            # decode with ffmpeg (16 kHz mono float) instead of faster-whisper's
            # PyAV path, which breaks on newer PyAV releases
            pcm = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", src, "-ac", "1", "-ar", "16000",
                                  "-f", "f32le", "-"], check=True, capture_output=True).stdout
            audio = np.frombuffer(pcm, dtype=np.float32)
            segs, info = model.transcribe(audio, language="ja", beam_size=2, vad_filter=True,
                                          word_timestamps=True, condition_on_previous_text=False)
            spans = sentences(list(segs))
        except Exception as e:
            print(f"skip {key}: {e}", flush=True); continue
        kept = 0
        for n, (words, ok) in enumerate(spans):
            if kept >= PER_CHAPTER:
                break
            text = "".join(w.word for w in words).strip()
            start, end = words[0].start, words[-1].end
            dur = end - start
            core = re.sub(r"[\s、。！？!?「」『』…・]", "", text)
            if not ok or dur < 1.2 or dur > 8 or not (3 <= len(core) <= 36):
                continue
            if BAD.search(text) or not JA.search(text) or re.search(r"(.{2,})\1\1", core):
                continue
            if min(w.probability for w in words) < 0.25:
                continue
            cid = "lv" + hashlib.sha1(key.encode()).hexdigest()[:10] + f"{n:03d}"
            dst = os.path.join(OUT, "raw", f"{cid}.mp3")
            subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-ss", f"{max(0, start - 0.12):.2f}",
                            "-to", f"{end + 0.18:.2f}", "-i", src, "-ac", "1", "-ar", "22050", "-b:a", "40k", dst],
                           check=True)
            out.write(json.dumps({
                "id": cid, "src": "librivox", "text": text, "book": ident, "voiceId": ident,
                "credit": {"author": f"LibriVox reading of {title}" + (f" ({author})" if author else ""),
                           "license": "Public domain", "url": f"https://archive.org/details/{ident}"},
            }, ensure_ascii=False) + "\n")
            out.flush()
            kept += 1; added += 1
            per_book[ident] = per_book.get(ident, 0) + 1
        donef.write(key + "\n"); donef.flush()
        print(f"{key}: {kept} clips", flush=True)
print(f"LibriVox: +{added} clips", flush=True)
