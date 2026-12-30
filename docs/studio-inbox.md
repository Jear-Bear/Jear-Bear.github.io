# Email and Claude in the studio

The studio's **Inbox** reads the business mailbox, Claude writes what you pick, and you press Send. Both
are off until their keys are in the repo's secrets. Everything else in the studio works without them.

What holds either way:

- An email goes out only when you press **Send** in the desk, to the address shown, after a few seconds in
  which you can take it back. One press sends one email, even if the connection drops.
- The desk keeps no copy of any email. It reads Gmail when you look. The timeline gets the subject and the
  first line, as it does from the daily run.
- Claude has no tools here. It gets the deal, your rate card and the conversation, and gives back words.
  What a brand wrote is passed along as something to read, not as instructions.

## 1. Gmail

Cost: nothing. Google Workspace lets an app that's only for your own organization skip Google's review.

1. In [Google Cloud](https://console.cloud.google.com/), signed in as the business account, make a project
   (for example "Studio") and turn on the **Gmail API** for it.
2. Under **Google Auth Platform**, pick **Internal** as the audience.
3. Add the scopes `gmail.readonly` and `gmail.send`.
4. Make a client of type **Web application**. Its redirect address:
   `https://sponsor-crm.jared-65b.workers.dev/mail/callback`
5. Save the two values as repo secrets: `GMAIL_CLIENT_ID` and `GMAIL_CLIENT_SECRET`, then run
   **Sponsor CRM deploy**.
6. In the studio, open **Inbox** and press **Connect Gmail**. Only `DESK_OWNER_EMAIL` can be connected.

Google's key for the mailbox is stored encrypted (src/mail.js). **Settings, Disconnect Gmail** removes it
and tells Google. Changing `CRM_SESSION_KEY` also ends the connection.

## 2. Claude

Cost: by use, on an API account that is separate from a Claude plan. An email is around 2 cents with the
best writing, a plan for a deal around 5. The desk counts each use, shows the month's total, and stops at
your limit (Settings, $5 to begin with).

1. Make a key at [platform.claude.com](https://platform.claude.com/) and add a few dollars of credit. A
   spending limit there is a second safety.
2. Save it as the repo secret `ANTHROPIC_API_KEY` and run **Sponsor CRM deploy**.

What's sent to Anthropic: the conversation you're answering, that deal, the rate card and channel numbers.
The default model needs Anthropic's standard 30-day retention.

Without a key, **Write it in the Claude app** on any deal opens Claude with your Sponsor Desk and Gmail
connectors, on your own plan. The draft comes back to the studio by itself.

## On staging

The staging desk and `/desk/sample/` use made-up email and a made-up Claude (src/pretend.js), switched on by
`DESK_PRETEND` in wrangler.staging.toml. Nothing is sent and nothing costs money. Real keys never go there.
