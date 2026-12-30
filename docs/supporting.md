# Supporting the site

Everything on the site is free for everyone: every puzzle (past ones and bonus ones too),
crosswords from your own deck, every trainer and lesson. Supporting it is optional and
gets you only looks and quiet (Jared's call, Dec 2026). It replaced **Crossword+**, a
subscription ($2.99 a month or $24.99 a year) sold from Oct to Dec 2026.

`/support/` (`support/index.html`, `scripts/support.js`, `styles/support.css`) takes any
amount from $3, **once** (the default) or **every month**.

| | No ads | Supporter seal | Picture frames, extra patterns |
|---|---|---|---|
| Ever supported, once or monthly | for good | for good, off until they turn it on | |
| Supporting monthly now | yes | yes | yes |

## The promises (keep these)

- No tool, puzzle or lesson is ever kept for supporters, and nothing nags: a link in the
  footer, one card under the crossword, one line on the crossword's solved screen ("Not now" hides it for
  30 days), and "Remove ads" under an ad.
- The daily puzzles need no account. An account is only for syncing, the leaderboards, a
  profile and supporting.
- It's never called a donation: it isn't tax-deductible.
- Nobody else can see that someone paid unless they show the seal or wear a frame.

## Ads (built, off until AdSense approves the site)

One slot per page, labelled **Ad**, with "Remove ads by supporting the site" under it: under
the puzzle on the crossword and Kana Wordle, and at the end of a guide chapter. Never in or
over the grid, never a popup, never on the solved screen. None in the trainers, on
profiles, on `/tools/` or in Discord. Someone who has ever supported sees none, and their
browser never loads the ad script: a signed-in browser waits for the account server first.
**Sponsor cards stay for everyone** (`scripts/partner.js`); they pay the site directly.
Code: `scripts/crossword/ads.js`, `styles/ads.css`, `<aside class="cw-ad" data-ad-slot>`.

Off means `ADSENSE_SLOT` is empty in `ads.js` (publisher pub-4446275728713316, ad unit
1311550305). `?ads=preview` on a page's address shows its empty slot.

**Turning it on**, after AdSense says yes:

1. Put `1311550305` in `ADSENSE_SLOT` and raise `ads.js?v=` everywhere it's loaded
   (`grep -rn "ads.js?v="`; for the guide, `scripts/guide/build.py`, then run it). `ads.txt` is already up.
2. Leave **Auto ads off** in AdSense. They place themselves, popups included.
3. **Consent (EEA, UK, Switzerland):** AdSense → Privacy & messaging → European
   regulations → publish Google's consent message for jareddesu.com. Without it those
   visitors only get limited ads. There's nothing to add to the site.

The privacy page (section 4) already covers Google's ads.

## Profile extras

`scripts/app/frames.js` (frames) and `EXTRAS` in `scripts/app/patterns.js` (patterns) are
for monthly supporters; `profile-edit.js` lets anyone try them on, and the Worker
(`profile-site.js`) refuses to save them for anyone else. When the monthly support ends the
choice is kept but not shown, so it comes back if they do. The seal (`board_profiles.seal`)
is for anyone who has supported. To add a frame, add a line to `FRAMES` and its name to the Worker's list.

## Payments

Signed in, someone picks an amount and pays in **Stripe's own form on the page** (Embedded
Checkout), or on Stripe's page if the publishable key isn't set. Each account has one Stripe
customer with its email. Stripe's webhook keeps the account current, and the page also asks
the moment they're back. **Receipts and monthly support** on `/account/` opens Stripe's
portal (receipts, card, stop). Card details only ever go to Stripe. One monthly at a time; a one-time
payment can come on top. Code: `workers/sponsor-crm/src/stripe.js`, migration `0041_support.sql`.

- `plus_users.supporter_since`: the first time they supported. Set means no ads, for good.
- `sub_kind` `'support'`: a monthly supporter. A subscription without it is an old Crossword+ one.
- `support_payments`: each one-time payment, so none counts twice. A full refund in Stripe
  turns ads back on unless they've supported another time.
- **Thank-you email:** once per account (`thanked_at`), sent with Resend.
- **Refunds** are made in Stripe (policy: `/refunds/`).

**After this goes live, once:** Sponsor desk → Users → **Connect Stripe**. It makes the
"Support jareddesu.com" product, new portal settings and the webhook's `charge.refunded`
event. Until then `/support/` says it isn't open yet. Safe to press again.

