# Playing without a connection

The studio keeps working when the connection goes. Every press is saved on the device; back online, each one is
checked against how things are now, the ones that still hold are done, once each, and the rest wait in the
**Outbox** with what changed.

## What works offline

- The room, Tonight, the inbox (emails that wait on him or that he opened), the phone, the camera's steps, the
  paper pile, the research corner's verdicts, the calendar around this week, and changes to companies, contacts,
  deals, payments, videos and calendar items.
- **Send** on an email saves it. Pressing Send is his Send for that exact text to that exact address. Every saved
  thing can be taken back until it's done.
- Points come when a thing is really done, so they land once it's back.

Needs a connection: Claude's writing, planning and answers, sending itself, settings, invoices, whole calendar
series, deletes, import and export, and the Traffic, Users and Bot tabs.

## The check

`scripts/manage/offline-rules.js` holds the rules, shared by the page, the server and staging's sample. Each
saved thing carries what the desk showed when he pressed. On the way back (`src/offline.js`):

| Saved | Waits for him when |
|---|---|
| Email | they wrote again, he answered elsewhere, the address or the deal (stage, offer, price, date) changed, it's over three days old, or an earlier try may have gone out |
| A change to a record | the same field was changed somewhere else |
| A new record | a company of that name is there now |
| Review, vetting, a room item | it was decided another way on another device |

`POST /api/offline/check` looks at up to 20. `POST /api/offline/do` looks once more, then does one. Doing a thing
twice changes nothing: an email has its press's key, a new record its id, and the rest would already be so.

**Claude** then reads the emails that passed, in one call with no tools (the level set in Settings, counted in the
month's limit). It can only hold one back, with a reason: a day that has passed, a price that no longer fits.
With no key, no money left or an error, the desk's own checks stand alone and the Outbox says so. He can send a
held email anyway, and it isn't asked twice.

**Without Gmail connected**, an email written offline is checked the same way and then waits as **Open in Gmail**.

## What's on the device

- The presses, always, until they're done or taken back.
- A copy of what the desk last showed: in the desktop app from the start, in a browser only after he says so
  (the line over the room, or Settings → Without a connection). Payment details and his address are left out.
- All of it is encrypted (AES-GCM, IndexedDB `desk-offline`). In the app the key is kept by the computer
  (Keychain, or Windows' own protection). In a browser the key can't be exported, but it sits in the same browser
  profile, so anyone who can use that profile could open the copy.
- Signing out clears everything. An unused copy goes after 30 days (app) or 7 (browser).
- `desk/sw.js` keeps the page's code, never data and never the sign-in page.

Opening the desk offline after the session ended works only from such a copy. Back online it asks to sign in
before anything is sent.

## Trying it

Staging's `/desk/sample/` has **Pretend the connection is gone**. While it's gone one brand writes again, so an
answer to it is held, and an email that says "tomorrow" is held the way Claude would.
