# Crossword+

Optional extras on top of the free daily crossword. Built and ready to sell
once Stripe is connected (see "Accounts and payments"); until then the page
shows the waitlist.

**What's free:** today's puzzles, kana and kanji, every level and size, plus
one My deck puzzle per account, ever, for anyone signed in (signing in is free).

**What's in Crossword+:** every past puzzle, unlimited My deck puzzles, and
a few bonus puzzles a week.

**Price:** $2.99/month or $24.99/year (about $2.08/month, roughly 30% off).

**Free week (added Nov 2026):** every account gets 7 days of Crossword+ free,
**no card**, once. A new account gets it the moment it first signs in; an account
from before (or one that skipped it) starts it with **Start my free week** in the
Crossword+ tab, or **Try it free for a week** in the page section, on the solved
screen or on a locked past day (that one opens the day right there). When it ends,
Crossword+ just stops: nothing is charged and there's nothing to cancel. No email
is sent for it. Not for accounts that have had a subscription, free access, or are
turned off. `FREE_WEEK_DAYS` on the Worker changes the length; 0 turns it off.
Column `plus_users.free_week_until` (migration 0020); `POST /public/plus/week`
starts it.

Why: in Oct 2026 the funnel showed 47 new accounts → 3 opened checkout → 0 card
trials (5 people ever opened the payment form and left, 1 paid). People signed in
for the free deck puzzle and never tried Crossword+, and the few who wanted it
stopped at "enter a card for a free trial".

On the page, while it's open to someone: the price lines say "Free for a week, no
card needed", the Crossword+ button says "Try it free for a week", and the
Crossword+ tab's card leads with **Start my free week**, then "Or subscribe now"
and the plans. During the week the tab shows "Crossword+ · free week, until
{date}" and a "Keep Crossword+ after {date}?" card with the plans (paying starts
the plan that day). After it, the card says when it ended, above the plans.

A message at the bottom of the screen (once per account per browser, never by
email): "Your free week has started… until {date}" (when it starts); "New: try
Crossword+ free for a week" with **Start it** (older accounts, once); "Your free
week ended on {date}. Want to keep it? It's $2.99 a month" with **See the plans**.

**Card trial (only with the free week off):** with `FREE_WEEK_DAYS=0`, an account
that has never had a subscription gets `STRIPE_TRIAL_DAYS` (default 7) free
instead. Stripe takes the card at the start and charges the chosen plan when the
trial ends unless they cancel; the account shows "Free trial until {date}". While
the free week is on, Checkout is a plain purchase with no trial.

