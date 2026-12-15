# Pitch Mirror

The pitch accent trainer at `/tools/pitch/`. Everything runs in the browser:
the mic is analyzed frame by frame and nothing is uploaded.

## Files

- `tools/pitch/index.html`: the page. `tools/pitch/audio/*.mp3`: recorded clips.
- `scripts/pitch/app.js`: UI, playback, recording, drawing.
- `scripts/pitch/engine/pitch-detect.js`: pitch detection (McLeod pitch
  method: normalized autocorrelation, 70–500 Hz).
- `scripts/pitch/engine/contour.js`, `scoring.js`: relative-pitch curves and
  the two scores (where the pitch drops, and shape closeness).
- `scripts/pitch/data/clips.js`: the clip library. **Generated**, don't edit.
- `scripts/pitch/build/`: the scripts that build the library.

## Dub a clip

The "Dub a clip" mode (`scripts/pitch/dub.js` plus the editor in `app.js`):

- **Upload media**: any audio or video file the browser can decode (the audio
  track of mp4/webm/mov works too). Stays on the device.
- **YouTube link**: the embed plays in the page; you set a start and end (max
  60 s) and **Grab this part** asks the browser to share this tab's sound
  (`getDisplayMedia`), records that span while it plays once, and opens it in
  the editor. Pages can't read a YouTube embed's audio any other way, and
  downloading it on a server would break YouTube's terms. Desktop Chrome/Edge.
- **Roulette**: random clips from the library above. Gender/age filters use an
  optional `speaker: { gender, age }` on each clip (Common Voice-style values:
  `female`/`male`, `teens`, `twenties`… `nineties`); clips without it only
  show under "Any".
- **Editor**: waveform with the speaker's pitch on top; drag to select (or grab
  an edge). Word/Phrase trims the selection to the speech; Sentence/Dialogue
  split it into lines at pauses (≥0.45 s; "Split at pauses" uses 0.3 s).
  Analysis runs on a 16 kHz mono copy so a 60-second selection stays quick.
- **Practice**: each line becomes a clip (WAV slice, contour, waveform). Your
  take is recorded too (MediaRecorder) for "Mine" and the theirs/yours waveform
  strip. "Talk over it" records while the clip plays (headphones). Dialogue runs
  the lines in order and ends with a per-line summary. "Save to Your clips"
  keeps the lines in IndexedDB like other user clips.

## How it scores

Every attempt gets a **rise & fall match** from 0 to 100 (`alignedScore` in
`scoring.js`). Only where your voice goes up and down counts:

- Your pitch and the speaker's are each scaled to their own range, so how high
  or low your voice is (or its Hz) never matters.
- Your curve is lined up with theirs in time first (dynamic time warping within
  ±10% of the clip), so saying a part faster or slower isn't marked down. With
  "Auto-align timing" off you can drag your line left or right yourself.
- The score is the correlation of the two lined-up curves. Under the chart, a
  strip shows where your direction matched theirs (green) and went the other
  way (red).

For words, the score averages your match against the native recording and
against the textbook pattern, so one speaker's quirk can't carry a wrong
pattern. 70+ passes, 85+ is "really close". Calibrated on the word library:
same-accent recordings score 94 (median), different accents 0; at 70, 98% of
same-accent pairs pass and 7% of different-accent ones (heiban/odaka pairs,
which sound alike in isolation, set aside). The old correlation without timing
alignment passed 77%.

## Where the recordings come from

