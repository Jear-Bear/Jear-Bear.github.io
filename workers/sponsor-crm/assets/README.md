# Fonts for the picture cards

Used by `src/card-room.js`. Both are under the SIL Open Font License 1.1 (`OFL.txt`) and cut down
to the characters the cards need:

- `zen-kaku-gothic-new-700.ttf`: Zen Kaku Gothic New Bold, Copyright 2022 The Zen Project Authors
  (https://github.com/googlefonts/zen-kakugothic). Latin, kana and punctuation. Any other character
  in a name (kanji) is fetched from Google Fonts when a card is drawn.
- `shippori-mincho-700.ttf`: Shippori Mincho Bold, Copyright 2021 The Shippori Mincho Project
  Authors (https://github.com/fontdasu/ShipporiMincho). Digits and the titles' kanji
  (今日昨週月の順位結果全体), so a new title needs its characters added.

To cut one again: `pyftsubset Font-Bold.ttf --text="…" --output-file=…` (from `fonttools`).