Emails (card trial only): the welcome email says the trial has started and that one reminder will
come. Three days before the trial ends, Stripe sends the Worker
`customer.subscription.trial_will_end` and it emails a reminder (once per account,
`plus_users.trial_reminded_at`, migration 0018; not if they've already cancelled):
when it ends, what it'll cost, and how to cancel. Stripe's own trial reminder is
always 7 days before the end, which for a 7-day trial is the start, so it's not
needed. After deploying, press **Connect Stripe** once so the webhook also gets the
`trial_will_end` event.
There's no founding or waitlist discount (decided Oct 2026: no promo code);
waitlist members pay the same price. Ending in .99 is the standard for small
subscriptions, and keeping it under $3 makes it feel like a tip, not a bill.

**Launch when:** about 150–200 sign-ups, or 3–4 weeks of steady sign-ups
(a few a day, not one spike). Waitlists usually convert at roughly 5–15%.

## The promises (keep these)

These are on the crossword page in English and Japanese. Don't break them:

- **Today's puzzles stay free:** kana and kanji, all four levels, both sizes,
  every check and reveal.
- **No account, nothing to install** for the dailies (an account is only for
  Crossword+). (Until Nov 2026 this also said no ads; ads between puzzles are
  now allowed for free players, see "Ads" below, and Crossword+ removes them.)
- (Changed Oct 2026: past puzzles moved into Crossword+. The page used to
  say every daily stays free; it now says today's.)
- **One email at launch.** No newsletter. Everyone can remove themselves anytime.

## How the asking works

Crossword+ has its own colour (purple, with a **Crossword+** badge and ＋
bullets) so the paid parts never look like the free puzzle (blue) or the
sponsor ad (orange, labelled **AD**).

- **Intro** at the top says **today's puzzles are always free**, no account.
- **Page section** below How to play: the Crossword+ card (badge, the three
  selling points in bold, the price, **See Crossword+**, a YouTube-membership
  "say thanks" link and the support email). Before sales open it's the
  waitlist form instead; for members it's a thank-you. It never pops up.
- **Crossword+** tab (it was "My deck" until Oct 2026): My deck, bonus puzzles,
  the member's status and Manage subscription; for everyone else the Free strip
  and one Crossword+ card with the perks and the plans.
- **Signing in** is a popup (the Sign in button by ⚙, the Free strip, or a plan
  button while signed out). From a plan button it says "1 Sign in, 2 Pay" and the
  payment form opens by itself once they're signed in, even when they come back
  from the email link (the chosen plan waits in the browser for 2 hours).
- **Messages** after Stripe or an email link (welcome, no charge was made,
  signed in) float at the bottom of the screen, wherever the page is scrolled.
- **Past day** (🔒): the same purple box with **See Crossword+** (or **Try it free
  for a week** while that's open to them: it starts the week and opens the day).
- **Hitting a limit** (the free deck puzzle used up, bonus puzzles): a purple
  box with what happened in bold, the perks and **See Crossword+**. Pressing
  **Make a puzzle** again scrolls to it and shakes it once.
- **Solved screen (お見事):** one quiet line under the result, never a box (changed
  Nov 2026 from a short Crossword+ card). Signed out: "Keep your streak and progress on
  every device with a free account." with **Make an account** (the sign-in popup).
  Signed in without Crossword+: "Crossword+ keeps these puzzles free." (plus "and
  removes ads" while ads are on) with **See Crossword+**, or **Try it free for a week**
  while that's open to them. Members see nothing. **Not now** hides it for 30 days.
  Nothing shows before sales open. It never covers the grid, the Share buttons or the
  next puzzle (`plusNudge` in `plus.js`).
- Code: `scripts/crossword/plus.js` (`plusPerks`, `supportLine`). The support
  link (`SUPPORT_URL`) points to the channel's YouTube memberships page.

**Support:** `support@jareddesu.com` is on the page (How to play credits),
in the Crossword+ boxes, and is the reply-to on every email the Worker sends.

## Ads (built, off until AdSense approves the site)

Free players can see one ad slot **between puzzles**: under the puzzle and its
clues, above How to play. Never in or over the grid, never a popup, never on the
solved screen. Crossword+ members see **no ads and no sponsor cards** (the page
adds `cw-member` to `<html>`, which hides `.cw-ad` and every `[data-partner]` slot),
and their browser never loads the ad script: a signed-in browser waits for the
account server to say whether it's a member before anything loads. Each slot is
labelled **Ad**, with a **Remove ads with Crossword+** link under it (it opens the
usual Crossword+ panel). While ads are on, the Crossword+ perks gain a fourth tile,
**No ads**; while they're off, that tile isn't shown.
Code: `scripts/crossword/ads.js`, the `<aside data-ad-slot>` in
`tools/crossword/index.html`, `.cw-ad` in `styles/crossword.css`.

**Off again since Dec 2026, until AdSense approves the site** (publisher pub-4446275728713316, ad unit 1311550305):
`ADSENSE_SLOT` is empty in `ads.js`. Nothing loads until `ADSENSE_CLIENT` (publisher ID,
`ca-pub-` + 16 digits) and `ADSENSE_SLOT` (the ad unit's ID) are set at the top of
`ads.js`. To see the empty slot and the No ads tile without turning anything on,
open the page with `?ads=preview` (works on staging too).

**Turning it on:**

1. Apply at adsense.google.com with `jareddesu.com`. AdSense gives you a publisher ID
   and an `ads.txt` line.
2. (Done Nov 2026.) Paste the `ads.txt` line into `ads.txt` at the site root (replacing the comment's
   placeholder) and merge, so it's live at `https://www.jareddesu.com/ads.txt`.
3. (Unit made Nov 2026: 1311550305. After approval, put it back in `ADSENSE_SLOT`.) In AdSense → Ads → By ad unit, make a **Display ad** (responsive). Put its ID in
   `ADSENSE_SLOT` and the publisher ID in `ADSENSE_CLIENT`, bump `ads.js?v=` in
   `app.js` and `plus.js`, and merge.
4. Leave **Auto ads off** for the site in AdSense: auto ads place themselves (including
   in-page popups and anchors), which breaks the rules above.
5. **Consent (EEA, UK, Switzerland):** AdSense → Privacy & messaging → European
   regulations → create and publish Google's certified consent message for
   jareddesu.com. Google requires it there; without it those visitors only get
   limited ads. You turn it on in AdSense; there's nothing to add to the site.
6. Keep the promises above: today's puzzles stay free with no account.

The privacy page (section 4, and the short version) already says free pages may show
Google ads that use cookies, and that Crossword+ members see none.

## Where the emails go

`POST /public/crossword-interest` on the sponsor Worker
(`workers/sponsor-crm/src/waitlist.js`) stores email, language, the optional
"what sounds good" picks and the date in D1 (table `crossword_waitlist`,
migration 0011). They are never in the repo. The endpoint is rate-limited
per hashed IP and per day, has a honeypot field and only accepts the site's
origin.

See them in the Sponsor desk → **Traffic** tab → **Crossword+ waitlist**:
count, last 7 days, what people want most, the list, **Copy emails** and
**Download CSV**. The CSV has each person's leave link
(`/public/crossword-leave?t=…`), which deletes them in one click.

## Bonus puzzles (the backlog)

Extra 9×9 puzzles only for Crossword+, rotating intermediate → beginner →
advanced → mixed, each with its own theme and sometimes a shape. They're
built and clued like the dailies, then **sealed**: encrypted with the sponsor
Worker's public key and committed to `data/crossword/bonus/`. The private key
was generated inside the Worker and lives only in D1, so the files in the
public repo can't be read by anyone else; at launch the Worker opens them for
subscribers. `data/crossword/bonus/index.json` lists them (no clues or
answers).

```
node scripts/crossword/cli.mjs bonus-key          # once: save the Worker's public key (key.json)
node scripts/crossword/cli.mjs bonus-draft 2      # build the next 2 into data/crossword/drafts/bonus-NNN.json
node scripts/crossword/cli.mjs bonus-publish bonus-005   # check clues, seal, add to the index
```

The Sponsor desk's waitlist card shows **Bonus puzzles ready**: the Worker
fetches each sealed file from the site and opens it, so the count is only of
puzzles it can actually read.

Add this to the nightly crossword task (after publishing the dailies):

```
7. Bonus puzzles: if the newest entry in data/crossword/bonus/index.json was made 7 or more days ago (or the file doesn't exist), run: node scripts/crossword/cli.mjs bonus-draft 2. For each draft (data/crossword/drafts/bonus-NNN.json), apply the same safety check as step 2 and write clues the same way as step 3 (its level is in the draft; mixed gets Japanese clues), then run: node scripts/crossword/cli.mjs bonus-publish bonus-NNN. Commit data/crossword/bonus/ together with the dailies.
```

## My deck

Crosswords made from your own Anki deck, on the crossword page under
the **Crossword+** tab. **One is free per account, ever** (a free account is
enough), and members can make as many as they like. The box says so up top (a
blue **Free** strip: sign in, then your free one is ready or made), and the
Crossword+ card under it has the three perks as tiles, the price and the plans.
An account's first deck puzzle is its free one, whether it's a member then or not
(on its free week, say), so once the week or a subscription ends, deck puzzles are
for members. The Worker counts it per account (`POST /public/plus/deck-use`,
`plus_users.deck_free_at`, migration 0021), so a private window or another device
doesn't reset it. Puzzles are still built in the browser, so this is a fair-use
limit, not a lock. (History: members only for a few days in Oct 2026, then one a
day until Nov 2026. Switching to one ever, accounts that had already made a deck
puzzle counted as having had theirs.)

- **Import:** an **.apkg** (Anki → File → Export → Anki Deck Package, or a
  deck from AnkiWeb; a whole-collection .colpkg works too), or "Notes in
  Plain Text (.txt)", a CSV, or a paste. Packages are opened in the browser
  (JSZip, sql.js and fzstd, loaded only when someone picks one): both the
  current format (`collection.anki21b`, zstd) and the older ones. A package
  with several note types gets a **Note type** choice.
- Every deck's fields differ, so the player picks which field is the
  **word**, the **meaning** (the clue) and, optionally, the **reading**. The
  page guesses first, from field names (Word, Expression, 単語; Meaning, 意味;
  Reading, 読み) and then the contents. Without a reading field it uses
  furigana like 漢字[かんじ], or the crossword's own dictionary.
- **Puzzles:** Mini or Daily, kana or kanji answers, built in the browser
  (freeform grids, only the deck's words). The deck and the puzzles stay in
  that browser; nothing from the deck is sent anywhere.
- After the free one, **Make a puzzle** points to Crossword+. Made puzzles can be replayed any time: the newest 60 are kept, the panel shows 3, and
  **See all** opens them by calendar or as a list (same for bonus puzzles).

## Past puzzles (the archive)

Today's and yesterday's puzzles are free (yesterday's still counts for the daily
streak, docs/crossword.md); older days are Crossword+.

Every day ever published stays in `data/crossword/puzzles/` (one file per
day, kana and kanji, about 100 KB) and is listed in `index.json`: about
40 MB a year, far under GitHub's 1 GB guideline for decades.

- The date button opens **Past puzzles** as a month calendar (filled = both
  sizes solved, tinted = one) or a list by month, with "Unsolved only"
  (`scripts/crossword/browse.js`).
- On the page, any day before your own today is for members (🔒 in the date
  list; "Past puzzles are part of Crossword+" with a link).
- Once a day is in the past in **every** time zone, `publish` seals its file
  (encrypted for the sponsor Worker, like the bonus puzzles), so it can't be
  read from the repo either. The Worker opens it for members
  (`POST /public/plus/day`). `node scripts/crossword/cli.mjs seal-archive`
  does it by hand.
- So new puzzles can still avoid repeating recent answers, sealed days keep
  their answers as salted hashes in `sealed-answers.json` (no clues, no
  grids).
- Days from before this change are still readable in the repo's git history.
  That's fine for a soft paywall; nobody's going to solve from commit diffs.

## Telling people (without being pushy)

Mention it where people already are, once, as a question, not a sale:

**YouTube community post / pinned comment**

> Quick one: the daily kana crossword (jareddesu.com/tools/crossword) is free
> and always will be. A few of you asked for older puzzles, so I'm thinking
> about an optional Crossword+ with every past puzzle plus some bonus ones each
> week. Would you use it? If yes, there's a spot to leave your email under
> the puzzle and I'll send exactly one email when it's ready. If not, no
> worries at all, the dailies aren't going anywhere.

**Discord**

> Thinking about adding an optional Crossword+ (full archive + weekly bonus
> puzzles). The dailies stay free no matter what. If you'd want it, drop your
> email at the bottom of the crossword page, and tell me here what you'd
> actually use. Brutal honesty welcome.

**In a video** (a line, not a segment): "The crossword's free and staying
free. If you want more puzzles, there's a waitlist for an optional
Crossword+ on the page."

## The launch email (when it's ready)

Send it once, from your own address, BCC or one by one, with each person's
leave link at the bottom:

> Subject: Crossword+ is here (the one email I promised)
>
> Hi! You asked me to tell you when Crossword+ was ready. It is: every past
> puzzle and new bonus puzzles each week, for $X/month or $Y/year. [link]
>
> The daily puzzles are still free, same as always.
>
> Thanks for playing,
> Jared
>
> You won't get more emails about this. To be removed from the list right now:
> [leave link]

## Deciding whether to build it

Check the waitlist after 3 to 4 weeks next to the crossword's daily visits
(Traffic tab). A few hundred sign-ups means it's worth building payments
(Lemon Squeezy handles the overseas VAT) and moving puzzles older than 7 days
out of the public repo into the Worker. Under about 50 means keep it free and
grow the audience first.

## The funnel (Sponsor desk)

Traffic tab → **Crossword+ funnel**, for the same range as the rest of the tab: how many
did each step, and what share made it from the step before.

1. Visited the crossword, 2. finished a puzzle, 3. saw a Crossword+ offer (the solved
   screen's card, the Crossword+ tab's card, a locked day): sent by the page
   (`POST /public/plus/event`), at most once per browser per day per step, just the
   step's name.
4. Made an account (first sign-in) and 5. started a free week: counted by the Worker.
6. Picked a plan (pressed $2.99/month or $24.99/year, signed in or not): sent by the
   page like 1–3.
7. Opened checkout (the payment form, after signing in), 8. started a card trial
   (only with the free week off), 9. paid (a trial that converted, or paying right
   away): counted by the Worker.

After the offer it splits, so each row says what it's compared with: an account and
a picked plan against offers seen, the free week against accounts, checkout against
plans picked (the gap there is people lost at sign-in), trial and paid against
checkouts. The desk's members card also shows **On a free week** (now, ended, and
how many who had one went on to pay).

Stored as daily totals in `plus_funnel` (migration 0019), no people. The biggest drop
between two steps is the one to work on.

## Sync between devices

Signed in (member or not), a person's progress follows them: every puzzle's
squares, times and solves, the stats, and the deck puzzles they've made (newest
60). `scripts/crossword/sync.js` saves it on the Worker under the account
(`POST /public/plus/save` / `load`, table `plus_saves`) at most every 15
seconds while playing and when the tab is hidden, and merges it in on sign-in and
when the tab comes back. Merging keeps a finished solve over an unfinished one,
then the further-along one. Settings stay in each browser, and the imported deck
itself (the word list) stays in the browser it was imported in, never on the Worker.

What's in a browser belongs to one account at a time: the deck is kept under that
account's email (`jareddesu.crossword.deck.<email>`), and when that account signs
out, or another one signs in, the browser forgets its progress and deck (they're on
the account; the deck is imported again after signing back in). Someone who played
without signing in keeps their progress, and it joins the first account they sign
in with.

Kana Wordle uses the same account and session (signing in on either page signs you in on
both); its dailies and stats sync the same way, in `tool_saves` (docs/wordle.md).

## Accounts and payments (built)

**Signing in** (only for Crossword+; the daily puzzles never need it). An
account is an email. Two ways in, both optional, same account when the email
matches:

- **Sign in with Google** (Google's own button; the Worker checks the token
  against Google's keys and `GOOGLE_CLIENT_ID`).
- **Email link**: type your email, get a one-time link (20 minutes), sent with
  Resend. No password anywhere.

Signing in gives the browser a session (90 days; "Sign out" ends it on every
device). Code: `workers/sponsor-crm/src/plus.js`, `scripts/crossword/account.js`.

**Paying.** Signed in, a member picks $2.99/month or $24.99/year and pays in
**Stripe's own form in a window on the page** (Embedded Checkout), or on
Stripe's checkout page if the publishable key isn't set. Each account gets one Stripe customer with its email, so
the subscription belongs to that email. Stripe's webhook keeps the account's
status current (renewals, failed cards, cancellations), and the page also
checks the moment they come back from Checkout. **Manage subscription** opens
Stripe's customer portal (switch month/year, update the card, cancel at the end
of the period, invoices). Card details only ever go to Stripe.
Code: `workers/sponsor-crm/src/stripe.js`.

A member is: an active (or trialing, or past-due while Stripe retries)
subscription, or **free access** you give an email in the Sponsor desk.

In the desk (Traffic → Crossword+ members) each account can have free access
removed, be turned off or back on, be signed out everywhere, or be **deleted**:
the account, its saved progress and its free-puzzle count go for good (for test
or leftover accounts). An account with a live subscription can't be deleted until
it's cancelled in Stripe, so nobody keeps getting charged for an account that's gone.

### Turning it on

1. **Stripe key.** Stripe → Developers → API keys. Start with the **test**
   secret key (`sk_test_…`). Add it as the GitHub secret `STRIPE_SECRET_KEY`.
2. **Google sign-in (optional).** Google Cloud console → APIs & Services →
   Credentials → Create OAuth client ID → Web application. Authorized
   JavaScript origins: `https://www.jareddesu.com` and `https://jareddesu.com`.
   Add the client ID (ends in `.apps.googleusercontent.com`; not a secret) as
   the GitHub secret or variable `GOOGLE_CLIENT_ID`.
3. **Email links (optional, but needed for anyone without Google).** Make a
   free Resend account (3,000 emails/month), add the domain `jareddesu.com`
   and the DNS records it shows, then add an API key as the GitHub secret
   `RESEND_API_KEY`. Optional variable `LOGIN_EMAIL_FROM`, e.g.
   `Jared’s Crossword <crossword@jareddesu.com>`.
4. **Payment form on the page (optional, recommended).** Stripe → Developers →
   API keys → the **publishable key** (`pk_test_…`; not secret). Add it as the
   GitHub variable (or secret) `STRIPE_PUBLISHABLE_KEY`. Without it, people are
   sent to Stripe's checkout page instead. Going live, swap it for `pk_live_…`
   together with the secret key.
5. GitHub → Actions → **Sponsor CRM deploy** → Run workflow (pushes the new
   secrets to the Worker).
6. Sponsor desk → Traffic → Crossword+ members → **Connect Stripe**. It makes
   the two prices, the portal settings and the webhook (safe to press again).
   The crossword page then shows the plans, marked "Test mode".
7. Try it with Stripe's test card `4242 4242 4242 4242`, any future date, any
   CVC. Check the account shows as paying in the desk, open Manage
   subscription, cancel, and see it end.
8. **Go live:**
   - Stripe → finish activating the account (business details, bank account for
     payouts). Settings → Business → Public details: support email
     `support@jareddesu.com` and a statement descriptor like `JAREDDESU CROSSWORD`.
     Settings → Branding: icon and colours (the payment form uses them).
   - Optional, for Apple Pay / Google Pay in the form: Settings → Payment method
     domains → add `jareddesu.com`, `www.jareddesu.com` and `staging.jareddesu.com`.
   - Developers → API keys, **live**: put `sk_live_…` in the GitHub secret
     `STRIPE_SECRET_KEY` and `pk_live_…` in the variable `STRIPE_PUBLISHABLE_KEY`.
   - Run **Sponsor CRM deploy**, then press **Connect Stripe** again: live mode
     gets its own prices, portal settings and webhook. Accounts that paid in test
     mode go back to unpaid (test payments were never real); free access you gave
     stays. Each account remembers which mode its Stripe customer is in
     (migration 0017), so a test customer is never used in live mode.
   - Buy a month with a real card, check the desk shows it, then refund and cancel
     it in Stripe.

**Founding price for the waitlist:** in Stripe, make a coupon ($1.00 off,
forever) and a promotion code for it (e.g. `FOUNDING`). Checkout has a box
for codes, so put the code in the launch email.

**Tax:** with Stripe you're the seller, so sales tax and VAT are yours to
handle. Stripe Tax (0.5% per sale) can work it out: turn it on in Stripe and
set the GitHub variable `STRIPE_AUTOMATIC_TAX` to `true`.

**Welcome email.** Once per account, the Worker sends one short thank-you
from Jared when a subscription first becomes active (or "You've got
Crossword+" when you give free access in the desk). It says it's the only
email they'll get and points to support@jareddesu.com. Sent with Resend, so it
needs `RESEND_API_KEY`; `welcomed_at` (migration 0015) keeps it to one, even
when Stripe sends several events. Stripe's own receipts are separate: set the
support email in Stripe → Settings → Business → Public details.

**Not yet:** the desk can't refund (do it in Stripe), and turning an account
off doesn't cancel its subscription (also in Stripe).