Lingua Libre speakers on Wikimedia Commons (CC0, CC BY 4.0 or CC BY-SA 4.0;
each clip's author and license are listed in the page's "Voices" section).
Accents come from [Kanjium](https://github.com/mifunetoshiro/kanjium)
(CC BY-SA 4.0). A word recording is only kept if its pitch drop lands where
the dictionary says AND its whole shape matches the textbook pattern (shape
match 60+). That's strict on purpose: out of ~400 candidate recordings, about
50 words made it, plus 24 everyday phrases. Recordings by "I JethroBT" are
left out (likely not a native speaker). Classic minimal pairs nobody has
recorded yet play a guide tone instead.

Real speech is messy (vowels go silent between voiceless consonants, voices
sag at the end of a word), so the automatic checks will miss some good
recordings and could let an odd one through. If one sounds wrong, add its
Commons title to the skip list in `make-clips.mjs`.

## Rebuilding the library

1. `scripts/pitch/build/candidates.json` lists the recordings to try. Add
   Commons files there (title, url, license, author, text, plus `reading` and
   `accent` for words).
2. Run the **Pitch Mirror audio** workflow (Actions tab → Run workflow). It
   downloads and encodes them on GitHub's servers (Wikimedia rate-limits
   bulk downloads from most other places) and pushes the results to the
   throwaway branch `pitch-audio-build`: `audio/`, `library.json`,
   `traces.json` (each recording's pitch track) and `rejected.json`. It stops
   after 20 minutes and picks up where it left off on the next run.
3. Grab that branch (`git fetch origin pitch-audio-build` then
   `git archive origin/pitch-audio-build | tar -x -C /tmp/pitch-build`) and run
   `node scripts/pitch/build/make-clips.mjs /tmp/pitch-build`. That picks the
   clips, regenerates `clips.js` and copies the MP3s into `tools/pitch/audio/`.
   Bump the `?v=` numbers in `index.html` and the `app.js` imports.

## Sentence library (roulette and shadowing)

`tools/pitch/lib/index.json` + `tools/pitch/lib/a/*.mp3`, built by the
**Pitch Mirror library** workflow (`.github/workflows/pitch-library.yml`):

1. `scripts/pitch/build/library/tatoeba.mjs`: Japanese sentences with audio
   from Tatoeba, only recordings their contributors licensed CC BY, CC BY-SA or
   CC0 (no NC/ND, nothing unlicensed). At most 400 per voice so one speaker
   can't dominate. Each clip keeps contributor, license and attribution URL; the
   page shows them while you practice.
2. `scripts/pitch/build/library/librivox.py`: Japanese LibriVox readings
   (public domain), transcribed with faster-whisper (`small` by default), cut
   into single sentences of 1.2–8 s. Kept only when Whisper is confident (no
   low-probability words, no likely hallucinations or silence). To skip a
   reader or book, add its archive.org identifier to `SKIP_ITEMS`.
3. `scripts/pitch/build/library/finalize.mjs`: runs the page's pitch detector
   on every clip, drops unreadable ones, and labels unit (phrase ≤ 7 characters,
   else sentence) and voice (lower/higher, from the measured median pitch:
   a measurement, not a gender guess).

Runs resume where the last stopped and push to the throwaway branch
`pitch-library-build`. Start one with Actions → Pitch Mirror library → Run
workflow, or by pushing to the `pitch-library-run` branch. Then copy the
branch's `lib/` folder into `tools/pitch/lib/`.

## Random YouTube videos

`data/pitch/youtube-pool.json`: embeddable Japanese videos (ID, title, channel,
length; no audio), refreshed weekly by **Pitch Mirror YouTube pool**
(`scripts/pitch/build/youtube-pool.mjs`, uses `YT_API_KEY`). "Random Japanese
video" loads one at a random point; you grab a line with the tab-audio capture.

## Whisper in the browser

"Fill in text" in the clip editor runs Whisper (`onnx-community/whisper-base`,
via transformers.js from jsDelivr) on each line in the browser. The model
downloads once from Hugging Face and is cached; the audio stays on the page.

## Minimal pairs (VOICEVOX)

Most classic pairs have no native recording of both words, so
`scripts/pitch/build/voicevox-pairs.mjs` (workflow **Pitch Mirror VOICEVOX
pairs**) makes them with VOICEVOX in five voices (ずんだもん, 四国めたん,
春日部つむぎ, 玄野武宏, 青山龍星; each character's terms allow this with a
"VOICEVOX:<name>" credit). The accent is set by hand (AquesTalk kana, `'`
after the drop mora). Nouns are said with が, since odaka and heiban only
differ on a following particle; verbs (切る/着る) without. Every clip is
scored against its pattern with the page's scorer and kept only at 70+;
some voices don't drop clearly on が, and those clips are left out.
Output: `tools/pitch/lib/pairs.json` + `tools/pitch/lib/vv/*.mp3`. Cards say
"Synthetic voice". Only the Minimal pairs mode uses them.

## Scrubbing and hearing the difference

Drag on the waveform strip to move the playhead (top half = theirs, bottom =
yours); release to play from there. Stretches where your direction went the
other way get a red band; clicking one, or "Hear the difference", plays their
version of that part and then yours (matched through the DTW path).