### Setting Stripe up from nothing

1. Stripe → Developers → API keys: `sk_…` as the GitHub secret `STRIPE_SECRET_KEY`, `pk_…` as
   the variable `STRIPE_PUBLISHABLE_KEY` (test keys to try it, live ones to go live).
2. GitHub → Actions → **Sponsor CRM deploy** → Run workflow, then **Connect Stripe** in the desk.
3. In test mode, pay with `4242 4242 4242 4242`, any future date, any CVC.
4. Live: Stripe → Settings → Business → Public details (support email, statement
   descriptor) and Branding; Payment method domains for Apple Pay and Google Pay. Then swap both
   keys, deploy and press **Connect Stripe** again. Test payments don't carry over.

**Tax:** the seller handles sales tax and VAT. Stripe Tax (0.5% a sale) can work it out: turn
it on in Stripe and set the variable `STRIPE_AUTOMATIC_TAX` to `true`.

## The old Crossword+ subscriptions

Nobody can start one. One still running keeps working and counts as monthly support. In the
desk, **Users → Supporting → Old Crossword+ subscriptions** shows how many there are, and
**Stop the renewals** (it counts and asks first) ends each one when what's been paid for runs
out, and makes everyone who ever paid a supporter for good. It refunds nothing; do that in Stripe.
The free week (`free_week_until`) and the free deck puzzle (`deck_free_at`) are gone; the columns stay.

## Accounts

One account for the whole site, by email: **Google**, **Discord** (once linked), or an email
with a link and a six-digit code (20 minutes, sent with Resend). No passwords. A session
lasts 90 days. Code: `workers/sponsor-crm/src/plus.js`, `scripts/crossword/account.js`.

- `GOOGLE_CLIENT_ID`: Google Cloud console → Credentials → OAuth client ID, web
  application, origins `https://www.jareddesu.com` and `https://jareddesu.com`.
- `RESEND_API_KEY`: a Resend key for the `jareddesu.com` domain. `LOGIN_EMAIL_FROM` (optional) is the sender.

In the desk each account can be made a supporter, turned off or on, signed out everywhere, or
deleted with everything saved for it. One with a running subscription can't be deleted until that's stopped in Stripe.

## Crosswords from your own deck

**More** tab on the crossword. Needs no account: signed out, the deck and its puzzles stay in
the browser; signed in, the puzzles (not the deck) follow the account.

- **Import:** an **.apkg** or .colpkg from Anki, "Notes in Plain Text (.txt)", a CSV, or a
  paste. Packages are opened in the browser (JSZip, sql.js and fzstd, loaded only when
  someone picks one), old and new formats. A package with several note types gets a **Note type** choice.
- The player picks which field is the **word**, the **meaning** (the clue) and, optionally, the
  **reading**; the page guesses first. Without a reading it uses furigana like 漢字[かんじ], or the
  crossword's own dictionary.
- **Puzzles:** mini or daily, kana or kanji, built in the browser. The newest 60 are kept.

## Past and bonus puzzles

- **Past puzzles** open from the date button, as a calendar or a list. A day more than a week
  ahead is sealed until it's close (docs/crossword.md, "Puzzles made ahead of time").
- **Bonus puzzles** (`data/crossword/bonus/`): extra 9×9s, two a week, each with its own theme,
  in the **More** tab.
- Past days and bonus puzzles from the Crossword+ time were sealed too. The daily release opens
  them; until it has, the page asks the Worker (`POST /public/crossword/day` and `/bonus`), which opens them for anyone.

## Sync between devices

Signed in, every puzzle's squares, times and solves, the stats and the deck puzzles follow the
account. `scripts/crossword/sync.js` saves them (`plus_saves`) at most every 15 seconds
while playing and when the tab is hidden. Merging keeps a finished solve over an unfinished
one, then the further-along one. Settings and the imported deck stay in each browser.

What's in a browser belongs to one account at a time: when that account signs out, or another
signs in, the browser forgets its progress and deck. Someone who played signed out keeps
theirs, and it joins the first account they sign in with. Kana Wordle works the same way (docs/wordle.md).

## The funnel (Sponsor desk)

Users → **Supporting**: visited the crossword, solved one, saw the ask, picked an amount,
opened the payment form, paid. Daily totals only (`plus_funnel`), no people.
