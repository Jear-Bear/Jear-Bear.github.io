# Staging site

**https://staging.jareddesu.com** shows the newest pull request before it goes live.
Every push to a pull request into `main` builds the site the same way GitHub Pages
does (Jekyll) and puts it there (`.github/workflows/staging.yml`). Merging the pull
request puts it on the live site as usual; staging then shows the next pull request.

- It's the whole site, with a small orange **STAGING** tag in the corner, hidden
  from search engines.
- It talks to the real sponsor Worker: signing in, Crossword+ and payments all work.
  While Stripe is in **test mode**, pay with `4242 4242 4242 4242`. Once Stripe is
  live, payments on staging are real too (refund yourself in Stripe).
- Accounts, progress sync and the free deck puzzle are shared with the live site
  (same Worker, same database).
- Each run is listed under GitHub → Actions → **Staging**, with the link.

## The Sponsor desk on staging

`https://staging.jareddesu.com/desk/` is the exception to "talks to the real Worker": it has its own Worker
and database (`sponsor-crm-staging`, from `workers/sponsor-crm/wrangler.staging.toml`), running the pull
request's own server code on made-up companies and deals (`.github/staging/desk-data.mjs`). So a change to
the desk's sign-in or server can be tried for real first, and no real deal is ever on staging. Sign in with
the same Google account as the live desk; the two sign-ins have nothing to do with each other. What you
change there stays until the made-up data is put back (once a week, or when it changes).

`https://staging.jareddesu.com/desk/sample/` is the whole desk on the same made-up data with no sign-in and
nothing saved, for looking at.

## Setup (once)

1. **Cloudflare token.** Cloudflare → My Profile → API Tokens → the token saved as
   the GitHub secret `CLOUDFLARE_API_TOKEN` → Edit → add the permission
   **Account · Cloudflare Pages · Edit** → Save. (Same token, no new secret.)
2. **Run it once:** GitHub → Actions → **Staging** → Run workflow. This creates the
   Cloudflare Pages project `jareddesu-staging`; the site is then at
   https://jareddesu-staging.pages.dev.
3. **The address.** Cloudflare → Workers & Pages → `jareddesu-staging` → Custom
   domains → Set up a domain → `staging.jareddesu.com`. Cloudflare shows a CNAME
   record; add it where jareddesu.com's DNS is (Namecheap → Domain List →
   jareddesu.com → Advanced DNS → Add new record → CNAME, host `staging`, value
   `jareddesu-staging.pages.dev`). It's ready in a few minutes.
4. **Google sign-in on staging:** Google Cloud console → APIs & Services →
   Credentials → the OAuth client → Authorized JavaScript origins → add
   `https://staging.jareddesu.com`. (Email-link sign-in works without this.)

**Linking Discord is pretend on staging.** The live Worker answers staging, so a change to linking or
to the bots can't really run there before it's merged. Start at `https://staging.jareddesu.com/try/`,
a pretend Discord: pick who you are, run `/mystats` or `/leaderboard`, and follow the buttons through
`/link/` and back. It counts the presses. The bots' words are real (`.github/staging/replies.mjs` runs
the Worker's code on made-up players); the accounts, Google and Discord's page aren't
(`link-api.js`, put over `scripts/link/api.js`). Nothing is sent or saved.

Only `https://staging.jareddesu.com` can sign in and pay; the `pages.dev` address
shows everything else.
